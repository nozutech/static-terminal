use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};

use crate::process::{ForegroundProcess, ProcessWatch};
use crate::pty::read_loop;
use crate::session::runtime::{self, LiveSession, SpawnRequest};
use crate::session::{SessionError, SessionId};

/// Every live PTY. The frontend addresses them by [`SessionId`] and never sees the fd.
#[derive(Default)]
pub(crate) struct SessionRegistry {
    sessions: Arc<Mutex<HashMap<SessionId, LiveSession>>>,
}

impl SessionRegistry {
    pub(crate) fn spawn(
        &self,
        request: SpawnRequest,
        on_output: impl Fn(&[u8]) -> bool + Send + 'static,
        on_exit: impl FnOnce(&SessionId, Option<i32>) + Send + 'static,
        on_foreground: impl Fn(&SessionId, Option<ForegroundProcess>) + Send + 'static,
    ) -> Result<SessionId, SessionError> {
        let runtime::OpenedSession {
            session,
            handle,
            reader,
        } = runtime::open_session(request)?;
        let id = SessionId::new();
        {
            let mut sessions = lock(&self.sessions);
            sessions.insert(id.clone(), session);
        }

        let watch_handle = session_handle(&self.sessions, &id)?;
        let id_for_watch = id.clone();
        let watched = std::thread::Builder::new()
            .name(format!("watch-{}", id.as_str()))
            .spawn(move || {
                ProcessWatch::run(watch_handle, |foreground| {
                    on_foreground(&id_for_watch, foreground);
                });
            });
        if let Err(err) = watched {
            let mut sessions = lock(&self.sessions);
            sessions.remove(&id);
            return Err(SessionError::Io(err));
        }

        let sessions = Arc::clone(&self.sessions);
        let id_for_reader = id.clone();
        let started = std::thread::Builder::new()
            .name(format!("pty-{}", id.as_str()))
            .spawn(move || {
                read_loop(reader, on_output);
                let code = handle.reap();
                {
                    let mut guard = lock(&sessions);
                    guard.remove(&id_for_reader);
                }
                on_exit(&id_for_reader, code);
            });

        if let Err(err) = started {
            let mut sessions = lock(&self.sessions);
            sessions.remove(&id);
            return Err(SessionError::Io(err));
        }

        Ok(id)
    }

    pub(crate) fn write(&self, id: &SessionId, data: &[u8]) -> Result<(), SessionError> {
        if data.is_empty() {
            return Ok(());
        }
        self.handle(id)?.write(data)
    }

    pub(crate) fn resize(&self, id: &SessionId, cols: u16, rows: u16) -> Result<(), SessionError> {
        if cols == 0 || rows == 0 {
            return Err(SessionError::InvalidSize);
        }
        self.handle(id)?.resize(cols, rows)
    }

    /// Missing ids are success. The process may already have exited and left the map.
    pub(crate) fn close(&self, id: &SessionId) -> Result<(), SessionError> {
        let removed = {
            let mut sessions = lock(&self.sessions);
            sessions.remove(id)
        };
        drop(removed);
        Ok(())
    }

    fn handle(
        &self,
        id: &SessionId,
    ) -> Result<crate::session::runtime::SessionHandle, SessionError> {
        let sessions = lock(&self.sessions);
        sessions
            .get(id)
            .map(|session| session.handle())
            .ok_or(SessionError::NotFound)
    }
}

impl Drop for SessionRegistry {
    fn drop(&mut self) {
        let taken = {
            let mut sessions = lock(&self.sessions);
            std::mem::take(&mut *sessions)
        };
        drop(taken);
    }
}

fn session_handle(
    sessions: &Mutex<HashMap<SessionId, LiveSession>>,
    id: &SessionId,
) -> Result<crate::session::SessionHandle, SessionError> {
    let sessions = lock(sessions);
    sessions
        .get(id)
        .map(|session| session.handle())
        .ok_or(SessionError::NotFound)
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|err| err.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    fn request() -> SpawnRequest {
        SpawnRequest {
            cwd: None,
            cols: 80,
            rows: 24,
        }
    }

    #[test]
    fn rejects_empty_size() {
        let registry = SessionRegistry::default();
        let err = registry
            .spawn(
                SpawnRequest {
                    cwd: None,
                    cols: 0,
                    rows: 24,
                },
                |_| true,
                |_, _| {},
                |_, _| {},
            )
            .unwrap_err();
        assert!(matches!(err, SessionError::InvalidSize));
    }

    #[cfg(unix)]
    #[test]
    fn two_sessions_are_independent() {
        let registry = SessionRegistry::default();
        let (tx, rx) = mpsc::channel();
        let first = registry
            .spawn(
                request(),
                |_| true,
                {
                    let tx = tx.clone();
                    move |_, _| {
                        let _ = tx.send(());
                    }
                },
                |_, _| {},
            )
            .unwrap();
        let second = registry
            .spawn(
                request(),
                |_| true,
                {
                    let tx = tx.clone();
                    move |_, _| {
                        let _ = tx.send(());
                    }
                },
                |_, _| {},
            )
            .unwrap();
        assert_ne!(first, second);

        registry.resize(&first, 100, 40).unwrap();
        registry.resize(&second, 90, 30).unwrap();
        registry.write(&first, b"\n").unwrap();
        registry.write(&second, b"\n").unwrap();

        registry.close(&first).unwrap();
        assert!(matches!(
            registry.write(&first, b"x"),
            Err(SessionError::NotFound)
        ));
        registry.write(&second, b"\n").unwrap();
        registry.resize(&second, 80, 24).unwrap();
        registry.close(&first).unwrap();
        registry.close(&second).unwrap();

        rx.recv_timeout(Duration::from_secs(3))
            .expect("first session reader did not exit");
        rx.recv_timeout(Duration::from_secs(3))
            .expect("second session reader did not exit");
    }

    #[cfg(unix)]
    #[test]
    fn spawn_reports_foreground_process() {
        let registry = SessionRegistry::default();
        let (tx, rx) = mpsc::channel();
        let id = registry
            .spawn(
                request(),
                |_| true,
                |_, _| {},
                move |_, proc| {
                    let _ = tx.send(proc);
                },
            )
            .unwrap();

        let deadline = Instant::now() + Duration::from_secs(3);
        let mut seen = None;
        while Instant::now() < deadline {
            match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(Some(proc)) => {
                    seen = Some(proc);
                    break;
                }
                Ok(None) | Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        }

        registry.close(&id).unwrap();
        let proc = seen.expect("watcher never reported a foreground process");
        assert!(proc.pid > 0);
        assert!(!proc.comm.is_empty());
    }
}

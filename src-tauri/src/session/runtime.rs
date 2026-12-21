use std::io::Write;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

use portable_pty::{Child, MasterPty};
use tauri::AppHandle;
use tauri::ipc::{Channel, InvokeResponseBody};

use crate::ipc::events::emit_exit;
use crate::pty::{read_loop, spawn_shell};
use crate::session::{SessionError, SessionId};

/// One live PTY. Step 2 replaces this slot with a registry of sessions.
#[derive(Clone, Default)]
pub(crate) struct SessionState {
    inner: Arc<Mutex<Option<LiveSession>>>,
}

pub(crate) struct SpawnRequest {
    pub(crate) cwd: Option<PathBuf>,
    pub(crate) cols: u16,
    pub(crate) rows: u16,
}

struct LiveSession {
    id: SessionId,
    shared: Arc<PtyShared>,
}

struct PtyShared {
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    child: Mutex<Option<Box<dyn Child + Send + Sync>>>,
}

impl SessionState {
    pub(crate) fn spawn(
        &self,
        app: AppHandle,
        request: SpawnRequest,
        on_output: Channel<InvokeResponseBody>,
    ) -> Result<SessionId, SessionError> {
        let mut slot = lock(&self.inner);
        if slot.is_some() {
            return Err(SessionError::AlreadyRunning);
        }

        let spawned = spawn_shell(request.cwd.as_deref(), request.cols, request.rows)?;
        let id = SessionId::new();
        let shared = Arc::new(PtyShared {
            master: Mutex::new(spawned.master),
            writer: Mutex::new(spawned.writer),
            child: Mutex::new(Some(spawned.child)),
        });
        let reader = spawned.reader;

        *slot = Some(LiveSession {
            id: id.clone(),
            shared: Arc::clone(&shared),
        });

        let slot_handle = Arc::clone(&self.inner);
        let id_for_reader = id.clone();
        let started = std::thread::Builder::new()
            .name("pty-reader".into())
            .spawn(move || {
                read_loop(reader, |chunk| {
                    on_output
                        .send(InvokeResponseBody::Raw(chunk.to_vec()))
                        .is_ok()
                });
                let code = reap_child(&shared.child);
                {
                    let mut guard = lock(&slot_handle);
                    if guard.as_ref().is_some_and(|live| live.id == id_for_reader) {
                        guard.take();
                    }
                }
                emit_exit(&app, &id_for_reader, code);
            });

        if let Err(err) = started {
            slot.take();
            return Err(SessionError::Io(err));
        }

        Ok(id)
    }

    pub(crate) fn write(&self, id: &SessionId, data: &[u8]) -> Result<(), SessionError> {
        if data.is_empty() {
            return Ok(());
        }
        let shared = self.shared(id)?;
        let mut writer = lock(&shared.writer);
        writer.write_all(data)?;
        writer.flush()?;
        Ok(())
    }

    pub(crate) fn resize(&self, id: &SessionId, cols: u16, rows: u16) -> Result<(), SessionError> {
        if cols == 0 || rows == 0 {
            return Err(SessionError::InvalidSize);
        }
        let shared = self.shared(id)?;
        shared
            .master
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .resize(portable_pty::PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|err| SessionError::Pty(err.to_string()))
    }

    pub(crate) fn close(&self, id: &SessionId) -> Result<(), SessionError> {
        let mut slot = lock(&self.inner);
        match slot.as_ref() {
            Some(session) if &session.id == id => {
                slot.take();
                Ok(())
            }
            Some(_) => Err(SessionError::NotFound),
            None => Ok(()),
        }
    }

    fn shared(&self, id: &SessionId) -> Result<Arc<PtyShared>, SessionError> {
        let slot = lock(&self.inner);
        slot.as_ref()
            .filter(|session| &session.id == id)
            .map(|session| Arc::clone(&session.shared))
            .ok_or(SessionError::NotFound)
    }
}

impl Drop for LiveSession {
    fn drop(&mut self) {
        self.shared.kill();
    }
}

impl PtyShared {
    fn kill(&self) {
        let mut child = lock(&self.child);
        let Some(child) = child.as_mut() else {
            return;
        };
        #[cfg(unix)]
        if let Some(pid) = child.process_id() {
            kill_process_group(pid);
        }
        let _ = child.kill();
    }
}

fn reap_child(child: &Mutex<Option<Box<dyn Child + Send + Sync>>>) -> Option<i32> {
    let mut child = lock(child).take()?;
    match child.try_wait() {
        Ok(Some(status)) => Some(status.exit_code() as i32),
        Ok(None) => child.wait().ok().map(|status| status.exit_code() as i32),
        Err(_) => None,
    }
}

/// `pid` is the shell, which portable-pty makes the process-group leader.
/// `kill(-pid)` signals that group. pid 0 would signal this process instead.
#[cfg(unix)]
fn kill_process_group(pid: u32) {
    let Ok(pid) = i32::try_from(pid) else {
        return;
    };
    if pid <= 0 {
        return;
    }
    unsafe {
        libc::kill(-pid, libc::SIGKILL);
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|err| err.into_inner())
}

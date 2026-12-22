use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use portable_pty::{Child, MasterPty};

use crate::pty::spawn_shell;
use crate::session::SessionError;

pub(crate) struct SpawnRequest {
    pub(crate) cwd: Option<PathBuf>,
    pub(crate) cols: u16,
    pub(crate) rows: u16,
}

pub(super) struct OpenedSession {
    pub(super) session: LiveSession,
    pub(super) handle: SessionHandle,
    pub(super) reader: Box<dyn Read + Send>,
}

/// Dropping this kills the PTY. Cloned handles do not.
pub(super) struct LiveSession {
    handle: SessionHandle,
}

#[derive(Clone)]
pub(crate) struct SessionHandle {
    shared: Arc<PtyShared>,
}

struct PtyShared {
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    child: Mutex<Option<Box<dyn Child + Send + Sync>>>,
    alive: AtomicBool,
}

pub(super) fn open_session(request: SpawnRequest) -> Result<OpenedSession, SessionError> {
    let spawned = spawn_shell(request.cwd.as_deref(), request.cols, request.rows)?;
    let handle = SessionHandle {
        shared: Arc::new(PtyShared {
            master: Mutex::new(spawned.master),
            writer: Mutex::new(spawned.writer),
            child: Mutex::new(Some(spawned.child)),
            alive: AtomicBool::new(true),
        }),
    };
    Ok(OpenedSession {
        session: LiveSession {
            handle: handle.clone(),
        },
        handle,
        reader: spawned.reader,
    })
}

impl LiveSession {
    pub(super) fn handle(&self) -> SessionHandle {
        self.handle.clone()
    }
}

impl Drop for LiveSession {
    fn drop(&mut self) {
        self.handle.kill();
    }
}

impl SessionHandle {
    pub(super) fn write(&self, data: &[u8]) -> Result<(), SessionError> {
        let mut writer = lock(&self.shared.writer);
        writer.write_all(data)?;
        writer.flush()?;
        Ok(())
    }

    pub(super) fn resize(&self, cols: u16, rows: u16) -> Result<(), SessionError> {
        self.shared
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

    pub(super) fn reap(&self) -> Option<i32> {
        self.shared.alive.store(false, Ordering::SeqCst);
        reap_child(&self.shared.child)
    }

    pub(crate) fn is_alive(&self) -> bool {
        self.shared.alive.load(Ordering::SeqCst)
    }

    pub(crate) fn foreground_pid(&self) -> Option<u32> {
        #[cfg(unix)]
        {
            let pid = lock(&self.shared.master).process_group_leader()?;
            u32::try_from(pid).ok().filter(|pid| *pid > 0)
        }
        #[cfg(not(unix))]
        {
            None
        }
    }

    fn kill(&self) {
        self.shared.alive.store(false, Ordering::SeqCst);
        let mut child = lock(&self.shared.child);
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

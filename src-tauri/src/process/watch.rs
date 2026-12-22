use std::thread;
use std::time::Duration;

use crate::process::foreground::{self, ForegroundProcess};
use crate::session::SessionHandle;

const POLL: Duration = Duration::from_millis(250);

pub(crate) struct ProcessWatch;

impl ProcessWatch {
    pub(crate) fn snapshot(handle: &SessionHandle) -> Option<ForegroundProcess> {
        foreground::lookup(handle.foreground_pid()?)
    }

    /// Polls until the PTY is closed. `on_change` runs only when the snapshot differs.
    pub(crate) fn run(handle: SessionHandle, mut on_change: impl FnMut(Option<ForegroundProcess>)) {
        let mut last: Option<Option<ForegroundProcess>> = None;
        while handle.is_alive() {
            let snap = Self::snapshot(&handle);
            if last.as_ref() != Some(&snap) {
                on_change(snap.clone());
                last = Some(snap);
            }
            thread::sleep(POLL);
        }
    }
}

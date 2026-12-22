use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::process::ForegroundProcess;
use crate::session::SessionId;

pub(crate) const EXIT_EVENT: &str = "session://exit";
pub(crate) const FOREGROUND_EVENT: &str = "session://foreground";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SessionExit {
    pub(crate) session_id: String,
    pub(crate) code: Option<i32>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SessionForeground {
    pub(crate) session_id: String,
    pub(crate) foreground: Option<ForegroundProcess>,
}

pub(crate) fn emit_exit(app: &AppHandle, id: &SessionId, code: Option<i32>) {
    let _ = app.emit(
        EXIT_EVENT,
        SessionExit {
            session_id: id.as_str().to_owned(),
            code,
        },
    );
}

pub(crate) fn emit_foreground(
    app: &AppHandle,
    id: &SessionId,
    foreground: Option<ForegroundProcess>,
) {
    let _ = app.emit(
        FOREGROUND_EVENT,
        SessionForeground {
            session_id: id.as_str().to_owned(),
            foreground,
        },
    );
}

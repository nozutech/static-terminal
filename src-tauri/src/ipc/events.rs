use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::session::SessionId;

pub(crate) const EXIT_EVENT: &str = "session://exit";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SessionExit {
    pub(crate) session_id: String,
    pub(crate) code: Option<i32>,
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

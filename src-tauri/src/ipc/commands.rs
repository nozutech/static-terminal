use std::path::PathBuf;

use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, State};

use crate::ipc::events::{emit_exit, emit_foreground};
use crate::session::{SessionId, SessionRegistry, SpawnRequest};

#[tauri::command]
pub(crate) fn session_spawn(
    app: AppHandle,
    state: State<'_, SessionRegistry>,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
    on_output: Channel<InvokeResponseBody>,
) -> Result<SessionId, String> {
    let cwd = cwd.filter(|value| !value.is_empty()).map(PathBuf::from);
    let app_for_exit = app.clone();
    state
        .spawn(
            SpawnRequest { cwd, cols, rows },
            move |chunk| {
                on_output
                    .send(InvokeResponseBody::Raw(chunk.to_vec()))
                    .is_ok()
            },
            move |id, code| emit_exit(&app_for_exit, id, code),
            move |id, foreground| emit_foreground(&app, id, foreground),
        )
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub(crate) fn session_write(
    state: State<'_, SessionRegistry>,
    session_id: String,
    data: Vec<u8>,
) -> Result<(), String> {
    state
        .write(&SessionId::from_raw(session_id), &data)
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub(crate) fn session_resize(
    state: State<'_, SessionRegistry>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    state
        .resize(&SessionId::from_raw(session_id), cols, rows)
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub(crate) fn session_close(
    state: State<'_, SessionRegistry>,
    session_id: String,
) -> Result<(), String> {
    state
        .close(&SessionId::from_raw(session_id))
        .map_err(|err| err.to_string())
}

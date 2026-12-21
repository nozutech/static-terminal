use std::path::PathBuf;

use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, State};

use crate::session::{SessionId, SessionState, SpawnRequest};

#[tauri::command]
pub(crate) fn session_spawn(
    app: AppHandle,
    state: State<'_, SessionState>,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
    on_output: Channel<InvokeResponseBody>,
) -> Result<SessionId, String> {
    let cwd = cwd.filter(|value| !value.is_empty()).map(PathBuf::from);
    state
        .spawn(app, SpawnRequest { cwd, cols, rows }, on_output)
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub(crate) fn session_write(
    state: State<'_, SessionState>,
    session_id: String,
    data: Vec<u8>,
) -> Result<(), String> {
    state
        .write(&SessionId::from_raw(session_id), &data)
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub(crate) fn session_resize(
    state: State<'_, SessionState>,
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
    state: State<'_, SessionState>,
    session_id: String,
) -> Result<(), String> {
    state
        .close(&SessionId::from_raw(session_id))
        .map_err(|err| err.to_string())
}

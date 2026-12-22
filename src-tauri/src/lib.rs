mod ipc;
mod process;
mod pty;
mod session;

use session::SessionRegistry;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(SessionRegistry::default())
        .invoke_handler(tauri::generate_handler![
            ipc::commands::session_spawn,
            ipc::commands::session_write,
            ipc::commands::session_resize,
            ipc::commands::session_close,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

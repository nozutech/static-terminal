mod ipc;
mod process;
mod pty;
mod session;

use session::SessionRegistry;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(SessionRegistry::default())
        .setup(|app| {
            // macOS can restore a previous frame below the configured minimum.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(250));
                let handle_for_main = handle.clone();
                let _ = handle.run_on_main_thread(move || {
                    if let Some(window) = handle_for_main.get_webview_window("main") {
                        let _ = window.set_size(tauri::LogicalSize::new(1040.0, 680.0));
                        let _ = window.center();
                    }
                });
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ipc::commands::session_spawn,
            ipc::commands::session_write,
            ipc::commands::session_resize,
            ipc::commands::session_close,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

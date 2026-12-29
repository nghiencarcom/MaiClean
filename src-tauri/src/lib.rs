mod commands;
mod updater;

use commands::*;
use tauri::Manager;
use updater::*;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .setup(|app| {
            #[cfg(mobile)]
            if let Ok(dir) = app.path().app_data_dir() {
                set_app_data_dir(dir);
            }
            app.manage(create_app_state());

            #[cfg(desktop)]
            {
                use tauri::menu::{Menu, MenuItem};
                use tauri::tray::TrayIconBuilder;
                use tauri::Emitter;

                let state_ref = app.state::<AppState>();
                let free_gb = state_ref
                    .platform
                    .list_drives()
                    .ok()
                    .and_then(|d| d.into_iter().next())
                    .map(|d| format!("Còn trống {:.1} GB", d.free_bytes as f64 / 1_073_741_824.0))
                    .unwrap_or_else(|| "Mai Clean Storage Monitor".to_string());

                let open_i = MenuItem::with_id(app, "open_clean", "Mở Mai Clean", true, None::<&str>)?;
                let scan_i = MenuItem::with_id(app, "quick_scan", "Quét máy tính", true, None::<&str>)?;
                let empty_trash_i = MenuItem::with_id(app, "empty_trash_tray", "Làm trống Thùng rác", true, None::<&str>)?;
                let quit_i = MenuItem::with_id(app, "quit_clean", "Thoát Mai Clean", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&open_i, &scan_i, &empty_trash_i, &quit_i])?;

                let mut builder = TrayIconBuilder::with_id("main-tray")
                    .menu(&menu)
                    .tooltip(format!("Mai Clean • {}", free_gb))
                    .on_menu_event(|app_handle, event| match event.id.as_ref() {
                        "open_clean" => {
                            if let Some(w) = app_handle.get_webview_window("main") {
                                let _ = w.show();
                                let _ = w.set_focus();
                            }
                        }
                        "quick_scan" => {
                            if let Some(w) = app_handle.get_webview_window("main") {
                                let _ = w.show();
                                let _ = w.set_focus();
                                let _ = w.emit("tray-quick-scan", ());
                            }
                        }
                        "empty_trash_tray" => {
                            let handle = app_handle.clone();
                            std::thread::spawn(move || {
                                let st = handle.state::<AppState>();
                                let _ = st.platform.empty_trash();
                                refresh_tray_tooltip(&handle, st.platform.as_ref());
                            });
                        }
                        "quit_clean" => {
                            app_handle.exit(0);
                        }
                        _ => {}
                    });

                if let Some(icon) = app.default_window_icon().cloned() {
                    builder = builder.icon(icon);
                }
                let _ = builder.build(app);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_platform_info,
            open_full_disk_access_settings,
            scan_system,
            get_cached_scan,
            cancel_scan,
            list_installed_apps,
            toggle_pin_app,
            quit_running_app,
            reveal_in_file_manager,
            read_image_thumbnail,
            read_file_preview,
            scan_app_leftovers_cmd,
            scan_post_uninstall_leftovers,
            compute_free_up_plan,
            preview_cleanup_plan,
            execute_cleanup_plan,
            stop_cleanup_run,
            skip_current_item,
            resume_cleanup_run,
            get_cleanup_history,
            restore_trashed_item,
            empty_trash,
            list_folder_contents,
            clear_cleanup_history,
            get_folder_growth,
            get_settings,
            save_settings,
            get_app_cache_info,
            clear_app_thumb_cache,
            check_for_updates,
            apply_app_update,
            quick_look_file,
            inspect_archive_contents,
            list_startup_items,
            toggle_startup_item,
            remove_orphaned_startup_item,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Clean Tauri application");
}

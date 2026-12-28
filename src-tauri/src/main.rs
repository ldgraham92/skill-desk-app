#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::sync::Mutex;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder, menu::{Menu, MenuItem}, tray::TrayIconBuilder};
use tauri_plugin_shell::{ShellExt, process::{CommandChild, CommandEvent}};

mod restart;
mod updates;
mod update_schedule;
fn is_personal_preview(app: &tauri::AppHandle) -> bool {
    app.config().identifier == "ca.lgraham.skilldesk.personalpreview"
}

fn is_preview(app: &tauri::AppHandle) -> bool {
    is_personal_preview(app) || app.config().identifier == "ca.lgraham.skilldesk.preview"
}

struct Service(Mutex<Option<CommandChild>>);
struct QuickMenu(MenuItem<tauri::Wry>);
fn stop(app: &tauri::AppHandle) {
    if let Some(mut child) = app.state::<Service>().0.lock().unwrap().take() {
        let _ = child.write(b"q");
    }
}
fn show(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") { let _ = w.show(); let _ = w.unminimize(); let _ = w.set_focus(); }
}
fn request_quit(app: &tauri::AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let offline = app.state::<Service>().0.lock().unwrap().is_none()
            || app.state::<updates::Updates>().connection.lock().unwrap().0.is_empty();
        let approved = if offline { true } else {
            match updates::review_exit(&app, false).await {
                Ok(choice) => choice,
                Err(_) => {
                    show(&app);
                    if let Some(window) = app.get_webview_window("main") {
                        let _ = window.eval("if(typeof toast==='function')toast('Could not check for unsaved work. Try closing again.');");
                    }
                    false
                }
            }
        };
        if approved {
            stop(&app);
            app.exit(0);
        }
    });
}
fn offline(window: &tauri::WebviewWindow) {
    let _ = window.eval(include_str!("offline.js"));
}

fn launch_service(app: &tauri::AppHandle, window: &tauri::WebviewWindow) -> Result<(), tauri_plugin_shell::Error> {
    let state = app.state::<Service>();
    let mut slot = state.0.lock().unwrap();
    if slot.is_some() { return Ok(()); }
    // Reuse the loopback origin so the same webview can recover session navigation.
    let updates = app.state::<updates::Updates>();
    let port = {
        let mut connection = updates.connection.lock().unwrap();
        connection.1.clear();
        connection.0.strip_prefix("http://127.0.0.1:").unwrap_or("0").to_string()
    };
    let helper = if is_personal_preview(app) {
        "skilldesk-personal-service"
    } else if is_preview(app) {
        "skilldesk-preview-service"
    } else {
        "skilldesk-service"
    };
    let (mut rx, child) = app.shell().sidecar(helper)?
        .env("SKILL_DESK_DEV_MODE", if cfg!(debug_assertions) { "1" } else { "0" })
        .args(["--desktop", "--port", &port, "--parent-pid", &std::process::id().to_string()]).spawn()?;
    *slot = Some(child);
    let window = window.clone();
    tauri::async_runtime::spawn(async move {
        let app = window.app_handle();
        let updates = app.state::<updates::Updates>();
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => {
                    let line = String::from_utf8_lossy(&bytes);
                    if let Some(token) = line.trim().strip_prefix("Skill-Desk control: ") {
                        updates.connection.lock().unwrap().1 = token.to_string();
                    }
                    if let Some(url) = line.trim().strip_prefix("Skill-Desk: http://127.0.0.1:") {
                        if let Ok(port) = url.parse::<u16>() {
                            let url = format!("http://127.0.0.1:{port}");
                            updates.connection.lock().unwrap().0 = url.clone();
                            if let Ok(url) = url.parse() { let _ = window.navigate(url); }
                        }
                    }
                }
                CommandEvent::Terminated(_) => break,
                _ => {}
            }
        }
        if app.state::<Service>().0.lock().unwrap().take().is_none() { return; }
        let _ = window.eval("window.rememberLibrary?.()");
        let retry = app.state::<Mutex<restart::Restart>>().lock().unwrap().unexpected();
        if !retry || launch_service(app, &window).is_err() { offline(&window); }
    });
    Ok(())
}
fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::Updates::default())
        .invoke_handler(tauri::generate_handler![updates::update_status,updates::update_check,updates::update_install])
        .on_page_load(|window, page| {
            if window.label() == "main" {
                if let Some(quick) = window.try_state::<QuickMenu>() {
                    let ready = page.url().host_str() == Some("127.0.0.1")
                        && matches!(page.event(), tauri::webview::PageLoadEvent::Finished);
                    let _ = quick.0.set_enabled(ready);
                }
            }
            if window.label()=="main" && !is_preview(window.app_handle()) { updates::sync_button(window.app_handle()); }
            // Explicit debug-only test entrypoint. No remote page can choose a script.
            #[cfg(debug_assertions)]
            if std::env::var("SKILL_DESK_TEST_MODE").as_deref()==Ok("1") {
                if let Ok(url)=window.url() {
                    if url.host_str()==Some("127.0.0.1") {
                        if let Ok(path)=std::env::var("SKILL_DESK_NATIVE_TEST_SCRIPT") {
                            if let Ok(script)=std::fs::read_to_string(path) { let _=window.eval(&script); }
                        }
                    }
                }
            }
        })
        .manage(Mutex::new(restart::Restart::default()))
        .manage(Service(Mutex::new(None)))
        .setup(|app| {
            let preview = is_preview(app.handle());
            let title = if is_personal_preview(app.handle()) {
                "Skill-Desk Personal Preview"
            } else if preview {
                "Skill-Desk Preview"
            } else {
                "Skill-Desk"
            };
            let navigation_app=app.handle().clone();
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title(title).inner_size(1180.0, 800.0).min_inner_size(390.0, 560.0)
                // Let the page receive dropped files through HTML5, including on WebView2.
                .disable_drag_drop_handler()
                .icon(app.default_window_icon().unwrap().clone())?
                .on_navigation(move |url| {
                    if url.scheme() != "skilldesk" { return true; }
                    match url.host_str() {
                        Some("updates") if !preview => updates::open(&navigation_app),
                        Some("restart") => {
                            if let Some(window) = navigation_app.get_webview_window("main") {
                                if launch_service(&navigation_app, &window).is_err() { offline(&window); }
                            }
                        }
                        _ => {}
                    }
                    false
                }).build()?;
            let open = MenuItem::with_id(app, "open", format!("Open {title}"), true, None::<&str>)?;
            let quick = MenuItem::with_id(app, "quick", "Quick switcher…", false, None::<&str>)?;
            app.manage(QuickMenu(quick.clone()));
            let hide = MenuItem::with_id(app, "hide", "Hide to tray", true, None::<&str>)?;
            let update_menu = MenuItem::with_id(app, "updates", "Check for updates", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", format!("Quit {title}"), true, None::<&str>)?;
            let menu = if preview {
                Menu::with_items(app, &[&open, &quick, &hide, &quit])?
            } else {
                Menu::with_items(app, &[&open, &quick, &hide, &update_menu, &quit])?
            };
            TrayIconBuilder::new().icon(app.default_window_icon().unwrap().clone())
                .tooltip(title).menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show(app),
                    "quick" => {
                        show(app);
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.eval("window.QuickSkills?.open()");
                        }
                    }
                    "updates" => updates::open(app),
                    "hide" => { if let Some(w) = app.get_webview_window("main") { let _ = w.hide(); } },
                    "quit" => request_quit(app),
                    _ => {}
                })
                .build(app)?;
            launch_service(app.handle(), &window)?;
            if !preview { updates::automatic(app.handle().clone()); }
            // Closing the last window quits; background residency is not forced.
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label()=="main" {
                    api.prevent_close();
                    request_quit(window.app_handle());
                }
            }
        })
        .build(tauri::generate_context!()).expect("Could not start Skill-Desk");
    app.run(|app, event| {
        if matches!(event, tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit) {
            stop(app);
        }
    });
}

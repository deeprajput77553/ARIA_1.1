use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::{PermissionKind, PermissionResponse},
    Emitter, Manager, RunEvent, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

mod win_notifications;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

struct BackendProcessState {
    child: Mutex<Option<Child>>,
}

struct DesktopPrefsState {
    close_to_tray: AtomicBool,
}

fn is_port_open(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
}

fn check_existing_supervisor_healthy(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(300)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(400)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(400)));
    let req = format!(
        "GET /__supervisor/status HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
        port
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut buf = String::new();
    let _ = stream.read_to_string(&mut buf);
    // Healthy if awake, starting, or deliberately sleeping; stale/zombie if stopped or non-Aria listener
    buf.contains("\"state\":\"awake\"")
        || buf.contains("\"state\":\"starting\"")
        || buf.contains("\"sleeping\":true")
}

#[cfg(target_os = "windows")]
fn kill_port_owner(port: u16) {
    let script = format!(
        "Get-NetTCPConnection -LocalPort {} -State Listen -ErrorAction SilentlyContinue | ForEach-Object {{ Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }}",
        port
    );
    let mut ps = Command::new("powershell");
    ps.args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let _ = ps.status();
}

fn strip_verbatim(path: PathBuf) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(stripped) = s.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        path
    }
}

fn find_aria_root(app: &tauri::AppHandle) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(res_dir) = app.path().resource_dir() {
        let res_dir = strip_verbatim(res_dir);
        candidates.push(res_dir.clone());
        candidates.push(res_dir.join("_up_"));
    }

    if let Ok(exe_path) = std::env::current_exe() {
        let mut cur: Option<&Path> = exe_path.parent();
        for _ in 0..6 {
            if let Some(dir) = cur {
                candidates.push(dir.to_path_buf());
                cur = dir.parent();
            }
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd);
    }

    candidates
        .into_iter()
        .find(|dir| dir.join("server").join("supervisor.js").exists())
}

fn find_win_sdk_exe(app: &tauri::AppHandle, root: &Path) -> Option<PathBuf> {
    let mut candidates = vec![
        root.join("win-sdk").join("AriaWinSdk.exe"),
        root.join("AriaWinSdk.exe"),
        root.join("native")
            .join("AriaWinSdk")
            .join("bin")
            .join("Release")
            .join("net8.0-windows10.0.19041.0")
            .join("AriaWinSdk.exe"),
        root.join("native")
            .join("AriaWinSdk")
            .join("bin")
            .join("Release")
            .join("net8.0-windows")
            .join("AriaWinSdk.exe"),
        root.join("native")
            .join("AriaWinSdk")
            .join("bin")
            .join("Debug")
            .join("net8.0-windows10.0.19041.0")
            .join("AriaWinSdk.exe"),
    ];

    if let Ok(res_dir) = app.path().resource_dir() {
        let res_dir = strip_verbatim(res_dir);
        candidates.push(res_dir.join("win-sdk").join("AriaWinSdk.exe"));
        candidates.push(res_dir.join("AriaWinSdk.exe"));
    }

    candidates.into_iter().find(|p| p.exists())
}

fn is_dir_writable(dir: &Path) -> bool {
    let probe = dir.join(".aria_write_probe");
    match std::fs::OpenOptions::new().create(true).write(true).open(&probe) {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

fn ensure_writable_server_dir(app: &tauri::AppHandle, src_server_dir: &Path) -> PathBuf {
    if is_dir_writable(src_server_dir) {
        return src_server_dir.to_path_buf();
    }

    if let Ok(local_data) = app.path().app_local_data_dir() {
        let target_server = local_data.join("runtime-server");
        if let Ok(()) = std::fs::create_dir_all(&target_server) {
            #[cfg(target_os = "windows")]
            {
                let mut rc = Command::new("robocopy");
                rc.args([
                    &src_server_dir.to_string_lossy().to_string(),
                    &target_server.to_string_lossy().to_string(),
                    "/E",
                    "/XO",
                    "/NFL",
                    "/NDL",
                    "/NJH",
                    "/NJS",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
                let _ = rc.status();
            }
            if target_server.join("supervisor.js").exists() {
                return target_server;
            }
        }
    }

    src_server_dir.to_path_buf()
}

fn start_backend_if_needed(app: &tauri::AppHandle, notif_bridge_url: Option<&str>) -> Option<Child> {
    if is_port_open(4200) {
        if check_existing_supervisor_healthy(4200) {
            return None;
        }
        #[cfg(target_os = "windows")]
        {
            kill_port_owner(4200);
            std::thread::sleep(Duration::from_millis(350));
        }
    }

    let root = find_aria_root(app)?;
    let raw_server_dir = root.join("server");
    if !raw_server_dir.join("supervisor.js").exists() {
        return None;
    }

    let server_dir = ensure_writable_server_dir(app, &raw_server_dir);
    let supervisor_js = server_dir.join("supervisor.js");
    if !supervisor_js.exists() {
        return None;
    }

    let node_bin = [
        root.join("runtime").join("node.exe"),
        root.join("node.exe"),
    ]
    .into_iter()
    .find(|p| p.exists())
    .unwrap_or_else(|| PathBuf::from("node"));

    let mut cmd = Command::new(node_bin);
    cmd.arg(&supervisor_js)
        .current_dir(&server_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    if let Some(sdk_exe) = find_win_sdk_exe(app, &root) {
        cmd.env("ARIA_WIN_SDK_PATH", sdk_exe);
    }
    if let Some(bridge_url) = notif_bridge_url {
        cmd.env("ARIA_WIN_NOTIFICATIONS_URL", bridge_url);
    }

    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    cmd.spawn().ok()
}

fn stop_managed_backend(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<BackendProcessState>() {
        if let Ok(mut guard) = state.child.lock() {
            if let Some(mut child) = guard.take() {
                let pid = child.id();
                #[cfg(target_os = "windows")]
                {
                    let mut tk = Command::new("taskkill");
                    tk.args(["/PID", &pid.to_string(), "/T", "/F"])
                        .creation_flags(CREATE_NO_WINDOW)
                        .stdin(Stdio::null())
                        .stdout(Stdio::null())
                        .stderr(Stdio::null());
                    let _ = tk.status();
                }
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

#[tauri::command]
fn toggle_mini_orb(app: tauri::AppHandle) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("mini-orb") {
        let visible = win.is_visible().map_err(|e| e.to_string())?;
        if visible {
            win.hide().map_err(|e| e.to_string())?;
            Ok(false)
        } else {
            win.show().map_err(|e| e.to_string())?;
            let _ = win.set_focus();
            Ok(true)
        }
    } else {
        Err("mini-orb window not found".into())
    }
}

#[tauri::command]
fn show_main_dashboard(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        win.show().map_err(|e| e.to_string())?;
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
    Ok(())
}

#[tauri::command]
fn get_desktop_app_settings(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let close_to_tray = app
        .try_state::<DesktopPrefsState>()
        .map(|s| s.close_to_tray.load(Ordering::Relaxed))
        .unwrap_or(true);
    let mini_orb_visible = app
        .get_webview_window("mini-orb")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);

    Ok(serde_json::json!({
        "autostart": autostart_enabled,
        "closeToTray": close_to_tray,
        "miniOrbVisible": mini_orb_visible,
        "packageIdentity": win_notifications::has_package_identity()
    }))
}

#[tauri::command]
fn set_desktop_app_settings(
    app: tauri::AppHandle,
    autostart: Option<bool>,
    close_to_tray: Option<bool>,
) -> Result<serde_json::Value, String> {
    if let Some(enable) = autostart {
        if enable {
            let _ = app.autolaunch().enable();
        } else {
            let _ = app.autolaunch().disable();
        }
    }
    if let Some(tray) = close_to_tray {
        if let Some(state) = app.try_state::<DesktopPrefsState>() {
            state.close_to_tray.store(tray, Ordering::Relaxed);
        }
    }
    get_desktop_app_settings(app)
}

#[tauri::command]
fn get_windows_notifications(app: tauri::AppHandle, limit: Option<usize>) -> serde_json::Value {
    win_notifications::read_windows_notifications(&app, limit.unwrap_or(15))
}

#[tauri::command]
fn quit_aria_app(app: tauri::AppHandle) {
    win_notifications::cleanup_bridge_discovery(&app);
    stop_managed_backend(&app);
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "windows")]
    {
        let skip_relaunch = std::env::args().any(|a| a == "--no-relaunch")
            || std::env::var("ARIA_NO_RELAUNCH").as_deref() == Ok("1");
        if !skip_relaunch
            && !win_notifications::has_package_identity()
            && win_notifications::is_packaged_identity_registered()
        {
            if let Ok(mut child) = Command::new("explorer.exe")
                .arg(r"shell:AppsFolder\Aria.DesktopApp_a51mam56chz96!AriaApp")
                .spawn()
            {
                let _ = child.try_wait();
                return;
            }
        }
    }

    let app = tauri::Builder::default()
        .manage(BackendProcessState {
            child: Mutex::new(None),
        })
        .manage(DesktopPrefsState {
            close_to_tray: AtomicBool::new(true),
        })
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .on_permission_request(|_, kind| match kind {
            PermissionKind::Microphone
            | PermissionKind::Notifications
            | PermissionKind::ClipboardRead
            | PermissionKind::Autoplay => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                            let _ = app.emit("aria:global-wake", ());
                        }
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            toggle_mini_orb,
            show_main_dashboard,
            get_desktop_app_settings,
            set_desktop_app_settings,
            get_windows_notifications,
            quit_aria_app
        ])
        .setup(|app| {
            let handle = app.handle();
            let notif_bridge_url = win_notifications::start_notification_bridge(handle.clone());
            if let Some(child) = start_backend_if_needed(handle, notif_bridge_url.as_deref()) {
                if let Some(state) = handle.try_state::<BackendProcessState>() {
                    if let Ok(mut guard) = state.child.lock() {
                        *guard = Some(child);
                    }
                }
            }

            // Register Ctrl+Space global wake shortcut
            let wake_shortcut = Shortcut::new(Some(Modifiers::CONTROL), Code::Space);
            let _ = app.global_shortcut().register(wake_shortcut);

            // Build System Tray menu
            let show_item = MenuItem::with_id(app, "show", "Open Dashboard", true, None::<&str>)?;
            let orb_item = MenuItem::with_id(app, "mini_orb", "Toggle Mini-Orb", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Stop Background & Quit Aria", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &orb_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Aria — Workflow AI")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                    "mini_orb" => {
                        let _ = toggle_mini_orb(app.clone());
                    }
                    "quit" => {
                        win_notifications::cleanup_bridge_discovery(app);
                        stop_managed_backend(app);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _ = tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let close_to_tray = window
                        .app_handle()
                        .try_state::<DesktopPrefsState>()
                        .map(|s| s.close_to_tray.load(Ordering::Relaxed))
                        .unwrap_or(true);
                    if close_to_tray {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Aria Desktop");

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit) {
            win_notifications::cleanup_bridge_discovery(app_handle);
            stop_managed_backend(app_handle);
        }
    });
}

#[cfg(target_os = "windows")]
mod imp {
    use std::fs;
    use std::io::{BufRead, BufReader, Write};
    use std::net::{SocketAddr, TcpListener, TcpStream};
    use std::path::PathBuf;
    use std::sync::mpsc;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use tauri::Manager;
    use windows::core::w;
    use windows::ApplicationModel::AppInfo;
    use windows::Foundation::TypedEventHandler;
    use windows::UI::Notifications::Management::{
        UserNotificationListener, UserNotificationListenerAccessStatus,
    };
    use windows::UI::Notifications::{
        KnownNotificationBindings, NotificationKinds, UserNotification,
        UserNotificationChangedEventArgs,
    };
    use windows::Win32::Foundation::{APPMODEL_ERROR_NO_PACKAGE, ERROR_INSUFFICIENT_BUFFER};
    use windows::Win32::Storage::Packaging::Appx::{
        GetCurrentPackageFullName, GetPackagesByPackageFamily,
    };
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

    const BRIDGE_FILE_NAME: &str = "win-notifications-bridge.json";

    fn bridge_file_path(app: &tauri::AppHandle) -> Option<PathBuf> {
        app.path()
            .app_local_data_dir()
            .ok()
            .map(|dir| dir.join(BRIDGE_FILE_NAME))
    }

    pub fn has_package_identity() -> bool {
        let mut len: u32 = 0;
        let err = unsafe { GetCurrentPackageFullName(&mut len, None) };
        err != APPMODEL_ERROR_NO_PACKAGE
    }

    pub fn is_packaged_identity_registered() -> bool {
        let mut count: u32 = 0;
        let mut buf_len: u32 = 0;
        let err = unsafe {
            GetPackagesByPackageFamily(
                w!("Aria.DesktopApp_a51mam56chz96"),
                &mut count,
                None,
                &mut buf_len,
                None,
            )
        };
        err == ERROR_INSUFFICIENT_BUFFER || count > 0
    }

    fn init_winrt_mta() {
        unsafe {
            let _ = RoInitialize(RO_INIT_MULTITHREADED);
        }
    }

    fn request_access_via_ui_thread(
        app: &tauri::AppHandle,
    ) -> Result<UserNotificationListenerAccessStatus, String> {
        let (tx, rx) =
            mpsc::sync_channel::<Result<UserNotificationListenerAccessStatus, String>>(1);

        app.run_on_main_thread(move || {
            let tx_done = tx.clone();
            let start_res = UserNotificationListener::Current()
                .and_then(|l| l.RequestAccessAsync())
                .and_then(|op| {
                    op.when(move |res| {
                        let _ = tx_done.send(res.map_err(|e| format!("{e}")));
                    })
                });
            if let Err(err) = start_res {
                let _ = tx.send(Err(format!("{err}")));
            }
        })
        .map_err(|e| format!("Failed to dispatch RequestAccessAsync to UI thread: {e}"))?;

        rx.recv_timeout(Duration::from_secs(30))
            .map_err(|_| "Timed out waiting for Windows notification access prompt".to_string())?
    }

    fn extract_notification_item(item: &UserNotification) -> Option<(i64, serde_json::Value)> {
        let app_name = item
            .AppInfo()
            .and_then(|info: AppInfo| info.DisplayInfo())
            .and_then(|di| di.DisplayName())
            .map(|s| s.to_string_lossy())
            .unwrap_or_else(|_| "Windows App".to_string());

        if app_name.eq_ignore_ascii_case("Aria") {
            return None;
        }

        let mut title = String::new();
        let mut body_parts: Vec<String> = Vec::new();
        if let Ok(notif) = item.Notification() {
            if let Ok(visual) = notif.Visual() {
                if let Ok(template) = KnownNotificationBindings::ToastGeneric() {
                    if let Ok(binding) = visual.GetBinding(&template) {
                        if let Ok(texts) = binding.GetTextElements() {
                            for (idx, text_el) in texts.into_iter().enumerate() {
                                let txt = text_el
                                    .Text()
                                    .map(|t| t.to_string_lossy().trim().to_string())
                                    .unwrap_or_default();
                                if txt.is_empty() {
                                    continue;
                                }
                                if idx == 0 && title.is_empty() {
                                    title = txt;
                                } else {
                                    body_parts.push(txt);
                                }
                            }
                        }
                    }
                }
            }
        }

        let universal_time = item
            .CreationTime()
            .map(|dt| dt.UniversalTime)
            .unwrap_or(0);
        // Windows FILETIME epoch (1601-01-01) -> Unix epoch (1970-01-01) in 100ns ticks
        const FILETIME_UNIX_EPOCH_TICKS: i64 = 116_444_736_000_000_000;
        let received_at_ms = if universal_time > FILETIME_UNIX_EPOCH_TICKS {
            (universal_time - FILETIME_UNIX_EPOCH_TICKS) / 10_000
        } else {
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0)
        };

        let id = item.Id().unwrap_or(0).to_string();
        let body = body_parts.join(" ");

        Some((
            universal_time,
            serde_json::json!({
                "id": id,
                "appName": app_name,
                "sourceName": app_name,
                "title": title,
                "body": body,
                "receivedAtMs": received_at_ms
            }),
        ))
    }

    pub fn read_windows_notifications(app: &tauri::AppHandle, limit: usize) -> serde_json::Value {
        init_winrt_mta();

        if !has_package_identity() {
            return serde_json::json!({
                "available": false,
                "needsPackageIdentity": true,
                "status": "no_package_identity",
                "reason": "Launch Aria from the Start Menu packaged entry (Aria.DesktopApp) so Windows grants Notification Access inside the same Aria app.",
                "notifications": []
            });
        }

        let listener = match UserNotificationListener::Current() {
            Ok(l) => l,
            Err(e) => {
                return serde_json::json!({
                    "available": false,
                    "needsPackageIdentity": false,
                    "status": "listener_unavailable",
                    "reason": format!("UserNotificationListener is unavailable: {e}"),
                    "notifications": []
                });
            }
        };

        let mut access = match listener.GetAccessStatus() {
            Ok(s) => s,
            Err(e) => {
                return serde_json::json!({
                    "available": false,
                    "needsPackageIdentity": false,
                    "status": "status_error",
                    "reason": format!("Could not query Windows notification access: {e}"),
                    "notifications": []
                });
            }
        };

        if access == UserNotificationListenerAccessStatus::Unspecified {
            match request_access_via_ui_thread(app) {
                Ok(new_status) => access = new_status,
                Err(err_msg) => {
                    return serde_json::json!({
                        "available": false,
                        "needsPackageIdentity": false,
                        "status": "request_error",
                        "reason": err_msg,
                        "notifications": []
                    });
                }
            }
        }

        if access != UserNotificationListenerAccessStatus::Allowed {
            let status_label = if access == UserNotificationListenerAccessStatus::Denied {
                "denied"
            } else {
                "unspecified"
            };
            return serde_json::json!({
                "available": false,
                "needsPackageIdentity": false,
                "status": status_label,
                "reason": format!("Windows notification access is {status_label}. Enable Notification access for Aria in Windows Settings -> Privacy & security -> Notifications."),
                "notifications": []
            });
        }

        let raw_list = match listener
            .GetNotificationsAsync(NotificationKinds::Toast)
            .and_then(|op| op.join())
        {
            Ok(list) => list,
            Err(e) => {
                return serde_json::json!({
                    "available": false,
                    "needsPackageIdentity": false,
                    "status": "read_error",
                    "reason": format!("Failed to read Windows notifications: {e}"),
                    "notifications": []
                });
            }
        };

        let mut collected: Vec<(i64, serde_json::Value)> = Vec::new();
        for item in &raw_list {
            if let Some(entry) = extract_notification_item(&item) {
                collected.push(entry);
            }
        }
        collected.sort_by(|a, b| b.0.cmp(&a.0));
        let notifications: Vec<serde_json::Value> = collected
            .into_iter()
            .take(limit.clamp(1, 50))
            .map(|(_, val)| val)
            .collect();

        serde_json::json!({
            "available": true,
            "needsPackageIdentity": false,
            "status": "allowed",
            "count": notifications.len(),
            "notifications": notifications
        })
    }

    fn parse_limit_from_request(request_line: &str) -> usize {
        let path_part = request_line.split_whitespace().nth(1).unwrap_or("");
        if let Some((_, query)) = path_part.split_once('?') {
            for pair in query.split('&') {
                if let Some((k, v)) = pair.split_once('=') {
                    if k == "limit" {
                        if let Ok(parsed) = v.parse::<usize>() {
                            return parsed.clamp(1, 50);
                        }
                    }
                }
            }
        }
        15
    }

    pub fn write_bridge_discovery(app: &tauri::AppHandle, url: &str) {
        if let Some(path) = bridge_file_path(app) {
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let payload = serde_json::json!({
                "url": url,
                "pid": std::process::id(),
                "packageIdentity": has_package_identity(),
                "updatedAt": SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0)
            });
            let _ = fs::write(path, payload.to_string());
        }
    }

    pub fn cleanup_bridge_discovery(app: &tauri::AppHandle) {
        if let Some(path) = bridge_file_path(app) {
            if let Ok(raw) = fs::read_to_string(&path) {
                if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if parsed.get("pid").and_then(|v| v.as_u64()) == Some(std::process::id() as u64) {
                        let _ = fs::remove_file(&path);
                    }
                }
            }
        }
    }

    fn make_notif_key(item: &serde_json::Value) -> String {
        let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("");
        let source = item.get("sourceName").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
        let title = item.get("title").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
        let body = item.get("body").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
        format!("{source}|{id}|{title}|{body}")
    }

    fn post_notification_to_backend(item: &serde_json::Value) {
        let addr = SocketAddr::from(([127, 0, 0, 1], 4200));
        let body = item.to_string();
        if let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(300)) {
            let _ = stream.set_write_timeout(Some(Duration::from_millis(400)));
            let req = format!(
                "POST /api/notifications/ingest HTTP/1.1\r\nHost: 127.0.0.1:4200\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = stream.write_all(req.as_bytes());
        }
    }

    fn sync_new_notifications(
        app: &tauri::AppHandle,
        seen: &std::sync::Mutex<std::collections::HashSet<String>>,
        seed_only: bool,
    ) {
        let snap = read_windows_notifications(app, 15);
        if snap.get("available").and_then(|v| v.as_bool()) != Some(true) {
            return;
        }
        let Some(items) = snap.get("notifications").and_then(|v| v.as_array()) else {
            return;
        };
        let mut to_push = Vec::new();
        if let Ok(mut guard) = seen.lock() {
            for item in items.iter().rev() {
                let key = make_notif_key(item);
                if guard.insert(key) && !seed_only {
                    to_push.push(item.clone());
                }
            }
            if guard.len() > 200 {
                guard.clear();
                for item in items {
                    guard.insert(make_notif_key(item));
                }
            }
        }
        for item in to_push {
            post_notification_to_backend(&item);
        }
    }

    fn subscribe_notification_changed(app: &tauri::AppHandle) {
        if !has_package_identity() {
            return;
        }
        let app_clone = app.clone();
        std::thread::spawn(move || {
            init_winrt_mta();
            let seen = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashSet::<String>::new()));
            let mut seeded = false;
            let mut _token_holder: Option<(UserNotificationListener, i64)> = None;

            loop {
                let listener_opt = UserNotificationListener::Current().ok();
                let allowed = listener_opt
                    .as_ref()
                    .and_then(|l| l.GetAccessStatus().ok())
                    == Some(UserNotificationListenerAccessStatus::Allowed);

                if allowed {
                    if !seeded {
                        // Seed existing notifications so Aria doesn't announce old history on launch
                        sync_new_notifications(&app_clone, &seen, true);
                        seeded = true;
                    } else {
                        sync_new_notifications(&app_clone, &seen, false);
                    }

                    if _token_holder.is_none() {
                        if let Some(listener) = listener_opt {
                            let app_cb = app_clone.clone();
                            let seen_cb = seen.clone();
                            let handler = TypedEventHandler::<
                                UserNotificationListener,
                                UserNotificationChangedEventArgs,
                            >::new(move |_sender, _args| {
                                let app_inner = app_cb.clone();
                                let seen_inner = seen_cb.clone();
                                std::thread::spawn(move || sync_new_notifications(&app_inner, &seen_inner, false));
                                Ok(())
                            });
                            if let Ok(token) = listener.NotificationChanged(&handler) {
                                _token_holder = Some((listener, token));
                            }
                        }
                    }
                }

                std::thread::sleep(Duration::from_secs(4));
            }
        });
    }

    pub fn start_notification_bridge(app: tauri::AppHandle) -> Option<String> {
        let listener = TcpListener::bind("127.0.0.1:0").ok()?;
        let port = listener.local_addr().ok()?.port();
        let url = format!("http://127.0.0.1:{}/notifications", port);

        write_bridge_discovery(&app, &url);
        subscribe_notification_changed(&app);

        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else {
                    continue;
                };
                let app_clone = app.clone();
                std::thread::spawn(move || {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                    let mut req_line = String::new();
                    {
                        let mut reader = BufReader::new(&stream);
                        let _ = reader.read_line(&mut req_line);
                    }

                    let (status, body) = if req_line.contains("/health") {
                        (
                            "200 OK",
                            serde_json::json!({
                                "ok": true,
                                "packageIdentity": has_package_identity()
                            })
                            .to_string(),
                        )
                    } else {
                        let limit = parse_limit_from_request(&req_line);
                        ("200 OK", read_windows_notifications(&app_clone, limit).to_string())
                    };

                    let resp = format!(
                        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = stream.write_all(resp.as_bytes());
                    let _ = stream.flush();
                });
            }
        });

        Some(url)
    }
}

#[cfg(target_os = "windows")]
pub use imp::{
    cleanup_bridge_discovery, has_package_identity, is_packaged_identity_registered,
    read_windows_notifications, start_notification_bridge,
};

#[cfg(not(target_os = "windows"))]
pub fn has_package_identity() -> bool {
    false
}

#[cfg(not(target_os = "windows"))]
pub fn is_packaged_identity_registered() -> bool {
    false
}

#[cfg(not(target_os = "windows"))]
pub fn read_windows_notifications(_app: &tauri::AppHandle, _limit: usize) -> serde_json::Value {
    serde_json::json!({
        "available": false,
        "needsPackageIdentity": false,
        "status": "unsupported_os",
        "reason": "Windows Notification Listener is only supported on Windows.",
        "notifications": []
    })
}

#[cfg(not(target_os = "windows"))]
pub fn start_notification_bridge(_app: tauri::AppHandle) -> Option<String> {
    None
}

#[cfg(not(target_os = "windows"))]
pub fn cleanup_bridge_discovery(_app: &tauri::AppHandle) {}

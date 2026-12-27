use clean_core::is_path_within_roots;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StartupItem {
    pub id: String,
    pub label: String,
    pub program: Option<String>,
    pub plist_path: PathBuf,
    pub scope: String, // "UserAgent" | "GlobalAgent" | "GlobalDaemon"
    pub enabled: bool,
    pub run_at_load: bool,
    pub is_orphaned: bool,
    pub is_apple_system: bool,
    pub can_toggle: bool,
    pub reason: String,
}

/// Scans macOS LaunchAgents and LaunchDaemons to list startup / background items
/// and highlight orphaned user launch agents whose target binary no longer exists.
pub fn scan_startup_items(home: Option<&Path>) -> Vec<StartupItem> {
    let mut out = Vec::new();

    if let Some(h) = home {
        let user_agents = h.join("Library/LaunchAgents");
        out.extend(scan_startup_dir(&user_agents, "UserAgent", true));
    }
    out.extend(scan_startup_dir(
        Path::new("/Library/LaunchAgents"),
        "GlobalAgent",
        false,
    ));
    out.extend(scan_startup_dir(
        Path::new("/Library/LaunchDaemons"),
        "GlobalDaemon",
        false,
    ));

    sort_startup_items(&mut out);
    out
}

/// Scans a single LaunchAgents/LaunchDaemons directory for `.plist` definitions.
pub fn scan_startup_dir(dir: &Path, scope: &str, dir_can_toggle: bool) -> Vec<StartupItem> {
    let mut items = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return items;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let is_plist = path
            .extension()
            .and_then(|s| s.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("plist"));
        if !is_plist {
            continue;
        }

        let fallback_label = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("unknown")
            .to_string();

        let Ok(val) = plist::Value::from_file(&path) else {
            continue;
        };
        let Some(dict) = val.as_dictionary() else {
            continue;
        };

        let label = dict
            .get("Label")
            .and_then(|v| v.as_string())
            .map(str::to_string)
            .unwrap_or(fallback_label);

        let program = dict
            .get("Program")
            .and_then(|v| v.as_string())
            .map(str::to_string)
            .or_else(|| {
                dict.get("ProgramArguments")
                    .and_then(|v| v.as_array())
                    .and_then(|arr| arr.first())
                    .and_then(|v| v.as_string())
                    .map(str::to_string)
            });

        let run_at_load = dict
            .get("RunAtLoad")
            .and_then(|v| v.as_boolean())
            .unwrap_or(false);

        let disabled = dict
            .get("Disabled")
            .and_then(|v| v.as_boolean())
            .unwrap_or(false);
        let enabled = !disabled;

        let is_apple_system = label.to_lowercase().starts_with("com.apple.");
        let can_toggle = dir_can_toggle && !is_apple_system;

        let is_orphaned = !is_apple_system
            && program
                .as_deref()
                .is_some_and(|p| p.starts_with('/') && !Path::new(p).exists());

        let reason = if is_apple_system {
            "Dịch vụ hệ thống Apple (được bảo vệ)".to_string()
        } else if is_orphaned {
            "Ứng dụng / file thực thi gốc không còn tồn tại (LaunchAgent mồ côi)".to_string()
        } else if !dir_can_toggle {
            "Dịch vụ toàn hệ thống (cần quyền quản trị để chỉnh sửa)".to_string()
        } else if run_at_load && enabled {
            "Tự khởi chạy cùng máy khi đăng nhập".to_string()
        } else if enabled {
            "Dịch vụ nền đang bật".to_string()
        } else {
            "Đã tắt khởi chạy cùng máy".to_string()
        };

        items.push(StartupItem {
            id: path.to_string_lossy().to_string(),
            label,
            program,
            plist_path: path,
            scope: scope.to_string(),
            enabled,
            run_at_load,
            is_orphaned,
            is_apple_system,
            can_toggle,
            reason,
        });
    }

    sort_startup_items(&mut items);
    items
}

fn sort_startup_items(items: &mut [StartupItem]) {
    items.sort_by(|a, b| {
        b.is_orphaned
            .cmp(&a.is_orphaned)
            .then_with(|| b.enabled.cmp(&a.enabled))
            .then_with(|| a.label.to_lowercase().cmp(&b.label.to_lowercase()))
    });
}

/// Enables or disables a user LaunchAgent `.plist` strictly inside `~/Library/LaunchAgents`.
/// Refuses system `com.apple.*` items and any path outside the user's LaunchAgents folder.
pub fn set_user_startup_item_enabled(
    plist_path: &Path,
    home: &Path,
    enabled: bool,
) -> Result<bool, String> {
    let user_agents_dir = home.join("Library/LaunchAgents");
    if !is_path_within_roots(plist_path, &[user_agents_dir]) {
        return Err("Chỉ được phép bật/tắt mục nằm trong ~/Library/LaunchAgents".to_string());
    }
    if !plist_path.is_file() {
        return Err("Không tìm thấy file cấu hình khởi động (.plist)".to_string());
    }

    let mut val = plist::Value::from_file(plist_path).map_err(|e| e.to_string())?;
    let dict = val
        .as_dictionary_mut()
        .ok_or_else(|| "File .plist không đúng định dạng Dictionary".to_string())?;

    if let Some(label) = dict.get("Label").and_then(|v| v.as_string()) {
        if label.to_lowercase().starts_with("com.apple.") {
            return Err("Không thể thay đổi dịch vụ hệ thống của Apple".to_string());
        }
    }

    dict.insert("Disabled".to_string(), plist::Value::Boolean(!enabled));
    val.to_file_xml(plist_path).map_err(|e| e.to_string())?;
    Ok(enabled)
}

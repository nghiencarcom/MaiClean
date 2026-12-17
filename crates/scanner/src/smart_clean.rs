use crate::walker::WalkedFile;
use chrono::{Duration, Utc};
use clean_core::{
    is_protected_personal_or_system_path, Evidence, FileCategory, FileEntry, Recoverability,
    RiskLevel,
};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use uuid::Uuid;

const MAX_SMART_CLEAN_ITEMS: usize = 600;
const MAX_LARGE_FILE_ITEMS: usize = 600;
const LARGE_FILE_MIN_FLOOR_BYTES: u64 = 50 * 1024 * 1024; // Always capture down to >= 50 MB so UI >= 50 MB filter works

#[derive(Debug, Clone)]
pub struct SmartCleanRules {
    pub large_file_threshold_bytes: u64,
    pub old_download_days: i64,
    pub old_log_days: i64,
}

impl Default for SmartCleanRules {
    fn default() -> Self {
        Self {
            large_file_threshold_bytes: 100 * 1024 * 1024, // 100 MB
            old_download_days: 30,
            old_log_days: 14,
        }
    }
}

pub fn classify_smart_clean_files(
    walked: &[WalkedFile],
    drive_id: &str,
    rules: &SmartCleanRules,
) -> Vec<FileEntry> {
    let now = Utc::now();
    let mut results = Vec::new();
    let mut large_results = Vec::new();
    let large_threshold = rules
        .large_file_threshold_bytes
        .min(LARGE_FILE_MIN_FLOOR_BYTES);
    // Group cache/log shards by top-level app folder so we never return tens of thousands of tiny files
    let mut grouped_dirs: HashMap<PathBuf, (u64, usize, FileCategory, String, String)> =
        HashMap::new();

    for f in walked {
        if f.is_cloud_only || f.is_hardlink_secondary {
            continue;
        }
        if is_protected_personal_or_system_path(&f.path) {
            continue;
        }

        let path_str = f.path.to_string_lossy().to_lowercase();
        let file_name = f
            .path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        let ext = f
            .path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();

        // Aggregate files inside Library/Caches/<app> or Library/Logs/<app>
        if let Some((group_dir, cat, reason, ev_kind)) =
            cache_or_log_group_root(&f.path, &path_str)
        {
            let entry = grouped_dirs
                .entry(group_dir)
                .or_insert((0, 0, cat, reason, ev_kind));
            entry.0 = entry.0.saturating_add(f.size_bytes);
            entry.1 = entry.1.saturating_add(1);
            continue;
        }

        let age_days = f
            .modified_at
            .map(|m| (now - m).num_days())
            .unwrap_or(0);

        // Skip individual files inside build caches (handled by Developer Clean)
        if path_str.contains("/node_modules/")
            || path_str.contains("\\node_modules\\")
            || path_str.contains("/target/debug/")
            || path_str.contains("/target/release/")
        {
            continue;
        }

        // 1. Browser Cache
        if is_browser_cache_path(&path_str) {
            results.push(make_entry(
                f,
                drive_id,
                FileCategory::BrowserCache,
                RiskLevel::Low,
                "Cache trình duyệt có thể tự tạo lại khi mở trang web",
                "browser_cache_dir",
                true,
            ));
            continue;
        }

        // 2. Temporary files
        if is_temp_file(&path_str, &file_name, &ext) {
            results.push(make_entry(
                f,
                drive_id,
                FileCategory::Temporary,
                RiskLevel::Low,
                "File tạm thời theo quy tắc phần mở rộng/thư mục tạm",
                "temp_pattern",
                true,
            ));
            continue;
        }

        // 3. System / App Logs
        if (ext == "log" || path_str.contains("/logs/") || path_str.contains("\\logs\\"))
            && age_days >= rules.old_log_days
        {
            results.push(make_entry(
                f,
                drive_id,
                FileCategory::SystemLog,
                RiskLevel::Low,
                &format!("Nhật ký cũ ({} ngày không cập nhật)", age_days),
                "old_log",
                true,
            ));
            continue;
        }

        // 4. Old Installers (.exe, .msi, .dmg, .pkg, .apk)
        if matches!(ext.as_str(), "exe" | "msi" | "dmg" | "pkg" | "apk") {
            results.push(make_entry(
                f,
                drive_id,
                FileCategory::OldInstaller,
                RiskLevel::Review,
                &format!("Gói cài đặt (.{}) — xem xét trước khi dọn", ext),
                "installer_extension",
                false,
            ));
            continue;
        }

        // 5. Old Downloads (always Review, never default selected)
        if (path_str.contains("/downloads/") || path_str.contains("\\downloads\\"))
            && f.modified_at
                .is_some_and(|m| now - m >= Duration::days(rules.old_download_days))
        {
            results.push(make_entry(
                f,
                drive_id,
                FileCategory::Download,
                RiskLevel::Review,
                &format!("File trong Downloads đã {} ngày — chỉ là gợi ý", age_days),
                "old_download",
                false,
            ));
            continue;
        }

        // 6. Large files (suggestion only, never default selected)
        if f.size_bytes >= large_threshold {
            large_results.push(make_entry(
                f,
                drive_id,
                FileCategory::LargeFile,
                RiskLevel::Review,
                "File dung lượng lớn — chỉ là gợi ý, không mặc nhiên là rác",
                "size_threshold",
                false,
            ));
        }
    }

    for (dir_path, (size_bytes, count, category, reason, ev_kind)) in grouped_dirs {
        if size_bytes == 0 {
            continue;
        }
        // Skip Apple system caches & Homebrew (Homebrew handled by Developer Clean)
        let dir_name = dir_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_lowercase();
        if dir_name.starts_with("com.apple.") || dir_name == "homebrew" {
            continue;
        }
        let detail = format!("{} ({} file)", reason, count);
        results.push(FileEntry {
            id: Uuid::new_v4().to_string(),
            path: dir_path,
            drive_id: drive_id.to_string(),
            size_bytes,
            modified_at: None,
            category,
            risk: RiskLevel::Low,
            recoverability: Recoverability::Trash,
            reason: detail.clone(),
            evidence: vec![Evidence {
                kind: ev_kind,
                detail,
                confidence_score: 90,
            }],
            is_hardlink_secondary: false,
            inode_key: None,
            is_cloud_only: false,
            selected_by_default: true,
            duplicate_group_id: None,
            is_kept_copy: false,
            project_name: None,
            image_width: None,
            image_height: None,
            project_last_active_days: None,
            is_active_project: false,
            last_used_at: None,
        });
    }

    results.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    results.truncate(MAX_SMART_CLEAN_ITEMS);

    large_results.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    large_results.truncate(MAX_LARGE_FILE_ITEMS);

    results.extend(large_results);
    results
}

fn cache_or_log_group_root(
    path: &Path,
    path_lower: &str,
) -> Option<(PathBuf, FileCategory, String, String)> {
    let mut cur = path.parent();
    while let Some(dir) = cur {
        if let Some(parent) = dir.parent() {
            let parent_name = parent
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_lowercase();
            let grand_name = parent
                .parent()
                .and_then(|gp| gp.file_name())
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_lowercase();

            if parent_name == "caches" && grand_name == "library" {
                let is_browser = is_browser_cache_path(path_lower);
                return Some((
                    dir.to_path_buf(),
                    if is_browser {
                        FileCategory::BrowserCache
                    } else {
                        FileCategory::Temporary
                    },
                    if is_browser {
                        "Thư mục cache trình duyệt có thể tự tạo lại".to_string()
                    } else {
                        "Thư mục cache ứng dụng có thể tự tạo lại".to_string()
                    },
                    if is_browser {
                        "browser_cache_dir".to_string()
                    } else {
                        "app_cache_dir".to_string()
                    },
                ));
            }
            if parent_name == "logs" && grand_name == "library" {
                return Some((
                    dir.to_path_buf(),
                    FileCategory::SystemLog,
                    "Thư mục nhật ký ứng dụng".to_string(),
                    "app_log_dir".to_string(),
                ));
            }
        }
        cur = dir.parent();
    }
    None
}

fn is_browser_cache_path(path_lower: &str) -> bool {
    (path_lower.contains("google/chrome")
        || path_lower.contains("google\\chrome")
        || path_lower.contains("firefox/profiles")
        || path_lower.contains("microsoft/edge")
        || path_lower.contains("safari"))
        && (path_lower.contains("/cache")
            || path_lower.contains("\\cache")
            || path_lower.contains("/code cache")
            || path_lower.contains("\\code cache")
            || path_lower.contains("cache2/entries"))
}

fn is_temp_file(path_lower: &str, name_lower: &str, ext_lower: &str) -> bool {
    matches!(ext_lower, "tmp" | "temp" | "bak" | "dmp" | "crdownload" | "part")
        || name_lower == ".ds_store"
        || name_lower == "thumbs.db"
        || path_lower.contains("/tmp/")
        || path_lower.contains("\\temp\\")
        || path_lower.contains("/caches/")
}

fn make_entry(
    f: &WalkedFile,
    drive_id: &str,
    category: FileCategory,
    risk: RiskLevel,
    reason: &str,
    evidence_kind: &str,
    selected_by_default: bool,
) -> FileEntry {
    FileEntry {
        id: Uuid::new_v4().to_string(),
        path: f.path.clone(),
        drive_id: drive_id.to_string(),
        size_bytes: f.size_bytes,
        modified_at: f.modified_at,
        category,
        risk,
        recoverability: Recoverability::Trash,
        reason: reason.to_string(),
        evidence: vec![Evidence {
            kind: evidence_kind.to_string(),
            detail: reason.to_string(),
            confidence_score: if risk == RiskLevel::Low { 90 } else { 70 },
        }],
        is_hardlink_secondary: f.is_hardlink_secondary,
        inode_key: f.inode_key,
        is_cloud_only: f.is_cloud_only,
        selected_by_default,
        duplicate_group_id: None,
        is_kept_copy: false,
        project_name: None,
        image_width: None,
        image_height: None,
        project_last_active_days: None,
        is_active_project: false,
        last_used_at: f.modified_at,
    }
}

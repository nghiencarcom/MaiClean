use clean_core::{
    classify_leftover_component, AppComponentEntry, AppComponentKind, Evidence, InstalledApp,
    Recoverability,
};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct LeftoverCandidate {
    pub app_name_guess: String,
    pub bundle_or_package_id: Option<String>,
    pub component: AppComponentEntry,
}

/// Scans common residual directories (e.g. Caches, Logs, Application Support, AppData)
/// for items that do NOT correspond to any currently installed app, recording explicit evidence.
pub fn scan_app_leftovers(
    residual_roots: &[PathBuf],
    installed_apps: &[InstalledApp],
    drive_id: &str,
) -> Vec<LeftoverCandidate> {
    let _ = drive_id;
    let mut installed_ids: HashSet<String> = HashSet::new();
    let mut installed_names: HashSet<String> = HashSet::new();

    for app in installed_apps {
        installed_names.insert(normalize_token(&app.name));
        if let Some(bid) = &app.bundle_or_package_id {
            installed_ids.insert(bid.to_lowercase());
        }
    }

    let mut out = Vec::new();
    for root in residual_roots {
        if !root.exists() {
            continue;
        }
        let Ok(entries) = fs::read_dir(root) else {
            continue;
        };

        let root_lower = root.to_string_lossy().to_lowercase();
        let kind = if root_lower.contains("cache") {
            AppComponentKind::Cache
        } else if root_lower.contains("logs") {
            AppComponentKind::Logs
        } else if root_lower.contains("preferences") || root_lower.contains("config") {
            AppComponentKind::Config
        } else if root_lower.contains("application support") || root_lower.contains("appdata") {
            AppComponentKind::UserData
        } else {
            AppComponentKind::SharedComponent
        };

        for entry_res in entries.flatten() {
            let path = entry_res.path();
            let Some(folder_name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let folder_lower = folder_name.to_lowercase();

            // Skip system Apple/Microsoft/Google shared folders
            if is_system_shared_vendor(&folder_lower) {
                continue;
            }

            // Skip if matches a currently installed app's bundle ID or name
            if installed_ids.contains(&folder_lower) || installed_names.contains(&normalize_token(folder_name)) {
                continue;
            }

            let mut evidence = Vec::new();
            let looks_like_reverse_dns = folder_name.split('.').count() >= 3 && !folder_name.contains(' ');
            if looks_like_reverse_dns {
                evidence.push(Evidence {
                    kind: "bundle_id".to_string(),
                    detail: format!(
                        "Thư mục khớp định danh gói '{}' nhưng không còn ứng dụng tương ứng",
                        folder_name
                    ),
                    confidence_score: 88,
                });
            } else {
                evidence.push(Evidence {
                    kind: "name_match".to_string(),
                    detail: format!(
                        "Chỉ khớp tên thư mục '{}', không có mã định danh ứng dụng",
                        folder_name
                    ),
                    confidence_score: 45,
                });
            }

            let size_bytes = compute_dir_or_file_size(&path);
            if size_bytes == 0 {
                continue;
            }

            let (risk, selected_by_default) = classify_leftover_component(kind, &path, &evidence);

            out.push(LeftoverCandidate {
                app_name_guess: folder_name.to_string(),
                bundle_or_package_id: if looks_like_reverse_dns {
                    Some(folder_name.to_string())
                } else {
                    None
                },
                component: AppComponentEntry {
                    id: Uuid::new_v4().to_string(),
                    path,
                    kind,
                    size_bytes,
                    risk,
                    recoverability: Recoverability::Trash,
                    evidence,
                    selected_by_default,
                },
            });
        }
    }

    out.sort_by(|a, b| b.component.size_bytes.cmp(&a.component.size_bytes));
    out
}

/// Filters residual leftovers specifically matching recently uninstalled app IDs or names.
pub fn scan_leftovers_for_uninstalled_apps(
    residual_roots: &[PathBuf],
    uninstalled_ids: &[String],
    uninstalled_names: &[String],
    installed_apps: &[InstalledApp],
    drive_id: &str,
) -> Vec<LeftoverCandidate> {
    let target_ids: HashSet<String> = uninstalled_ids.iter().map(|s| s.to_lowercase()).collect();
    let target_names: HashSet<String> = uninstalled_names.iter().map(|s| normalize_token(s)).collect();

    scan_app_leftovers(residual_roots, installed_apps, drive_id)
        .into_iter()
        .filter(|cand| {
            let id_match = cand
                .bundle_or_package_id
                .as_deref()
                .is_some_and(|b| target_ids.contains(&b.to_lowercase()));
            let name_match = target_names.contains(&normalize_token(&cand.app_name_guess));
            id_match || name_match
        })
        .collect()
}

fn normalize_token(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_lowercase()
}

fn is_system_shared_vendor(name_lower: &str) -> bool {
    name_lower.starts_with("com.apple.")
        || name_lower == "apple"
        || name_lower == "microsoft"
        || name_lower == "google"
        || name_lower == "crashreporter"
        || name_lower == "cloudkit"
        || name_lower == "clouddocs"
        || name_lower == "addressbook"
        || name_lower == "callhistorydb"
        || name_lower == "callhistorytransactions"
        || name_lower == "facetime"
        || name_lower == "fileprovider"
        || name_lower == "mail"
        || name_lower == "messages"
        || name_lower == "mobilesync"
        || name_lower == "safari"
        || name_lower == "homekit"
        || name_lower == "contacts"
        || name_lower == "calendars"
        || name_lower == "reminders"
        || name_lower == "photos"
        || name_lower == "clean"
}

fn compute_dir_or_file_size(path: &Path) -> u64 {
    if path.is_file() {
        return fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    }
    let mut total = 0u64;
    for entry in walkdir::WalkDir::new(path).follow_links(false).into_iter().flatten() {
        if entry.file_type().is_file() {
            total = total.saturating_add(entry.metadata().map(|m| m.len()).unwrap_or(0));
        }
    }
    total
}

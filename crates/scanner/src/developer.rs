use crate::walker::{CancelToken, WalkedFile};
use chrono::{DateTime, Utc};
use clean_core::{Evidence, FileCategory, FileEntry, Recoverability, RiskLevel};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

const ACTIVE_PROJECT_DAYS_THRESHOLD: u64 = 14;

struct DevMatch {
    artifact_root: PathBuf,
    kind_label: String,
    project_name: String,
    project_root: Option<PathBuf>,
    is_local_ai: bool,
}

/// Detects regenerable developer build & cache directories per project,
/// distinguishing active projects (<= 14 days since src/.git activity) from dormant projects,
/// and strictly separated from source code, `.env`, `.git`, and project databases.
pub fn scan_developer_artifacts(walked: &[WalkedFile], drive_id: &str) -> Vec<FileEntry> {
    let mut dir_totals: HashMap<PathBuf, (u64, String, String, Option<PathBuf>, bool)> =
        HashMap::new();

    for f in walked {
        if f.is_cloud_only || f.is_hardlink_secondary {
            continue;
        }
        let file_name = f.path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if file_name.starts_with(".env")
            || file_name.ends_with(".sqlite")
            || file_name.ends_with(".db")
        {
            continue;
        }

        if let Some(m) = classify_dev_ancestor(&f.path) {
            let entry = dir_totals.entry(m.artifact_root).or_insert((
                0,
                m.kind_label,
                m.project_name,
                m.project_root,
                m.is_local_ai,
            ));
            entry.0 = entry.0.saturating_add(f.size_bytes);
        }
    }

    let now = Utc::now();
    let mut out: Vec<FileEntry> = dir_totals
        .into_iter()
        .filter(|(_, (bytes, _, _, _, _))| *bytes > 0)
        .map(|(path, (size_bytes, kind_label, project_name, project_root, is_local_ai))| {
            let active_days = project_root
                .as_deref()
                .and_then(|pr| project_last_active_days(pr, now));
            let is_active = active_days.is_some_and(|d| d <= ACTIVE_PROJECT_DAYS_THRESHOLD);

            let (risk, reason) = if is_local_ai {
                (
                    RiskLevel::Review,
                    format!(
                        "{} — mô hình / cache AI cục bộ dung lượng lớn (tải lại sẽ tốn băng thông)",
                        kind_label
                    ),
                )
            } else if is_active {
                let d = active_days.unwrap_or(0);
                (
                    RiskLevel::Review,
                    format!(
                        "{} — dự án đang hoạt động (sửa cách đây {} ngày), cân nhắc trước khi xóa build",
                        kind_label, d
                    ),
                )
            } else {
                (
                    RiskLevel::Low,
                    format!(
                        "{} — dữ liệu build/cache ngủ đông có thể tạo lại, tách biệt khỏi mã nguồn & .env",
                        kind_label
                    ),
                )
            };

            FileEntry {
                id: Uuid::new_v4().to_string(),
                path,
                drive_id: drive_id.to_string(),
                size_bytes,
                modified_at: None,
                category: FileCategory::DeveloperCache,
                risk,
                recoverability: Recoverability::Trash,
                reason,
                evidence: vec![Evidence {
                    kind: if is_local_ai {
                        "local_ai_cache".to_string()
                    } else {
                        "developer_artifact".to_string()
                    },
                    detail: kind_label,
                    confidence_score: 95,
                }],
                is_hardlink_secondary: false,
                inode_key: None,
                is_cloud_only: false,
                selected_by_default: false,
                duplicate_group_id: None,
                is_kept_copy: false,
                project_name: Some(project_name),
                image_width: None,
                image_height: None,
                project_last_active_days: active_days,
                is_active_project: is_active,
                last_used_at: None,
            }
        })
        .collect();

    out.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    out
}

/// Well-known global developer & local LLM/AI cache locations under the user's home directory.
/// Also reused as approved cleanup roots when validating/resuming cleanup plans.
pub const GLOBAL_DEV_CACHE_REL_PATHS: &[&str] = &[
    ".ollama/models",
    ".cache/huggingface",
    ".lmstudio/models",
    ".cache/lm-studio",
    ".cargo/registry/cache",
    "Library/Caches/Homebrew",
    "Library/Caches/CocoaPods",
    ".npm/_cacache",
    ".gradle/caches",
    "Library/Developer/Xcode/DerivedData",
    "Library/Developer/Xcode/iOS DeviceSupport",
    "Library/Developer/CoreSimulator/Caches",
    "Library/Caches/pip",
    ".cache/pip",
    ".cache/uv",
    ".cache/ms-playwright",
    ".cache/puppeteer",
    ".android/cache",
    "Library/Caches/Yarn",
    "Library/pnpm/store",
];

/// Scans well-known global developer & local LLM/AI cache locations under the user's home dir,
/// even if they weren't included in general document scan roots.
pub fn scan_global_dev_and_ai_caches(
    home: &Path,
    drive_id: &str,
    cancel: &CancelToken,
) -> Vec<FileEntry> {
    // (relative path, display label, project label, is_review_risk, is_ai)
    let specs: &[(&str, &str, &str, bool, bool)] = &[
        (".ollama/models", "Ollama Local LLM Models", "Ollama AI", true, true),
        (".cache/huggingface", "HuggingFace Model Cache", "HuggingFace AI", true, true),
        (".lmstudio/models", "LM Studio Models", "LM Studio AI", true, true),
        (".cache/lm-studio", "LM Studio Cache", "LM Studio AI", true, true),
        (".cargo/registry/cache", "Rust Cargo Registry Cache", "Rust Global", false, false),
        ("Library/Caches/Homebrew", "Homebrew Download Cache", "Homebrew", false, false),
        ("Library/Caches/CocoaPods", "CocoaPods Cache", "CocoaPods", false, false),
        (".npm/_cacache", "npm Global Cache", "npm Global", false, false),
        (".gradle/caches", "Gradle Global Caches", "Gradle Global", false, false),
        ("Library/Developer/Xcode/DerivedData", "Xcode DerivedData", "Xcode", false, false),
        ("Library/Developer/Xcode/iOS DeviceSupport", "Xcode iOS DeviceSupport", "Xcode", true, false),
        ("Library/Developer/CoreSimulator/Caches", "iOS Simulator Caches", "Xcode Simulator", false, false),
        ("Library/Caches/pip", "Python pip Cache (Library)", "Python pip", false, false),
        (".cache/pip", "Python pip Cache", "Python pip", false, false),
        (".cache/uv", "Python uv Cache", "Python uv", false, false),
        (".cache/ms-playwright", "Playwright Browser Cache", "Playwright", false, false),
        (".cache/puppeteer", "Puppeteer Browser Cache", "Puppeteer", false, false),
        (".android/cache", "Android SDK Cache", "Android SDK", false, false),
        ("Library/Caches/Yarn", "Yarn Global Cache", "Yarn Global", false, false),
        ("Library/pnpm/store", "pnpm Content Store", "pnpm Global", false, false),
    ];

    let mut out = Vec::new();
    for (rel, label, project_name, is_review, is_ai) in specs {
        if cancel.is_cancelled() {
            break;
        }
        let dir = home.join(rel);
        if !dir.exists() {
            continue;
        }
        let size = dir_size_limited(&dir, cancel);
        if size == 0 {
            continue;
        }
        out.push(FileEntry {
            id: Uuid::new_v4().to_string(),
            path: dir,
            drive_id: drive_id.to_string(),
            size_bytes: size,
            modified_at: None,
            category: FileCategory::DeveloperCache,
            risk: if *is_review { RiskLevel::Review } else { RiskLevel::Low },
            recoverability: Recoverability::Trash,
            reason: if *is_ai {
                format!("{} — mô hình / cache AI cục bộ (tải lại sẽ tốn băng thông)", label)
            } else if *is_review {
                format!("{} — bộ nhớ hỗ trợ thiết bị cũ (Xcode sẽ tải lại khi cắm máy)", label)
            } else {
                format!("{} — bộ nhớ đệm công cụ lập trình có thể tạo lại", label)
            },
            evidence: vec![Evidence {
                kind: if *is_ai {
                    "local_ai_cache".to_string()
                } else {
                    "developer_artifact".to_string()
                },
                detail: (*label).to_string(),
                confidence_score: 95,
            }],
            is_hardlink_secondary: false,
            inode_key: None,
            is_cloud_only: false,
            selected_by_default: false,
            duplicate_group_id: None,
            is_kept_copy: false,
            project_name: Some((*project_name).to_string()),
            image_width: None,
            image_height: None,
            project_last_active_days: None,
            is_active_project: false,
            last_used_at: None,
        });
    }
    out.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    out
}

pub(crate) fn dir_size_limited(path: &Path, cancel: &CancelToken) -> u64 {
    let mut total = 0u64;
    for entry in jwalk::WalkDir::new(path)
        .max_depth(10)
        .follow_links(false)
        .skip_hidden(false)
        .into_iter()
        .flatten()
    {
        if cancel.is_cancelled() {
            break;
        }
        if entry.file_type().is_file() {
            total = total.saturating_add(entry.metadata().map(|m| m.len()).unwrap_or(0));
        }
    }
    total
}

fn project_last_active_days(project_root: &Path, now: DateTime<Utc>) -> Option<u64> {
    let mut latest: Option<DateTime<Utc>> = None;
    for candidate in [
        project_root.join(".git/index"),
        project_root.join("src"),
        project_root.join("Cargo.toml"),
        project_root.join("package.json"),
    ] {
        if let Ok(meta) = fs::metadata(&candidate) {
            if let Ok(m) = meta.modified() {
                let dt: DateTime<Utc> = m.into();
                latest = Some(match latest {
                    Some(prev) => prev.max(dt),
                    None => dt,
                });
            }
        }
    }
    latest.map(|dt| (now - dt).num_days().max(0) as u64)
}

fn classify_dev_ancestor(path: &Path) -> Option<DevMatch> {
    let mut cur = path.parent();
    while let Some(dir) = cur {
        let name = dir.file_name().and_then(|n| n.to_str()).unwrap_or("");
        let dir_lower = dir.to_string_lossy().to_lowercase();

        // Never match inside .git or src
        if name == ".git" || name == "src" {
            return None;
        }

        let parent_dir = dir.parent().map(|p| p.to_path_buf());
        let parent_name = dir
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .unwrap_or("Global Cache")
            .to_string();

        if name == "node_modules" {
            return Some(DevMatch {
                artifact_root: dir.to_path_buf(),
                kind_label: "node_modules (npm/pnpm/yarn)".to_string(),
                project_name: parent_name,
                project_root: parent_dir,
                is_local_ai: false,
            });
        }

        if name == "target" {
            if let Some(parent) = dir.parent() {
                if parent.join("Cargo.toml").exists() {
                    return Some(DevMatch {
                        artifact_root: dir.to_path_buf(),
                        kind_label: "Rust Cargo target".to_string(),
                        project_name: parent_name,
                        project_root: Some(parent.to_path_buf()),
                        is_local_ai: false,
                    });
                }
            }
        }

        if name == "__pycache__"
            || name == ".pytest_cache"
            || name == ".mypy_cache"
            || name == ".ruff_cache"
        {
            return Some(DevMatch {
                artifact_root: dir.to_path_buf(),
                kind_label: format!("Python cache ({})", name),
                project_name: parent_name,
                project_root: parent_dir,
                is_local_ai: false,
            });
        }

        if dir_lower.contains("xcode/deriveddata") || name == "DerivedData" {
            return Some(DevMatch {
                artifact_root: dir.to_path_buf(),
                kind_label: "Xcode DerivedData".to_string(),
                project_name: "Xcode".to_string(),
                project_root: None,
                is_local_ai: false,
            });
        }

        if dir_lower.contains(".gradle/caches") || name == ".gradle" {
            return Some(DevMatch {
                artifact_root: dir.to_path_buf(),
                kind_label: "Gradle Cache".to_string(),
                project_name: parent_name,
                project_root: parent_dir,
                is_local_ai: false,
            });
        }

        if dir_lower.contains(".npm")
            || dir_lower.contains(".pnpm-store")
            || dir_lower.contains("yarn/cache")
        {
            return Some(DevMatch {
                artifact_root: dir.to_path_buf(),
                kind_label: "JS Package Manager Cache".to_string(),
                project_name: "Global Cache".to_string(),
                project_root: None,
                is_local_ai: false,
            });
        }

        if dir_lower.contains(".android/avd") {
            return Some(DevMatch {
                artifact_root: dir.to_path_buf(),
                kind_label: "Android Emulator AVD".to_string(),
                project_name: "Android SDK".to_string(),
                project_root: None,
                is_local_ai: false,
            });
        }

        if dir_lower.contains("docker") && dir_lower.contains("cache") {
            return Some(DevMatch {
                artifact_root: dir.to_path_buf(),
                kind_label: "Docker Build Cache".to_string(),
                project_name: "Docker".to_string(),
                project_root: None,
                is_local_ai: false,
            });
        }

        if dir_lower.ends_with(".ollama/models") {
            return Some(DevMatch {
                artifact_root: dir.to_path_buf(),
                kind_label: "Ollama Local LLM Models".to_string(),
                project_name: "Ollama AI".to_string(),
                project_root: None,
                is_local_ai: true,
            });
        }

        if dir_lower.ends_with(".cache/huggingface") {
            return Some(DevMatch {
                artifact_root: dir.to_path_buf(),
                kind_label: "HuggingFace Model Cache".to_string(),
                project_name: "HuggingFace AI".to_string(),
                project_root: None,
                is_local_ai: true,
            });
        }

        cur = dir.parent();
    }
    None
}

use crate::developer::dir_size_limited;
use crate::walker::CancelToken;
use chrono::{DateTime, Utc};
use clean_core::{Evidence, FileCategory, FileEntry, Recoverability, RiskLevel};
use std::fs;
use std::path::Path;
use uuid::Uuid;

/// Well-known relative paths under the user's home directory that commonly consume
/// tens to hundreds of gigabytes (creative caches, chat caches, iOS backups, VM disks).
/// Reused in `build_approved_roots` so cleanup plans targeting them pass root validation.
pub const HIDDEN_SPACE_HOG_REL_PATHS: &[&str] = &[
    "Movies/CapCut/User Data/Cache",
    "Library/Containers/com.lemon.lvoverseas/Data/Movies/CapCut/User Data/Cache",
    "Library/Application Support/Adobe/Common/Media Cache Files",
    "Library/Application Support/Adobe/Common/Media Cache",
    "Library/Application Support/Adobe/Common/Peak Files",
    "Movies/CacheClip",
    "Library/Caches/com.apple.FinalCut",
    "Library/Caches/com.blackmagic-design.DaVinciResolve",
    "Library/Caches/com.figma.Desktop",
    "Library/Caches/com.vng.zalo",
    "Library/Application Support/ZaloPC/Cache",
    "Library/Application Support/ZaloPC/Code Cache",
    "Library/Caches/ru.keepcoder.Telegram",
    "Library/Application Support/Slack/Cache",
    "Library/Application Support/Slack/Service Worker/CacheStorage",
    "Library/Application Support/discord/Cache",
    "Library/Containers/com.microsoft.teams2/Data/Library/Caches",
    "Library/Containers/com.tencent.xinWeChat/Data/Library/Caches",
    "Library/Application Support/MobileSync/Backup",
    "Library/iTunes/iPhone Software Updates",
    "Library/iTunes/iPad Software Updates",
    "Library/Containers/com.docker.docker/Data/vms",
    ".orbstack/data",
    "Library/Containers/com.utmapp.UTM/Data/Documents",
    "Parallels",
];

struct HogSpec {
    rel: &'static str,
    label: &'static str,
    group_name: &'static str,
    evidence_kind: &'static str,
    risk: RiskLevel,
    recoverability: Recoverability,
    reason: &'static str,
}

const STATIC_HOG_SPECS: &[HogSpec] = &[
    // Creative Media Caches
    HogSpec {
        rel: "Movies/CapCut/User Data/Cache",
        label: "CapCut Media Cache",
        group_name: "Dựng phim & Đồ họa",
        evidence_kind: "creative_media_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Cache render / proxy của CapCut — tự tạo lại khi mở dự án",
    },
    HogSpec {
        rel: "Library/Containers/com.lemon.lvoverseas/Data/Movies/CapCut/User Data/Cache",
        label: "CapCut Media Cache (App Store)",
        group_name: "Dựng phim & Đồ họa",
        evidence_kind: "creative_media_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Cache render / proxy của CapCut — tự tạo lại khi mở dự án",
    },
    HogSpec {
        rel: "Library/Application Support/Adobe/Common/Media Cache Files",
        label: "Adobe Media Cache Files",
        group_name: "Dựng phim & Đồ họa",
        evidence_kind: "creative_media_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Bộ nhớ đệm video của Premiere / After Effects — an toàn để dọn",
    },
    HogSpec {
        rel: "Library/Application Support/Adobe/Common/Media Cache",
        label: "Adobe Media Cache DB",
        group_name: "Dựng phim & Đồ họa",
        evidence_kind: "creative_media_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Chỉ mục media cache của Adobe — tự lập lại khi cần",
    },
    HogSpec {
        rel: "Library/Application Support/Adobe/Common/Peak Files",
        label: "Adobe Audio Peak Files",
        group_name: "Dựng phim & Đồ họa",
        evidence_kind: "creative_media_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "File vẽ sóng âm thanh tạm của Adobe — an toàn để dọn",
    },
    HogSpec {
        rel: "Movies/CacheClip",
        label: "DaVinci Resolve CacheClip",
        group_name: "Dựng phim & Đồ họa",
        evidence_kind: "creative_media_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Render cache của DaVinci Resolve — tự tạo lại khi mở timeline",
    },
    HogSpec {
        rel: "Library/Caches/com.apple.FinalCut",
        label: "Final Cut Pro Cache",
        group_name: "Dựng phim & Đồ họa",
        evidence_kind: "creative_media_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Cache tạm của Final Cut Pro — an toàn để dọn",
    },
    HogSpec {
        rel: "Library/Caches/com.blackmagic-design.DaVinciResolve",
        label: "DaVinci Resolve Cache",
        group_name: "Dựng phim & Đồ họa",
        evidence_kind: "creative_media_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Cache ứng dụng DaVinci Resolve — có thể tạo lại",
    },
    HogSpec {
        rel: "Library/Caches/com.figma.Desktop",
        label: "Figma Desktop Cache",
        group_name: "Dựng phim & Đồ họa",
        evidence_kind: "creative_media_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Bộ nhớ đệm cục bộ của Figma — dữ liệu dự án nằm trên cloud",
    },
    // Chat App Caches
    HogSpec {
        rel: "Library/Caches/com.vng.zalo",
        label: "Zalo Cache",
        group_name: "Ứng dụng Chat",
        evidence_kind: "chat_app_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Cache ảnh/video tạm của Zalo — tin nhắn gốc không bị ảnh hưởng",
    },
    HogSpec {
        rel: "Library/Application Support/ZaloPC/Cache",
        label: "Zalo PC Cache",
        group_name: "Ứng dụng Chat",
        evidence_kind: "chat_app_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Cache đa phương tiện tạm của Zalo PC — có thể tạo lại",
    },
    HogSpec {
        rel: "Library/Application Support/ZaloPC/Code Cache",
        label: "Zalo PC Code Cache",
        group_name: "Ứng dụng Chat",
        evidence_kind: "chat_app_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Cache mã biên dịch Electron của Zalo PC",
    },
    HogSpec {
        rel: "Library/Caches/ru.keepcoder.Telegram",
        label: "Telegram Desktop Cache",
        group_name: "Ứng dụng Chat",
        evidence_kind: "chat_app_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Cache media đã xem của Telegram — dữ liệu đồng bộ trên cloud",
    },
    HogSpec {
        rel: "Library/Application Support/Slack/Cache",
        label: "Slack Cache",
        group_name: "Ứng dụng Chat",
        evidence_kind: "chat_app_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Cache tạm của Slack — tự tải lại khi cần",
    },
    HogSpec {
        rel: "Library/Application Support/Slack/Service Worker/CacheStorage",
        label: "Slack Service Worker Cache",
        group_name: "Ứng dụng Chat",
        evidence_kind: "chat_app_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Cache Service Worker của Slack",
    },
    HogSpec {
        rel: "Library/Application Support/discord/Cache",
        label: "Discord Cache",
        group_name: "Ứng dụng Chat",
        evidence_kind: "chat_app_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Cache ảnh/GIF tạm của Discord",
    },
    HogSpec {
        rel: "Library/Containers/com.microsoft.teams2/Data/Library/Caches",
        label: "Microsoft Teams Cache",
        group_name: "Ứng dụng Chat",
        evidence_kind: "chat_app_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Cache tạm của Microsoft Teams",
    },
    HogSpec {
        rel: "Library/Containers/com.tencent.xinWeChat/Data/Library/Caches",
        label: "WeChat Cache",
        group_name: "Ứng dụng Chat",
        evidence_kind: "chat_app_cache",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Cache tạm của WeChat",
    },
    // iOS Firmware Updates
    HogSpec {
        rel: "Library/iTunes/iPhone Software Updates",
        label: "iPhone IPSW Updates",
        group_name: "Sao lưu & Thiết bị iOS",
        evidence_kind: "ios_backup",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Bản cài iOS (.ipsw) cũ đã tải về máy — không cần giữ sau khi cập nhật",
    },
    HogSpec {
        rel: "Library/iTunes/iPad Software Updates",
        label: "iPad IPSW Updates",
        group_name: "Sao lưu & Thiết bị iOS",
        evidence_kind: "ios_backup",
        risk: RiskLevel::Low,
        recoverability: Recoverability::Trash,
        reason: "Bản cài iPadOS (.ipsw) cũ đã tải về máy",
    },
    // VM & Container Disks (Protected / Inspect-only)
    HogSpec {
        rel: "Library/Containers/com.docker.docker/Data/vms",
        label: "Docker Desktop Disk Image",
        group_name: "Máy ảo & Container",
        evidence_kind: "vm_container_disk",
        risk: RiskLevel::Protected,
        recoverability: Recoverability::ManualOnly,
        reason: "Ảnh đĩa ảo Docker.raw (chỉ thống kê — dùng `docker system prune` hoặc mở Finder để quản lý)",
    },
    HogSpec {
        rel: ".orbstack/data",
        label: "OrbStack Container Data",
        group_name: "Máy ảo & Container",
        evidence_kind: "vm_container_disk",
        risk: RiskLevel::Protected,
        recoverability: Recoverability::ManualOnly,
        reason: "Dữ liệu máy ảo & container OrbStack (chỉ thống kê, không tự xóa)",
    },
    HogSpec {
        rel: "Library/Containers/com.utmapp.UTM/Data/Documents",
        label: "UTM Virtual Machines",
        group_name: "Máy ảo & Container",
        evidence_kind: "vm_container_disk",
        risk: RiskLevel::Protected,
        recoverability: Recoverability::ManualOnly,
        reason: "Máy ảo UTM (chỉ thống kê, không tự xóa)",
    },
    HogSpec {
        rel: "Parallels",
        label: "Parallels Desktop VMs",
        group_name: "Máy ảo & Container",
        evidence_kind: "vm_container_disk",
        risk: RiskLevel::Protected,
        recoverability: Recoverability::ManualOnly,
        reason: "Máy ảo Parallels Desktop (chỉ thống kê, không tự xóa)",
    },
];

/// Scans well-known hidden space hogs (creative caches, chat caches, iOS backups, VM disks)
/// under `home`. VM/Container disks are always marked `RiskLevel::Protected` + `ManualOnly`.
pub fn scan_hidden_space_hogs(
    home: &Path,
    drive_id: &str,
    cancel: &CancelToken,
) -> Vec<FileEntry> {
    let mut out = Vec::new();
    if cancel.is_cancelled() {
        return out;
    }

    for spec in STATIC_HOG_SPECS {
        if cancel.is_cancelled() {
            break;
        }
        let dir = home.join(spec.rel);
        if !dir.exists() {
            continue;
        }
        let size_bytes = dir_size_limited(&dir, cancel);
        if size_bytes == 0 {
            continue;
        }
        let modified_at = fs::metadata(&dir)
            .ok()
            .and_then(|m| m.modified().ok())
            .map(DateTime::<Utc>::from);

        out.push(FileEntry {
            id: Uuid::new_v4().to_string(),
            path: dir,
            drive_id: drive_id.to_string(),
            size_bytes,
            modified_at,
            category: FileCategory::Temporary,
            risk: spec.risk,
            recoverability: spec.recoverability,
            reason: spec.reason.to_string(),
            evidence: vec![Evidence {
                kind: spec.evidence_kind.to_string(),
                detail: spec.label.to_string(),
                confidence_score: 95,
            }],
            is_hardlink_secondary: false,
            inode_key: None,
            is_cloud_only: false,
            selected_by_default: false,
            duplicate_group_id: None,
            is_kept_copy: false,
            project_name: Some(spec.group_name.to_string()),
            image_width: None,
            image_height: None,
            project_last_active_days: None,
            is_active_project: false,
            last_used_at: modified_at,
        });
    }

    // Per-device iOS/iPadOS backups under MobileSync/Backup
    let backup_root = home.join("Library/Application Support/MobileSync/Backup");
    if backup_root.is_dir() && !cancel.is_cancelled() {
        if let Ok(entries) = fs::read_dir(&backup_root) {
            for entry in entries.flatten() {
                if cancel.is_cancelled() {
                    break;
                }
                let p = entry.path();
                if !p.is_dir() {
                    continue;
                }
                let size_bytes = dir_size_limited(&p, cancel);
                if size_bytes == 0 {
                    continue;
                }
                let modified_at = entry
                    .metadata()
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .map(DateTime::<Utc>::from);
                let device_dir_name = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("iOS Device")
                    .to_string();

                out.push(FileEntry {
                    id: Uuid::new_v4().to_string(),
                    path: p,
                    drive_id: drive_id.to_string(),
                    size_bytes,
                    modified_at,
                    category: FileCategory::Temporary,
                    risk: RiskLevel::Review,
                    recoverability: Recoverability::Trash,
                    reason: format!(
                        "Bản sao lưu iPhone/iPad ({}) — kiểm tra trước khi chuyển vào Thùng rác",
                        device_dir_name
                    ),
                    evidence: vec![Evidence {
                        kind: "ios_backup".to_string(),
                        detail: format!("iOS Backup ({})", device_dir_name),
                        confidence_score: 90,
                    }],
                    is_hardlink_secondary: false,
                    inode_key: None,
                    is_cloud_only: false,
                    selected_by_default: false,
                    duplicate_group_id: None,
                    is_kept_copy: false,
                    project_name: Some("Sao lưu & Thiết bị iOS".to_string()),
                    image_width: None,
                    image_height: None,
                    project_last_active_days: None,
                    is_active_project: false,
                    last_used_at: modified_at,
                });
            }
        }
    }

    out.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    out
}

/// Lists macOS Time Machine local APFS snapshots on `/` to help explain purgeable/system space.
pub fn list_time_machine_local_snapshots() -> Vec<String> {
    #[cfg(target_os = "macos")]
    {
        let Ok(output) = std::process::Command::new("tmutil")
            .args(["listlocalsnapshots", "/"])
            .output()
        else {
            return Vec::new();
        };
        if !output.status.success() {
            return Vec::new();
        }
        String::from_utf8_lossy(&output.stdout)
            .lines()
            .map(str::trim)
            .filter(|line| line.starts_with("com.apple.TimeMachine.") || line.contains("TimeMachine"))
            .map(|line| line.to_string())
            .collect()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Vec::new()
    }
}

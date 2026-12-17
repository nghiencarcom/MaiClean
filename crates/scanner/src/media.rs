use crate::walker::{CancelToken, WalkedFile};
use chrono::{DateTime, Utc};
use clean_core::{
    is_protected_personal_or_system_path, Evidence, FileCategory, FileEntry, Recoverability,
    RiskLevel,
};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Component, Path, PathBuf};
use uuid::Uuid;

/// Scan all user media files strictly larger than 50 KB (`> 51,200` bytes).
pub const MEDIA_MIN_BYTES: u64 = 50 * 1024;

const MAX_PHOTOS: usize = 10_000;
const MAX_SCREENSHOTS: usize = 3_000;
const MAX_VIDEOS: usize = 4_000;
const MAX_AUDIO: usize = 3_000;
const MAX_SPOTLIGHT_QUERY: usize = 1000;
const MAX_HEADER_DIMS_PROBE: usize = 200;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct MediaSummary {
    pub total_count: usize,
    pub total_bytes: u64,
    #[serde(default)]
    pub photo_count: usize,
    #[serde(default)]
    pub photo_bytes: u64,
    pub screenshot_count: usize,
    pub screenshot_bytes: u64,
    pub screen_recording_count: usize,
    pub screen_recording_bytes: u64,
    pub video_count: usize,
    pub video_bytes: u64,
    pub audio_count: usize,
    pub audio_bytes: u64,
    #[serde(default)]
    pub unused_30d_count: usize,
    #[serde(default)]
    pub unused_30d_bytes: u64,
    #[serde(default)]
    pub unused_90d_count: usize,
    #[serde(default)]
    pub unused_90d_bytes: u64,
    #[serde(default)]
    pub unused_180d_count: usize,
    #[serde(default)]
    pub unused_180d_bytes: u64,
    #[serde(default)]
    pub unused_365d_count: usize,
    #[serde(default)]
    pub unused_365d_bytes: u64,
}

/// Classifies all photos, screenshots, screen recordings, videos, and audio > 50 KB
/// in a single pass over `walked`, enriching last-used dates and keeping both oldest unused
/// and largest files within balanced IPC limits.
pub fn classify_media_files(
    walked: &[WalkedFile],
    drive_id: &str,
    cancel: &CancelToken,
) -> (Vec<FileEntry>, MediaSummary) {
    let mut summary = MediaSummary::default();
    if cancel.is_cancelled() {
        return (Vec::new(), summary);
    }

    let mut photos: Vec<&WalkedFile> = Vec::new();
    let mut screenshots: Vec<&WalkedFile> = Vec::new();
    let mut videos: Vec<(&WalkedFile, FileCategory)> = Vec::new();
    let mut audio_files: Vec<&WalkedFile> = Vec::new();
    let mut all_matched: Vec<&WalkedFile> = Vec::new();

    for f in walked {
        if cancel.is_cancelled() {
            return (Vec::new(), MediaSummary::default());
        }
        if f.is_cloud_only || f.is_hardlink_secondary {
            continue;
        }
        if f.size_bytes <= MEDIA_MIN_BYTES {
            continue;
        }
        if is_protected_personal_or_system_path(&f.path) || is_excluded_media_path(&f.path) {
            continue;
        }

        let ext = f
            .path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        let file_name = f
            .path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();

        if is_image_ext(&ext) {
            if is_screenshot_filename(&file_name) {
                summary.screenshot_count += 1;
                summary.screenshot_bytes = summary.screenshot_bytes.saturating_add(f.size_bytes);
                screenshots.push(f);
            } else {
                summary.photo_count += 1;
                summary.photo_bytes = summary.photo_bytes.saturating_add(f.size_bytes);
                photos.push(f);
            }
            all_matched.push(f);
        } else if is_video_file(&f.path, &ext) {
            if is_screen_recording_filename(&file_name) {
                summary.screen_recording_count += 1;
                summary.screen_recording_bytes =
                    summary.screen_recording_bytes.saturating_add(f.size_bytes);
                videos.push((f, FileCategory::ScreenRecording));
            } else {
                summary.video_count += 1;
                summary.video_bytes = summary.video_bytes.saturating_add(f.size_bytes);
                videos.push((f, FileCategory::LargeVideo));
            }
            all_matched.push(f);
        } else if is_audio_ext(&ext) {
            summary.audio_count += 1;
            summary.audio_bytes = summary.audio_bytes.saturating_add(f.size_bytes);
            audio_files.push(f);
            all_matched.push(f);
        }
    }

    summary.total_count = summary.photo_count
        + summary.screenshot_count
        + summary.screen_recording_count
        + summary.video_count
        + summary.audio_count;
    summary.total_bytes = summary
        .photo_bytes
        .saturating_add(summary.screenshot_bytes)
        .saturating_add(summary.screen_recording_bytes)
        .saturating_add(summary.video_bytes)
        .saturating_add(summary.audio_bytes);

    let selected_photos = select_balanced_bucket(photos, MAX_PHOTOS);
    let selected_screenshots = select_balanced_bucket(screenshots, MAX_SCREENSHOTS);
    let selected_videos = select_balanced_video_bucket(videos, MAX_VIDEOS);
    let selected_audio = select_balanced_bucket(audio_files, MAX_AUDIO);

    // Batch-query macOS Spotlight kMDItemLastUsedDate for up to 1,000 prioritized items
    let mut spotlight_paths: Vec<PathBuf> = Vec::new();
    for f in selected_photos
        .iter()
        .chain(selected_screenshots.iter())
        .chain(selected_audio.iter())
        .copied()
        .chain(selected_videos.iter().map(|(f, _)| *f))
    {
        spotlight_paths.push(f.path.clone());
    }
    spotlight_paths.truncate(MAX_SPOTLIGHT_QUERY);
    let spotlight_last_used = query_media_last_used_batch(&spotlight_paths, cancel);

    let now = Utc::now();
    for f in &all_matched {
        if let Some(last_used) = effective_last_used(f, spotlight_last_used.get(&f.path).copied()) {
            let days = (now - last_used).num_days();
            if days >= 30 {
                summary.unused_30d_count += 1;
                summary.unused_30d_bytes = summary.unused_30d_bytes.saturating_add(f.size_bytes);
            }
            if days >= 90 {
                summary.unused_90d_count += 1;
                summary.unused_90d_bytes = summary.unused_90d_bytes.saturating_add(f.size_bytes);
            }
            if days >= 180 {
                summary.unused_180d_count += 1;
                summary.unused_180d_bytes = summary.unused_180d_bytes.saturating_add(f.size_bytes);
            }
            if days >= 365 {
                summary.unused_365d_count += 1;
                summary.unused_365d_bytes = summary.unused_365d_bytes.saturating_add(f.size_bytes);
            }
        }
    }

    // Only probe header dimensions for up to MAX_HEADER_DIMS_PROBE largest images
    let mut img_candidates: Vec<(&WalkedFile, FileCategory)> = Vec::with_capacity(
        selected_photos.len() + selected_screenshots.len(),
    );
    for f in selected_screenshots {
        img_candidates.push((f, FileCategory::Screenshot));
    }
    for f in selected_photos {
        img_candidates.push((f, FileCategory::Photo));
    }
    img_candidates.sort_by(|a, b| b.0.size_bytes.cmp(&a.0.size_bytes));

    let dims_paths: HashSet<PathBuf> = img_candidates
        .iter()
        .filter(|(f, _)| is_header_dims_ext(&f.path))
        .take(MAX_HEADER_DIMS_PROBE)
        .map(|(f, _)| f.path.clone())
        .collect();

    let dims_map: HashMap<PathBuf, (u32, u32)> = dims_paths
        .par_iter()
        .filter_map(|p| {
            if cancel.is_cancelled() {
                return None;
            }
            image::image_dimensions(p).ok().map(|d| (p.clone(), d))
        })
        .collect();

    let mut entries: Vec<FileEntry> = Vec::with_capacity(
        img_candidates.len() + selected_videos.len() + selected_audio.len(),
    );

    for (f, cat) in img_candidates {
        let last_used = effective_last_used(f, spotlight_last_used.get(&f.path).copied());
        let (w, h) = dims_map
            .get(&f.path)
            .map(|&(w, h)| (Some(w), Some(h)))
            .unwrap_or((None, None));
        let (base_reason, ev_kind) = if cat == FileCategory::Screenshot {
            ("Ảnh chụp màn hình", "screenshot_filename")
        } else {
            ("Ảnh ngoài thư viện hệ thống", "user_photo")
        };
        let reason = format_media_reason(base_reason, last_used, now);
        entries.push(build_media_entry(
            f,
            drive_id,
            cat,
            &reason,
            ev_kind,
            w,
            h,
            last_used,
        ));
    }

    for (f, cat) in selected_videos {
        let last_used = effective_last_used(f, spotlight_last_used.get(&f.path).copied());
        let (base_reason, ev_kind) = if cat == FileCategory::ScreenRecording {
            ("Video quay màn hình", "screen_recording_filename")
        } else {
            ("Video", "user_video")
        };
        let reason = format_media_reason(base_reason, last_used, now);
        entries.push(build_media_entry(
            f,
            drive_id,
            cat,
            &reason,
            ev_kind,
            None,
            None,
            last_used,
        ));
    }

    for f in selected_audio {
        let last_used = effective_last_used(f, spotlight_last_used.get(&f.path).copied());
        let reason = format_media_reason("File âm thanh", last_used, now);
        entries.push(build_media_entry(
            f,
            drive_id,
            FileCategory::LargeAudio,
            &reason,
            "user_audio",
            None,
            None,
            last_used,
        ));
    }

    // Default sort: oldest unused first, then largest size
    entries.sort_by(|a, b| {
        let a_ts = a.last_used_at.or(a.modified_at);
        let b_ts = b.last_used_at.or(b.modified_at);
        a_ts.cmp(&b_ts).then_with(|| b.size_bytes.cmp(&a.size_bytes))
    });
    (entries, summary)
}

fn select_balanced_bucket<'a>(items: Vec<&'a WalkedFile>, limit: usize) -> Vec<&'a WalkedFile> {
    if items.len() <= limit {
        return items;
    }
    let half = limit / 2;
    let mut by_oldest = items.clone();
    by_oldest.sort_by(|a, b| {
        let a_ts = a.modified_at.or(a.accessed_at);
        let b_ts = b.modified_at.or(b.accessed_at);
        match (a_ts, b_ts) {
            (Some(x), Some(y)) => x.cmp(&y),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => b.size_bytes.cmp(&a.size_bytes),
        }
    });

    let mut by_largest = items;
    by_largest.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));

    let mut out = Vec::with_capacity(limit);
    let mut seen: HashSet<&PathBuf> = HashSet::with_capacity(limit);

    for f in by_oldest.into_iter().take(half) {
        if seen.insert(&f.path) {
            out.push(f);
        }
    }
    for f in by_largest {
        if out.len() >= limit {
            break;
        }
        if seen.insert(&f.path) {
            out.push(f);
        }
    }
    out
}

fn select_balanced_video_bucket<'a>(
    items: Vec<(&'a WalkedFile, FileCategory)>,
    limit: usize,
) -> Vec<(&'a WalkedFile, FileCategory)> {
    if items.len() <= limit {
        return items;
    }
    let half = limit / 2;
    let mut by_oldest = items.clone();
    by_oldest.sort_by(|a, b| {
        let a_ts = a.0.modified_at.or(a.0.accessed_at);
        let b_ts = b.0.modified_at.or(b.0.accessed_at);
        match (a_ts, b_ts) {
            (Some(x), Some(y)) => x.cmp(&y),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => b.0.size_bytes.cmp(&a.0.size_bytes),
        }
    });

    let mut by_largest = items;
    by_largest.sort_by(|a, b| b.0.size_bytes.cmp(&a.0.size_bytes));

    let mut out = Vec::with_capacity(limit);
    let mut seen: HashSet<&PathBuf> = HashSet::with_capacity(limit);

    for item in by_oldest.into_iter().take(half) {
        if seen.insert(&item.0.path) {
            out.push(item);
        }
    }
    for item in by_largest {
        if out.len() >= limit {
            break;
        }
        if seen.insert(&item.0.path) {
            out.push(item);
        }
    }
    out
}

pub(crate) fn effective_last_used(
    f: &WalkedFile,
    spotlight_last_used: Option<DateTime<Utc>>,
) -> Option<DateTime<Utc>> {
    #[cfg(target_os = "macos")]
    {
        spotlight_last_used.or(f.modified_at).or(f.accessed_at)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = spotlight_last_used;
        match (f.accessed_at, f.modified_at) {
            (Some(a), Some(m)) => Some(a.max(m)),
            (a, m) => a.or(m),
        }
    }
}

fn format_media_reason(
    base: &str,
    last_used: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> String {
    if let Some(ts) = last_used {
        let days = (now - ts).num_days();
        if days > 0 {
            return format!(
                "{} — {} ngày chưa sử dụng (kiểm tra trước khi chuyển vào Thùng rác)",
                base, days
            );
        }
    }
    format!("{} — kiểm tra trước khi chuyển vào Thùng rác", base)
}

#[cfg(target_os = "macos")]
pub(crate) fn query_media_last_used_batch(
    paths: &[PathBuf],
    cancel: &CancelToken,
) -> HashMap<PathBuf, DateTime<Utc>> {
    let mut map = HashMap::new();
    if paths.is_empty() || cancel.is_cancelled() {
        return map;
    }

    for chunk in paths.chunks(100) {
        if cancel.is_cancelled() {
            break;
        }
        let mut cmd = std::process::Command::new("mdls");
        cmd.args(["-name", "kMDItemPath", "-name", "kMDItemLastUsedDate", "-plist", "-"]);
        for p in chunk {
            cmd.arg(p);
        }
        let Ok(out) = cmd.output() else {
            continue;
        };
        if !out.status.success() {
            continue;
        }
        let Ok(val) = plist::from_bytes::<plist::Value>(&out.stdout) else {
            continue;
        };

        let dicts: Vec<&plist::Dictionary> = match &val {
            plist::Value::Array(arr) => arr.iter().filter_map(|v| v.as_dictionary()).collect(),
            plist::Value::Dictionary(d) => vec![d],
            _ => vec![],
        };

        for (idx, dict) in dicts.into_iter().enumerate() {
            let Some(last_used) = dict
                .get("kMDItemLastUsedDate")
                .and_then(|v| v.as_date())
                .map(|d| DateTime::<Utc>::from(std::time::SystemTime::from(d)))
            else {
                continue;
            };

            if let Some(req_path) = chunk.get(idx) {
                map.insert(req_path.clone(), last_used);
            }
            if let Some(kmd_path) = dict
                .get("kMDItemPath")
                .and_then(|v| v.as_string())
                .map(PathBuf::from)
            {
                map.insert(kmd_path, last_used);
            }
        }
    }

    map
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn query_media_last_used_batch(
    _paths: &[PathBuf],
    _cancel: &CancelToken,
) -> HashMap<PathBuf, DateTime<Utc>> {
    HashMap::new()
}

#[allow(clippy::too_many_arguments)]
fn build_media_entry(
    f: &WalkedFile,
    drive_id: &str,
    category: FileCategory,
    reason: &str,
    evidence_kind: &str,
    image_width: Option<u32>,
    image_height: Option<u32>,
    last_used_at: Option<DateTime<Utc>>,
) -> FileEntry {
    FileEntry {
        id: Uuid::new_v4().to_string(),
        path: f.path.clone(),
        drive_id: drive_id.to_string(),
        size_bytes: f.size_bytes,
        modified_at: f.modified_at,
        category,
        risk: RiskLevel::Review,
        recoverability: Recoverability::Trash,
        reason: reason.to_string(),
        evidence: vec![Evidence {
            kind: evidence_kind.to_string(),
            detail: reason.to_string(),
            confidence_score: 85,
        }],
        is_hardlink_secondary: false,
        inode_key: f.inode_key,
        is_cloud_only: false,
        selected_by_default: false,
        duplicate_group_id: None,
        is_kept_copy: false,
        project_name: None,
        image_width,
        image_height,
        project_last_active_days: None,
        is_active_project: false,
        last_used_at,
    }
}

fn is_header_dims_ext(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp")
}

fn is_image_ext(ext: &str) -> bool {
    matches!(
        ext,
        "png"
            | "jpg"
            | "jpeg"
            | "webp"
            | "heic"
            | "heif"
            | "gif"
            | "bmp"
            | "tif"
            | "tiff"
            | "raw"
            | "dng"
            | "cr2"
            | "nef"
            | "arw"
    )
}

/// Verifies whether a `.ts` file is a binary MPEG-TS video stream by checking
/// the 188-byte packet sync byte (`0x47`) at offsets 0, 188, and 376.
/// Returns `false` for TypeScript source files and unreadable paths.
pub fn is_mpeg_ts_video(path: &Path) -> bool {
    use std::io::Read;
    let Ok(mut file) = std::fs::File::open(path) else {
        return false;
    };
    let mut buf = [0u8; 564];
    let mut read_total = 0usize;
    while read_total < buf.len() {
        match file.read(&mut buf[read_total..]) {
            Ok(0) => break,
            Ok(n) => read_total += n,
            Err(_) => return false,
        }
    }
    read_total >= 377 && buf[0] == 0x47 && buf[188] == 0x47 && buf[376] == 0x47
}

fn is_video_file(path: &Path, ext: &str) -> bool {
    is_video_ext(ext) || (ext == "ts" && is_mpeg_ts_video(path))
}

fn is_video_ext(ext: &str) -> bool {
    matches!(
        ext,
        "mp4" | "mov" | "mkv" | "avi" | "webm" | "m4v" | "3gp" | "flv" | "wmv" | "mts"
    )
}

fn is_audio_ext(ext: &str) -> bool {
    matches!(
        ext,
        "wav" | "flac" | "mp3" | "m4a" | "aac" | "aiff" | "ogg" | "opus" | "wma"
    )
}

pub fn is_screenshot_filename(name_lower: &str) -> bool {
    name_lower.contains("screenshot")
        || name_lower.contains("screen shot")
        || name_lower.contains("screen_shot")
        || name_lower.contains("screen-shot")
        || name_lower.contains("ảnh chụp màn hình")
        || name_lower.contains("chụp màn hình")
        || name_lower.contains("cleanshot")
        || name_lower.starts_with("snip_")
        || name_lower.starts_with("snip ")
        || name_lower.contains("captura de pantalla")
        || name_lower.contains("bildschirmfoto")
        || name_lower.contains("capture d'écran")
        || name_lower.contains("スクリーンショット")
}

pub fn is_screen_recording_filename(name_lower: &str) -> bool {
    name_lower.contains("screen recording")
        || name_lower.contains("screen_recording")
        || name_lower.contains("screen-recording")
        || name_lower.contains("quay màn hình")
        || name_lower.contains("ghi màn hình")
        || name_lower.contains("cleanshot")
        || name_lower.contains("bildschirmaufnahme")
        || name_lower.contains("grabación de pantalla")
}

fn is_excluded_media_path(path: &Path) -> bool {
    for comp in path.components() {
        if let Component::Normal(os) = comp {
            let name = os.to_string_lossy().to_lowercase();
            if matches!(
                name.as_str(),
                "node_modules" | ".git" | "target" | ".venv" | "__pycache__" | ".next" | "pods" | "vendor"
            ) {
                return true;
            }
        }
    }

    let s = path.to_string_lossy().to_lowercase();
    s.contains("/library/caches/")
        || s.contains("/library/logs/")
        || s.contains(".app/contents/")
        || s.contains(".photoslibrary")
        || s.contains(".photolibrary")
        || s.contains(".aplibrary")
        || s.contains(".xcodeproj/")
        || s.contains(".xcassets/")
}

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::{DateTime, Utc};
use clean_core::{
    build_unified_free_up_plan, is_path_within_roots, is_protected_personal_or_system_path,
    summarize_plan, validate_plan, AppSettings, CategoryBreakdown, CleanupJobRecord, CleanupPlan,
    DriveInfo, FolderGrowthResult, FolderGrowthStatus, FolderSizeNode, FreeUpSuggestion, InstalledApp,
    PlanPreviewSummary, PlatformCapabilities, ValidationContext,
};
use image::imageops::FilterType;
use jobs::{execute_plan, resume_run, JobDb, QueueControl};
use platform::{create_native_platform, PlatformAdapter};
use scanner::{
    classify_file_category_label, diff_snapshots, inspect_archive, is_code_project_dir,
    is_mpeg_ts_video, is_tcc_or_system_protected_dir, reconcile_system_breakdown,
    run_full_scan_with_cache, scan_app_leftovers, scan_leftovers_for_uninstalled_apps,
    scan_startup_items, set_user_startup_item_enabled, ArchiveInspectResult, CancelToken,
    LeftoverCandidate, ScanOutput, SmartCleanRules, StartupItem, GLOBAL_DEV_CACHE_REL_PATHS,
    HIDDEN_SPACE_HOG_REL_PATHS,
};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::io::{Cursor, Read};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

pub struct AppState {
    pub db: Arc<JobDb>,
    pub platform: Arc<dyn PlatformAdapter>,
    pub active_scan_cancel: Mutex<Option<CancelToken>>,
    pub active_job_control: Mutex<Option<QueueControl>>,
    pub last_scan: Mutex<Option<ScanOutput>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlatformInfoResponse {
    pub capabilities: PlatformCapabilities,
    pub drives: Vec<DriveInfo>,
    pub default_scan_roots: Vec<PathBuf>,
    pub trash_size_bytes: u64,
    pub has_full_disk_access: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LeftoverDto {
    pub app_name_guess: String,
    pub bundle_or_package_id: Option<String>,
    pub component: clean_core::AppComponentEntry,
}

impl From<LeftoverCandidate> for LeftoverDto {
    fn from(c: LeftoverCandidate) -> Self {
        Self {
            app_name_guess: c.app_name_guess,
            bundle_or_package_id: c.bundle_or_package_id,
            component: c.component,
        }
    }
}

#[tauri::command]
pub fn get_platform_info(state: State<'_, AppState>) -> Result<PlatformInfoResponse, String> {
    let capabilities = state.platform.capabilities();
    let drives = state.platform.list_drives().unwrap_or_default();
    let default_scan_roots = state.platform.default_scan_roots();
    let trash_size_bytes = state.platform.trash_size_bytes();
    let has_full_disk_access = state.platform.has_full_disk_access();
    Ok(PlatformInfoResponse {
        capabilities,
        drives,
        default_scan_roots,
        trash_size_bytes,
        has_full_disk_access,
    })
}

#[tauri::command]
pub fn open_full_disk_access_settings(state: State<'_, AppState>) -> Result<(), String> {
    state
        .platform
        .open_full_disk_access_settings()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn scan_system(
    app: AppHandle,
    state: State<'_, AppState>,
    roots: Option<Vec<PathBuf>>,
    include_similar_photos: Option<bool>,
) -> Result<ScanOutput, String> {
    let cancel = CancelToken::new();
    {
        let mut guard = state.active_scan_cancel.lock().unwrap();
        *guard = Some(cancel.clone());
    }

    let settings = state.db.load_settings().unwrap_or_default();
    let is_default_system_scan =
        roots.as_ref().is_none_or(|r| r.is_empty()) && settings.scan_roots.is_empty();

    let scan_roots = match roots {
        Some(r) if !r.is_empty() => r,
        _ if !settings.scan_roots.is_empty() => settings.scan_roots.clone(),
        _ => state.platform.default_scan_roots(),
    };

    let drive_id = state
        .platform
        .list_drives()
        .ok()
        .and_then(|d| d.into_iter().next())
        .map(|d| d.id)
        .unwrap_or_else(|| "System".to_string());

    let rules = SmartCleanRules {
        large_file_threshold_bytes: settings.large_file_threshold_mb * 1024 * 1024,
        old_download_days: settings.download_old_days as i64,
        old_log_days: 14,
    };

    let hash_cache = state.db.load_hash_cache().unwrap_or_default();
    let home_dir = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from);
    let sim_photos = include_similar_photos.unwrap_or(false);
    let app_handle = app.clone();
    let platform = state.platform.clone();

    let (mut output, new_hashes) = tokio::task::spawn_blocking(move || {
        let (mut out, hashes) = run_full_scan_with_cache(
            &scan_roots,
            &drive_id,
            &rules,
            sim_photos,
            &hash_cache,
            home_dir.as_deref(),
            &cancel,
            |prog| {
                let _ = app_handle.emit("scan-progress", prog);
            },
        );

        #[cfg(target_os = "ios")]
        if !out.cancelled && scan_roots.iter().any(|r| r.to_string_lossy() == "ios-photo://") {
            let _ = app_handle.emit(
                "scan-progress",
                scanner::ScanProgress {
                    phase: "ios_photokit".to_string(),
                    files_scanned: out.files_scanned,
                    current_path: "Thư viện Ảnh & Video iPhone".to_string(),
                },
            );
            scan_ios_photo_library_into(&mut out, rules.large_file_threshold_bytes);
        }

        let scanned_total_bytes: u64 = out.category_breakdown.iter().map(|c| c.size_bytes).sum();
        if is_default_system_scan && !out.cancelled {
            let primary_used = platform
                .list_drives()
                .ok()
                .and_then(|d| d.into_iter().next())
                .map(|d| d.total_bytes.saturating_sub(d.free_bytes))
                .unwrap_or(scanned_total_bytes);

            let extra_dev_cache_bytes: u64 = out
                .developer_artifacts
                .iter()
                .filter(|d| !out.roots.iter().any(|r| d.path.starts_with(r)))
                .map(|d| d.size_bytes)
                .sum();

            let extra_apps_bytes: u64 = platform
                .list_installed_apps()
                .unwrap_or_default()
                .into_iter()
                .filter(|a| {
                    !a.is_system_or_protected
                        && !out.roots.iter().any(|r| a.install_location.starts_with(r))
                })
                .map(|a| a.footprint.app_bytes)
                .sum();

            let extra_hogs_bytes: u64 = out
                .hidden_space_hogs
                .iter()
                .filter(|h| !out.roots.iter().any(|r| h.path.starts_with(r)))
                .map(|h| h.size_bytes)
                .sum();

            if extra_hogs_bytes > 0 {
                out.category_breakdown.push(CategoryBreakdown {
                    category: "Dữ liệu ứng dụng nặng (Media/Chat/VM)".to_string(),
                    size_bytes: extra_hogs_bytes,
                });
            }

            let trash_bytes = platform.trash_size_bytes();
            let accounted_scanned = scanned_total_bytes.saturating_add(extra_hogs_bytes);
            let unscanned = reconcile_system_breakdown(
                &mut out.category_breakdown,
                primary_used,
                accounted_scanned,
                extra_apps_bytes,
                extra_dev_cache_bytes,
                trash_bytes,
            );
            out.total_disk_used_bytes = primary_used;
            out.total_scanned_bytes = accounted_scanned.saturating_add(extra_dev_cache_bytes);
            out.unscanned_system_bytes = unscanned;
            out.trash_bytes_at_scan = trash_bytes;
        } else {
            out.total_disk_used_bytes = scanned_total_bytes;
            out.total_scanned_bytes = scanned_total_bytes;
            out.unscanned_system_bytes = 0;
            out.trash_bytes_at_scan = 0;
        }

        (out, hashes)
    })
    .await
    .map_err(|e| e.to_string())?;
    let _ = &mut output;

    let _ = state.db.upsert_hash_cache(&new_hashes);
    let _ = state.db.save_snapshot(&output.snapshot);
    *state.last_scan.lock().unwrap() = Some(output.clone());
    *state.active_scan_cancel.lock().unwrap() = None;

    if is_default_system_scan && !output.cancelled {
        let output_for_disk = output.clone();
        let _ = tokio::task::spawn_blocking(move || save_scan_cache_to_disk(&output_for_disk)).await;
    }
    refresh_tray_tooltip(&app, state.platform.as_ref());

    Ok(output)
}

#[tauri::command]
pub async fn get_cached_scan(state: State<'_, AppState>) -> Result<Option<ScanOutput>, String> {
    if let Some(existing) = state.last_scan.lock().unwrap().clone() {
        return Ok(Some(existing));
    }
    let loaded = tokio::task::spawn_blocking(load_scan_cache_from_disk)
        .await
        .map_err(|e| e.to_string())?;
    if let Some(ref s) = loaded {
        *state.last_scan.lock().unwrap() = Some(s.clone());
    }
    Ok(loaded)
}

#[tauri::command]
pub fn cancel_scan(state: State<'_, AppState>) -> Result<(), String> {
    if let Some(cancel) = state.active_scan_cancel.lock().unwrap().as_ref() {
        cancel.cancel();
    }
    Ok(())
}

#[tauri::command]
pub fn list_installed_apps(state: State<'_, AppState>) -> Result<Vec<InstalledApp>, String> {
    let mut apps = state
        .platform
        .list_installed_apps()
        .map_err(|e| e.to_string())?;
    let pinned: HashSet<String> = state
        .db
        .list_pinned_app_ids()
        .unwrap_or_default()
        .into_iter()
        .map(|(id, _)| id)
        .collect();

    for app in &mut apps {
        if pinned.contains(&app.id) {
            app.is_pinned = true;
        }
    }
    Ok(apps)
}

#[tauri::command]
pub fn toggle_pin_app(
    state: State<'_, AppState>,
    app_id: String,
    name: String,
    pinned: bool,
) -> Result<(), String> {
    state
        .db
        .set_app_pinned(&app_id, &name, pinned)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn quit_running_app(state: State<'_, AppState>, app_id: String) -> Result<bool, String> {
    let apps = state
        .platform
        .list_installed_apps()
        .map_err(|e| e.to_string())?;
    let Some(app) = apps.into_iter().find(|a| a.id == app_id) else {
        return Err("Không tìm thấy ứng dụng".to_string());
    };
    state.platform.quit_app(&app).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn reveal_in_file_manager(state: State<'_, AppState>, path: PathBuf) -> Result<(), String> {
    state
        .platform
        .reveal_in_file_manager(&path)
        .map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FilePreviewResult {
    pub path: String,
    pub kind: String, // "image" | "video" | "text" | "archive" | "unsupported"
    pub size_bytes: u64,
    pub modified_at: Option<String>,
    pub data_url: Option<String>,
    pub text_content: Option<String>,
    pub text_truncated: bool,
    pub image_width: Option<u32>,
    pub image_height: Option<u32>,
    pub note: Option<String>,
}

const MAX_TEXT_PREVIEW_BYTES: u64 = 32_768;
const MAX_UNKNOWN_TEXT_FILE_BYTES: u64 = 512 * 1024;
const UNKNOWN_TEXT_SNIFF_BYTES: usize = 8 * 1024;

#[tauri::command]
pub async fn read_file_preview(path: PathBuf) -> Result<FilePreviewResult, String> {
    tokio::task::spawn_blocking(move || {
        #[cfg(target_os = "ios")]
        if let Some(local_id) = path.to_string_lossy().strip_prefix("ios-photo://") {
            let data_url = ios_photo_thumbnail(local_id).ok();
            return Ok(FilePreviewResult {
                path: path.to_string_lossy().to_string(),
                kind: "image".to_string(),
                size_bytes: 0,
                modified_at: None,
                data_url,
                text_content: None,
                text_truncated: false,
                image_width: None,
                image_height: None,
                note: None,
            });
        }
        build_file_preview(&path)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn is_known_text_extension(ext: &str) -> bool {
    matches!(
        ext,
        "txt"
            | "md"
            | "markdown"
            | "json"
            | "yaml"
            | "yml"
            | "toml"
            | "xml"
            | "csv"
            | "tsv"
            | "log"
            | "ini"
            | "env"
            | "conf"
            | "cfg"
            | "html"
            | "htm"
            | "css"
            | "scss"
            | "js"
            | "jsx"
            | "ts"
            | "tsx"
            | "py"
            | "rs"
            | "go"
            | "java"
            | "kt"
            | "swift"
            | "c"
            | "h"
            | "cpp"
            | "hpp"
            | "cs"
            | "php"
            | "rb"
            | "sh"
            | "zsh"
            | "bash"
            | "sql"
    )
}

#[cfg(target_os = "macos")]
fn generate_heic_preview(src: &std::path::Path) -> Result<Vec<u8>, String> {
    let cache_dir = default_thumb_cache_dir();
    let _ = std::fs::create_dir_all(&cache_dir);
    let tmp_path = cache_dir.join(format!("preview-{}.jpg", uuid::Uuid::new_v4()));
    let status = std::process::Command::new("sips")
        .args([
            "-s",
            "format",
            "jpeg",
            "-Z",
            "1200",
            &src.to_string_lossy(),
            "--out",
            &tmp_path.to_string_lossy(),
        ])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map_err(|e| e.to_string())?;

    let result = if status.success() {
        std::fs::read(&tmp_path).map_err(|e| e.to_string())
    } else {
        Err("Không thể tạo ảnh xem trước HEIC".to_string())
    };
    let _ = std::fs::remove_file(&tmp_path);
    result
}

#[cfg(not(target_os = "macos"))]
fn generate_heic_preview(_src: &std::path::Path) -> Result<Vec<u8>, String> {
    Err("Định dạng HEIC/HEIF chỉ hỗ trợ xem trước trực tiếp trên macOS.".to_string())
}

fn build_file_preview(path: &std::path::Path) -> Result<FilePreviewResult, String> {
    if !path.exists() || !path.is_file() {
        return Err("File không tồn tại".to_string());
    }

    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    let size_bytes = meta.len();
    let modified_at = meta
        .modified()
        .ok()
        .map(|t| DateTime::<Utc>::from(t).to_rfc3339());
    let path_str = path.to_string_lossy().to_string();

    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();

    let is_std_image = matches!(
        ext.as_str(),
        "jpg" | "jpeg" | "png" | "webp" | "gif" | "bmp" | "tif" | "tiff"
    );
    let is_heic_image = matches!(ext.as_str(), "heic" | "heif");
    let is_video = matches!(
        ext.as_str(),
        "mov" | "mp4" | "mkv" | "m4v" | "webm" | "avi" | "3gp" | "flv" | "wmv" | "mts"
    ) || (ext == "ts" && is_mpeg_ts_video(path));

    if is_std_image {
        let img = image::open(path).map_err(|e| e.to_string())?;
        let (image_width, image_height) = (img.width(), img.height());
        let thumb = img.thumbnail(1200, 1200);
        let rgb = image::DynamicImage::ImageRgb8(thumb.to_rgb8());
        let mut buf = Cursor::new(Vec::new());
        rgb.write_to(&mut buf, image::ImageFormat::Jpeg)
            .map_err(|e| e.to_string())?;
        return Ok(FilePreviewResult {
            path: path_str,
            kind: "image".to_string(),
            size_bytes,
            modified_at,
            data_url: Some(format!(
                "data:image/jpeg;base64,{}",
                BASE64.encode(buf.into_inner())
            )),
            text_content: None,
            text_truncated: false,
            image_width: Some(image_width),
            image_height: Some(image_height),
            note: None,
        });
    }

    if is_heic_image {
        return match generate_heic_preview(path) {
            Ok(bytes) => {
                let dims = image::load_from_memory(&bytes)
                    .ok()
                    .map(|img| (img.width(), img.height()));
                Ok(FilePreviewResult {
                    path: path_str,
                    kind: "image".to_string(),
                    size_bytes,
                    modified_at,
                    data_url: Some(format!(
                        "data:image/jpeg;base64,{}",
                        BASE64.encode(&bytes)
                    )),
                    text_content: None,
                    text_truncated: false,
                    image_width: dims.map(|d| d.0),
                    image_height: dims.map(|d| d.1),
                    note: None,
                })
            }
            Err(note) => Ok(FilePreviewResult {
                path: path_str,
                kind: "image".to_string(),
                size_bytes,
                modified_at,
                data_url: None,
                text_content: None,
                text_truncated: false,
                image_width: None,
                image_height: None,
                note: Some(note),
            }),
        };
    }

    if is_video {
        return match generate_or_load_thumbnail(path) {
            Ok(data_url) => Ok(FilePreviewResult {
                path: path_str,
                kind: "video".to_string(),
                size_bytes,
                modified_at,
                data_url: Some(data_url),
                text_content: None,
                text_truncated: false,
                image_width: None,
                image_height: None,
                note: None,
            }),
            Err(err) => Ok(FilePreviewResult {
                path: path_str,
                kind: "video".to_string(),
                size_bytes,
                modified_at,
                data_url: None,
                text_content: None,
                text_truncated: false,
                image_width: None,
                image_height: None,
                note: Some(err),
            }),
        };
    }

    if ext == "zip" {
        return Ok(FilePreviewResult {
            path: path_str,
            kind: "archive".to_string(),
            size_bytes,
            modified_at,
            data_url: None,
            text_content: None,
            text_truncated: false,
            image_width: None,
            image_height: None,
            note: None,
        });
    }

    let try_text = is_known_text_extension(&ext) || size_bytes <= MAX_UNKNOWN_TEXT_FILE_BYTES;
    if try_text {
        let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
        let mut buf = Vec::new();
        file.take(MAX_TEXT_PREVIEW_BYTES)
            .read_to_end(&mut buf)
            .map_err(|e| e.to_string())?;

        let looks_binary = buf.contains(&0u8);
        let valid_unknown = if is_known_text_extension(&ext) {
            true
        } else {
            let sniff_len = buf.len().min(UNKNOWN_TEXT_SNIFF_BYTES);
            let sniff = &buf[..sniff_len];
            !sniff.contains(&0u8)
                && match std::str::from_utf8(sniff) {
                    Ok(_) => true,
                    Err(e) => {
                        // Allow a multi-byte UTF-8 character cut off at the sniff boundary.
                        e.error_len().is_none()
                    }
                }
        };

        if !looks_binary && valid_unknown {
            let text_content = String::from_utf8_lossy(&buf).into_owned();
            return Ok(FilePreviewResult {
                path: path_str,
                kind: "text".to_string(),
                size_bytes,
                modified_at,
                data_url: None,
                text_content: Some(text_content),
                text_truncated: size_bytes > MAX_TEXT_PREVIEW_BYTES,
                image_width: None,
                image_height: None,
                note: None,
            });
        }
    }

    Ok(FilePreviewResult {
        path: path_str,
        kind: "unsupported".to_string(),
        size_bytes,
        modified_at,
        data_url: None,
        text_content: None,
        text_truncated: false,
        image_width: None,
        image_height: None,
        note: Some(
            "Định dạng này chưa hỗ trợ xem trực tiếp trong ứng dụng. Dùng Xem nhanh hệ thống hoặc Mở thư mục để kiểm tra."
                .to_string(),
        ),
    })
}

#[tauri::command]
pub async fn read_image_thumbnail(path: PathBuf) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        #[cfg(target_os = "ios")]
        if let Some(local_id) = path.to_string_lossy().strip_prefix("ios-photo://") {
            return ios_photo_thumbnail(local_id);
        }
        generate_or_load_thumbnail(&path)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn generate_or_load_thumbnail(path: &std::path::Path) -> Result<String, String> {
    if !path.exists() || !path.is_file() {
        return Err("File không tồn tại".to_string());
    }

    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();

    let is_std_image = matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp");
    let is_sips_image = matches!(ext.as_str(), "heic" | "heif" | "gif" | "bmp" | "tif" | "tiff");
    let is_video = matches!(
        ext.as_str(),
        "mov" | "mp4" | "mkv" | "m4v" | "webm" | "avi" | "3gp" | "flv" | "wmv" | "mts"
    ) || (ext == "ts" && is_mpeg_ts_video(path));

    if !is_std_image && !is_sips_image && !is_video {
        return Err("Định dạng media không hỗ trợ xem trước".to_string());
    }

    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    let mtime_secs = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let key_input = format!("{}|{}|{}", path.display(), meta.len(), mtime_secs);
    let hash_hex = blake3::hash(key_input.as_bytes()).to_hex().to_string();

    let cache_dir = default_thumb_cache_dir();
    let _ = std::fs::create_dir_all(&cache_dir);
    let cache_path = cache_dir.join(format!("{}.jpg", hash_hex));

    if let Ok(cached_bytes) = std::fs::read(&cache_path) {
        if !cached_bytes.is_empty() {
            return Ok(format!(
                "data:image/jpeg;base64,{}",
                BASE64.encode(&cached_bytes)
            ));
        }
    }

    let jpeg_bytes: Vec<u8> = if is_std_image {
        let img = image::open(path).map_err(|e| e.to_string())?;
        let thumb = img.resize(280, 280, FilterType::Triangle);
        let mut buf = Cursor::new(Vec::new());
        thumb
            .write_to(&mut buf, image::ImageFormat::Jpeg)
            .map_err(|e| e.to_string())?;
        let bytes = buf.into_inner();
        let _ = std::fs::write(&cache_path, &bytes);
        bytes
    } else if is_sips_image {
        generate_heic_thumbnail(path, &cache_path)?
    } else {
        generate_video_thumbnail(path, &cache_dir, &cache_path)?
    };

    if hash_hex.starts_with("00") {
        prune_thumb_cache(&cache_dir, 600);
    }

    Ok(format!(
        "data:image/jpeg;base64,{}",
        BASE64.encode(jpeg_bytes)
    ))
}

#[cfg(target_os = "macos")]
fn generate_heic_thumbnail(
    src: &std::path::Path,
    cache_path: &std::path::Path,
) -> Result<Vec<u8>, String> {
    let status = std::process::Command::new("sips")
        .args([
            "-s",
            "format",
            "jpeg",
            "-Z",
            "280",
            &src.to_string_lossy(),
            "--out",
            &cache_path.to_string_lossy(),
        ])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map_err(|e| e.to_string())?;

    if !status.success() {
        return Err("Không thể tạo thumbnail HEIC".to_string());
    }
    std::fs::read(cache_path).map_err(|e| e.to_string())
}

#[cfg(not(target_os = "macos"))]
fn generate_heic_thumbnail(
    _src: &std::path::Path,
    _cache_path: &std::path::Path,
) -> Result<Vec<u8>, String> {
    Err("HEIC chỉ hỗ trợ xem trước trên macOS".to_string())
}

#[cfg(target_os = "macos")]
fn generate_video_thumbnail(
    src: &std::path::Path,
    cache_dir: &std::path::Path,
    cache_path: &std::path::Path,
) -> Result<Vec<u8>, String> {
    let tmp_dir = cache_dir.join(format!("tmp-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;

    let spawn_res = std::process::Command::new("qlmanage")
        .args([
            "-t",
            "-s",
            "280",
            "-o",
            &tmp_dir.to_string_lossy(),
            &src.to_string_lossy(),
        ])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();

    let result = (|| -> Result<Vec<u8>, String> {
        let mut child = spawn_res.map_err(|e| e.to_string())?;
        let timeout = std::time::Duration::from_secs(5);
        let started = std::time::Instant::now();
        let st = loop {
            if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
                break status;
            }
            if started.elapsed() >= timeout {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Tạo khung hình video quá thời gian (5s)".to_string());
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        };

        if !st.success() {
            return Err("Không thể tạo poster video".to_string());
        }
        let png_path = std::fs::read_dir(&tmp_dir)
            .map_err(|e| e.to_string())?
            .flatten()
            .map(|e| e.path())
            .find(|p| p.extension().and_then(|s| s.to_str()).map(|s| s.eq_ignore_ascii_case("png")).unwrap_or(false))
            .ok_or_else(|| "Không tìm thấy khung hình video".to_string())?;

        let img = image::open(&png_path).map_err(|e| e.to_string())?;
        let mut buf = Cursor::new(Vec::new());
        img.write_to(&mut buf, image::ImageFormat::Jpeg)
            .map_err(|e| e.to_string())?;
        let bytes = buf.into_inner();
        let _ = std::fs::write(cache_path, &bytes);
        Ok(bytes)
    })();

    let _ = std::fs::remove_dir_all(&tmp_dir);
    result
}

#[cfg(not(target_os = "macos"))]
fn generate_video_thumbnail(
    _src: &std::path::Path,
    _cache_dir: &std::path::Path,
    _cache_path: &std::path::Path,
) -> Result<Vec<u8>, String> {
    Err("Video poster thumbnail chỉ hỗ trợ trên macOS".to_string())
}

fn default_thumb_cache_dir() -> PathBuf {
    default_app_root_dir().join("thumbs")
}

fn prune_thumb_cache(cache_dir: &std::path::Path, max_files: usize) {
    let Ok(entries) = std::fs::read_dir(cache_dir) else {
        return;
    };
    let mut files: Vec<(PathBuf, std::time::SystemTime)> = entries
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            if p.extension().and_then(|s| s.to_str()) != Some("jpg") {
                return None;
            }
            let modified = e.metadata().ok()?.modified().ok()?;
            Some((p, modified))
        })
        .collect();

    if files.len() <= max_files {
        return;
    }
    files.sort_by_key(|(_, m)| *m);
    let remove_count = files.len().saturating_sub(max_files);
    for (p, _) in files.into_iter().take(remove_count) {
        let _ = std::fs::remove_file(p);
    }
}

#[tauri::command]
pub fn scan_app_leftovers_cmd(state: State<'_, AppState>) -> Result<Vec<LeftoverDto>, String> {
    let installed = state
        .platform
        .list_installed_apps()
        .map_err(|e| e.to_string())?;
    let roots = state.platform.leftover_roots();
    let drive_id = state
        .platform
        .list_drives()
        .ok()
        .and_then(|d| d.into_iter().next())
        .map(|d| d.id)
        .unwrap_or_else(|| "System".to_string());

    let items = scan_app_leftovers(&roots, &installed, &drive_id)
        .into_iter()
        .map(LeftoverDto::from)
        .collect();
    Ok(items)
}

#[tauri::command]
pub fn scan_post_uninstall_leftovers(
    state: State<'_, AppState>,
    uninstalled_app_ids: Vec<String>,
    uninstalled_names: Vec<String>,
) -> Result<Vec<LeftoverDto>, String> {
    let installed = state
        .platform
        .list_installed_apps()
        .map_err(|e| e.to_string())?;
    let roots = state.platform.leftover_roots();
    let drive_id = state
        .platform
        .list_drives()
        .ok()
        .and_then(|d| d.into_iter().next())
        .map(|d| d.id)
        .unwrap_or_else(|| "System".to_string());

    let items = scan_leftovers_for_uninstalled_apps(
        &roots,
        &uninstalled_app_ids,
        &uninstalled_names,
        &installed,
        &drive_id,
    )
    .into_iter()
    .map(LeftoverDto::from)
    .collect();
    Ok(items)
}

#[tauri::command]
pub fn compute_free_up_plan(
    state: State<'_, AppState>,
    target_bytes: u64,
    include_review: bool,
) -> Result<FreeUpSuggestion, String> {
    let scan_guard = state.last_scan.lock().unwrap();
    let Some(scan) = scan_guard.as_ref() else {
        return Ok(FreeUpSuggestion {
            target_bytes,
            selected_item_ids: vec![],
            suggested_app_cache_ids: vec![],
            suggested_app_ids: vec![],
            suggested_apps: vec![],
            tiers_used: vec![],
            estimated_reclaimable_bytes: 0,
            shortfall_bytes: target_bytes,
            decision_count: 0,
            items: vec![],
        });
    };

    let mut candidates = scan.smart_clean_files.clone();
    for g in &scan.duplicate_groups {
        candidates.extend(g.files.iter().cloned());
    }
    candidates.extend(scan.developer_artifacts.iter().cloned());

    let mut apps = state.platform.list_installed_apps().unwrap_or_default();
    let pinned: HashSet<String> = state
        .db
        .list_pinned_app_ids()
        .unwrap_or_default()
        .into_iter()
        .map(|(id, _)| id)
        .collect();
    for app in &mut apps {
        if pinned.contains(&app.id) {
            app.is_pinned = true;
        }
    }

    Ok(build_unified_free_up_plan(
        target_bytes,
        &candidates,
        &scan.duplicate_groups,
        &apps,
        include_review,
    ))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FolderContentItem {
    pub path: PathBuf,
    pub name: String,
    pub is_dir: bool,
    pub size_bytes: u64,
    pub file_count: u64,
    pub modified_at: Option<DateTime<Utc>>,
    pub category_label: String,
    pub is_protected: bool,
    #[serde(default)]
    pub is_code_project: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FolderContentsResponse {
    pub folder_path: PathBuf,
    pub items: Vec<FolderContentItem>,
    pub total_items: usize,
    pub total_bytes: u64,
}

fn find_node_in_trees<'a>(nodes: &'a [FolderSizeNode], target: &std::path::Path) -> Option<&'a FolderSizeNode> {
    for node in nodes {
        if node.path == target {
            return Some(node);
        }
        if target.starts_with(&node.path) {
            if let Some(found) = find_node_in_trees(&node.children, target) {
                return Some(found);
            }
        }
    }
    None
}

fn quick_dir_stats(root: &std::path::Path, max_files: usize) -> (u64, u64) {
    let mut stack = vec![(root.to_path_buf(), 0usize)];
    let mut total_bytes = 0u64;
    let mut file_count = 0u64;
    while let Some((dir, depth)) = stack.pop() {
        if depth > 6 || file_count as usize >= max_files {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let p = entry.path();
            let Ok(meta) = std::fs::symlink_metadata(&p) else {
                continue;
            };
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                if !is_tcc_or_system_protected_dir(&p) {
                    stack.push((p, depth + 1));
                }
            } else if meta.is_file() {
                total_bytes = total_bytes.saturating_add(meta.len());
                file_count = file_count.saturating_add(1);
                if file_count as usize >= max_files {
                    break;
                }
            }
        }
    }
    (total_bytes, file_count)
}

#[tauri::command]
pub async fn list_folder_contents(
    state: State<'_, AppState>,
    path: PathBuf,
) -> Result<FolderContentsResponse, String> {
    let approved_roots = build_approved_roots(&state, &[]);
    if !is_path_within_roots(&path, &approved_roots) {
        return Err("Thư mục nằm ngoài phạm vi quét được phép".to_string());
    }
    if !path.exists() || !path.is_dir() {
        return Err("Thư mục không tồn tại".to_string());
    }

    let protected_folders = state
        .db
        .load_settings()
        .map(|s| s.protected_folders)
        .unwrap_or_default();
    let folder_trees = state
        .last_scan
        .lock()
        .unwrap()
        .as_ref()
        .map(|s| s.folder_trees.clone())
        .unwrap_or_default();

    tokio::task::spawn_blocking(move || {
        let mut items = Vec::new();
        let mut total_bytes = 0u64;
        let read_dir = std::fs::read_dir(&path).map_err(|e| e.to_string())?;

        for entry in read_dir.flatten().take(5000) {
            let p = entry.path();
            let Ok(meta) = std::fs::symlink_metadata(&p) else {
                continue;
            };
            if meta.file_type().is_symlink() {
                continue;
            }
            let is_dir = meta.is_dir();
            if is_dir && is_tcc_or_system_protected_dir(&p) {
                continue;
            }

            let name = p
                .file_name()
                .and_then(|n| n.to_str())
                .map(|s| s.to_string())
                .unwrap_or_else(|| p.display().to_string());

            let (size_bytes, file_count, category_label) = if is_dir {
                if let Some(node) = find_node_in_trees(&folder_trees, &p) {
                    (node.size_bytes, node.file_count, "Thư mục".to_string())
                } else {
                    let (bytes, count) = quick_dir_stats(&p, 5000);
                    (bytes, count, "Thư mục".to_string())
                }
            } else {
                (
                    meta.len(),
                    1,
                    classify_file_category_label(&p).to_string(),
                )
            };

            let is_protected = is_protected_personal_or_system_path(&p)
                || (!protected_folders.is_empty()
                    && (is_path_within_roots(&p, &protected_folders)
                        || (is_dir
                            && protected_folders
                                .iter()
                                .any(|pf| is_path_within_roots(pf, std::slice::from_ref(&p))))));

            let is_code_project = is_dir && is_code_project_dir(&p);

            let modified_at = meta.modified().ok().map(DateTime::<Utc>::from);
            total_bytes = total_bytes.saturating_add(size_bytes);

            items.push(FolderContentItem {
                path: p,
                name,
                is_dir,
                size_bytes,
                file_count,
                modified_at,
                category_label,
                is_protected,
                is_code_project,
            });
        }

        items.sort_by(|a, b| {
            b.size_bytes
                .cmp(&a.size_bytes)
                .then_with(|| b.is_dir.cmp(&a.is_dir))
                .then_with(|| a.name.cmp(&b.name))
        });

        let total_items = items.len();
        items.truncate(500);

        Ok(FolderContentsResponse {
            folder_path: path,
            items,
            total_items,
            total_bytes,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmptyTrashResult {
    pub removed_count: u64,
    pub freed_bytes: u64,
}

#[tauri::command]
pub async fn empty_trash(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<EmptyTrashResult, String> {
    let platform = state.platform.clone();
    let (removed_count, freed_bytes) =
        tokio::task::spawn_blocking(move || platform.empty_trash())
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
    refresh_tray_tooltip(&app, state.platform.as_ref());
    Ok(EmptyTrashResult {
        removed_count,
        freed_bytes,
    })
}

#[tauri::command]
pub async fn preview_cleanup_plan(
    state: State<'_, AppState>,
    plan: CleanupPlan,
) -> Result<PlanPreviewSummary, String> {
    let ctx = build_validation_ctx(&state, &plan);
    tokio::task::spawn_blocking(move || {
        validate_plan(&plan, &ctx).map_err(|errs| {
            errs.into_iter()
                .map(|e| e.to_string())
                .collect::<Vec<_>>()
                .join("; ")
        })?;
        Ok(summarize_plan(&plan))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn execute_cleanup_plan(
    app: AppHandle,
    state: State<'_, AppState>,
    plan: CleanupPlan,
) -> Result<CleanupJobRecord, String> {
    let control = QueueControl::new();
    {
        *state.active_job_control.lock().unwrap() = Some(control.clone());
    }

    let ctx = build_validation_ctx(&state, &plan);
    let db = state.db.clone();
    let platform = state.platform.clone();
    let app_handle = app.clone();

    let res = tokio::task::spawn_blocking(move || {
        execute_plan(&plan, &ctx, platform.as_ref(), db.as_ref(), &control, |ev| {
            let _ = app_handle.emit("job-progress", ev);
        })
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;

    *state.active_job_control.lock().unwrap() = None;
    let removed_paths: HashSet<PathBuf> = res
        .items
        .iter()
        .filter(|i| i.status == clean_core::QueueItemStatus::VerifiedSuccess)
        .filter_map(|i| i.path.clone())
        .collect();
    if !removed_paths.is_empty() {
        if let Some(scan) = state.last_scan.lock().unwrap().as_mut() {
            prune_removed_paths_from_scan(scan, &removed_paths);
        }
        let _ = tokio::task::spawn_blocking(move || prune_saved_scan_cache(&removed_paths)).await;
    }
    refresh_tray_tooltip(&app, state.platform.as_ref());
    Ok(res)
}

#[tauri::command]
pub fn stop_cleanup_run(state: State<'_, AppState>) -> Result<(), String> {
    if let Some(ctrl) = state.active_job_control.lock().unwrap().as_ref() {
        ctrl.request_stop();
    }
    Ok(())
}

#[tauri::command]
pub fn skip_current_item(state: State<'_, AppState>) -> Result<(), String> {
    if let Some(ctrl) = state.active_job_control.lock().unwrap().as_ref() {
        ctrl.request_skip_current();
    }
    Ok(())
}

#[tauri::command]
pub async fn resume_cleanup_run(
    app: AppHandle,
    state: State<'_, AppState>,
    run_id: String,
) -> Result<CleanupJobRecord, String> {
    let control = QueueControl::new();
    {
        *state.active_job_control.lock().unwrap() = Some(control.clone());
    }

    let db = state.db.clone();
    let platform = state.platform.clone();
    let roots = build_approved_roots(&state, &[]);
    let app_handle = app.clone();

    let res = tokio::task::spawn_blocking(move || {
        resume_run(&run_id, &roots, platform.as_ref(), db.as_ref(), &control, |ev| {
            let _ = app_handle.emit("job-progress", ev);
        })
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;

    *state.active_job_control.lock().unwrap() = None;
    let removed_paths: HashSet<PathBuf> = res
        .items
        .iter()
        .filter(|i| i.status == clean_core::QueueItemStatus::VerifiedSuccess)
        .filter_map(|i| i.path.clone())
        .collect();
    if !removed_paths.is_empty() {
        if let Some(scan) = state.last_scan.lock().unwrap().as_mut() {
            prune_removed_paths_from_scan(scan, &removed_paths);
        }
        let _ = tokio::task::spawn_blocking(move || prune_saved_scan_cache(&removed_paths)).await;
    }
    refresh_tray_tooltip(&app, state.platform.as_ref());
    Ok(res)
}

#[tauri::command]
pub fn get_cleanup_history(state: State<'_, AppState>) -> Result<Vec<CleanupJobRecord>, String> {
    state.db.list_runs().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn restore_trashed_item(
    state: State<'_, AppState>,
    path: PathBuf,
    trashed_path: Option<PathBuf>,
) -> Result<bool, String> {
    state
        .platform
        .restore_trashed_file(&path, trashed_path.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_cleanup_history(state: State<'_, AppState>) -> Result<(), String> {
    state.db.clear_history().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_folder_growth(state: State<'_, AppState>) -> Result<FolderGrowthResult, String> {
    let snaps = state
        .db
        .list_recent_snapshots(2)
        .map_err(|e| e.to_string())?;
    if snaps.len() < 2 {
        return Ok(FolderGrowthResult {
            status: FolderGrowthStatus::InsufficientHistory,
            deltas: Vec::new(),
        });
    }
    Ok(diff_snapshots(&snaps[1], &snaps[0]))
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state.db.load_settings().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_settings(state: State<'_, AppState>, settings: AppSettings) -> Result<(), String> {
    state.db.save_settings(&settings).map_err(|e| e.to_string())
}

fn build_approved_roots(state: &AppState, extra_roots: &[PathBuf]) -> Vec<PathBuf> {
    let mut approved_roots = state.platform.default_scan_roots();
    approved_roots.extend(state.platform.leftover_roots());
    if let Ok(settings) = state.db.load_settings() {
        approved_roots.extend(settings.scan_roots);
    }
    if let Some(home) = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
    {
        for rel in GLOBAL_DEV_CACHE_REL_PATHS {
            approved_roots.push(home.join(rel));
        }
        for rel in HIDDEN_SPACE_HOG_REL_PATHS {
            approved_roots.push(home.join(rel));
        }
    }
    if let Some(scan) = state.last_scan.lock().unwrap().as_ref() {
        approved_roots.extend(scan.roots.clone());
    }
    approved_roots.extend(extra_roots.iter().cloned());
    approved_roots
}

fn build_validation_ctx(state: &AppState, plan: &CleanupPlan) -> ValidationContext {
    let approved_roots = build_approved_roots(state, &plan.approved_roots);

    let duplicate_groups = state
        .last_scan
        .lock()
        .unwrap()
        .as_ref()
        .map(|s| s.duplicate_groups.clone())
        .unwrap_or_default();

    let pinned_app_ids = state
        .db
        .list_pinned_app_ids()
        .unwrap_or_default()
        .into_iter()
        .map(|(id, _)| id)
        .collect();

    let needs_app_check = plan
        .items
        .iter()
        .any(|i| i.action == clean_core::PlanActionKind::UninstallApp);
    let protected_app_ids = if needs_app_check {
        state
            .platform
            .list_installed_apps()
            .unwrap_or_default()
            .into_iter()
            .filter(|a| a.is_system_or_protected)
            .map(|a| a.id)
            .collect()
    } else {
        Vec::new()
    };

    let protected_folders = state
        .db
        .load_settings()
        .map(|s| s.protected_folders)
        .unwrap_or_default();

    ValidationContext {
        approved_roots,
        duplicate_groups,
        protected_app_ids,
        pinned_app_ids,
        protected_folders,
    }
}

pub fn create_app_state() -> AppState {
    let db_path = default_db_path();
    let db = Arc::new(JobDb::open(&db_path).expect("failed to initialize local SQLite database"));
    let platform: Arc<dyn PlatformAdapter> = Arc::from(create_native_platform());

    AppState {
        db,
        platform,
        active_scan_cancel: Mutex::new(None),
        active_job_control: Mutex::new(None),
        last_scan: Mutex::new(None),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppCacheInfo {
    pub db_bytes: u64,
    pub wal_bytes: u64,
    pub thumbs_bytes: u64,
    pub thumbs_count: u64,
    pub scan_cache_bytes: u64,
}

static APP_DATA_DIR: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

#[allow(dead_code)]
pub fn set_app_data_dir(dir: PathBuf) {
    let _ = APP_DATA_DIR.set(dir);
}

fn default_app_root_dir() -> PathBuf {
    if let Some(dir) = APP_DATA_DIR.get() {
        return dir.clone();
    }
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        return home.join(".clean-app");
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        return local.join("Clean");
    }
    std::env::temp_dir().join("clean-app")
}

fn default_scan_cache_path() -> PathBuf {
    default_app_root_dir().join("last_scan.json")
}

fn save_scan_cache_to_disk(output: &ScanOutput) {
    let path = default_scan_cache_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let Ok(bytes) = serde_json::to_vec(output) else {
        return;
    };
    let tmp = path.with_extension("json.tmp");
    if std::fs::write(&tmp, &bytes).is_ok() {
        let _ = std::fs::rename(&tmp, &path);
    }
}

fn load_scan_cache_from_disk() -> Option<ScanOutput> {
    let path = default_scan_cache_path();
    let bytes = std::fs::read(&path).ok()?;
    serde_json::from_slice::<ScanOutput>(&bytes).ok()
}

fn prune_removed_paths_from_scan(scan: &mut ScanOutput, removed: &HashSet<PathBuf>) {
    let keep_path = |p: &PathBuf| -> bool {
        !removed
            .iter()
            .any(|rem| p == rem || p.starts_with(rem))
    };
    scan.smart_clean_files.retain(|f| keep_path(&f.path));
    scan.media_items.retain(|f| keep_path(&f.path));
    scan.document_items.retain(|f| keep_path(&f.path));
    scan.hidden_space_hogs.retain(|f| keep_path(&f.path));
    scan.developer_artifacts.retain(|f| keep_path(&f.path));
    for group in &mut scan.duplicate_groups {
        group.files.retain(|f| keep_path(&f.path));
    }
    scan.duplicate_groups.retain(|g| g.files.len() >= 2);
}

fn prune_saved_scan_cache(removed: &HashSet<PathBuf>) {
    if let Some(mut saved) = load_scan_cache_from_disk() {
        prune_removed_paths_from_scan(&mut saved, removed);
        save_scan_cache_to_disk(&saved);
    }
}

fn compute_app_cache_info() -> AppCacheInfo {
    let db_path = default_db_path();
    let db_bytes = std::fs::metadata(&db_path).map(|m| m.len()).unwrap_or(0);
    let wal_path = PathBuf::from(format!("{}-wal", db_path.display()));
    let shm_path = PathBuf::from(format!("{}-shm", db_path.display()));
    let wal_bytes = std::fs::metadata(&wal_path).map(|m| m.len()).unwrap_or(0)
        + std::fs::metadata(&shm_path).map(|m| m.len()).unwrap_or(0);

    let thumb_dir = default_thumb_cache_dir();
    let mut thumbs_bytes = 0u64;
    let mut thumbs_count = 0u64;
    if let Ok(entries) = std::fs::read_dir(&thumb_dir) {
        for entry in entries.flatten() {
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    thumbs_bytes = thumbs_bytes.saturating_add(meta.len());
                    thumbs_count += 1;
                }
            }
        }
    }

    let scan_cache_bytes = std::fs::metadata(default_scan_cache_path())
        .map(|m| m.len())
        .unwrap_or(0);

    AppCacheInfo {
        db_bytes,
        wal_bytes,
        thumbs_bytes,
        thumbs_count,
        scan_cache_bytes,
    }
}

#[tauri::command]
pub async fn get_app_cache_info() -> Result<AppCacheInfo, String> {
    tokio::task::spawn_blocking(compute_app_cache_info)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn clear_app_thumb_cache(state: State<'_, AppState>) -> Result<AppCacheInfo, String> {
    let _ = state.db.checkpoint_wal();
    tokio::task::spawn_blocking(|| {
        let thumb_dir = default_thumb_cache_dir();
        if let Ok(entries) = std::fs::read_dir(&thumb_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    let _ = std::fs::remove_dir_all(p);
                } else {
                    let _ = std::fs::remove_file(p);
                }
            }
        }
        compute_app_cache_info()
    })
    .await
    .map_err(|e| e.to_string())
}

fn default_db_path() -> PathBuf {
    default_app_root_dir().join("history.sqlite")
}

#[tauri::command]
pub fn quick_look_file(path: PathBuf) -> Result<(), String> {
    if !path.exists() {
        return Err("File không tồn tại".to_string());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("qlmanage")
            .args(["-p", &path.to_string_lossy()])
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &path.to_string_lossy()])
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
}

#[tauri::command]
pub async fn inspect_archive_contents(path: PathBuf) -> Result<ArchiveInspectResult, String> {
    tokio::task::spawn_blocking(move || inspect_archive(&path, 500))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_startup_items() -> Result<Vec<StartupItem>, String> {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from);
    tokio::task::spawn_blocking(move || scan_startup_items(home.as_deref()))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn toggle_startup_item(plist_path: PathBuf, enabled: bool) -> Result<bool, String> {
    let Some(home) = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
    else {
        return Err("Không xác định được thư mục người dùng".to_string());
    };
    tokio::task::spawn_blocking(move || set_user_startup_item_enabled(&plist_path, &home, enabled))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn remove_orphaned_startup_item(
    state: State<'_, AppState>,
    plist_path: PathBuf,
) -> Result<bool, String> {
    let Some(home) = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
    else {
        return Err("Không xác định được thư mục người dùng".to_string());
    };
    let user_agents_dir = home.join("Library/LaunchAgents");
    if !is_path_within_roots(&plist_path, &[user_agents_dir]) {
        return Err("Chỉ được phép dọn file .plist trong ~/Library/LaunchAgents".to_string());
    }
    let items = scan_startup_items(Some(&home));
    let Some(matched) = items.into_iter().find(|it| it.plist_path == plist_path) else {
        return Err("Không tìm thấy mục khởi động".to_string());
    };
    if matched.is_apple_system || !matched.is_orphaned {
        return Err("Chỉ được phép xóa nhanh các LaunchAgent mồ côi không thuộc Apple".to_string());
    }
    let platform = state.platform.clone();
    tokio::task::spawn_blocking(move || {
        platform
            .trash_file(&plist_path)
            .map(|_| true)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn refresh_tray_tooltip(app: &AppHandle, platform: &dyn PlatformAdapter) {
    #[cfg(desktop)]
    {
        if let Some(tray) = app.tray_by_id("main-tray") {
            let free_gb = platform
                .list_drives()
                .ok()
                .and_then(|d| d.into_iter().next())
                .map(|d| format!("Còn trống {:.1} GB", d.free_bytes as f64 / 1_073_741_824.0))
                .unwrap_or_else(|| "Storage Monitor".to_string());
            let _ = tray.set_tooltip(Some(&format!("Mai Clean • {}", free_gb)));
        }
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, platform);
    }
}

#[cfg(target_os = "ios")]
extern "C" {
    fn maiclean_ios_scan_photos() -> *mut std::os::raw::c_char;
    fn maiclean_ios_photo_thumbnail(id: *const std::os::raw::c_char) -> *mut std::os::raw::c_char;
    fn maiclean_ios_free_cstr(ptr: *mut std::os::raw::c_char);
}

#[cfg(target_os = "ios")]
#[derive(Debug, Deserialize)]
struct IosPhotoScanResponse {
    #[serde(default)]
    authorized: bool,
    #[serde(default)]
    assets: Vec<IosPhotoAsset>,
}

#[cfg(target_os = "ios")]
#[derive(Debug, Deserialize)]
struct IosPhotoAsset {
    id: String,
    filename: String,
    size_bytes: u64,
    created_at: Option<String>,
    modified_at: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    kind: String,
}

#[cfg(target_os = "ios")]
fn ios_photo_thumbnail(local_id: &str) -> Result<String, String> {
    use std::ffi::{CStr, CString};
    let c_id = CString::new(local_id).map_err(|e| e.to_string())?;
    let ptr = unsafe { maiclean_ios_photo_thumbnail(c_id.as_ptr()) };
    if ptr.is_null() {
        return Err("Không tạo được ảnh xem trước từ PhotoKit".to_string());
    }
    let out = unsafe { CStr::from_ptr(ptr) }
        .to_string_lossy()
        .into_owned();
    unsafe { maiclean_ios_free_cstr(ptr) };
    if out.is_empty() {
        Err("Thumbnail trống".to_string())
    } else {
        Ok(out)
    }
}

#[cfg(target_os = "ios")]
fn scan_ios_photo_library_into(out: &mut ScanOutput, large_file_threshold_bytes: u64) {
    use clean_core::{Evidence, FileCategory, FileEntry, Recoverability, RiskLevel};
    use std::ffi::CStr;

    let ptr = unsafe { maiclean_ios_scan_photos() };
    if ptr.is_null() {
        return;
    }
    let json_str = unsafe { CStr::from_ptr(ptr) }.to_string_lossy().into_owned();
    unsafe { maiclean_ios_free_cstr(ptr) };

    let Ok(resp) = serde_json::from_str::<IosPhotoScanResponse>(&json_str) else {
        return;
    };
    if !resp.authorized || resp.assets.is_empty() {
        return;
    }

    let photo_root = PathBuf::from("ios-photo://");
    if !out.roots.contains(&photo_root) {
        out.roots.push(photo_root);
    }

    let now = Utc::now();
    let mut photo_cat_bytes = 0u64;
    let mut video_cat_bytes = 0u64;
    let mut added_count = 0u64;

    for asset in resp.assets {
        let modified_at = asset
            .modified_at
            .as_deref()
            .or(asset.created_at.as_deref())
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc));

        let category = match asset.kind.as_str() {
            "screenshot" => FileCategory::Screenshot,
            "screen_recording" => FileCategory::ScreenRecording,
            "video" => FileCategory::LargeVideo,
            _ => FileCategory::Photo,
        };

        out.media_summary.total_count += 1;
        out.media_summary.total_bytes = out
            .media_summary
            .total_bytes
            .saturating_add(asset.size_bytes);

        match category {
            FileCategory::Screenshot => {
                out.media_summary.screenshot_count += 1;
                out.media_summary.screenshot_bytes = out
                    .media_summary
                    .screenshot_bytes
                    .saturating_add(asset.size_bytes);
                photo_cat_bytes = photo_cat_bytes.saturating_add(asset.size_bytes);
            }
            FileCategory::ScreenRecording => {
                out.media_summary.screen_recording_count += 1;
                out.media_summary.screen_recording_bytes = out
                    .media_summary
                    .screen_recording_bytes
                    .saturating_add(asset.size_bytes);
                video_cat_bytes = video_cat_bytes.saturating_add(asset.size_bytes);
            }
            FileCategory::LargeVideo => {
                out.media_summary.video_count += 1;
                out.media_summary.video_bytes = out
                    .media_summary
                    .video_bytes
                    .saturating_add(asset.size_bytes);
                video_cat_bytes = video_cat_bytes.saturating_add(asset.size_bytes);
            }
            _ => {
                out.media_summary.photo_count += 1;
                out.media_summary.photo_bytes = out
                    .media_summary
                    .photo_bytes
                    .saturating_add(asset.size_bytes);
                photo_cat_bytes = photo_cat_bytes.saturating_add(asset.size_bytes);
            }
        }

        if let Some(ts) = modified_at {
            let days = (now - ts).num_days();
            if days >= 30 {
                out.media_summary.unused_30d_count += 1;
                out.media_summary.unused_30d_bytes = out
                    .media_summary
                    .unused_30d_bytes
                    .saturating_add(asset.size_bytes);
            }
            if days >= 90 {
                out.media_summary.unused_90d_count += 1;
                out.media_summary.unused_90d_bytes = out
                    .media_summary
                    .unused_90d_bytes
                    .saturating_add(asset.size_bytes);
            }
            if days >= 180 {
                out.media_summary.unused_180d_count += 1;
                out.media_summary.unused_180d_bytes = out
                    .media_summary
                    .unused_180d_bytes
                    .saturating_add(asset.size_bytes);
            }
            if days >= 365 {
                out.media_summary.unused_365d_count += 1;
                out.media_summary.unused_365d_bytes = out
                    .media_summary
                    .unused_365d_bytes
                    .saturating_add(asset.size_bytes);
            }
        }

        let unused_note = modified_at
            .map(|ts| {
                let d = (now - ts).num_days();
                if d > 0 {
                    format!("{} ngày chưa dùng", d)
                } else {
                    "mới tạo".to_string()
                }
            })
            .unwrap_or_else(|| "Thư viện iPhone".to_string());

        let reason = format!(
            "{} ({}) — chuyển vào Đã xóa gần đây trên iPhone",
            asset.filename, unused_note
        );
        let virtual_path = PathBuf::from(format!("ios-photo://{}", asset.id));

        let entry = FileEntry {
            id: format!("ios-photo-{}", asset.id),
            path: virtual_path,
            drive_id: "ios-internal".to_string(),
            size_bytes: asset.size_bytes,
            modified_at,
            category,
            risk: RiskLevel::Review,
            recoverability: Recoverability::Trash,
            reason,
            evidence: vec![Evidence {
                kind: "ios_photokit".to_string(),
                detail: asset.filename.clone(),
                confidence_score: 95,
            }],
            is_hardlink_secondary: false,
            inode_key: None,
            is_cloud_only: false,
            selected_by_default: false,
            duplicate_group_id: None,
            is_kept_copy: false,
            project_name: None,
            image_width: asset.width,
            image_height: asset.height,
            project_last_active_days: None,
            is_active_project: false,
            last_used_at: modified_at,
        };

        if matches!(category, FileCategory::LargeVideo | FileCategory::ScreenRecording)
            && asset.size_bytes >= large_file_threshold_bytes
        {
            let mut large_entry = entry.clone();
            large_entry.id = format!("ios-large-{}", asset.id);
            large_entry.category = FileCategory::LargeFile;
            out.smart_clean_files.push(large_entry);
        }

        out.media_items.push(entry);
        added_count += 1;
    }

    out.files_scanned = out.files_scanned.saturating_add(added_count);
    for (cat_name, extra_bytes) in [("Hình ảnh", photo_cat_bytes), ("Video", video_cat_bytes)] {
        if extra_bytes > 0 {
            if let Some(existing) = out
                .category_breakdown
                .iter_mut()
                .find(|c| c.category == cat_name)
            {
                existing.size_bytes = existing.size_bytes.saturating_add(extra_bytes);
            } else {
                out.category_breakdown.push(CategoryBreakdown {
                    category: cat_name.to_string(),
                    size_bytes: extra_bytes,
                });
            }
        }
    }
}

#[cfg(test)]
mod preview_tests {
    use super::*;
    use std::io::Write;

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "maiclean-preview-test-{}-{}",
            label,
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn previews_text_file_and_marks_truncation() {
        let dir = make_temp_dir("text");
        let small = dir.join("note.txt");
        std::fs::write(&small, "Xin chao Mai Clean\nDong 2").unwrap();
        let res = build_file_preview(&small).unwrap();
        assert_eq!(res.kind, "text");
        assert!(!res.text_truncated);
        assert!(res.text_content.unwrap().contains("Mai Clean"));

        let large = dir.join("big.log");
        std::fs::write(&large, "a".repeat(40_000)).unwrap();
        let large_res = build_file_preview(&large).unwrap();
        assert_eq!(large_res.kind, "text");
        assert!(large_res.text_truncated);
        assert_eq!(large_res.text_content.unwrap().len(), MAX_TEXT_PREVIEW_BYTES as usize);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn binary_file_with_nul_bytes_returns_unsupported() {
        let dir = make_temp_dir("bin");
        let bin = dir.join("payload.dat");
        std::fs::write(&bin, [0x01u8, 0x02, 0x00, 0x04, 0x7f]).unwrap();
        let res = build_file_preview(&bin).unwrap();
        assert_eq!(res.kind, "unsupported");
        assert!(res.text_content.is_none());
        assert!(res.data_url.is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rgba_png_returns_jpeg_data_url_with_dimensions() {
        let dir = make_temp_dir("img");
        let img_path = dir.join("sample.png");
        let mut rgba = image::RgbaImage::new(32, 24);
        for pixel in rgba.pixels_mut() {
            *pixel = image::Rgba([40, 120, 220, 180]);
        }
        image::DynamicImage::ImageRgba8(rgba)
            .save_with_format(&img_path, image::ImageFormat::Png)
            .unwrap();

        let res = build_file_preview(&img_path).unwrap();
        assert_eq!(res.kind, "image");
        assert_eq!(res.image_width, Some(32));
        assert_eq!(res.image_height, Some(24));
        assert!(res
            .data_url
            .as_deref()
            .unwrap_or("")
            .starts_with("data:image/jpeg;base64,"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn zip_file_returns_archive_kind() {
        let dir = make_temp_dir("zip");
        let zip_path = dir.join("bundle.zip");
        let mut f = std::fs::File::create(&zip_path).unwrap();
        f.write_all(b"PK\x05\x06").unwrap();
        f.write_all(&[0u8; 18]).unwrap();
        drop(f);

        let res = build_file_preview(&zip_path).unwrap();
        assert_eq!(res.kind, "archive");
        assert!(res.data_url.is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }
}

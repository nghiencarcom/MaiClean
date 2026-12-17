use crate::walker::{CancelToken, WalkedFile};
use clean_core::{Evidence, FileCategory, FileEntry, Recoverability, RiskLevel, SimilarPhotoGroup};
use image::imageops::FilterType;
use rayon::prelude::*;
use std::path::Path;
use uuid::Uuid;

const MAX_DHASH_DISTANCE: u32 = 6;

/// Finds visually similar photos using 8x8 dHash (default limits suitable for direct/unit usage).
pub fn find_similar_photos(
    walked: &[WalkedFile],
    drive_id: &str,
    cancel: &CancelToken,
) -> Vec<SimilarPhotoGroup> {
    find_similar_photos_with_limits(walked, drive_id, 0, 400, cancel)
}

/// Finds visually similar photos skipping build/cache noise, files smaller than `min_size_bytes`,
/// and capping decoded candidates to `max_images` largest photos so scanning never stalls CPU.
pub fn find_similar_photos_with_limits(
    walked: &[WalkedFile],
    drive_id: &str,
    min_size_bytes: u64,
    max_images: usize,
    cancel: &CancelToken,
) -> Vec<SimilarPhotoGroup> {
    if cancel.is_cancelled() {
        return Vec::new();
    }

    let mut candidates: Vec<&WalkedFile> = walked
        .iter()
        .filter(|f| {
            !f.is_cloud_only
                && !f.is_hardlink_secondary
                && f.size_bytes >= min_size_bytes
                && is_supported_image(&f.path)
                && !is_non_photo_asset_path(&f.path)
        })
        .collect();

    candidates.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));

    // Cap HEIC/HEIF conversion to at most 60 largest files so macOS sips never slows down scans
    let mut image_files: Vec<&WalkedFile> = Vec::with_capacity(max_images.min(candidates.len()));
    let mut heic_count = 0usize;
    for f in candidates {
        if image_files.len() >= max_images {
            break;
        }
        if is_heic_ext(&f.path) {
            if heic_count >= 60 {
                continue;
            }
            heic_count += 1;
        }
        image_files.push(f);
    }

    let hashes: Vec<(&WalkedFile, u64, u32, u32)> = image_files
        .par_iter()
        .filter_map(|f| {
            if cancel.is_cancelled() {
                return None;
            }
            compute_dhash_and_dims(&f.path).map(|(h, w, ht)| (*f, h, w, ht))
        })
        .collect();

    let mut used = vec![false; hashes.len()];
    let mut groups = Vec::new();

    for i in 0..hashes.len() {
        if used[i] || cancel.is_cancelled() {
            continue;
        }
        let (base_file, base_hash, base_w, base_h) = hashes[i];
        let mut cluster = vec![(base_file, 0u32, base_w, base_h)];

        for j in (i + 1)..hashes.len() {
            if used[j] {
                continue;
            }
            let dist = (base_hash ^ hashes[j].1).count_ones();
            if dist <= MAX_DHASH_DISTANCE {
                used[j] = true;
                cluster.push((hashes[j].0, dist, hashes[j].2, hashes[j].3));
            }
        }

        if cluster.len() >= 2 {
            used[i] = true;
            let group_id = Uuid::new_v4().to_string();
            let max_dist = cluster.iter().map(|(_, d, _, _)| *d).max().unwrap_or(0);
            let similarity = ((64 - max_dist) as f32 / 64.0) * 100.0;

            let files = cluster
                .into_iter()
                .map(|(f, dist, w, h)| FileEntry {
                    id: Uuid::new_v4().to_string(),
                    path: f.path.clone(),
                    drive_id: drive_id.to_string(),
                    size_bytes: f.size_bytes,
                    modified_at: f.modified_at,
                    category: FileCategory::SimilarPhoto,
                    risk: RiskLevel::Review,
                    recoverability: Recoverability::ManualOnly,
                    reason: format!(
                        "Ảnh tương tự ({}×{}, khoảng cách dHash {}/64) — luôn chọn thủ công",
                        w, h, dist
                    ),
                    evidence: vec![Evidence {
                        kind: "perceptual_dhash".to_string(),
                        detail: format!("{}×{} • Hamming distance {}", w, h, dist),
                        confidence_score: (100 - dist as u8 * 5).max(50),
                    }],
                    is_hardlink_secondary: false,
                    inode_key: f.inode_key,
                    is_cloud_only: false,
                    selected_by_default: false,
                    duplicate_group_id: None,
                    is_kept_copy: false,
                    project_name: None,
                    image_width: Some(w),
                    image_height: Some(h),
                    project_last_active_days: None,
                    is_active_project: false,
                    last_used_at: f.modified_at,
                })
                .collect();

            groups.push(SimilarPhotoGroup {
                group_id,
                similarity_score: similarity,
                files,
            });
        }
    }

    groups
}

fn is_non_photo_asset_path(path: &Path) -> bool {
    let s = path.to_string_lossy().to_lowercase();
    s.contains("/node_modules/")
        || s.contains("\\node_modules\\")
        || s.contains("/target/")
        || s.contains("/.git/")
        || s.contains("/library/caches/")
        || s.contains("/library/logs/")
        || s.contains(".app/contents/")
        || s.contains(".photoslibrary")
        || s.contains(".photolibrary")
        || s.contains(".aplibrary")
        || s.contains("/.venv/")
        || s.contains("/__pycache__/")
        || s.contains("/.next/")
}

fn is_heic_ext(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    matches!(ext.as_str(), "heic" | "heif")
}

fn is_supported_image(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    #[cfg(target_os = "macos")]
    {
        matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp" | "heic" | "heif")
    }
    #[cfg(not(target_os = "macos"))]
    {
        matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp")
    }
}

fn compute_dhash_and_dims(path: &Path) -> Option<(u64, u32, u32)> {
    #[cfg(target_os = "macos")]
    if is_heic_ext(path) {
        return compute_heic_dhash_macos(path);
    }

    let img = image::open(path).ok()?;
    let width = img.width();
    let height = img.height();
    let hash = dhash_from_dynamic_image(&img);
    Some((hash, width, height))
}

#[cfg(target_os = "macos")]
fn compute_heic_dhash_macos(path: &Path) -> Option<(u64, u32, u32)> {
    let tmp_jpg = std::env::temp_dir().join(format!("clean-dhash-{}.jpg", Uuid::new_v4()));
    let status = std::process::Command::new("sips")
        .args([
            "-s",
            "format",
            "jpeg",
            "-Z",
            "128",
            &path.to_string_lossy(),
            "--out",
            &tmp_jpg.to_string_lossy(),
        ])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .ok()?;

    if !status.success() {
        let _ = std::fs::remove_file(&tmp_jpg);
        return None;
    }

    let img_res = image::open(&tmp_jpg);
    let _ = std::fs::remove_file(&tmp_jpg);
    let img = img_res.ok()?;

    let (orig_w, orig_h) = read_sips_dimensions(path).unwrap_or((img.width(), img.height()));
    let hash = dhash_from_dynamic_image(&img);
    Some((hash, orig_w, orig_h))
}

#[cfg(target_os = "macos")]
fn read_sips_dimensions(path: &Path) -> Option<(u32, u32)> {
    let out = std::process::Command::new("sips")
        .args(["-g", "pixelWidth", "-g", "pixelHeight", &path.to_string_lossy()])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut w = None;
    let mut h = None;
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(val) = trimmed.strip_prefix("pixelWidth:") {
            w = val.trim().parse::<u32>().ok();
        } else if let Some(val) = trimmed.strip_prefix("pixelHeight:") {
            h = val.trim().parse::<u32>().ok();
        }
    }
    match (w, h) {
        (Some(width), Some(height)) if width > 0 && height > 0 => Some((width, height)),
        _ => None,
    }
}

fn dhash_from_dynamic_image(img: &image::DynamicImage) -> u64 {
    let gray = img.resize_exact(9, 8, FilterType::Triangle).to_luma8();
    let mut hash = 0u64;
    let mut bit = 0u32;
    for y in 0..8 {
        for x in 0..8 {
            let left = gray.get_pixel(x, y)[0];
            let right = gray.get_pixel(x + 1, y)[0];
            if left > right {
                hash |= 1u64 << bit;
            }
            bit += 1;
        }
    }
    hash
}

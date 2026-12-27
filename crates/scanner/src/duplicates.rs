use crate::walker::{CancelToken, WalkedFile};
use chrono::{DateTime, Utc};
use clean_core::{DuplicateGroup, Evidence, FileCategory, FileEntry, Recoverability, RiskLevel};
use rayon::prelude::*;
use std::collections::HashMap;
use std::fs::File;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use uuid::Uuid;

const PARTIAL_HASH_BYTES: usize = 4096;
const COMPARE_CHUNK_BYTES: usize = 64 * 1024;
const MAX_DUPLICATE_GROUPS: usize = 500;
const HASH_CACHE_MIN_BYTES: u64 = 64 * 1024;
const MAX_NEW_HASH_CACHE_ENTRIES: usize = 50_000;
pub const DEFAULT_DUPLICATE_MIN_BYTES: u64 = 16 * 1024;

fn is_build_or_cache_noise(path: &Path) -> bool {
    let s = path.to_string_lossy().to_lowercase();
    s.contains("/node_modules/")
        || s.contains("\\node_modules\\")
        || s.contains("/target/debug/")
        || s.contains("/target/release/")
        || s.contains("/.git/")
        || s.contains("/library/caches/")
        || s.contains("/library/logs/")
        || s.contains(".app/contents/")
        || s.contains("/__pycache__/")
        || s.contains("/.venv/")
        || s.contains("/dist/")
        || s.contains("/.next/")
        || s.contains("/.nuxt/")
        || s.contains("/.turbo/")
        || s.contains("/pods/")
        || s.contains("/deriveddata/")
        || s.contains("/vendor/")
        || s.contains("/build/")
        || s.contains("/image-thumbnails/")
        || s.contains("/video-thumbnails/")
        || s.contains("/.cache/")
}

#[derive(Debug, Clone)]
pub struct CachedFileHash {
    pub size_bytes: u64,
    pub modified_at: Option<DateTime<Utc>>,
    pub full_blake3: [u8; 32],
}

pub type HashCacheMap = HashMap<PathBuf, CachedFileHash>;

/// Finds exact duplicates using an empty in-memory cache (1-byte threshold for test fixtures).
pub fn find_exact_duplicates(
    walked: &[WalkedFile],
    drive_id: &str,
    cancel: &CancelToken,
) -> Vec<DuplicateGroup> {
    let empty_cache = HashCacheMap::new();
    let (groups, _) =
        find_exact_duplicates_with_min_size(walked, drive_id, cancel, &empty_cache, 1);
    groups
}

/// Finds exact duplicates in 4 stages with incremental SQLite hash cache support,
/// skipping files smaller than `DEFAULT_DUPLICATE_MIN_BYTES` (16 KB) for speed.
pub fn find_exact_duplicates_with_cache(
    walked: &[WalkedFile],
    drive_id: &str,
    cancel: &CancelToken,
    cache: &HashCacheMap,
) -> (Vec<DuplicateGroup>, Vec<(PathBuf, CachedFileHash)>) {
    find_exact_duplicates_with_min_size(
        walked,
        drive_id,
        cancel,
        cache,
        DEFAULT_DUPLICATE_MIN_BYTES,
    )
}

/// Finds exact duplicates in 4 stages with incremental SQLite hash cache support and configurable minimum file size:
/// 1. Group non-cloud, >= `min_bytes`, primary-inode files by size (excludes hardlink aliases!)
/// 2. Partial 4 KiB hash (skipped for cache hits whose size & mtime are unchanged)
/// 3. Full BLAKE3 hash (parallel via rayon; reused from cache when unchanged)
/// 4. Byte-for-byte comparison before confirming any DuplicateGroup
pub fn find_exact_duplicates_with_min_size(
    walked: &[WalkedFile],
    drive_id: &str,
    cancel: &CancelToken,
    cache: &HashCacheMap,
    min_bytes: u64,
) -> (Vec<DuplicateGroup>, Vec<(PathBuf, CachedFileHash)>) {
    if cancel.is_cancelled() {
        return (Vec::new(), Vec::new());
    }

    // Step 1: Group by file size, excluding cloud-only, tiny/empty, build/cache noise, and secondary hardlinks
    let mut by_size: HashMap<u64, Vec<&WalkedFile>> = HashMap::new();
    for f in walked {
        if f.size_bytes == 0
            || f.size_bytes < min_bytes
            || f.is_cloud_only
            || f.is_hardlink_secondary
            || is_build_or_cache_noise(&f.path)
        {
            continue;
        }
        by_size.entry(f.size_bytes).or_default().push(f);
    }

    let size_candidates: Vec<&WalkedFile> = by_size
        .into_values()
        .filter(|list| list.len() >= 2)
        .flatten()
        .collect();

    // Split candidates into incremental cache hits vs uncached files
    let mut full_hashed: Vec<(&WalkedFile, [u8; 32])> = Vec::new();
    let mut need_hash: Vec<&WalkedFile> = Vec::new();

    for f in size_candidates {
        if let Some(hit) = cache.get(&f.path) {
            if hit.size_bytes == f.size_bytes && hit.modified_at == f.modified_at {
                full_hashed.push((f, hit.full_blake3));
                continue;
            }
        }
        need_hash.push(f);
    }

    // Step 2: Partial hash (first 4 KiB) on uncached candidates
    let partial_hashed: Vec<(&WalkedFile, [u8; 32])> = need_hash
        .par_iter()
        .filter_map(|f| {
            if cancel.is_cancelled() {
                return None;
            }
            partial_blake3(&f.path).ok().map(|h| (*f, h))
        })
        .collect();

    // Also include cache-hit files in partial grouping so a cache hit still pairs with a new uncached copy!
    // Wait: if a file is a cache hit, we ALREADY know its full BLAKE3 hash!
    // Only filter out uncached files whose partial hash is unique across BOTH uncached AND cache-hit candidates of same size?
    // Simpler & 100% accurate: check if same-size group has >= 2 total or if partial hash appears >= 2 among uncached, OR if a cache hit exists with that size!
    let mut sizes_with_cache_hits: HashMap<u64, usize> = HashMap::new();
    for (f, _) in &full_hashed {
        *sizes_with_cache_hits.entry(f.size_bytes).or_default() += 1;
    }

    let mut by_partial: HashMap<(u64, [u8; 32]), Vec<&WalkedFile>> = HashMap::new();
    for (f, h) in partial_hashed {
        by_partial.entry((f.size_bytes, h)).or_default().push(f);
    }

    let partial_candidates: Vec<&WalkedFile> = by_partial
        .into_iter()
        .filter(|((sz, _), list)| list.len() >= 2 || sizes_with_cache_hits.contains_key(sz))
        .flat_map(|(_, list)| list)
        .collect();

    // Step 3: Full BLAKE3 hash for uncached candidates
    let newly_hashed: Vec<(&WalkedFile, [u8; 32])> = partial_candidates
        .par_iter()
        .filter_map(|f| {
            if cancel.is_cancelled() {
                return None;
            }
            full_blake3(&f.path).ok().map(|h| (*f, *h.as_bytes()))
        })
        .collect();

    let mut newly_hashed_for_cache: Vec<(&WalkedFile, [u8; 32])> = newly_hashed
        .iter()
        .copied()
        .filter(|(f, _)| f.size_bytes >= HASH_CACHE_MIN_BYTES)
        .collect();
    newly_hashed_for_cache.sort_by(|a, b| b.0.size_bytes.cmp(&a.0.size_bytes));
    newly_hashed_for_cache.truncate(MAX_NEW_HASH_CACHE_ENTRIES);

    let mut new_cache_entries = Vec::with_capacity(newly_hashed_for_cache.len());
    for (f, hash_bytes) in &newly_hashed_for_cache {
        new_cache_entries.push((
            f.path.clone(),
            CachedFileHash {
                size_bytes: f.size_bytes,
                modified_at: f.modified_at,
                full_blake3: *hash_bytes,
            },
        ));
    }

    full_hashed.extend(newly_hashed);

    let mut by_full: HashMap<(u64, [u8; 32]), Vec<&WalkedFile>> = HashMap::new();
    for (f, hash_bytes) in full_hashed {
        by_full.entry((f.size_bytes, hash_bytes)).or_default().push(f);
    }

    // Step 4: Byte-for-byte verification & canonical keep-one assignment
    let mut groups = Vec::new();
    for ((size_bytes, hash_bytes), mut files) in by_full {
        if cancel.is_cancelled() {
            break;
        }
        if files.len() < 2 {
            continue;
        }

        // Deterministic sort so canonical copy is stable
        files.sort_by(|a, b| a.path.cmp(&b.path));

        // Verify every candidate matches files[0] byte-for-byte
        let mut verified = Vec::with_capacity(files.len());
        let canonical = files[0];
        verified.push(canonical);

        for candidate in &files[1..] {
            if matches!(verify_bytes_equal(&canonical.path, &candidate.path), Ok(true)) {
                verified.push(*candidate);
            }
        }

        if verified.len() < 2 {
            continue;
        }

        let group_id = Uuid::new_v4().to_string();
        let hash_hex = blake3::Hash::from(hash_bytes).to_hex().to_string();

        let entries: Vec<FileEntry> = verified
            .iter()
            .enumerate()
            .map(|(idx, f)| {
                let is_kept = idx == 0;
                FileEntry {
                    id: Uuid::new_v4().to_string(),
                    path: f.path.clone(),
                    drive_id: drive_id.to_string(),
                    size_bytes,
                    modified_at: f.modified_at,
                    category: FileCategory::Duplicate,
                    risk: RiskLevel::Low,
                    recoverability: Recoverability::Trash,
                    reason: if is_kept {
                        "Bản gốc được giữ lại (đã kiểm tra từng byte)".to_string()
                    } else {
                        "Trùng khớp 100% nội dung (BLAKE3 + so sánh từng byte)".to_string()
                    },
                    evidence: vec![Evidence {
                        kind: "byte_verified_blake3".to_string(),
                        detail: format!("BLAKE3 {} ({} bytes)", &hash_hex[..12], size_bytes),
                        confidence_score: 100,
                    }],
                    is_hardlink_secondary: false,
                    inode_key: f.inode_key,
                    is_cloud_only: false,
                    selected_by_default: !is_kept,
                    duplicate_group_id: Some(group_id.clone()),
                    is_kept_copy: is_kept,
                    project_name: None,
                    image_width: None,
                    image_height: None,
                    project_last_active_days: None,
                    is_active_project: false,
                    last_used_at: f.modified_at,
                }
            })
            .collect();

        groups.push(DuplicateGroup {
            group_id,
            blake3_hash: hash_hex,
            byte_verified: true,
            size_bytes,
            files: entries,
        });
    }

    groups.sort_by(|a, b| {
        let reclaim_a = (a.files.len().saturating_sub(1) as u64).saturating_mul(a.size_bytes);
        let reclaim_b = (b.files.len().saturating_sub(1) as u64).saturating_mul(b.size_bytes);
        reclaim_b.cmp(&reclaim_a)
    });
    groups.truncate(MAX_DUPLICATE_GROUPS);
    (groups, new_cache_entries)
}

fn partial_blake3(path: &Path) -> io::Result<[u8; 32]> {
    let mut f = File::open(path)?;
    let mut buf = [0u8; PARTIAL_HASH_BYTES];
    let n = f.read(&mut buf)?;
    Ok(*blake3::hash(&buf[..n]).as_bytes())
}

pub fn full_blake3(path: &Path) -> io::Result<blake3::Hash> {
    let mut f = File::open(path)?;
    let mut hasher = blake3::Hasher::new();
    let mut buf = vec![0u8; COMPARE_CHUNK_BYTES];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher.finalize())
}

/// Strictly compares two files byte-for-byte.
pub fn verify_bytes_equal(a: &Path, b: &Path) -> io::Result<bool> {
    let mut fa = File::open(a)?;
    let mut fb = File::open(b)?;
    let mut buf_a = vec![0u8; COMPARE_CHUNK_BYTES];
    let mut buf_b = vec![0u8; COMPARE_CHUNK_BYTES];

    loop {
        let na = fa.read(&mut buf_a)?;
        let nb = fb.read(&mut buf_b)?;
        if na != nb {
            return Ok(false);
        }
        if na == 0 {
            return Ok(true);
        }
        if buf_a[..na] != buf_b[..nb] {
            return Ok(false);
        }
    }
}

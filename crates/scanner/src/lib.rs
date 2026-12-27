pub mod archive_inspect;
pub mod developer;
pub mod documents;
pub mod duplicates;
pub mod leftovers;
pub mod media;
pub mod similar_photos;
pub mod smart_clean;
pub mod space_analyzer;
pub mod startup;
pub mod system_hogs;
pub mod walker;

use chrono::{DateTime, Utc};
use clean_core::{
    CategoryBreakdown, DuplicateGroup, FileEntry, FolderSizeNode, ScanSnapshot, SimilarPhotoGroup,
};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use uuid::Uuid;

pub use archive_inspect::{inspect_archive, ArchiveInspectEntry, ArchiveInspectResult};
pub use developer::{scan_developer_artifacts, scan_global_dev_and_ai_caches, GLOBAL_DEV_CACHE_REL_PATHS};
pub use documents::{classify_document_files, DocumentSummary};
pub use duplicates::{
    find_exact_duplicates, find_exact_duplicates_with_cache, find_exact_duplicates_with_min_size,
    verify_bytes_equal, CachedFileHash, HashCacheMap, DEFAULT_DUPLICATE_MIN_BYTES,
};
pub use leftovers::{scan_app_leftovers, scan_leftovers_for_uninstalled_apps, LeftoverCandidate};
pub use media::{classify_media_files, is_mpeg_ts_video, MediaSummary};
pub use similar_photos::{find_similar_photos, find_similar_photos_with_limits};
pub use smart_clean::{classify_smart_clean_files, SmartCleanRules};
pub use space_analyzer::{
    build_category_breakdown, build_folder_tree, classify_file_category_label, diff_snapshots,
    flatten_snapshot_sizes, is_code_project_dir, reconcile_system_breakdown,
};
pub use startup::{
    scan_startup_dir, scan_startup_items, set_user_startup_item_enabled, StartupItem,
};
pub use system_hogs::{
    list_time_machine_local_snapshots, scan_hidden_space_hogs, HIDDEN_SPACE_HOG_REL_PATHS,
};
pub use walker::{
    is_tcc_or_system_protected_dir, recommended_io_threads, walk_roots, walk_roots_with_options,
    CancelToken, WalkOptions, WalkResult, WalkStats, WalkedFile,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanProgress {
    pub phase: String,
    pub files_scanned: u64,
    pub current_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanOutput {
    pub scan_id: String,
    pub roots: Vec<PathBuf>,
    pub cancelled: bool,
    pub files_scanned: u64,
    pub skipped_unreadable: u64,
    pub skipped_symlinks_out_of_scope: u64,
    pub skipped_cloud_only: u64,
    pub hardlink_aliases: u64,
    pub smart_clean_files: Vec<FileEntry>,
    pub duplicate_groups: Vec<DuplicateGroup>,
    pub similar_photo_groups: Vec<SimilarPhotoGroup>,
    pub developer_artifacts: Vec<FileEntry>,
    #[serde(default)]
    pub media_items: Vec<FileEntry>,
    #[serde(default)]
    pub media_summary: MediaSummary,
    #[serde(default)]
    pub document_items: Vec<FileEntry>,
    #[serde(default)]
    pub document_summary: DocumentSummary,
    #[serde(default)]
    pub hidden_space_hogs: Vec<FileEntry>,
    #[serde(default)]
    pub time_machine_snapshots: Vec<String>,
    pub folder_trees: Vec<FolderSizeNode>,
    pub category_breakdown: Vec<CategoryBreakdown>,
    #[serde(default)]
    pub total_disk_used_bytes: u64,
    #[serde(default)]
    pub total_scanned_bytes: u64,
    #[serde(default)]
    pub unscanned_system_bytes: u64,
    #[serde(default)]
    pub trash_bytes_at_scan: u64,
    #[serde(default)]
    pub scanned_at: Option<DateTime<Utc>>,
    pub snapshot: ScanSnapshot,
}

pub fn run_full_scan<F>(
    roots: &[PathBuf],
    drive_id: &str,
    rules: &SmartCleanRules,
    include_similar_photos: bool,
    cancel: &CancelToken,
    on_progress: F,
) -> ScanOutput
where
    F: FnMut(ScanProgress),
{
    let empty_cache = HashCacheMap::new();
    let (output, _) = run_full_scan_with_cache(
        roots,
        drive_id,
        rules,
        include_similar_photos,
        &empty_cache,
        None,
        cancel,
        on_progress,
    );
    output
}

#[allow(clippy::too_many_arguments)]
pub fn run_full_scan_with_cache<F>(
    roots: &[PathBuf],
    drive_id: &str,
    rules: &SmartCleanRules,
    include_similar_photos: bool,
    hash_cache: &HashCacheMap,
    home_dir: Option<&std::path::Path>,
    cancel: &CancelToken,
    mut on_progress: F,
) -> (ScanOutput, Vec<(PathBuf, CachedFileHash)>)
where
    F: FnMut(ScanProgress),
{
    on_progress(ScanProgress {
        phase: "walking".to_string(),
        files_scanned: 0,
        current_path: roots
            .first()
            .map(|p| p.display().to_string())
            .unwrap_or_default(),
    });

    let walk = walk_roots(roots, cancel, |count, path| {
        on_progress(ScanProgress {
            phase: "walking".to_string(),
            files_scanned: count,
            current_path: path.display().to_string(),
        });
    });

    on_progress(ScanProgress {
        phase: "classifying".to_string(),
        files_scanned: walk.stats.files_seen,
        current_path: String::new(),
    });

    let smart_clean_files = classify_smart_clean_files(&walk.files, drive_id, rules);

    on_progress(ScanProgress {
        phase: "duplicates".to_string(),
        files_scanned: walk.stats.files_seen,
        current_path: String::new(),
    });
    let (duplicate_groups, new_hashes) =
        find_exact_duplicates_with_cache(&walk.files, drive_id, cancel, hash_cache);

    let similar_photo_groups = if include_similar_photos && !cancel.is_cancelled() {
        on_progress(ScanProgress {
            phase: "similar_photos".to_string(),
            files_scanned: walk.stats.files_seen,
            current_path: String::new(),
        });
        find_similar_photos_with_limits(&walk.files, drive_id, 32 * 1024, 300, cancel)
    } else {
        Vec::new()
    };

    let mut developer_artifacts = if !cancel.is_cancelled() {
        scan_developer_artifacts(&walk.files, drive_id)
    } else {
        Vec::new()
    };

    if let Some(home) = home_dir {
        if !cancel.is_cancelled() {
            let mut global_items = scan_global_dev_and_ai_caches(home, drive_id, cancel);
            let existing: std::collections::HashSet<PathBuf> =
                developer_artifacts.iter().map(|d| d.path.clone()).collect();
            global_items.retain(|g| !existing.contains(&g.path));
            developer_artifacts.extend(global_items);
            developer_artifacts.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
        }
    }

    let (media_items, media_summary) = if !cancel.is_cancelled() {
        on_progress(ScanProgress {
            phase: "media".to_string(),
            files_scanned: walk.stats.files_seen,
            current_path: String::new(),
        });
        classify_media_files(&walk.files, drive_id, cancel)
    } else {
        (Vec::new(), MediaSummary::default())
    };

    let (document_items, document_summary) = if !cancel.is_cancelled() {
        on_progress(ScanProgress {
            phase: "documents".to_string(),
            files_scanned: walk.stats.files_seen,
            current_path: String::new(),
        });
        classify_document_files(&walk.files, drive_id, cancel)
    } else {
        (Vec::new(), DocumentSummary::default())
    };

    let hidden_space_hogs = if !cancel.is_cancelled() {
        if let Some(home) = home_dir {
            scan_hidden_space_hogs(home, drive_id, cancel)
        } else {
            Vec::new()
        }
    } else {
        Vec::new()
    };

    let time_machine_snapshots = if !cancel.is_cancelled() {
        list_time_machine_local_snapshots()
    } else {
        Vec::new()
    };

    let folder_trees = build_folder_tree(roots, &walk.files, 5);
    let category_breakdown = build_category_breakdown(&walk.files);
    let snapshot = ScanSnapshot {
        id: Uuid::new_v4().to_string(),
        created_at: chrono::Utc::now(),
        root_paths: roots.to_vec(),
        folder_sizes: flatten_snapshot_sizes(&folder_trees),
    };

    let output = ScanOutput {
        scan_id: Uuid::new_v4().to_string(),
        roots: roots.to_vec(),
        cancelled: cancel.is_cancelled() || walk.stats.cancelled,
        files_scanned: walk.stats.files_seen,
        skipped_unreadable: walk.stats.skipped_unreadable,
        skipped_symlinks_out_of_scope: walk.stats.skipped_symlinks_out_of_scope,
        skipped_cloud_only: walk.stats.skipped_cloud_only,
        hardlink_aliases: walk.stats.hardlink_aliases,
        smart_clean_files,
        duplicate_groups,
        similar_photo_groups,
        developer_artifacts,
        media_items,
        media_summary,
        document_items,
        document_summary,
        hidden_space_hogs,
        time_machine_snapshots,
        folder_trees,
        category_breakdown,
        total_disk_used_bytes: 0,
        total_scanned_bytes: 0,
        unscanned_system_bytes: 0,
        trash_bytes_at_scan: 0,
        scanned_at: Some(Utc::now()),
        snapshot,
    };

    (output, new_hashes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use clean_core::{AppComponentKind, Recoverability, RiskLevel};
    use image::{ImageBuffer, Rgb};
    use std::fs::{self, File};
    use std::io::Write;
    use tempfile::tempdir;

    #[test]
    fn duplicate_finder_verifies_bytes_and_ignores_hardlinks() {
        let dir = tempdir().unwrap();
        let p1 = dir.path().join("orig.bin");
        let p2 = dir.path().join("copy.bin");
        let p_hard = dir.path().join("hardlink.bin");
        let p_diff = dir.path().join("diff.bin");

        fs::write(&p1, b"hello clean duplicate content 123456").unwrap();
        fs::write(&p2, b"hello clean duplicate content 123456").unwrap();
        fs::write(&p_diff, b"hello clean different content 123456").unwrap();
        fs::hard_link(&p1, &p_hard).unwrap();

        let cancel = CancelToken::new();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        assert_eq!(walk.stats.hardlink_aliases, 1);

        let groups = find_exact_duplicates(&walk.files, "disk", &cancel);
        assert_eq!(groups.len(), 1);
        assert!(groups[0].byte_verified);
        // Must only see 2 real copies (p1 & p2), NOT the hardlink alias
        assert_eq!(groups[0].files.len(), 2);
        assert_eq!(groups[0].files.iter().filter(|f| f.is_kept_copy).count(), 1);
    }

    #[test]
    fn space_analyzer_does_not_double_count_hardlinks() {
        let dir = tempdir().unwrap();
        let p1 = dir.path().join("a.dat");
        let p2 = dir.path().join("b.dat");
        fs::write(&p1, vec![7u8; 4096]).unwrap();
        fs::hard_link(&p1, &p2).unwrap();

        let cancel = CancelToken::new();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        let trees = build_folder_tree(&[dir.path().to_path_buf()], &walk.files, 2);
        assert_eq!(trees[0].size_bytes, 4096);
        assert_eq!(trees[0].type_breakdown.len(), 1);
        assert_eq!(trees[0].type_breakdown[0].size_bytes, 4096);
    }

    #[test]
    fn walker_handles_symlink_loops_and_out_of_scope_symlinks_and_cloud_placeholders() {
        let dir = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let scope = dir.path().join("scope");
        fs::create_dir_all(&scope).unwrap();
        fs::write(scope.join("local.tmp"), b"temp").unwrap();
        fs::write(scope.join("photo.jpg.icloud"), b"placeholder").unwrap();

        let outside_file = outside.path().join("secret.txt");
        fs::write(&outside_file, b"outside").unwrap();

        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&scope, scope.join("loop_link")).unwrap();
            std::os::unix::fs::symlink(&outside_file, scope.join("escape_link")).unwrap();
        }

        let cancel = CancelToken::new();
        let walk = walk_roots(&[scope.clone()], &cancel, |_, _| {});
        assert!(!walk.stats.cancelled);
        assert!(walk.stats.skipped_cloud_only >= 1);
        #[cfg(unix)]
        assert!(walk.stats.skipped_symlinks_out_of_scope >= 1);
        // Should never contain outside_file
        assert!(!walk.files.iter().any(|f| f.path == outside_file));
    }

    #[test]
    fn walker_respects_cancellation() {
        let dir = tempdir().unwrap();
        for i in 0..20 {
            fs::write(dir.path().join(format!("f{}.txt", i)), b"abc").unwrap();
        }
        let cancel = CancelToken::new();
        cancel.cancel();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        assert!(walk.stats.cancelled);
        assert!(walk.files.is_empty());
    }

    #[test]
    fn developer_clean_separates_target_from_source_and_env() {
        let dir = tempdir().unwrap();
        let proj = dir.path().join("my_rust_app");
        let target_dir = proj.join("target").join("debug");
        let src_dir = proj.join("src");
        fs::create_dir_all(&target_dir).unwrap();
        fs::create_dir_all(&src_dir).unwrap();

        fs::write(proj.join("Cargo.toml"), b"[package]\nname=\"demo\"\n").unwrap();
        fs::write(proj.join(".env"), b"SECRET=123").unwrap();
        fs::write(src_dir.join("main.rs"), b"fn main() {}").unwrap();
        let mut bin = File::create(target_dir.join("app.o")).unwrap();
        bin.write_all(&vec![1u8; 2048]).unwrap();

        let cancel = CancelToken::new();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        let dev = scan_developer_artifacts(&walk.files, "disk");
        assert_eq!(dev.len(), 1);
        assert!(dev[0].path.ends_with("target"));
        assert_eq!(dev[0].size_bytes, 2048);
    }

    #[test]
    fn similar_photos_are_never_selected_by_default() {
        let dir = tempdir().unwrap();
        let img1: ImageBuffer<Rgb<u8>, Vec<u8>> = ImageBuffer::from_fn(32, 32, |x, y| {
            Rgb([(x * 7) as u8, (y * 7) as u8, 128])
        });
        let img2: ImageBuffer<Rgb<u8>, Vec<u8>> = ImageBuffer::from_fn(32, 32, |x, y| {
            Rgb([(x * 7) as u8, (y * 7) as u8, 130])
        });
        img1.save(dir.path().join("a.png")).unwrap();
        img2.save(dir.path().join("b.png")).unwrap();

        let cancel = CancelToken::new();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        let groups = find_similar_photos(&walk.files, "disk", &cancel);
        assert_eq!(groups.len(), 1);
        assert!(groups[0].files.iter().all(|f| !f.selected_by_default));
        assert!(groups[0].files.iter().all(|f| f.image_width == Some(32) && f.image_height == Some(32)));
        assert!(groups[0]
            .files
            .iter()
            .all(|f| f.recoverability == Recoverability::ManualOnly));
    }

    #[test]
    fn leftovers_scan_distinguishes_evidence_and_protects_user_data() {
        let dir = tempdir().unwrap();
        let caches = dir.path().join("Caches");
        let app_support = dir.path().join("Application Support");
        fs::create_dir_all(caches.join("com.old.app")).unwrap();
        fs::write(caches.join("com.old.app").join("cache.bin"), b"1234").unwrap();
        fs::create_dir_all(app_support.join("com.old.app")).unwrap();
        fs::write(app_support.join("com.old.app").join("save.dat"), b"5678").unwrap();

        let results = scan_app_leftovers(&[caches, app_support], &[], "disk");
        assert_eq!(results.len(), 2);

        let cache_item = results
            .iter()
            .find(|r| r.component.kind == AppComponentKind::Cache)
            .unwrap();
        assert!(cache_item.component.selected_by_default);
        assert_eq!(cache_item.component.risk, RiskLevel::Low);

        let data_item = results
            .iter()
            .find(|r| r.component.kind == AppComponentKind::UserData)
            .unwrap();
        assert!(!data_item.component.selected_by_default);
        assert_eq!(data_item.component.risk, RiskLevel::Protected);
    }

    #[test]
    fn incremental_hash_cache_reuses_unchanged_and_detects_active_dev_and_ai_caches() {
        let dir = tempdir().unwrap();
        let a = dir.path().join("dup1.bin");
        let b = dir.path().join("dup2.bin");
        let payload = vec![0x5Au8; 64 * 1024 + 13];
        fs::write(&a, &payload).unwrap();
        fs::write(&b, &payload).unwrap();

        let cancel = CancelToken::new();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        let empty = HashCacheMap::new();
        let (groups1, new_entries) =
            find_exact_duplicates_with_cache(&walk.files, "disk", &cancel, &empty);
        assert_eq!(groups1.len(), 1);
        assert_eq!(new_entries.len(), 2);

        let mut cache = HashCacheMap::new();
        for (p, h) in new_entries {
            cache.insert(p, h);
        }
        let (groups2, new_entries2) =
            find_exact_duplicates_with_cache(&walk.files, "disk", &cancel, &cache);
        assert_eq!(groups2.len(), 1);
        assert!(new_entries2.is_empty(), "Cached unchanged files should not be re-hashed");

        // Active Rust project (freshly written src/) should be marked is_active_project = true & Review
        let proj = dir.path().join("fresh_rust");
        fs::create_dir_all(proj.join("src")).unwrap();
        fs::create_dir_all(proj.join("target")).unwrap();
        fs::write(proj.join("Cargo.toml"), b"[package]\nname=\"fresh\"").unwrap();
        fs::write(proj.join("src/main.rs"), b"fn main(){}").unwrap();
        fs::write(proj.join("target/out.rlib"), b"12345").unwrap();

        let walk_dev = walk_roots(&[proj], &cancel, |_, _| {});
        let dev_items = scan_developer_artifacts(&walk_dev.files, "disk");
        assert_eq!(dev_items.len(), 1);
        assert!(dev_items[0].is_active_project);
        assert_eq!(dev_items[0].risk, RiskLevel::Review);

        // Global AI cache detection
        let fake_home = tempdir().unwrap();
        fs::create_dir_all(fake_home.path().join(".ollama/models")).unwrap();
        fs::write(fake_home.path().join(".ollama/models/llama.gguf"), b"modelbytes").unwrap();
        let global_items = scan_global_dev_and_ai_caches(fake_home.path(), "disk", &cancel);
        assert_eq!(global_items.len(), 1);
        assert_eq!(global_items[0].risk, RiskLevel::Review);
        assert_eq!(global_items[0].project_name.as_deref(), Some("Ollama AI"));
    }

    #[test]
    fn aggregates_library_caches_and_prunes_tcc_and_build_noise() {
        let dir = tempdir().unwrap();
        let app_cache = dir.path().join("Library/Caches/com.example.app/shards");
        fs::create_dir_all(&app_cache).unwrap();
        fs::write(app_cache.join("a.bin"), vec![1u8; 1024]).unwrap();
        fs::write(app_cache.join("b.bin"), vec![1u8; 1024]).unwrap();

        let tcc_dir = dir.path().join("Library/Caches/com.apple.Safari");
        fs::create_dir_all(&tcc_dir).unwrap();
        fs::write(tcc_dir.join("secret.db"), b"123").unwrap();

        let nm = dir.path().join("proj/node_modules/pkg");
        fs::create_dir_all(&nm).unwrap();
        fs::write(nm.join("index.js"), b"same-content-across-nm").unwrap();
        fs::write(nm.join("index2.js"), b"same-content-across-nm").unwrap();

        let cancel = CancelToken::new();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        // Safari TCC dir must be pruned by walker
        assert!(!walk.files.iter().any(|f| f.path.to_string_lossy().contains("com.apple.Safari")));

        // Library/Caches/com.example.app must be aggregated into 1 folder entry of 2048 bytes
        let smart = classify_smart_clean_files(&walk.files, "disk", &SmartCleanRules::default());
        assert_eq!(smart.len(), 1);
        assert!(smart[0].path.ends_with("com.example.app"));
        assert_eq!(smart[0].size_bytes, 2048);

        // Duplicates must ignore node_modules & Library/Caches
        let dups = find_exact_duplicates(&walk.files, "disk", &cancel);
        assert!(dups.is_empty());
    }

    #[test]
    fn media_scanner_classifies_screenshots_videos_audio_and_excludes_protected_paths() {
        let dir = tempdir().unwrap();
        let desktop = dir.path().join("Desktop");
        let pictures = dir.path().join("Pictures");
        let movies = dir.path().join("Movies");
        let photos_lib = dir.path().join("Pictures/Photos Library.photoslibrary/originals");
        let nm = dir.path().join("proj/node_modules/pkg");
        fs::create_dir_all(&desktop).unwrap();
        fs::create_dir_all(&pictures).unwrap();
        fs::create_dir_all(&movies).unwrap();
        fs::create_dir_all(&photos_lib).unwrap();
        fs::create_dir_all(&nm).unwrap();

        // High-entropy 200x200 PNG > 50 KB so size > 50 KB AND header-only image_dimensions = 200x200
        let noisy_img: ImageBuffer<Rgb<u8>, Vec<u8>> = ImageBuffer::from_fn(200, 200, |x, y| {
            let v = ((x.wrapping_mul(37) ^ y.wrapping_mul(73)).wrapping_mul(19)) as u8;
            Rgb([v, (v ^ 0x5A), (x.wrapping_add(y) * 13) as u8])
        });
        noisy_img
            .save(desktop.join("Screenshot 2026-12-01 at 10.00.00.png"))
            .unwrap();
        noisy_img
            .save(desktop.join("Ảnh chụp màn hình 2026-12-02 lúc 09.15.00.png"))
            .unwrap();
        // Regular user photo > 50 KB -> FileCategory::Photo
        fs::write(pictures.join("vacation-photo.jpg"), vec![0xAAu8; 64 * 1024]).unwrap();
        // Small icon <= 50 KB must NOT be included
        let small_icon: ImageBuffer<Rgb<u8>, Vec<u8>> =
            ImageBuffer::from_fn(16, 16, |_, _| Rgb([10, 20, 30]));
        small_icon.save(desktop.join("tiny-icon.png")).unwrap();

        // Screen recording (.mov > 50 KB)
        let rec_path = desktop.join("Screen Recording 2026-12-01.mov");
        fs::write(&rec_path, vec![1u8; 128 * 1024]).unwrap();

        // Video > 50 KB (even < 10 MB, e.g. 200 KB) -> FileCategory::LargeVideo
        let vid_path = movies.join("clip-short.mp4");
        let vid_file = File::create(&vid_path).unwrap();
        vid_file.set_len(200 * 1024).unwrap();

        // Audio > 50 KB (e.g. 150 KB) -> FileCategory::LargeAudio
        let aud_path = movies.join("voice-note.m4a");
        let aud_file = File::create(&aud_path).unwrap();
        aud_file.set_len(150 * 1024).unwrap();

        // Excluded paths: Apple Photos Library & node_modules
        noisy_img
            .save(photos_lib.join("Screenshot-inside-photos-lib.png"))
            .unwrap();
        let nm_vid = File::create(nm.join("demo.mp4")).unwrap();
        nm_vid.set_len(256 * 1024).unwrap();

        let cancel = CancelToken::new();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        let (items, summary) = classify_media_files(&walk.files, "disk", &cancel);

        assert_eq!(summary.photo_count, 1);
        assert_eq!(summary.screenshot_count, 2);
        assert_eq!(summary.screen_recording_count, 1);
        assert_eq!(summary.video_count, 1);
        assert_eq!(summary.audio_count, 1);
        assert_eq!(summary.total_count, 6);
        assert_eq!(items.len(), 6);

        for item in &items {
            assert_eq!(item.risk, RiskLevel::Review);
            assert_eq!(item.recoverability, Recoverability::Trash);
            assert!(!item.selected_by_default);
            assert!(item.size_bytes > 50 * 1024);
            assert!(item.last_used_at.is_some());
            assert!(!item.path.to_string_lossy().contains(".photoslibrary"));
            assert!(!item.path.to_string_lossy().contains("node_modules"));
        }

        let screenshots: Vec<&FileEntry> = items
            .iter()
            .filter(|i| i.category == clean_core::FileCategory::Screenshot)
            .collect();
        assert_eq!(screenshots.len(), 2);
        assert!(screenshots
            .iter()
            .all(|s| s.image_width == Some(200) && s.image_height == Some(200)));
    }

    #[test]
    fn reconcile_system_breakdown_accounts_for_protected_system_space() {
        let mut breakdown = vec![
            CategoryBreakdown {
                category: "Ứng dụng".to_string(),
                size_bytes: 100,
            },
            CategoryBreakdown {
                category: "Video".to_string(),
                size_bytes: 400,
            },
        ];
        let unscanned = reconcile_system_breakdown(&mut breakdown, 2000, 500, 200, 150, 50);
        assert_eq!(unscanned, 1100);
        let sum: u64 = breakdown.iter().map(|b| b.size_bytes).sum();
        assert_eq!(sum, 2000);
        assert!(breakdown
            .iter()
            .any(|b| b.category.contains("Hệ thống") && b.size_bytes == 1100));
    }

    #[test]
    fn smart_clean_captures_large_files_down_to_50mb() {
        let dir = tempdir().unwrap();
        let p_60mb = dir.path().join("archive.iso");
        let f = File::create(&p_60mb).unwrap();
        f.set_len(60 * 1024 * 1024).unwrap();

        let cancel = CancelToken::new();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        let entries = classify_smart_clean_files(&walk.files, "disk", &SmartCleanRules::default());
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].category, clean_core::FileCategory::LargeFile);
        assert_eq!(entries[0].size_bytes, 60 * 1024 * 1024);
    }

    #[test]
    fn ts_typescript_text_is_ignored_while_mpeg_ts_stream_is_classified_as_video() {
        let dir = tempdir().unwrap();
        // Large TypeScript source file (> 50 KB)
        let ts_code = dir.path().join("fonts.ts");
        let mut text = String::from("export const fonts = [\n");
        while text.len() < 60 * 1024 {
            text.push_str("  \"Inter\",\n");
        }
        text.push_str("];\n");
        fs::write(&ts_code, text.as_bytes()).unwrap();

        // Valid 60 KB MPEG-TS stream (0x47 sync byte every 188 bytes)
        let ts_video = dir.path().join("broadcast.ts");
        let mut mpeg = vec![0u8; 60 * 1024];
        for offset in (0..mpeg.len()).step_by(188) {
            mpeg[offset] = 0x47;
        }
        fs::write(&ts_video, &mpeg).unwrap();

        assert!(!is_mpeg_ts_video(&ts_code));
        assert!(is_mpeg_ts_video(&ts_video));

        let cancel = CancelToken::new();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        let (items, summary) = classify_media_files(&walk.files, "disk", &cancel);
        assert_eq!(summary.video_count, 1);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].path, ts_video);
    }

    #[test]
    fn folder_tree_marks_code_projects_by_repo_manifests() {
        let dir = tempdir().unwrap();
        let repo_dir = dir.path().join("my-app");
        let media_dir = dir.path().join("vacation");
        fs::create_dir_all(&repo_dir).unwrap();
        fs::create_dir_all(&media_dir).unwrap();

        fs::write(repo_dir.join("package.json"), b"{\"name\":\"app\"}").unwrap();
        fs::write(repo_dir.join("index.ts"), b"export const x = 1;").unwrap();
        fs::write(media_dir.join("photo.bin"), vec![1u8; 4096]).unwrap();

        let cancel = CancelToken::new();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        let trees = build_folder_tree(&[dir.path().to_path_buf()], &walk.files, 3);
        let root_node = &trees[0];
        let repo_node = root_node
            .children
            .iter()
            .find(|c| c.name == "my-app")
            .unwrap();
        let media_node = root_node
            .children
            .iter()
            .find(|c| c.name == "vacation")
            .unwrap();
        assert!(repo_node.is_code_project);
        assert!(!media_node.is_code_project);
    }

    #[test]
    fn duplicate_scanner_skips_tiny_files_and_build_dirs() {
        let dir = tempdir().unwrap();
        let dist_dir = dir.path().join("dist");
        let docs_dir = dir.path().join("docs");
        fs::create_dir_all(&dist_dir).unwrap();
        fs::create_dir_all(&docs_dir).unwrap();

        // Identical files < 16 KB -> skipped by full-scan cache finder
        let tiny_payload = vec![0x42u8; 4 * 1024];
        fs::write(docs_dir.join("tiny1.bin"), &tiny_payload).unwrap();
        fs::write(docs_dir.join("tiny2.bin"), &tiny_payload).unwrap();

        // Identical files > 16 KB inside dist/ -> skipped as build noise
        let build_payload = vec![0x77u8; 32 * 1024];
        fs::write(dist_dir.join("chunk1.js"), &build_payload).unwrap();
        fs::write(dist_dir.join("chunk2.js"), &build_payload).unwrap();

        // Identical files > 16 KB inside docs/ -> detected
        fs::write(docs_dir.join("big1.bin"), &build_payload).unwrap();
        fs::write(docs_dir.join("big2.bin"), &build_payload).unwrap();

        let cancel = CancelToken::new();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        let cache = HashCacheMap::new();
        let (groups, _) = find_exact_duplicates_with_cache(&walk.files, "disk", &cancel, &cache);
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].files.len(), 2);
        assert!(groups[0]
            .files
            .iter()
            .all(|f| f.path.to_string_lossy().contains("big")));
    }

    #[test]
    fn document_scanner_classifies_office_archives_design_and_ignores_code_and_caches() {
        let dir = tempdir().unwrap();
        let docs = dir.path().join("Documents");
        let downloads = dir.path().join("Downloads");
        let zalo = dir.path().join("Documents/Zalo Received Files");
        let extracted_dir = downloads.join("project-bundle");
        let code_repo = dir.path().join("Projects/my-app");
        let lib_cache = dir.path().join("Library/Caches/com.test.app");

        fs::create_dir_all(&docs).unwrap();
        fs::create_dir_all(&downloads).unwrap();
        fs::create_dir_all(&zalo).unwrap();
        fs::create_dir_all(&extracted_dir).unwrap();
        fs::create_dir_all(&code_repo).unwrap();
        fs::create_dir_all(&lib_cache).unwrap();

        fs::write(docs.join("report.pdf"), vec![1u8; 24 * 1024]).unwrap();
        fs::write(zalo.join("contract.docx"), vec![2u8; 20 * 1024]).unwrap();
        fs::write(docs.join("budget.xlsx"), vec![3u8; 22 * 1024]).unwrap();
        fs::write(docs.join("deck.pptx"), vec![4u8; 30 * 1024]).unwrap();
        fs::write(downloads.join("project-bundle.zip"), vec![5u8; 40 * 1024]).unwrap();
        fs::write(extracted_dir.join("inside.txt"), vec![6u8; 1024]).unwrap();
        fs::write(docs.join("poster.psd"), vec![7u8; 64 * 1024]).unwrap();

        // Plain text inside code project & docs inside Library/Caches must be excluded
        fs::write(code_repo.join("package.json"), b"{\"name\":\"app\"}").unwrap();
        fs::write(code_repo.join("README.md"), vec![b'a'; 48 * 1024]).unwrap();
        fs::write(lib_cache.join("cached.pdf"), vec![8u8; 32 * 1024]).unwrap();

        let cancel = CancelToken::new();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        let (items, summary) = classify_document_files(&walk.files, "disk", &cancel);

        assert_eq!(summary.pdf_count, 1);
        assert_eq!(summary.word_count, 1);
        assert_eq!(summary.spreadsheet_count, 1);
        assert_eq!(summary.presentation_count, 1);
        assert_eq!(summary.archive_count, 1);
        assert_eq!(summary.design_count, 1);
        assert_eq!(summary.total_count, 6);
        assert_eq!(summary.extracted_archive_count, 1);
        assert_eq!(summary.attachment_count, 2);
        assert_eq!(items.len(), 6);

        for item in &items {
            assert_eq!(item.risk, RiskLevel::Review);
            assert_eq!(item.recoverability, Recoverability::Trash);
            assert!(!item.selected_by_default);
            assert!(!item.path.to_string_lossy().contains("README.md"));
            assert!(!item.path.to_string_lossy().contains("Library/Caches"));
        }

        let zip_entry = items
            .iter()
            .find(|i| i.category == clean_core::FileCategory::Archive)
            .unwrap();
        assert!(zip_entry
            .evidence
            .iter()
            .any(|e| e.kind == "extracted_archive"));

        let zalo_entry = items
            .iter()
            .find(|i| i.category == clean_core::FileCategory::OfficeWord)
            .unwrap();
        assert!(zalo_entry
            .evidence
            .iter()
            .any(|e| e.kind == "chat_mail_attachment" && e.detail == "Zalo"));
    }

    #[test]
    fn space_analyzer_separates_installers_office_archives_and_design() {
        let dir = tempdir().unwrap();
        fs::create_dir_all(dir.path().join("Applications/Demo.app/Contents")).unwrap();
        fs::write(
            dir.path().join("Applications/Demo.app/Contents/bin"),
            vec![1u8; 5000],
        )
        .unwrap();
        fs::write(dir.path().join("setup.dmg"), vec![2u8; 4000]).unwrap();
        fs::write(dir.path().join("report.docx"), vec![3u8; 3000]).unwrap();
        fs::write(dir.path().join("backup.zip"), vec![4u8; 2000]).unwrap();
        fs::write(dir.path().join("banner.psd"), vec![5u8; 1000]).unwrap();

        let cancel = CancelToken::new();
        let walk = walk_roots(&[dir.path().to_path_buf()], &cancel, |_, _| {});
        let breakdown = build_category_breakdown(&walk.files);

        let find_cat = |name: &str| {
            breakdown
                .iter()
                .find(|b| b.category == name)
                .map(|b| b.size_bytes)
                .unwrap_or(0)
        };
        assert_eq!(find_cat("Ứng dụng"), 5000);
        assert_eq!(find_cat("Gói cài đặt"), 4000);
        assert_eq!(find_cat("Tài liệu văn phòng"), 3000);
        assert_eq!(find_cat("File nén & Sao lưu"), 2000);
        assert_eq!(find_cat("Thiết kế & Đồ họa"), 1000);
    }

    #[test]
    fn hidden_space_hogs_classifies_creative_ios_backup_and_protects_vm_disks() {
        let dir = tempdir().unwrap();
        let capcut = dir.path().join("Movies/CapCut/User Data/Cache");
        let ios_backup = dir
            .path()
            .join("Library/Application Support/MobileSync/Backup/device-001");
        let docker_vm = dir.path().join("Library/Containers/com.docker.docker/Data/vms");

        fs::create_dir_all(&capcut).unwrap();
        fs::create_dir_all(&ios_backup).unwrap();
        fs::create_dir_all(&docker_vm).unwrap();

        fs::write(capcut.join("proxy.mp4"), vec![1u8; 4096]).unwrap();
        fs::write(ios_backup.join("Manifest.db"), vec![2u8; 8192]).unwrap();
        fs::write(docker_vm.join("Docker.raw"), vec![3u8; 16384]).unwrap();

        let cancel = CancelToken::new();
        let hogs = scan_hidden_space_hogs(dir.path(), "disk", &cancel);
        assert_eq!(hogs.len(), 3);

        let docker_item = hogs
            .iter()
            .find(|h| h.path.ends_with("vms"))
            .unwrap();
        assert_eq!(docker_item.risk, RiskLevel::Protected);
        assert_eq!(docker_item.recoverability, Recoverability::ManualOnly);
        assert!(!docker_item.selected_by_default);

        let backup_item = hogs
            .iter()
            .find(|h| h.path.ends_with("device-001"))
            .unwrap();
        assert_eq!(backup_item.risk, RiskLevel::Review);
        assert_eq!(backup_item.recoverability, Recoverability::Trash);

        let capcut_item = hogs
            .iter()
            .find(|h| h.path.ends_with("Cache"))
            .unwrap();
        assert_eq!(capcut_item.risk, RiskLevel::Low);
        assert_eq!(capcut_item.size_bytes, 4096);
    }

    #[test]
    fn archive_inspector_reads_zip_central_directory_without_extracting() {
        let dir = tempdir().unwrap();
        let zip_path = dir.path().join("bundle.zip");

        // Build a minimal valid ZIP containing 2 Central Directory entries ("docs/a.txt" & "docs/b.pdf")
        let names = ["docs/a.txt", "docs/b.pdf"];
        let sizes = [1234u32, 5678u32];
        let mut cd = Vec::new();
        for (idx, name) in names.iter().enumerate() {
            let nb = name.as_bytes();
            let mut h = vec![0u8; 46];
            h[0..4].copy_from_slice(&[0x50, 0x4b, 0x01, 0x02]);
            h[20..24].copy_from_slice(&(sizes[idx] / 2).to_le_bytes());
            h[24..28].copy_from_slice(&sizes[idx].to_le_bytes());
            h[28..30].copy_from_slice(&(nb.len() as u16).to_le_bytes());
            cd.extend_from_slice(&h);
            cd.extend_from_slice(nb);
        }
        let cd_offset = 0u32;
        let cd_size = cd.len() as u32;
        let mut eocd = vec![0u8; 22];
        eocd[0..4].copy_from_slice(&[0x50, 0x4b, 0x05, 0x06]);
        eocd[8..10].copy_from_slice(&2u16.to_le_bytes());
        eocd[10..12].copy_from_slice(&2u16.to_le_bytes());
        eocd[12..16].copy_from_slice(&cd_size.to_le_bytes());
        eocd[16..20].copy_from_slice(&cd_offset.to_le_bytes());

        let mut payload = cd;
        payload.extend_from_slice(&eocd);
        fs::write(&zip_path, &payload).unwrap();

        let res = inspect_archive(&zip_path, 500).unwrap();
        assert_eq!(res.total_entries, 2);
        assert_eq!(res.total_uncompressed_bytes, 1234 + 5678);
        assert_eq!(res.entries[0].name, "docs/a.txt");
        assert_eq!(res.entries[1].name, "docs/b.pdf");
        assert!(!res.truncated);
    }

    #[test]
    fn startup_scanner_detects_orphaned_agents_protects_apple_and_toggles_user_plist() {
        let dir = tempdir().unwrap();
        let agents_dir = dir.path().join("Library/LaunchAgents");
        fs::create_dir_all(&agents_dir).unwrap();

        // 1. Orphaned third-party LaunchAgent
        let orphan_plist = agents_dir.join("com.oldvendor.agent.plist");
        let mut d1 = plist::Dictionary::new();
        d1.insert("Label".into(), plist::Value::String("com.oldvendor.agent".into()));
        d1.insert(
            "Program".into(),
            plist::Value::String("/Applications/MissingApp12345.app/Contents/MacOS/App".into()),
        );
        d1.insert("RunAtLoad".into(), plist::Value::Boolean(true));
        plist::Value::Dictionary(d1).to_file_xml(&orphan_plist).unwrap();

        // 2. Apple system LaunchAgent (must be protected and non-toggleable)
        let apple_plist = agents_dir.join("com.apple.demo.plist");
        let mut d2 = plist::Dictionary::new();
        d2.insert("Label".into(), plist::Value::String("com.apple.demo".into()));
        d2.insert(
            "Program".into(),
            plist::Value::String("/nonexistent/apple/bin".into()),
        );
        plist::Value::Dictionary(d2).to_file_xml(&apple_plist).unwrap();

        let items = scan_startup_dir(&agents_dir, "UserAgent", true);
        assert_eq!(items.len(), 2);

        let orphan = items.iter().find(|i| i.label == "com.oldvendor.agent").unwrap();
        assert!(orphan.is_orphaned);
        assert!(orphan.can_toggle);
        assert!(orphan.enabled);

        let apple = items.iter().find(|i| i.label == "com.apple.demo").unwrap();
        assert!(apple.is_apple_system);
        assert!(!apple.is_orphaned);
        assert!(!apple.can_toggle);

        // Toggle user agent off & back on
        assert!(!set_user_startup_item_enabled(&orphan_plist, dir.path(), false).unwrap());
        let after_disable = scan_startup_dir(&agents_dir, "UserAgent", true);
        assert!(!after_disable
            .iter()
            .find(|i| i.label == "com.oldvendor.agent")
            .unwrap()
            .enabled);

        // Refuses toggling Apple system plist
        assert!(set_user_startup_item_enabled(&apple_plist, dir.path(), false).is_err());
    }
}

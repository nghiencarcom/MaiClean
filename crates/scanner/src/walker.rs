use chrono::{DateTime, Utc};
use clean_core::InodeKey;
use jwalk::{Parallelism, WalkDir as JWalkDir};
use std::collections::HashSet;
use std::fs::{self, Metadata};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

#[derive(Clone, Default)]
pub struct CancelToken {
    flag: Arc<AtomicBool>,
}

impl CancelToken {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn cancel(&self) {
        self.flag.store(true, Ordering::SeqCst);
    }

    pub fn is_cancelled(&self) -> bool {
        self.flag.load(Ordering::SeqCst)
    }
}

#[derive(Debug, Clone)]
pub struct WalkOptions {
    pub io_threads: usize,
}

impl Default for WalkOptions {
    fn default() -> Self {
        Self { io_threads: 4 }
    }
}

/// Adaptive I/O concurrency: limits to 2 threads for external `/Volumes/` or network shares,
/// and scales up to 2..=8 threads for fast local SSD roots.
pub fn recommended_io_threads(roots: &[PathBuf]) -> usize {
    let has_external_or_network = roots.iter().any(|r| {
        let s = r.to_string_lossy().to_lowercase();
        s.starts_with("/volumes/") || s.starts_with("\\\\") || s.contains("/mnt/")
    });
    if has_external_or_network {
        2
    } else {
        std::thread::available_parallelism()
            .map(|n| n.get().clamp(2, 8))
            .unwrap_or(4)
    }
}

const TCC_PROTECTED_DIR_NAMES: &[&str] = &[
    "addressbook",
    "callhistorydb",
    "callhistorytransactions",
    "clouddocs",
    "cloudkit",
    "com.apple.tcc",
    "com.apple.homekit",
    "com.apple.safari",
    "com.apple.safari.safebrowsing",
    "com.apple.containermanagerd",
    "com.apple.homed",
    "com.apple.ap.adprivacyd",
    "facetime",
    "fileprovider",
    "mail",
    "messages",
    "mobilesync",
    "photos library.photoslibrary",
    "safari",
    "calendars",
    "reminders",
    "contacts",
    "homekit",
    "containers",
    "group containers",
    ".trash",
];

/// Returns true if a directory name is an Apple TCC-protected or system container path
/// that would trigger permission prompts or Operation Not Permitted errors.
pub fn is_tcc_or_system_protected_dir(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    let lower = name.to_lowercase();
    if lower.starts_with("com.apple.") && (lower.contains("safari") || lower.contains("homekit") || lower.contains("tcc") || lower.contains("container") || lower.contains("privacy")) {
        return true;
    }
    if lower.ends_with(".photoslibrary")
        || lower.ends_with(".photolibrary")
        || lower.ends_with(".aplibrary")
    {
        return true;
    }
    TCC_PROTECTED_DIR_NAMES.contains(&lower.as_str())
}

#[derive(Debug, Clone)]
pub struct WalkedFile {
    pub path: PathBuf,
    pub size_bytes: u64,
    pub modified_at: Option<DateTime<Utc>>,
    pub accessed_at: Option<DateTime<Utc>>,
    pub inode_key: Option<InodeKey>,
    pub is_hardlink_secondary: bool,
    pub is_cloud_only: bool,
    pub is_symlink: bool,
}

#[derive(Debug, Clone, Default)]
pub struct WalkStats {
    pub files_seen: u64,
    pub directories_seen: u64,
    pub skipped_unreadable: u64,
    pub skipped_symlinks_out_of_scope: u64,
    pub skipped_cloud_only: u64,
    pub hardlink_aliases: u64,
    pub cancelled: bool,
}

#[derive(Debug, Clone)]
pub struct WalkResult {
    pub files: Vec<WalkedFile>,
    pub stats: WalkStats,
}

pub fn walk_roots<F>(
    roots: &[PathBuf],
    cancel: &CancelToken,
    on_progress: F,
) -> WalkResult
where
    F: FnMut(u64, &Path),
{
    let opts = WalkOptions {
        io_threads: recommended_io_threads(roots),
    };
    walk_roots_with_options(roots, &opts, cancel, on_progress)
}

pub fn walk_roots_with_options<F>(
    roots: &[PathBuf],
    options: &WalkOptions,
    cancel: &CancelToken,
    mut on_progress: F,
) -> WalkResult
where
    F: FnMut(u64, &Path),
{
    let mut files = Vec::new();
    let mut stats = WalkStats::default();
    let mut seen_inodes: HashSet<InodeKey> = HashSet::new();

    let canonical_roots: Vec<PathBuf> = roots
        .iter()
        .filter_map(|r| fs::canonicalize(r).ok().or_else(|| Some(r.clone())))
        .collect();

    for root in roots {
        if cancel.is_cancelled() {
            stats.cancelled = true;
            break;
        }
        if !root.exists() {
            stats.skipped_unreadable += 1;
            continue;
        }

        let cancel_clone = cancel.clone();
        // Parallel jwalk traversal with follow_links(false) preventing symlink loops
        // and process_read_dir pruning .git & TCC-protected paths before descending
        let walker = JWalkDir::new(root)
            .follow_links(false)
            .skip_hidden(false)
            .parallelism(Parallelism::RayonNewPool(options.io_threads.max(1)))
            .process_read_dir(move |_depth, _path, _read_dir_state, children| {
                if cancel_clone.is_cancelled() {
                    children.clear();
                    return;
                }
                for entry in children.iter_mut().flatten() {
                    let is_dir = entry.file_type.is_dir();
                    if is_dir {
                        let name = entry.file_name.to_string_lossy();
                        if name == ".git" || is_tcc_or_system_protected_dir(Path::new(name.as_ref())) {
                            entry.read_children_path = None;
                        }
                    }
                }
            });

        for entry_res in walker {
            if cancel.is_cancelled() {
                stats.cancelled = true;
                break;
            }

            let entry = match entry_res {
                Ok(e) => e,
                Err(_) => {
                    stats.skipped_unreadable += 1;
                    continue;
                }
            };

            let file_type = entry.file_type();
            let path = entry.path();

            // Check symlink target: never traverse symlinks pointing outside approved roots
            if file_type.is_symlink() {
                if let Ok(target) = fs::canonicalize(&path) {
                    if !canonical_roots.iter().any(|cr| target.starts_with(cr)) {
                        stats.skipped_symlinks_out_of_scope += 1;
                    }
                } else {
                    stats.skipped_symlinks_out_of_scope += 1;
                }
                continue;
            }

            if file_type.is_dir() {
                stats.directories_seen += 1;
                continue;
            }

            if !file_type.is_file() {
                continue;
            }

            if path
                .ancestors()
                .any(is_tcc_or_system_protected_dir)
            {
                continue;
            }

            let meta = match entry.metadata() {
                Ok(m) => m,
                Err(_) => {
                    stats.skipped_unreadable += 1;
                    continue;
                }
            };

            let is_cloud_only = is_cloud_placeholder(&path, &meta);
            if is_cloud_only {
                stats.skipped_cloud_only += 1;
            }

            let inode_key = extract_inode_key(&meta);
            let mut is_hardlink_secondary = false;
            if let Some(key) = inode_key {
                if !seen_inodes.insert(key) {
                    is_hardlink_secondary = true;
                    stats.hardlink_aliases += 1;
                }
            }

            let modified_at = meta.modified().ok().map(DateTime::<Utc>::from);
            let accessed_at = meta.accessed().ok().map(DateTime::<Utc>::from);
            let size_bytes = meta.len();

            stats.files_seen += 1;
            if stats.files_seen.is_multiple_of(500) {
                on_progress(stats.files_seen, &path);
            }

            files.push(WalkedFile {
                path,
                size_bytes,
                modified_at,
                accessed_at,
                inode_key,
                is_hardlink_secondary,
                is_cloud_only,
                is_symlink: false,
            });
        }
    }

    WalkResult { files, stats }
}

pub fn extract_inode_key(meta: &Metadata) -> Option<InodeKey> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if meta.nlink() > 1 {
            return Some(InodeKey {
                device_id: meta.dev(),
                inode: meta.ino(),
            });
        }
        None
    }
    #[cfg(not(unix))]
    {
        let _ = meta;
        None
    }
}

pub fn is_cloud_placeholder(path: &Path, meta: &Metadata) -> bool {
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_lowercase();

    // iCloud Drive placeholder files on macOS
    if name.ends_with(".icloud") {
        return true;
    }

    #[cfg(target_os = "macos")]
    {
        use std::os::macos::fs::MetadataExt;
        // UF_DATALESS = 0x40000000 on macOS APFS/CloudDocs
        const UF_DATALESS: u32 = 0x4000_0000;
        if (meta.st_flags() & UF_DATALESS) != 0 {
            return true;
        }
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_OFFLINE: u32 = 0x0000_1000;
        const FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;
        let attrs = meta.file_attributes();
        if (attrs & (FILE_ATTRIBUTE_OFFLINE | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS)) != 0 {
            return true;
        }
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let _ = meta;

    false
}

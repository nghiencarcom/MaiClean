use crate::walker::WalkedFile;
use clean_core::{
    CategoryBreakdown, FolderGrowthDelta, FolderGrowthResult, FolderGrowthStatus, FolderSizeNode,
    ScanSnapshot,
};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

const CATEGORY_LABELS: [&str; 11] = [
    "Ứng dụng",
    "Gói cài đặt",
    "Video",
    "Hình ảnh",
    "Âm thanh",
    "Tài liệu văn phòng",
    "File nén & Sao lưu",
    "Thiết kế & Đồ họa",
    "Developer & Build",
    "Cache & Nhật ký",
    "Khác",
];

fn classify_file_category_idx(path: &Path) -> usize {
    let path_str = path.to_string_lossy().replace('\\', "/").to_lowercase();
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();

    if path_str.contains(".app/")
        || ext == "app"
        || (ext == "exe" && path_str.contains("program files"))
    {
        0
    } else if matches!(
        ext.as_str(),
        "dmg" | "pkg" | "msi" | "apk" | "ipa" | "ipsw" | "exe"
    ) {
        1
    } else if matches!(
        ext.as_str(),
        "mp4" | "mov" | "mkv" | "avi" | "webm" | "m4v" | "3gp" | "flv" | "wmv" | "mts"
    ) {
        2
    } else if matches!(
        ext.as_str(),
        "jpg"
            | "jpeg"
            | "png"
            | "gif"
            | "webp"
            | "heic"
            | "heif"
            | "bmp"
            | "tif"
            | "tiff"
            | "raw"
            | "dng"
            | "cr2"
            | "nef"
            | "arw"
            | "svg"
            | "ico"
    ) {
        3
    } else if matches!(
        ext.as_str(),
        "wav" | "flac" | "mp3" | "m4a" | "aac" | "aiff" | "ogg" | "opus" | "wma"
    ) {
        4
    } else if path_str.contains("/node_modules/")
        || path_str.contains("/target/debug/")
        || path_str.contains("/target/release/")
        || path_str.contains("/library/developer/")
        || path_str.contains("/.gradle/")
        || path_str.contains("/.cargo/")
        || path_str.contains("/.ollama/")
        || path_str.contains("/.cache/huggingface")
        || path_str.contains("/.venv/")
        || path_str.contains("/__pycache__/")
        || path_str.contains("/.next/")
    {
        8
    } else if matches!(
        ext.as_str(),
        "pdf"
            | "doc"
            | "docx"
            | "docm"
            | "dotx"
            | "xls"
            | "xlsx"
            | "xlsm"
            | "xlsb"
            | "ppt"
            | "pptx"
            | "pptm"
            | "ppsx"
            | "txt"
            | "md"
            | "csv"
            | "tsv"
            | "rtf"
            | "pages"
            | "numbers"
            | "key"
            | "odt"
            | "ods"
            | "odp"
            | "epub"
            | "mobi"
            | "azw3"
            | "djvu"
            | "tex"
            | "ics"
            | "vcf"
            | "eml"
            | "msg"
            | "mbox"
            | "pst"
    ) {
        5
    } else if matches!(
        ext.as_str(),
        "zip"
            | "rar"
            | "7z"
            | "tar"
            | "gz"
            | "tgz"
            | "bz2"
            | "xz"
            | "zst"
            | "iso"
            | "bak"
            | "vmdk"
            | "vdi"
            | "qcow2"
            | "ova"
    ) {
        6
    } else if matches!(
        ext.as_str(),
        "psd"
            | "psb"
            | "ai"
            | "indd"
            | "fig"
            | "sketch"
            | "xd"
            | "dwg"
            | "dxf"
            | "blend"
            | "prproj"
            | "aep"
            | "eps"
            | "afdesign"
            | "afphoto"
    ) {
        7
    } else if matches!(
        ext.as_str(),
        "rs"
            | "ts"
            | "tsx"
            | "js"
            | "jsx"
            | "py"
            | "go"
            | "java"
            | "kt"
            | "swift"
            | "c"
            | "cpp"
            | "h"
            | "hpp"
            | "cs"
            | "php"
            | "rb"
            | "sql"
            | "sqlite"
            | "db"
            | "parquet"
            | "json"
            | "yaml"
            | "yml"
            | "toml"
            | "xml"
            | "wasm"
            | "rlib"
            | "o"
            | "dylib"
            | "so"
            | "dll"
    ) {
        8
    } else if path_str.contains("cache")
        || path_str.contains("/tmp/")
        || path_str.contains("/temp/")
        || path_str.contains("/logs/")
        || matches!(
            ext.as_str(),
            "tmp" | "temp" | "log" | "dmp" | "crdownload" | "part"
        )
    {
        9
    } else {
        10
    }
}

/// Returns the standardized human-readable category label for a file path.
pub fn classify_file_category_label(path: &Path) -> &'static str {
    CATEGORY_LABELS[classify_file_category_idx(path)]
}

/// Returns `true` when `dir` is a software/code project root containing common repository/manifest markers.
pub fn is_code_project_dir(dir: &Path) -> bool {
    const MARKERS: [&str; 8] = [
        ".git",
        "package.json",
        "Cargo.toml",
        "pyproject.toml",
        "go.mod",
        "Podfile",
        "pom.xml",
        "composer.json",
    ];
    MARKERS.iter().any(|marker| dir.join(marker).exists())
}

/// Builds a Treemap & Directory-Tree ready folder hierarchy without double-counting hard-link aliases,
/// including per-folder file type breakdowns.
pub fn build_folder_tree(roots: &[PathBuf], walked: &[WalkedFile], max_depth: usize) -> Vec<FolderSizeNode> {
    let mut folder_sizes: HashMap<PathBuf, (u64, u64, [u64; 11])> = HashMap::new();

    for f in walked {
        // Hardlink secondary aliases and cloud-only placeholders do not consume additional local bytes
        if f.is_hardlink_secondary || f.is_cloud_only {
            continue;
        }
        let cat_idx = classify_file_category_idx(&f.path);
        let mut cur = f.path.parent();
        while let Some(dir) = cur {
            let entry = folder_sizes
                .entry(dir.to_path_buf())
                .or_insert((0, 0, [0u64; 11]));
            entry.0 = entry.0.saturating_add(f.size_bytes);
            entry.1 = entry.1.saturating_add(1);
            entry.2[cat_idx] = entry.2[cat_idx].saturating_add(f.size_bytes);
            if roots.iter().any(|r| r == dir) {
                break;
            }
            cur = dir.parent();
        }
    }

    roots
        .iter()
        .map(|root| build_node(root, &folder_sizes, 0, max_depth))
        .collect()
}

fn build_node(
    dir: &Path,
    folder_sizes: &HashMap<PathBuf, (u64, u64, [u64; 11])>,
    depth: usize,
    max_depth: usize,
) -> FolderSizeNode {
    let (size_bytes, file_count, cat_totals) = folder_sizes
        .get(dir)
        .copied()
        .unwrap_or((0, 0, [0u64; 11]));
    let name = dir
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| dir.display().to_string());

    let mut type_breakdown: Vec<CategoryBreakdown> = CATEGORY_LABELS
        .iter()
        .enumerate()
        .filter_map(|(idx, label)| {
            let b = cat_totals[idx];
            (b > 0).then(|| CategoryBreakdown {
                category: (*label).to_string(),
                size_bytes: b,
            })
        })
        .collect();
    type_breakdown.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));

    let mut children = Vec::new();
    if depth < max_depth {
        for (candidate, _) in folder_sizes {
            if candidate != dir && candidate.parent() == Some(dir) {
                children.push(build_node(candidate, folder_sizes, depth + 1, max_depth));
            }
        }
        children.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
        children.truncate(50);
    }

    FolderSizeNode {
        path: dir.to_path_buf(),
        name,
        size_bytes,
        file_count,
        children,
        type_breakdown,
        is_code_project: is_code_project_dir(dir),
    }
}

pub fn build_category_breakdown(walked: &[WalkedFile]) -> Vec<CategoryBreakdown> {
    let mut totals = [0u64; 11];

    for f in walked {
        if f.is_hardlink_secondary || f.is_cloud_only {
            continue;
        }
        let idx = classify_file_category_idx(&f.path);
        totals[idx] = totals[idx].saturating_add(f.size_bytes);
    }

    let mut items: Vec<CategoryBreakdown> = CATEGORY_LABELS
        .iter()
        .enumerate()
        .filter_map(|(idx, label)| {
            let b = totals[idx];
            (b > 0).then(|| CategoryBreakdown {
                category: (*label).to_string(),
                size_bytes: b,
            })
        })
        .collect();
    items.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    items
}

/// Reconciles walked user-folder categories against the total used space on the primary system
/// disk so protected OS/system files (macOS System, SIP containers, Photos Library, Time Machine
/// snapshots, swap/VM, etc.) are accounted for without deep-scanning those protected directories.
/// Returns the computed `unscanned_system_bytes`.
pub fn reconcile_system_breakdown(
    breakdown: &mut Vec<CategoryBreakdown>,
    primary_drive_used_bytes: u64,
    scanned_total_bytes: u64,
    extra_apps_bytes: u64,
    extra_dev_cache_bytes: u64,
    trash_bytes: u64,
) -> u64 {
    if extra_apps_bytes > 0 {
        if let Some(entry) = breakdown.iter_mut().find(|c| c.category == "Ứng dụng") {
            entry.size_bytes = entry.size_bytes.saturating_add(extra_apps_bytes);
        } else {
            breakdown.push(CategoryBreakdown {
                category: "Ứng dụng".to_string(),
                size_bytes: extra_apps_bytes,
            });
        }
    }

    if extra_dev_cache_bytes > 0 {
        if let Some(entry) = breakdown.iter_mut().find(|c| c.category == "Developer & Build") {
            entry.size_bytes = entry.size_bytes.saturating_add(extra_dev_cache_bytes);
        } else {
            breakdown.push(CategoryBreakdown {
                category: "Developer & Build".to_string(),
                size_bytes: extra_dev_cache_bytes,
            });
        }
    }

    if trash_bytes > 0 {
        breakdown.push(CategoryBreakdown {
            category: "Thùng rác".to_string(),
            size_bytes: trash_bytes,
        });
    }

    let accounted_bytes = scanned_total_bytes
        .saturating_add(extra_apps_bytes)
        .saturating_add(extra_dev_cache_bytes)
        .saturating_add(trash_bytes);
    let unscanned_system_bytes = primary_drive_used_bytes.saturating_sub(accounted_bytes);

    if unscanned_system_bytes > 0 {
        breakdown.push(CategoryBreakdown {
            category: "Hệ thống & Dữ liệu bảo vệ (không xóa)".to_string(),
            size_bytes: unscanned_system_bytes,
        });
    }

    unscanned_system_bytes
}

/// Flattens top folders for snapshot persistence and comparison.
pub fn flatten_snapshot_sizes(trees: &[FolderSizeNode]) -> Vec<(PathBuf, u64)> {
    let mut out = Vec::new();
    for node in trees {
        collect_nodes(node, &mut out);
    }
    out
}

fn collect_nodes(node: &FolderSizeNode, out: &mut Vec<(PathBuf, u64)>) {
    out.push((node.path.clone(), node.size_bytes));
    for child in &node.children {
        collect_nodes(child, out);
    }
}

/// Compares two scan snapshots and returns folders sorted by largest positive growth.
pub fn diff_snapshots(prev: &ScanSnapshot, current: &ScanSnapshot) -> FolderGrowthResult {
    if prev.root_paths.is_empty() || current.root_paths.is_empty() {
        return FolderGrowthResult {
            status: FolderGrowthStatus::ScopeUnknown,
            deltas: Vec::new(),
        };
    }

    if normalized_roots(&prev.root_paths) != normalized_roots(&current.root_paths) {
        return FolderGrowthResult {
            status: FolderGrowthStatus::ScopeChanged,
            deltas: Vec::new(),
        };
    }

    let prev_map: HashMap<&PathBuf, u64> = prev.folder_sizes.iter().map(|(p, s)| (p, *s)).collect();
    let mut deltas = Vec::new();

    for (path, cur_bytes) in &current.folder_sizes {
        let prev_bytes = prev_map.get(path).copied().unwrap_or(0);
        let delta = (*cur_bytes as i128 - prev_bytes as i128).clamp(i64::MIN as i128, i64::MAX as i128) as i64;
        if delta != 0 {
            deltas.push(FolderGrowthDelta {
                path: path.clone(),
                previous_bytes: prev_bytes,
                current_bytes: *cur_bytes,
                delta_bytes: delta,
            });
        }
    }

    deltas.sort_by(|a, b| b.delta_bytes.cmp(&a.delta_bytes));
    FolderGrowthResult {
        status: FolderGrowthStatus::Available,
        deltas,
    }
}

fn normalized_roots(roots: &[PathBuf]) -> Vec<PathBuf> {
    let mut normalized = roots.to_vec();
    normalized.sort();
    normalized.dedup();
    normalized
}

#[cfg(test)]
mod snapshot_tests {
    use super::*;
    use chrono::Utc;

    fn snapshot(roots: &[&str], folder_sizes: &[(&str, u64)]) -> ScanSnapshot {
        ScanSnapshot {
            id: "scan".into(),
            created_at: Utc::now(),
            root_paths: roots.iter().map(PathBuf::from).collect(),
            folder_sizes: folder_sizes
                .iter()
                .map(|(path, size)| (PathBuf::from(path), *size))
                .collect(),
        }
    }

    #[test]
    fn compares_growth_when_all_roots_match_independent_of_order() {
        let previous = snapshot(
            &["/home/user/Photos", "/home/user/Downloads"],
            &[("/home/user/Photos", 100), ("/home/user/Downloads", 50)],
        );
        let current = snapshot(
            &["/home/user/Downloads", "/home/user/Photos"],
            &[("/home/user/Photos", 125), ("/home/user/Downloads", 40)],
        );

        let result = diff_snapshots(&previous, &current);
        assert_eq!(result.status, FolderGrowthStatus::Available);
        assert_eq!(result.deltas.len(), 2);
        assert!(result.deltas.iter().any(|delta| {
            delta.path == PathBuf::from("/home/user/Photos") && delta.delta_bytes == 25
        }));
        assert!(result.deltas.iter().any(|delta| {
            delta.path == PathBuf::from("/home/user/Downloads") && delta.delta_bytes == -10
        }));
    }

    #[test]
    fn rejects_growth_when_any_root_changes() {
        let previous = snapshot(&["/home/user/Photos", "/home/user/Downloads"], &[]);
        let current = snapshot(&["/home/user/Photos", "/mnt/usb"], &[]);

        let result = diff_snapshots(&previous, &current);
        assert_eq!(result.status, FolderGrowthStatus::ScopeChanged);
        assert!(result.deltas.is_empty());
    }

    #[test]
    fn rejects_growth_when_either_snapshot_scope_is_unknown() {
        let previous = snapshot(&[], &[("/home/user/Photos", 100)]);
        let current = snapshot(&["/home/user/Photos"], &[("/home/user/Photos", 150)]);

        let result = diff_snapshots(&previous, &current);
        assert_eq!(result.status, FolderGrowthStatus::ScopeUnknown);
        assert!(result.deltas.is_empty());
    }
}

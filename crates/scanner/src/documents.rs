use crate::media::{effective_last_used, query_media_last_used_batch};
use crate::space_analyzer::is_code_project_dir;
use crate::walker::{CancelToken, WalkedFile};
use chrono::{DateTime, Utc};
use clean_core::{
    is_protected_personal_or_system_path, Evidence, FileCategory, FileEntry, Recoverability,
    RiskLevel,
};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};
use uuid::Uuid;

pub const DOC_MIN_BYTES: u64 = 10 * 1024;
pub const DOC_PLAIN_TEXT_MIN_BYTES: u64 = 32 * 1024;

const MAX_PDF: usize = 2_500;
const MAX_WORD: usize = 2_000;
const MAX_SHEET: usize = 2_000;
const MAX_SLIDE: usize = 1_500;
const MAX_ARCHIVE: usize = 2_000;
const MAX_DESIGN: usize = 1_500;
const MAX_SPOTLIGHT_QUERY: usize = 800;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DocumentSummary {
    #[serde(default)]
    pub total_count: usize,
    #[serde(default)]
    pub total_bytes: u64,
    #[serde(default)]
    pub pdf_count: usize,
    #[serde(default)]
    pub pdf_bytes: u64,
    #[serde(default)]
    pub word_count: usize,
    #[serde(default)]
    pub word_bytes: u64,
    #[serde(default)]
    pub spreadsheet_count: usize,
    #[serde(default)]
    pub spreadsheet_bytes: u64,
    #[serde(default)]
    pub presentation_count: usize,
    #[serde(default)]
    pub presentation_bytes: u64,
    #[serde(default)]
    pub archive_count: usize,
    #[serde(default)]
    pub archive_bytes: u64,
    #[serde(default)]
    pub design_count: usize,
    #[serde(default)]
    pub design_bytes: u64,
    #[serde(default)]
    pub extracted_archive_count: usize,
    #[serde(default)]
    pub extracted_archive_bytes: u64,
    #[serde(default)]
    pub attachment_count: usize,
    #[serde(default)]
    pub attachment_bytes: u64,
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

#[derive(Debug, Clone, Copy)]
struct DocMatchMeta<'a> {
    file: &'a WalkedFile,
    category: FileCategory,
    extracted_stem: Option<&'a str>,
    attachment_source: Option<&'static str>,
}

/// Classifies office documents, PDFs, spreadsheets, presentations, archives, and design files
/// in a single pass over `walked`, enriching Spotlight last-used timestamps and detecting
/// already-extracted archives and chat/mail/download attachments.
pub fn classify_document_files(
    walked: &[WalkedFile],
    drive_id: &str,
    cancel: &CancelToken,
) -> (Vec<FileEntry>, DocumentSummary) {
    let mut summary = DocumentSummary::default();
    if cancel.is_cancelled() {
        return (Vec::new(), summary);
    }

    let mut known_dirs: HashSet<PathBuf> = HashSet::new();
    let mut code_project_roots: HashSet<PathBuf> = HashSet::new();

    for f in walked {
        if let Some(parent) = f.path.parent() {
            let mut cur = Some(parent);
            while let Some(dir) = cur {
                if !known_dirs.insert(dir.to_path_buf()) {
                    break;
                }
                cur = dir.parent();
            }
            if let Some(name) = f.path.file_name().and_then(|n| n.to_str()) {
                if matches!(
                    name,
                    ".git"
                        | "package.json"
                        | "Cargo.toml"
                        | "pyproject.toml"
                        | "go.mod"
                        | "Podfile"
                        | "pom.xml"
                        | "composer.json"
                ) {
                    code_project_roots.insert(parent.to_path_buf());
                }
            }
        }
    }

    let mut pdfs: Vec<DocMatchMeta<'_>> = Vec::new();
    let mut words: Vec<DocMatchMeta<'_>> = Vec::new();
    let mut sheets: Vec<DocMatchMeta<'_>> = Vec::new();
    let mut slides: Vec<DocMatchMeta<'_>> = Vec::new();
    let mut archives: Vec<DocMatchMeta<'_>> = Vec::new();
    let mut designs: Vec<DocMatchMeta<'_>> = Vec::new();
    let mut all_matched: Vec<&WalkedFile> = Vec::new();

    for f in walked {
        if cancel.is_cancelled() {
            return (Vec::new(), DocumentSummary::default());
        }
        if f.is_cloud_only || f.is_hardlink_secondary {
            continue;
        }
        if is_protected_personal_or_system_path(&f.path) || is_excluded_document_path(&f.path) {
            continue;
        }

        let ext = f
            .path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();

        let Some(cat) = classify_doc_category(&ext) else {
            continue;
        };

        let is_plain_text = is_plain_text_ext(&ext);
        let min_bytes = if is_plain_text {
            DOC_PLAIN_TEXT_MIN_BYTES
        } else {
            DOC_MIN_BYTES
        };
        if f.size_bytes <= min_bytes {
            continue;
        }

        if is_plain_text && is_inside_code_project(&f.path, &code_project_roots) {
            continue;
        }

        let attachment_source = detect_attachment_source(&f.path);
        let mut extracted_stem: Option<&str> = None;

        if cat == FileCategory::Archive {
            if let Some(stem) = detect_extracted_archive_stem(&f.path, &ext, &known_dirs) {
                extracted_stem = Some(stem);
                summary.extracted_archive_count += 1;
                summary.extracted_archive_bytes =
                    summary.extracted_archive_bytes.saturating_add(f.size_bytes);
            }
        }

        if attachment_source.is_some() {
            summary.attachment_count += 1;
            summary.attachment_bytes = summary.attachment_bytes.saturating_add(f.size_bytes);
        }

        let meta = DocMatchMeta {
            file: f,
            category: cat,
            extracted_stem,
            attachment_source,
        };

        match cat {
            FileCategory::PdfDocument => {
                summary.pdf_count += 1;
                summary.pdf_bytes = summary.pdf_bytes.saturating_add(f.size_bytes);
                pdfs.push(meta);
            }
            FileCategory::OfficeWord => {
                summary.word_count += 1;
                summary.word_bytes = summary.word_bytes.saturating_add(f.size_bytes);
                words.push(meta);
            }
            FileCategory::OfficeSpreadsheet => {
                summary.spreadsheet_count += 1;
                summary.spreadsheet_bytes = summary.spreadsheet_bytes.saturating_add(f.size_bytes);
                sheets.push(meta);
            }
            FileCategory::OfficePresentation => {
                summary.presentation_count += 1;
                summary.presentation_bytes = summary.presentation_bytes.saturating_add(f.size_bytes);
                slides.push(meta);
            }
            FileCategory::Archive => {
                summary.archive_count += 1;
                summary.archive_bytes = summary.archive_bytes.saturating_add(f.size_bytes);
                archives.push(meta);
            }
            FileCategory::DesignFile => {
                summary.design_count += 1;
                summary.design_bytes = summary.design_bytes.saturating_add(f.size_bytes);
                designs.push(meta);
            }
            _ => {}
        }

        all_matched.push(f);
    }

    summary.total_count = summary.pdf_count
        + summary.word_count
        + summary.spreadsheet_count
        + summary.presentation_count
        + summary.archive_count
        + summary.design_count;
    summary.total_bytes = summary
        .pdf_bytes
        .saturating_add(summary.word_bytes)
        .saturating_add(summary.spreadsheet_bytes)
        .saturating_add(summary.presentation_bytes)
        .saturating_add(summary.archive_bytes)
        .saturating_add(summary.design_bytes);

    let selected_pdfs = select_balanced_doc_bucket(pdfs, MAX_PDF);
    let selected_words = select_balanced_doc_bucket(words, MAX_WORD);
    let selected_sheets = select_balanced_doc_bucket(sheets, MAX_SHEET);
    let selected_slides = select_balanced_doc_bucket(slides, MAX_SLIDE);
    let selected_archives = select_balanced_doc_bucket(archives, MAX_ARCHIVE);
    let selected_designs = select_balanced_doc_bucket(designs, MAX_DESIGN);

    let mut spotlight_paths: Vec<PathBuf> = selected_archives
        .iter()
        .chain(selected_slides.iter())
        .chain(selected_pdfs.iter())
        .chain(selected_sheets.iter())
        .chain(selected_words.iter())
        .chain(selected_designs.iter())
        .map(|m| m.file.path.clone())
        .collect();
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

    let mut entries: Vec<FileEntry> = Vec::with_capacity(
        selected_pdfs.len()
            + selected_words.len()
            + selected_sheets.len()
            + selected_slides.len()
            + selected_archives.len()
            + selected_designs.len(),
    );

    for m in selected_pdfs
        .into_iter()
        .chain(selected_words)
        .chain(selected_sheets)
        .chain(selected_slides)
        .chain(selected_archives)
        .chain(selected_designs)
    {
        let last_used = effective_last_used(m.file, spotlight_last_used.get(&m.file.path).copied());
        entries.push(build_document_entry(&m, drive_id, last_used, now));
    }

    // Default sort: oldest unused first, then largest size
    entries.sort_by(|a, b| {
        let a_ts = a.last_used_at.or(a.modified_at);
        let b_ts = b.last_used_at.or(b.modified_at);
        a_ts.cmp(&b_ts).then_with(|| b.size_bytes.cmp(&a.size_bytes))
    });

    (entries, summary)
}

fn select_balanced_doc_bucket<'a>(
    items: Vec<DocMatchMeta<'a>>,
    limit: usize,
) -> Vec<DocMatchMeta<'a>> {
    if items.len() <= limit {
        return items;
    }
    let half = limit / 2;
    let mut by_oldest = items.clone();
    by_oldest.sort_by(|a, b| {
        let a_ts = a.file.modified_at.or(a.file.accessed_at);
        let b_ts = b.file.modified_at.or(b.file.accessed_at);
        match (a_ts, b_ts) {
            (Some(x), Some(y)) => x.cmp(&y),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => b.file.size_bytes.cmp(&a.file.size_bytes),
        }
    });

    let mut by_largest = items;
    by_largest.sort_by(|a, b| b.file.size_bytes.cmp(&a.file.size_bytes));

    let mut out = Vec::with_capacity(limit);
    let mut seen: HashSet<&PathBuf> = HashSet::with_capacity(limit);

    for item in by_oldest.into_iter().take(half) {
        if seen.insert(&item.file.path) {
            out.push(item);
        }
    }
    for item in by_largest {
        if out.len() >= limit {
            break;
        }
        if seen.insert(&item.file.path) {
            out.push(item);
        }
    }
    out
}

fn build_document_entry(
    m: &DocMatchMeta<'_>,
    drive_id: &str,
    last_used_at: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> FileEntry {
    let (base_label, base_kind) = match m.category {
        FileCategory::PdfDocument => ("Tài liệu PDF / Ebook", "office_pdf"),
        FileCategory::OfficeWord => ("Tài liệu văn bản", "office_word"),
        FileCategory::OfficeSpreadsheet => ("Bảng tính / Dữ liệu", "office_spreadsheet"),
        FileCategory::OfficePresentation => ("Bài thuyết trình", "office_presentation"),
        FileCategory::Archive => ("File nén / Lưu trữ", "office_archive"),
        FileCategory::DesignFile => ("File thiết kế / Đồ họa", "office_design"),
        _ => ("Tài liệu", "office_doc"),
    };

    let mut notes: Vec<String> = Vec::new();
    if let Some(stem) = m.extracted_stem {
        notes.push(format!("Đã có thư mục giải nén '{}/'", stem));
    }
    if let Some(src) = m.attachment_source {
        notes.push(format!("Nguồn: {}", src));
    }
    if let Some(ts) = last_used_at {
        let days = (now - ts).num_days();
        if days > 0 {
            notes.push(format!("{} ngày chưa mở", days));
        }
    }

    let reason = if notes.is_empty() {
        format!("{} — kiểm tra trước khi chuyển vào Thùng rác", base_label)
    } else {
        format!("{} — {}", base_label, notes.join(" · "))
    };

    let mut evidence = vec![Evidence {
        kind: base_kind.to_string(),
        detail: reason.clone(),
        confidence_score: 85,
    }];

    if let Some(stem) = m.extracted_stem {
        evidence.push(Evidence {
            kind: "extracted_archive".to_string(),
            detail: format!("Đã có thư mục giải nén '{}/' cùng vị trí", stem),
            confidence_score: 90,
        });
    }

    if let Some(src) = m.attachment_source {
        evidence.push(Evidence {
            kind: "chat_mail_attachment".to_string(),
            detail: src.to_string(),
            confidence_score: 85,
        });
    }

    FileEntry {
        id: Uuid::new_v4().to_string(),
        path: m.file.path.clone(),
        drive_id: drive_id.to_string(),
        size_bytes: m.file.size_bytes,
        modified_at: m.file.modified_at,
        category: m.category,
        risk: RiskLevel::Review,
        recoverability: Recoverability::Trash,
        reason,
        evidence,
        is_hardlink_secondary: false,
        inode_key: m.file.inode_key,
        is_cloud_only: false,
        selected_by_default: false,
        duplicate_group_id: None,
        is_kept_copy: false,
        project_name: None,
        image_width: None,
        image_height: None,
        project_last_active_days: None,
        is_active_project: false,
        last_used_at,
    }
}

fn classify_doc_category(ext: &str) -> Option<FileCategory> {
    match ext {
        "pdf" | "epub" | "mobi" | "azw3" | "djvu" => Some(FileCategory::PdfDocument),
        "doc" | "docx" | "docm" | "dotx" | "pages" | "odt" | "rtf" | "txt" | "md" | "tex" => {
            Some(FileCategory::OfficeWord)
        }
        "xls" | "xlsx" | "xlsm" | "xlsb" | "numbers" | "ods" | "csv" | "tsv" | "parquet" => {
            Some(FileCategory::OfficeSpreadsheet)
        }
        "ppt" | "pptx" | "pptm" | "ppsx" | "key" | "odp" => {
            Some(FileCategory::OfficePresentation)
        }
        "zip" | "rar" | "7z" | "tar" | "gz" | "tgz" | "bz2" | "xz" | "zst" | "iso" => {
            Some(FileCategory::Archive)
        }
        "psd" | "psb" | "ai" | "indd" | "fig" | "sketch" | "xd" | "dwg" | "dxf" | "blend"
        | "prproj" | "aep" => Some(FileCategory::DesignFile),
        _ => None,
    }
}

fn is_plain_text_ext(ext: &str) -> bool {
    matches!(ext, "txt" | "md" | "csv" | "tsv" | "rtf" | "tex")
}

fn is_inside_code_project(path: &Path, code_project_roots: &HashSet<PathBuf>) -> bool {
    let mut cur = path.parent();
    while let Some(dir) = cur {
        if code_project_roots.contains(dir) || is_code_project_dir(dir) {
            return true;
        }
        cur = dir.parent();
    }
    false
}

fn detect_extracted_archive_stem<'a>(
    path: &'a Path,
    ext: &str,
    known_dirs: &HashSet<PathBuf>,
) -> Option<&'a str> {
    if ext == "iso" {
        return None;
    }
    let parent = path.parent()?;
    let file_name = path.file_name()?.to_str()?;
    let lower = file_name.to_lowercase();

    let stem_len = if lower.ends_with(".tar.gz") {
        file_name.len().checked_sub(".tar.gz".len())?
    } else if lower.ends_with(".tar.bz2") {
        file_name.len().checked_sub(".tar.bz2".len())?
    } else if lower.ends_with(".tar.xz") {
        file_name.len().checked_sub(".tar.xz".len())?
    } else if lower.ends_with(".tar.zst") {
        file_name.len().checked_sub(".tar.zst".len())?
    } else {
        let dot_idx = file_name.rfind('.')?;
        dot_idx
    };

    let stem = file_name.get(..stem_len)?;
    if stem.len() < 2 {
        return None;
    }

    let candidate = parent.join(stem);
    if known_dirs.contains(&candidate) || candidate.is_dir() {
        Some(stem)
    } else {
        None
    }
}

fn detect_attachment_source(path: &Path) -> Option<&'static str> {
    let s = path.to_string_lossy().replace('\\', "/").to_lowercase();
    if s.contains("/zalo received files/") || s.contains("/zalo/") {
        Some("Zalo")
    } else if s.contains("/telegram desktop/") || s.contains("/telegram/") {
        Some("Telegram")
    } else if s.contains("/mail downloads/") {
        Some("Apple Mail")
    } else if s.contains("/microsoft teams chat files/") {
        Some("Microsoft Teams")
    } else if s.contains("/viber downloads/")
        || s.contains("/wechat files/")
        || s.contains("/whatsapp/")
    {
        Some("Chat")
    } else if s.contains("/downloads/") {
        Some("Downloads")
    } else {
        None
    }
}

fn is_excluded_document_path(path: &Path) -> bool {
    let comps: Vec<String> = path
        .components()
        .filter_map(|c| match c {
            Component::Normal(os) => Some(os.to_string_lossy().to_lowercase()),
            _ => None,
        })
        .collect();

    // Skip hidden dot-directories (e.g. .git, .cargo, .npm, .vscode, .venv, .Trash, .clean-app)
    // while allowing tempfile::tempdir() (.tmp*) used in automated tests.
    for comp in comps.iter().take(comps.len().saturating_sub(1)) {
        if comp.starts_with('.') && !comp.starts_with(".tmp") {
            return true;
        }
        if matches!(
            comp.as_str(),
            "node_modules"
                | "target"
                | "dist"
                | "build"
                | "out"
                | "vendor"
                | "pods"
                | "__pycache__"
        ) {
            return true;
        }
    }

    let s = path.to_string_lossy().replace('\\', "/").to_lowercase();
    if s.contains(".app/contents/")
        || s.contains(".photoslibrary")
        || s.contains(".photolibrary")
        || s.contains(".aplibrary")
        || s.contains(".xcodeproj/")
        || s.contains(".xcassets/")
    {
        return true;
    }

    // Allow Mail Downloads attachments under ~/Library/Containers/com.apple.mail/...
    let is_mail_attachment =
        s.contains("/library/containers/com.apple.mail/") && s.contains("/mail downloads/");
    if !is_mail_attachment && (s.contains("/library/") || s.contains("/appdata/")) {
        return true;
    }

    false
}

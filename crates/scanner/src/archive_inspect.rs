use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArchiveInspectEntry {
    pub name: String,
    pub size_bytes: u64,
    pub compressed_bytes: u64,
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArchiveInspectResult {
    pub path: PathBuf,
    pub total_entries: usize,
    pub total_uncompressed_bytes: u64,
    pub entries: Vec<ArchiveInspectEntry>,
    pub truncated: bool,
}

/// Inspects entries inside `.zip`, `.tar`, `.tar.gz`, `.tgz`, `.tar.bz2`, or `.tar.xz`
/// without extracting files to disk.
pub fn inspect_archive(path: &Path, max_entries: usize) -> Result<ArchiveInspectResult, String> {
    if !path.is_file() {
        return Err("File nén không tồn tại".to_string());
    }
    let lower = path.to_string_lossy().to_lowercase();
    let limit = max_entries.max(1);

    if lower.ends_with(".zip") {
        inspect_zip(path, limit)
    } else if lower.ends_with(".tar.gz")
        || lower.ends_with(".tgz")
        || lower.ends_with(".tar.bz2")
        || lower.ends_with(".tar.xz")
        || lower.ends_with(".tar")
    {
        inspect_tar_cli(path, limit)
    } else {
        Err("Định dạng chưa hỗ trợ xem trực tiếp nội dung bên trong".to_string())
    }
}

fn inspect_zip(path: &Path, max_entries: usize) -> Result<ArchiveInspectResult, String> {
    let mut file = File::open(path).map_err(|e| e.to_string())?;
    let file_len = file.metadata().map_err(|e| e.to_string())?.len();
    if file_len < 22 {
        return Err("File ZIP không hợp lệ hoặc bị hỏng".to_string());
    }

    // End of Central Directory (EOCD) is within the last 65,535 + 22 bytes
    let tail_len = file_len.min(66_000) as usize;
    let tail_start = file_len - tail_len as u64;
    file.seek(SeekFrom::Start(tail_start))
        .map_err(|e| e.to_string())?;
    let mut tail = vec![0u8; tail_len];
    file.read_exact(&mut tail).map_err(|e| e.to_string())?;

    let eocd_pos = find_eocd_offset(&tail)
        .ok_or_else(|| "Không tìm thấy mục lục Central Directory của file ZIP".to_string())?;

    let eocd = &tail[eocd_pos..];
    if eocd.len() < 22 {
        return Err("Header EOCD của file ZIP không đầy đủ".to_string());
    }

    let total_entries_16 = u16::from_le_bytes([eocd[10], eocd[11]]) as usize;
    let cd_size = u32::from_le_bytes([eocd[12], eocd[13], eocd[14], eocd[15]]) as u64;
    let cd_offset = u32::from_le_bytes([eocd[16], eocd[17], eocd[18], eocd[19]]) as u64;

    if cd_offset >= file_len || cd_offset.saturating_add(cd_size) > file_len {
        return Err("Vị trí Central Directory vượt quá kích thước file ZIP".to_string());
    }

    // Cap read to 16 MB in case of massive central directories
    let read_size = cd_size.min(16 * 1024 * 1024) as usize;
    file.seek(SeekFrom::Start(cd_offset))
        .map_err(|e| e.to_string())?;
    let mut cd_buf = vec![0u8; read_size];
    file.read_exact(&mut cd_buf).map_err(|e| e.to_string())?;

    let mut entries = Vec::new();
    let mut total_uncompressed_bytes = 0u64;
    let mut count = 0usize;
    let mut pos = 0usize;

    while pos + 46 <= cd_buf.len() {
        // Central Directory File Header signature = 0x02014b50 ([0x50, 0x4b, 0x01, 0x02])
        if cd_buf[pos..pos + 4] != [0x50, 0x4b, 0x01, 0x02] {
            break;
        }
        let compressed_size = u32::from_le_bytes([
            cd_buf[pos + 20],
            cd_buf[pos + 21],
            cd_buf[pos + 22],
            cd_buf[pos + 23],
        ]) as u64;
        let uncompressed_size = u32::from_le_bytes([
            cd_buf[pos + 24],
            cd_buf[pos + 25],
            cd_buf[pos + 26],
            cd_buf[pos + 27],
        ]) as u64;
        let name_len = u16::from_le_bytes([cd_buf[pos + 28], cd_buf[pos + 29]]) as usize;
        let extra_len = u16::from_le_bytes([cd_buf[pos + 30], cd_buf[pos + 31]]) as usize;
        let comment_len = u16::from_le_bytes([cd_buf[pos + 32], cd_buf[pos + 33]]) as usize;

        let name_start = pos + 46;
        let name_end = name_start.saturating_add(name_len);
        let next_pos = name_end
            .saturating_add(extra_len)
            .saturating_add(comment_len);
        if next_pos > cd_buf.len() {
            break;
        }

        let name = String::from_utf8_lossy(&cd_buf[name_start..name_end]).to_string();
        let is_dir = name.ends_with('/');
        count += 1;
        total_uncompressed_bytes = total_uncompressed_bytes.saturating_add(uncompressed_size);

        if entries.len() < max_entries {
            entries.push(ArchiveInspectEntry {
                name,
                size_bytes: uncompressed_size,
                compressed_bytes: compressed_size,
                is_dir,
            });
        }

        pos = next_pos;
    }

    let total_entries = count.max(total_entries_16);
    let truncated = total_entries > entries.len();

    Ok(ArchiveInspectResult {
        path: path.to_path_buf(),
        total_entries,
        total_uncompressed_bytes,
        entries,
        truncated,
    })
}

fn find_eocd_offset(tail: &[u8]) -> Option<usize> {
    if tail.len() < 22 {
        return None;
    }
    let mut i = tail.len() - 22;
    loop {
        if tail[i..i + 4] == [0x50, 0x4b, 0x05, 0x06] {
            let comment_len = u16::from_le_bytes([tail[i + 20], tail[i + 21]]) as usize;
            if i + 22 + comment_len == tail.len() {
                return Some(i);
            }
        }
        if i == 0 {
            break;
        }
        i -= 1;
    }
    None
}

fn inspect_tar_cli(path: &Path, max_entries: usize) -> Result<ArchiveInspectResult, String> {
    let out = std::process::Command::new("tar")
        .arg("-tf")
        .arg(path)
        .output()
        .map_err(|e| format!("Không thể chạy tar để đọc mục lục: {}", e))?;

    if !out.status.success() {
        return Err("Không thể đọc danh sách file bên trong gói tar".to_string());
    }

    let stdout = String::from_utf8_lossy(&out.stdout);
    let lines: Vec<&str> = stdout.lines().filter(|l| !l.trim().is_empty()).collect();
    let total_entries = lines.len();
    let truncated = total_entries > max_entries;

    let entries = lines
        .into_iter()
        .take(max_entries)
        .map(|name| ArchiveInspectEntry {
            name: name.to_string(),
            size_bytes: 0,
            compressed_bytes: 0,
            is_dir: name.ends_with('/'),
        })
        .collect();

    Ok(ArchiveInspectResult {
        path: path.to_path_buf(),
        total_entries,
        total_uncompressed_bytes: 0,
        entries,
        truncated,
    })
}

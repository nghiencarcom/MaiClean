use crate::{PlatformAdapter, PlatformError, TrashOutcome, UninstallOutcome};
use clean_core::{
    DriveInfo, FeatureSupport, InstalledApp, PlatformCapabilities, PlatformKind,
};
use std::path::{Path, PathBuf};

#[derive(Default)]
pub struct WindowsPlatform;

impl WindowsPlatform {
    pub fn new() -> Self {
        Self
    }
}

impl PlatformAdapter for WindowsPlatform {
    fn platform_kind(&self) -> PlatformKind {
        PlatformKind::Windows
    }

    fn capabilities(&self) -> PlatformCapabilities {
        PlatformCapabilities {
            platform: PlatformKind::Windows,
            large_files: FeatureSupport::Supported,
            duplicate_files: FeatureSupport::Supported,
            system_and_app_cache: FeatureSupport::Limited,
            batch_app_selection: FeatureSupport::Supported,
            unattended_uninstall: FeatureSupport::Limited,
            leftover_scan: FeatureSupport::Supported,
            similar_photos: FeatureSupport::Supported,
            full_disk_analysis: FeatureSupport::Supported,
            supports_trash: true,
            limits_summary: vec![
                "Ưu tiên WinGet với mã gói chính xác hoặc trình gỡ chính thức của nhà phát hành.".to_string(),
                "Một số ứng dụng có thể yêu cầu quyền quản trị (UAC), xác nhận tương tác hoặc khởi động lại máy.".to_string(),
                "Không đảm bảo gỡ im lặng mọi gói; không tự chọn driver, runtime dùng chung hay thành phần Windows.".to_string(),
            ],
        }
    }

    fn list_drives(&self) -> Result<Vec<DriveInfo>, PlatformError> {
        #[cfg(target_os = "windows")]
        {
            list_windows_drives()
        }
        #[cfg(not(target_os = "windows"))]
        {
            Err(PlatformError::Unsupported("Not running on Windows".into()))
        }
    }

    fn list_installed_apps(&self) -> Result<Vec<InstalledApp>, PlatformError> {
        #[cfg(target_os = "windows")]
        {
            enumerate_windows_registry_apps()
        }
        #[cfg(not(target_os = "windows"))]
        {
            Err(PlatformError::Unsupported("Not running on Windows".into()))
        }
    }

    fn is_app_installed(&self, app_id: &str) -> Result<bool, PlatformError> {
        #[cfg(target_os = "windows")]
        {
            let apps = self.list_installed_apps()?;
            Ok(apps.iter().any(|a| a.id == app_id))
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = app_id;
            Err(PlatformError::Unsupported("Not running on Windows".into()))
        }
    }

    fn uninstall_app(&self, app: &InstalledApp) -> Result<UninstallOutcome, PlatformError> {
        #[cfg(target_os = "windows")]
        {
            run_windows_uninstall(app)
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = app;
            Err(PlatformError::Unsupported("Not running on Windows".into()))
        }
    }

    fn trash_file(&self, path: &Path) -> Result<TrashOutcome, PlatformError> {
        #[cfg(target_os = "windows")]
        {
            if !path.exists() {
                return Ok(TrashOutcome::NotFound);
            }
            match trash::delete(path) {
                Ok(()) => Ok(TrashOutcome::Trashed),
                Err(e) => {
                    let msg = e.to_string();
                    let lower = msg.to_lowercase();
                    if lower.contains("access is denied") || lower.contains("permission") {
                        Ok(TrashOutcome::PermissionDenied { reason: msg })
                    } else {
                        Ok(TrashOutcome::TrashUnsupported { reason: msg })
                    }
                }
            }
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = path;
            Err(PlatformError::Unsupported("Not running on Windows".into()))
        }
    }

    fn restore_from_trash(&self, _path: &Path) -> Result<bool, PlatformError> {
        Ok(false)
    }

    fn reveal_in_file_manager(&self, path: &Path) -> Result<(), PlatformError> {
        #[cfg(target_os = "windows")]
        {
            if path.exists() {
                std::process::Command::new("explorer")
                    .arg(format!("/select,{}", path.display()))
                    .spawn()?;
            }
            Ok(())
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = path;
            Ok(())
        }
    }

    fn default_scan_roots(&self) -> Vec<PathBuf> {
        let mut roots = Vec::new();
        if let Some(profile) = std::env::var_os("USERPROFILE").map(PathBuf::from) {
            for sub in ["Downloads", "Desktop", "Documents", "Pictures", "Videos", "Music"] {
                let p = profile.join(sub);
                if p.exists() {
                    roots.push(p);
                }
            }
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
            let temp = local.join("Temp");
            if temp.exists() {
                roots.push(temp);
            }
        }
        roots
    }

    fn leftover_roots(&self) -> Vec<PathBuf> {
        let mut roots = Vec::new();
        for env_key in ["LOCALAPPDATA", "APPDATA"] {
            if let Some(base) = std::env::var_os(env_key).map(PathBuf::from) {
                if base.exists() {
                    roots.push(base);
                }
            }
        }
        roots
    }
}

#[cfg(target_os = "windows")]
fn list_windows_drives() -> Result<Vec<DriveInfo>, PlatformError> {
    use std::process::Command;
    // Query logical fixed disks using PowerShell CIM (safe, read-only)
    let out = Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { \"$($_.DeviceID)|$($_.VolumeName)|$($_.Size)|$($_.FreeSpace)\" }",
        ])
        .output()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let mut drives = Vec::new();
    for line in text.lines() {
        let parts: Vec<&str> = line.trim().split('|').collect();
        if parts.len() == 4 {
            let id = parts[0].to_string();
            let vol = if parts[1].is_empty() { "Local Disk" } else { parts[1] };
            let total = parts[2].parse::<u64>().unwrap_or(0);
            let free = parts[3].parse::<u64>().unwrap_or(0);
            drives.push(DriveInfo {
                id: id.clone(),
                name: format!("{} ({})", vol, id),
                mount_point: PathBuf::from(format!("{}\\", id)),
                total_bytes: total,
                free_bytes: free,
            });
        }
    }
    Ok(drives)
}

#[cfg(target_os = "windows")]
fn enumerate_windows_registry_apps() -> Result<Vec<InstalledApp>, PlatformError> {
    use clean_core::{classify_app_protection, AppFootprint, UninstallerKind};
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
    use winreg::RegKey;

    let roots = [
        (RegKey::predef(HKEY_LOCAL_MACHINE), r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (RegKey::predef(HKEY_LOCAL_MACHINE), r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (RegKey::predef(HKEY_CURRENT_USER), r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
    ];

    let mut apps = Vec::new();
    for (hive, subkey_path) in roots {
        let Ok(uninstall_key) = hive.open_subkey_with_flags(subkey_path, KEY_READ) else {
            continue;
        };
        for name_res in uninstall_key.enum_keys() {
            let Ok(key_name) = name_res else { continue };
            let Ok(app_key) = uninstall_key.open_subkey_with_flags(&key_name, KEY_READ) else {
                continue;
            };
            let display_name: String = match app_key.get_value("DisplayName") {
                Ok(v) => v,
                Err(_) => continue,
            };
            let system_component: u32 = app_key.get_value("SystemComponent").unwrap_or(0);
            if system_component == 1 {
                continue;
            }
            let publisher: String = app_key.get_value("Publisher").unwrap_or_else(|_| "Unknown".into());
            let version: String = app_key.get_value("DisplayVersion").unwrap_or_else(|_| "1.0".into());
            let install_loc: String = app_key.get_value("InstallLocation").unwrap_or_default();
            let quiet_uninstall: Option<String> = app_key.get_value("QuietUninstallString").ok();
            let uninstall_str: Option<String> = app_key.get_value("UninstallString").ok();
            let estimated_kb: u32 = app_key.get_value("EstimatedSize").unwrap_or(0);
            let size_bytes = (estimated_kb as u64) * 1024;

            let install_date_raw: String = app_key.get_value("InstallDate").unwrap_or_default();
            let install_date = chrono::NaiveDate::parse_from_str(&install_date_raw, "%Y%m%d")
                .ok()
                .and_then(|d| d.and_hms_opt(0, 0, 0))
                .map(|dt| chrono::DateTime::<chrono::Utc>::from_naive_utc_and_offset(dt, chrono::Utc));

            let loc_path = PathBuf::from(&install_loc);
            let last_used_at = loc_path
                .exists()
                .then(|| std::fs::metadata(&loc_path).ok().and_then(|m| m.accessed().ok()))
                .flatten()
                .map(chrono::DateTime::<chrono::Utc>::from);

            let (prot, prot_reason) = classify_app_protection(&display_name, &publisher, &loc_path);

            let (uninstaller_kind, cmd, needs_interaction) = if let Some(q) = quiet_uninstall {
                (UninstallerKind::PublisherUninstaller, Some(q), false)
            } else if let Some(u) = uninstall_str {
                let is_msi = u.to_lowercase().contains("msiexec");
                (
                    if is_msi { UninstallerKind::Msi } else { UninstallerKind::PublisherUninstaller },
                    Some(u),
                    true,
                )
            } else {
                (UninstallerKind::Unsupported, None, true)
            };

            let drive_id = install_loc
                .get(0..2)
                .filter(|s| s.ends_with(':'))
                .unwrap_or("C:")
                .to_string();

            apps.push(InstalledApp {
                id: key_name.clone(),
                name: display_name,
                publisher,
                version,
                install_date: install_date,
                last_used_at,
                size_bytes,
                is_size_known: size_bytes > 0,
                bundle_or_package_id: Some(key_name),
                install_location: loc_path,
                drive_id,
                uninstaller_kind,
                uninstaller_command: cmd,
                needs_interaction,
                needs_admin: !subkey_path.contains("CURRENT_USER"),
                has_background_services: false,
                is_system_or_protected: prot,
                protection_reason: prot_reason,
                is_pinned: false,
                is_running: false,
                source_kind: clean_core::AppSourceKind::Standard,
                footprint: AppFootprint {
                    app_bytes: size_bytes,
                    cache_bytes: 0,
                    logs_bytes: 0,
                    user_data_bytes: 0,
                    total_bytes: size_bytes,
                    components: vec![],
                },
            });
        }
    }
    Ok(apps)
}

#[cfg(target_os = "windows")]
fn run_windows_uninstall(app: &InstalledApp) -> Result<UninstallOutcome, PlatformError> {
    use clean_core::UninstallerKind;
    use std::process::Command;

    if app.is_system_or_protected || app.is_pinned {
        return Ok(UninstallOutcome::Denied {
            reason: "Ứng dụng được bảo vệ hoặc đã ghim".to_string(),
        });
    }

    match app.uninstaller_kind {
        UninstallerKind::WinGet => {
            let Some(pkg_id) = &app.bundle_or_package_id else {
                return Ok(UninstallOutcome::Failed {
                    reason: "Thiếu mã gói WinGet chính xác".to_string(),
                });
            };
            let status = Command::new("winget")
                .args(["uninstall", "--exact", "--id", pkg_id, "--accept-source-agreements"])
                .status()?;
            match status.code() {
                Some(0) => Ok(UninstallOutcome::VerifiedSuccess),
                Some(3010) => Ok(UninstallOutcome::PendingReboot),
                Some(code) => Ok(UninstallOutcome::Failed {
                    reason: format!("WinGet exited with code {}", code),
                }),
                None => Ok(UninstallOutcome::Undetermined {
                    reason: "WinGet process terminated".to_string(),
                }),
            }
        }
        UninstallerKind::Msi => {
            let Some(pkg_id) = &app.bundle_or_package_id else {
                return Ok(UninstallOutcome::Failed {
                    reason: "Thiếu MSI product code".to_string(),
                });
            };
            let status = Command::new("msiexec")
                .args(["/x", pkg_id, "/passive", "/norestart"])
                .status()?;
            match status.code() {
                Some(0) => Ok(UninstallOutcome::VerifiedSuccess),
                Some(3010) => Ok(UninstallOutcome::PendingReboot),
                Some(1602) => Ok(UninstallOutcome::Denied {
                    reason: "Người dùng đã hủy cài đặt/gỡ MSI".to_string(),
                }),
                Some(code) => Ok(UninstallOutcome::Failed {
                    reason: format!("msiexec exited with code {}", code),
                }),
                None => Ok(UninstallOutcome::Undetermined {
                    reason: "msiexec terminated".to_string(),
                }),
            }
        }
        UninstallerKind::PublisherUninstaller => {
            // Execute publisher binary directly without shell interpolation; parse exe path only
            let Some(raw) = &app.uninstaller_command else {
                return Ok(UninstallOutcome::Failed {
                    reason: "Không tìm thấy trình gỡ của nhà phát hành".to_string(),
                });
            };
            let exe = raw.trim().trim_matches('"').split(".exe").next().map(|s| format!("{}.exe", s));
            if let Some(exe_path) = exe {
                let status = Command::new(exe_path).status()?;
                match status.code() {
                    Some(0) => Ok(UninstallOutcome::VerifiedSuccess),
                    Some(3010) => Ok(UninstallOutcome::PendingReboot),
                    Some(code) => Ok(UninstallOutcome::Failed {
                        reason: format!("Uninstaller exited with code {}", code),
                    }),
                    None => Ok(UninstallOutcome::Undetermined {
                        reason: "Uninstaller terminated".to_string(),
                    }),
                }
            } else {
                Ok(UninstallOutcome::WaitingConfirmation)
            }
        }
        _ => Ok(UninstallOutcome::Failed {
            reason: "Trình gỡ không được hỗ trợ tự động".to_string(),
        }),
    }
}

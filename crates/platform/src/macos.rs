use crate::{PlatformAdapter, PlatformError, TrashOutcome, UninstallOutcome};
use chrono::{DateTime, Utc};
use clean_core::{
    classify_app_protection, AppComponentEntry, AppComponentKind, AppFootprint, AppSourceKind,
    DriveInfo, Evidence, FeatureSupport, InstalledApp, PlatformCapabilities, PlatformKind,
    Recoverability, RiskLevel, UninstallerKind,
};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Default)]
pub struct MacOsPlatform;

impl MacOsPlatform {
    pub fn new() -> Self {
        Self
    }
}

impl PlatformAdapter for MacOsPlatform {
    fn platform_kind(&self) -> PlatformKind {
        PlatformKind::MacOS
    }

    fn capabilities(&self) -> PlatformCapabilities {
        PlatformCapabilities {
            platform: PlatformKind::MacOS,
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
                "Phân biệt ứng dụng độc lập (.app) với ứng dụng có dịch vụ nền (LaunchAgents/LaunchDaemons).".to_string(),
                "Ưu tiên trình gỡ đi kèm của nhà phát hành hoặc Homebrew Cask khi có; không tự xóa thư mục dùng chung.".to_string(),
                "Một số vùng hệ thống được SIP bảo vệ và chỉ quét trong phạm vi được cấp quyền.".to_string(),
            ],
        }
    }

    fn list_drives(&self) -> Result<Vec<DriveInfo>, PlatformError> {
        #[cfg(target_os = "macos")]
        {
            use std::os::unix::fs::MetadataExt;
            let root = Path::new("/");
            let (total, free) = statvfs_bytes(root)?;
            let root_dev = fs::metadata(root).ok().map(|m| m.dev());
            let mut drives = vec![DriveInfo {
                id: "Macintosh HD".to_string(),
                name: "Macintosh HD".to_string(),
                mount_point: PathBuf::from("/"),
                total_bytes: total,
                free_bytes: free,
            }];

            if let Ok(entries) = fs::read_dir("/Volumes") {
                for entry in entries.flatten() {
                    let path = entry.path();
                    let Ok(sym_meta) = fs::symlink_metadata(&path) else {
                        continue;
                    };
                    if sym_meta.file_type().is_symlink() || !sym_meta.is_dir() {
                        continue;
                    }
                    if root_dev.is_some_and(|rd| sym_meta.dev() == rd) {
                        continue;
                    }
                    let name = path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("")
                        .to_string();
                    if name.is_empty() || name.starts_with('.') {
                        continue;
                    }
                    if let Ok((v_total, v_free)) = statvfs_bytes(&path) {
                        if v_total == 0 {
                            continue;
                        }
                        if v_total == total && v_free == free {
                            continue;
                        }
                        drives.push(DriveInfo {
                            id: name.clone(),
                            name,
                            mount_point: path,
                            total_bytes: v_total,
                            free_bytes: v_free,
                        });
                    }
                }
            }

            Ok(drives)
        }
        #[cfg(not(target_os = "macos"))]
        {
            Err(PlatformError::Unsupported("Not running on macOS".into()))
        }
    }

    fn list_installed_apps(&self) -> Result<Vec<InstalledApp>, PlatformError> {
        #[cfg(target_os = "macos")]
        {
            let mut apps = Vec::new();
            let home = std::env::var_os("HOME").map(PathBuf::from);

            let mut search_dirs = vec![
                (PathBuf::from("/Applications"), false),
                (PathBuf::from("/System/Applications"), true),
            ];
            if let Some(h) = &home {
                search_dirs.push((h.join("Applications"), false));
            }

            let mut app_paths: Vec<(PathBuf, bool)> = Vec::new();
            for (dir, is_system_dir) in search_dirs {
                let Ok(entries) = fs::read_dir(&dir) else {
                    continue;
                };
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.extension().and_then(|e| e.to_str()) == Some("app") {
                        app_paths.push((path, is_system_dir));
                    }
                }
            }

            let raw_paths: Vec<PathBuf> = app_paths.iter().map(|(p, _)| p.clone()).collect();
            let spotlight_map = query_spotlight_batch(&raw_paths);
            let running_paths = collect_running_exe_strings();
            let own_bundle_path = current_process_app_bundle();
            let brew_casks = collect_homebrew_casks();
            let launch_agents = collect_launch_identifiers(home.as_deref());
            let has_fda = self.has_full_disk_access();

            for (path, is_system_dir) in app_paths {
                let spot = spotlight_map.get(&path);
                if let Some(app) = inspect_mac_app(
                    &path,
                    is_system_dir,
                    home.as_deref(),
                    &launch_agents,
                    spot,
                    &running_paths,
                    &brew_casks,
                    has_fda,
                    own_bundle_path.as_deref(),
                ) {
                    apps.push(app);
                }
            }

            if let Some(h) = &home {
                apps.extend(discover_steam_games_mac(h, &running_paths));
            }

            apps.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
            Ok(apps)
        }
        #[cfg(not(target_os = "macos"))]
        {
            Err(PlatformError::Unsupported("Not running on macOS".into()))
        }
    }

    fn is_app_installed(&self, app_id: &str) -> Result<bool, PlatformError> {
        let apps = self.list_installed_apps()?;
        Ok(apps
            .iter()
            .any(|a| a.id == app_id || a.install_location.to_string_lossy() == app_id))
    }

    fn uninstall_app(&self, app: &InstalledApp) -> Result<UninstallOutcome, PlatformError> {
        if app.is_system_or_protected || app.is_pinned {
            return Ok(UninstallOutcome::Denied {
                reason: "Ứng dụng được bảo vệ hoặc đã ghim".to_string(),
            });
        }

        if !app.install_location.exists() {
            return Ok(UninstallOutcome::VerifiedSuccess);
        }

        if app.is_running {
            return Ok(UninstallOutcome::Denied {
                reason: "Ứng dụng đang chạy — hãy đóng ứng dụng trước khi gỡ".to_string(),
            });
        }

        // Prefer publisher uninstaller when detected
        if app.uninstaller_kind == UninstallerKind::MacBundledUninstaller {
            return Ok(UninstallOutcome::WaitingConfirmation);
        }

        if app.has_background_services {
            return Ok(UninstallOutcome::Denied {
                reason: "Ứng dụng có dịch vụ nền (LaunchAgent/LaunchDaemon); cần chạy trình gỡ chính thức của nhà phát hành".to_string(),
            });
        }

        #[cfg(target_os = "macos")]
        {
            if app.uninstaller_kind == UninstallerKind::HomebrewCask {
                if let Some(cask_name) = &app.uninstaller_command {
                    let status = std::process::Command::new("brew")
                        .args(["uninstall", "--cask", cask_name])
                        .status();
                    if let Ok(st) = status {
                        if st.success() || !app.install_location.exists() {
                            return Ok(UninstallOutcome::VerifiedSuccess);
                        }
                    }
                }
            }

            match silent_trash_macos(&app.install_location) {
                Ok((TrashOutcome::Trashed, _)) | Ok((TrashOutcome::NotFound, _)) => {
                    if !app.install_location.exists() {
                        Ok(UninstallOutcome::VerifiedSuccess)
                    } else {
                        Ok(UninstallOutcome::Undetermined {
                            reason: "Gói .app vẫn còn tồn tại sau khi chuyển vào Thùng rác".to_string(),
                        })
                    }
                }
                Ok((TrashOutcome::PermissionDenied { reason }, _)) => {
                    Ok(UninstallOutcome::Denied { reason })
                }
                Ok((TrashOutcome::TrashUnsupported { reason }, _)) => {
                    Ok(UninstallOutcome::Failed { reason })
                }
                Err(e) => Ok(UninstallOutcome::Failed {
                    reason: e.to_string(),
                }),
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            Err(PlatformError::Unsupported("Not running on macOS".into()))
        }
    }

    fn trash_file(&self, path: &Path) -> Result<TrashOutcome, PlatformError> {
        let (outcome, _) = self.trash_file_with_record(path)?;
        Ok(outcome)
    }

    fn trash_file_with_record(
        &self,
        path: &Path,
    ) -> Result<(TrashOutcome, Option<PathBuf>), PlatformError> {
        #[cfg(target_os = "macos")]
        {
            silent_trash_macos(path)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = path;
            Err(PlatformError::Unsupported("Not running on macOS".into()))
        }
    }

    fn restore_from_trash(&self, path: &Path) -> Result<bool, PlatformError> {
        self.restore_trashed_file(path, None)
    }

    fn restore_trashed_file(
        &self,
        original_path: &Path,
        trashed_path: Option<&Path>,
    ) -> Result<bool, PlatformError> {
        #[cfg(target_os = "macos")]
        {
            if original_path.exists() {
                // Never overwrite an existing file during restore
                return Ok(false);
            }
            let candidate = match trashed_path {
                Some(p) if p.exists() => Some(p.to_path_buf()),
                _ => mac_trash_dir().and_then(|d| {
                    let name = original_path.file_name()?;
                    let p = d.join(name);
                    p.exists().then_some(p)
                }),
            };
            let Some(src) = candidate else {
                return Ok(false);
            };
            if let Some(parent) = original_path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            match fs::rename(&src, original_path) {
                Ok(()) => Ok(true),
                Err(_) => Ok(false),
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (original_path, trashed_path);
            Ok(false)
        }
    }

    fn trash_size_bytes(&self) -> u64 {
        #[cfg(target_os = "macos")]
        {
            if !self.has_full_disk_access() {
                return 0;
            }
            mac_trash_dir()
                .filter(|d| d.exists())
                .map(|d| dir_size_accurate(&d))
                .unwrap_or(0)
        }
        #[cfg(not(target_os = "macos"))]
        {
            0
        }
    }

    fn empty_trash(&self) -> Result<(u64, u64), PlatformError> {
        #[cfg(target_os = "macos")]
        {
            if !self.has_full_disk_access() {
                return Err(PlatformError::Other(
                    "Cần quyền Toàn bộ ổ đĩa để làm trống Thùng rác.".to_string(),
                ));
            }
            let Some(trash_dir) = mac_trash_dir().filter(|d| d.exists()) else {
                return Ok((0, 0));
            };
            let mut removed_count = 0u64;
            let mut freed_bytes = 0u64;
            let entries = fs::read_dir(&trash_dir)?;
            for entry in entries.flatten() {
                let p = entry.path();
                let Ok(meta) = fs::symlink_metadata(&p) else {
                    continue;
                };
                if meta.file_type().is_symlink() || meta.is_file() {
                    let sz = meta.len();
                    if fs::remove_file(&p).is_ok() {
                        removed_count += 1;
                        freed_bytes = freed_bytes.saturating_add(sz);
                    }
                } else if meta.is_dir() {
                    let sz = dir_size_accurate(&p);
                    if fs::remove_dir_all(&p).is_ok() {
                        removed_count += 1;
                        freed_bytes = freed_bytes.saturating_add(sz);
                    }
                }
            }
            Ok((removed_count, freed_bytes))
        }
        #[cfg(not(target_os = "macos"))]
        {
            Err(PlatformError::Unsupported("Not running on macOS".into()))
        }
    }

    fn has_full_disk_access(&self) -> bool {
        #[cfg(target_os = "macos")]
        {
            // Non-prompting checks against standard FDA-only paths (never touch Desktop/Downloads/Pictures/etc.)
            if fs::File::open("/Library/Application Support/com.apple.TCC/TCC.db").is_ok() {
                return true;
            }
            if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
                if fs::File::open(home.join("Library/Application Support/com.apple.TCC/TCC.db")).is_ok()
                    || fs::File::open(home.join("Library/Safari/Bookmarks.plist")).is_ok()
                    || fs::read_dir(home.join("Library/Safari")).is_ok()
                    || fs::read_dir(home.join(".Trash")).is_ok()
                {
                    return true;
                }
            }
            false
        }
        #[cfg(not(target_os = "macos"))]
        {
            true
        }
    }

    fn open_full_disk_access_settings(&self) -> Result<(), PlatformError> {
        #[cfg(target_os = "macos")]
        {
            std::process::Command::new("open")
                .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles")
                .spawn()?;
            Ok(())
        }
        #[cfg(not(target_os = "macos"))]
        {
            Ok(())
        }
    }

    fn quit_app(&self, app: &InstalledApp) -> Result<bool, PlatformError> {
        #[cfg(target_os = "macos")]
        {
            if is_own_clean_bundle(
                &app.install_location,
                app.bundle_or_package_id.as_deref(),
                current_process_app_bundle().as_deref(),
            ) {
                return Err(PlatformError::Unsupported(
                    "Mai Clean cannot quit itself from its own app list".to_string(),
                ));
            }
            let target = app
                .bundle_or_package_id
                .as_deref()
                .map(|bid| format!("tell application id \"{}\" to quit", bid.replace('"', "")))
                .unwrap_or_else(|| {
                    format!("tell application \"{}\" to quit", app.name.replace('"', ""))
                });
            let status = std::process::Command::new("osascript")
                .args(["-e", &target])
                .status()?;
            Ok(status.success())
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = app;
            Ok(false)
        }
    }

    fn reveal_in_file_manager(&self, path: &Path) -> Result<(), PlatformError> {
        #[cfg(target_os = "macos")]
        {
            if path.exists() {
                std::process::Command::new("open")
                    .args(["-R", &path.to_string_lossy()])
                    .spawn()?;
            }
            Ok(())
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = path;
            Ok(())
        }
    }

    fn default_scan_roots(&self) -> Vec<PathBuf> {
        let mut roots = Vec::new();
        let mut seen = HashSet::new();
        let has_fda = self.has_full_disk_access();
        if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
            let subs: &[&str] = if has_fda {
                &[
                    "Downloads",
                    "Desktop",
                    "Documents",
                    "Pictures",
                    "Movies",
                    "Music",
                    "Library/Caches",
                    "Library/Logs",
                ]
            } else {
                // Without Full Disk Access, only scan non-TCC-prompting folders so macOS never spams permission dialogs
                &["Library/Caches", "Library/Logs"]
            };
            for sub in subs {
                let p = home.join(sub);
                if p.exists() && seen.insert(p.clone()) {
                    roots.push(p);
                }
            }
            // When Full Disk Access is granted, also include any other non-hidden custom user directories directly under $HOME
            if has_fda {
                if let Ok(entries) = fs::read_dir(&home) {
                    for entry in entries.flatten() {
                        let p = entry.path();
                        if !p.is_dir() {
                            continue;
                        }
                        let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
                        if name.is_empty()
                            || name.starts_with('.')
                            || matches!(name, "Library" | "Applications" | "Public")
                        {
                            continue;
                        }
                        if seen.insert(p.clone()) {
                            roots.push(p);
                        }
                    }
                }
            }
        }
        roots
    }

    fn leftover_roots(&self) -> Vec<PathBuf> {
        let mut roots = Vec::new();
        let has_fda = self.has_full_disk_access();
        if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
            let subs: &[&str] = if has_fda {
                &[
                    "Library/Caches",
                    "Library/Logs",
                    "Library/Preferences",
                    "Library/Application Support",
                ]
            } else {
                &["Library/Caches", "Library/Logs"]
            };
            for sub in subs {
                let p = home.join(sub);
                if p.exists() {
                    roots.push(p);
                }
            }
        }
        roots
    }
}

#[cfg(target_os = "macos")]
fn mac_trash_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".Trash"))
}

fn unique_trash_destination(trash_dir: &Path, original_path: &Path) -> PathBuf {
    let raw_name = original_path
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("item");
    let direct = trash_dir.join(raw_name);
    if !direct.exists() {
        return direct;
    }
    let stem = original_path
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(raw_name);
    let ext = original_path
        .extension()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty());

    for n in 1u32..=10_000 {
        let candidate_name = match ext {
            Some(e) => format!("{} ({}).{}", stem, n, e),
            None => format!("{} ({})", stem, n),
        };
        let candidate = trash_dir.join(candidate_name);
        if !candidate.exists() {
            return candidate;
        }
    }
    let ts = Utc::now().timestamp_millis();
    match ext {
        Some(e) => trash_dir.join(format!("{}-{}.{}", stem, ts, e)),
        None => trash_dir.join(format!("{}-{}", stem, ts)),
    }
}

#[cfg(target_os = "macos")]
fn silent_trash_macos(path: &Path) -> Result<(TrashOutcome, Option<PathBuf>), PlatformError> {
    if !path.exists() {
        return Ok((TrashOutcome::NotFound, None));
    }

    // 1. Fast atomic O(1) rename into ~/.Trash (same filesystem: <0.1ms, 100% silent)
    if let Some(trash_dir) = mac_trash_dir() {
        if trash_dir.exists() {
            let dest = unique_trash_destination(&trash_dir, path);
            if fs::rename(path, &dest).is_ok() {
                return Ok((TrashOutcome::Trashed, Some(dest)));
            }
        }
    }

    // 2. Cross-volume fallback via NSFileManager (official Foundation API, 100% silent, no Finder sound)
    use trash::macos::TrashContextExtMacos;
    let mut ctx = trash::TrashContext::new();
    ctx.set_delete_method(trash::macos::DeleteMethod::NsFileManager);
    match ctx.delete(path) {
        Ok(()) => Ok((TrashOutcome::Trashed, None)),
        Err(e) => {
            let msg = e.to_string();
            let lower = msg.to_lowercase();
            if lower.contains("permission") || lower.contains("operation not permitted") {
                Ok((TrashOutcome::PermissionDenied { reason: msg }, None))
            } else {
                Ok((TrashOutcome::TrashUnsupported { reason: msg }, None))
            }
        }
    }
}

#[cfg(target_os = "macos")]
#[derive(Default)]
struct SpotlightMeta {
    last_used_at: Option<DateTime<Utc>>,
    fs_size: Option<u64>,
}

#[cfg(target_os = "macos")]
fn query_spotlight_batch(paths: &[PathBuf]) -> HashMap<PathBuf, SpotlightMeta> {
    let mut map = HashMap::new();
    if paths.is_empty() {
        return map;
    }

    // Query Spotlight in batches of 40 so argv stays small and fast
    for chunk in paths.chunks(40) {
        let mut cmd = std::process::Command::new("mdls");
        cmd.args(["-name", "kMDItemPath", "-name", "kMDItemLastUsedDate", "-name", "kMDItemFSSize", "-plist", "-"]);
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
            let path = dict
                .get("kMDItemPath")
                .and_then(|v| v.as_string())
                .map(PathBuf::from)
                .or_else(|| chunk.get(idx).cloned());
            let Some(app_path) = path else { continue };

            let last_used_at = dict
                .get("kMDItemLastUsedDate")
                .and_then(|v| v.as_date())
                .map(|d| DateTime::<Utc>::from(std::time::SystemTime::from(d)));

            let fs_size = dict
                .get("kMDItemFSSize")
                .and_then(|v| v.as_unsigned_integer().or_else(|| v.as_signed_integer().map(|n| n.max(0) as u64)));

            // Map both exact kMDItemPath and requested chunk path (handles /System/Volumes/Preboot/Cryptexes symlink)
            if let Some(req_path) = chunk.get(idx) {
                map.insert(
                    req_path.clone(),
                    SpotlightMeta {
                        last_used_at,
                        fs_size,
                    },
                );
            }
            map.insert(
                app_path,
                SpotlightMeta {
                    last_used_at,
                    fs_size,
                },
            );
        }
    }

    map
}

#[cfg(target_os = "macos")]
fn collect_running_exe_strings() -> Vec<String> {
    use sysinfo::{ProcessRefreshKind, RefreshKind, System};
    let sys = System::new_with_specifics(
        RefreshKind::nothing().with_processes(ProcessRefreshKind::nothing().with_exe(sysinfo::UpdateKind::OnlyIfNotSet)),
    );
    sys.processes()
        .values()
        .filter_map(|p| p.exe().map(|e| e.to_string_lossy().to_lowercase()))
        .collect()
}

#[cfg(target_os = "macos")]
fn collect_homebrew_casks() -> HashSet<String> {
    let mut set = HashSet::new();
    let Ok(out) = std::process::Command::new("brew")
        .args(["list", "--cask"])
        .output()
    else {
        return set;
    };
    if out.status.success() {
        for line in String::from_utf8_lossy(&out.stdout).lines() {
            let trimmed = line.trim();
            if !trimmed.is_empty() {
                set.insert(trimmed.to_lowercase());
            }
        }
    }
    set
}

#[cfg(target_os = "macos")]
fn discover_steam_games_mac(home: &Path, running_exes: &[String]) -> Vec<InstalledApp> {
    let steamapps = home.join("Library/Application Support/Steam/steamapps");
    if !steamapps.exists() {
        return Vec::new();
    }
    let mut games = Vec::new();
    let Ok(entries) = fs::read_dir(&steamapps) else {
        return games;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        let fname = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if !(fname.starts_with("appmanifest_") && fname.ends_with(".acf")) {
            continue;
        }
        let Ok(content) = fs::read_to_string(&p) else {
            continue;
        };
        let appid = extract_acf_field(&content, "appid");
        let name = extract_acf_field(&content, "name");
        let installdir = extract_acf_field(&content, "installdir");
        let size_bytes = extract_acf_field(&content, "SizeOnDisk")
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);

        if let (Some(id), Some(name), Some(dir_name)) = (appid, name, installdir) {
            let game_path = steamapps.join("common").join(&dir_name);
            let game_lower = game_path.to_string_lossy().to_lowercase();
            let is_running = running_exes.iter().any(|e| e.starts_with(&game_lower));

            games.push(InstalledApp {
                id: format!("steam-{}", id),
                name,
                publisher: "Steam".to_string(),
                version: id.clone(),
                install_date: None,
                last_used_at: None,
                size_bytes,
                is_size_known: size_bytes > 0,
                bundle_or_package_id: Some(format!("steam.app.{}", id)),
                install_location: game_path,
                drive_id: "Macintosh HD".to_string(),
                uninstaller_kind: UninstallerKind::Steam,
                uninstaller_command: Some(format!("steam://uninstall/{}", id)),
                needs_interaction: true,
                needs_admin: false,
                has_background_services: false,
                is_system_or_protected: false,
                protection_reason: None,
                is_pinned: false,
                is_running,
                source_kind: AppSourceKind::SteamGame,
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
    games
}

#[cfg(target_os = "macos")]
fn extract_acf_field(content: &str, key: &str) -> Option<String> {
    for line in content.lines() {
        let trimmed = line.trim();
        let prefix = format!("\"{}\"", key);
        if let Some(rest) = trimmed.strip_prefix(&prefix) {
            let rest = rest.trim();
            if rest.starts_with('"') && rest.ends_with('"') && rest.len() >= 2 {
                return Some(rest[1..rest.len() - 1].to_string());
            }
        }
    }
    None
}

#[cfg(test)]
mod clean_identity_tests {
    use super::is_own_clean_bundle;
    use std::path::Path;

    #[test]
    fn protects_clean_by_bundle_identifier() {
        assert!(is_own_clean_bundle(
            Path::new("/Applications/Renamed.app"),
            Some("app.clean.desktop"),
            None,
        ));
    }

    #[test]
    fn protects_clean_by_running_bundle_path_after_rename() {
        let running = Path::new("/Applications/Clean Renamed.app");
        assert!(is_own_clean_bundle(
            running,
            Some("app.clean.desktop.dev"),
            Some(running),
        ));
    }

    #[test]
    fn unique_trash_destination_avoids_overwriting_existing_files() {
        let dir = std::env::temp_dir().join(format!("clean-trash-dest-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let src = Path::new("/tmp/photo.jpg");
        let first = super::unique_trash_destination(&dir, src);
        assert_eq!(first, dir.join("photo.jpg"));

        std::fs::write(&first, b"existing").unwrap();
        let second = super::unique_trash_destination(&dir, src);
        assert_eq!(second, dir.join("photo (1).jpg"));

        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[cfg(target_os = "macos")]
fn statvfs_bytes(path: &Path) -> Result<(u64, u64), PlatformError> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let c_path = CString::new(path.as_os_str().as_bytes())
        .map_err(|e| PlatformError::Other(e.to_string()))?;
    let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
    let rc = unsafe { libc::statvfs(c_path.as_ptr(), &mut stat) };
    if rc != 0 {
        return Err(PlatformError::Io(std::io::Error::last_os_error()));
    }
    let frsize = stat.f_frsize as u64;
    let total = (stat.f_blocks as u64).saturating_mul(frsize);
    let free = (stat.f_bavail as u64).saturating_mul(frsize);
    Ok((total, free))
}

#[cfg(target_os = "macos")]
fn collect_launch_identifiers(home: Option<&Path>) -> HashSet<String> {
    let mut ids = HashSet::new();
    let mut dirs = vec![
        PathBuf::from("/Library/LaunchAgents"),
        PathBuf::from("/Library/LaunchDaemons"),
    ];
    if let Some(h) = home {
        dirs.push(h.join("Library/LaunchAgents"));
    }
    for dir in dirs {
        if let Ok(entries) = fs::read_dir(dir) {
            for e in entries.flatten() {
                if let Some(name) = e.path().file_stem().and_then(|s| s.to_str()) {
                    ids.insert(name.to_lowercase());
                }
            }
        }
    }
    ids
}

#[cfg(target_os = "macos")]
fn inspect_mac_app(
    app_path: &Path,
    is_system_dir: bool,
    home: Option<&Path>,
    launch_ids: &HashSet<String>,
    spotlight: Option<&SpotlightMeta>,
    running_exes: &[String],
    brew_casks: &HashSet<String>,
    has_fda: bool,
    own_bundle_path: Option<&Path>,
) -> Option<InstalledApp> {
    let info_plist = app_path.join("Contents/Info.plist");
    let dict = plist::Value::from_file(&info_plist)
        .ok()
        .and_then(|v| v.into_dictionary());

    let fallback_name = app_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Unknown App")
        .to_string();

    let name = dict
        .as_ref()
        .and_then(|d| d.get("CFBundleDisplayName").or_else(|| d.get("CFBundleName")))
        .and_then(|v| v.as_string())
        .unwrap_or(&fallback_name)
        .to_string();

    let bundle_id = dict
        .as_ref()
        .and_then(|d| d.get("CFBundleIdentifier"))
        .and_then(|v| v.as_string())
        .map(|s| s.to_string());

    let version = dict
        .as_ref()
        .and_then(|d| {
            d.get("CFBundleShortVersionString")
                .or_else(|| d.get("CFBundleVersion"))
        })
        .and_then(|v| v.as_string())
        .unwrap_or("1.0")
        .to_string();

    let publisher = dict
        .as_ref()
        .and_then(|d| d.get("NSHumanReadableCopyright"))
        .and_then(|v| v.as_string())
        .map(|s| s.split('.').next().unwrap_or(s).trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            bundle_id
                .as_deref()
                .and_then(|b| b.split('.').nth(1))
                .unwrap_or("Unknown Publisher")
                .to_string()
        });

    let app_bytes = spotlight
        .and_then(|s| s.fs_size)
        .filter(|&sz| sz > 0)
        .unwrap_or_else(|| dir_size_fast(app_path));

    let mut cache_bytes = 0u64;
    let mut logs_bytes = 0u64;
    let mut user_data_bytes = 0u64;
    let mut components = vec![AppComponentEntry {
        id: format!("{}-bin", app_path.display()),
        path: app_path.to_path_buf(),
        kind: AppComponentKind::Binary,
        size_bytes: app_bytes,
        risk: RiskLevel::Review,
        recoverability: Recoverability::Trash,
        evidence: vec![Evidence {
            kind: "app_bundle".to_string(),
            detail: format!("Gói ứng dụng tại {}", app_path.display()),
            confidence_score: 100,
        }],
        selected_by_default: false,
    }];

    if let (Some(h), Some(bid)) = (home, &bundle_id) {
        let is_apple_protected = bid.to_lowercase().starts_with("com.apple.");
        if !is_apple_protected {
            let cache_dir = h.join("Library/Caches").join(bid);
            if cache_dir.exists() {
                cache_bytes = dir_size_fast(&cache_dir);
                components.push(AppComponentEntry {
                    id: format!("{}-cache", bid),
                    path: cache_dir,
                    kind: AppComponentKind::Cache,
                    size_bytes: cache_bytes,
                    risk: RiskLevel::Low,
                    recoverability: Recoverability::Trash,
                    evidence: vec![Evidence {
                        kind: "bundle_id".to_string(),
                        detail: format!("Khớp CFBundleIdentifier {}", bid),
                        confidence_score: 95,
                    }],
                    selected_by_default: true,
                });
            }
            let log_dir = h.join("Library/Logs").join(bid);
            if log_dir.exists() {
                logs_bytes = dir_size_fast(&log_dir);
                components.push(AppComponentEntry {
                    id: format!("{}-logs", bid),
                    path: log_dir,
                    kind: AppComponentKind::Logs,
                    size_bytes: logs_bytes,
                    risk: RiskLevel::Low,
                    recoverability: Recoverability::Trash,
                    evidence: vec![Evidence {
                        kind: "bundle_id".to_string(),
                        detail: format!("Nhật ký khớp CFBundleIdentifier {}", bid),
                        confidence_score: 95,
                    }],
                    selected_by_default: true,
                });
            }
            if has_fda {
                let support_dir = h.join("Library/Application Support").join(&name);
                if support_dir.exists() {
                    user_data_bytes = dir_size_fast(&support_dir);
                    components.push(AppComponentEntry {
                        id: format!("{}-data", bid),
                        path: support_dir,
                        kind: AppComponentKind::UserData,
                        size_bytes: user_data_bytes,
                        risk: RiskLevel::Protected,
                        recoverability: Recoverability::Trash,
                        evidence: vec![Evidence {
                            kind: "app_support".to_string(),
                            detail: "Dữ liệu người dùng trong Application Support".to_string(),
                            confidence_score: 75,
                        }],
                        selected_by_default: false,
                    });
                }
            }
        }
    }

    let has_bundled_uninstaller = app_path.join("Contents/Resources").exists()
        && fs::read_dir(app_path.join("Contents/Resources"))
            .ok()
            .into_iter()
            .flatten()
            .flatten()
            .any(|e| {
                e.file_name()
                    .to_string_lossy()
                    .to_lowercase()
                    .contains("uninstall")
            });

    let has_background_services = bundle_id
        .as_deref()
        .map(|bid| {
            let lower = bid.to_lowercase();
            launch_ids.iter().any(|lid| lid.starts_with(&lower))
        })
        .unwrap_or(false);

    let is_clean_bundle = is_own_clean_bundle(app_path, bundle_id.as_deref(), own_bundle_path);
    let (prot_rule, prot_reason) = classify_app_protection(&name, &publisher, app_path);
    let is_system_or_protected = is_system_dir || prot_rule || is_clean_bundle;
    let protection_reason = if is_system_dir {
        Some("Ứng dụng hệ thống trong /System/Applications".to_string())
    } else if is_clean_bundle {
        Some("Không thể gỡ Mai Clean khi ứng dụng đang chạy".to_string())
    } else {
        prot_reason
    };

    let install_date = fs::metadata(app_path)
        .ok()
        .and_then(|m| m.created().ok())
        .map(DateTime::<Utc>::from);

    let last_used_at = spotlight.and_then(|s| s.last_used_at);
    let app_lower = app_path.to_string_lossy().to_lowercase();
    let is_running = running_exes.iter().any(|exe| exe.starts_with(&app_lower));

    let cask_slug = fallback_name.to_lowercase().replace(' ', "-");
    let is_brew_cask = !is_system_or_protected && brew_casks.contains(&cask_slug);

    let (uninstaller_kind, uninstaller_command, source_kind) = if has_bundled_uninstaller {
        (
            UninstallerKind::MacBundledUninstaller,
            None,
            if is_brew_cask {
                AppSourceKind::HomebrewCask
            } else {
                AppSourceKind::Standard
            },
        )
    } else if is_brew_cask {
        (
            UninstallerKind::HomebrewCask,
            Some(cask_slug),
            AppSourceKind::HomebrewCask,
        )
    } else {
        (
            UninstallerKind::MacAppBundle,
            None,
            AppSourceKind::Standard,
        )
    };

    let total_bytes = app_bytes
        .saturating_add(cache_bytes)
        .saturating_add(logs_bytes)
        .saturating_add(user_data_bytes);

    Some(InstalledApp {
        id: bundle_id
            .clone()
            .unwrap_or_else(|| app_path.to_string_lossy().to_string()),
        name,
        publisher,
        version,
        install_date,
        last_used_at,
        size_bytes: app_bytes,
        is_size_known: app_bytes > 0,
        bundle_or_package_id: bundle_id,
        install_location: app_path.to_path_buf(),
        drive_id: "Macintosh HD".to_string(),
        uninstaller_kind,
        uninstaller_command,
        needs_interaction: has_bundled_uninstaller || has_background_services,
        needs_admin: app_path.starts_with("/Applications") && has_background_services,
        has_background_services,
        is_system_or_protected,
        protection_reason,
        is_pinned: false,
        is_running,
        source_kind,
        footprint: AppFootprint {
            app_bytes,
            cache_bytes,
            logs_bytes,
            user_data_bytes,
            total_bytes,
            components,
        },
    })
}

#[cfg(target_os = "macos")]
fn current_process_app_bundle() -> Option<PathBuf> {
    std::env::current_exe()
        .ok()?
        .ancestors()
        .find(|path| {
            path.extension().and_then(|ext| ext.to_str()) == Some("app")
        })
        .map(Path::to_path_buf)
}

fn same_path(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

fn is_own_clean_bundle(app_path: &Path, bundle_id: Option<&str>, own_bundle_path: Option<&Path>) -> bool {
    bundle_id.is_some_and(|id| id.eq_ignore_ascii_case("app.clean.desktop"))
        || own_bundle_path.is_some_and(|own| same_path(own, app_path))
}

#[cfg(target_os = "macos")]
fn dir_size_fast(path: &Path) -> u64 {
    let mut total = 0u64;
    for (seen, entry) in walkdir::WalkDir::new(path)
        .max_depth(4)
        .follow_links(false)
        .into_iter()
        .flatten()
        .enumerate()
    {
        if seen >= 3000 {
            break;
        }
        if entry.file_type().is_file() {
            total = total.saturating_add(entry.metadata().map(|m| m.len()).unwrap_or(0));
        }
    }
    total
}

#[cfg(target_os = "macos")]
fn dir_size_accurate(path: &Path) -> u64 {
    let mut total = 0u64;
    for entry in walkdir::WalkDir::new(path)
        .follow_links(false)
        .into_iter()
        .flatten()
    {
        if entry.file_type().is_file() {
            total = total.saturating_add(entry.metadata().map(|m| m.len()).unwrap_or(0));
        }
    }
    total
}

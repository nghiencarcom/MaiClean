use crate::{PlatformAdapter, PlatformError, TrashOutcome, UninstallOutcome};
use clean_core::{
    DriveInfo, FeatureSupport, InstalledApp, PlatformCapabilities, PlatformKind,
};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Deterministic mock platform adapter for testing edge cases:
/// permission denial, user cancellation, reboot required, missing uninstaller,
/// trash-unsupported paths, and crash recovery.
pub struct MockPlatform {
    pub kind: PlatformKind,
    pub drives: Mutex<Vec<DriveInfo>>,
    pub apps: Mutex<Vec<InstalledApp>>,
    pub outcomes: Mutex<HashMap<String, UninstallOutcome>>,
    pub uninstall_calls: Mutex<Vec<String>>,
    pub trash_unsupported_paths: Mutex<HashSet<PathBuf>>,
    pub trashed_paths: Mutex<Vec<PathBuf>>,
    pub scan_roots: Vec<PathBuf>,
}

impl Default for MockPlatform {
    fn default() -> Self {
        Self {
            kind: PlatformKind::Windows,
            drives: Mutex::new(vec![DriveInfo {
                id: "C:".to_string(),
                name: "Local Disk (C:)".to_string(),
                mount_point: PathBuf::from("C:\\"),
                total_bytes: 512 * 1024 * 1024 * 1024,
                free_bytes: 100 * 1024 * 1024 * 1024,
            }]),
            apps: Mutex::new(Vec::new()),
            outcomes: Mutex::new(HashMap::new()),
            uninstall_calls: Mutex::new(Vec::new()),
            trash_unsupported_paths: Mutex::new(HashSet::new()),
            trashed_paths: Mutex::new(Vec::new()),
            scan_roots: Vec::new(),
        }
    }
}

impl MockPlatform {
    pub fn with_apps(apps: Vec<InstalledApp>, scan_roots: Vec<PathBuf>) -> Self {
        Self {
            apps: Mutex::new(apps),
            scan_roots,
            ..Default::default()
        }
    }

    pub fn set_outcome(&self, app_id: &str, outcome: UninstallOutcome) {
        self.outcomes
            .lock()
            .unwrap()
            .insert(app_id.to_string(), outcome);
    }

    pub fn mark_trash_unsupported(&self, path: PathBuf) {
        self.trash_unsupported_paths.lock().unwrap().insert(path);
    }

    pub fn recorded_uninstall_calls(&self) -> Vec<String> {
        self.uninstall_calls.lock().unwrap().clone()
    }
}

impl PlatformAdapter for MockPlatform {
    fn platform_kind(&self) -> PlatformKind {
        self.kind
    }

    fn capabilities(&self) -> PlatformCapabilities {
        PlatformCapabilities {
            platform: self.kind,
            large_files: FeatureSupport::Supported,
            duplicate_files: FeatureSupport::Supported,
            system_and_app_cache: FeatureSupport::Limited,
            batch_app_selection: FeatureSupport::Supported,
            unattended_uninstall: FeatureSupport::Limited,
            leftover_scan: FeatureSupport::Supported,
            similar_photos: FeatureSupport::Supported,
            full_disk_analysis: FeatureSupport::Supported,
            supports_trash: true,
            limits_summary: vec!["Mock platform for deterministic verification".to_string()],
        }
    }

    fn list_drives(&self) -> Result<Vec<DriveInfo>, PlatformError> {
        Ok(self.drives.lock().unwrap().clone())
    }

    fn list_installed_apps(&self) -> Result<Vec<InstalledApp>, PlatformError> {
        Ok(self.apps.lock().unwrap().clone())
    }

    fn is_app_installed(&self, app_id: &str) -> Result<bool, PlatformError> {
        Ok(self.apps.lock().unwrap().iter().any(|a| a.id == app_id))
    }

    fn uninstall_app(&self, app: &InstalledApp) -> Result<UninstallOutcome, PlatformError> {
        self.uninstall_calls.lock().unwrap().push(app.id.clone());

        if app.is_system_or_protected || app.is_pinned {
            return Ok(UninstallOutcome::Denied {
                reason: "Protected or pinned".to_string(),
            });
        }

        let outcome = self
            .outcomes
            .lock()
            .unwrap()
            .get(&app.id)
            .cloned()
            .unwrap_or(UninstallOutcome::VerifiedSuccess);

        if matches!(
            outcome,
            UninstallOutcome::VerifiedSuccess | UninstallOutcome::PendingReboot
        ) {
            self.apps.lock().unwrap().retain(|a| a.id != app.id);
            if let Some(drive) = self.drives.lock().unwrap().iter_mut().find(|d| d.id == app.drive_id) {
                drive.free_bytes = drive.free_bytes.saturating_add(app.size_bytes);
            }
        }

        Ok(outcome)
    }

    fn trash_file(&self, path: &Path) -> Result<TrashOutcome, PlatformError> {
        if !path.exists() {
            return Ok(TrashOutcome::NotFound);
        }
        if self.trash_unsupported_paths.lock().unwrap().contains(path) {
            // Do NOT delete the file! Surface TrashUnsupported so user decides explicitly.
            return Ok(TrashOutcome::TrashUnsupported {
                reason: "Thùng rác không khả dụng trên phân vùng này".to_string(),
            });
        }
        let size = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        std::fs::remove_file(path)?;
        self.trashed_paths.lock().unwrap().push(path.to_path_buf());
        if let Some(drive) = self.drives.lock().unwrap().first_mut() {
            drive.free_bytes = drive.free_bytes.saturating_add(size);
        }
        Ok(TrashOutcome::Trashed)
    }

    fn restore_from_trash(&self, _path: &Path) -> Result<bool, PlatformError> {
        Ok(false)
    }

    fn default_scan_roots(&self) -> Vec<PathBuf> {
        self.scan_roots.clone()
    }

    fn leftover_roots(&self) -> Vec<PathBuf> {
        self.scan_roots.clone()
    }
}

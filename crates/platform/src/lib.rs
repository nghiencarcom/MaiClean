pub mod macos;
pub mod mobile;
pub mod mock;
pub mod windows;

use clean_core::{DriveInfo, InstalledApp, PlatformCapabilities, PlatformKind};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum UninstallOutcome {
    VerifiedSuccess,
    WaitingConfirmation,
    Denied { reason: String },
    PendingReboot,
    Failed { reason: String },
    Undetermined { reason: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum TrashOutcome {
    Trashed,
    TrashUnsupported { reason: String },
    PermissionDenied { reason: String },
    NotFound,
}

#[derive(Debug, thiserror::Error)]
pub enum PlatformError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Unsupported operation on current OS: {0}")]
    Unsupported(String),
    #[error("Platform error: {0}")]
    Other(String),
}

pub trait PlatformAdapter: Send + Sync {
    fn platform_kind(&self) -> PlatformKind;
    fn capabilities(&self) -> PlatformCapabilities;
    fn list_drives(&self) -> Result<Vec<DriveInfo>, PlatformError>;
    fn list_installed_apps(&self) -> Result<Vec<InstalledApp>, PlatformError>;
    fn is_app_installed(&self, app_id: &str) -> Result<bool, PlatformError>;
    fn uninstall_app(&self, app: &InstalledApp) -> Result<UninstallOutcome, PlatformError>;
    fn trash_file(&self, path: &Path) -> Result<TrashOutcome, PlatformError>;
    fn restore_from_trash(&self, path: &Path) -> Result<bool, PlatformError>;
    fn restore_trashed_file(
        &self,
        original_path: &Path,
        trashed_path: Option<&Path>,
    ) -> Result<bool, PlatformError> {
        let _ = trashed_path;
        self.restore_from_trash(original_path)
    }
    fn trash_file_with_record(
        &self,
        path: &Path,
    ) -> Result<(TrashOutcome, Option<PathBuf>), PlatformError> {
        let outcome = self.trash_file(path)?;
        Ok((outcome, None))
    }
    fn batch_trash_virtual_items(
        &self,
        _paths: &[PathBuf],
    ) -> Option<Result<Vec<TrashOutcome>, PlatformError>> {
        None
    }
    fn trash_size_bytes(&self) -> u64 {
        0
    }
    /// Permanently empties the OS Trash / Recycle Bin, returning `(removed_items, freed_bytes)`.
    fn empty_trash(&self) -> Result<(u64, u64), PlatformError> {
        Err(PlatformError::Unsupported(
            "Empty trash is not supported on this platform".to_string(),
        ))
    }
    fn quit_app(&self, _app: &InstalledApp) -> Result<bool, PlatformError> {
        Ok(false)
    }
    fn reveal_in_file_manager(&self, _path: &Path) -> Result<(), PlatformError> {
        Ok(())
    }
    fn has_full_disk_access(&self) -> bool {
        true
    }
    fn open_full_disk_access_settings(&self) -> Result<(), PlatformError> {
        Ok(())
    }
    fn default_scan_roots(&self) -> Vec<PathBuf>;
    fn leftover_roots(&self) -> Vec<PathBuf>;
}

pub fn create_native_platform() -> Box<dyn PlatformAdapter> {
    #[cfg(target_os = "macos")]
    {
        Box::new(macos::MacOsPlatform::new())
    }
    #[cfg(target_os = "windows")]
    {
        Box::new(windows::WindowsPlatform::new())
    }
    #[cfg(target_os = "android")]
    {
        Box::new(mobile::MobilePlatform::android())
    }
    #[cfg(target_os = "ios")]
    {
        Box::new(mobile::MobilePlatform::ios())
    }
    #[cfg(not(any(
        target_os = "macos",
        target_os = "windows",
        target_os = "android",
        target_os = "ios"
    )))]
    {
        Box::new(mock::MockPlatform::default())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use clean_core::{FeatureSupport, PlatformKind};

    #[test]
    fn mobile_capability_limits_reflect_os_constraints() {
        let android = mobile::android_capabilities();
        assert_eq!(android.platform, PlatformKind::Android);
        assert_eq!(android.unattended_uninstall, FeatureSupport::Unsupported);

        let ios = mobile::ios_capabilities();
        assert_eq!(ios.platform, PlatformKind::Ios);
        assert_eq!(ios.batch_app_selection, FeatureSupport::Unsupported);
        assert_eq!(ios.full_disk_analysis, FeatureSupport::Unsupported);
    }

    #[test]
    fn native_platform_lists_drives() {
        let p = create_native_platform();
        let drives = p.list_drives().unwrap();
        assert!(!drives.is_empty());
        assert!(drives[0].total_bytes > 0);
        let ids: std::collections::HashSet<&str> = drives.iter().map(|d| d.id.as_str()).collect();
        assert_eq!(ids.len(), drives.len());
    }
}

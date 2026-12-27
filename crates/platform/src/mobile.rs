use crate::{PlatformAdapter, PlatformError, TrashOutcome, UninstallOutcome};
use clean_core::{
    DriveInfo, FeatureSupport, InstalledApp, PlatformCapabilities, PlatformKind,
};
use std::path::{Path, PathBuf};
#[cfg(not(target_os = "ios"))]
use sysinfo::Disks;

pub fn android_capabilities() -> PlatformCapabilities {
    PlatformCapabilities {
        platform: PlatformKind::Android,
        large_files: FeatureSupport::Limited,
        duplicate_files: FeatureSupport::Limited,
        system_and_app_cache: FeatureSupport::Limited,
        batch_app_selection: FeatureSupport::Supported,
        unattended_uninstall: FeatureSupport::Unsupported,
        leftover_scan: FeatureSupport::Limited,
        similar_photos: FeatureSupport::Limited,
        full_disk_analysis: FeatureSupport::Limited,
        supports_trash: false,
        limits_summary: vec![
            "Android dùng PackageInstaller theo hàng đợi tuần tự và thường yêu cầu người dùng xác nhận từng lượt gỡ.".to_string(),
            "Google Play hạn chế quyền liệt kê toàn bộ ứng dụng (QUERY_ALL_PACKAGES) và quyền truy cập mọi file (MANAGE_EXTERNAL_STORAGE).".to_string(),
            "Hỗ trợ chế độ chỉ quét thư mục được người dùng cấp quyền qua Storage Access Framework (SAF).".to_string(),
        ],
    }
}

pub fn ios_capabilities() -> PlatformCapabilities {
    PlatformCapabilities {
        platform: PlatformKind::Ios,
        large_files: FeatureSupport::Limited,
        duplicate_files: FeatureSupport::Limited,
        system_and_app_cache: FeatureSupport::Unsupported,
        batch_app_selection: FeatureSupport::Unsupported,
        unattended_uninstall: FeatureSupport::Unsupported,
        leftover_scan: FeatureSupport::Unsupported,
        similar_photos: FeatureSupport::Limited,
        full_disk_analysis: FeatureSupport::Unsupported,
        supports_trash: true,
        limits_summary: vec![
            "Do cơ chế sandbox của Apple, ứng dụng thông thường trên iPhone cá nhân không thể gỡ các app khác hoặc quét bộ nhớ riêng của chúng.".to_string(),
            "Chỉ dọn ảnh, video và file trong thư mục được người dùng cấp quyền.".to_string(),
            "Dung lượng từng ảnh có thể chưa xác định; mục đã xóa trong Photos có thể còn ở Đã xóa gần đây và khôi phục từ ứng dụng Ảnh.".to_string(),
            "Hướng dẫn người dùng vào Cài đặt > Cài đặt chung > Dung lượng iPhone để gỡ ứng dụng khác.".to_string(),
        ],
    }
}

pub struct MobilePlatform {
    kind: PlatformKind,
}

impl MobilePlatform {
    pub fn android() -> Self {
        Self {
            kind: PlatformKind::Android,
        }
    }

    pub fn ios() -> Self {
        Self {
            kind: PlatformKind::Ios,
        }
    }
}

impl PlatformAdapter for MobilePlatform {
    fn platform_kind(&self) -> PlatformKind {
        self.kind
    }

    fn capabilities(&self) -> PlatformCapabilities {
        match self.kind {
            PlatformKind::Ios => ios_capabilities(),
            _ => android_capabilities(),
        }
    }

    fn list_drives(&self) -> Result<Vec<DriveInfo>, PlatformError> {
        #[cfg(not(target_os = "ios"))]
        {
            let disks = Disks::new_with_refreshed_list();
            let mut out = Vec::new();
            for d in disks.list() {
                let mount = d.mount_point().to_path_buf();
                if d.total_space() == 0 {
                    continue;
                }
                let mount_s = mount.to_string_lossy();
                if matches!(self.kind, PlatformKind::Android)
                    && !mount_s.starts_with("/storage")
                    && !mount_s.starts_with("/data")
                    && mount_s != "/"
                {
                    continue;
                }
                if out.iter().any(|x: &DriveInfo| x.mount_point == mount) {
                    continue;
                }
                let raw_name = d.name().to_string_lossy().trim().to_string();
                let name = if !raw_name.is_empty() {
                    raw_name
                } else {
                    "Bộ nhớ trong".to_string()
                };
                out.push(DriveInfo {
                    id: mount_s.to_string(),
                    name,
                    mount_point: mount,
                    total_bytes: d.total_space(),
                    free_bytes: d.available_space(),
                });
            }
            if out.is_empty() {
                out.push(DriveInfo {
                    id: "internal".to_string(),
                    name: "Bộ nhớ trong".to_string(),
                    mount_point: PathBuf::from("/storage/emulated/0"),
                    total_bytes: 0,
                    free_bytes: 0,
                });
            }
            return Ok(out);
        }

        #[cfg(target_os = "ios")]
        {
            use std::ffi::CString;
            use std::os::unix::ffi::OsStrExt;
            let mount = std::env::var_os("HOME")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("/"));
            let mut total_bytes = 0u64;
            let mut free_bytes = 0u64;
            if let Ok(c_path) = CString::new(mount.as_os_str().as_bytes()) {
                unsafe {
                    let mut st: libc::statvfs = std::mem::zeroed();
                    if libc::statvfs(c_path.as_ptr(), &mut st) == 0 {
                        let bsize = st.f_frsize as u64;
                        total_bytes = (st.f_blocks as u64).saturating_mul(bsize);
                        free_bytes = (st.f_bavail as u64).saturating_mul(bsize);
                    }
                }
            }
            Ok(vec![DriveInfo {
                id: "ios-internal".to_string(),
                name: "Bộ nhớ iPhone / iPad".to_string(),
                mount_point: mount,
                total_bytes,
                free_bytes,
            }])
        }
    }

    fn list_installed_apps(&self) -> Result<Vec<InstalledApp>, PlatformError> {
        Ok(Vec::new())
    }

    fn is_app_installed(&self, _app_id: &str) -> Result<bool, PlatformError> {
        Ok(false)
    }

    fn uninstall_app(&self, _app: &InstalledApp) -> Result<UninstallOutcome, PlatformError> {
        Ok(UninstallOutcome::Denied {
            reason: "Hệ điều hành di động yêu cầu người dùng xác nhận trực tiếp từ cài đặt hệ thống."
                .to_string(),
        })
    }

    fn trash_file(&self, path: &Path) -> Result<TrashOutcome, PlatformError> {
        if let Some(local_id) = path.to_string_lossy().strip_prefix("ios-photo://") {
            return delete_single_ios_photo(local_id);
        }
        if !path.exists() {
            return Ok(TrashOutcome::NotFound);
        }
        let res = if path.is_dir() {
            std::fs::remove_dir_all(path)
        } else {
            std::fs::remove_file(path)
        };
        match res {
            Ok(()) => Ok(TrashOutcome::Trashed),
            Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => {
                Ok(TrashOutcome::PermissionDenied {
                    reason: e.to_string(),
                })
            }
            Err(e) => Ok(TrashOutcome::TrashUnsupported {
                reason: e.to_string(),
            }),
        }
    }

    fn batch_trash_virtual_items(
        &self,
        paths: &[PathBuf],
    ) -> Option<Result<Vec<TrashOutcome>, PlatformError>> {
        if !matches!(self.kind, PlatformKind::Ios) || paths.is_empty() {
            return None;
        }
        let ids: Option<Vec<String>> = paths
            .iter()
            .map(|p| {
                p.to_string_lossy()
                    .strip_prefix("ios-photo://")
                    .map(str::to_string)
            })
            .collect();
        let ids = ids?;
        Some(delete_ios_photos_batch(&ids))
    }

    fn restore_from_trash(&self, _path: &Path) -> Result<bool, PlatformError> {
        Ok(false)
    }

    fn default_scan_roots(&self) -> Vec<PathBuf> {
        let mut roots = Vec::new();
        match self.kind {
            PlatformKind::Android => {
                for rel in [
                    "/storage/emulated/0/Download",
                    "/storage/emulated/0/DCIM",
                    "/storage/emulated/0/Pictures",
                    "/storage/emulated/0/Movies",
                    "/storage/emulated/0/Documents",
                ] {
                    let p = PathBuf::from(rel);
                    if p.exists() {
                        roots.push(p);
                    }
                }
                if roots.is_empty() {
                    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
                        if home.exists() {
                            roots.push(home);
                        }
                    }
                }
            }
            PlatformKind::Ios => {
                roots.push(PathBuf::from("ios-photo://"));
                if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
                    for sub in ["Documents", "Library/Caches", "tmp"] {
                        let p = home.join(sub);
                        if p.exists() {
                            roots.push(p);
                        }
                    }
                }
            }
            _ => {}
        }
        roots
    }

    fn leftover_roots(&self) -> Vec<PathBuf> {
        Vec::new()
    }
}

#[cfg(target_os = "ios")]
extern "C" {
    fn maiclean_ios_delete_photos(ids_json: *const std::os::raw::c_char) -> i32;
}

fn delete_single_ios_photo(local_id: &str) -> Result<TrashOutcome, PlatformError> {
    let outcomes = delete_ios_photos_batch(&[local_id.to_string()])?;
    Ok(outcomes
        .into_iter()
        .next()
        .unwrap_or(TrashOutcome::TrashUnsupported {
            reason: "Không thể xóa mục PhotoKit".to_string(),
        }))
}

fn delete_ios_photos_batch(ids: &[String]) -> Result<Vec<TrashOutcome>, PlatformError> {
    #[cfg(target_os = "ios")]
    {
        use std::ffi::CString;
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        let mut json = String::from("[");
        for (i, id) in ids.iter().enumerate() {
            if i > 0 {
                json.push(',');
            }
            json.push('"');
            for ch in id.chars() {
                match ch {
                    '"' => json.push_str("\\\""),
                    '\\' => json.push_str("\\\\"),
                    _ => json.push(ch),
                }
            }
            json.push('"');
        }
        json.push(']');
        let c_json = CString::new(json)
            .map_err(|e| PlatformError::Other(format!("Invalid PhotoKit identifier: {e}")))?;
        let rc = unsafe { maiclean_ios_delete_photos(c_json.as_ptr()) };
        if rc == 0 {
            Ok(vec![TrashOutcome::Trashed; ids.len()])
        } else if rc == -2 {
            Ok(vec![TrashOutcome::NotFound; ids.len()])
        } else {
            Ok(vec![
                TrashOutcome::PermissionDenied {
                    reason: "Người dùng đã hủy hoặc chưa cấp quyền xóa ảnh/video trong Thư viện Ảnh iPhone".to_string(),
                };
                ids.len()
            ])
        }
    }
    #[cfg(not(target_os = "ios"))]
    {
        Ok(vec![
            TrashOutcome::TrashUnsupported {
                reason: "Xóa PhotoKit chỉ hỗ trợ trên iOS".to_string(),
            };
            ids.len()
        ])
    }
}

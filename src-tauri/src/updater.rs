use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppUpdateStatus {
    pub mode: String,
    pub has_update: bool,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub notes: Option<String>,
    pub note: String,
    pub download_url: Option<String>,
    pub checked_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppUpdateApplyResult {
    pub mode: String,
    pub updated: bool,
    pub summary: String,
}

#[cfg(desktop)]
mod imp {
    use super::*;
    use std::time::Duration;
    use tauri_plugin_updater::{Update, UpdaterExt};

    static INSTALL: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

    async fn available(app: &AppHandle) -> Result<Option<Update>, String> {
        let updater = app
            .updater_builder()
            .timeout(Duration::from_secs(180))
            .build()
            .map_err(|e| e.to_string())?;
        let update = tokio::time::timeout(Duration::from_secs(20), updater.check())
            .await
            .map_err(|_| "Hết thời gian kiểm tra cập nhật từ máy chủ.".to_string())?
            .map_err(|e| format!("Không thể kiểm tra cập nhật Mai Clean: {e}"))?;
        if let Some(item) = &update {
            let url = &item.download_url;
            if url.origin().ascii_serialization() != "https://login.maivideo.top"
                || !url.path().starts_with("/updates/maiclean/")
            {
                return Err("Nguồn cập nhật không hợp lệ.".to_string());
            }
        }
        Ok(update)
    }

    pub async fn check(app: &AppHandle) -> Result<AppUpdateStatus, String> {
        let update = available(app).await?;
        let version = app.package_info().version.to_string();
        let (latest_version, notes, download_url, note) = match &update {
            Some(item) => (
                Some(item.version.clone()),
                item.body.clone(),
                Some(item.download_url.to_string()),
                format!(
                    "Mai Clean {version} → {}. Bấm để tự động tải và cài đặt.",
                    item.version
                ),
            ),
            None => (
                None,
                None,
                None,
                format!("Mai Clean v{version} đang là bản mới nhất."),
            ),
        };
        Ok(AppUpdateStatus {
            mode: "signed".to_string(),
            has_update: update.is_some(),
            current_version: version,
            latest_version,
            notes,
            note,
            download_url,
            checked_at: Utc::now().to_rfc3339(),
        })
    }

    pub async fn apply(app: &AppHandle) -> Result<AppUpdateApplyResult, String> {
        let _guard = INSTALL
            .try_lock()
            .map_err(|_| "Mai Clean đang tải và cài bản cập nhật.".to_string())?;
        if let Some(item) = available(app).await? {
            if cfg!(debug_assertions) {
                return Err("Hãy chạy Mai Clean từ bộ cài chính thức để tự cập nhật.".to_string());
            }
            let new_ver = item.version.clone();
            let bytes = item
                .download(|_, _| {}, || {})
                .await
                .map_err(|e| format!("Tải hoặc xác minh chữ ký thất bại: {e}"))?;
            item.install(bytes)
                .map_err(|e| format!("Không thể cài bản mới: {e}"))?;
            let _ = new_ver;
            app.restart();
        }
        Ok(AppUpdateApplyResult {
            mode: "signed".to_string(),
            updated: false,
            summary: format!(
                "Mai Clean v{} đang là bản mới nhất.",
                app.package_info().version
            ),
        })
    }
}

#[cfg(mobile)]
mod imp {
    use super::*;

    pub async fn check(app: &AppHandle) -> Result<AppUpdateStatus, String> {
        let version = app.package_info().version.to_string();
        Ok(AppUpdateStatus {
            mode: "mobile".to_string(),
            has_update: false,
            current_version: version.clone(),
            latest_version: None,
            notes: None,
            note: format!(
                "Mai Clean v{version}. Tải bản mới nhất tại https://login.maivideo.top/tools"
            ),
            download_url: Some("https://login.maivideo.top/tools".to_string()),
            checked_at: Utc::now().to_rfc3339(),
        })
    }

    pub async fn apply(app: &AppHandle) -> Result<AppUpdateApplyResult, String> {
        let version = app.package_info().version.to_string();
        Ok(AppUpdateApplyResult {
            mode: "mobile".to_string(),
            updated: false,
            summary: format!(
                "Mai Clean v{version}: vui lòng tải APK/IPA mới nhất tại https://login.maivideo.top/tools."
            ),
        })
    }
}

#[tauri::command]
pub async fn check_for_updates(app: AppHandle) -> Result<AppUpdateStatus, String> {
    imp::check(&app).await
}

#[tauri::command]
pub async fn apply_app_update(app: AppHandle) -> Result<AppUpdateApplyResult, String> {
    imp::apply(&app).await
}

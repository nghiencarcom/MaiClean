use crate::db::{JobDb, JobDbError};
use chrono::{DateTime, Utc};
use clean_core::{
    is_path_within_roots, validate_plan, CleanupJobRecord, CleanupPlan, CleanupRunStatus,
    DriveInfo, DriveSpaceDelta, InstalledApp, JobItemRecord, PlanActionKind, PlanItem,
    PlanValidationError, QueueItemStatus, ValidationContext,
};
use platform::{PlatformAdapter, TrashOutcome, UninstallOutcome};
use scanner::walker::is_cloud_placeholder;
use scanner::CancelToken;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use uuid::Uuid;

pub const DRIVE_DELTA_DISCLAIMER: &str =
    "Thay đổi dung lượng trống được đo theo từng ổ trước và sau khi dọn; các tác vụ khác trên máy hoặc việc làm trống Thùng rác cũng có thể làm thay đổi con số này.";

#[derive(Clone, Default)]
pub struct QueueControl {
    pub stop_flag: CancelToken,
    pub skip_current_flag: Arc<AtomicBool>,
}

impl QueueControl {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn request_stop(&self) {
        self.stop_flag.cancel();
    }

    pub fn request_skip_current(&self) {
        self.skip_current_flag.store(true, Ordering::SeqCst);
    }

    pub fn is_stopped(&self) -> bool {
        self.stop_flag.is_cancelled()
    }

    pub fn take_skip(&self) -> bool {
        self.skip_current_flag.swap(false, Ordering::SeqCst)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobProgressEvent {
    pub run_id: String,
    pub item_id: String,
    pub display_name: String,
    pub status: QueueItemStatus,
    pub error_message: Option<String>,
    pub completed_count: usize,
    pub total_count: usize,
}

#[derive(Debug, thiserror::Error)]
pub enum ExecutionError {
    #[error("Plan validation failed: {0:?}")]
    Validation(Vec<PlanValidationError>),
    #[error("Database error: {0}")]
    Db(#[from] JobDbError),
    #[error("Platform error: {0}")]
    Platform(#[from] platform::PlatformError),
}

pub fn execute_plan<F>(
    plan: &CleanupPlan,
    ctx: &ValidationContext,
    platform: &dyn PlatformAdapter,
    db: &JobDb,
    control: &QueueControl,
    mut on_progress: F,
) -> Result<CleanupJobRecord, ExecutionError>
where
    F: FnMut(JobProgressEvent),
{
    validate_plan(plan, ctx).map_err(ExecutionError::Validation)?;

    let run_id = Uuid::new_v4().to_string();
    let drives_before = platform.list_drives().unwrap_or_default();
    let needs_app_map = plan
        .items
        .iter()
        .any(|i| i.action == PlanActionKind::UninstallApp);
    let installed_apps = if needs_app_map {
        platform.list_installed_apps().unwrap_or_default()
    } else {
        Vec::new()
    };
    let app_map: HashMap<String, InstalledApp> =
        installed_apps.into_iter().map(|a| (a.id.clone(), a)).collect();

    let job_items: Vec<JobItemRecord> = plan
        .items
        .iter()
        .map(|item| JobItemRecord {
            id: Uuid::new_v4().to_string(),
            run_id: run_id.clone(),
            item_type: item.action,
            target_id: item.app_id.clone().unwrap_or_else(|| item.id.clone()),
            display_name: item.display_name.clone(),
            path: item.path.clone(),
            trashed_path: None,
            drive_id: item.drive_id.clone(),
            size_bytes: item.size_bytes,
            status: QueueItemStatus::Pending,
            error_message: None,
            recoverable: item.recoverability,
            expected_modified_at: item.expected_modified_at,
            expected_blake3: item.expected_blake3.clone(),
            updated_at: Utc::now(),
        })
        .collect();

    let initial_record = CleanupJobRecord {
        run_id: run_id.clone(),
        started_at: Utc::now(),
        finished_at: None,
        status: CleanupRunStatus::Running,
        drives_before: drives_before.clone(),
        drives_after: Vec::new(),
        drive_deltas: Vec::new(),
        items: job_items.clone(),
        disclaimer: DRIVE_DELTA_DISCLAIMER.to_string(),
    };
    db.insert_run(&initial_record)?;

    let total = plan.items.len();
    let mut had_warnings = false;
    let progress_step = if total > 50 { (total / 80).max(1) } else { 1 };

    let ios_batch_indices: Vec<(usize, PathBuf)> = plan
        .items
        .iter()
        .enumerate()
        .filter_map(|(idx, item)| {
            if matches!(
                item.action,
                PlanActionKind::TrashFile
                    | PlanActionKind::CleanAppCache
                    | PlanActionKind::DeletePermanentAfterConfirm
            ) {
                if let Some(p) = &item.path {
                    if p.to_string_lossy().starts_with("ios-photo://")
                        && (ctx.approved_roots.is_empty()
                            || clean_core::is_path_within_roots(p, &ctx.approved_roots))
                    {
                        return Some((idx, p.clone()));
                    }
                }
            }
            None
        })
        .collect();

    let mut precomputed_outcomes: HashMap<usize, (QueueItemStatus, Option<String>, Option<PathBuf>)> =
        HashMap::new();
    if !ios_batch_indices.is_empty() && !control.is_stopped() {
        let ios_paths: Vec<PathBuf> = ios_batch_indices.iter().map(|(_, p)| p.clone()).collect();
        if let Some(res) = platform.batch_trash_virtual_items(&ios_paths) {
            match res {
                Ok(outcomes) => {
                    for ((idx, _), outcome) in ios_batch_indices.into_iter().zip(outcomes) {
                        let mapped = match outcome {
                            TrashOutcome::Trashed => (QueueItemStatus::VerifiedSuccess, None, None),
                            TrashOutcome::PermissionDenied { reason } => {
                                (QueueItemStatus::Denied, Some(reason), None)
                            }
                            TrashOutcome::TrashUnsupported { reason } => {
                                (QueueItemStatus::Skipped, Some(reason), None)
                            }
                            TrashOutcome::NotFound => (
                                QueueItemStatus::Skipped,
                                Some("Mục không còn tồn tại hoặc không còn được cấp quyền trong Thư viện Ảnh".into()),
                                None,
                            ),
                        };
                        precomputed_outcomes.insert(idx, mapped);
                    }
                }
                Err(e) => {
                    let msg = e.to_string();
                    for (idx, _) in ios_batch_indices {
                        precomputed_outcomes.insert(
                            idx,
                            (QueueItemStatus::Failed, Some(msg.clone()), None),
                        );
                    }
                }
            }
        }
    }

    for (idx, (plan_item, job_item)) in plan.items.iter().zip(job_items.iter()).enumerate() {
        // Stop button prevents starting the NEXT item in the queue!
        if control.is_stopped() {
            break;
        }

        if control.take_skip() {
            let reason = Some("Người dùng bỏ qua mục này".to_string());
            db.update_job_item_status(&job_item.id, QueueItemStatus::Skipped, reason.as_deref())?;
            on_progress(JobProgressEvent {
                run_id: run_id.clone(),
                item_id: job_item.id.clone(),
                display_name: job_item.display_name.clone(),
                status: QueueItemStatus::Skipped,
                error_message: reason,
                completed_count: idx + 1,
                total_count: total,
            });
            had_warnings = true;
            continue;
        }

        if plan_item.action == PlanActionKind::UninstallApp {
            db.update_job_item_status(&job_item.id, QueueItemStatus::Running, None)?;
        }
        if total <= 50 || idx == 0 || plan_item.action == PlanActionKind::UninstallApp {
            on_progress(JobProgressEvent {
                run_id: run_id.clone(),
                item_id: job_item.id.clone(),
                display_name: job_item.display_name.clone(),
                status: QueueItemStatus::Running,
                error_message: None,
                completed_count: idx,
                total_count: total,
            });
        }

        let (status, err_msg, trashed_path) =
            if let Some(pre) = precomputed_outcomes.remove(&idx) {
                pre
            } else {
                execute_single_item(plan_item, &ctx.approved_roots, &app_map, platform)
            };

        if !matches!(status, QueueItemStatus::VerifiedSuccess) {
            had_warnings = true;
        }

        db.update_job_item_outcome(
            &job_item.id,
            status,
            err_msg.as_deref(),
            trashed_path.as_deref(),
        )?;
        let should_emit = total <= 50
            || idx == 0
            || idx + 1 == total
            || (idx + 1).is_multiple_of(progress_step)
            || !matches!(status, QueueItemStatus::VerifiedSuccess);
        if should_emit {
            on_progress(JobProgressEvent {
                run_id: run_id.clone(),
                item_id: job_item.id.clone(),
                display_name: job_item.display_name.clone(),
                status,
                error_message: err_msg,
                completed_count: idx + 1,
                total_count: total,
            });
        }
    }

    let drives_after = platform.list_drives().unwrap_or_default();
    let drive_deltas = compute_drive_deltas(&drives_before, &drives_after);
    let final_status = if control.is_stopped() {
        CleanupRunStatus::Stopped
    } else if had_warnings {
        CleanupRunStatus::CompletedWithWarnings
    } else {
        CleanupRunStatus::Completed
    };

    db.finish_run(&run_id, final_status, &drives_after, &drive_deltas)?;
    Ok(db.get_run(&run_id)?)
}

/// Resumes a previously interrupted or stopped run.
/// Crucial safety invariant: checks persisted status AND re-queries `platform.is_app_installed()`
/// so an app already uninstalled is NEVER re-uninstalled.
pub fn resume_run<F>(
    run_id: &str,
    approved_roots: &[PathBuf],
    platform: &dyn PlatformAdapter,
    db: &JobDb,
    control: &QueueControl,
    mut on_progress: F,
) -> Result<CleanupJobRecord, ExecutionError>
where
    F: FnMut(JobProgressEvent),
{
    let existing = db.get_run(run_id)?;
    let needs_app_map = existing
        .items
        .iter()
        .any(|i| i.item_type == PlanActionKind::UninstallApp);
    let installed_apps = if needs_app_map {
        platform.list_installed_apps().unwrap_or_default()
    } else {
        Vec::new()
    };
    let app_map: HashMap<String, InstalledApp> =
        installed_apps.into_iter().map(|a| (a.id.clone(), a)).collect();

    let total = existing.items.len();
    let mut had_warnings = false;

    for (idx, item) in existing.items.iter().enumerate() {
        if control.is_stopped() {
            break;
        }

        // Skip items already completed or permanently resolved
        if matches!(
            item.status,
            QueueItemStatus::VerifiedSuccess
                | QueueItemStatus::PendingReboot
                | QueueItemStatus::Skipped
        ) {
            continue;
        }

        // Re-check live installation state before retrying an app uninstall!
        if item.item_type == PlanActionKind::UninstallApp {
            let still_installed = platform.is_app_installed(&item.target_id).unwrap_or(true);
            if !still_installed {
                db.update_job_item_status(
                    &item.id,
                    QueueItemStatus::VerifiedSuccess,
                    Some("Đã xác minh gỡ cài đặt từ lượt trước"),
                )?;
                on_progress(JobProgressEvent {
                    run_id: run_id.to_string(),
                    item_id: item.id.clone(),
                    display_name: item.display_name.clone(),
                    status: QueueItemStatus::VerifiedSuccess,
                    error_message: Some("Đã xác minh gỡ cài đặt từ lượt trước".to_string()),
                    completed_count: idx + 1,
                    total_count: total,
                });
                continue;
            }
        }

        let synthetic_plan_item = PlanItem {
            id: item.id.clone(),
            action: item.item_type,
            display_name: item.display_name.clone(),
            path: item.path.clone(),
            drive_id: item.drive_id.clone(),
            size_bytes: item.size_bytes,
            is_size_known: true,
            risk: clean_core::RiskLevel::Review,
            recoverability: item.recoverable,
            reason: "Resume queued item".to_string(),
            duplicate_group_id: None,
            app_id: if item.item_type == PlanActionKind::UninstallApp {
                Some(item.target_id.clone())
            } else {
                None
            },
            expected_modified_at: item.expected_modified_at,
            expected_blake3: item.expected_blake3.clone(),
            needs_interaction: false,
            needs_admin: false,
            hidden_by_filter: false,
        };

        let (status, err_msg, trashed_path) = execute_single_item(
            &synthetic_plan_item,
            approved_roots,
            &app_map,
            platform,
        );
        if !matches!(status, QueueItemStatus::VerifiedSuccess) {
            had_warnings = true;
        }
        db.update_job_item_outcome(
            &item.id,
            status,
            err_msg.as_deref(),
            trashed_path.as_deref(),
        )?;
        on_progress(JobProgressEvent {
            run_id: run_id.to_string(),
            item_id: item.id.clone(),
            display_name: item.display_name.clone(),
            status,
            error_message: err_msg,
            completed_count: idx + 1,
            total_count: total,
        });
    }

    let drives_after = platform.list_drives().unwrap_or_default();
    let drive_deltas = compute_drive_deltas(&existing.drives_before, &drives_after);
    let final_status = if control.is_stopped() {
        CleanupRunStatus::Stopped
    } else if had_warnings {
        CleanupRunStatus::CompletedWithWarnings
    } else {
        CleanupRunStatus::Completed
    };

    db.finish_run(run_id, final_status, &drives_after, &drive_deltas)?;
    Ok(db.get_run(run_id)?)
}

fn execute_single_item(
    item: &PlanItem,
    approved_roots: &[PathBuf],
    app_map: &HashMap<String, InstalledApp>,
    platform: &dyn PlatformAdapter,
) -> (QueueItemStatus, Option<String>, Option<PathBuf>) {
    match item.action {
        PlanActionKind::TrashFile | PlanActionKind::CleanAppCache => {
            let Some(path) = &item.path else {
                return (QueueItemStatus::Failed, Some("Thiếu đường dẫn file".into()), None);
            };

            if path.to_string_lossy().starts_with("ios-photo://") {
                if !approved_roots.is_empty()
                    && !clean_core::is_path_within_roots(path, approved_roots)
                {
                    return (
                        QueueItemStatus::Skipped,
                        Some("Đường dẫn nằm ngoài phạm vi đã duyệt".to_string()),
                        None,
                    );
                }
            } else if let Err(reason) = verify_plan_item_snapshot(item, path, approved_roots) {
                return (QueueItemStatus::Skipped, Some(reason), None);
            }

            match platform.trash_file_with_record(path) {
                Ok((TrashOutcome::Trashed, trashed_path)) => {
                    (QueueItemStatus::VerifiedSuccess, None, trashed_path)
                }
                Ok((TrashOutcome::TrashUnsupported { reason }, _)) => (
                    QueueItemStatus::Skipped,
                    Some(format!(
                        "Không hỗ trợ Thùng rác ({}) — đã bỏ qua, cần quyết định xóa vĩnh viễn riêng",
                        reason
                    )),
                    None,
                ),
                Ok((TrashOutcome::PermissionDenied { reason }, _)) => {
                    (QueueItemStatus::Denied, Some(reason), None)
                }
                Ok((TrashOutcome::NotFound, _)) => (
                    QueueItemStatus::Skipped,
                    Some("File không còn tồn tại trước khi thao tác".into()),
                    None,
                ),
                Err(e) => (QueueItemStatus::Failed, Some(e.to_string()), None),
            }
        }
        PlanActionKind::DeletePermanentAfterConfirm => {
            let Some(path) = &item.path else {
                return (QueueItemStatus::Failed, Some("Thiếu đường dẫn file".into()), None);
            };
            if path.to_string_lossy().starts_with("ios-photo://") {
                if !approved_roots.is_empty()
                    && !clean_core::is_path_within_roots(path, approved_roots)
                {
                    return (
                        QueueItemStatus::Skipped,
                        Some("Đường dẫn nằm ngoài phạm vi đã duyệt".to_string()),
                        None,
                    );
                }
                return match platform.trash_file_with_record(path) {
                    Ok((TrashOutcome::Trashed, trashed_path)) => {
                        (QueueItemStatus::VerifiedSuccess, None, trashed_path)
                    }
                    Ok((TrashOutcome::PermissionDenied { reason }, _)) => {
                        (QueueItemStatus::Denied, Some(reason), None)
                    }
                    Ok((_, _)) => (
                        QueueItemStatus::Skipped,
                        Some("Không thể xóa mục PhotoKit".into()),
                        None,
                    ),
                    Err(e) => (QueueItemStatus::Failed, Some(e.to_string()), None),
                };
            }
            if let Err(reason) = verify_plan_item_snapshot(item, path, approved_roots) {
                return (QueueItemStatus::Skipped, Some(reason), None);
            }
            let res = if path.is_dir() {
                fs::remove_dir_all(path)
            } else {
                fs::remove_file(path)
            };
            match res {
                Ok(()) => (QueueItemStatus::VerifiedSuccess, None, None),
                Err(e) => (QueueItemStatus::Failed, Some(e.to_string()), None),
            }
        }
        PlanActionKind::UninstallApp => {
            let Some(app_id) = &item.app_id else {
                return (QueueItemStatus::Failed, Some("Thiếu mã ứng dụng".into()), None);
            };
            let Some(app) = app_map.get(app_id) else {
                // Re-check if already gone
                if !platform.is_app_installed(app_id).unwrap_or(true) {
                    return (
                        QueueItemStatus::VerifiedSuccess,
                        Some("Ứng dụng đã được gỡ trước đó".into()),
                        None,
                    );
                }
                return (
                    QueueItemStatus::Failed,
                    Some("Không tìm thấy thông tin ứng dụng để gỡ".into()),
                    None,
                );
            };

            match platform.uninstall_app(app) {
                Ok(UninstallOutcome::VerifiedSuccess) => (QueueItemStatus::VerifiedSuccess, None, None),
                Ok(UninstallOutcome::WaitingConfirmation) => (
                    QueueItemStatus::WaitingConfirmation,
                    Some("Đang chờ xác nhận từ trình gỡ của hệ thống/nhà phát hành".into()),
                    None,
                ),
                Ok(UninstallOutcome::Denied { reason }) => (QueueItemStatus::Denied, Some(reason), None),
                Ok(UninstallOutcome::PendingReboot) => (
                    QueueItemStatus::PendingReboot,
                    Some("Cần khởi động lại máy để hoàn tất gỡ cài đặt".into()),
                    None,
                ),
                Ok(UninstallOutcome::Failed { reason }) => (QueueItemStatus::Failed, Some(reason), None),
                Ok(UninstallOutcome::Undetermined { reason }) => {
                    (QueueItemStatus::Undetermined, Some(reason), None)
                }
                Err(e) => (QueueItemStatus::Failed, Some(e.to_string()), None),
            }
        }
    }
}

/// Re-verifies file identity & safety right before Trash/Delete:
/// - Exists
/// - Not a symlink (and if canonicalized, still within approved_roots)
/// - Not cloud-only
/// - Size & mtime match scanned snapshot (if expected values were recorded)
pub fn verify_file_unchanged_and_safe(
    path: &Path,
    approved_roots: &[PathBuf],
    expected_size: u64,
    is_size_known: bool,
    expected_mtime: Option<DateTime<Utc>>,
) -> Result<(), String> {
    let symlink_meta = fs::symlink_metadata(path)
        .map_err(|_| "File không còn tồn tại hoặc không đọc được".to_string())?;

    if symlink_meta.file_type().is_symlink() {
        return Err("Bỏ qua liên kết tượng trưng (symlink) để tránh xóa ngoài phạm vi".to_string());
    }

    if !approved_roots.is_empty() && !is_path_within_roots(path, approved_roots) {
        return Err("Đường dẫn nằm ngoài phạm vi đã duyệt".to_string());
    }

    if is_cloud_placeholder(path, &symlink_meta) {
        return Err("Bỏ qua file chỉ có trên đám mây (cloud-only)".to_string());
    }

    if symlink_meta.is_file() {
        if is_size_known && symlink_meta.len() != expected_size {
            return Err("File đã thay đổi kích thước sau khi quét — đã bỏ qua".to_string());
        }
        if let Some(exp_m) = expected_mtime {
            if let Ok(actual_sys) = symlink_meta.modified() {
                let actual_m: DateTime<Utc> = actual_sys.into();
                if (actual_m - exp_m).num_seconds().abs() > 1 {
                    return Err("File đã bị chỉnh sửa sau khi quét — đã bỏ qua".to_string());
                }
            }
        }
    }

    Ok(())
}

fn verify_plan_item_snapshot(
    item: &PlanItem,
    path: &Path,
    approved_roots: &[PathBuf],
) -> Result<(), String> {
    verify_file_unchanged_and_safe(
        path,
        approved_roots,
        item.size_bytes,
        item.is_size_known,
        item.expected_modified_at,
    )?;

    if let Some(expected_hash) = item.expected_blake3.as_deref() {
        let actual_hash = scanner::duplicates::full_blake3(path)
            .map_err(|_| "Không thể xác minh nội dung file trước khi dọn — đã bỏ qua".to_string())?
            .to_hex()
            .to_string();
        if !actual_hash.eq_ignore_ascii_case(expected_hash) {
            return Err("Nội dung file đã thay đổi sau khi quét — đã bỏ qua".to_string());
        }
    }

    Ok(())
}

fn compute_drive_deltas(before: &[DriveInfo], after: &[DriveInfo]) -> Vec<DriveSpaceDelta> {
    let before_map: HashMap<&str, u64> =
        before.iter().map(|d| (d.id.as_str(), d.free_bytes)).collect();
    after
        .iter()
        .map(|a| {
            let b = before_map.get(a.id.as_str()).copied().unwrap_or(a.free_bytes);
            let delta = (a.free_bytes as i128 - b as i128)
                .clamp(i64::MIN as i128, i64::MAX as i128) as i64;
            DriveSpaceDelta {
                drive_id: a.id.clone(),
                before_free_bytes: b,
                after_free_bytes: a.free_bytes,
                reclaimed_bytes: delta,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use clean_core::{AppFootprint, Recoverability, RiskLevel, UninstallerKind};
    use platform::mock::MockPlatform;
    use std::io::Write;
    use tempfile::tempdir;

    fn make_app(id: &str, name: &str, size: u64) -> InstalledApp {
        InstalledApp {
            id: id.to_string(),
            name: name.to_string(),
            publisher: "Acme".to_string(),
            version: "1.0".to_string(),
            install_date: None,
            last_used_at: None,
            size_bytes: size,
            is_size_known: true,
            bundle_or_package_id: Some(id.to_string()),
            install_location: PathBuf::from(format!("C:\\Apps\\{}", name)),
            drive_id: "C:".to_string(),
            uninstaller_kind: UninstallerKind::WinGet,
            uninstaller_command: None,
            needs_interaction: false,
            needs_admin: false,
            has_background_services: false,
            is_system_or_protected: false,
            protection_reason: None,
            is_pinned: false,
            is_running: false,
            source_kind: clean_core::AppSourceKind::Standard,
            footprint: AppFootprint {
                app_bytes: size,
                cache_bytes: 0,
                logs_bytes: 0,
                user_data_bytes: 0,
                total_bytes: size,
                components: vec![],
            },
        }
    }

    #[test]
    fn skips_file_if_modified_after_scan() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("cache.tmp");
        fs::write(&file, b"12345").unwrap();
        let mtime: DateTime<Utc> = fs::metadata(&file).unwrap().modified().unwrap().into();

        // Modify file after scan!
        let mut f = fs::OpenOptions::new().append(true).open(&file).unwrap();
        f.write_all(b"6789").unwrap();

        let platform = MockPlatform::with_apps(vec![], vec![dir.path().to_path_buf()]);
        let db = JobDb::open_in_memory().unwrap();

        let plan = CleanupPlan {
            plan_id: "p1".into(),
            created_at: Utc::now(),
            approved_roots: vec![dir.path().to_path_buf()],
            items: vec![PlanItem {
                id: "i1".into(),
                action: PlanActionKind::TrashFile,
                display_name: "cache.tmp".into(),
                path: Some(file.clone()),
                drive_id: "C:".into(),
                size_bytes: 5,
                is_size_known: true,
                risk: RiskLevel::Low,
                recoverability: Recoverability::Trash,
                reason: "temp".into(),
                duplicate_group_id: None,
                app_id: None,
                expected_modified_at: Some(mtime),
                expected_blake3: None,
                needs_interaction: false,
                needs_admin: false,
                hidden_by_filter: false,
            }],
        };

        let ctx = ValidationContext {
            approved_roots: vec![dir.path().to_path_buf()],
            duplicate_groups: vec![],
            protected_app_ids: vec![],
            pinned_app_ids: vec![],
            protected_folders: vec![],
        };

        let record = execute_plan(&plan, &ctx, &platform, &db, &QueueControl::new(), |_| {}).unwrap();
        assert_eq!(record.items[0].status, QueueItemStatus::Skipped);
        // File MUST still exist!
        assert!(file.exists());
    }

    #[test]
    fn skips_duplicate_if_contents_changed_while_size_and_mtime_match() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("duplicate.bin");
        fs::write(&file, b"original bytes").unwrap();
        let original_modified = fs::metadata(&file).unwrap().modified().unwrap();
        let expected_modified_at: DateTime<Utc> = original_modified.into();
        let expected_blake3 = scanner::duplicates::full_blake3(&file)
            .unwrap()
            .to_hex()
            .to_string();

        fs::write(&file, b"replace  bytes").unwrap();
        fs::File::open(&file)
            .unwrap()
            .set_times(fs::FileTimes::new().set_modified(original_modified))
            .unwrap();

        let platform = MockPlatform::with_apps(vec![], vec![dir.path().to_path_buf()]);
        let db = JobDb::open_in_memory().unwrap();
        let plan = CleanupPlan {
            plan_id: "p-content-change".into(),
            created_at: Utc::now(),
            approved_roots: vec![dir.path().to_path_buf()],
            items: vec![PlanItem {
                id: "duplicate-item".into(),
                action: PlanActionKind::TrashFile,
                display_name: "duplicate.bin".into(),
                path: Some(file.clone()),
                drive_id: "disk".into(),
                size_bytes: b"original bytes".len() as u64,
                is_size_known: true,
                risk: RiskLevel::Low,
                recoverability: Recoverability::Trash,
                reason: "duplicate".into(),
                duplicate_group_id: Some("duplicate-group".into()),
                app_id: None,
                expected_modified_at: Some(expected_modified_at),
                expected_blake3: Some(expected_blake3),
                needs_interaction: false,
                needs_admin: false,
                hidden_by_filter: false,
            }],
        };
        let ctx = ValidationContext {
            approved_roots: vec![dir.path().to_path_buf()],
            duplicate_groups: vec![],
            protected_app_ids: vec![],
            pinned_app_ids: vec![],
            protected_folders: vec![],
        };

        let record = execute_plan(&plan, &ctx, &platform, &db, &QueueControl::new(), |_| {})
            .unwrap();
        assert_eq!(record.items[0].status, QueueItemStatus::Skipped);
        assert!(record.items[0]
            .error_message
            .as_deref()
            .unwrap_or_default()
            .contains("Nội dung file đã thay đổi"));
        assert_eq!(fs::read(&file).unwrap(), b"replace  bytes");
    }

    #[test]
    fn resume_preserves_duplicate_fingerprint_and_skips_changed_file() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("duplicate.bin");
        fs::write(&file, b"original bytes").unwrap();
        let original_modified = fs::metadata(&file).unwrap().modified().unwrap();
        let expected_modified_at: DateTime<Utc> = original_modified.into();
        let expected_blake3 = scanner::duplicates::full_blake3(&file)
            .unwrap()
            .to_hex()
            .to_string();

        let platform = MockPlatform::with_apps(vec![], vec![dir.path().to_path_buf()]);
        let db = JobDb::open_in_memory().unwrap();
        let plan = CleanupPlan {
            plan_id: "p-resume-fingerprint".into(),
            created_at: Utc::now(),
            approved_roots: vec![dir.path().to_path_buf()],
            items: vec![PlanItem {
                id: "duplicate-item".into(),
                action: PlanActionKind::TrashFile,
                display_name: "duplicate.bin".into(),
                path: Some(file.clone()),
                drive_id: "disk".into(),
                size_bytes: b"original bytes".len() as u64,
                is_size_known: true,
                risk: RiskLevel::Low,
                recoverability: Recoverability::Trash,
                reason: "duplicate".into(),
                duplicate_group_id: Some("duplicate-group".into()),
                app_id: None,
                expected_modified_at: Some(expected_modified_at),
                expected_blake3: Some(expected_blake3.clone()),
                needs_interaction: false,
                needs_admin: false,
                hidden_by_filter: false,
            }],
        };
        let ctx = ValidationContext {
            approved_roots: vec![dir.path().to_path_buf()],
            duplicate_groups: vec![],
            protected_app_ids: vec![],
            pinned_app_ids: vec![],
            protected_folders: vec![],
        };
        let stopped = QueueControl::new();
        stopped.request_stop();
        let paused = execute_plan(&plan, &ctx, &platform, &db, &stopped, |_| {}).unwrap();
        assert_eq!(paused.items[0].expected_blake3.as_deref(), Some(expected_blake3.as_str()));

        fs::write(&file, b"replace  bytes").unwrap();
        fs::File::open(&file)
            .unwrap()
            .set_times(fs::FileTimes::new().set_modified(original_modified))
            .unwrap();

        let resumed = resume_run(
            &paused.run_id,
            &[dir.path().to_path_buf()],
            &platform,
            &db,
            &QueueControl::new(),
            |_| {},
        )
        .unwrap();
        assert_eq!(resumed.items[0].status, QueueItemStatus::Skipped);
        assert!(resumed.items[0]
            .error_message
            .as_deref()
            .unwrap_or_default()
            .contains("Nội dung file đã thay đổi"));
        assert_eq!(fs::read(&file).unwrap(), b"replace  bytes");
    }

    #[test]
    fn trash_unsupported_skips_instead_of_permanently_deleting() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("external.tmp");
        fs::write(&file, b"important").unwrap();

        let platform = MockPlatform::with_apps(vec![], vec![dir.path().to_path_buf()]);
        platform.mark_trash_unsupported(file.clone());
        let db = JobDb::open_in_memory().unwrap();

        let plan = CleanupPlan {
            plan_id: "p2".into(),
            created_at: Utc::now(),
            approved_roots: vec![dir.path().to_path_buf()],
            items: vec![PlanItem {
                id: "i1".into(),
                action: PlanActionKind::TrashFile,
                display_name: "external.tmp".into(),
                path: Some(file.clone()),
                drive_id: "C:".into(),
                size_bytes: 9,
                is_size_known: true,
                risk: RiskLevel::Low,
                recoverability: Recoverability::Trash,
                reason: "temp".into(),
                duplicate_group_id: None,
                app_id: None,
                expected_modified_at: None,
                expected_blake3: None,
                needs_interaction: false,
                needs_admin: false,
                hidden_by_filter: false,
            }],
        };
        let ctx = ValidationContext {
            approved_roots: vec![dir.path().to_path_buf()],
            duplicate_groups: vec![],
            protected_app_ids: vec![],
            pinned_app_ids: vec![],
            protected_folders: vec![],
        };

        let record = execute_plan(&plan, &ctx, &platform, &db, &QueueControl::new(), |_| {}).unwrap();
        assert_eq!(record.items[0].status, QueueItemStatus::Skipped);
        assert!(file.exists(), "File must NOT be permanently deleted when Trash is unsupported");
    }

    #[test]
    fn stop_mid_queue_and_resume_does_not_reuninstall_completed_apps() {
        let app1 = make_app("app1", "App One", 1000);
        let app2 = make_app("app2", "App Two", 2000);
        let app3 = make_app("app3", "App Three", 3000);

        let platform = MockPlatform::with_apps(vec![app1, app2, app3], vec![]);
        platform.set_outcome("app2", UninstallOutcome::Denied { reason: "UAC cancelled".into() });
        platform.set_outcome("app3", UninstallOutcome::PendingReboot);

        let db = JobDb::open_in_memory().unwrap();
        let control = QueueControl::new();
        let ctrl_clone = control.clone();

        let plan = CleanupPlan {
            plan_id: "p3".into(),
            created_at: Utc::now(),
            approved_roots: vec![],
            items: vec![
                PlanItem {
                    id: "u1".into(),
                    action: PlanActionKind::UninstallApp,
                    display_name: "App One".into(),
                    path: None,
                    drive_id: "C:".into(),
                    size_bytes: 1000,
                    is_size_known: true,
                    risk: RiskLevel::Review,
                    recoverability: Recoverability::UninstallIrreversible,
                    reason: "batch".into(),
                    duplicate_group_id: None,
                    app_id: Some("app1".into()),
                    expected_modified_at: None,
                    expected_blake3: None,
                    needs_interaction: false,
                    needs_admin: false,
                    hidden_by_filter: false,
                },
                PlanItem {
                    id: "u2".into(),
                    action: PlanActionKind::UninstallApp,
                    display_name: "App Two".into(),
                    path: None,
                    drive_id: "C:".into(),
                    size_bytes: 2000,
                    is_size_known: true,
                    risk: RiskLevel::Review,
                    recoverability: Recoverability::UninstallIrreversible,
                    reason: "batch".into(),
                    duplicate_group_id: None,
                    app_id: Some("app2".into()),
                    expected_modified_at: None,
                    expected_blake3: None,
                    needs_interaction: true,
                    needs_admin: true,
                    hidden_by_filter: false,
                },
                PlanItem {
                    id: "u3".into(),
                    action: PlanActionKind::UninstallApp,
                    display_name: "App Three".into(),
                    path: None,
                    drive_id: "C:".into(),
                    size_bytes: 3000,
                    is_size_known: true,
                    risk: RiskLevel::Review,
                    recoverability: Recoverability::UninstallIrreversible,
                    reason: "batch".into(),
                    duplicate_group_id: None,
                    app_id: Some("app3".into()),
                    expected_modified_at: None,
                    expected_blake3: None,
                    needs_interaction: false,
                    needs_admin: false,
                    hidden_by_filter: false,
                },
            ],
        };
        let ctx = ValidationContext {
            approved_roots: vec![],
            duplicate_groups: vec![],
            protected_app_ids: vec![],
            pinned_app_ids: vec![],
            protected_folders: vec![],
        };

        // Request stop right after app1 completes!
        let rec = execute_plan(&plan, &ctx, &platform, &db, &control, |ev| {
            if ev.display_name == "App One" && ev.status == QueueItemStatus::VerifiedSuccess {
                ctrl_clone.request_stop();
            }
        })
        .unwrap();

        assert_eq!(rec.status, CleanupRunStatus::Stopped);
        assert_eq!(rec.items[0].status, QueueItemStatus::VerifiedSuccess);
        assert_eq!(rec.items[1].status, QueueItemStatus::Pending);
        assert_eq!(rec.items[2].status, QueueItemStatus::Pending);

        // Resume now: app1 MUST NOT be uninstalled again!
        let resumed = resume_run(&rec.run_id, &[], &platform, &db, &QueueControl::new(), |_| {}).unwrap();
        assert_eq!(resumed.items[0].status, QueueItemStatus::VerifiedSuccess);
        assert_eq!(resumed.items[1].status, QueueItemStatus::Denied);
        assert_eq!(resumed.items[2].status, QueueItemStatus::PendingReboot);

        let calls = platform.recorded_uninstall_calls();
        assert_eq!(calls, vec!["app1", "app2", "app3"]);
        assert_eq!(resumed.drive_deltas[0].reclaimed_bytes, 4000);

        // Clear history test
        db.clear_history().unwrap();
        assert!(db.list_runs().unwrap().is_empty());
    }

    #[test]
    fn skips_symlink_before_trashing_and_records_missing_uninstaller() {
        let dir = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let target = outside.path().join("outside.txt");
        fs::write(&target, b"keep me").unwrap();

        let link = dir.path().join("escape_link.txt");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&target, &link).unwrap();
        #[cfg(not(unix))]
        fs::write(&link, b"placeholder").unwrap();

        let mut missing_app = make_app("missing1", "Broken App", 512);
        missing_app.uninstaller_kind = UninstallerKind::Unsupported;

        let platform = MockPlatform::with_apps(vec![missing_app], vec![dir.path().to_path_buf()]);
        platform.set_outcome(
            "missing1",
            UninstallOutcome::Failed {
                reason: "Thiếu trình gỡ cài đặt".into(),
            },
        );
        let db = JobDb::open_in_memory().unwrap();

        let plan = CleanupPlan {
            plan_id: "p4".into(),
            created_at: Utc::now(),
            approved_roots: vec![dir.path().to_path_buf()],
            items: vec![
                PlanItem {
                    id: "f1".into(),
                    action: PlanActionKind::TrashFile,
                    display_name: "escape_link.txt".into(),
                    path: Some(link.clone()),
                    drive_id: "C:".into(),
                    size_bytes: 7,
                    is_size_known: false,
                    risk: RiskLevel::Low,
                    recoverability: Recoverability::Trash,
                    reason: "test".into(),
                    duplicate_group_id: None,
                    app_id: None,
                    expected_modified_at: None,
                    expected_blake3: None,
                    needs_interaction: false,
                    needs_admin: false,
                    hidden_by_filter: false,
                },
                PlanItem {
                    id: "u1".into(),
                    action: PlanActionKind::UninstallApp,
                    display_name: "Broken App".into(),
                    path: None,
                    drive_id: "C:".into(),
                    size_bytes: 512,
                    is_size_known: true,
                    risk: RiskLevel::Review,
                    recoverability: Recoverability::UninstallIrreversible,
                    reason: "test".into(),
                    duplicate_group_id: None,
                    app_id: Some("missing1".into()),
                    expected_modified_at: None,
                    expected_blake3: None,
                    needs_interaction: false,
                    needs_admin: false,
                    hidden_by_filter: false,
                },
            ],
        };
        let ctx = ValidationContext {
            approved_roots: vec![dir.path().to_path_buf()],
            duplicate_groups: vec![],
            protected_app_ids: vec![],
            pinned_app_ids: vec![],
            protected_folders: vec![],
        };

        let rec = execute_plan(&plan, &ctx, &platform, &db, &QueueControl::new(), |_| {}).unwrap();
        #[cfg(unix)]
        assert_eq!(rec.items[0].status, QueueItemStatus::Skipped);
        assert_eq!(rec.items[1].status, QueueItemStatus::Failed);
        assert!(target.exists());
    }

    #[test]
    fn ios_photo_virtual_paths_require_explicit_ios_photo_root() {
        let photo = PathBuf::from("ios-photo://ABC-123/L0/001");
        assert!(!clean_core::is_protected_personal_or_system_path(&photo));
        assert!(clean_core::is_path_within_roots(
            &photo,
            &[PathBuf::from("ios-photo://")]
        ));
        assert!(!clean_core::is_path_within_roots(
            &photo,
            &[PathBuf::from("/var/mobile/Documents")]
        ));
    }
}

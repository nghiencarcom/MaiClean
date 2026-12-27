use crate::models::{
    CleanupPlan, DriveEstimate, DuplicateGroup, FileCategory, FileEntry, FreeUpAppSuggestion,
    FreeUpSuggestion, InstalledApp, PlanActionKind, PlanPreviewSummary, PlanValidationError,
    Recoverability, RiskLevel, ValidationContext,
};
use crate::protection::{
    is_path_within_roots, is_protected_personal_or_system_path, is_selectable_in_select_all,
};
use chrono::Utc;
use std::collections::{BTreeMap, HashMap, HashSet};

/// Validates a cleanup plan against all safety invariants before execution.
pub fn validate_plan(
    plan: &CleanupPlan,
    ctx: &ValidationContext,
) -> Result<(), Vec<PlanValidationError>> {
    let mut errors = Vec::new();

    if plan.items.is_empty() {
        errors.push(PlanValidationError::EmptyPlan);
        return Err(errors);
    }

    let protected_set: HashSet<&str> = ctx.protected_app_ids.iter().map(|s| s.as_str()).collect();
    let pinned_set: HashSet<&str> = ctx.pinned_app_ids.iter().map(|s| s.as_str()).collect();

    // Track how many items in each duplicate group the plan attempts to remove
    let mut planned_dup_removals: HashMap<&str, HashSet<String>> = HashMap::new();

    for item in &plan.items {
        if item.risk == RiskLevel::Protected {
            errors.push(PlanValidationError::ProtectedItem {
                id: item.id.clone(),
                reason: "Item is marked Protected".to_string(),
            });
        }

        if let Some(app_id) = &item.app_id {
            if item.action == PlanActionKind::UninstallApp {
                if protected_set.contains(app_id.as_str()) {
                    errors.push(PlanValidationError::ProtectedItem {
                        id: item.id.clone(),
                        reason: format!("Protected system/runtime app: {}", app_id),
                    });
                }
                if pinned_set.contains(app_id.as_str()) {
                    errors.push(PlanValidationError::ProtectedItem {
                        id: item.id.clone(),
                        reason: format!("Pinned app cannot be uninstalled: {}", app_id),
                    });
                }
            }
        }

        match item.action {
            PlanActionKind::TrashFile
            | PlanActionKind::DeletePermanentAfterConfirm
            | PlanActionKind::CleanAppCache => {
                let Some(path) = &item.path else {
                    errors.push(PlanValidationError::MalformedItem {
                        id: item.id.clone(),
                        reason: "File cleanup action requires a path".to_string(),
                    });
                    continue;
                };

                if is_protected_personal_or_system_path(path) {
                    errors.push(PlanValidationError::ProtectedItem {
                        id: item.id.clone(),
                        reason: format!("Protected path: {}", path.display()),
                    });
                }

                if !ctx.protected_folders.is_empty()
                    && (is_path_within_roots(path, &ctx.protected_folders)
                        || ctx
                            .protected_folders
                            .iter()
                            .any(|pf| is_path_within_roots(pf, std::slice::from_ref(path))))
                {
                    errors.push(PlanValidationError::ProtectedItem {
                        id: item.id.clone(),
                        reason: format!(
                            "Nằm trong hoặc chứa thư mục đang được bảo vệ: {}",
                            path.display()
                        ),
                    });
                }

                let roots = if ctx.approved_roots.is_empty() {
                    &plan.approved_roots
                } else {
                    &ctx.approved_roots
                };

                if !is_path_within_roots(path, roots) {
                    errors.push(PlanValidationError::OutOfScopePath {
                        path: path.display().to_string(),
                    });
                }
            }
            PlanActionKind::UninstallApp => {
                if item.app_id.is_none() {
                    errors.push(PlanValidationError::MalformedItem {
                        id: item.id.clone(),
                        reason: "UninstallApp action requires app_id".to_string(),
                    });
                }
            }
        }

        if let Some(group_id) = &item.duplicate_group_id {
            let key = item
                .path
                .as_ref()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|| item.id.clone());
            planned_dup_removals
                .entry(group_id.as_str())
                .or_default()
                .insert(key);
        }
    }

    // Ensure at least one copy remains for every duplicate group referenced
    for group in &ctx.duplicate_groups {
        if let Some(removed_paths) = planned_dup_removals.get(group.group_id.as_str()) {
            let total_copies = group.files.len();
            if total_copies > 0 && removed_paths.len() >= total_copies {
                errors.push(PlanValidationError::DuplicateLastCopyRemoval {
                    group_id: group.group_id.clone(),
                });
            }
        }
    }

    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

/// Summarizes a plan before execution: estimates by drive, splits Trash vs Uninstall,
/// counts interactive/admin apps, unknown sizes, and items hidden by current UI filters.
pub fn summarize_plan(plan: &CleanupPlan) -> PlanPreviewSummary {
    let mut by_drive: BTreeMap<String, DriveEstimate> = BTreeMap::new();
    let mut total_trash_bytes = 0u64;
    let mut total_uninstall_bytes = 0u64;
    let mut interactive_app_count = 0usize;
    let mut admin_app_count = 0usize;
    let mut unknown_size_count = 0usize;
    let mut hidden_by_filter_count = 0usize;

    for item in &plan.items {
        let drive = by_drive
            .entry(item.drive_id.clone())
            .or_insert_with(|| DriveEstimate {
                drive_id: item.drive_id.clone(),
                trash_bytes: 0,
                permanent_or_uninstall_bytes: 0,
                total_estimated_bytes: 0,
                unknown_size_count: 0,
            });

        if !item.is_size_known {
            drive.unknown_size_count += 1;
            unknown_size_count += 1;
        }

        if item.recoverability == Recoverability::Trash {
            drive.trash_bytes = drive.trash_bytes.saturating_add(item.size_bytes);
            total_trash_bytes = total_trash_bytes.saturating_add(item.size_bytes);
        } else {
            drive.permanent_or_uninstall_bytes = drive
                .permanent_or_uninstall_bytes
                .saturating_add(item.size_bytes);
            total_uninstall_bytes = total_uninstall_bytes.saturating_add(item.size_bytes);
        }

        drive.total_estimated_bytes = drive
            .trash_bytes
            .saturating_add(drive.permanent_or_uninstall_bytes);

        if item.needs_interaction {
            interactive_app_count += 1;
        }
        if item.needs_admin {
            admin_app_count += 1;
        }
        if item.hidden_by_filter {
            hidden_by_filter_count += 1;
        }
    }

    PlanPreviewSummary {
        drive_estimates: by_drive.into_values().collect(),
        total_trash_bytes,
        total_uninstall_bytes,
        interactive_app_count,
        admin_app_count,
        unknown_size_count,
        hidden_by_filter_count,
        trash_note: "Các mục chuyển vào Thùng rác có thể khôi phục; dung lượng thực tế chỉ giải phóng hoàn toàn khi làm trống Thùng rác.".to_string(),
        uninstall_note: "Các mục xóa vĩnh viễn hoặc gỡ ứng dụng không thể hoàn tác qua Clean; dung lượng ổ đĩa sẽ được giải phóng ngay.".to_string(),
    }
}

/// Builds a "Free Up X GB" plan prioritizing Low-risk items with the fewest user decisions,
/// never picking Protected items, cloud-only items, or the last remaining copy of a duplicate group.
pub fn build_free_up_plan(
    target_bytes: u64,
    candidates: &[FileEntry],
    duplicate_groups: &[DuplicateGroup],
    include_review: bool,
) -> FreeUpSuggestion {
    build_unified_free_up_plan(target_bytes, candidates, duplicate_groups, &[], include_review)
}

/// 4-tier unified Free Up X GB planner:
/// Tier 1: Low-risk Temporary, BrowserCache, SystemLog files
/// Tier 2: Byte-verified Duplicates (never last copy) & Dormant Developer Caches (!is_active_project)
/// Tier 3: Installed App Cache/Logs only (without uninstalling the app)
/// Tier 4 (when include_review == true): Review files + Unused Large Apps (>= 90 days unused, excluding protected/pinned/running)
pub fn build_unified_free_up_plan(
    target_bytes: u64,
    candidates: &[FileEntry],
    duplicate_groups: &[DuplicateGroup],
    apps: &[InstalledApp],
    include_review: bool,
) -> FreeUpSuggestion {
    let mut allowed_group_keeps: HashMap<&str, usize> = HashMap::new();
    for g in duplicate_groups {
        allowed_group_keeps.insert(g.group_id.as_str(), g.files.len().saturating_sub(1));
    }

    let eligible_files: Vec<&FileEntry> = candidates
        .iter()
        .filter(|f| {
            if f.risk == RiskLevel::Protected
                || f.is_cloud_only
                || f.is_kept_copy
                || f.is_hardlink_secondary
            {
                return false;
            }
            if f.risk == RiskLevel::Review && !include_review {
                return false;
            }
            if f.recoverability == Recoverability::ManualOnly {
                return false;
            }
            f.size_bytes > 0
        })
        .collect();

    let tier_of_file = |f: &FileEntry| -> u8 {
        if f.risk == RiskLevel::Low
            && matches!(
                f.category,
                FileCategory::Temporary | FileCategory::BrowserCache | FileCategory::SystemLog
            )
        {
            1
        } else if f.risk == RiskLevel::Low
            && (f.category == FileCategory::Duplicate
                || (f.category == FileCategory::DeveloperCache && !f.is_active_project))
        {
            2
        } else {
            4
        }
    };

    let mut tier12: Vec<&FileEntry> = eligible_files
        .iter()
        .copied()
        .filter(|f| tier_of_file(f) <= 2)
        .collect();
    tier12.sort_by(|a, b| {
        tier_of_file(a)
            .cmp(&tier_of_file(b))
            .then_with(|| b.size_bytes.cmp(&a.size_bytes))
    });

    let mut tier4_files: Vec<&FileEntry> = eligible_files
        .iter()
        .copied()
        .filter(|f| tier_of_file(f) > 2)
        .collect();
    tier4_files.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));

    let mut selected = Vec::new();
    let mut selected_ids = Vec::new();
    let mut suggested_app_cache_ids = Vec::new();
    let mut suggested_app_ids = Vec::new();
    let mut suggested_apps = Vec::new();
    let mut tiers_used: Vec<String> = Vec::new();
    let mut accumulated = 0u64;
    let mut group_taken: HashMap<String, usize> = HashMap::new();

    // Tier 1 & Tier 2
    for entry in tier12 {
        if accumulated >= target_bytes && target_bytes > 0 {
            break;
        }
        let label = if tier_of_file(entry) == 1 {
            "Tier 1: File tạm & Cache"
        } else {
            "Tier 2: Bản trùng & Build ngủ đông"
        };
        try_push_free_up_file(
            entry,
            label,
            &allowed_group_keeps,
            &mut group_taken,
            &mut accumulated,
            &mut selected_ids,
            &mut selected,
            &mut tiers_used,
        );
    }

    // Tier 3: Large App Caches/Logs only (never uninstalls app)
    if (accumulated < target_bytes || target_bytes == 0) && !apps.is_empty() {
        let mut cache_apps: Vec<&InstalledApp> = apps
            .iter()
            .filter(|a| !a.is_system_or_protected && a.footprint.cache_bytes + a.footprint.logs_bytes > 0)
            .collect();
        cache_apps.sort_by(|a, b| {
            (b.footprint.cache_bytes + b.footprint.logs_bytes)
                .cmp(&(a.footprint.cache_bytes + a.footprint.logs_bytes))
        });

        for app in cache_apps {
            if accumulated >= target_bytes && target_bytes > 0 {
                break;
            }
            let bytes = app.footprint.cache_bytes + app.footprint.logs_bytes;
            accumulated = accumulated.saturating_add(bytes);
            suggested_app_cache_ids.push(app.id.clone());
            suggested_apps.push(FreeUpAppSuggestion {
                app_id: app.id.clone(),
                name: format!("{} (Cache & Logs)", app.name),
                bytes,
                action_kind: "cache_only".to_string(),
                reason: "Chỉ dọn Cache/Logs của ứng dụng, giữ nguyên phần mềm và dữ liệu cá nhân".to_string(),
            });
            let label = "Tier 3: Cache ứng dụng";
            if !tiers_used.iter().any(|t| t == label) {
                tiers_used.push(label.to_string());
            }
        }
    }

    // Tier 4: Review files + Unused apps (>= 90 days) when include_review is enabled
    if include_review && (accumulated < target_bytes || target_bytes == 0) {
        for entry in tier4_files {
            if accumulated >= target_bytes && target_bytes > 0 {
                break;
            }
            try_push_free_up_file(
                entry,
                "Tier 4: File cần xem xét & App ít dùng",
                &allowed_group_keeps,
                &mut group_taken,
                &mut accumulated,
                &mut selected_ids,
                &mut selected,
                &mut tiers_used,
            );
        }

        let now = Utc::now();
        let mut unused_apps: Vec<&InstalledApp> = apps
            .iter()
            .filter(|a| {
                is_selectable_in_select_all(a)
                    && !a.is_running
                    && a.size_bytes > 0
                    && a.last_used_at
                        .is_some_and(|lu| (now - lu).num_days() >= 90)
            })
            .collect();
        unused_apps.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));

        for app in unused_apps {
            if accumulated >= target_bytes && target_bytes > 0 {
                break;
            }
            let add_bytes = app.size_bytes;
            accumulated = accumulated.saturating_add(add_bytes);
            suggested_app_ids.push(app.id.clone());
            suggested_apps.push(FreeUpAppSuggestion {
                app_id: app.id.clone(),
                name: app.name.clone(),
                bytes: add_bytes,
                action_kind: "uninstall_unused".to_string(),
                reason: "Ứng dụng nặng không sử dụng ≥ 90 ngày".to_string(),
            });
            let label = "Tier 4: File cần xem xét & App ít dùng";
            if !tiers_used.iter().any(|t| t == label) {
                tiers_used.push(label.to_string());
            }
        }
    }

    let shortfall_bytes = target_bytes.saturating_sub(accumulated);
    let decision_count = selected_ids.len() + suggested_app_cache_ids.len() + suggested_app_ids.len();

    FreeUpSuggestion {
        target_bytes,
        decision_count,
        selected_item_ids: selected_ids,
        suggested_app_cache_ids,
        suggested_app_ids,
        suggested_apps,
        tiers_used,
        estimated_reclaimable_bytes: accumulated,
        shortfall_bytes,
        items: selected,
    }
}

#[allow(clippy::too_many_arguments)]
fn try_push_free_up_file(
    entry: &FileEntry,
    tier_label: &str,
    allowed_group_keeps: &HashMap<&str, usize>,
    group_taken: &mut HashMap<String, usize>,
    accumulated: &mut u64,
    selected_ids: &mut Vec<String>,
    selected: &mut Vec<FileEntry>,
    tiers_used: &mut Vec<String>,
) -> bool {
    if let Some(gid) = entry.duplicate_group_id.as_deref() {
        let max_removable = allowed_group_keeps.get(gid).copied().unwrap_or(0);
        let already = group_taken.get(gid).copied().unwrap_or(0);
        if already >= max_removable {
            return false;
        }
        group_taken.insert(gid.to_string(), already + 1);
    }
    *accumulated = accumulated.saturating_add(entry.size_bytes);
    selected_ids.push(entry.id.clone());
    selected.push(entry.clone());
    if !tiers_used.iter().any(|t| t == tier_label) {
        tiers_used.push(tier_label.to_string());
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AppComponentKind, Evidence, FileCategory, InstalledApp, PlanItem, UninstallerKind};
    use crate::protection::{classify_app_protection, classify_leftover_component, is_selectable_in_select_all};
    use chrono::Utc;
    use std::path::{Path, PathBuf};

    fn make_file(id: &str, path: &str, size: u64, risk: RiskLevel, group: Option<&str>, kept: bool) -> FileEntry {
        FileEntry {
            id: id.to_string(),
            path: PathBuf::from(path),
            drive_id: "Macintosh HD".to_string(),
            size_bytes: size,
            modified_at: None,
            category: if group.is_some() { FileCategory::Duplicate } else { FileCategory::Temporary },
            risk,
            recoverability: Recoverability::Trash,
            reason: "test".to_string(),
            evidence: vec![],
            is_hardlink_secondary: false,
            inode_key: None,
            is_cloud_only: false,
            selected_by_default: !kept && risk == RiskLevel::Low,
            duplicate_group_id: group.map(|s| s.to_string()),
            is_kept_copy: kept,
            project_name: None,
            image_width: None,
            image_height: None,
            project_last_active_days: None,
            is_active_project: false,
            last_used_at: None,
        }
    }

    #[test]
    fn blocks_last_copy_duplicate_removal() {
        let f1 = make_file("1", "/tmp/scan/a.bin", 1000, RiskLevel::Low, Some("g1"), false);
        let f2 = make_file("2", "/tmp/scan/b.bin", 1000, RiskLevel::Low, Some("g1"), false);
        let group = DuplicateGroup {
            group_id: "g1".to_string(),
            blake3_hash: "abc".to_string(),
            byte_verified: true,
            size_bytes: 1000,
            files: vec![f1.clone(), f2.clone()],
        };

        let plan = CleanupPlan {
            plan_id: "p1".to_string(),
            created_at: Utc::now(),
            approved_roots: vec![PathBuf::from("/tmp/scan")],
            items: vec![
                PlanItem {
                    id: "1".to_string(),
                    action: PlanActionKind::TrashFile,
                    display_name: "a.bin".to_string(),
                    path: Some(PathBuf::from("/tmp/scan/a.bin")),
                    drive_id: "disk".to_string(),
                    size_bytes: 1000,
                    is_size_known: true,
                    risk: RiskLevel::Low,
                    recoverability: Recoverability::Trash,
                    reason: "dup".to_string(),
                    duplicate_group_id: Some("g1".to_string()),
                    app_id: None,
                    expected_modified_at: None,
                    expected_blake3: None,
                    needs_interaction: false,
                    needs_admin: false,
                    hidden_by_filter: false,
                },
                PlanItem {
                    id: "2".to_string(),
                    action: PlanActionKind::TrashFile,
                    display_name: "b.bin".to_string(),
                    path: Some(PathBuf::from("/tmp/scan/b.bin")),
                    drive_id: "disk".to_string(),
                    size_bytes: 1000,
                    is_size_known: true,
                    risk: RiskLevel::Low,
                    recoverability: Recoverability::Trash,
                    reason: "dup".to_string(),
                    duplicate_group_id: Some("g1".to_string()),
                    app_id: None,
                    expected_modified_at: None,
                    expected_blake3: None,
                    needs_interaction: false,
                    needs_admin: false,
                    hidden_by_filter: false,
                },
            ],
        };

        let ctx = ValidationContext {
            approved_roots: vec![PathBuf::from("/tmp/scan")],
            duplicate_groups: vec![group],
            protected_app_ids: vec![],
            pinned_app_ids: vec![],
            protected_folders: vec![],
        };

        let errs = validate_plan(&plan, &ctx).unwrap_err();
        assert!(errs.iter().any(|e| matches!(e, PlanValidationError::DuplicateLastCopyRemoval { .. })));
    }

    #[test]
    fn blocks_out_of_scope_and_traversal_paths() {
        let plan = CleanupPlan {
            plan_id: "p2".to_string(),
            created_at: Utc::now(),
            approved_roots: vec![PathBuf::from("/Users/test/Downloads")],
            items: vec![PlanItem {
                id: "1".to_string(),
                action: PlanActionKind::TrashFile,
                display_name: "secret".to_string(),
                path: Some(PathBuf::from("/Users/test/Downloads/../Documents/secret.txt")),
                drive_id: "disk".to_string(),
                size_bytes: 500,
                is_size_known: true,
                risk: RiskLevel::Low,
                recoverability: Recoverability::Trash,
                reason: "test".to_string(),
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
            approved_roots: vec![PathBuf::from("/Users/test/Downloads")],
            duplicate_groups: vec![],
            protected_app_ids: vec![],
            pinned_app_ids: vec![],
            protected_folders: vec![],
        };
        let errs = validate_plan(&plan, &ctx).unwrap_err();
        assert!(errs.iter().any(|e| matches!(e, PlanValidationError::OutOfScopePath { .. })));
    }

    #[test]
    fn free_up_x_gb_prioritizes_low_risk_largest_and_reports_shortfall() {
        let f_small_low = make_file("1", "/tmp/a", 200, RiskLevel::Low, None, false);
        let f_big_low = make_file("2", "/tmp/b", 800, RiskLevel::Low, None, false);
        let f_big_review = make_file("3", "/tmp/c", 5000, RiskLevel::Review, None, false);
        let f_prot = make_file("4", "/tmp/d", 9000, RiskLevel::Protected, None, false);

        let suggestion = build_free_up_plan(
            1500,
            &[f_small_low, f_big_low, f_big_review, f_prot],
            &[],
            false,
        );
        assert_eq!(suggestion.estimated_reclaimable_bytes, 1000);
        assert_eq!(suggestion.shortfall_bytes, 500);
        assert_eq!(suggestion.selected_item_ids, vec!["2", "1"]);
    }

    #[test]
    fn protection_excludes_system_drivers_and_pinned_from_select_all() {
        let (prot, _) = classify_app_protection(
            "Microsoft Visual C++ 2022 Redistributable",
            "Microsoft Corporation",
            Path::new("C:\\Program Files\\VC"),
        );
        assert!(prot);

        let app = InstalledApp {
            id: "app1".to_string(),
            name: "Pinned Tool".to_string(),
            publisher: "Acme".to_string(),
            version: "1.0".to_string(),
            install_date: None,
            last_used_at: None,
            size_bytes: 100,
            is_size_known: true,
            bundle_or_package_id: None,
            install_location: PathBuf::from("/Applications/Pinned.app"),
            drive_id: "disk".to_string(),
            uninstaller_kind: UninstallerKind::MacAppBundle,
            uninstaller_command: None,
            needs_interaction: false,
            needs_admin: false,
            has_background_services: false,
            is_system_or_protected: false,
            protection_reason: None,
            is_pinned: true,
            is_running: false,
            source_kind: crate::models::AppSourceKind::Standard,
            footprint: crate::models::AppFootprint {
                app_bytes: 100,
                cache_bytes: 0,
                logs_bytes: 0,
                user_data_bytes: 0,
                total_bytes: 100,
                components: vec![],
            },
        };
        assert!(!is_selectable_in_select_all(&app));
    }

    #[test]
    fn leftover_never_auto_selects_user_data_or_name_only_matches() {
        let (risk, auto) = classify_leftover_component(
            AppComponentKind::UserData,
            Path::new("/Users/test/Library/Application Support/MyApp"),
            &[Evidence {
                kind: "bundle_id".to_string(),
                detail: "com.acme.myapp".to_string(),
                confidence_score: 95,
            }],
        );
        assert_eq!(risk, RiskLevel::Protected);
        assert!(!auto);

        let (risk2, auto2) = classify_leftover_component(
            AppComponentKind::Cache,
            Path::new("/Users/test/Library/Caches/MyApp"),
            &[Evidence {
                kind: "name_match".to_string(),
                detail: "Matched folder name only".to_string(),
                confidence_score: 50,
            }],
        );
        assert_eq!(risk2, RiskLevel::Review);
        assert!(!auto2);
    }

    #[test]
    fn unified_free_up_follows_4_tiers_and_skips_active_and_running_apps() {
        let mut active_dev = make_file("dev_active", "/tmp/proj/target", 5000, RiskLevel::Low, None, false);
        active_dev.category = FileCategory::DeveloperCache;
        active_dev.is_active_project = true;

        let mut dormant_dev = make_file("dev_dormant", "/tmp/old/target", 400, RiskLevel::Low, None, false);
        dormant_dev.category = FileCategory::DeveloperCache;
        dormant_dev.is_active_project = false;

        let temp_file = make_file("temp1", "/tmp/a.tmp", 300, RiskLevel::Low, None, false);

        let unused_app = InstalledApp {
            id: "old.app".into(),
            name: "Old Heavy App".into(),
            publisher: "Acme".into(),
            version: "1.0".into(),
            install_date: None,
            last_used_at: Some(Utc::now() - chrono::Duration::days(120)),
            size_bytes: 2000,
            is_size_known: true,
            bundle_or_package_id: Some("old.app".into()),
            install_location: PathBuf::from("/Applications/Old.app"),
            drive_id: "Macintosh HD".into(),
            uninstaller_kind: UninstallerKind::MacAppBundle,
            uninstaller_command: None,
            needs_interaction: false,
            needs_admin: false,
            has_background_services: false,
            is_system_or_protected: false,
            protection_reason: None,
            is_pinned: false,
            is_running: false,
            source_kind: crate::models::AppSourceKind::Standard,
            footprint: crate::models::AppFootprint {
                app_bytes: 2000,
                cache_bytes: 500,
                logs_bytes: 0,
                user_data_bytes: 0,
                total_bytes: 2500,
                components: vec![],
            },
        };

        let mut running_app = unused_app.clone();
        running_app.id = "running.app".into();
        running_app.name = "Running App".into();
        running_app.is_running = true;

        let sug_safe = build_unified_free_up_plan(
            1500,
            &[active_dev.clone(), dormant_dev.clone(), temp_file.clone()],
            &[],
            &[unused_app.clone(), running_app.clone()],
            false,
        );
        // Must pick Tier 1 (300) + Tier 2 dormant (400) + Tier 3 caches (500 + 500) -> 1700, skipping active_dev and NOT uninstalling
        assert!(sug_safe.selected_item_ids.contains(&"temp1".to_string()));
        assert!(sug_safe.selected_item_ids.contains(&"dev_dormant".to_string()));
        assert!(!sug_safe.selected_item_ids.contains(&"dev_active".to_string()));
        assert!(sug_safe.suggested_app_ids.is_empty());
        assert_eq!(sug_safe.suggested_app_cache_ids.len(), 2);

        let sug_review = build_unified_free_up_plan(
            4000,
            &[temp_file, dormant_dev],
            &[],
            &[unused_app, running_app],
            true,
        );
        // Tier 4 must include unused_app, NEVER running_app!
        assert_eq!(sug_review.suggested_app_ids, vec!["old.app".to_string()]);
    }

    #[test]
    fn blocks_apple_photos_library_paths() {
        let plan = CleanupPlan {
            plan_id: "p-photos".to_string(),
            created_at: Utc::now(),
            approved_roots: vec![PathBuf::from("/Users/test/Pictures")],
            items: vec![
                PlanItem {
                    id: "ph1".to_string(),
                    action: PlanActionKind::TrashFile,
                    display_name: "IMG_0001.HEIC".to_string(),
                    path: Some(PathBuf::from(
                        "/Users/test/Pictures/Photos Library.photoslibrary/originals/0/IMG_0001.HEIC",
                    )),
                    drive_id: "Macintosh HD".to_string(),
                    size_bytes: 2_000_000,
                    is_size_known: true,
                    risk: RiskLevel::Review,
                    recoverability: Recoverability::Trash,
                    reason: "test".to_string(),
                    duplicate_group_id: None,
                    app_id: None,
                    expected_modified_at: None,
                    expected_blake3: None,
                    needs_interaction: false,
                    needs_admin: false,
                    hidden_by_filter: false,
                },
                PlanItem {
                    id: "ph2".to_string(),
                    action: PlanActionKind::TrashFile,
                    display_name: "IMG_0002.JPG".to_string(),
                    path: Some(PathBuf::from(
                        "/Users/test/Pictures/Family.photoslibrary/originals/A/IMG_0002.JPG",
                    )),
                    drive_id: "Macintosh HD".to_string(),
                    size_bytes: 1_500_000,
                    is_size_known: true,
                    risk: RiskLevel::Review,
                    recoverability: Recoverability::Trash,
                    reason: "test".to_string(),
                    duplicate_group_id: None,
                    app_id: None,
                    expected_modified_at: None,
                    expected_blake3: None,
                    needs_interaction: false,
                    needs_admin: false,
                    hidden_by_filter: false,
                },
            ],
        };
        let ctx = ValidationContext {
            approved_roots: vec![PathBuf::from("/Users/test/Pictures")],
            duplicate_groups: vec![],
            protected_app_ids: vec![],
            pinned_app_ids: vec![],
            protected_folders: vec![],
        };
        let errs = validate_plan(&plan, &ctx).unwrap_err();
        let protected_count = errs
            .iter()
            .filter(|e| matches!(e, PlanValidationError::ProtectedItem { .. }))
            .count();
        assert_eq!(protected_count, 2);
    }

    #[test]
    fn blocks_protected_folders_and_their_parents() {
        let plan = CleanupPlan {
            plan_id: "p-prot-folders".to_string(),
            created_at: Utc::now(),
            approved_roots: vec![PathBuf::from("/Users/test/Desktop")],
            items: vec![
                PlanItem {
                    id: "child-in-prot".to_string(),
                    action: PlanActionKind::TrashFile,
                    display_name: "clip.mp4".to_string(),
                    path: Some(PathBuf::from("/Users/test/Desktop/WorkProject/clip.mp4")),
                    drive_id: "Macintosh HD".to_string(),
                    size_bytes: 1_000_000,
                    is_size_known: true,
                    risk: RiskLevel::Review,
                    recoverability: Recoverability::Trash,
                    reason: "test".to_string(),
                    duplicate_group_id: None,
                    app_id: None,
                    expected_modified_at: None,
                    expected_blake3: None,
                    needs_interaction: false,
                    needs_admin: false,
                    hidden_by_filter: false,
                },
                PlanItem {
                    id: "parent-of-prot".to_string(),
                    action: PlanActionKind::TrashFile,
                    display_name: "Desktop".to_string(),
                    path: Some(PathBuf::from("/Users/test/Desktop")),
                    drive_id: "Macintosh HD".to_string(),
                    size_bytes: 2_000_000,
                    is_size_known: true,
                    risk: RiskLevel::Review,
                    recoverability: Recoverability::Trash,
                    reason: "test".to_string(),
                    duplicate_group_id: None,
                    app_id: None,
                    expected_modified_at: None,
                    expected_blake3: None,
                    needs_interaction: false,
                    needs_admin: false,
                    hidden_by_filter: false,
                },
            ],
        };
        let ctx = ValidationContext {
            approved_roots: vec![PathBuf::from("/Users/test/Desktop")],
            duplicate_groups: vec![],
            protected_app_ids: vec![],
            pinned_app_ids: vec![],
            protected_folders: vec![PathBuf::from("/Users/test/Desktop/WorkProject")],
        };
        let errs = validate_plan(&plan, &ctx).unwrap_err();
        let protected_count = errs
            .iter()
            .filter(|e| matches!(e, PlanValidationError::ProtectedItem { .. }))
            .count();
        assert_eq!(protected_count, 2);
    }
}

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum PlatformKind {
    Windows,
    MacOS,
    Android,
    Ios,
    Linux,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum FeatureSupport {
    Supported,
    Limited,
    Unsupported,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlatformCapabilities {
    pub platform: PlatformKind,
    pub large_files: FeatureSupport,
    pub duplicate_files: FeatureSupport,
    pub system_and_app_cache: FeatureSupport,
    pub batch_app_selection: FeatureSupport,
    pub unattended_uninstall: FeatureSupport,
    pub leftover_scan: FeatureSupport,
    pub similar_photos: FeatureSupport,
    pub full_disk_analysis: FeatureSupport,
    pub supports_trash: bool,
    pub limits_summary: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriveInfo {
    pub id: String,
    pub name: String,
    pub mount_point: PathBuf,
    pub total_bytes: u64,
    pub free_bytes: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum RiskLevel {
    Low,
    Review,
    Protected,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Recoverability {
    Trash,
    Permanent,
    UninstallIrreversible,
    ManualOnly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum FileCategory {
    Temporary,
    Duplicate,
    LargeFile,
    Download,
    AppLeftover,
    BrowserCache,
    SystemLog,
    OldInstaller,
    SimilarPhoto,
    DeveloperCache,
    Photo,
    Screenshot,
    ScreenRecording,
    LargeVideo,
    LargeAudio,
    PdfDocument,
    OfficeWord,
    OfficeSpreadsheet,
    OfficePresentation,
    Archive,
    DesignFile,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct InodeKey {
    pub device_id: u64,
    pub inode: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Evidence {
    pub kind: String,
    pub detail: String,
    pub confidence_score: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileEntry {
    pub id: String,
    pub path: PathBuf,
    pub drive_id: String,
    pub size_bytes: u64,
    pub modified_at: Option<DateTime<Utc>>,
    pub category: FileCategory,
    pub risk: RiskLevel,
    pub recoverability: Recoverability,
    pub reason: String,
    pub evidence: Vec<Evidence>,
    pub is_hardlink_secondary: bool,
    pub inode_key: Option<InodeKey>,
    pub is_cloud_only: bool,
    pub selected_by_default: bool,
    pub duplicate_group_id: Option<String>,
    pub is_kept_copy: bool,
    pub project_name: Option<String>,
    #[serde(default)]
    pub image_width: Option<u32>,
    #[serde(default)]
    pub image_height: Option<u32>,
    #[serde(default)]
    pub project_last_active_days: Option<u64>,
    #[serde(default)]
    pub is_active_project: bool,
    #[serde(default)]
    pub last_used_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DuplicateGroup {
    pub group_id: String,
    pub blake3_hash: String,
    pub byte_verified: bool,
    pub size_bytes: u64,
    pub files: Vec<FileEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimilarPhotoGroup {
    pub group_id: String,
    pub similarity_score: f32,
    pub files: Vec<FileEntry>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum AppComponentKind {
    Binary,
    Cache,
    Logs,
    UserData,
    Config,
    SharedComponent,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppComponentEntry {
    pub id: String,
    pub path: PathBuf,
    pub kind: AppComponentKind,
    pub size_bytes: u64,
    pub risk: RiskLevel,
    pub recoverability: Recoverability,
    pub evidence: Vec<Evidence>,
    pub selected_by_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppFootprint {
    pub app_bytes: u64,
    pub cache_bytes: u64,
    pub logs_bytes: u64,
    pub user_data_bytes: u64,
    pub total_bytes: u64,
    pub components: Vec<AppComponentEntry>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum UninstallerKind {
    WinGet,
    PublisherUninstaller,
    Msi,
    MacAppBundle,
    MacBundledUninstaller,
    HomebrewCask,
    Steam,
    AndroidPackageInstaller,
    Unsupported,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum AppSourceKind {
    #[default]
    Standard,
    HomebrewCask,
    SteamGame,
    MicrosoftStore,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstalledApp {
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub version: String,
    pub install_date: Option<DateTime<Utc>>,
    pub last_used_at: Option<DateTime<Utc>>,
    pub size_bytes: u64,
    pub is_size_known: bool,
    pub bundle_or_package_id: Option<String>,
    pub install_location: PathBuf,
    pub drive_id: String,
    pub uninstaller_kind: UninstallerKind,
    pub uninstaller_command: Option<String>,
    pub needs_interaction: bool,
    pub needs_admin: bool,
    pub has_background_services: bool,
    pub is_system_or_protected: bool,
    pub protection_reason: Option<String>,
    pub is_pinned: bool,
    #[serde(default)]
    pub is_running: bool,
    #[serde(default)]
    pub source_kind: AppSourceKind,
    pub footprint: AppFootprint,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum PlanActionKind {
    TrashFile,
    DeletePermanentAfterConfirm,
    UninstallApp,
    CleanAppCache,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanItem {
    pub id: String,
    pub action: PlanActionKind,
    pub display_name: String,
    pub path: Option<PathBuf>,
    pub drive_id: String,
    pub size_bytes: u64,
    pub is_size_known: bool,
    pub risk: RiskLevel,
    pub recoverability: Recoverability,
    pub reason: String,
    pub duplicate_group_id: Option<String>,
    pub app_id: Option<String>,
    pub expected_modified_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub expected_blake3: Option<String>,
    pub needs_interaction: bool,
    pub needs_admin: bool,
    pub hidden_by_filter: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CleanupPlan {
    pub plan_id: String,
    pub created_at: DateTime<Utc>,
    pub approved_roots: Vec<PathBuf>,
    pub items: Vec<PlanItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ValidationContext {
    pub approved_roots: Vec<PathBuf>,
    pub duplicate_groups: Vec<DuplicateGroup>,
    pub protected_app_ids: Vec<String>,
    pub pinned_app_ids: Vec<String>,
    #[serde(default)]
    pub protected_folders: Vec<PathBuf>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, thiserror::Error)]
pub enum PlanValidationError {
    #[error("Cleanup plan contains no items")]
    EmptyPlan,
    #[error("Protected item cannot be cleaned: {id} ({reason})")]
    ProtectedItem { id: String, reason: String },
    #[error("Path outside approved scan roots: {path}")]
    OutOfScopePath { path: String },
    #[error("Cannot remove all copies of duplicate group {group_id}; at least one copy must remain")]
    DuplicateLastCopyRemoval { group_id: String },
    #[error("Malformed plan item {id}: {reason}")]
    MalformedItem { id: String, reason: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriveEstimate {
    pub drive_id: String,
    pub trash_bytes: u64,
    pub permanent_or_uninstall_bytes: u64,
    pub total_estimated_bytes: u64,
    pub unknown_size_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanPreviewSummary {
    pub drive_estimates: Vec<DriveEstimate>,
    pub total_trash_bytes: u64,
    pub total_uninstall_bytes: u64,
    pub interactive_app_count: usize,
    pub admin_app_count: usize,
    pub unknown_size_count: usize,
    pub hidden_by_filter_count: usize,
    pub trash_note: String,
    pub uninstall_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FreeUpAppSuggestion {
    pub app_id: String,
    pub name: String,
    pub bytes: u64,
    pub action_kind: String, // "cache_only" | "uninstall_unused"
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FreeUpSuggestion {
    pub target_bytes: u64,
    pub selected_item_ids: Vec<String>,
    #[serde(default)]
    pub suggested_app_cache_ids: Vec<String>,
    #[serde(default)]
    pub suggested_app_ids: Vec<String>,
    #[serde(default)]
    pub suggested_apps: Vec<FreeUpAppSuggestion>,
    #[serde(default)]
    pub tiers_used: Vec<String>,
    pub estimated_reclaimable_bytes: u64,
    pub shortfall_bytes: u64,
    pub decision_count: usize,
    pub items: Vec<FileEntry>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum QueueItemStatus {
    Pending,
    Running,
    WaitingConfirmation,
    VerifiedSuccess,
    Denied,
    Skipped,
    Failed,
    PendingReboot,
    Undetermined,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobItemRecord {
    pub id: String,
    pub run_id: String,
    pub item_type: PlanActionKind,
    pub target_id: String,
    pub display_name: String,
    pub path: Option<PathBuf>,
    #[serde(default)]
    pub trashed_path: Option<PathBuf>,
    pub drive_id: String,
    pub size_bytes: u64,
    pub status: QueueItemStatus,
    pub error_message: Option<String>,
    pub recoverable: Recoverability,
    #[serde(default)]
    pub expected_modified_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub expected_blake3: Option<String>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriveSpaceDelta {
    pub drive_id: String,
    pub before_free_bytes: u64,
    pub after_free_bytes: u64,
    pub reclaimed_bytes: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CleanupRunStatus {
    Running,
    Completed,
    Stopped,
    CompletedWithWarnings,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CleanupJobRecord {
    pub run_id: String,
    pub started_at: DateTime<Utc>,
    pub finished_at: Option<DateTime<Utc>>,
    pub status: CleanupRunStatus,
    pub drives_before: Vec<DriveInfo>,
    pub drives_after: Vec<DriveInfo>,
    pub drive_deltas: Vec<DriveSpaceDelta>,
    pub items: Vec<JobItemRecord>,
    pub disclaimer: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FolderSizeNode {
    pub path: PathBuf,
    pub name: String,
    pub size_bytes: u64,
    pub file_count: u64,
    pub children: Vec<FolderSizeNode>,
    #[serde(default)]
    pub type_breakdown: Vec<CategoryBreakdown>,
    #[serde(default)]
    pub is_code_project: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CategoryBreakdown {
    pub category: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanSnapshot {
    pub id: String,
    pub created_at: DateTime<Utc>,
    /// Every root included in this scan. Empty means the persisted scope is unknown.
    #[serde(default)]
    pub root_paths: Vec<PathBuf>,
    pub folder_sizes: Vec<(PathBuf, u64)>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FolderGrowthDelta {
    pub path: PathBuf,
    pub previous_bytes: u64,
    pub current_bytes: u64,
    pub delta_bytes: i64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FolderGrowthStatus {
    Available,
    InsufficientHistory,
    ScopeChanged,
    ScopeUnknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FolderGrowthResult {
    pub status: FolderGrowthStatus,
    pub deltas: Vec<FolderGrowthDelta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub language: String,
    pub theme: String,
    pub scan_roots: Vec<PathBuf>,
    pub large_file_threshold_mb: u64,
    pub download_old_days: u64,
    pub storage_alert_threshold_percent: u8,
    pub storage_monitor_enabled: bool,
    #[serde(default)]
    pub protected_folders: Vec<PathBuf>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            language: "vi".to_string(),
            theme: "light".to_string(),
            scan_roots: Vec::new(),
            large_file_threshold_mb: 100,
            download_old_days: 30,
            storage_alert_threshold_percent: 85,
            storage_monitor_enabled: true,
            protected_folders: Vec::new(),
        }
    }
}

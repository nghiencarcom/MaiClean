export type PlatformKind = "Windows" | "MacOS" | "Android" | "Ios" | "Linux";
export type FeatureSupport = "Supported" | "Limited" | "Unsupported";
export type RiskLevel = "Low" | "Review" | "Protected";
export type Recoverability =
  | "Trash"
  | "Permanent"
  | "UninstallIrreversible"
  | "ManualOnly";

export type FileCategory =
  | "Temporary"
  | "Duplicate"
  | "LargeFile"
  | "Download"
  | "AppLeftover"
  | "BrowserCache"
  | "SystemLog"
  | "OldInstaller"
  | "SimilarPhoto"
  | "DeveloperCache"
  | "Photo"
  | "Screenshot"
  | "ScreenRecording"
  | "LargeVideo"
  | "LargeAudio"
  | "PdfDocument"
  | "OfficeWord"
  | "OfficeSpreadsheet"
  | "OfficePresentation"
  | "Archive"
  | "DesignFile";

export interface DocumentSummary {
  total_count: number;
  total_bytes: number;
  pdf_count: number;
  pdf_bytes: number;
  word_count: number;
  word_bytes: number;
  spreadsheet_count: number;
  spreadsheet_bytes: number;
  presentation_count: number;
  presentation_bytes: number;
  archive_count: number;
  archive_bytes: number;
  design_count: number;
  design_bytes: number;
  extracted_archive_count: number;
  extracted_archive_bytes: number;
  attachment_count: number;
  attachment_bytes: number;
  unused_30d_count: number;
  unused_30d_bytes: number;
  unused_90d_count: number;
  unused_90d_bytes: number;
  unused_180d_count: number;
  unused_180d_bytes: number;
  unused_365d_count: number;
  unused_365d_bytes: number;
}

export interface MediaSummary {
  total_count: number;
  total_bytes: number;
  photo_count?: number;
  photo_bytes?: number;
  screenshot_count: number;
  screenshot_bytes: number;
  screen_recording_count: number;
  screen_recording_bytes: number;
  video_count: number;
  video_bytes: number;
  audio_count: number;
  audio_bytes: number;
  unused_30d_count?: number;
  unused_30d_bytes?: number;
  unused_90d_count?: number;
  unused_90d_bytes?: number;
  unused_180d_count?: number;
  unused_180d_bytes?: number;
  unused_365d_count?: number;
  unused_365d_bytes?: number;
}

export interface Evidence {
  kind: string;
  detail: string;
  confidence_score: number;
}

export interface FileEntry {
  id: string;
  path: string;
  drive_id: string;
  size_bytes: number;
  modified_at: string | null;
  category: FileCategory;
  risk: RiskLevel;
  recoverability: Recoverability;
  reason: string;
  evidence: Evidence[];
  is_hardlink_secondary: boolean;
  is_cloud_only: boolean;
  selected_by_default: boolean;
  duplicate_group_id: string | null;
  is_kept_copy: boolean;
  project_name: string | null;
  image_width?: number | null;
  image_height?: number | null;
  project_last_active_days?: number | null;
  is_active_project?: boolean;
  last_used_at?: string | null;
}

export interface DuplicateGroup {
  group_id: string;
  blake3_hash: string;
  byte_verified: boolean;
  size_bytes: number;
  files: FileEntry[];
}

export interface SimilarPhotoGroup {
  group_id: string;
  similarity_score: number;
  files: FileEntry[];
}

export type AppComponentKind =
  | "Binary"
  | "Cache"
  | "Logs"
  | "UserData"
  | "Config"
  | "SharedComponent";

export interface AppComponentEntry {
  id: string;
  path: string;
  kind: AppComponentKind;
  size_bytes: number;
  risk: RiskLevel;
  recoverability: Recoverability;
  evidence: Evidence[];
  selected_by_default: boolean;
}

export interface AppFootprint {
  app_bytes: number;
  cache_bytes: number;
  logs_bytes: number;
  user_data_bytes: number;
  total_bytes: number;
  components: AppComponentEntry[];
}

export interface InstalledApp {
  id: string;
  name: string;
  publisher: string;
  version: string;
  install_date: string | null;
  last_used_at: string | null;
  size_bytes: number;
  is_size_known: boolean;
  bundle_or_package_id: string | null;
  install_location: string;
  drive_id: string;
  uninstaller_kind: string;
  needs_interaction: boolean;
  needs_admin: boolean;
  has_background_services: boolean;
  is_system_or_protected: boolean;
  protection_reason: string | null;
  is_pinned: boolean;
  is_running?: boolean;
  source_kind?: "Standard" | "HomebrewCask" | "SteamGame" | "MicrosoftStore";
  footprint: AppFootprint;
}

export interface LeftoverDto {
  app_name_guess: string;
  bundle_or_package_id: string | null;
  component: AppComponentEntry;
}

export interface DriveInfo {
  id: string;
  name: string;
  mount_point: string;
  total_bytes: number;
  free_bytes: number;
}

export interface PlatformCapabilities {
  platform: PlatformKind;
  large_files: FeatureSupport;
  duplicate_files: FeatureSupport;
  system_and_app_cache: FeatureSupport;
  batch_app_selection: FeatureSupport;
  unattended_uninstall: FeatureSupport;
  leftover_scan: FeatureSupport;
  similar_photos: FeatureSupport;
  full_disk_analysis: FeatureSupport;
  supports_trash: boolean;
  limits_summary: string[];
}

export interface PlatformInfoResponse {
  capabilities: PlatformCapabilities;
  drives: DriveInfo[];
  default_scan_roots: string[];
  trash_size_bytes: number;
  has_full_disk_access: boolean;
}

export interface FolderSizeNode {
  path: string;
  name: string;
  size_bytes: number;
  file_count: number;
  children: FolderSizeNode[];
  type_breakdown?: CategoryBreakdown[];
  is_code_project?: boolean;
}

export interface FolderContentItem {
  path: string;
  name: string;
  is_dir: boolean;
  size_bytes: number;
  file_count: number;
  modified_at: string | null;
  category_label: string;
  is_protected: boolean;
  is_code_project?: boolean;
}

export interface FolderContentsResponse {
  folder_path: string;
  items: FolderContentItem[];
  total_items: number;
  total_bytes: number;
}

export interface CategoryBreakdown {
  category: string;
  size_bytes: number;
}

export interface ScanSnapshot {
  id: string;
  created_at: string;
  root_paths: string[];
  folder_sizes: [string, number][];
}

export interface FolderGrowthDelta {
  path: string;
  previous_bytes: number;
  current_bytes: number;
  delta_bytes: number;
}

export type FolderGrowthStatus =
  | "available"
  | "insufficient_history"
  | "scope_changed"
  | "scope_unknown";

export interface FolderGrowthResult {
  status: FolderGrowthStatus;
  deltas: FolderGrowthDelta[];
}

export interface ScanOutput {
  scan_id: string;
  roots: string[];
  cancelled: boolean;
  files_scanned: number;
  skipped_unreadable: number;
  skipped_symlinks_out_of_scope: number;
  skipped_cloud_only: number;
  hardlink_aliases: number;
  smart_clean_files: FileEntry[];
  duplicate_groups: DuplicateGroup[];
  similar_photo_groups: SimilarPhotoGroup[];
  developer_artifacts: FileEntry[];
  media_items?: FileEntry[];
  media_summary?: MediaSummary;
  document_items?: FileEntry[];
  document_summary?: DocumentSummary;
  hidden_space_hogs?: FileEntry[];
  time_machine_snapshots?: string[];
  folder_trees: FolderSizeNode[];
  category_breakdown: CategoryBreakdown[];
  total_disk_used_bytes?: number;
  total_scanned_bytes?: number;
  unscanned_system_bytes?: number;
  trash_bytes_at_scan?: number;
  scanned_at?: string | null;
  snapshot: ScanSnapshot;
}

export interface AppCacheInfo {
  db_bytes: number;
  wal_bytes: number;
  thumbs_bytes: number;
  thumbs_count: number;
  scan_cache_bytes: number;
}

export interface EmptyTrashResult {
  removed_count: number;
  freed_bytes: number;
}

export interface ScanProgress {
  phase: string;
  files_scanned: number;
  current_path: string;
}

export type PlanActionKind =
  | "TrashFile"
  | "DeletePermanentAfterConfirm"
  | "UninstallApp"
  | "CleanAppCache";

export interface PlanItem {
  id: string;
  action: PlanActionKind;
  display_name: string;
  path: string | null;
  trashed_path?: string | null;
  drive_id: string;
  size_bytes: number;
  is_size_known: boolean;
  risk: RiskLevel;
  recoverability: Recoverability;
  reason: string;
  duplicate_group_id: string | null;
  app_id: string | null;
  expected_modified_at: string | null;
  expected_blake3?: string | null;
  needs_interaction: boolean;
  needs_admin: boolean;
  hidden_by_filter: boolean;
}

export interface CleanupPlan {
  plan_id: string;
  created_at: string;
  approved_roots: string[];
  items: PlanItem[];
}

export interface DriveEstimate {
  drive_id: string;
  trash_bytes: number;
  permanent_or_uninstall_bytes: number;
  total_estimated_bytes: number;
  unknown_size_count: number;
}

export interface PlanPreviewSummary {
  drive_estimates: DriveEstimate[];
  total_trash_bytes: number;
  total_uninstall_bytes: number;
  interactive_app_count: number;
  admin_app_count: number;
  unknown_size_count: number;
  hidden_by_filter_count: number;
  trash_note: string;
  uninstall_note: string;
}

export interface FreeUpAppSuggestion {
  app_id: string;
  name: string;
  bytes: number;
  action_kind: "cache_only" | "uninstall_unused" | string;
  reason: string;
}

export interface FreeUpSuggestion {
  target_bytes: number;
  selected_item_ids: string[];
  suggested_app_cache_ids?: string[];
  suggested_app_ids?: string[];
  suggested_apps?: FreeUpAppSuggestion[];
  tiers_used?: string[];
  estimated_reclaimable_bytes: number;
  shortfall_bytes: number;
  decision_count: number;
  items: FileEntry[];
}

export type QueueItemStatus =
  | "Pending"
  | "Running"
  | "WaitingConfirmation"
  | "VerifiedSuccess"
  | "Denied"
  | "Skipped"
  | "Failed"
  | "PendingReboot"
  | "Undetermined";

export interface JobItemRecord {
  id: string;
  run_id: string;
  item_type: PlanActionKind;
  target_id: string;
  display_name: string;
  path: string | null;
  trashed_path?: string | null;
  drive_id: string;
  size_bytes: number;
  status: QueueItemStatus;
  error_message: string | null;
  recoverable: Recoverability;
  expected_modified_at?: string | null;
  expected_blake3?: string | null;
  updated_at: string;
}

export interface DriveSpaceDelta {
  drive_id: string;
  before_free_bytes: number;
  after_free_bytes: number;
  reclaimed_bytes: number;
}

export type CleanupRunStatus =
  | "Running"
  | "Completed"
  | "Stopped"
  | "CompletedWithWarnings"
  | "Failed";

export interface CleanupJobRecord {
  run_id: string;
  started_at: string;
  finished_at: string | null;
  status: CleanupRunStatus;
  drives_before: DriveInfo[];
  drives_after: DriveInfo[];
  drive_deltas: DriveSpaceDelta[];
  items: JobItemRecord[];
  disclaimer: string;
}

export interface JobProgressEvent {
  run_id: string;
  item_id: string;
  display_name: string;
  status: QueueItemStatus;
  error_message: string | null;
  completed_count: number;
  total_count: number;
}

export type LanguageCode = "vi" | "en" | "es" | "fr" | "de" | "pt-BR" | "zh-CN" | "ja";

export interface AppSettings {
  language: LanguageCode;
  theme: "dark" | "light";
  scan_roots: string[];
  large_file_threshold_mb: number;
  download_old_days: number;
  storage_alert_threshold_percent: number;
  storage_monitor_enabled: boolean;
  protected_folders?: string[];
}

export interface AppUpdateStatus {
  mode: string;
  has_update: boolean;
  current_version: string;
  latest_version: string | null;
  notes: string | null;
  note: string;
  download_url: string | null;
  checked_at: string;
}

export interface AppUpdateApplyResult {
  mode: string;
  updated: boolean;
  summary: string;
}

export interface ArchiveInspectEntry {
  name: string;
  size_bytes: number;
  compressed_bytes: number;
  is_dir: boolean;
}

export interface ArchiveInspectResult {
  path: string;
  total_entries: number;
  total_uncompressed_bytes: number;
  entries: ArchiveInspectEntry[];
  truncated: boolean;
}

export interface FilePreviewResult {
  path: string;
  kind: "image" | "video" | "text" | "archive" | "unsupported";
  size_bytes: number;
  modified_at: string | null;
  data_url: string | null;
  text_content: string | null;
  text_truncated: boolean;
  image_width: number | null;
  image_height: number | null;
  note: string | null;
}

export interface StartupItem {
  id: string;
  label: string;
  program: string | null;
  plist_path: string;
  scope: "UserAgent" | "GlobalAgent" | "GlobalDaemon" | string;
  enabled: boolean;
  run_at_load: boolean;
  is_orphaned: boolean;
  is_apple_system: boolean;
  can_toggle: boolean;
  reason: string;
}

export type NavTab =
  | "overview"
  | "smart_clean"
  | "media"
  | "documents"
  | "duplicates"
  | "large_files"
  | "space"
  | "uninstaller"
  | "leftovers"
  | "developer"
  | "startup"
  | "history"
  | "settings";

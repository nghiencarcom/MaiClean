import type {
  AppCacheInfo,
  AppSettings,
  AppUpdateApplyResult,
  AppUpdateStatus,
  ArchiveInspectResult,
  CleanupJobRecord,
  CleanupPlan,
  EmptyTrashResult,
  FilePreviewResult,
  FolderContentItem,
  FolderContentsResponse,
  FolderGrowthResult,
  FreeUpSuggestion,
  InstalledApp,
  JobProgressEvent,
  LeftoverDto,
  PlanPreviewSummary,
  PlatformInfoResponse,
  ScanOutput,
  ScanProgress,
  StartupItem,
} from "../types/clean";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

// Browser-preview / test fallback state (only used when running outside Tauri)
let previewSettings: AppSettings = {
  language: "vi",
  theme: "light",
  scan_roots: ["/Users/demo/Downloads", "/Users/demo/Library/Caches"],
  large_file_threshold_mb: 100,
  download_old_days: 30,
  storage_alert_threshold_percent: 85,
  storage_monitor_enabled: true,
  protected_folders: [],
};

let previewHistory: CleanupJobRecord[] = [];

const SAMPLE_SCAN: ScanOutput = {
  scan_id: "preview-scan-1",
  roots: ["/Users/demo/Downloads", "/Users/demo/Library/Caches"],
  cancelled: false,
  files_scanned: 4820,
  skipped_unreadable: 2,
  skipped_symlinks_out_of_scope: 1,
  skipped_cloud_only: 4,
  hardlink_aliases: 3,
  smart_clean_files: [
    {
      id: "sc-1",
      path: "/Users/demo/Library/Caches/com.google.Chrome/Cache/data_0",
      drive_id: "Macintosh HD",
      size_bytes: 2_576_980_377,
      modified_at: "2026-12-01T10:00:00Z",
      category: "BrowserCache",
      risk: "Low",
      recoverability: "Trash",
      reason: "Cache trình duyệt có thể tự tạo lại khi mở trang web",
      evidence: [{ kind: "browser_cache_dir", detail: "Chrome Cache", confidence_score: 95 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: true,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
    },
    {
      id: "sc-2",
      path: "/Users/demo/Downloads/installer-2025.dmg",
      drive_id: "Macintosh HD",
      size_bytes: 3_435_973_836,
      modified_at: "2025-11-10T10:00:00Z",
      category: "OldInstaller",
      risk: "Review",
      recoverability: "Trash",
      reason: "Gói cài đặt (.dmg) — xem xét trước khi dọn",
      evidence: [{ kind: "installer_extension", detail: ".dmg", confidence_score: 75 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
    },
    {
      id: "sc-3",
      path: "/Users/demo/Downloads/raw-archive-4k.mov",
      drive_id: "Macintosh HD",
      size_bytes: 6_442_450_944,
      modified_at: "2026-08-15T10:00:00Z",
      category: "LargeFile",
      risk: "Review",
      recoverability: "Trash",
      reason: "File dung lượng lớn — chỉ là gợi ý, không mặc nhiên là rác",
      evidence: [{ kind: "size_threshold", detail: "> 100 MB", confidence_score: 70 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
    },
  ],
  duplicate_groups: [
    {
      group_id: "dup-1",
      blake3_hash: "8f3b21c49a7e00112233445566778899",
      byte_verified: true,
      size_bytes: 1_932_735_283,
      files: [
        {
          id: "dup-1-a",
          path: "/Users/demo/Downloads/dataset-v1.zip",
          drive_id: "Macintosh HD",
          size_bytes: 1_932_735_283,
          modified_at: "2026-10-01T10:00:00Z",
          category: "Duplicate",
          risk: "Low",
          recoverability: "Trash",
          reason: "Bản gốc được giữ lại (đã kiểm tra từng byte)",
          evidence: [{ kind: "byte_verified_blake3", detail: "100% match", confidence_score: 100 }],
          is_hardlink_secondary: false,
          is_cloud_only: false,
          selected_by_default: false,
          duplicate_group_id: "dup-1",
          is_kept_copy: true,
          project_name: null,
        },
        {
          id: "dup-1-b",
          path: "/Users/demo/Desktop/dataset-v1 (1).zip",
          drive_id: "Macintosh HD",
          size_bytes: 1_932_735_283,
          modified_at: "2026-10-02T10:00:00Z",
          category: "Duplicate",
          risk: "Low",
          recoverability: "Trash",
          reason: "Trùng khớp 100% nội dung (BLAKE3 + so sánh từng byte)",
          evidence: [{ kind: "byte_verified_blake3", detail: "100% match", confidence_score: 100 }],
          is_hardlink_secondary: false,
          is_cloud_only: false,
          selected_by_default: true,
          duplicate_group_id: "dup-1",
          is_kept_copy: false,
          project_name: null,
        },
      ],
    },
  ],
  similar_photo_groups: [
    {
      group_id: "sim-1",
      similarity_score: 95.3,
      files: [
        {
          id: "sim-1-a",
          path: "/Users/demo/Pictures/IMG_1024.jpg",
          drive_id: "Macintosh HD",
          size_bytes: 4_800_000,
          modified_at: "2026-11-01T10:00:00Z",
          category: "SimilarPhoto",
          risk: "Review",
          recoverability: "ManualOnly",
          reason: "Ảnh tương tự — luôn chọn thủ công",
          evidence: [{ kind: "perceptual_dhash", detail: "Hamming distance 3", confidence_score: 85 }],
          is_hardlink_secondary: false,
          is_cloud_only: false,
          selected_by_default: false,
          duplicate_group_id: null,
          is_kept_copy: false,
          project_name: null,
          image_width: 4032,
          image_height: 3024,
        },
        {
          id: "sim-1-b",
          path: "/Users/demo/Pictures/IMG_1025.jpg",
          drive_id: "Macintosh HD",
          size_bytes: 4_500_000,
          modified_at: "2026-11-01T10:00:02Z",
          category: "SimilarPhoto",
          risk: "Review",
          recoverability: "ManualOnly",
          reason: "Ảnh tương tự — luôn chọn thủ công",
          evidence: [{ kind: "perceptual_dhash", detail: "Hamming distance 3", confidence_score: 85 }],
          is_hardlink_secondary: false,
          is_cloud_only: false,
          selected_by_default: false,
          duplicate_group_id: null,
          is_kept_copy: false,
          project_name: null,
          image_width: 4032,
          image_height: 3024,
        },
      ],
    },
  ],
  developer_artifacts: [
    {
      id: "dev-1",
      path: "/Users/demo/Projects/clean-web/node_modules",
      drive_id: "Macintosh HD",
      size_bytes: 1_288_490_188,
      modified_at: null,
      category: "DeveloperCache",
      risk: "Low",
      recoverability: "Trash",
      reason: "node_modules (npm/pnpm/yarn) — dữ liệu build/cache có thể tạo lại, tách biệt khỏi mã nguồn & .env",
      evidence: [{ kind: "developer_artifact", detail: "node_modules", confidence_score: 95 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: "clean-web",
      project_last_active_days: 45,
      is_active_project: false,
    },
    {
      id: "dev-2",
      path: "/Users/demo/Projects/rust-engine/target",
      drive_id: "Macintosh HD",
      size_bytes: 3_221_225_472,
      modified_at: null,
      category: "DeveloperCache",
      risk: "Review",
      recoverability: "Trash",
      reason: "Rust Cargo target — dự án đang hoạt động (sửa cách đây 2 ngày), cân nhắc trước khi xóa build",
      evidence: [{ kind: "developer_artifact", detail: "Cargo target", confidence_score: 95 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: "rust-engine",
      project_last_active_days: 2,
      is_active_project: true,
    },
    {
      id: "dev-ai-1",
      path: "/Users/demo/.ollama/models",
      drive_id: "Macintosh HD",
      size_bytes: 8_589_934_592,
      modified_at: null,
      category: "DeveloperCache",
      risk: "Review",
      recoverability: "Trash",
      reason: "Ollama Local LLM Models — mô hình / cache AI cục bộ dung lượng lớn (tải lại sẽ tốn băng thông)",
      evidence: [{ kind: "local_ai_cache", detail: "Ollama Local LLM Models", confidence_score: 95 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: "Ollama AI",
      project_last_active_days: null,
      is_active_project: false,
    },
  ],
  media_items: [
    {
      id: "med-photo-old",
      path: "/Users/demo/Pictures/trip-2025-archive.jpg",
      drive_id: "Macintosh HD",
      size_bytes: 4_250_000,
      modified_at: "2025-11-10T08:00:00Z",
      last_used_at: "2025-11-10T08:00:00Z",
      category: "Photo",
      risk: "Review",
      recoverability: "Trash",
      reason: "Ảnh ngoài thư viện hệ thống — 402 ngày chưa sử dụng (kiểm tra trước khi chuyển vào Thùng rác)",
      evidence: [{ kind: "user_photo", detail: "402 days unused", confidence_score: 85 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
      image_width: 4032,
      image_height: 3024,
    },
    {
      id: "med-photo-new",
      path: "/Users/demo/Pictures/avatar-recent.png",
      drive_id: "Macintosh HD",
      size_bytes: 280_000,
      modified_at: new Date().toISOString(),
      last_used_at: new Date().toISOString(),
      category: "Photo",
      risk: "Review",
      recoverability: "Trash",
      reason: "Ảnh ngoài thư viện hệ thống — kiểm tra trước khi chuyển vào Thùng rác",
      evidence: [{ kind: "user_photo", detail: "Recent photo", confidence_score: 85 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
      image_width: 1024,
      image_height: 1024,
    },
    {
      id: "med-shot-old",
      path: "/Users/demo/Desktop/Screenshot 2026-10-15 at 14.22.10.png",
      drive_id: "Macintosh HD",
      size_bytes: 3_840_000,
      modified_at: "2026-10-15T07:22:10Z",
      last_used_at: "2026-10-15T07:22:10Z",
      category: "Screenshot",
      risk: "Review",
      recoverability: "Trash",
      reason: "Ảnh chụp màn hình — 63 ngày chưa sử dụng (kiểm tra trước khi chuyển vào Thùng rác)",
      evidence: [{ kind: "screenshot_filename", detail: "Screenshot", confidence_score: 85 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
      image_width: 2560,
      image_height: 1440,
    },
    {
      id: "med-shot-new",
      path: "/Users/demo/Desktop/Ảnh chụp màn hình 2026-12-16 lúc 09.10.00.png",
      drive_id: "Macintosh HD",
      size_bytes: 1_920_000,
      modified_at: new Date().toISOString(),
      last_used_at: new Date().toISOString(),
      category: "Screenshot",
      risk: "Review",
      recoverability: "Trash",
      reason: "Ảnh chụp màn hình — kiểm tra trước khi chuyển vào Thùng rác",
      evidence: [{ kind: "screenshot_filename", detail: "Ảnh chụp màn hình", confidence_score: 85 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
      image_width: 1920,
      image_height: 1080,
    },
    {
      id: "med-rec-1",
      path: "/Users/demo/Desktop/Screen Recording 2026-11-20 at 16.05.00.mov",
      drive_id: "Macintosh HD",
      size_bytes: 127_400_000,
      modified_at: "2026-11-20T09:05:00Z",
      last_used_at: "2026-11-20T09:05:00Z",
      category: "ScreenRecording",
      risk: "Review",
      recoverability: "Trash",
      reason: "Video quay màn hình — kiểm tra trước khi chuyển vào Thùng rác",
      evidence: [{ kind: "screen_recording_filename", detail: "Screen Recording", confidence_score: 85 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
    },
    {
      id: "med-vid-1",
      path: "/Users/demo/Movies/product-demo-4k.mp4",
      drive_id: "Macintosh HD",
      size_bytes: 640_000_000,
      modified_at: "2026-08-10T10:00:00Z",
      last_used_at: "2026-08-10T10:00:00Z",
      category: "LargeVideo",
      risk: "Review",
      recoverability: "Trash",
      reason: "Video — 129 ngày chưa sử dụng (kiểm tra trước khi chuyển vào Thùng rác)",
      evidence: [{ kind: "user_video", detail: "129 days unused", confidence_score: 85 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
    },
    {
      id: "med-aud-1",
      path: "/Users/demo/Downloads/podcast-raw-master.wav",
      drive_id: "Macintosh HD",
      size_bytes: 48_000_000,
      modified_at: "2026-10-05T10:00:00Z",
      last_used_at: "2026-10-05T10:00:00Z",
      category: "LargeAudio",
      risk: "Review",
      recoverability: "Trash",
      reason: "File âm thanh — 73 ngày chưa sử dụng (kiểm tra trước khi chuyển vào Thùng rác)",
      evidence: [{ kind: "user_audio", detail: "73 days unused", confidence_score: 85 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
    },
  ],
  media_summary: {
    total_count: 7,
    total_bytes: 825_690_000,
    photo_count: 2,
    photo_bytes: 4_530_000,
    screenshot_count: 2,
    screenshot_bytes: 5_760_000,
    screen_recording_count: 1,
    screen_recording_bytes: 127_400_000,
    video_count: 1,
    video_bytes: 640_000_000,
    audio_count: 1,
    audio_bytes: 48_000_000,
    unused_30d_count: 4,
    unused_30d_bytes: 696_090_000,
    unused_90d_count: 2,
    unused_90d_bytes: 644_250_000,
    unused_180d_count: 1,
    unused_180d_bytes: 4_250_000,
    unused_365d_count: 1,
    unused_365d_bytes: 4_250_000,
  },
  document_items: [
    {
      id: "doc-pdf-1",
      path: "/Users/demo/Documents/bao-cao-tai-chinh-2025.pdf",
      drive_id: "Macintosh HD",
      size_bytes: 18_500_000,
      modified_at: "2025-11-01T09:00:00Z",
      last_used_at: "2025-11-01T09:00:00Z",
      category: "PdfDocument",
      risk: "Review",
      recoverability: "Trash",
      reason: "Tài liệu PDF / Ebook — 411 ngày chưa mở",
      evidence: [{ kind: "office_pdf", detail: "PDF", confidence_score: 85 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
    },
    {
      id: "doc-word-zalo",
      path: "/Users/demo/Documents/Zalo Received Files/hop-dong-mau.docx",
      drive_id: "Macintosh HD",
      size_bytes: 4_200_000,
      modified_at: new Date().toISOString(),
      last_used_at: new Date().toISOString(),
      category: "OfficeWord",
      risk: "Review",
      recoverability: "Trash",
      reason: "Tài liệu văn bản — Nguồn: Zalo",
      evidence: [
        { kind: "office_word", detail: "DOCX", confidence_score: 85 },
        { kind: "chat_mail_attachment", detail: "Zalo", confidence_score: 85 },
      ],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
    },
    {
      id: "doc-sheet-1",
      path: "/Users/demo/Downloads/du-lieu-ban-hang-2026.xlsx",
      drive_id: "Macintosh HD",
      size_bytes: 12_800_000,
      modified_at: "2026-08-01T08:00:00Z",
      last_used_at: "2026-08-01T08:00:00Z",
      category: "OfficeSpreadsheet",
      risk: "Review",
      recoverability: "Trash",
      reason: "Bảng tính / Dữ liệu — Nguồn: Downloads · 138 ngày chưa mở",
      evidence: [
        { kind: "office_spreadsheet", detail: "XLSX", confidence_score: 85 },
        { kind: "chat_mail_attachment", detail: "Downloads", confidence_score: 85 },
      ],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
    },
    {
      id: "doc-slide-1",
      path: "/Users/demo/Desktop/pitch-deck-2026.pptx",
      drive_id: "Macintosh HD",
      size_bytes: 85_000_000,
      modified_at: "2026-09-01T10:00:00Z",
      last_used_at: "2026-09-01T10:00:00Z",
      category: "OfficePresentation",
      risk: "Review",
      recoverability: "Trash",
      reason: "Bài thuyết trình — 107 ngày chưa mở",
      evidence: [{ kind: "office_presentation", detail: "PPTX", confidence_score: 85 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
    },
    {
      id: "doc-archive-extracted",
      path: "/Users/demo/Downloads/tai-lieu-du-an.zip",
      drive_id: "Macintosh HD",
      size_bytes: 145_000_000,
      modified_at: "2026-09-10T10:00:00Z",
      last_used_at: "2026-09-10T10:00:00Z",
      category: "Archive",
      risk: "Review",
      recoverability: "Trash",
      reason: "File nén / Lưu trữ — Đã có thư mục giải nén 'tai-lieu-du-an/' · Nguồn: Downloads",
      evidence: [
        { kind: "office_archive", detail: "ZIP", confidence_score: 85 },
        {
          kind: "extracted_archive",
          detail: "Đã có thư mục giải nén 'tai-lieu-du-an/' cùng vị trí",
          confidence_score: 90,
        },
        { kind: "chat_mail_attachment", detail: "Downloads", confidence_score: 85 },
      ],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
    },
    {
      id: "doc-design-1",
      path: "/Users/demo/Desktop/banner-tet-2026.psd",
      drive_id: "Macintosh HD",
      size_bytes: 210_000_000,
      modified_at: "2026-10-01T10:00:00Z",
      last_used_at: "2026-10-01T10:00:00Z",
      category: "DesignFile",
      risk: "Review",
      recoverability: "Trash",
      reason: "File thiết kế / Đồ họa — 77 ngày chưa mở",
      evidence: [{ kind: "office_design", detail: "PSD", confidence_score: 85 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: null,
    },
  ],
  document_summary: {
    total_count: 6,
    total_bytes: 475_500_000,
    pdf_count: 1,
    pdf_bytes: 18_500_000,
    word_count: 1,
    word_bytes: 4_200_000,
    spreadsheet_count: 1,
    spreadsheet_bytes: 12_800_000,
    presentation_count: 1,
    presentation_bytes: 85_000_000,
    archive_count: 1,
    archive_bytes: 145_000_000,
    design_count: 1,
    design_bytes: 210_000_000,
    extracted_archive_count: 1,
    extracted_archive_bytes: 145_000_000,
    attachment_count: 3,
    attachment_bytes: 162_000_000,
    unused_30d_count: 5,
    unused_30d_bytes: 471_300_000,
    unused_90d_count: 4,
    unused_90d_bytes: 261_300_000,
    unused_180d_count: 1,
    unused_180d_bytes: 18_500_000,
    unused_365d_count: 1,
    unused_365d_bytes: 18_500_000,
  },
  hidden_space_hogs: [
    {
      id: "hog-capcut",
      path: "/Users/demo/Movies/CapCut/User Data/Cache",
      drive_id: "Macintosh HD",
      size_bytes: 15_569_256_448,
      modified_at: "2026-12-10T10:00:00Z",
      category: "Temporary",
      risk: "Low",
      recoverability: "Trash",
      reason: "Cache render / proxy của CapCut — tự tạo lại khi mở dự án",
      evidence: [{ kind: "creative_media_cache", detail: "CapCut Media Cache", confidence_score: 95 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: "Dựng phim & Đồ họa",
    },
    {
      id: "hog-zalo",
      path: "/Users/demo/Library/Application Support/ZaloPC/Cache",
      drive_id: "Macintosh HD",
      size_bytes: 3_435_973_836,
      modified_at: "2026-12-12T10:00:00Z",
      category: "Temporary",
      risk: "Low",
      recoverability: "Trash",
      reason: "Cache đa phương tiện tạm của Zalo PC — có thể tạo lại",
      evidence: [{ kind: "chat_app_cache", detail: "Zalo PC Cache", confidence_score: 95 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: "Ứng dụng Chat",
    },
    {
      id: "hog-docker",
      path: "/Users/demo/Library/Containers/com.docker.docker/Data/vms",
      drive_id: "Macintosh HD",
      size_bytes: 45_097_156_608,
      modified_at: "2026-12-15T10:00:00Z",
      category: "Temporary",
      risk: "Protected",
      recoverability: "ManualOnly",
      reason: "Ảnh đĩa ảo Docker.raw (chỉ thống kê — dùng `docker system prune` hoặc mở Finder để quản lý)",
      evidence: [{ kind: "vm_container_disk", detail: "Docker Desktop Disk Image", confidence_score: 95 }],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: null,
      is_kept_copy: false,
      project_name: "Máy ảo & Container",
    },
  ],
  time_machine_snapshots: [
    "com.apple.TimeMachine.2026-12-16-220512.local",
    "com.apple.TimeMachine.2026-12-17-101500.local",
  ],
  folder_trees: [
    {
      path: "/Users/demo",
      name: "demo",
      size_bytes: 28_000_000_000,
      file_count: 4820,
      type_breakdown: [
        { category: "Video", size_bytes: 14_000_000_000 },
        { category: "Tài liệu", size_bytes: 8_300_000_000 },
        { category: "Cache", size_bytes: 5_700_000_000 },
      ],
      children: [
        {
          path: "/Users/demo/Downloads",
          name: "Downloads",
          size_bytes: 12_500_000_000,
          file_count: 412,
          type_breakdown: [
            { category: "Video", size_bytes: 6_442_450_944 },
            { category: "Ứng dụng", size_bytes: 3_435_973_836 },
          ],
          children: [],
        },
        {
          path: "/Users/demo/Projects",
          name: "Projects",
          size_bytes: 9_800_000_000,
          file_count: 3200,
          type_breakdown: [{ category: "Developer & Build", size_bytes: 4_500_000_000 }],
          children: [],
        },
        {
          path: "/Users/demo/Library/Caches",
          name: "Caches",
          size_bytes: 5_700_000_000,
          file_count: 1208,
          type_breakdown: [{ category: "Cache", size_bytes: 5_700_000_000 }],
          children: [],
        },
      ],
    },
  ],
  category_breakdown: [
    { category: "Ứng dụng", size_bytes: 128_000_000_000 },
    { category: "Video", size_bytes: 96_000_000_000 },
    { category: "Tài liệu văn phòng", size_bytes: 42_000_000_000 },
    { category: "File nén & Sao lưu", size_bytes: 22_000_000_000 },
    { category: "Hình ảnh", size_bytes: 48_000_000_000 },
    { category: "Cache & Nhật ký", size_bytes: 24_000_000_000 },
    { category: "Khác", size_bytes: 18_000_000_000 },
  ],
  snapshot: {
    id: "snap-1",
    created_at: "2026-12-16T00:00:00Z",
    root_paths: ["/Users/demo"],
    folder_sizes: [],
  },
};

export const cleanApi = {
  async getPlatformInfo(): Promise<PlatformInfoResponse> {
    if (isTauriRuntime()) return tauriInvoke("get_platform_info");
    return {
      capabilities: {
        platform: "MacOS",
        large_files: "Supported",
        duplicate_files: "Supported",
        system_and_app_cache: "Limited",
        batch_app_selection: "Supported",
        unattended_uninstall: "Limited",
        leftover_scan: "Supported",
        similar_photos: "Supported",
        full_disk_analysis: "Supported",
        supports_trash: true,
        limits_summary: [
          "Phân biệt ứng dụng độc lập (.app) với ứng dụng có dịch vụ nền.",
          "Ưu tiên trình gỡ đi kèm của nhà phát hành khi có.",
        ],
      },
      drives: [
        {
          id: "Macintosh HD",
          name: "Macintosh HD",
          mount_point: "/",
          total_bytes: 512 * 1024 * 1024 * 1024,
          free_bytes: 112 * 1024 * 1024 * 1024,
        },
      ],
      default_scan_roots: previewSettings.scan_roots,
      trash_size_bytes: 2_350_000_000,
      has_full_disk_access: true,
    };
  },

  async openFullDiskAccessSettings(): Promise<void> {
    if (isTauriRuntime()) return tauriInvoke("open_full_disk_access_settings");
  },

  async scanSystem(roots?: string[], includeSimilarPhotos = false): Promise<ScanOutput> {
    if (isTauriRuntime()) {
      return tauriInvoke("scan_system", { roots, includeSimilarPhotos });
    }
    return SAMPLE_SCAN;
  },

  async cancelScan(): Promise<void> {
    if (isTauriRuntime()) return tauriInvoke("cancel_scan");
  },

  async listInstalledApps(): Promise<InstalledApp[]> {
    if (isTauriRuntime()) return tauriInvoke("list_installed_apps");
    return [
      {
        id: "com.adobe.Photoshop",
        name: "Adobe Photoshop",
        publisher: "Adobe Inc.",
        version: "26.1",
        install_date: "2026-01-15T00:00:00Z",
        last_used_at: "2026-08-10T00:00:00Z",
        size_bytes: 4_509_715_660,
        is_size_known: true,
        bundle_or_package_id: "com.adobe.Photoshop",
        install_location: "/Applications/Adobe Photoshop.app",
        drive_id: "Macintosh HD",
        uninstaller_kind: "MacBundledUninstaller",
        needs_interaction: true,
        needs_admin: true,
        has_background_services: true,
        is_system_or_protected: false,
        protection_reason: null,
        is_pinned: false,
        is_running: false,
        source_kind: "Standard",
        footprint: {
          app_bytes: 2_100_000_000,
          cache_bytes: 1_800_000_000,
          logs_bytes: 120_000_000,
          user_data_bytes: 489_715_660,
          total_bytes: 4_509_715_660,
          components: [
            {
              id: "ps-cache",
              path: "/Users/demo/Library/Caches/com.adobe.Photoshop",
              kind: "Cache",
              size_bytes: 1_800_000_000,
              risk: "Low",
              recoverability: "Trash",
              evidence: [{ kind: "bundle_id", detail: "com.adobe.Photoshop", confidence_score: 95 }],
              selected_by_default: true,
            },
          ],
        },
      },
      {
        id: "com.google.Chrome",
        name: "Google Chrome",
        publisher: "Google LLC",
        version: "131.0",
        install_date: "2025-05-01T00:00:00Z",
        last_used_at: new Date().toISOString(),
        size_bytes: 1_288_490_188,
        is_size_known: true,
        bundle_or_package_id: "com.google.Chrome",
        install_location: "/Applications/Google Chrome.app",
        drive_id: "Macintosh HD",
        uninstaller_kind: "MacAppBundle",
        needs_interaction: false,
        needs_admin: false,
        has_background_services: false,
        is_system_or_protected: false,
        protection_reason: null,
        is_pinned: false,
        is_running: false,
        source_kind: "Standard",
        footprint: {
          app_bytes: 600_000_000,
          cache_bytes: 500_000_000,
          logs_bytes: 20_000_000,
          user_data_bytes: 168_490_188,
          total_bytes: 1_288_490_188,
          components: [],
        },
      },
      {
        id: "com.apple.Safari",
        name: "Safari",
        publisher: "Apple Inc.",
        version: "18.2",
        install_date: "2025-01-01T00:00:00Z",
        last_used_at: new Date().toISOString(),
        size_bytes: 320_000_000,
        is_size_known: true,
        bundle_or_package_id: "com.apple.Safari",
        install_location: "/System/Applications/Safari.app",
        drive_id: "Macintosh HD",
        uninstaller_kind: "Unsupported",
        needs_interaction: true,
        needs_admin: true,
        has_background_services: false,
        is_system_or_protected: true,
        protection_reason: "Ứng dụng hệ thống trong /System/Applications",
        is_pinned: false,
        footprint: {
          app_bytes: 320_000_000,
          cache_bytes: 0,
          logs_bytes: 0,
          user_data_bytes: 0,
          total_bytes: 320_000_000,
          components: [],
        },
      },
    ];
  },

  async togglePinApp(appId: string, name: string, pinned: boolean): Promise<void> {
    if (isTauriRuntime()) return tauriInvoke("toggle_pin_app", { appId, name, pinned });
  },

  async quitRunningApp(appId: string): Promise<boolean> {
    if (isTauriRuntime()) return tauriInvoke("quit_running_app", { appId });
    return true;
  },

  async revealInFileManager(path: string): Promise<void> {
    if (isTauriRuntime()) return tauriInvoke("reveal_in_file_manager", { path });
  },

  async readImageThumbnail(path: string): Promise<string | null> {
    if (isTauriRuntime()) {
      try {
        return await tauriInvoke<string>("read_image_thumbnail", { path });
      } catch {
        return null;
      }
    }
    return null;
  },

  async pickFolderDialog(): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    const { open } = await import("@tauri-apps/plugin-dialog");
    const res = await open({ directory: true, multiple: false });
    return typeof res === "string" ? res : null;
  },

  async scanPostUninstallLeftovers(
    uninstalledAppIds: string[],
    uninstalledNames: string[]
  ): Promise<LeftoverDto[]> {
    if (isTauriRuntime()) {
      return tauriInvoke("scan_post_uninstall_leftovers", {
        uninstalledAppIds,
        uninstalledNames,
      });
    }
    return [];
  },

  async restoreTrashedItem(path: string, trashedPath?: string | null): Promise<boolean> {
    if (isTauriRuntime()) {
      return tauriInvoke("restore_trashed_item", {
        path,
        trashedPath: trashedPath ?? null,
      });
    }
    return true;
  },

  async scanAppLeftovers(): Promise<LeftoverDto[]> {
    if (isTauriRuntime()) return tauriInvoke("scan_app_leftovers_cmd");
    return [
      {
        app_name_guess: "com.oldgame.studio",
        bundle_or_package_id: "com.oldgame.studio",
        component: {
          id: "left-1",
          path: "/Users/demo/Library/Caches/com.oldgame.studio",
          kind: "Cache",
          size_bytes: 640_000_000,
          risk: "Low",
          recoverability: "Trash",
          evidence: [
            {
              kind: "bundle_id",
              detail: "Thư mục khớp định danh gói 'com.oldgame.studio' nhưng không còn ứng dụng tương ứng",
              confidence_score: 88,
            },
          ],
          selected_by_default: true,
        },
      },
      {
        app_name_guess: "OldGameSaves",
        bundle_or_package_id: null,
        component: {
          id: "left-2",
          path: "/Users/demo/Library/Application Support/OldGameSaves",
          kind: "UserData",
          size_bytes: 120_000_000,
          risk: "Protected",
          recoverability: "Trash",
          evidence: [
            {
              kind: "name_match",
              detail: "Chỉ khớp tên thư mục, có thể chứa dữ liệu cá nhân/bản lưu game",
              confidence_score: 45,
            },
          ],
          selected_by_default: false,
        },
      },
    ];
  },

  async computeFreeUpPlan(targetBytes: number, includeReview: boolean): Promise<FreeUpSuggestion> {
    if (isTauriRuntime()) {
      return tauriInvoke("compute_free_up_plan", { targetBytes, includeReview });
    }
    const candidates = [
      ...SAMPLE_SCAN.smart_clean_files,
      ...SAMPLE_SCAN.duplicate_groups.flatMap((g) => g.files),
      ...SAMPLE_SCAN.developer_artifacts,
    ].filter((f) => {
      if (f.risk === "Protected" || f.is_kept_copy || f.is_cloud_only) return false;
      if (f.risk === "Review" && !includeReview) return false;
      return true;
    });
    candidates.sort((a, b) => {
      if (a.risk !== b.risk) return a.risk === "Low" ? -1 : 1;
      return b.size_bytes - a.size_bytes;
    });
    let acc = 0;
    const picked = [];
    for (const c of candidates) {
      if (acc >= targetBytes) break;
      acc += c.size_bytes;
      picked.push(c);
    }
    return {
      target_bytes: targetBytes,
      selected_item_ids: picked.map((p) => p.id),
      suggested_app_cache_ids: [],
      suggested_app_ids: [],
      suggested_apps: [],
      tiers_used: ["Tier 1: File tạm & Cache"],
      estimated_reclaimable_bytes: acc,
      shortfall_bytes: Math.max(0, targetBytes - acc),
      decision_count: picked.length,
      items: picked,
    };
  },

  async previewCleanupPlan(plan: CleanupPlan): Promise<PlanPreviewSummary> {
    if (isTauriRuntime()) return tauriInvoke("preview_cleanup_plan", { plan });
    let totalTrash = 0;
    let totalUninstall = 0;
    let interactive = 0;
    let admin = 0;
    let unknown = 0;
    let hidden = 0;
    for (const it of plan.items) {
      if (it.recoverability === "Trash") totalTrash += it.size_bytes;
      else totalUninstall += it.size_bytes;
      if (it.needs_interaction) interactive++;
      if (it.needs_admin) admin++;
      if (!it.is_size_known) unknown++;
      if (it.hidden_by_filter) hidden++;
    }
    return {
      drive_estimates: [
        {
          drive_id: "Macintosh HD",
          trash_bytes: totalTrash,
          permanent_or_uninstall_bytes: totalUninstall,
          total_estimated_bytes: totalTrash + totalUninstall,
          unknown_size_count: unknown,
        },
      ],
      total_trash_bytes: totalTrash,
      total_uninstall_bytes: totalUninstall,
      interactive_app_count: interactive,
      admin_app_count: admin,
      unknown_size_count: unknown,
      hidden_by_filter_count: hidden,
      trash_note:
        "Các mục chuyển vào Thùng rác có thể khôi phục; dung lượng thực tế chỉ giải phóng hoàn toàn khi làm trống Thùng rác.",
      uninstall_note:
        "Các mục xóa vĩnh viễn hoặc gỡ ứng dụng không thể hoàn tác qua Clean; dung lượng ổ đĩa sẽ được giải phóng ngay.",
    };
  },

  async emptyTrash(): Promise<EmptyTrashResult> {
    if (isTauriRuntime()) return tauriInvoke("empty_trash");
    return { removed_count: 12, freed_bytes: 512_000_000 };
  },

  async executeCleanupPlan(plan: CleanupPlan): Promise<CleanupJobRecord> {
    if (isTauriRuntime()) return tauriInvoke("execute_cleanup_plan", { plan });
    const rec: CleanupJobRecord = {
      run_id: `run-${Date.now()}`,
      started_at: new Date().toISOString(),
      finished_at: new Date().toISOString(),
      status: "Completed",
      drives_before: [],
      drives_after: [],
      drive_deltas: [
        {
          drive_id: "Macintosh HD",
          before_free_bytes: 112 * 1024 * 1024 * 1024,
          after_free_bytes:
            112 * 1024 * 1024 * 1024 +
            plan.items.reduce((acc, i) => acc + i.size_bytes, 0),
          reclaimed_bytes: plan.items.reduce((acc, i) => acc + i.size_bytes, 0),
        },
      ],
      items: plan.items.map((it) => ({
        id: it.id,
        run_id: "preview",
        item_type: it.action,
        target_id: it.app_id ?? it.id,
        display_name: it.display_name,
        path: it.path,
        drive_id: it.drive_id,
        size_bytes: it.size_bytes,
        status: "VerifiedSuccess",
        error_message: null,
        recoverable: it.recoverability,
        expected_modified_at: it.expected_modified_at,
        expected_blake3: it.expected_blake3 ?? null,
        updated_at: new Date().toISOString(),
      })),
      disclaimer:
        "Thay đổi dung lượng trống được đo theo từng ổ trước và sau khi dọn; các tác vụ khác trên máy hoặc việc làm trống Thùng rác cũng có thể làm thay đổi con số này.",
    };
    previewHistory = [rec, ...previewHistory];
    return rec;
  },

  async stopCleanupRun(): Promise<void> {
    if (isTauriRuntime()) return tauriInvoke("stop_cleanup_run");
  },

  async skipCurrentItem(): Promise<void> {
    if (isTauriRuntime()) return tauriInvoke("skip_current_item");
  },

  async resumeCleanupRun(runId: string): Promise<CleanupJobRecord> {
    if (isTauriRuntime()) return tauriInvoke("resume_cleanup_run", { runId });
    return previewHistory[0];
  },

  async getCleanupHistory(): Promise<CleanupJobRecord[]> {
    if (isTauriRuntime()) return tauriInvoke("get_cleanup_history");
    return previewHistory;
  },

  async clearCleanupHistory(): Promise<void> {
    if (isTauriRuntime()) return tauriInvoke("clear_cleanup_history");
    previewHistory = [];
  },

  async getFolderGrowth(): Promise<FolderGrowthResult> {
    if (isTauriRuntime()) return tauriInvoke("get_folder_growth");
    return {
      status: "available",
      deltas: [
        {
          path: "/Users/demo/Library/Caches",
          previous_bytes: 3_200_000_000,
          current_bytes: 5_700_000_000,
          delta_bytes: 2_500_000_000,
        },
      ],
    };
  },

  async listFolderContents(path: string): Promise<FolderContentsResponse> {
    if (isTauriRuntime()) return tauriInvoke("list_folder_contents", { path });
    const norm = path.replace(/[\\/]+$/, "");
    const prefix = `${norm}/`;
    const directMap = new Map<string, FolderContentItem>();
    const allFiles = [
      ...SAMPLE_SCAN.smart_clean_files,
      ...(SAMPLE_SCAN.media_items ?? []),
      ...SAMPLE_SCAN.developer_artifacts,
    ];
    for (const f of allFiles) {
      if (!f.path.startsWith(prefix)) continue;
      const rest = f.path.slice(prefix.length);
      if (!rest.includes("/")) {
        directMap.set(f.path, {
          path: f.path,
          name: rest,
          is_dir: false,
          size_bytes: f.size_bytes,
          file_count: 1,
          modified_at: f.modified_at,
          category_label: f.category,
          is_protected: f.risk === "Protected",
        });
      }
    }
    const items = Array.from(directMap.values()).sort((a, b) => b.size_bytes - a.size_bytes);
    return {
      folder_path: path,
      items,
      total_items: items.length,
      total_bytes: items.reduce((s, it) => s + it.size_bytes, 0),
    };
  },

  async getSettings(): Promise<AppSettings> {
    if (isTauriRuntime()) return tauriInvoke("get_settings");
    return previewSettings;
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    if (isTauriRuntime()) return tauriInvoke("save_settings", { settings });
    previewSettings = settings;
  },

  async getCachedScan(): Promise<ScanOutput | null> {
    if (isTauriRuntime()) return tauriInvoke("get_cached_scan");
    return null;
  },

  async getAppCacheInfo(): Promise<AppCacheInfo> {
    if (isTauriRuntime()) return tauriInvoke("get_app_cache_info");
    return {
      db_bytes: 0,
      wal_bytes: 0,
      thumbs_bytes: 0,
      thumbs_count: 0,
      scan_cache_bytes: 0,
    };
  },

  async clearAppThumbCache(): Promise<AppCacheInfo> {
    if (isTauriRuntime()) return tauriInvoke("clear_app_thumb_cache");
    return {
      db_bytes: 0,
      wal_bytes: 0,
      thumbs_bytes: 0,
      thumbs_count: 0,
      scan_cache_bytes: 0,
    };
  },

  async checkForUpdates(): Promise<AppUpdateStatus> {
    if (isTauriRuntime()) return tauriInvoke("check_for_updates");
    return {
      mode: "preview",
      has_update: false,
      current_version: "0.5.8",
      latest_version: null,
      notes: null,
      note: "Mai Clean v0.5.8 đang là bản mới nhất.",
      download_url: null,
      checked_at: new Date().toISOString(),
    };
  },

  async applyAppUpdate(): Promise<AppUpdateApplyResult> {
    if (isTauriRuntime()) return tauriInvoke("apply_app_update");
    return {
      mode: "preview",
      updated: false,
      summary: "Mai Clean v0.5.8 đang là bản mới nhất.",
    };
  },

  async listenScanProgress(cb: (ev: ScanProgress) => void): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    const { listen } = await import("@tauri-apps/api/event");
    return listen<ScanProgress>("scan-progress", (e) => cb(e.payload));
  },

  async listenJobProgress(cb: (ev: JobProgressEvent) => void): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    const { listen } = await import("@tauri-apps/api/event");
    return listen<JobProgressEvent>("job-progress", (e) => cb(e.payload));
  },

  async listenTrayQuickScan(cb: () => void): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    const { listen } = await import("@tauri-apps/api/event");
    return listen("tray-quick-scan", () => cb());
  },

  async listenFileDrop(cb: (paths: string[]) => void): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    const { getCurrentWebview } = await import("@tauri-apps/api/webview");
    return getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === "drop") {
        cb(event.payload.paths);
      }
    });
  },

  async quickLookFile(path: string): Promise<void> {
    if (isTauriRuntime()) return tauriInvoke("quick_look_file", { path });
  },

  async readFilePreview(path: string): Promise<FilePreviewResult> {
    if (isTauriRuntime()) return tauriInvoke("read_file_preview", { path });
    const ext = path.split(".").pop()?.toLowerCase() ?? "";
    const fileName = path.split(/[\\/]/).pop() ?? path;
    if (ext === "zip") {
      return {
        path,
        kind: "archive",
        size_bytes: 1_932_735_283,
        modified_at: "2026-10-01T10:00:00Z",
        data_url: null,
        text_content: null,
        text_truncated: false,
        image_width: null,
        image_height: null,
        note: null,
      };
    }
    if (["jpg", "jpeg", "png", "webp", "gif", "bmp", "tif", "tiff", "heic", "heif"].includes(ext)) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="520" viewBox="0 0 800 520"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0ea5e9"/><stop offset="100%" stop-color="#1e3a8a"/></linearGradient></defs><rect width="800" height="520" fill="url(#g)"/><circle cx="640" cy="120" r="56" fill="#fef08a" opacity="0.85"/><path d="M0 400 L220 240 L410 380 L590 210 L800 400 L800 520 L0 520 Z" fill="#0f172a" opacity="0.35"/><text x="40" y="476" fill="#ffffff" font-family="system-ui,sans-serif" font-size="24">${fileName.replace(/[<>&"]/g, "")}</text></svg>`;
      return {
        path,
        kind: "image",
        size_bytes: 4_800_000,
        modified_at: "2026-11-01T10:00:00Z",
        data_url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
        text_content: null,
        text_truncated: false,
        image_width: 4032,
        image_height: 3024,
        note: null,
      };
    }
    if (
      [
        "txt",
        "md",
        "markdown",
        "json",
        "yaml",
        "yml",
        "toml",
        "xml",
        "csv",
        "tsv",
        "log",
        "ini",
        "env",
        "html",
        "css",
        "js",
        "jsx",
        "ts",
        "tsx",
        "py",
        "rs",
        "go",
        "sh",
        "sql",
      ].includes(ext)
    ) {
      return {
        path,
        kind: "text",
        size_bytes: 2048,
        modified_at: "2026-11-15T09:00:00Z",
        data_url: null,
        text_content: `// Xem trước nội dung mẫu: ${fileName}\n\nNội dung tệp văn bản sẽ hiển thị trực tiếp tại đây để bạn đối chiếu các bản trùng lặp trước khi xóa.`,
        text_truncated: false,
        image_width: null,
        image_height: null,
        note: null,
      };
    }
    return {
      path,
      kind: "unsupported",
      size_bytes: 0,
      modified_at: null,
      data_url: null,
      text_content: null,
      text_truncated: false,
      image_width: null,
      image_height: null,
      note: "Định dạng này chưa hỗ trợ xem trực tiếp trong ứng dụng. Dùng Xem nhanh hệ thống hoặc Mở thư mục để kiểm tra.",
    };
  },

  async inspectArchiveContents(path: string): Promise<ArchiveInspectResult> {
    if (isTauriRuntime()) return tauriInvoke("inspect_archive_contents", { path });
    return {
      path,
      total_entries: 3,
      total_uncompressed_bytes: 182_400_000,
      truncated: false,
      entries: [
        { name: "tai-lieu-du-an/", size_bytes: 0, compressed_bytes: 0, is_dir: true },
        { name: "tai-lieu-du-an/BaoCao_Q4_2026.pdf", size_bytes: 42_400_000, compressed_bytes: 38_100_000, is_dir: false },
        { name: "tai-lieu-du-an/Video_Demo_1080p.mp4", size_bytes: 140_000_000, compressed_bytes: 106_900_000, is_dir: false },
      ],
    };
  },

  async listStartupItems(): Promise<StartupItem[]> {
    if (isTauriRuntime()) return tauriInvoke("list_startup_items");
    return [
      {
        id: "user-orphan-oldapp",
        label: "com.oldvendor.helper",
        program: "/Applications/OldVendor.app/Contents/MacOS/Helper",
        plist_path: "/Users/demo/Library/LaunchAgents/com.oldvendor.helper.plist",
        scope: "UserAgent",
        enabled: true,
        run_at_load: true,
        is_orphaned: true,
        is_apple_system: false,
        can_toggle: true,
        reason: "Ứng dụng / file thực thi gốc không còn tồn tại (LaunchAgent mồ côi)",
      },
      {
        id: "user-docker-helper",
        label: "com.docker.helper",
        program: "/Applications/Docker.app/Contents/MacOS/Docker",
        plist_path: "/Users/demo/Library/LaunchAgents/com.docker.helper.plist",
        scope: "UserAgent",
        enabled: true,
        run_at_load: true,
        is_orphaned: false,
        is_apple_system: false,
        can_toggle: true,
        reason: "Tự khởi chạy cùng máy khi đăng nhập",
      },
      {
        id: "apple-system-agent",
        label: "com.apple.Spotlight",
        program: "/System/Library/CoreServices/Spotlight.app",
        plist_path: "/System/Library/LaunchAgents/com.apple.Spotlight.plist",
        scope: "GlobalAgent",
        enabled: true,
        run_at_load: true,
        is_orphaned: false,
        is_apple_system: true,
        can_toggle: false,
        reason: "Dịch vụ hệ thống Apple (được bảo vệ)",
      },
    ];
  },

  async toggleStartupItem(plistPath: string, enabled: boolean): Promise<boolean> {
    if (isTauriRuntime()) return tauriInvoke("toggle_startup_item", { plistPath, enabled });
    return enabled;
  },

  async removeOrphanedStartupItem(plistPath: string): Promise<boolean> {
    if (isTauriRuntime()) return tauriInvoke("remove_orphaned_startup_item", { plistPath });
    return true;
  },
};

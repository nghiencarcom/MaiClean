import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  buildUnifiedPlan,
  canToggleDuplicateFile,
  isAppSelectableInBulk,
  isCleanAppSelf,
  selectDuplicatesByRule,
} from "../store/useCleanStore";
import { cleanApi } from "../api/cleanApi";
import { formatBytes } from "../utils/format";
import { vi as viDict } from "../i18n/vi";
import { en as enDict } from "../i18n/en";
import type { DuplicateGroup, InstalledApp } from "../types/clean";
import App, { applyPermanentDeleteMode, recomputeMediaSummaryAfterRemoval } from "../App";
import { OverviewPage } from "../pages/OverviewPage";
import { SettingsPage } from "../pages/SettingsPage";
import { SpaceAnalyzerPage } from "../pages/SpaceAnalyzerPage";
import { Sidebar } from "../components/Sidebar";
import { ReviewModal } from "../components/ReviewModal";
import { QueueModal } from "../components/QueueModal";
import { FolderFileTree } from "../components/FolderFileTree";
import {
  buildFileEntryTree,
  folderContainsProtectedChild,
  isFolderBlockedForDelete,
  isPathProtectedByFolder,
} from "../utils/folders";
import type { CleanupPlan, FileEntry, JobProgressEvent, MediaSummary } from "../types/clean";

function makeApp(overrides: Partial<InstalledApp>): InstalledApp {
  return {
    id: "app-1",
    name: "Test App",
    publisher: "Acme",
    version: "1.0",
    install_date: null,
    last_used_at: null,
    size_bytes: 1_000_000,
    is_size_known: true,
    bundle_or_package_id: "com.acme.test",
    install_location: "/Applications/Test.app",
    drive_id: "Macintosh HD",
    uninstaller_kind: "MacAppBundle",
    needs_interaction: false,
    needs_admin: false,
    has_background_services: false,
    is_system_or_protected: false,
    protection_reason: null,
    is_pinned: false,
    footprint: {
      app_bytes: 1_000_000,
      cache_bytes: 0,
      logs_bytes: 0,
      user_data_bytes: 0,
      total_bytes: 1_000_000,
      components: [],
    },
    ...overrides,
  };
}

describe("Clean safety & selection invariants", () => {
  it("excludes system/protected and pinned apps from Select All", () => {
    const normal = makeApp({ id: "normal" });
    const systemApp = makeApp({ id: "sys", is_system_or_protected: true });
    const pinnedApp = makeApp({ id: "pin", is_pinned: true });

    expect(isAppSelectableInBulk(normal)).toBe(true);
    expect(isAppSelectableInBulk(systemApp)).toBe(false);
    expect(isAppSelectableInBulk(pinnedApp)).toBe(false);
    expect(isAppSelectableInBulk(makeApp({
      id: "app.clean.desktop",
      name: "Clean",
      bundle_or_package_id: "app.clean.desktop",
      is_system_or_protected: true,
    }))).toBe(false);
    expect(isCleanAppSelf(makeApp({ bundle_or_package_id: "app.clean.desktop" }))).toBe(true);
    expect(isCleanAppSelf(makeApp({
      bundle_or_package_id: "renamed.clean.bundle",
      protection_reason: "Không thể gỡ Clean khi ứng dụng đang chạy",
    }))).toBe(true);
  });

  it("blocks selecting the last copy of a DuplicateGroup", () => {
    const group: DuplicateGroup = {
      group_id: "g1",
      blake3_hash: "deadbeef",
      byte_verified: true,
      size_bytes: 500,
      files: [
        {
          id: "f1",
          path: "/a",
          drive_id: "disk",
          size_bytes: 500,
          modified_at: null,
          category: "Duplicate",
          risk: "Low",
          recoverability: "Trash",
          reason: "dup",
          evidence: [],
          is_hardlink_secondary: false,
          is_cloud_only: false,
          selected_by_default: false,
          duplicate_group_id: "g1",
          is_kept_copy: true,
          project_name: null,
        },
        {
          id: "f2",
          path: "/b",
          drive_id: "disk",
          size_bytes: 500,
          modified_at: null,
          category: "Duplicate",
          risk: "Low",
          recoverability: "Trash",
          reason: "dup",
          evidence: [],
          is_hardlink_secondary: false,
          is_cloud_only: false,
          selected_by_default: true,
          duplicate_group_id: "g1",
          is_kept_copy: false,
          project_name: null,
        },
      ],
    };

    const selected = new Set<string>(["f2"]);
    // Attempting to also select f1 would leave 0 copies! Must be blocked.
    expect(canToggleDuplicateFile(group, "f1", selected, true)).toBe(false);
    // Unchecking f2 is allowed.
    expect(canToggleDuplicateFile(group, "f2", selected, false)).toBe(true);
  });

  it("preserves selections across filters and flags hidden items for review", () => {
    const app1 = makeApp({ id: "a1", name: "App One" });
    const app2 = makeApp({ id: "a2", name: "App Two" });
    const plan = buildUnifiedPlan({
      scan: null,
      apps: [app1, app2],
      leftovers: [],
      selectedFileIds: new Set(),
      selectedAppIds: new Set(["a1", "a2"]),
      selectedAppCacheIds: new Set(),
      selectedLeftoverIds: new Set(),
      visibleAppIds: new Set(["a1"]), // a2 is currently hidden by a filter
    });

    expect(plan.items).toHaveLength(2);
    const hidden = plan.items.find((i) => i.app_id === "a2");
    expect(hidden?.hidden_by_filter).toBe(true);
  });

  it("Free Up X GB prioritizes low-risk items and computes shortfall", async () => {
    const target100Gb = 100 * 1024 * 1024 * 1024;
    const suggestion = await cleanApi.computeFreeUpPlan(target100Gb, false);
    expect(suggestion.estimated_reclaimable_bytes).toBeGreaterThan(0);
    expect(suggestion.shortfall_bytes).toBe(
      target100Gb - suggestion.estimated_reclaimable_bytes
    );
    expect(suggestion.items.every((i) => i.risk === "Low")).toBe(true);
  });

  it("formats bytes and keeps VI/EN translation keys aligned", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024 * 1024)).toBe("1.00 MB");
    expect(Object.keys(viDict.nav)).toEqual(Object.keys(enDict.nav));
    expect(Object.keys(viDict.common)).toEqual(Object.keys(enDict.common));
    expect(Object.keys(viDict.categories)).toEqual(Object.keys(enDict.categories));
    expect(Object.keys(viDict.media)).toEqual(Object.keys(enDict.media));
  });

  it("renders Clean application, hides protected apps/leftovers by default, and exposes batch clean", async () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "Tổng quan" })).toBeTruthy();
    // Auto-scan finishes and displays post-scan batch selection panel on Overview
    expect(await screen.findByText("Chọn nhanh")).toBeTruthy();

    // Navigate to Batch Uninstaller: Safari (protected) is hidden by default
    fireEvent.click(screen.getAllByRole("button", { name: "Gỡ app" })[0]);
    expect(await screen.findByText(/Gỡ app \(2\)/)).toBeTruthy();
    expect(screen.queryByText("Safari")).toBeNull();
    expect(screen.getByText("Adobe Photoshop")).toBeTruthy();

    // Toggle protected apps visible
    fireEvent.click(screen.getByText(/Hiện 1 app được bảo vệ/));
    expect(await screen.findByText("Safari")).toBeTruthy();

    // Navigate to App Leftovers: protected OldGameSaves is hidden by default, actionable leftover has Dọn button
    fireEvent.click(screen.getByText("File còn sót"));
    expect(await screen.findByText("com.oldgame.studio")).toBeTruthy();
    expect(screen.queryByText("OldGameSaves")).toBeNull();
    expect(screen.getByRole("button", { name: "Dọn" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Xem trước & dọn/ })).toBeTruthy();
  });

  it("keeps the uninstall action scoped to selected apps, separate from the device cleanup plan", async () => {
    render(<App />);
    fireEvent.click(screen.getAllByRole("button", { name: "Gỡ app" })[0]);
    const appCheckbox = await screen.findByRole("checkbox", { name: "Adobe Photoshop · Xem trước gỡ" });
    fireEvent.click(appCheckbox);

    expect(screen.getByRole("button", { name: /Xem trước gỡ \(1/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Xem trước gỡ \(64/ })).toBeNull();
  });

  it("reports a selected app hidden by the current search and includes that warning in review", async () => {
    render(<App />);
    fireEvent.click(screen.getAllByRole("button", { name: "Gỡ app" })[0]);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Adobe Photoshop · Xem trước gỡ" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Tìm app..." }), {
      target: { value: "qa-zzz" },
    });

    expect(screen.getByText(/1 ứng dụng đã chọn đang bị bộ lọc ẩn/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Xem trước gỡ/ }));
    expect(await screen.findByText(/Có mục đang được chọn nhưng bị bộ lọc hiện tại ẩn đi/)).toBeTruthy();
  });

  it("keeps review keyboard-accessible and returns focus after Escape", async () => {
    render(<App />);
    fireEvent.click(screen.getAllByRole("button", { name: "Gỡ app" })[0]);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Adobe Photoshop · Xem trước gỡ" }));
    const opener = screen.getByRole("button", { name: /Xem trước gỡ/ });
    opener.focus();
    fireEvent.click(opener);
    expect(await screen.findByRole("dialog", { name: "Xem trước kế hoạch" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("applies all 3 smart duplicate quick rules while keeping at least 1 copy per group", () => {
    const makeDupFile = (id: string, path: string, modified_at: string) => ({
      id,
      path,
      drive_id: "Macintosh HD",
      size_bytes: 1024,
      modified_at,
      category: "Duplicate" as const,
      risk: "Low" as const,
      recoverability: "Trash" as const,
      reason: "dup",
      evidence: [],
      is_hardlink_secondary: false,
      is_cloud_only: false,
      selected_by_default: false,
      duplicate_group_id: "g1",
      is_kept_copy: false,
      project_name: null,
    });

    const groups: DuplicateGroup[] = [
      {
        group_id: "g1",
        blake3_hash: "abc",
        byte_verified: true,
        size_bytes: 1024,
        files: [
          makeDupFile("dl-new", "/Users/demo/Downloads/file.zip", "2026-12-01T00:00:00Z"),
          makeDupFile("doc-old", "/Users/demo/Documents/a/file.zip", "2026-01-01T00:00:00Z"),
          makeDupFile("short", "/a.zip", "2025-01-01T00:00:00Z"),
        ],
      },
    ];

    const preferNonDl = selectDuplicatesByRule(groups, "prefer_non_downloads");
    expect(preferNonDl.size).toBe(2);
    expect(preferNonDl.has("dl-new")).toBe(true);

    const keepNewest = selectDuplicatesByRule(groups, "keep_newest");
    expect(keepNewest.size).toBe(2);
    expect(keepNewest.has("dl-new")).toBe(false);

    const keepShortest = selectDuplicatesByRule(groups, "keep_shortest_path");
    expect(keepShortest.size).toBe(2);
    expect(keepShortest.has("short")).toBe(false);
  });

  it("renders Media Clean page, filters >50KB photos/videos by unused duration, enforces manual similar photos, and deduplicates plan paths", async () => {
    render(<App />);
    const navMediaBtn = await screen.findByRole("button", { name: "Ảnh & Video" });
    fireEvent.click(navMediaBtn);

    expect(
      await screen.findByText(/Thư viện Ảnh hệ thống \(Photos Library\.photoslibrary\) luôn được bảo vệ/)
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Chọn thư mục Ảnh\/Video để quét/ })).toBeTruthy();
    expect(screen.getByText("trip-2025-archive.jpg")).toBeTruthy();
    expect(screen.getByText("avatar-recent.png")).toBeTruthy();
    expect(screen.getByText("Screenshot 2026-10-15 at 14.22.10.png")).toBeTruthy();
    expect(screen.getByText("product-demo-4k.mp4")).toBeTruthy();

    // Click Long Unused (>= 90 days) tab -> hides recent avatar-recent.png & recent screenshot, keeps stale 2025 photo & old video
    fireEvent.click(screen.getByRole("button", { name: /Lâu không dùng/ }));
    expect(screen.getByText("trip-2025-archive.jpg")).toBeTruthy();
    expect(screen.getByText("product-demo-4k.mp4")).toBeTruthy();
    expect(screen.queryByText("avatar-recent.png")).toBeNull();
    expect(screen.queryByText("Ảnh chụp màn hình 2026-12-16 lúc 09.10.00.png")).toBeNull();

    // Quick select unused >= 90 days
    fireEvent.click(screen.getByRole("button", { name: /Chọn chưa dùng ≥ 90 ngày/ }));
    const checkboxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(checkboxes.every((c) => c.checked)).toBe(true);

    // Switch to Similar Photos sub-tab -> must remain manual-only (no Select All button)
    fireEvent.click(screen.getByRole("button", { name: /Ảnh tương tự/ }));
    expect(
      screen.getByText(/Ảnh tương tự luôn chọn thủ công/)
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Chọn tất cả/ })).toBeNull();

    // buildUnifiedPlan deduplicates identical path across smart_clean_files & media_items
    const scanSample = await cleanApi.scanSystem();
    const sharedPath = "/Users/demo/Movies/same.mp4";
    const plan = buildUnifiedPlan({
      scan: {
        ...scanSample,
        smart_clean_files: [
          {
            ...scanSample.smart_clean_files[0],
            id: "smart-dup-path",
            path: sharedPath,
            risk: "Review",
          },
        ],
        media_items: [
          {
            ...scanSample.media_items![0],
            id: "media-dup-path",
            path: sharedPath,
            category: "LargeVideo",
            risk: "Review",
          },
        ],
      },
      apps: [],
      leftovers: [],
      selectedFileIds: new Set(["smart-dup-path", "media-dup-path"]),
      selectedAppIds: new Set(),
      selectedAppCacheIds: new Set(),
      selectedLeftoverIds: new Set(),
    });
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0].path).toBe(sharedPath);
  });

  it("cleans individual items and single categories independently without bundling auto-selected items from other screens", async () => {
    render(<App />);
    // Wait until startup auto-scan finishes and pre-selects global safe items (sc-1, dup-1-b)
    expect(await screen.findByText("Chọn nhanh")).toBeTruthy();

    // Go to Media Clean -> click Dọn on ONE single photo (trip-2025-archive.jpg)
    fireEvent.click(screen.getByRole("button", { name: "Ảnh & Video" }));
    const singleCleanBtn = await screen.findByRole("button", {
      name: "Dọn trip-2025-archive.jpg",
    });
    fireEvent.click(singleCleanBtn);

    const dialog = await screen.findByRole("dialog", { name: "Xem trước kế hoạch" });
    expect(dialog.textContent).toContain("trip-2025-archive.jpg");
    expect(dialog.textContent).not.toContain("data_0");
    expect(dialog.textContent).not.toContain("dataset-v1 (1).zip");

    // Close dialog via Escape, select 2 unused media items (>= 90d), and click page BulkActionBar review
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Chọn chưa dùng ≥ 90 ngày/ }));
    const mediaBulkBtn = screen.getByRole("button", { name: /Xem trước & dọn \(2/ });
    fireEvent.click(mediaBulkBtn);

    const mediaDialog = await screen.findByRole("dialog", { name: "Xem trước kế hoạch" });
    expect(mediaDialog.textContent).toContain("trip-2025-archive.jpg");
    expect(mediaDialog.textContent).toContain("product-demo-4k.mp4");
    expect(mediaDialog.textContent).not.toContain("data_0");
    expect(mediaDialog.textContent).not.toContain("dataset-v1 (1).zip");

    // Close and verify per-item Dọn on LeftoversPage is also strictly scoped
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByText("File còn sót"));
    expect(await screen.findByText("com.oldgame.studio")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dọn" }));

    const leftDialog = await screen.findByRole("dialog", { name: "Xem trước kế hoạch" });
    expect(leftDialog.textContent).toContain("com.oldgame.studio");
    expect(leftDialog.textContent).not.toContain("data_0");
    expect(leftDialog.textContent).not.toContain("trip-2025-archive.jpg");
  });

  it("SpaceAnalyzerPage displays all root folders plus protected system accounting without deep scanning OS internals", () => {
    render(
      <SpaceAnalyzerPage
        trees={[
          { path: "/Users/mdd/Downloads", name: "Downloads", size_bytes: 900_000_000, file_count: 42, children: [] },
          { path: "/Users/mdd/Desktop", name: "Desktop", size_bytes: 559_000_000_000, file_count: 12000, children: [] },
          { path: "/Users/mdd/Library/Caches", name: "Caches", size_bytes: 16_000_000_000, file_count: 500, children: [] },
        ]}
        breakdown={[
          { category: "Video", size_bytes: 500_000_000_000 },
          { category: "Hệ thống & Dữ liệu bảo vệ (không xóa)", size_bytes: 180_000_000_000 },
        ]}
        growth={[]}
        totalDiskUsedBytes={761_000_000_000}
        totalScannedBytes={576_000_000_000}
        unscannedSystemBytes={180_000_000_000}
        trashSizeBytes={5_000_000_000}
        t={viDict}
      />
    );
    expect(screen.getByText("Downloads")).toBeTruthy();
    expect(screen.getByText("Desktop")).toBeTruthy();
    expect(screen.getByText("Caches")).toBeTruthy();
    expect(screen.getAllByText(/Hệ thống & vùng bảo vệ/).length).toBeGreaterThan(0);
  });

  it("ReviewModal paginates large plans and toggles permanent delete mode", () => {
    const items = Array.from({ length: 120 }, (_, i) => ({
      id: `item-${i}`,
      action: "TrashFile" as const,
      display_name: `file-${i}.jpg`,
      path: `/Users/mdd/Desktop/file-${i}.jpg`,
      drive_id: "Macintosh HD",
      size_bytes: 1024 * 1024,
      is_size_known: true,
      risk: "Review" as const,
      recoverability: "Trash" as const,
      reason: "Test",
      duplicate_group_id: null,
      app_id: null,
      expected_modified_at: null,
      needs_interaction: false,
      needs_admin: false,
      hidden_by_filter: false,
    }));
    const basePlan: CleanupPlan = {
      plan_id: "big-plan",
      created_at: new Date().toISOString(),
      approved_roots: [],
      items,
    };
    const permPlan = applyPermanentDeleteMode(basePlan, true);
    expect(permPlan.items[0].action).toBe("DeletePermanentAfterConfirm");
    expect(permPlan.items[0].recoverability).toBe("Permanent");

    render(
      <ReviewModal
        open={true}
        plan={permPlan}
        summary={{
          drive_estimates: [],
          total_trash_bytes: 0,
          total_uninstall_bytes: 120 * 1024 * 1024,
          interactive_app_count: 0,
          admin_app_count: 0,
          unknown_size_count: 0,
          hidden_by_filter_count: 0,
          trash_note: "",
          uninstall_note: "",
        }}
        error={null}
        previewing={false}
        permanentDelete={true}
        onTogglePermanentDelete={() => {}}
        t={viDict}
        onClose={() => {}}
        onConfirm={() => {}}
        onRemoveItem={() => {}}
      />
    );
    expect(screen.getByText("Đang hiển thị 80/120 mục")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Xem thêm 40 mục" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Xóa vĩnh viễn" })).toBeTruthy();
  });

  it("QueueModal calculates accurate live done count during throttled progress and localizes run status", () => {
    const events: Record<string, JobProgressEvent> = {
      e1: { run_id: "r1", item_id: "e1", display_name: "a", status: "Skipped", error_message: null, completed_count: 100, total_count: 500 },
      e2: { run_id: "r1", item_id: "e2", display_name: "b", status: "Failed", error_message: "err", completed_count: 150, total_count: 500 },
      e3: { run_id: "r1", item_id: "e3", display_name: "c", status: "VerifiedSuccess", error_message: null, completed_count: 250, total_count: 500 },
    };
    const { rerender } = render(
      <QueueModal
        open={true}
        running={true}
        record={null}
        totalItems={500}
        liveEvents={events}
        postUninstallLeftovers={[]}
        t={viDict}
        onStop={() => {}}
        onSkip={() => {}}
        onResume={() => {}}
        onReviewLeftovers={() => {}}
        onClose={() => {}}
      />
    );
    expect(screen.getByText("Đã xong: 248")).toBeTruthy();

    rerender(
      <QueueModal
        open={true}
        running={false}
        record={{
          run_id: "12345678-run",
          started_at: new Date().toISOString(),
          finished_at: new Date().toISOString(),
          status: "CompletedWithWarnings",
          drives_before: [],
          drives_after: [],
          drive_deltas: [],
          items: [],
          disclaimer: "",
        }}
        totalItems={500}
        liveEvents={{}}
        postUninstallLeftovers={[]}
        t={viDict}
        onStop={() => {}}
        onSkip={() => {}}
        onResume={() => {}}
        onReviewLeftovers={() => {}}
        onClose={() => {}}
      />
    );
    expect(screen.getByText(/Xong, có cảnh báo/)).toBeTruthy();
  });

  it("recomputeMediaSummaryAfterRemoval keeps media summary counts accurate after deletion", () => {
    const media: FileEntry[] = [
      {
        id: "m1",
        path: "/Users/mdd/Pictures/a.jpg",
        drive_id: "Macintosh HD",
        size_bytes: 2_000_000,
        modified_at: "2025-01-01T00:00:00Z",
        last_used_at: "2025-01-01T00:00:00Z",
        category: "Photo",
        risk: "Review",
        recoverability: "Trash",
        reason: "",
        evidence: [],
        is_hardlink_secondary: false,
        is_cloud_only: false,
        selected_by_default: false,
        duplicate_group_id: null,
        is_kept_copy: false,
        project_name: null,
      },
      {
        id: "m2",
        path: "/Users/mdd/Desktop/s.png",
        drive_id: "Macintosh HD",
        size_bytes: 500_000,
        modified_at: new Date().toISOString(),
        last_used_at: new Date().toISOString(),
        category: "Screenshot",
        risk: "Review",
        recoverability: "Trash",
        reason: "",
        evidence: [],
        is_hardlink_secondary: false,
        is_cloud_only: false,
        selected_by_default: false,
        duplicate_group_id: null,
        is_kept_copy: false,
        project_name: null,
      },
    ];
    const prevSummary: MediaSummary = {
      total_count: 100,
      total_bytes: 50_000_000,
      photo_count: 80,
      photo_bytes: 40_000_000,
      screenshot_count: 20,
      screenshot_bytes: 10_000_000,
      screen_recording_count: 0,
      screen_recording_bytes: 0,
      video_count: 0,
      video_bytes: 0,
      audio_count: 0,
      audio_bytes: 0,
      unused_90d_count: 50,
      unused_90d_bytes: 30_000_000,
    };
    const next = recomputeMediaSummaryAfterRemoval(
      prevSummary,
      media,
      [media[1]],
      new Set(["m1"]),
      new Set(["/Users/mdd/Pictures/a.jpg"])
    );
    expect(next.total_count).toBe(99);
    expect(next.total_bytes).toBe(48_000_000);
    expect(next.photo_count).toBe(79);
    expect(next.unused_90d_count).toBe(49);
  });

  it("buildFileEntryTree and protected folder guards block children and parent directories", () => {
    const sampleFiles: FileEntry[] = [
      {
        id: "f1",
        path: "/Users/mdd/Desktop/ActiveWork/clip1.mp4",
        drive_id: "Macintosh HD",
        size_bytes: 500_000_000,
        modified_at: null,
        category: "LargeVideo",
        risk: "Review",
        recoverability: "Trash",
        reason: "Video",
        evidence: [],
        is_hardlink_secondary: false,
        is_cloud_only: false,
        selected_by_default: false,
        duplicate_group_id: null,
        is_kept_copy: false,
        project_name: null,
      },
      {
        id: "f2",
        path: "/Users/mdd/Desktop/OldExports/export.mov",
        drive_id: "Macintosh HD",
        size_bytes: 1_200_000_000,
        modified_at: null,
        category: "LargeVideo",
        risk: "Review",
        recoverability: "Trash",
        reason: "Video",
        evidence: [],
        is_hardlink_secondary: false,
        is_cloud_only: false,
        selected_by_default: false,
        duplicate_group_id: null,
        is_kept_copy: false,
        project_name: null,
      },
    ];

    const tree = buildFileEntryTree(sampleFiles);
    expect(tree).toHaveLength(2);
    expect(tree[0].name).toBe("OldExports");
    expect(tree[0].totalBytes).toBe(1_200_000_000);

    const protectedList = ["/Users/mdd/Desktop/ActiveWork"];
    expect(isPathProtectedByFolder("/Users/mdd/Desktop/ActiveWork/clip1.mp4", protectedList)).toBe(true);
    expect(folderContainsProtectedChild("/Users/mdd/Desktop", protectedList)).toBe(true);
    expect(isFolderBlockedForDelete("/Users/mdd/Desktop", protectedList)).toBe(true);
    expect(isFolderBlockedForDelete("/Users/mdd/Desktop/OldExports", protectedList)).toBe(false);

    const plan = buildUnifiedPlan({
      scan: {
        scan_id: "s-prot",
        roots: ["/Users/mdd/Desktop"],
        cancelled: false,
        files_scanned: 2,
        skipped_unreadable: 0,
        skipped_symlinks_out_of_scope: 0,
        skipped_cloud_only: 0,
        hardlink_aliases: 0,
        smart_clean_files: sampleFiles,
        duplicate_groups: [],
        similar_photo_groups: [],
        developer_artifacts: [],
        folder_trees: [],
        category_breakdown: [],
        snapshot: { id: "snap", created_at: "", root_path: "/Users/mdd/Desktop", folder_sizes: [] },
      },
      apps: [],
      leftovers: [],
      selectedFileIds: new Set(["f1", "f2"]),
      selectedAppIds: new Set(),
      selectedAppCacheIds: new Set(),
      selectedLeftoverIds: new Set(),
      protectedFolders: protectedList,
    });
    expect(plan.items.map((i) => i.id)).toEqual(["f2"]);
  });

  it("FolderFileTree shows protected badge and disables cleaning inside kept folders", () => {
    const sampleFiles: FileEntry[] = [
      {
        id: "f1",
        path: "/Users/mdd/Desktop/ActiveWork/clip1.mp4",
        drive_id: "Macintosh HD",
        size_bytes: 500_000_000,
        modified_at: null,
        category: "LargeVideo",
        risk: "Review",
        recoverability: "Trash",
        reason: "Video",
        evidence: [],
        is_hardlink_secondary: false,
        is_cloud_only: false,
        selected_by_default: false,
        duplicate_group_id: null,
        is_kept_copy: false,
        project_name: null,
      },
      {
        id: "f2",
        path: "/Users/mdd/Desktop/OldExports/export.mov",
        drive_id: "Macintosh HD",
        size_bytes: 1_200_000_000,
        modified_at: null,
        category: "LargeVideo",
        risk: "Review",
        recoverability: "Trash",
        reason: "Video",
        evidence: [],
        is_hardlink_secondary: false,
        is_cloud_only: false,
        selected_by_default: false,
        duplicate_group_id: null,
        is_kept_copy: false,
        project_name: null,
      },
    ];

    render(
      <FolderFileTree
        files={sampleFiles}
        selectedIds={new Set()}
        protectedFolders={["/Users/mdd/Desktop/ActiveWork"]}
        onToggleFile={() => {}}
        onSelectBatchFiles={() => {}}
        onClearBatchFiles={() => {}}
        onToggleProtectFolder={() => {}}
        onCleanSingleFile={() => {}}
        onCleanFolderFiles={() => {}}
        onRevealPath={() => {}}
        t={viDict}
      />
    );

    expect(screen.getAllByText(/Đang giữ \(không xóa\)/).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Dọn thư mục OldExports" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Dọn thư mục ActiveWork" })).toBeNull();
  });

  it("SpaceAnalyzerPage expands root folder to list direct files and shows per-folder type chips", async () => {
    render(
      <SpaceAnalyzerPage
        trees={[
          {
            path: "/Users/demo",
            name: "demo",
            size_bytes: 28_000_000_000,
            file_count: 4820,
            type_breakdown: [{ category: "Video", size_bytes: 14_000_000_000 }],
            children: [
              {
                path: "/Users/demo/Downloads",
                name: "Downloads",
                size_bytes: 12_500_000_000,
                file_count: 412,
                type_breakdown: [{ category: "Video", size_bytes: 6_442_450_944 }],
                children: [],
              },
            ],
          },
        ]}
        breakdown={[{ category: "Video", size_bytes: 14_000_000_000 }]}
        growth={[]}
        protectedFolders={[]}
        onToggleProtectFolder={() => {}}
        onCleanDirectPaths={() => {}}
        t={viDict}
      />
    );

    expect(screen.getAllByText(/Video:/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Mở nhánh lớn nhất" }));
    expect(await screen.findByText("raw-archive-4k.mov")).toBeTruthy();
  });

  it("SpaceAnalyzerPage renders Dự án code badge for code projects", () => {
    render(
      <SpaceAnalyzerPage
        trees={[
          {
            path: "/Users/demo/maivideo",
            name: "maivideo",
            size_bytes: 1_500_000_000,
            file_count: 320,
            type_breakdown: [],
            is_code_project: true,
            children: [],
          },
        ]}
        breakdown={[]}
        growth={[]}
        protectedFolders={[]}
        t={viDict}
      />
    );
    expect(screen.getByText("Dự án code")).toBeTruthy();
  });

  it("OverviewPage renders per-drive Quét ổ này button and scoped scan banner", () => {
    const onScanDrive = vi.fn();
    render(
      <OverviewPage
        drives={[
          {
            id: "ext",
            name: "KINGSTON",
            mount_point: "/Volumes/KINGSTON",
            total_bytes: 2_000_000_000_000,
            free_bytes: 500_000_000_000,
          },
        ]}
        trashSizeBytes={0}
        hasFullDiskAccess={true}
        platform="MacOS"
        scan={null}
        leftovers={[]}
        selectedFileIds={new Set()}
        selectedLeftoverIds={new Set()}
        totalPlanCount={0}
        totalPlanBytes={0}
        scanning={false}
        scanError={null}
        scanProgress={null}
        settings={{
          language: "vi",
          theme: "light",
          scan_roots: [],
          large_file_threshold_mb: 100,
          download_old_days: 30,
          storage_alert_threshold_percent: 85,
          storage_monitor_enabled: true,
          protected_folders: [],
        }}
        freeUpSuggestion={null}
        includeReviewInFreeUp={false}
        onToggleIncludeReview={() => {}}
        onOpenFullDiskAccess={() => {}}
        onRefreshPermissionsAndScan={() => {}}
        onSelectBatchFiles={() => {}}
        onClearBatchFiles={() => {}}
        onSelectBatchLeftovers={() => {}}
        onClearBatchLeftovers={() => {}}
        onOpenReview={() => {}}
        onComputeFreeUp={() => {}}
        onApplyFreeUp={() => {}}
        onScan={() => {}}
        activeScanScope={["/Volumes/KINGSTON"]}
        onScanDrive={onScanDrive}
        onCancelScan={() => {}}
        onNavigate={() => {}}
        t={viDict}
      />
    );

    expect(screen.getAllByText(/Đang xem kết quả quét riêng:/).length).toBeGreaterThan(0);
    const scanBtns = screen.getAllByRole("button", { name: "Quét ổ này" });
    fireEvent.click(scanBtns[scanBtns.length - 1]);
    expect(onScanDrive).toHaveBeenCalledWith("/Volumes/KINGSTON");
  });

  it("SettingsPage displays internal cache card and clears preview thumbnails", async () => {
    const spy = vi.spyOn(cleanApi, "clearAppThumbCache").mockResolvedValue({
      db_bytes: 1_000_000,
      wal_bytes: 0,
      thumbs_bytes: 0,
      thumbs_count: 0,
      scan_cache_bytes: 250_000,
    });
    render(
      <SettingsPage
        settings={{
          language: "vi",
          theme: "light",
          scan_roots: [],
          large_file_threshold_mb: 100,
          download_old_days: 30,
          storage_alert_threshold_percent: 85,
          storage_monitor_enabled: true,
          protected_folders: [],
        }}
        capabilities={null}
        pinnedApps={[]}
        onUpdateSettings={() => {}}
        onUnpinApp={() => {}}
        onPickFolder={async () => null}
        t={viDict}
      />
    );
    expect(screen.getByText("Bộ nhớ đệm nội bộ Mai Clean")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dọn cache xem trước" }));
    expect(await screen.findByText("Đã dọn cache xem trước và tối ưu DB.")).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it("Sidebar renders system update button directly above the language selector", () => {
    const onTriggerUpdate = vi.fn();
    render(
      <Sidebar
        activeTab="overview"
        onSelectTab={() => {}}
        t={viDict}
        selectedCount={0}
        selectedBytes={0}
        onOpenReview={() => {}}
        platformName="MacOS"
        language="vi"
        onChangeLanguage={() => {}}
        updateStatus={{
          mode: "signed",
          has_update: true,
          current_version: "0.5.8",
          latest_version: "0.5.9",
          notes: null,
          note: "Mai Clean 0.5.8 → 0.5.9",
          download_url: "https://login.maivideo.top/updates/maiclean/MaiClean_0.5.9_universal.app.tar.gz",
          checked_at: "2026-12-17T12:00:00Z",
        }}
        onTriggerUpdate={onTriggerUpdate}
      />
    );

    const updateBtn = screen.getByRole("button", { name: /Cập nhật v0\.5\.9/ });
    const langSelect = screen.getAllByRole("combobox")[0];
    expect(updateBtn).toBeTruthy();
    expect(screen.getByText("Có bản mới")).toBeTruthy();
    // Node.DOCUMENT_POSITION_FOLLOWING (4) means langSelect comes AFTER updateBtn in DOM order
    expect(
      Boolean(updateBtn.compareDocumentPosition(langSelect) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);

    fireEvent.click(updateBtn);
    expect(onTriggerUpdate).toHaveBeenCalledTimes(1);
  });
});

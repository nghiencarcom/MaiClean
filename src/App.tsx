import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  AppWindow,
  ClipboardCheck,
  Copy,
  Globe2,
  Home,
  Images,
  Menu,
  Sparkles,
} from "lucide-react";
import { cleanApi } from "./api/cleanApi";
import { localeNames, translations } from "./i18n";
import type {
  AppSettings,
  AppUpdateStatus,
  CleanupJobRecord,
  CleanupPlan,
  DocumentSummary,
  DriveInfo,
  EmptyTrashResult,
  FileEntry,
  FolderContentItem,
  FolderGrowthResult,
  FreeUpSuggestion,
  InstalledApp,
  JobProgressEvent,
  LanguageCode,
  LeftoverDto,
  MediaSummary,
  NavTab,
  PlanPreviewSummary,
  PlatformCapabilities,
  ScanOutput,
  ScanProgress,
} from "./types/clean";
import {
  buildUnifiedPlan,
  selectDuplicatesByRule,
  type DuplicateQuickRule,
} from "./store/useCleanStore";
import {
  isFolderBlockedForDelete,
  isPathProtectedByFolder,
  normalizePath,
  pruneDeletedPathsFromFolderTrees,
} from "./utils/folders";
import { Sidebar } from "./components/Sidebar";
import { ReviewModal } from "./components/ReviewModal";
import { QueueModal } from "./components/QueueModal";
import { ArchiveInspectorModal } from "./components/ArchiveInspectorModal";
import { OverviewPage } from "./pages/OverviewPage";
const SmartCleanPage = lazy(() =>
  import("./pages/SmartCleanPage").then((module) => ({ default: module.SmartCleanPage }))
);
const MediaCleanPage = lazy(() =>
  import("./pages/MediaCleanPage").then((module) => ({ default: module.MediaCleanPage }))
);
const DocumentsCleanPage = lazy(() =>
  import("./pages/DocumentsCleanPage").then((module) => ({ default: module.DocumentsCleanPage }))
);
const DuplicatesPage = lazy(() =>
  import("./pages/DuplicatesPage").then((module) => ({ default: module.DuplicatesPage }))
);
const LargeFilesPage = lazy(() =>
  import("./pages/LargeFilesPage").then((module) => ({ default: module.LargeFilesPage }))
);
const SpaceAnalyzerPage = lazy(() =>
  import("./pages/SpaceAnalyzerPage").then((module) => ({ default: module.SpaceAnalyzerPage }))
);
const BatchUninstallerPage = lazy(() =>
  import("./pages/BatchUninstallerPage").then((module) => ({ default: module.BatchUninstallerPage }))
);
const LeftoversPage = lazy(() =>
  import("./pages/LeftoversPage").then((module) => ({ default: module.LeftoversPage }))
);
const DeveloperCleanPage = lazy(() =>
  import("./pages/DeveloperCleanPage").then((module) => ({ default: module.DeveloperCleanPage }))
);
const StartupPage = lazy(() =>
  import("./pages/StartupPage").then((module) => ({ default: module.StartupPage }))
);
const HistoryPage = lazy(() =>
  import("./pages/HistoryPage").then((module) => ({ default: module.HistoryPage }))
);
const SettingsPage = lazy(() =>
  import("./pages/SettingsPage").then((module) => ({ default: module.SettingsPage }))
);

const DAY_MS = 24 * 60 * 60 * 1000;

export function applyPermanentDeleteMode(plan: CleanupPlan, permanent: boolean): CleanupPlan {
  if (!permanent) return plan;
  return {
    ...plan,
    items: plan.items.map((item) =>
      item.action === "TrashFile" || item.action === "CleanAppCache"
        ? {
            ...item,
            action: "DeletePermanentAfterConfirm",
            recoverability: "Permanent",
          }
        : item
    ),
  };
}

export function recomputeMediaSummaryAfterRemoval(
  prevSummary: MediaSummary | undefined,
  prevMedia: FileEntry[],
  remainingMedia: FileEntry[],
  removedIds: Set<string>,
  removedPaths: Set<string>
): MediaSummary {
  const summarizeList = (items: FileEntry[]): MediaSummary => {
    const now = Date.now();
    const out: MediaSummary = {
      total_count: items.length,
      total_bytes: 0,
      photo_count: 0,
      photo_bytes: 0,
      screenshot_count: 0,
      screenshot_bytes: 0,
      screen_recording_count: 0,
      screen_recording_bytes: 0,
      video_count: 0,
      video_bytes: 0,
      audio_count: 0,
      audio_bytes: 0,
      unused_30d_count: 0,
      unused_30d_bytes: 0,
      unused_90d_count: 0,
      unused_90d_bytes: 0,
      unused_180d_count: 0,
      unused_180d_bytes: 0,
      unused_365d_count: 0,
      unused_365d_bytes: 0,
    };
    for (const f of items) {
      out.total_bytes += f.size_bytes;
      if (f.category === "Photo") {
        out.photo_count = (out.photo_count ?? 0) + 1;
        out.photo_bytes = (out.photo_bytes ?? 0) + f.size_bytes;
      } else if (f.category === "Screenshot") {
        out.screenshot_count += 1;
        out.screenshot_bytes += f.size_bytes;
      } else if (f.category === "ScreenRecording") {
        out.screen_recording_count += 1;
        out.screen_recording_bytes += f.size_bytes;
      } else if (f.category === "LargeVideo") {
        out.video_count += 1;
        out.video_bytes += f.size_bytes;
      } else if (f.category === "LargeAudio") {
        out.audio_count += 1;
        out.audio_bytes += f.size_bytes;
      }
      const iso = f.last_used_at ?? f.modified_at;
      const ts = iso ? Date.parse(iso) : NaN;
      if (!Number.isNaN(ts)) {
        const days = Math.floor((now - ts) / DAY_MS);
        if (days >= 30) {
          out.unused_30d_count = (out.unused_30d_count ?? 0) + 1;
          out.unused_30d_bytes = (out.unused_30d_bytes ?? 0) + f.size_bytes;
        }
        if (days >= 90) {
          out.unused_90d_count = (out.unused_90d_count ?? 0) + 1;
          out.unused_90d_bytes = (out.unused_90d_bytes ?? 0) + f.size_bytes;
        }
        if (days >= 180) {
          out.unused_180d_count = (out.unused_180d_count ?? 0) + 1;
          out.unused_180d_bytes = (out.unused_180d_bytes ?? 0) + f.size_bytes;
        }
        if (days >= 365) {
          out.unused_365d_count = (out.unused_365d_count ?? 0) + 1;
          out.unused_365d_bytes = (out.unused_365d_bytes ?? 0) + f.size_bytes;
        }
      }
    }
    return out;
  };

  if (!prevSummary || prevSummary.total_count <= prevMedia.length) {
    return summarizeList(remainingMedia);
  }

  const removed = prevMedia.filter(
    (f) => removedIds.has(f.id) || removedPaths.has(f.path)
  );
  const delta = summarizeList(removed);
  const sub = (a: number | undefined, b: number | undefined) =>
    Math.max(0, (a ?? 0) - (b ?? 0));

  return {
    total_count: sub(prevSummary.total_count, delta.total_count),
    total_bytes: sub(prevSummary.total_bytes, delta.total_bytes),
    photo_count: sub(prevSummary.photo_count, delta.photo_count),
    photo_bytes: sub(prevSummary.photo_bytes, delta.photo_bytes),
    screenshot_count: sub(prevSummary.screenshot_count, delta.screenshot_count),
    screenshot_bytes: sub(prevSummary.screenshot_bytes, delta.screenshot_bytes),
    screen_recording_count: sub(
      prevSummary.screen_recording_count,
      delta.screen_recording_count
    ),
    screen_recording_bytes: sub(
      prevSummary.screen_recording_bytes,
      delta.screen_recording_bytes
    ),
    video_count: sub(prevSummary.video_count, delta.video_count),
    video_bytes: sub(prevSummary.video_bytes, delta.video_bytes),
    audio_count: sub(prevSummary.audio_count, delta.audio_count),
    audio_bytes: sub(prevSummary.audio_bytes, delta.audio_bytes),
    unused_30d_count: sub(prevSummary.unused_30d_count, delta.unused_30d_count),
    unused_30d_bytes: sub(prevSummary.unused_30d_bytes, delta.unused_30d_bytes),
    unused_90d_count: sub(prevSummary.unused_90d_count, delta.unused_90d_count),
    unused_90d_bytes: sub(prevSummary.unused_90d_bytes, delta.unused_90d_bytes),
    unused_180d_count: sub(prevSummary.unused_180d_count, delta.unused_180d_count),
    unused_180d_bytes: sub(prevSummary.unused_180d_bytes, delta.unused_180d_bytes),
    unused_365d_count: sub(prevSummary.unused_365d_count, delta.unused_365d_count),
    unused_365d_bytes: sub(prevSummary.unused_365d_bytes, delta.unused_365d_bytes),
  };
}

export function recomputeDocumentSummaryAfterRemoval(
  prevSummary: DocumentSummary | undefined,
  prevDocs: FileEntry[],
  remainingDocs: FileEntry[],
  removedIds: Set<string>,
  removedPaths: Set<string>
): DocumentSummary {
  const summarizeList = (items: FileEntry[]): DocumentSummary => {
    const now = Date.now();
    const out: DocumentSummary = {
      total_count: items.length,
      total_bytes: 0,
      pdf_count: 0,
      pdf_bytes: 0,
      word_count: 0,
      word_bytes: 0,
      spreadsheet_count: 0,
      spreadsheet_bytes: 0,
      presentation_count: 0,
      presentation_bytes: 0,
      archive_count: 0,
      archive_bytes: 0,
      design_count: 0,
      design_bytes: 0,
      extracted_archive_count: 0,
      extracted_archive_bytes: 0,
      attachment_count: 0,
      attachment_bytes: 0,
      unused_30d_count: 0,
      unused_30d_bytes: 0,
      unused_90d_count: 0,
      unused_90d_bytes: 0,
      unused_180d_count: 0,
      unused_180d_bytes: 0,
      unused_365d_count: 0,
      unused_365d_bytes: 0,
    };
    for (const f of items) {
      out.total_bytes += f.size_bytes;
      if (f.category === "PdfDocument") {
        out.pdf_count += 1;
        out.pdf_bytes += f.size_bytes;
      } else if (f.category === "OfficeWord") {
        out.word_count += 1;
        out.word_bytes += f.size_bytes;
      } else if (f.category === "OfficeSpreadsheet") {
        out.spreadsheet_count += 1;
        out.spreadsheet_bytes += f.size_bytes;
      } else if (f.category === "OfficePresentation") {
        out.presentation_count += 1;
        out.presentation_bytes += f.size_bytes;
      } else if (f.category === "Archive") {
        out.archive_count += 1;
        out.archive_bytes += f.size_bytes;
      } else if (f.category === "DesignFile") {
        out.design_count += 1;
        out.design_bytes += f.size_bytes;
      }
      if (f.evidence.some((e) => e.kind === "extracted_archive")) {
        out.extracted_archive_count += 1;
        out.extracted_archive_bytes += f.size_bytes;
      }
      if (f.evidence.some((e) => e.kind === "chat_mail_attachment")) {
        out.attachment_count += 1;
        out.attachment_bytes += f.size_bytes;
      }
      const iso = f.last_used_at ?? f.modified_at;
      const ts = iso ? Date.parse(iso) : NaN;
      if (!Number.isNaN(ts)) {
        const days = Math.floor((now - ts) / DAY_MS);
        if (days >= 30) {
          out.unused_30d_count += 1;
          out.unused_30d_bytes += f.size_bytes;
        }
        if (days >= 90) {
          out.unused_90d_count += 1;
          out.unused_90d_bytes += f.size_bytes;
        }
        if (days >= 180) {
          out.unused_180d_count += 1;
          out.unused_180d_bytes += f.size_bytes;
        }
        if (days >= 365) {
          out.unused_365d_count += 1;
          out.unused_365d_bytes += f.size_bytes;
        }
      }
    }
    return out;
  };

  if (!prevSummary || prevSummary.total_count <= prevDocs.length) {
    return summarizeList(remainingDocs);
  }

  const removed = prevDocs.filter(
    (f) => removedIds.has(f.id) || removedPaths.has(f.path)
  );
  const delta = summarizeList(removed);
  const sub = (a: number | undefined, b: number | undefined) =>
    Math.max(0, (a ?? 0) - (b ?? 0));

  return {
    total_count: sub(prevSummary.total_count, delta.total_count),
    total_bytes: sub(prevSummary.total_bytes, delta.total_bytes),
    pdf_count: sub(prevSummary.pdf_count, delta.pdf_count),
    pdf_bytes: sub(prevSummary.pdf_bytes, delta.pdf_bytes),
    word_count: sub(prevSummary.word_count, delta.word_count),
    word_bytes: sub(prevSummary.word_bytes, delta.word_bytes),
    spreadsheet_count: sub(prevSummary.spreadsheet_count, delta.spreadsheet_count),
    spreadsheet_bytes: sub(prevSummary.spreadsheet_bytes, delta.spreadsheet_bytes),
    presentation_count: sub(prevSummary.presentation_count, delta.presentation_count),
    presentation_bytes: sub(prevSummary.presentation_bytes, delta.presentation_bytes),
    archive_count: sub(prevSummary.archive_count, delta.archive_count),
    archive_bytes: sub(prevSummary.archive_bytes, delta.archive_bytes),
    design_count: sub(prevSummary.design_count, delta.design_count),
    design_bytes: sub(prevSummary.design_bytes, delta.design_bytes),
    extracted_archive_count: sub(
      prevSummary.extracted_archive_count,
      delta.extracted_archive_count
    ),
    extracted_archive_bytes: sub(
      prevSummary.extracted_archive_bytes,
      delta.extracted_archive_bytes
    ),
    attachment_count: sub(prevSummary.attachment_count, delta.attachment_count),
    attachment_bytes: sub(prevSummary.attachment_bytes, delta.attachment_bytes),
    unused_30d_count: sub(prevSummary.unused_30d_count, delta.unused_30d_count),
    unused_30d_bytes: sub(prevSummary.unused_30d_bytes, delta.unused_30d_bytes),
    unused_90d_count: sub(prevSummary.unused_90d_count, delta.unused_90d_count),
    unused_90d_bytes: sub(prevSummary.unused_90d_bytes, delta.unused_90d_bytes),
    unused_180d_count: sub(prevSummary.unused_180d_count, delta.unused_180d_count),
    unused_180d_bytes: sub(prevSummary.unused_180d_bytes, delta.unused_180d_bytes),
    unused_365d_count: sub(prevSummary.unused_365d_count, delta.unused_365d_count),
    unused_365d_bytes: sub(prevSummary.unused_365d_bytes, delta.unused_365d_bytes),
  };
}

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("overview");
  const [capabilities, setCapabilities] = useState<PlatformCapabilities | null>(null);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [trashSizeBytes, setTrashSizeBytes] = useState<number>(0);
  const [hasFullDiskAccess, setHasFullDiskAccess] = useState<boolean>(true);
  const [scan, setScan] = useState<ScanOutput | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [leftovers, setLeftovers] = useState<LeftoverDto[]>([]);
  const [history, setHistory] = useState<CleanupJobRecord[]>([]);
  const [growth, setGrowth] = useState<FolderGrowthResult>({
    status: "insufficient_history",
    deltas: [],
  });
  const [settings, setSettings] = useState<AppSettings>({
    language: "vi",
    theme: "light",
    scan_roots: [],
    large_file_threshold_mb: 100,
    download_old_days: 30,
    storage_alert_threshold_percent: 85,
    storage_monitor_enabled: true,
    protected_folders: [],
  });
  const [folderRefreshVersion, setFolderRefreshVersion] = useState(0);
  const [activeScanScope, setActiveScanScope] = useState<string[] | null>(null);
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [archiveInspectPath, setArchiveInspectPath] = useState<string | null>(null);

  // Persistent multi-screen selection state (never cleared when filtering/navigating)
  const [selectedFileIds, setSelectedFileIds] = useState<Set<string>>(new Set());
  const [selectedAppIds, setSelectedAppIds] = useState<Set<string>>(new Set());
  const [selectedAppCacheIds, setSelectedAppCacheIds] = useState<Set<string>>(new Set());
  const [selectedLeftoverIds, setSelectedLeftoverIds] = useState<Set<string>>(new Set());

  const [freeUpSuggestion, setFreeUpSuggestion] = useState<FreeUpSuggestion | null>(null);
  const [includeReviewInFreeUp, setIncludeReviewInFreeUp] = useState(false);

  // Review & Queue modal states
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewSummary, setReviewSummary] = useState<PlanPreviewSummary | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewBasePlan, setReviewBasePlan] = useState<CleanupPlan | null>(null);
  const [reviewPlan, setReviewPlan] = useState<CleanupPlan | null>(null);
  const [reviewPermanentDelete, setReviewPermanentDelete] = useState(false);
  const [reviewPreviewing, setReviewPreviewing] = useState(false);
  const previewRequestId = useRef(0);

  const [queueOpen, setQueueOpen] = useState(false);
  const [queueRunning, setQueueRunning] = useState(false);
  const [queueRecord, setQueueRecord] = useState<CleanupJobRecord | null>(null);
  const [queueTotalCount, setQueueTotalCount] = useState(0);
  const [liveJobEvents, setLiveJobEvents] = useState<Record<string, JobProgressEvent>>({});
  const [postUninstallLeftovers, setPostUninstallLeftovers] = useState<LeftoverDto[]>([]);

  const handleScanRef = useRef<(customRoots?: string[]) => Promise<void>>(async () => {});

  const t = translations[settings.language] ?? translations.vi;

  useEffect(() => {
    let unlistenScan: (() => void) | undefined;
    let unlistenJob: (() => void) | undefined;
    let unlistenTray: (() => void) | undefined;
    let unlistenDrop: (() => void) | undefined;

    (async () => {
      const [info, appList, hist, cfg, gr, cached] = await Promise.all([
        cleanApi.getPlatformInfo(),
        cleanApi.listInstalledApps(),
        cleanApi.getCleanupHistory(),
        cleanApi.getSettings(),
        cleanApi.getFolderGrowth(),
        cleanApi.getCachedScan(),
      ]);
      setCapabilities(info.capabilities);
      setDrives(info.drives);
      setTrashSizeBytes(info.trash_size_bytes ?? 0);
      setHasFullDiskAccess(info.has_full_disk_access ?? true);
      setApps(appList);
      setHistory(hist);
      setSettings(cfg);
      setGrowth(gr);

      unlistenScan = await cleanApi.listenScanProgress((prog) => setScanProgress(prog));
      unlistenJob = await cleanApi.listenJobProgress((ev) => {
        setLiveJobEvents((prev) => ({ ...prev, [ev.item_id]: ev }));
      });
      unlistenTray = await cleanApi.listenTrayQuickScan(() => {
        setActiveTab("overview");
        handleScanRef.current();
      });
      unlistenDrop = await cleanApi.listenFileDrop((paths) => {
        if (paths.length > 0) {
          setActiveTab("overview");
          handleScanRef.current(paths);
        }
      });

      if (cached) {
        const prot = cfg.protected_folders ?? [];
        setScan(cached);
        const nextFiles = new Set<string>();
        for (const f of cached.smart_clean_files) {
          if (f.selected_by_default && !isFolderBlockedForDelete(f.path, prot)) {
            nextFiles.add(f.id);
          }
        }
        for (const g of cached.duplicate_groups) {
          for (const f of g.files) {
            if (
              f.selected_by_default &&
              !f.is_kept_copy &&
              !isFolderBlockedForDelete(f.path, prot)
            ) {
              nextFiles.add(f.id);
            }
          }
        }
        setSelectedFileIds(nextFiles);
        cleanApi.scanAppLeftovers().then(setLeftovers).catch(() => {});
      } else {
        // On iOS, wait for an explicit scan so Photos permission is requested in context.
        if (info.capabilities.platform !== "Ios") {
          void handleScanRef.current();
        }
      }

      // Check for signed system updates non-blocking in the background
      cleanApi.checkForUpdates().then(setUpdateStatus).catch(() => {});
    })();

    return () => {
      unlistenScan?.();
      unlistenJob?.();
      unlistenTray?.();
      unlistenDrop?.();
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", settings.theme === "dark");
    document.documentElement.lang = settings.language;
  }, [settings.theme, settings.language]);

  const protectedFolders = settings.protected_folders ?? [];

  const currentPlan: CleanupPlan = useMemo(
    () =>
      buildUnifiedPlan({
        scan,
        apps,
        leftovers,
        selectedFileIds,
        selectedAppIds,
        selectedAppCacheIds,
        selectedLeftoverIds,
        protectedFolders,
      }),
    [
      scan,
      apps,
      leftovers,
      selectedFileIds,
      selectedAppIds,
      selectedAppCacheIds,
      selectedLeftoverIds,
      protectedFolders,
    ]
  );

  const totalSelectedBytes = useMemo(
    () => currentPlan.items.reduce((acc, i) => acc + i.size_bytes, 0),
    [currentPlan]
  );

  const mergedLargeFiles = useMemo(() => {
    if (!scan) return [];
    const MIN_LARGE_BYTES = 50 * 1024 * 1024;
    const byPath = new Map<string, FileEntry>();
    const addEntry = (entry: FileEntry, overwriteGeneric: boolean) => {
      if (entry.size_bytes < MIN_LARGE_BYTES) return;
      const key = normalizePath(entry.path).toLowerCase();
      const existing = byPath.get(key);
      if (!existing || (overwriteGeneric && existing.category === "LargeFile")) {
        byPath.set(key, entry);
      }
    };

    for (const f of scan.smart_clean_files) {
      if (
        f.category === "LargeFile" ||
        f.category === "OldInstaller" ||
        f.category === "Download"
      ) {
        addEntry(f, false);
      }
    }
    for (const f of scan.document_items ?? []) {
      addEntry(f, true);
    }
    for (const f of scan.media_items ?? []) {
      addEntry(f, true);
    }
    return Array.from(byPath.values()).sort((a, b) => b.size_bytes - a.size_bytes);
  }, [scan]);

  const handleScan = async (overrideRoots?: string[]) => {
    setActiveScanScope(overrideRoots && overrideRoots.length > 0 ? overrideRoots : null);
    setScanning(true);
    setScanError(null);
    setScanProgress(null);
    try {
      const rootsToUse =
        overrideRoots && overrideRoots.length > 0
          ? overrideRoots
          : settings.scan_roots.length > 0
            ? settings.scan_roots
            : undefined;
      const result = await cleanApi.scanSystem(rootsToUse, true);
      setScan(result);
      const nextFiles = new Set<string>();
      for (const f of result.smart_clean_files) {
        if (f.selected_by_default && !isFolderBlockedForDelete(f.path, protectedFolders)) {
          nextFiles.add(f.id);
        }
      }
      for (const g of result.duplicate_groups) {
        for (const f of g.files) {
          if (
            f.selected_by_default &&
            !f.is_kept_copy &&
            !isFolderBlockedForDelete(f.path, protectedFolders)
          ) {
            nextFiles.add(f.id);
          }
        }
      }
      setSelectedFileIds(nextFiles);

      const [lo, gr, info] = await Promise.all([
        cleanApi.scanAppLeftovers(),
        cleanApi.getFolderGrowth(),
        cleanApi.getPlatformInfo(),
      ]);
      setLeftovers(lo);
      setGrowth(gr);
      setTrashSizeBytes(info.trash_size_bytes ?? 0);
      setHasFullDiskAccess(info.has_full_disk_access ?? true);
      setSelectedLeftoverIds(
        new Set(lo.filter((l) => l.component.selected_by_default).map((l) => l.component.id))
      );
    } catch (e) {
      setScanError(String(e));
    } finally {
      setScanning(false);
    }
  };
  handleScanRef.current = handleScan;

  const toggleInSet = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openReviewForPlan = async (planToReview: CleanupPlan, permanent = false) => {
    const requestId = ++previewRequestId.current;
    const baseSnapshot = structuredClone(planToReview);
    const effectiveSnapshot = applyPermanentDeleteMode(baseSnapshot, permanent);
    setReviewBasePlan(baseSnapshot);
    setReviewPlan(effectiveSnapshot);
    setReviewPermanentDelete(permanent);
    setReviewError(null);
    setReviewSummary(null);
    setReviewPreviewing(true);
    setReviewOpen(true);
    try {
      const summary = await cleanApi.previewCleanupPlan(effectiveSnapshot);
      if (requestId === previewRequestId.current) setReviewSummary(summary);
    } catch (e) {
      if (requestId === previewRequestId.current) setReviewError(String(e));
    } finally {
      if (requestId === previewRequestId.current) setReviewPreviewing(false);
    }
  };

  const handleTogglePermanentDelete = (next: boolean) => {
    const base = reviewBasePlan ?? reviewPlan;
    if (!base) return;
    void openReviewForPlan(base, next);
  };

  const closeReview = () => {
    previewRequestId.current += 1;
    setReviewPreviewing(false);
    setReviewOpen(false);
  };

  const handleEmptyTrash = async (): Promise<EmptyTrashResult> => {
    const res = await cleanApi.emptyTrash();
    const info = await cleanApi.getPlatformInfo();
    setDrives(info.drives);
    setTrashSizeBytes(info.trash_size_bytes ?? 0);
    return res;
  };

  const handleOpenReview = async () => {
    await openReviewForPlan(currentPlan);
  };

  const handleOpenFilesReview = (fileIds: string[]) => {
    const plan = buildUnifiedPlan({
      scan,
      apps: [],
      leftovers: [],
      selectedFileIds: new Set(fileIds),
      selectedAppIds: new Set(),
      selectedAppCacheIds: new Set(),
      selectedLeftoverIds: new Set(),
      protectedFolders,
    });
    void openReviewForPlan({ ...plan, plan_id: `files-${Date.now()}` });
  };

  const handleOpenDirectPathsReview = (items: FolderContentItem[]) => {
    const safeItems = items.filter(
      (it) => !it.is_protected && !isFolderBlockedForDelete(it.path, protectedFolders)
    );
    if (safeItems.length === 0) return;
    const plan: CleanupPlan = {
      plan_id: `tree-${Date.now()}`,
      created_at: new Date().toISOString(),
      approved_roots: scan?.roots ?? [],
      items: safeItems.map((it) => ({
        id: `tree-${it.path}`,
        action: "TrashFile",
        display_name: it.name,
        path: it.path,
        drive_id: drives[0]?.id ?? "Macintosh HD",
        size_bytes: it.size_bytes,
        is_size_known: true,
        risk: "Review",
        recoverability: "Trash",
        reason: it.is_dir
          ? `Thư mục (${it.file_count} file) từ Cây dung lượng`
          : `File (${it.category_label}) từ Cây dung lượng`,
        duplicate_group_id: null,
        app_id: null,
        expected_modified_at: it.is_dir ? null : it.modified_at,
        needs_interaction: false,
        needs_admin: false,
        hidden_by_filter: false,
      })),
    };
    void openReviewForPlan(plan);
  };

  const handleOpenLeftoversReview = (leftoverIds: string[]) => {
    const plan = buildUnifiedPlan({
      scan: null,
      apps: [],
      leftovers,
      selectedFileIds: new Set(),
      selectedAppIds: new Set(),
      selectedAppCacheIds: new Set(),
      selectedLeftoverIds: new Set(leftoverIds),
    });
    void openReviewForPlan({ ...plan, plan_id: `leftovers-${Date.now()}` });
  };

  const handleOpenAppsReview = (visibleAppIds: string[]) => {
    const visible = new Set(visibleAppIds);
    const items = currentPlan.items
      .filter((item) => item.action === "UninstallApp")
      .map((item) => ({ ...item, hidden_by_filter: item.app_id ? !visible.has(item.app_id) : false }));
    void openReviewForPlan({ ...currentPlan, plan_id: `apps-${Date.now()}`, items });
  };

  const handleRemoveReviewItem = (id: string) => {
    const base = reviewBasePlan ?? reviewPlan;
    const target = base?.items.find((item) => item.id === id);
    let removeIds = new Set([id]);
    if (target?.action === "UninstallApp") {
      const appId = target.app_id ?? id.replace(/^uninstall-/, "");
      setSelectedAppIds((prev) => new Set(Array.from(prev).filter((value) => value !== appId)));
    } else if (target?.action === "CleanAppCache") {
      const owner = apps.find((app) => app.footprint.components.some((component) => component.path === target.path));
      if (owner) {
        setSelectedAppCacheIds((prev) => new Set(Array.from(prev).filter((value) => value !== owner.id)));
        const cachePaths = new Set(owner.footprint.components
          .filter((component) => component.kind === "Cache" || component.kind === "Logs")
          .map((component) => component.path));
        removeIds = new Set(base?.items
          .filter((item) => item.action === "CleanAppCache" && item.path && cachePaths.has(item.path))
          .map((item) => item.id) ?? [id]);
      }
    } else if (id.startsWith("left-")) {
      const leftId = id.replace(/^left-/, "");
      setSelectedLeftoverIds((prev) => new Set(Array.from(prev).filter((value) => value !== leftId)));
    } else {
      setSelectedFileIds((prev) => new Set(Array.from(prev).filter((value) => value !== id)));
    }
    if (base) {
      const nextPlan = { ...base, items: base.items.filter((item) => !removeIds.has(item.id)) };
      void openReviewForPlan(nextPlan, reviewPermanentDelete);
    }
  };

  const handleConfirmRun = async () => {
    if (!reviewPlan || !reviewSummary || reviewPreviewing || reviewError || reviewPlan.items.length === 0) return;
    const confirmedPlan = reviewPlan;
    const hadUninstallOrCache = confirmedPlan.items.some(
      (i) => i.action === "UninstallApp" || i.action === "CleanAppCache"
    );
    closeReview();
    setQueueOpen(true);
    setQueueRunning(true);
    setQueueTotalCount(confirmedPlan.items.length);
    setQueueRecord(null);
    setLiveJobEvents({});
    setPostUninstallLeftovers([]);
    try {
      const record = await cleanApi.executeCleanupPlan(confirmedPlan);
      setQueueRecord(record);

      const uninstalled = record.items.filter(
        (i) => i.item_type === "UninstallApp" && i.status === "VerifiedSuccess"
      );

      const [hist, appList, info, postLo, freshLo] = await Promise.all([
        cleanApi.getCleanupHistory(),
        hadUninstallOrCache ? cleanApi.listInstalledApps() : Promise.resolve(null),
        cleanApi.getPlatformInfo(),
        uninstalled.length > 0
          ? cleanApi.scanPostUninstallLeftovers(
              uninstalled.map((u) => u.target_id),
              uninstalled.map((u) => u.display_name)
            )
          : Promise.resolve([]),
        hadUninstallOrCache ? cleanApi.scanAppLeftovers() : Promise.resolve(null),
      ]);
      setHistory(hist);
      if (appList) setApps(appList);
      setDrives(info.drives);
      setTrashSizeBytes(info.trash_size_bytes ?? 0);
      setPostUninstallLeftovers(postLo);
      const baseLo = freshLo ?? leftovers;
      const mergedLo =
        postLo.length > 0
          ? [
              ...postLo,
              ...baseLo.filter(
                (f) => !postLo.some((p) => p.component.id === f.component.id)
              ),
            ]
          : baseLo;
      const succeededItemIds = new Set(
        record.items
          .filter((i) => i.status === "VerifiedSuccess")
          .flatMap((i) => [i.target_id, i.id])
      );
      const succeededAppIds = new Set(uninstalled.map((u) => u.target_id));
      const succeededPaths = new Set(
        record.items
          .filter((i) => i.status === "VerifiedSuccess" && i.path)
          .map((i) => i.path as string)
      );

      setLeftovers(
        mergedLo.filter(
          (l) =>
            !succeededItemIds.has(`left-${l.component.id}`) &&
            !succeededPaths.has(l.component.path)
        )
      );

      if (succeededPaths.size > 0 || succeededItemIds.size > 0) {
        setScan((prev) => {
          if (!prev) return prev;
          const prevMedia = prev.media_items ?? [];
          const nextMedia = prevMedia.filter(
            (f) => !succeededItemIds.has(f.id) && !succeededPaths.has(f.path)
          );
          const nextMediaSummary = recomputeMediaSummaryAfterRemoval(
            prev.media_summary,
            prevMedia,
            nextMedia,
            succeededItemIds,
            succeededPaths
          );
          const prevDocs = prev.document_items ?? [];
          const nextDocs = prevDocs.filter(
            (f) => !succeededItemIds.has(f.id) && !succeededPaths.has(f.path)
          );
          const nextDocSummary = recomputeDocumentSummaryAfterRemoval(
            prev.document_summary,
            prevDocs,
            nextDocs,
            succeededItemIds,
            succeededPaths
          );
          return {
            ...prev,
            smart_clean_files: prev.smart_clean_files.filter(
              (f) => !succeededItemIds.has(f.id) && !succeededPaths.has(f.path)
            ),
            media_items: nextMedia,
            media_summary: nextMediaSummary,
            document_items: nextDocs,
            document_summary: nextDocSummary,
            hidden_space_hogs: (prev.hidden_space_hogs ?? []).filter(
              (f) => !succeededItemIds.has(f.id) && !succeededPaths.has(f.path)
            ),
            folder_trees: pruneDeletedPathsFromFolderTrees(
              prev.folder_trees,
              succeededPaths
            ),
            developer_artifacts: prev.developer_artifacts.filter(
              (f) => !succeededItemIds.has(f.id) && !succeededPaths.has(f.path)
            ),
            duplicate_groups: prev.duplicate_groups
              .map((g) => ({
                ...g,
                files: g.files.filter(
                  (f) => !succeededItemIds.has(f.id) && !succeededPaths.has(f.path)
                ),
              }))
              .filter((g) => g.files.length >= 2),
            similar_photo_groups: prev.similar_photo_groups
              .map((g) => ({
                ...g,
                files: g.files.filter(
                  (f) => !succeededItemIds.has(f.id) && !succeededPaths.has(f.path)
                ),
              }))
              .filter((g) => g.files.length >= 2),
          };
        });
      }

      if (succeededPaths.size > 0) {
        setFolderRefreshVersion((v) => v + 1);
      }
      const succeededLeftoverIds = new Set(
        Array.from(succeededItemIds)
          .filter((id) => id.startsWith("left-"))
          .map((id) => id.replace(/^left-/, ""))
      );
      const succeededCachePaths = new Set(
        record.items
          .filter((i) => i.item_type === "CleanAppCache" && i.status === "VerifiedSuccess" && i.path)
          .map((i) => i.path as string)
      );

      setSelectedFileIds((prev) => {
        const next = new Set(prev);
        succeededItemIds.forEach((id) => next.delete(id));
        return next;
      });
      setSelectedAppIds((prev) => {
        const next = new Set(prev);
        succeededAppIds.forEach((id) => next.delete(id));
        return next;
      });
      if (succeededCachePaths.size > 0) {
        setSelectedAppCacheIds((prev) => {
          const next = new Set(prev);
          for (const app of apps) {
            if (app.footprint.components.some((c) => succeededCachePaths.has(c.path))) {
              next.delete(app.id);
            }
          }
          return next;
        });
      }
      setSelectedLeftoverIds((prev) => {
        const next = new Set(prev);
        succeededLeftoverIds.forEach((id) => next.delete(id));
        return next;
      });
    } finally {
      setQueueRunning(false);
    }
  };

  const handleTogglePin = async (app: InstalledApp) => {
    const nextPinned = !app.is_pinned;
    await cleanApi.togglePinApp(app.id, app.name, nextPinned);
    setApps((prev) =>
      prev.map((a) => (a.id === app.id ? { ...a, is_pinned: nextPinned } : a))
    );
    if (nextPinned) {
      setSelectedAppIds((prev) => {
        const next = new Set(prev);
        next.delete(app.id);
        return next;
      });
    }
  };

  const handleQuitApp = async (app: InstalledApp) => {
    await cleanApi.quitRunningApp(app.id);
    const refreshed = await cleanApi.listInstalledApps();
    setApps(refreshed);
  };

  const handleApplyDuplicateRule = (rule: DuplicateQuickRule) => {
    if (!scan) return;
    const dupIdsInScan = new Set<string>();
    for (const g of scan.duplicate_groups) {
      for (const f of g.files) dupIdsInScan.add(f.id);
    }
    const ruleSelection = selectDuplicatesByRule(scan.duplicate_groups, rule);
    setSelectedFileIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => !dupIdsInScan.has(id)));
      ruleSelection.forEach((id) => next.add(id));
      return next;
    });
  };

  const addIdsToSet = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    ids: string[]
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
  };

  const removeIdsFromSet = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    ids: string[]
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  };

  const handleUpdateSettings = async (next: AppSettings) => {
    setSettings(next);
    await cleanApi.saveSettings(next);
  };

  const handleToggleProtectFolder = async (folderPath: string) => {
    const normTarget = normalizePath(folderPath).toLowerCase();
    const current = settings.protected_folders ?? [];
    const exists = current.some((p) => normalizePath(p).toLowerCase() === normTarget);
    const nextFolders = exists
      ? current.filter((p) => normalizePath(p).toLowerCase() !== normTarget)
      : [...current, folderPath];

    await handleUpdateSettings({
      ...settings,
      protected_folders: nextFolders,
    });

    if (!exists && scan) {
      const blockedIds = new Set<string>();
      for (const f of [
        ...scan.smart_clean_files,
        ...(scan.media_items ?? []),
        ...(scan.document_items ?? []),
        ...scan.developer_artifacts,
        ...scan.duplicate_groups.flatMap((g) => g.files),
        ...scan.similar_photo_groups.flatMap((g) => g.files),
      ]) {
        if (isPathProtectedByFolder(f.path, nextFolders)) {
          blockedIds.add(f.id);
        }
      }
      if (blockedIds.size > 0) {
        setSelectedFileIds((prev) => {
          const next = new Set(prev);
          blockedIds.forEach((id) => next.delete(id));
          return next;
        });
      }
    }
  };

  const handleSidebarUpdate = async () => {
    setUpdateFeedback(null);
    if (updateStatus?.has_update) {
      setApplyingUpdate(true);
      try {
        const res = await cleanApi.applyAppUpdate();
        setUpdateFeedback(res.summary);
      } catch (err) {
        setUpdateFeedback(err instanceof Error ? err.message : String(err));
      } finally {
        setApplyingUpdate(false);
      }
      return;
    }

    setCheckingUpdate(true);
    try {
      const res = await cleanApi.checkForUpdates();
      setUpdateStatus(res);
      setUpdateFeedback(res.note);
    } catch (err) {
      setUpdateFeedback(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const isIos = capabilities?.platform === "Ios";
  const mobileTabs: { id: NavTab; label: string; icon: React.ReactNode }[] = isIos
    ? [
        { id: "overview", label: t.nav.mobileOverview, icon: <Home className="h-5 w-5" /> },
        { id: "duplicates", label: t.nav.mobileDuplicates, icon: <Copy className="h-5 w-5" /> },
        { id: "media", label: t.nav.mobilePhotos, icon: <Images className="h-5 w-5" /> },
      ]
    : [
        { id: "overview", label: t.nav.mobileOverview, icon: <Home className="h-5 w-5" /> },
        { id: "smart_clean", label: t.nav.mobileClean, icon: <Sparkles className="h-5 w-5" /> },
        { id: "uninstaller", label: t.nav.mobileApps, icon: <AppWindow className="h-5 w-5" /> },
      ];

  return (
    <div
      className={`h-screen h-[100dvh] overflow-hidden flex flex-col md:flex-row ${
        settings.theme === "light"
          ? "bg-slate-50 text-slate-900"
          : "bg-slate-950 text-slate-100"
      }`}
    >
      <header className="md:hidden shrink-0 z-30 flex min-h-14 items-center justify-between gap-3 px-4 pt-[max(0.5rem,env(safe-area-inset-top))] border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur">
        <div className="flex min-w-0 items-center gap-2.5">
          <img src="/logo.png" alt="" aria-hidden="true" className="h-7 w-7 shrink-0 rounded-lg object-cover" />
          <span className="truncate font-semibold text-sm">{t.appTitle}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {currentPlan.items.length > 0 && (
            <button
              type="button"
              onClick={handleOpenReview}
              aria-label={`${t.common.reviewAndClean}: ${currentPlan.items.length} ${t.common.selectedItems}`}
              title={t.common.reviewAndClean}
              className="relative grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-blue-500 text-slate-950 shadow-sm shadow-blue-500/20 active:scale-95"
            >
              <ClipboardCheck className="h-5 w-5" />
              <span aria-hidden="true" className="absolute -right-1 -top-1 min-w-5 rounded-full bg-slate-900 px-1 text-[10px] font-bold leading-5 text-white dark:bg-white dark:text-slate-900">
                {currentPlan.items.length > 99 ? "99+" : currentPlan.items.length}
              </span>
            </button>
          )}
          <div
            className="relative grid h-11 w-14 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            title={localeNames[settings.language]}
          >
            <span aria-hidden="true" className="flex items-center gap-1">
              <Globe2 className="h-3.5 w-3.5" />
              {settings.language.split("-")[0].toUpperCase()}
            </span>
            <select
              aria-label={t.settings.language}
              value={settings.language}
              onChange={(event) => {
                void handleUpdateSettings({
                  ...settings,
                  language: event.target.value as LanguageCode,
                });
              }}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            >
              {Object.entries(localeNames).map(([code, name]) => (
                <option key={code} value={code}>{name}</option>
              ))}
            </select>
          </div>
        </div>
      </header>

      {mobileMenuOpen && (
        <button
          type="button"
          className="md:hidden fixed inset-0 z-30 bg-slate-950/45"
          aria-label={t.review.close}
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        t={t}
        selectedCount={currentPlan.items.length}
        selectedBytes={totalSelectedBytes}
        onOpenReview={handleOpenReview}
        platformName={capabilities?.platform ?? "Desktop"}
        language={settings.language}
        onChangeLanguage={(language) => {
          void handleUpdateSettings({ ...settings, language });
        }}
        updateStatus={updateStatus}
        checkingUpdate={checkingUpdate}
        applyingUpdate={applyingUpdate}
        updateFeedback={updateFeedback}
        onTriggerUpdate={() => {
          void handleSidebarUpdate();
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <main className="flex-1 min-w-0 min-h-0 overflow-y-auto p-3.5 sm:p-5 lg:p-6 pb-4 sm:pb-5">
        <Suspense
          fallback={
            <div aria-hidden="true" className="animate-pulse space-y-4">
              <div className="h-8 w-1/3 rounded-lg bg-slate-200 dark:bg-slate-800" />
              <div className="h-28 rounded-2xl bg-slate-200 dark:bg-slate-800" />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="h-24 rounded-2xl bg-slate-200 dark:bg-slate-800" />
                <div className="h-24 rounded-2xl bg-slate-200 dark:bg-slate-800" />
              </div>
            </div>
          }
        >
        {activeTab === "overview" && (
          <OverviewPage
            drives={drives}
            trashSizeBytes={trashSizeBytes}
            hasFullDiskAccess={hasFullDiskAccess}
            platform={capabilities?.platform ?? "MacOS"}
            scan={scan}
            leftovers={leftovers}
            selectedFileIds={selectedFileIds}
            selectedLeftoverIds={selectedLeftoverIds}
            totalPlanCount={currentPlan.items.length}
            totalPlanBytes={totalSelectedBytes}
            scanning={scanning}
            scanError={scanError}
            scanProgress={scanProgress}
            settings={settings}
            freeUpSuggestion={freeUpSuggestion}
            includeReviewInFreeUp={includeReviewInFreeUp}
            onToggleIncludeReview={setIncludeReviewInFreeUp}
            onOpenFullDiskAccess={() => cleanApi.openFullDiskAccessSettings()}
            onRefreshPermissionsAndScan={async () => {
              const info = await cleanApi.getPlatformInfo();
              setHasFullDiskAccess(info.has_full_disk_access ?? true);
              setTrashSizeBytes(info.trash_size_bytes ?? 0);
              setDrives(info.drives);
              await handleScan();
            }}
            onSelectBatchFiles={(ids) => addIdsToSet(setSelectedFileIds, ids)}
            onClearBatchFiles={(ids) => removeIdsFromSet(setSelectedFileIds, ids)}
            onSelectBatchLeftovers={(ids) => addIdsToSet(setSelectedLeftoverIds, ids)}
            onClearBatchLeftovers={(ids) => removeIdsFromSet(setSelectedLeftoverIds, ids)}
            onOpenReview={handleOpenReview}
            onEmptyTrash={handleEmptyTrash}
            onComputeFreeUp={async (gb) => {
              const sug = await cleanApi.computeFreeUpPlan(
                gb * 1024 * 1024 * 1024,
                includeReviewInFreeUp
              );
              setFreeUpSuggestion(sug);
            }}
            onApplyFreeUp={(itemIds, appCacheIds, appIds) => {
              const nextFiles = new Set(selectedFileIds);
              itemIds.forEach((id) => nextFiles.add(id));
              const nextCaches = new Set(selectedAppCacheIds);
              appCacheIds.forEach((id) => nextCaches.add(id));
              const nextApps = new Set(selectedAppIds);
              appIds.forEach((id) => nextApps.add(id));

              setSelectedFileIds(nextFiles);
              setSelectedAppCacheIds(nextCaches);
              setSelectedAppIds(nextApps);

              const nextPlan = buildUnifiedPlan({
                scan,
                apps,
                leftovers,
                selectedFileIds: nextFiles,
                selectedAppIds: nextApps,
                selectedAppCacheIds: nextCaches,
                selectedLeftoverIds,
                protectedFolders,
              });
              openReviewForPlan(nextPlan);
            }}
            onScan={() => handleScan()}
            activeScanScope={activeScanScope}
            onScanDrive={(mountPoint) => handleScan([mountPoint])}
            onCancelScan={() => cleanApi.cancelScan()}
            onNavigate={setActiveTab}
            t={t}
          />
        )}

        {activeTab === "smart_clean" && (
          <SmartCleanPage
            files={scan?.smart_clean_files ?? []}
            selectedIds={selectedFileIds}
            protectedFolders={protectedFolders}
            totalPlanCount={currentPlan.items.length}
            totalPlanBytes={totalSelectedBytes}
            onToggleFile={(id) => toggleInSet(setSelectedFileIds, id)}
            onSelectBatchFiles={(ids) => addIdsToSet(setSelectedFileIds, ids)}
            onClearBatchFiles={(ids) => removeIdsFromSet(setSelectedFileIds, ids)}
            onToggleProtectFolder={handleToggleProtectFolder}
            onRevealPath={(p) => cleanApi.revealInFileManager(p)}
            onCleanSingleFile={(f) => handleOpenFilesReview([f.id])}
            onOpenReview={handleOpenFilesReview}
            t={t}
          />
        )}

        {activeTab === "media" && (
          <MediaCleanPage
            mediaItems={scan?.media_items ?? []}
            mediaSummary={scan?.media_summary}
            similarGroups={scan?.similar_photo_groups ?? []}
            selectedIds={selectedFileIds}
            totalPlanCount={currentPlan.items.length}
            totalPlanBytes={totalSelectedBytes}
            hasFullDiskAccess={hasFullDiskAccess}
            platform={capabilities?.platform ?? "MacOS"}
            scannedRoots={scan?.roots ?? []}
            protectedFolders={protectedFolders}
            onToggleProtectFolder={handleToggleProtectFolder}
            onOpenFullDiskAccess={() => cleanApi.openFullDiskAccessSettings()}
            onRefreshPermissionsAndScan={async () => {
              const info = await cleanApi.getPlatformInfo();
              setHasFullDiskAccess(info.has_full_disk_access ?? true);
              setTrashSizeBytes(info.trash_size_bytes ?? 0);
              setDrives(info.drives);
              await handleScan();
            }}
            onPickAndScanFolder={async () => {
              const picked = await cleanApi.pickFolderDialog();
              if (picked) {
                await handleScan([picked]);
              }
            }}
            onToggleFile={(id) => toggleInSet(setSelectedFileIds, id)}
            onSelectBatchFiles={(ids) => addIdsToSet(setSelectedFileIds, ids)}
            onClearBatchFiles={(ids) => removeIdsFromSet(setSelectedFileIds, ids)}
            onRevealPath={(p) => cleanApi.revealInFileManager(p)}
            onCleanSingleFile={(f) => handleOpenFilesReview([f.id])}
            onOpenReview={handleOpenFilesReview}
            t={t}
          />
        )}

        {activeTab === "documents" && (
          <DocumentsCleanPage
            documentItems={scan?.document_items ?? []}
            documentSummary={scan?.document_summary}
            selectedIds={selectedFileIds}
            totalPlanCount={currentPlan.items.length}
            totalPlanBytes={totalSelectedBytes}
            hasFullDiskAccess={hasFullDiskAccess}
            platform={capabilities?.platform ?? "MacOS"}
            scannedRoots={scan?.roots ?? []}
            protectedFolders={protectedFolders}
            onToggleProtectFolder={handleToggleProtectFolder}
            onOpenFullDiskAccess={() => cleanApi.openFullDiskAccessSettings()}
            onRefreshPermissionsAndScan={async () => {
              const info = await cleanApi.getPlatformInfo();
              setHasFullDiskAccess(info.has_full_disk_access ?? true);
              setTrashSizeBytes(info.trash_size_bytes ?? 0);
              setDrives(info.drives);
              await handleScan();
            }}
            onPickAndScanFolder={async () => {
              const picked = await cleanApi.pickFolderDialog();
              if (picked) {
                await handleScan([picked]);
              }
            }}
            onToggleFile={(id) => toggleInSet(setSelectedFileIds, id)}
            onSelectBatchFiles={(ids) => addIdsToSet(setSelectedFileIds, ids)}
            onClearBatchFiles={(ids) => removeIdsFromSet(setSelectedFileIds, ids)}
            onRevealPath={(p) => cleanApi.revealInFileManager(p)}
            onQuickLook={(p) => void cleanApi.quickLookFile(p)}
            onInspectArchive={(p) => setArchiveInspectPath(p)}
            onCleanSingleFile={(f) => handleOpenFilesReview([f.id])}
            onOpenReview={handleOpenFilesReview}
            t={t}
          />
        )}

        {activeTab === "duplicates" && (
          <DuplicatesPage
            platform={capabilities?.platform ?? "MacOS"}
            duplicateGroups={scan?.duplicate_groups ?? []}
            similarGroups={scan?.similar_photo_groups ?? []}
            selectedIds={selectedFileIds}
            totalPlanCount={currentPlan.items.length}
            totalPlanBytes={totalSelectedBytes}
            onToggleFile={(id) => toggleInSet(setSelectedFileIds, id)}
            onClearBatchFiles={(ids) => removeIdsFromSet(setSelectedFileIds, ids)}
            onApplyQuickRule={handleApplyDuplicateRule}
            onRevealPath={(p) => cleanApi.revealInFileManager(p)}
            onQuickLook={(p) => void cleanApi.quickLookFile(p)}
            onCleanSingleFile={(f) => handleOpenFilesReview([f.id])}
            onOpenReview={handleOpenFilesReview}
            t={t}
          />
        )}

        {activeTab === "large_files" && (
          <LargeFilesPage
            files={mergedLargeFiles}
            selectedIds={selectedFileIds}
            protectedFolders={protectedFolders}
            totalPlanCount={currentPlan.items.length}
            totalPlanBytes={totalSelectedBytes}
            onToggleFile={(id) => toggleInSet(setSelectedFileIds, id)}
            onSelectBatchFiles={(ids) => addIdsToSet(setSelectedFileIds, ids)}
            onClearBatchFiles={(ids) => removeIdsFromSet(setSelectedFileIds, ids)}
            onToggleProtectFolder={handleToggleProtectFolder}
            onRevealPath={(p) => cleanApi.revealInFileManager(p)}
            onQuickLook={(p) => void cleanApi.quickLookFile(p)}
            onInspectArchive={(p) => setArchiveInspectPath(p)}
            onCleanSingleFile={(f) => handleOpenFilesReview([f.id])}
            onOpenReview={handleOpenFilesReview}
            t={t}
          />
        )}

        {activeTab === "space" && (
          <SpaceAnalyzerPage
            trees={scan?.folder_trees ?? []}
            breakdown={scan?.category_breakdown ?? []}
            growth={growth}
            totalDiskUsedBytes={scan?.total_disk_used_bytes}
            totalScannedBytes={scan?.total_scanned_bytes}
            unscannedSystemBytes={scan?.unscanned_system_bytes}
            trashSizeBytes={scan?.trash_bytes_at_scan ?? trashSizeBytes}
            hiddenSpaceHogs={scan?.hidden_space_hogs ?? []}
            timeMachineSnapshots={scan?.time_machine_snapshots ?? []}
            protectedFolders={protectedFolders}
            folderRefreshVersion={folderRefreshVersion}
            onToggleProtectFolder={handleToggleProtectFolder}
            onCleanDirectPaths={handleOpenDirectPathsReview}
            onCleanHogFile={(f) => handleOpenFilesReview([f.id])}
            onRevealPath={(p) => cleanApi.revealInFileManager(p)}
            onNavigate={setActiveTab}
            t={t}
          />
        )}

        {activeTab === "uninstaller" && (
          <BatchUninstallerPage
            apps={apps}
            capabilities={capabilities}
            selectedAppIds={selectedAppIds}
            selectedAppCacheIds={selectedAppCacheIds}
            onToggleApp={(id) => toggleInSet(setSelectedAppIds, id)}
            onSelectAllFiltered={(ids) => addIdsToSet(setSelectedAppIds, ids)}
            onClearFiltered={(ids) => removeIdsFromSet(setSelectedAppIds, ids)}
            onTogglePin={handleTogglePin}
            onToggleCacheOnly={(id) => toggleInSet(setSelectedAppCacheIds, id)}
            onQuitApp={handleQuitApp}
            onOpenReview={handleOpenAppsReview}
            t={t}
          />
        )}

        {activeTab === "leftovers" && (
          <LeftoversPage
            leftovers={leftovers}
            selectedIds={selectedLeftoverIds}
            totalPlanCount={currentPlan.items.length}
            totalPlanBytes={totalSelectedBytes}
            onToggleLeftover={(id) => toggleInSet(setSelectedLeftoverIds, id)}
            onSelectBatchLeftovers={(ids) => addIdsToSet(setSelectedLeftoverIds, ids)}
            onClearBatchLeftovers={(ids) => removeIdsFromSet(setSelectedLeftoverIds, ids)}
            onQuickCleanLeftover={(item) => {
              handleOpenLeftoversReview([item.component.id]);
            }}
            onScanLeftovers={async () => setLeftovers(await cleanApi.scanAppLeftovers())}
            onRevealPath={(p) => cleanApi.revealInFileManager(p)}
            onOpenReview={handleOpenLeftoversReview}
            t={t}
          />
        )}

        {activeTab === "developer" && (
          <DeveloperCleanPage
            artifacts={scan?.developer_artifacts ?? []}
            selectedIds={selectedFileIds}
            totalPlanCount={currentPlan.items.length}
            totalPlanBytes={totalSelectedBytes}
            onToggleFile={(id) => toggleInSet(setSelectedFileIds, id)}
            onSelectBatchFiles={(ids) => addIdsToSet(setSelectedFileIds, ids)}
            onClearBatchFiles={(ids) => removeIdsFromSet(setSelectedFileIds, ids)}
            onRevealPath={(p) => cleanApi.revealInFileManager(p)}
            onCleanSingleFile={(f) => handleOpenFilesReview([f.id])}
            onOpenReview={handleOpenFilesReview}
            t={t}
          />
        )}

        {activeTab === "startup" && (
          <StartupPage
            onRevealPath={(p) => cleanApi.revealInFileManager(p)}
            t={t}
          />
        )}

        {activeTab === "history" && (
          <HistoryPage
            runs={history}
            onClearHistory={async () => {
              await cleanApi.clearCleanupHistory();
              setHistory([]);
            }}
            onRestoreItem={async (path, trashedPath) => {
              const ok = await cleanApi.restoreTrashedItem(path, trashedPath);
              if (ok) {
                const info = await cleanApi.getPlatformInfo();
                setDrives(info.drives);
                setTrashSizeBytes(info.trash_size_bytes ?? 0);
              }
              return ok;
            }}
            t={t}
          />
        )}

        {activeTab === "settings" && (
          <SettingsPage
            settings={settings}
            capabilities={capabilities}
            pinnedApps={apps.filter((a) => a.is_pinned)}
            onUpdateSettings={handleUpdateSettings}
            onUnpinApp={handleTogglePin}
            onPickFolder={() => cleanApi.pickFolderDialog()}
            t={t}
          />
        )}
        </Suspense>
      </main>

      <ReviewModal
        open={reviewOpen}
        plan={reviewPlan ?? currentPlan}
        summary={reviewSummary}
        error={reviewError}
        previewing={reviewPreviewing}
        permanentDelete={reviewPermanentDelete}
        onTogglePermanentDelete={handleTogglePermanentDelete}
        t={t}
        onClose={closeReview}
        onConfirm={handleConfirmRun}
        onRemoveItem={handleRemoveReviewItem}
      />

      <QueueModal
        open={queueOpen}
        running={queueRunning}
        record={queueRecord}
        totalItems={queueTotalCount}
        liveEvents={liveJobEvents}
        postUninstallLeftovers={postUninstallLeftovers}
        t={t}
        onStop={() => cleanApi.stopCleanupRun()}
        onSkip={() => cleanApi.skipCurrentItem()}
        onResume={async (runId) => {
          setQueueRunning(true);
          try {
            const rec = await cleanApi.resumeCleanupRun(runId);
            setQueueRecord(rec);
          } finally {
            setQueueRunning(false);
          }
        }}
        onReviewLeftovers={(items) => {
          setQueueOpen(false);
          setSelectedLeftoverIds(
            new Set(items.filter((i) => i.component.selected_by_default).map((i) => i.component.id))
          );
          setActiveTab("leftovers");
        }}
        onClose={() => setQueueOpen(false)}
      />
      <ArchiveInspectorModal
        path={archiveInspectPath}
        onClose={() => setArchiveInspectPath(null)}
        t={t}
      />

      <nav
        aria-label={t.nav.mobileNavigation}
        className="md:hidden z-20 grid shrink-0 grid-cols-4 gap-1 border-t border-slate-200 bg-white/95 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur dark:border-slate-800 dark:bg-slate-900/95"
      >
        {mobileTabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? "page" : undefined}
              aria-label={`${tab.label} · Điều hướng`}
              onClick={() => {
                setActiveTab(tab.id);
                setMobileMenuOpen(false);
              }}
              className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 text-xs font-medium transition-colors active:scale-95 ${
                active
                  ? "text-blue-700 dark:text-blue-300"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              {tab.icon}
              <span className="max-w-full truncate">{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          aria-expanded={mobileMenuOpen}
          aria-label={t.nav.more}
          onClick={() => setMobileMenuOpen(true)}
          className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 text-xs font-medium transition-colors active:scale-95 ${
            mobileMenuOpen || !mobileTabs.some((tab) => tab.id === activeTab)
              ? "text-blue-700 dark:text-blue-300"
              : "text-slate-500 dark:text-slate-400"
          }`}
        >
          <Menu className="h-5 w-5" />
          <span className="max-w-full truncate">{t.nav.more}</span>
        </button>
      </nav>
    </div>
  );
}

export default App;

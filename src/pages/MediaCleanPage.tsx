import React, { useEffect, useMemo, useState } from "react";
import {
  Camera,
  Clock,
  FolderOpen,
  FolderPlus,
  FolderTree,
  Images,
  Layers,
  LayoutGrid,
  Lock,
  Music,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Video,
} from "lucide-react";
import type {
  FileEntry,
  MediaSummary,
  PlatformKind,
  SimilarPhotoGroup,
} from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";
import { isPathProtectedByFolder } from "../utils/folders";
import { BulkActionBar } from "../components/BulkActionBar";
import { FolderFileTree } from "../components/FolderFileTree";
import { LazyMediaThumb } from "../components/LazyMediaThumb";

type MediaSubTab =
  | "all"
  | "stale"
  | "photos"
  | "screenshots"
  | "videos"
  | "similar"
  | "audio";

type MediaSortBy = "oldest_unused" | "largest" | "newest";

interface MediaCleanPageProps {
  mediaItems: FileEntry[];
  mediaSummary?: MediaSummary;
  similarGroups: SimilarPhotoGroup[];
  selectedIds: Set<string>;
  totalPlanCount: number;
  totalPlanBytes: number;
  hasFullDiskAccess: boolean;
  platform: PlatformKind;
  scannedRoots: string[];
  protectedFolders?: string[];
  onToggleProtectFolder?: (folderPath: string) => void;
  onOpenFullDiskAccess: () => void;
  onRefreshPermissionsAndScan: () => void;
  onPickAndScanFolder: () => void;
  onToggleFile: (id: string) => void;
  onSelectBatchFiles: (ids: string[]) => void;
  onClearBatchFiles: (ids: string[]) => void;
  onRevealPath: (path: string) => void;
  onCleanSingleFile: (file: FileEntry) => void;
  onOpenReview: (fileIds: string[]) => void;
  t: Translations;
}

const PAGE_SIZE = 40;
const DAY_MS = 24 * 60 * 60 * 1000;

function lastUsedTimestamp(f: FileEntry): number | null {
  const iso = f.last_used_at ?? f.modified_at;
  if (!iso) return null;
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? null : ts;
}

function unusedDaysOf(f: FileEntry): number {
  const ts = lastUsedTimestamp(f);
  if (ts === null) return 0;
  return Math.max(0, Math.floor((Date.now() - ts) / DAY_MS));
}

function formatUnusedLabel(f: FileEntry, t: Translations): string {
  const iso = f.last_used_at ?? f.modified_at;
  if (!iso) return "";
  const days = unusedDaysOf(f);
  if (days === 0) return t.common.today;
  if (days >= 30) return t.media.notUsedFor.replace("{days}", String(days));
  return t.common.daysAgo.replace("{days}", String(days));
}

function parentFolderHint(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 1) return path;
  return parts.slice(-3, -1).join("/");
}

function isVideoEntry(f: FileEntry): boolean {
  return f.category === "ScreenRecording" || f.category === "LargeVideo";
}

export const MediaCleanPage: React.FC<MediaCleanPageProps> = ({
  mediaItems,
  mediaSummary,
  similarGroups,
  selectedIds,
  totalPlanCount,
  totalPlanBytes,
  hasFullDiskAccess,
  platform,
  scannedRoots,
  protectedFolders = [],
  onToggleProtectFolder,
  onOpenFullDiskAccess,
  onRefreshPermissionsAndScan,
  onPickAndScanFolder,
  onToggleFile,
  onSelectBatchFiles,
  onClearBatchFiles,
  onRevealPath,
  onCleanSingleFile,
  onOpenReview,
  t,
}) => {
  const [subTab, setSubTab] = useState<MediaSubTab>("all");
  const [query, setQuery] = useState("");
  const [minUnusedDays, setMinUnusedDays] = useState<number>(0);
  const [minSizeBytes, setMinSizeBytes] = useState<number>(0);
  const [videoTypeFilter, setVideoTypeFilter] = useState<"all" | "recordings" | "large">("all");
  const [sortBy, setSortBy] = useState<MediaSortBy>("oldest_unused");
  const [viewMode, setViewMode] = useState<"tree" | "grid">("tree");
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [subTab, query, minUnusedDays, minSizeBytes, videoTypeFilter, sortBy]);

  const handleSelectSubTab = (next: MediaSubTab) => {
    setSubTab(next);
    if (next === "stale") {
      setMinUnusedDays((d) => (d >= 90 ? d : 90));
      setSortBy("oldest_unused");
    } else if (next !== "similar" && subTab === "stale") {
      setMinUnusedDays(0);
    }
  };

  const photos = useMemo(
    () => mediaItems.filter((i) => i.category === "Photo"),
    [mediaItems]
  );
  const screenshots = useMemo(
    () => mediaItems.filter((i) => i.category === "Screenshot"),
    [mediaItems]
  );
  const videos = useMemo(
    () => mediaItems.filter(isVideoEntry),
    [mediaItems]
  );
  const audioFiles = useMemo(
    () => mediaItems.filter((i) => i.category === "LargeAudio"),
    [mediaItems]
  );
  const staleItems = useMemo(
    () => mediaItems.filter((i) => unusedDaysOf(i) >= 90),
    [mediaItems]
  );

  const normalizedQuery = query.trim().toLowerCase();

  const filteredMedia = useMemo(() => {
    if (subTab === "similar") return [];
    const base =
      subTab === "all"
        ? mediaItems
        : subTab === "stale"
          ? mediaItems
          : subTab === "photos"
            ? photos
            : subTab === "screenshots"
              ? screenshots
              : subTab === "videos"
                ? videos
                : audioFiles;

    const effectiveMinDays = subTab === "stale" ? Math.max(90, minUnusedDays) : minUnusedDays;

    const list = base.filter((f) => {
      if (subTab === "videos") {
        if (videoTypeFilter === "recordings" && f.category !== "ScreenRecording") return false;
        if (videoTypeFilter === "large" && f.category !== "LargeVideo") return false;
      }
      if (effectiveMinDays > 0 && unusedDaysOf(f) < effectiveMinDays) {
        return false;
      }
      if (minSizeBytes > 0 && f.size_bytes < minSizeBytes) {
        return false;
      }
      if (normalizedQuery && !f.path.toLowerCase().includes(normalizedQuery)) {
        return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === "largest") {
        return b.size_bytes - a.size_bytes;
      }
      const aTs = lastUsedTimestamp(a) ?? Number.MAX_SAFE_INTEGER;
      const bTs = lastUsedTimestamp(b) ?? Number.MAX_SAFE_INTEGER;
      if (sortBy === "newest") {
        return (lastUsedTimestamp(b) ?? 0) - (lastUsedTimestamp(a) ?? 0);
      }
      if (aTs !== bTs) return aTs - bTs;
      return b.size_bytes - a.size_bytes;
    });
    return sorted;
  }, [
    subTab,
    mediaItems,
    photos,
    screenshots,
    videos,
    audioFiles,
    videoTypeFilter,
    minUnusedDays,
    minSizeBytes,
    normalizedQuery,
    sortBy,
  ]);

  const filteredSimilarGroups = useMemo(() => {
    if (!normalizedQuery) return similarGroups;
    return similarGroups.filter((g) =>
      g.files.some((f) => f.path.toLowerCase().includes(normalizedQuery))
    );
  }, [similarGroups, normalizedQuery]);

  const currentItems: FileEntry[] = useMemo(() => {
    if (subTab === "similar") {
      return filteredSimilarGroups.flatMap((g) => g.files);
    }
    return filteredMedia;
  }, [subTab, filteredMedia, filteredSimilarGroups]);

  const staleThresholdDays = subTab === "screenshots" ? 30 : 90;
  const staleQuickIds = useMemo(
    () =>
      filteredMedia
        .filter(
          (f) =>
            f.risk !== "Protected" &&
            !isPathProtectedByFolder(f.path, protectedFolders) &&
            unusedDaysOf(f) >= staleThresholdDays
        )
        .map((f) => f.id),
    [filteredMedia, staleThresholdDays, protectedFolders]
  );

  const actionableIds = useMemo(
    () =>
      currentItems
        .filter(
          (f) =>
            f.risk !== "Protected" &&
            !isPathProtectedByFolder(f.path, protectedFolders)
        )
        .map((f) => f.id),
    [currentItems, protectedFolders]
  );

  const pageSelected = currentItems.filter((f) => selectedIds.has(f.id));
  const pageSelectedBytes = pageSelected.reduce((s, f) => s + f.size_bytes, 0);

  const totalMediaCount = mediaSummary?.total_count ?? mediaItems.length;
  const totalMediaBytes =
    mediaSummary?.total_bytes ?? mediaItems.reduce((s, f) => s + f.size_bytes, 0);

  const staleCount = mediaSummary?.unused_90d_count ?? staleItems.length;
  const staleBytes =
    mediaSummary?.unused_90d_bytes ?? staleItems.reduce((s, f) => s + f.size_bytes, 0);

  const photoCount = mediaSummary?.photo_count ?? photos.length;
  const photoBytes =
    mediaSummary?.photo_bytes ?? photos.reduce((s, f) => s + f.size_bytes, 0);

  const screenshotCount = mediaSummary?.screenshot_count ?? screenshots.length;
  const screenshotBytes =
    mediaSummary?.screenshot_bytes ?? screenshots.reduce((s, f) => s + f.size_bytes, 0);

  const videoCount =
    ((mediaSummary?.screen_recording_count ?? 0) + (mediaSummary?.video_count ?? 0)) ||
    videos.length;
  const videoBytes =
    ((mediaSummary?.screen_recording_bytes ?? 0) + (mediaSummary?.video_bytes ?? 0)) ||
    videos.reduce((s, f) => s + f.size_bytes, 0);

  const audioCount = mediaSummary?.audio_count ?? audioFiles.length;
  const audioBytes =
    mediaSummary?.audio_bytes ?? audioFiles.reduce((s, f) => s + f.size_bytes, 0);

  const pagedMedia = filteredMedia.slice(0, visibleCount);
  const pagedSimilarGroups = filteredSimilarGroups.slice(0, visibleCount);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t.media.title}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t.media.subtitle}
          </p>
          {scannedRoots.length > 0 && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate max-w-3xl" title={scannedRoots.join(", ")}>
              <span className="font-medium text-slate-600 dark:text-slate-300">{t.media.scannedRootsLabel}</span>{" "}
              {scannedRoots.join(" · ")}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={onPickAndScanFolder}
          className="px-3.5 py-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/40 text-blue-800 dark:text-blue-300 font-semibold text-xs flex items-center gap-2 shrink-0"
        >
          <FolderPlus className="w-4 h-4" />
          {t.media.scanFolderBtn}
        </button>
      </div>

      {/* macOS Full Disk Access prompt inside Media Clean when personal folders aren't readable */}
      {platform === "MacOS" && !hasFullDiskAccess && (
        <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-indigo-900 dark:text-indigo-200 max-w-2xl">
            <ShieldCheck className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-semibold text-sm">{t.media.fdaMissingTitle}</div>
              <p className="text-indigo-800/80 dark:text-indigo-300/80">
                {t.media.fdaMissingDesc}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenFullDiskAccess}
              className="px-3 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-semibold text-xs"
            >
              {t.media.fdaOpenBtn}
            </button>
            <button
              type="button"
              onClick={onRefreshPermissionsAndScan}
              className="px-3 py-1.5 rounded-xl border border-indigo-500/40 text-indigo-700 dark:text-indigo-300 text-xs flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" /> {t.media.fdaRescanBtn}
            </button>
          </div>
        </div>
      )}

      {/* Apple Photos Library protection banner */}
      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
        <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        <span>{t.media.photosLibraryNotice}</span>
      </div>

      {totalMediaCount > mediaItems.length && (
        <div className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
          {t.media.cappedNotice
            .replace("{shown}", mediaItems.length.toLocaleString())
            .replace("{total}", totalMediaCount.toLocaleString())}
        </div>
      )}

      {/* 7 Sub-tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {[
          {
            id: "all" as const,
            label: t.media.tabAll,
            icon: <Layers className="w-3.5 h-3.5" />,
            meta: `${totalMediaCount} • ${formatBytes(totalMediaBytes)}`,
          },
          {
            id: "stale" as const,
            label: t.media.tabStale,
            icon: <Clock className="w-3.5 h-3.5" />,
            meta: `${staleCount} • ${formatBytes(staleBytes)}`,
          },
          {
            id: "photos" as const,
            label: t.media.tabPhotos,
            icon: <Images className="w-3.5 h-3.5" />,
            meta: `${photoCount} • ${formatBytes(photoBytes)}`,
          },
          {
            id: "screenshots" as const,
            label: t.media.tabScreenshots,
            icon: <Camera className="w-3.5 h-3.5" />,
            meta: `${screenshotCount} • ${formatBytes(screenshotBytes)}`,
          },
          {
            id: "videos" as const,
            label: t.media.tabVideos,
            icon: <Video className="w-3.5 h-3.5" />,
            meta: `${videoCount} • ${formatBytes(videoBytes)}`,
          },
          {
            id: "similar" as const,
            label: t.media.tabSimilar,
            icon: <Images className="w-3.5 h-3.5" />,
            meta: `${similarGroups.length} nhóm • ${t.common.manualOnly}`,
          },
          {
            id: "audio" as const,
            label: t.media.tabAudio,
            icon: <Music className="w-3.5 h-3.5" />,
            meta: `${audioCount} • ${formatBytes(audioBytes)}`,
          },
        ].map((tabItem) => (
          <button
            key={tabItem.id}
            type="button"
            onClick={() => handleSelectSubTab(tabItem.id)}
            className={`p-2.5 rounded-xl border text-left transition ${
              subTab === tabItem.id
                ? "bg-blue-500/15 border-blue-500/40 text-blue-800 dark:text-blue-300"
                : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700"
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold truncate">
              {tabItem.icon}
              <span className="truncate">{tabItem.label}</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
              {tabItem.meta}
            </div>
          </button>
        ))}
      </div>

      {/* Filters bar */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.media.searchPlaceholder}
              aria-label={t.media.searchPlaceholder}
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          {subTab !== "similar" && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode("tree")}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 ${
                    viewMode === "tree"
                      ? "bg-blue-500/20 text-blue-700 dark:text-blue-300"
                      : "text-slate-600 dark:text-slate-400"
                  }`}
                >
                  <FolderTree className="w-3.5 h-3.5" /> {t.folders.viewTree}
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 ${
                    viewMode === "grid"
                      ? "bg-blue-500/20 text-blue-700 dark:text-blue-300"
                      : "text-slate-600 dark:text-slate-400"
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" /> {t.folders.viewGrid}
                </button>
              </div>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as MediaSortBy)}
                aria-label="Sort media"
                className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200"
              >
                <option value="oldest_unused">{t.media.sortOldestUnused}</option>
                <option value="largest">{t.media.sortLargest}</option>
                <option value="newest">{t.media.sortNewest}</option>
              </select>
            </div>
          )}
        </div>

        {subTab !== "similar" && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Unused duration pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { days: 0, label: t.media.unusedAll },
                { days: 30, label: t.media.unused30 },
                { days: 60, label: t.media.unused60 },
                { days: 90, label: t.media.unused90 },
                { days: 180, label: t.media.unused180 },
                { days: 365, label: t.media.unused365 },
              ].map((opt) => {
                const activeDays = subTab === "stale" ? Math.max(90, minUnusedDays) : minUnusedDays;
                const disabled = subTab === "stale" && opt.days < 90;
                return (
                  <button
                    key={opt.days}
                    type="button"
                    disabled={disabled}
                    onClick={() => setMinUnusedDays(opt.days)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                      activeDays === opt.days
                        ? "bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/40"
                        : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 disabled:opacity-40"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Minimum size pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { bytes: 0, label: t.media.sizeAll },
                { bytes: 500 * 1024, label: "≥ 500 KB" },
                { bytes: 5 * 1024 * 1024, label: "≥ 5 MB" },
                { bytes: 50 * 1024 * 1024, label: "≥ 50 MB" },
                { bytes: 200 * 1024 * 1024, label: "≥ 200 MB" },
              ].map((sz) => (
                <button
                  key={sz.bytes}
                  type="button"
                  onClick={() => setMinSizeBytes(sz.bytes)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                    minSizeBytes === sz.bytes
                      ? "bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/40"
                      : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800"
                  }`}
                >
                  {sz.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {subTab === "videos" && (
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: "all" as const, label: t.media.videoAllTypes },
              { key: "recordings" as const, label: t.media.videoRecordingsOnly },
              { key: "large" as const, label: t.media.videoLargeOnly },
            ].map((kindOpt) => (
              <button
                key={kindOpt.key}
                type="button"
                onClick={() => setVideoTypeFilter(kindOpt.key)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                  videoTypeFilter === kindOpt.key
                    ? "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/40"
                    : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800"
                }`}
              >
                {kindOpt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bulk action bar (Similar photos has NO auto/bulk select!) */}
      <BulkActionBar
        t={t}
        pageSelectedCount={pageSelected.length}
        pageSelectedBytes={pageSelectedBytes}
        totalPlanCount={totalPlanCount}
        totalPlanBytes={totalPlanBytes}
        onSelectSafe={
          subTab !== "similar" && staleQuickIds.length > 0
            ? () => onSelectBatchFiles(staleQuickIds)
            : undefined
        }
        safeLabel={`${
          subTab === "screenshots" ? t.media.selectOldScreenshots : t.media.selectUnused90
        } (${staleQuickIds.length})`}
        onSelectAll={
          subTab !== "similar" && actionableIds.length > 0
            ? () => onSelectBatchFiles(actionableIds)
            : undefined
        }
        selectAllLabel={`${t.bulk.selectAll} (${actionableIds.length})`}
        onClearAll={() => onClearBatchFiles(actionableIds)}
        onOpenReview={() => onOpenReview(pageSelected.map((f) => f.id))}
      />

      {/* Content */}
      {subTab === "similar" ? (
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200">
            {t.media.similarManualNotice}
          </div>
          {pagedSimilarGroups.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500 dark:text-slate-400">
              {t.media.empty}
            </div>
          ) : (
            pagedSimilarGroups.map((g) => (
              <div
                key={g.group_id}
                className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="text-xs text-slate-700 dark:text-slate-300 font-semibold">
                  Độ tương đồng ~{g.similarity_score.toFixed(1)}%
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {g.files.map((f) => (
                    <div
                      key={f.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2"
                    >
                      <LazyMediaThumb path={f.path} kind="image" className="h-32 w-full" />
                      <div className="flex items-center justify-between gap-3">
                        <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(f.id)}
                            onChange={() => onToggleFile(f.id)}
                            className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-blue-500"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                              {f.path.split(/[\\/]/).pop()}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {f.image_width && f.image_height
                                ? `${f.image_width}×${f.image_height} • `
                                : ""}
                              {f.size_bytes > 0 ? formatBytes(f.size_bytes) : t.common.unknownSize}
                            </div>
                          </div>
                        </label>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {f.risk !== "Protected" && (
                            <button
                              type="button"
                              aria-label={`${t.leftovers.clean} ${f.path.split(/[\\/]/).pop() ?? f.path}`}
                              onClick={() => onCleanSingleFile(f)}
                              className="px-2 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" /> {t.leftovers.clean}
                            </button>
                          )}
                          <button
                            type="button"
                            title={t.common.reveal}
                            onClick={() => onRevealPath(f.path)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      ) : viewMode === "tree" ? (
        filteredMedia.length === 0 ? (
          <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500 dark:text-slate-400">
            {t.media.empty}
          </div>
        ) : (
          <FolderFileTree
            files={filteredMedia}
            selectedIds={selectedIds}
            protectedFolders={protectedFolders}
            onToggleFile={onToggleFile}
            onSelectBatchFiles={onSelectBatchFiles}
            onClearBatchFiles={onClearBatchFiles}
            onToggleProtectFolder={onToggleProtectFolder ?? (() => {})}
            onCleanSingleFile={onCleanSingleFile}
            onCleanFolderFiles={onOpenReview}
            onRevealPath={onRevealPath}
            t={t}
          />
        )
      ) : (
        <>
          {pagedMedia.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500 dark:text-slate-400">
              {t.media.empty}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {pagedMedia.map((f) => {
                const checked = selectedIds.has(f.id);
                const days = unusedDaysOf(f);
                const isVideo = isVideoEntry(f);
                const isAudio = f.category === "LargeAudio";
                const fileProtected =
                  f.risk === "Protected" ||
                  isPathProtectedByFolder(f.path, protectedFolders);
                return (
                  <div
                    key={f.id}
                    className={`p-3 rounded-xl border transition space-y-2.5 ${
                      fileProtected
                        ? "bg-amber-500/5 border-amber-500/30 opacity-85"
                        : checked
                          ? "bg-blue-500/5 border-blue-500/40"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    {isAudio ? (
                      <div className="h-32 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 flex flex-col items-center justify-center gap-1.5 text-blue-600 dark:text-blue-400">
                        <Music className="w-8 h-8" />
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {f.path.split(".").pop()?.toUpperCase()}
                        </span>
                      </div>
                    ) : (
                      <LazyMediaThumb
                        path={f.path}
                        kind={isVideo ? "video" : "image"}
                        className="h-32 w-full"
                      />
                    )}
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex items-start gap-2 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={fileProtected}
                          checked={checked}
                          onChange={() => onToggleFile(f.id)}
                          className="mt-0.5 rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-blue-500"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {f.path.split(/[\\/]/).pop()}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                              {f.size_bytes > 0 ? formatBytes(f.size_bytes) : t.common.unknownSize}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                              {t.categories[f.category]}
                            </span>
                            {fileProtected && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300">
                                <Lock className="w-2.5 h-2.5" /> {t.folders.protected}
                              </span>
                            )}
                            {days >= 30 && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300">
                                {days}d
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {f.image_width && f.image_height
                              ? `${f.image_width}×${f.image_height} • `
                              : ""}
                            {formatUnusedLabel(f, t)}
                          </div>
                          <div
                            className="text-[10px] text-slate-400 dark:text-slate-500 truncate"
                            title={f.path}
                          >
                            {parentFolderHint(f.path)}
                          </div>
                        </div>
                      </label>
                      <div className="flex items-center gap-1 shrink-0">
                        {!fileProtected && (
                          <button
                            type="button"
                            aria-label={`${t.leftovers.clean} ${f.path.split(/[\\/]/).pop() ?? f.path}`}
                            onClick={() => onCleanSingleFile(f)}
                            className="px-2 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" /> {t.leftovers.clean}
                          </button>
                        )}
                        <button
                          type="button"
                          title={t.common.reveal}
                          onClick={() => onRevealPath(f.path)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredMedia.length > visibleCount && (
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {t.media.totalShown
                  .replace("{shown}", String(pagedMedia.length))
                  .replace("{total}", String(filteredMedia.length))}
              </span>
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                className="px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500/40"
              >
                {t.media.loadMore.replace(
                  "{count}",
                  String(Math.min(PAGE_SIZE, filteredMedia.length - visibleCount))
                )}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

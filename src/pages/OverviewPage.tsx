import React, { useState } from "react";
import {
  AlertTriangle,
  HardDrive,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Sparkles,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type {
  AppSettings,
  DriveInfo,
  EmptyTrashResult,
  FreeUpSuggestion,
  LeftoverDto,
  NavTab,
  PlatformKind,
  ScanOutput,
  ScanProgress,
} from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";
import { isFolderBlockedForDelete } from "../utils/folders";

interface OverviewPageProps {
  drives: DriveInfo[];
  trashSizeBytes: number;
  hasFullDiskAccess: boolean;
  platform: PlatformKind;
  scan: ScanOutput | null;
  leftovers: LeftoverDto[];
  selectedFileIds: Set<string>;
  selectedLeftoverIds: Set<string>;
  totalPlanCount: number;
  totalPlanBytes: number;
  scanning: boolean;
  scanError: string | null;
  scanProgress: ScanProgress | null;
  settings: AppSettings;
  freeUpSuggestion: FreeUpSuggestion | null;
  includeReviewInFreeUp: boolean;
  onToggleIncludeReview: (val: boolean) => void;
  onOpenFullDiskAccess: () => void;
  onRefreshPermissionsAndScan: () => void;
  onSelectBatchFiles: (ids: string[]) => void;
  onClearBatchFiles: (ids: string[]) => void;
  onSelectBatchLeftovers: (ids: string[]) => void;
  onClearBatchLeftovers: (ids: string[]) => void;
  onOpenReview: () => void;
  onEmptyTrash?: () => Promise<EmptyTrashResult | void>;
  onComputeFreeUp: (gb: number) => void;
  onApplyFreeUp: (
    itemIds: string[],
    appCacheIds: string[],
    appIds: string[]
  ) => void;
  onScan: () => void;
  activeScanScope?: string[] | null;
  onScanDrive?: (mountPoint: string) => void;
  onCancelScan: () => void;
  onNavigate: (tab: NavTab) => void;
  t: Translations;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  drives,
  trashSizeBytes,
  hasFullDiskAccess,
  platform,
  scan,
  leftovers,
  selectedFileIds,
  selectedLeftoverIds,
  totalPlanCount,
  totalPlanBytes,
  scanning,
  scanError,
  scanProgress,
  settings,
  freeUpSuggestion,
  includeReviewInFreeUp,
  onToggleIncludeReview,
  onOpenFullDiskAccess,
  onRefreshPermissionsAndScan,
  onSelectBatchFiles,
  onClearBatchFiles,
  onSelectBatchLeftovers,
  onClearBatchLeftovers,
  onOpenReview,
  onEmptyTrash,
  onComputeFreeUp,
  onApplyFreeUp,
  onScan,
  activeScanScope,
  onScanDrive,
  onCancelScan,
  onNavigate,
  t,
}) => {
  const [customGb, setCustomGb] = useState("");
  const [selectedGb, setSelectedGb] = useState<number>(10);
  const [showTargetFilter, setShowTargetFilter] = useState(false);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const [emptyingTrash, setEmptyingTrash] = useState(false);
  const [emptiedFreedBytes, setEmptiedFreedBytes] = useState<number | null>(null);

  const protectedFolders = settings.protected_folders ?? [];

  const junkBytes =
    scan?.smart_clean_files
      .filter((f) => f.risk === "Low" && !isFolderBlockedForDelete(f.path, protectedFolders))
      .reduce((s, f) => s + f.size_bytes, 0) ?? 0;

  const dupBytes =
    scan?.duplicate_groups.reduce(
      (s, g) =>
        s +
        g.files
          .filter(
            (f) =>
              !f.is_kept_copy &&
              f.risk === "Low" &&
              !isFolderBlockedForDelete(f.path, protectedFolders)
          )
          .reduce((a, b) => a + b.size_bytes, 0),
      0
    ) ?? 0;

  const devBytes =
    scan?.developer_artifacts
      .filter(
        (f) =>
          !f.is_active_project &&
          f.risk === "Low" &&
          !isFolderBlockedForDelete(f.path, protectedFolders)
      )
      .reduce((s, f) => s + f.size_bytes, 0) ?? 0;

  const mediaBytes =
    scan?.media_summary?.total_bytes ??
    (scan?.media_items?.reduce((s, f) => s + f.size_bytes, 0) ?? 0);
  const mediaCount =
    scan?.media_summary?.total_count ?? scan?.media_items?.length ?? 0;

  const docBytes =
    scan?.document_summary?.total_bytes ??
    (scan?.document_items?.reduce((s, f) => s + f.size_bytes, 0) ?? 0);
  const docCount =
    scan?.document_summary?.total_count ?? scan?.document_items?.length ?? 0;
  const extractedArchiveCount =
    scan?.document_summary?.extracted_archive_count ?? 0;
  const docUnused90Count = scan?.document_summary?.unused_90d_count ?? 0;

  const lowRiskCandidates = new Map<string, number>();
  for (const file of [
    ...(scan?.smart_clean_files.filter((f) => f.risk === "Low") ?? []),
    ...(scan?.duplicate_groups.flatMap((g) => g.files.filter((f) => !f.is_kept_copy && f.risk === "Low")) ?? []),
    ...(scan?.developer_artifacts.filter((f) => !f.is_active_project && f.risk === "Low") ?? []),
  ]) {
    lowRiskCandidates.set(file.path, Math.max(lowRiskCandidates.get(file.path) ?? 0, file.size_bytes));
  }
  for (const leftover of leftovers.filter((item) => item.component.risk === "Low")) {
    lowRiskCandidates.set(leftover.component.path, Math.max(
      lowRiskCandidates.get(leftover.component.path) ?? 0,
      leftover.component.size_bytes
    ));
  }
  const totalReclaimable = Array.from(lowRiskCandidates.values()).reduce((sum, bytes) => sum + bytes, 0);

  const lowSpaceDrives = drives.filter((d) => {
    if (!settings.storage_monitor_enabled || d.total_bytes === 0) return false;
    const usedPct = ((d.total_bytes - d.free_bytes) / d.total_bytes) * 100;
    return usedPct >= settings.storage_alert_threshold_percent;
  });

  const totalSuggestedCount =
    (freeUpSuggestion?.selected_item_ids.length ?? 0) +
    (freeUpSuggestion?.suggested_app_cache_ids?.length ?? 0) +
    (freeUpSuggestion?.suggested_app_ids?.length ?? 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t.overview.title}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t.common.offlineNotice}
            {scan?.scanned_at && (
              <span className="ml-2 text-slate-400 dark:text-slate-500">
                • {t.overview.cachedScanLabel}{" "}
                {new Date(scan.scanned_at).toLocaleString(t.common.locale)}
              </span>
            )}
          </p>
        </div>
        {scanning ? (
          <button
            type="button"
            onClick={onCancelScan}
            className="px-4 py-2.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-700 dark:text-rose-300 font-semibold text-sm flex items-center gap-2"
          >
            <Square className="w-4 h-4" /> {t.common.cancelScan}
          </button>
        ) : (
          <button
            type="button"
            onClick={onScan}
            className="px-5 py-2.5 rounded-xl bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold text-sm flex items-center gap-2 shadow-lg shadow-blue-500/20"
          >
            <Play className="w-4 h-4" />{" "}
            {scan ? t.common.scanAgain : t.common.scanMachine}
          </button>
        )}
      </div>

      {activeScanScope && activeScanScope.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-blue-500/10 border border-blue-500/35 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-blue-900 dark:text-blue-200 font-medium truncate">
            {t.overview.scopedScanBanner}{" "}
            <strong className="font-semibold">{activeScanScope.join(", ")}</strong>
          </div>
          <button
            type="button"
            disabled={scanning}
            onClick={onScan}
            className="px-3 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-400 disabled:opacity-50 text-slate-950 font-semibold shrink-0"
          >
            {t.overview.rescanPrimary}
          </button>
        </div>
      )}

      {scan && (
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-blue-500/35 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.overview.quickTitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t.overview.quickHint}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const safeFileIds = [
                    ...scan.smart_clean_files
                      .filter((f) => f.risk === "Low" && !isFolderBlockedForDelete(f.path, protectedFolders))
                      .map((f) => f.id),
                    ...scan.duplicate_groups.flatMap((g) =>
                      g.files
                        .filter(
                          (f) =>
                            !f.is_kept_copy &&
                            f.risk === "Low" &&
                            !isFolderBlockedForDelete(f.path, protectedFolders)
                        )
                        .map((f) => f.id)
                    ),
                    ...scan.developer_artifacts
                      .filter(
                        (f) =>
                          !f.is_active_project &&
                          f.risk === "Low" &&
                          !isFolderBlockedForDelete(f.path, protectedFolders)
                      )
                      .map((f) => f.id),
                  ];
                  const safeLeftIds = leftovers
                    .filter((l) => l.component.risk === "Low")
                    .map((l) => l.component.id);
                  onSelectBatchFiles(safeFileIds);
                  onSelectBatchLeftovers(safeLeftIds);
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-medium"
              >
                {t.overview.selectSafe}
              </button>
              <button
                type="button"
                onClick={() => {
                  const allIds = [
                    ...scan.smart_clean_files.map((f) => f.id),
                    ...scan.duplicate_groups.flatMap((g) => g.files.map((f) => f.id)),
                    ...scan.developer_artifacts.map((f) => f.id),
                    ...(scan.media_items ?? []).map((f) => f.id),
                    ...(scan.document_items ?? []).map((f) => f.id),
                  ];
                  onClearBatchFiles(allIds);
                  onClearBatchLeftovers(leftovers.map((l) => l.component.id));
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {t.overview.clearAll}
              </button>
              <button
                type="button"
                disabled={totalPlanCount === 0}
                onClick={onOpenReview}
                className="px-4 py-2 rounded-xl bg-blue-500 hover:bg-blue-400 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-slate-950 font-semibold text-xs"
              >
                {t.overview.reviewSelected} ({totalPlanCount} • {formatBytes(totalPlanBytes)})
              </button>
            </div>
          </div>

          {(() => {
            const safeSmart = scan.smart_clean_files.filter(
              (f) => f.risk === "Low" && !isFolderBlockedForDelete(f.path, protectedFolders)
            );
            const dupRemovable = scan.duplicate_groups.flatMap((g) =>
              g.files.filter(
                (f) =>
                  !f.is_kept_copy &&
                  f.risk === "Low" &&
                  !isFolderBlockedForDelete(f.path, protectedFolders)
              )
            );
            const safeLeftovers = leftovers.filter((l) => l.component.risk === "Low");
            const dormantDev = scan.developer_artifacts.filter(
              (f) =>
                !f.is_active_project &&
                f.risk === "Low" &&
                !isFolderBlockedForDelete(f.path, protectedFolders)
            );

            const groups = [
              {
                key: "smart",
                label: t.overview.groupJunk,
                count: safeSmart.length,
                bytes: safeSmart.reduce((s, f) => s + f.size_bytes, 0),
                checked:
                  safeSmart.length > 0 && safeSmart.every((f) => selectedFileIds.has(f.id)),
                onToggle: (next: boolean) =>
                  next
                    ? onSelectBatchFiles(safeSmart.map((f) => f.id))
                    : onClearBatchFiles(safeSmart.map((f) => f.id)),
                onOpen: () => onNavigate("smart_clean"),
              },
              {
                key: "dup",
                label: t.overview.groupDuplicates,
                count: dupRemovable.length,
                bytes: dupRemovable.reduce((s, f) => s + f.size_bytes, 0),
                checked:
                  dupRemovable.length > 0 &&
                  dupRemovable.every((f) => selectedFileIds.has(f.id)),
                onToggle: (next: boolean) =>
                  next
                    ? onSelectBatchFiles(dupRemovable.map((f) => f.id))
                    : onClearBatchFiles(dupRemovable.map((f) => f.id)),
                onOpen: () => onNavigate("duplicates"),
              },
              {
                key: "left",
                label: t.overview.groupLeftovers,
                count: safeLeftovers.length,
                bytes: safeLeftovers.reduce((s, l) => s + l.component.size_bytes, 0),
                checked:
                  safeLeftovers.length > 0 &&
                  safeLeftovers.every((l) => selectedLeftoverIds.has(l.component.id)),
                onToggle: (next: boolean) =>
                  next
                    ? onSelectBatchLeftovers(safeLeftovers.map((l) => l.component.id))
                    : onClearBatchLeftovers(safeLeftovers.map((l) => l.component.id)),
                onOpen: () => onNavigate("leftovers"),
              },
              {
                key: "dev",
                label: t.overview.groupDormant,
                count: dormantDev.length,
                bytes: dormantDev.reduce((s, f) => s + f.size_bytes, 0),
                checked:
                  dormantDev.length > 0 && dormantDev.every((f) => selectedFileIds.has(f.id)),
                onToggle: (next: boolean) =>
                  next
                    ? onSelectBatchFiles(dormantDev.map((f) => f.id))
                    : onClearBatchFiles(dormantDev.map((f) => f.id)),
                onOpen: () => onNavigate("developer"),
              },
            ];
            const visibleGroups =
              platform === "Ios" ? groups.filter((group) => group.key === "dup") : groups;

            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {visibleGroups.map((g) => (
                  <div
                    key={g.key}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col justify-between gap-2"
                  >
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={g.count === 0}
                        checked={g.checked}
                        onChange={(e) => g.onToggle(e.target.checked)}
                        className="mt-0.5 rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-blue-500"
                      />
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {g.label}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {g.count} mục • {formatBytes(g.bytes)}
                        </div>
                      </div>
                    </label>
                    <button
                      type="button"
                      onClick={g.onOpen}
                      className="text-left text-[11px] text-blue-600 dark:text-blue-400 hover:underline pl-6"
                    >
                      {t.overview.details} →
                    </button>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {platform === "MacOS" && !hasFullDiskAccess && (
        <div className="p-3 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3 text-sm text-indigo-900 dark:text-indigo-200 max-w-2xl">
            <ShieldCheck className="w-5 h-5 text-indigo-500 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold text-sm">
                {t.overview.allowedScan}
              </div>
              <p className="text-indigo-800/80 dark:text-indigo-300/80">
                {t.overview.permissionHint}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenFullDiskAccess}
              className="px-3.5 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-semibold text-xs"
            >
              {t.overview.extendScope}
            </button>
            <button
              type="button"
              onClick={onRefreshPermissionsAndScan}
              className="px-3 py-2 rounded-xl border border-indigo-500/40 text-indigo-700 dark:text-indigo-300 text-xs flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" /> {t.overview.permissionGranted}
            </button>
          </div>
        </div>
      )}

      {scanError && (
        <div className="p-4 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-sm flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 shrink-0" />
          <span>{t.overview.scanError}: {scanError}</span>
        </div>
      )}

      {scanning && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-blue-500/30 text-sm">
          <div className="flex justify-between text-blue-700 dark:text-blue-300 font-medium">
            <span>
              {t.overview.scanProgress} ({scanProgress?.phase ?? t.overview.initialized})...
            </span>
            <span>{(scanProgress?.files_scanned ?? 0).toLocaleString()} files</span>
          </div>
          {scanProgress?.current_path && (
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-1">
              {scanProgress.current_path}
            </div>
          )}
        </div>
      )}

      {lowSpaceDrives.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-3 text-amber-800 dark:text-amber-200 text-sm">
          <AlertTriangle className="w-5 h-5 text-amber-500 dark:text-amber-400 shrink-0" />
          <div>
            <strong>{t.overview.storageAlert}:</strong>{" "}
            {lowSpaceDrives
              .map((d) => {
                const usedPercent = d.total_bytes > 0 ? ((d.total_bytes - d.free_bytes) / d.total_bytes) * 100 : 0;
                return `${d.name} (${usedPercent.toFixed(1)}% ${t.overview.used.toLowerCase()}, ${t.overview.free.toLowerCase()} ${formatBytes(d.free_bytes)}, ${settings.storage_alert_threshold_percent}%)`;
              })
              .join(", ")}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          {drives.map((d) => {
            const used = Math.max(0, d.total_bytes - d.free_bytes);
            const pct =
              d.total_bytes > 0 ? Math.min(100, (used / d.total_bytes) * 100) : 0;
            return (
              <div key={d.id} className="space-y-1.5">
                <div className="flex flex-col gap-2 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <span className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-blue-500 dark:text-blue-400" />
                    {d.name}
                  </span>
                  <div className="flex flex-col items-start gap-2.5 sm:flex-row sm:items-center">
                    <span className="text-slate-500 dark:text-slate-400">
                      {formatBytes(used)} / {formatBytes(d.total_bytes)} ({t.overview.free}{" "}
                      <strong className="whitespace-nowrap text-slate-900 dark:text-slate-200">
                        {formatBytes(d.free_bytes)}
                      </strong>
                      )
                    </span>
                    {onScanDrive && (
                      <button
                        type="button"
                        disabled={scanning}
                        onClick={() => onScanDrive(d.mount_point)}
                        className="min-h-11 px-3 py-2 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-700 dark:text-blue-300 text-[11px] font-medium disabled:opacity-40 shrink-0 sm:min-h-0 sm:px-2.5 sm:py-1"
                      >
                        {t.overview.scanThisDrive}
                      </button>
                    )}
                  </div>
                </div>
                <div className="h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 rounded-full"
                    style={{ width: `${pct.toFixed(1)}%` }}
                  />
                </div>
              </div>
            );
          })}

          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 pt-2">
            {platform !== "Ios" && (
              <button
                type="button"
                onClick={() => onNavigate("smart_clean")}
                className="text-left p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 transition"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {t.nav.smartClean}
                </div>
                <div className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-1">
                  {formatBytes(junkBytes)}
                </div>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate("media")}
              className="text-left p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 transition"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {t.nav.media} ({mediaCount})
              </div>
              <div className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-1">
                {formatBytes(mediaBytes)}
              </div>
              {(scan?.media_summary?.unused_90d_count ?? 0) > 0 && (
                <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                  {scan?.media_summary?.unused_90d_count} lâu chưa dùng
                </div>
              )}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("documents")}
              className="text-left p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 transition"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {t.nav.documents} ({docCount})
              </div>
              <div className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-1">
                {formatBytes(docBytes)}
              </div>
              {extractedArchiveCount > 0 ? (
                <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                  {extractedArchiveCount} {t.documents.extractedBadge.toLowerCase()}
                </div>
              ) : docUnused90Count > 0 ? (
                <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                  {docUnused90Count} lâu chưa dùng
                </div>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("duplicates")}
              className="text-left p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 transition"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {t.nav.duplicates}
              </div>
              <div className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-1">
                {formatBytes(dupBytes)}
              </div>
            </button>
            {platform !== "Ios" && (
              <button
                type="button"
                onClick={() => onNavigate("developer")}
                className="text-left p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/80 transition"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {t.nav.developer}
                </div>
                <div className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-1">
                  {formatBytes(devBytes)}
                </div>
              </button>
            )}
            {platform !== "Ios" && <div className="text-left p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col justify-between gap-2">
              <div>
                <div className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1">
                  <Trash2 className="w-3.5 h-3.5" /> {t.overview.trashPending}
                </div>
                <div className="text-lg font-bold text-amber-800 dark:text-amber-200 mt-1">
                  {hasFullDiskAccess ? formatBytes(trashSizeBytes) : t.overview.needsFullDisk}
                </div>
              </div>
              {hasFullDiskAccess && trashSizeBytes > 0 && onEmptyTrash && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {!confirmEmptyTrash ? (
                    <button
                      type="button"
                      disabled={emptyingTrash}
                      onClick={() => setConfirmEmptyTrash(true)}
                      className="text-[11px] px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-900 dark:text-amber-200 font-semibold"
                    >
                      {t.overview.emptyTrash}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={emptyingTrash}
                        onClick={async () => {
                          setEmptyingTrash(true);
                          try {
                            const res = await onEmptyTrash();
                            if (res && typeof res.freed_bytes === "number") {
                              setEmptiedFreedBytes(res.freed_bytes);
                            }
                          } finally {
                            setEmptyingTrash(false);
                            setConfirmEmptyTrash(false);
                          }
                        }}
                        className="text-[11px] px-2 py-1 rounded bg-rose-500 hover:bg-rose-400 text-white font-semibold"
                      >
                        {t.overview.emptyTrashConfirm}
                      </button>
                      <button
                        type="button"
                        disabled={emptyingTrash}
                        onClick={() => setConfirmEmptyTrash(false)}
                        className="text-[11px] px-2 py-1 rounded border border-amber-500/40 text-amber-800 dark:text-amber-200"
                      >
                        {t.overview.cancelAction}
                      </button>
                    </>
                  )}
                </div>
              )}
              {emptiedFreedBytes !== null && trashSizeBytes === 0 && (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                  {t.overview.emptyTrashDone.replace("{size}", formatBytes(emptiedFreedBytes))}
                </div>
              )}
            </div>}
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-gradient-to-br dark:from-slate-900 dark:to-slate-900/70 border border-blue-500/30 flex flex-col justify-between">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              {t.overview.reclaimableTitle}
            </div>
            <div className="text-4xl font-extrabold text-slate-900 dark:text-slate-100 mt-2">
              {formatBytes(totalReclaimable)}
            </div>
            {activeScanScope && activeScanScope.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-blue-500/10 border border-blue-500/35 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-blue-900 dark:text-blue-200 font-medium truncate">
            {t.overview.scopedScanBanner}{" "}
            <strong className="font-semibold">{activeScanScope.join(", ")}</strong>
          </div>
          <button
            type="button"
            disabled={scanning}
            onClick={onScan}
            className="px-3 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-400 disabled:opacity-50 text-slate-950 font-semibold shrink-0"
          >
            {t.overview.rescanPrimary}
          </button>
        </div>
      )}

      {scan && (
              <div className="text-sm text-slate-600 dark:text-slate-300 mt-3 space-y-2">
                <div className="flex justify-between gap-3"><span>{t.overview.planSelected}</span><strong>{totalPlanCount} {t.common.countItems} · {formatBytes(totalPlanBytes)}</strong></div>
                <div className="flex justify-between gap-3"><span>{t.overview.lowRiskCandidates}</span><strong>{formatBytes(totalReclaimable)}</strong></div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t.overview.reclaimableNote}</p>
                <details className="text-xs text-slate-600 dark:text-slate-300">
                  <summary className="cursor-pointer py-1">{t.overview.scanDetails}</summary>
                  <div className="mt-1 space-y-1 text-slate-500 dark:text-slate-400">
                    <div>{t.overview.scanned}: {scan.files_scanned.toLocaleString()}</div>
                    <div>{t.overview.cloudOnly}: {scan.skipped_cloud_only}</div>
                    <div>{t.overview.hardlinks}: {scan.hardlink_aliases}</div>
                  </div>
                </details>
              </div>
            )}
          </div>
          <div className="mt-4 space-y-2">
            <div className="p-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <UploadCloud className="w-4 h-4 shrink-0 text-blue-500" />
              {t.overview.dragDrop}
            </div>
            {platform !== "Ios" && (
              <button
                type="button"
                onClick={() => onNavigate("uninstaller")}
                className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-sm font-medium border border-slate-200 dark:border-slate-700"
              >
                {t.overview.openUninstaller} →
              </button>
            )}
          </div>
        </div>
      </div>



      {/* Optional post-scan target space quick filter */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-500 dark:text-blue-400" />
              {t.overview.targetFilterTitle}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t.overview.targetFilterHint}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowTargetFilter((v) => !v)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {showTargetFilter ? t.overview.collapseTargetFilter : t.overview.expandTargetFilter}
          </button>
        </div>

        {showTargetFilter && (
          <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {[5, 10, 20].map((gb) => (
                  <button
                    key={gb}
                    type="button"
                    onClick={() => {
                      setSelectedGb(gb);
                      onComputeFreeUp(gb);
                    }}
                    className={`px-4 py-2 rounded-xl text-sm font-semibold border transition ${
                      selectedGb === gb
                        ? "bg-blue-500 text-slate-950 border-blue-400"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    {gb} GB
                  </button>
                ))}
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={customGb}
                    onChange={(e) => setCustomGb(e.target.value)}
                    placeholder={t.overview.customGbPlaceholder}
                    className="w-28 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const n = Number(customGb);
                      if (n > 0) {
                        setSelectedGb(n);
                        onComputeFreeUp(n);
                      }
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-sm text-slate-800 dark:text-slate-200"
                  >
                    {t.overview.calculate}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeReviewInFreeUp}
                  onChange={(e) => onToggleIncludeReview(e.target.checked)}
                  className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-blue-500"
                />
                {t.overview.includeUnusedApps}
              </label>
            </div>

            {freeUpSuggestion && (
              <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                {freeUpSuggestion.tiers_used && freeUpSuggestion.tiers_used.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {freeUpSuggestion.tiers_used.map((tier) => (
                      <span
                        key={tier}
                        className="text-[11px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30"
                      >
                        {tier}
                      </span>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {t.common.estimatedReclaim}
                    </div>
                    <div className="text-lg font-bold text-blue-600 dark:text-blue-400">
                      {formatBytes(freeUpSuggestion.estimated_reclaimable_bytes)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {t.overview.shortfallLabel}
                    </div>
                    <div
                      className={`text-lg font-bold ${
                        freeUpSuggestion.shortfall_bytes > 0
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      {formatBytes(freeUpSuggestion.shortfall_bytes)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {t.overview.decisionsLabel}
                    </div>
                    <div className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      {freeUpSuggestion.decision_count} {t.overview.decisionCount}
                    </div>
                  </div>
                </div>

                {(freeUpSuggestion.items.length > 0 ||
                  (freeUpSuggestion.suggested_apps?.length ?? 0) > 0) && (
                  <div className="space-y-1.5 max-h-52 overflow-y-auto">
                    {freeUpSuggestion.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between text-xs p-2 rounded-lg bg-white dark:bg-slate-900/70"
                      >
                        <span className="truncate text-slate-700 dark:text-slate-300 pr-4">
                          {item.path}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                          {formatBytes(item.size_bytes)}
                        </span>
                      </div>
                    ))}
                    {freeUpSuggestion.suggested_apps?.map((appSug) => (
                      <div
                        key={`${appSug.app_id}-${appSug.action_kind}`}
                        className="flex items-center justify-between text-xs p-2 rounded-lg bg-white dark:bg-slate-900/70 border border-blue-500/20"
                      >
                        <span className="truncate text-slate-800 dark:text-slate-200 pr-4">
                          <strong>{appSug.name}</strong> — {appSug.reason}
                        </span>
                        <span className="font-semibold text-blue-600 dark:text-blue-400 shrink-0">
                          {formatBytes(appSug.bytes)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  disabled={totalSuggestedCount === 0}
                  onClick={() =>
                    onApplyFreeUp(
                      freeUpSuggestion.selected_item_ids,
                      freeUpSuggestion.suggested_app_cache_ids ?? [],
                      freeUpSuggestion.suggested_app_ids ?? []
                    )
                  }
                  className="px-4 py-2 rounded-xl bg-blue-500 hover:bg-blue-400 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 dark:disabled:text-slate-500 text-slate-950 font-semibold text-sm"
                >
                  {t.overview.applySuggestion}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

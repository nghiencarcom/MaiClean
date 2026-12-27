import React, { useState } from "react";
import { CheckCircle2, FolderOpen, Lock, Trash2, Wand2 } from "lucide-react";
import type { DuplicateGroup, FileEntry, PlatformKind, SimilarPhotoGroup } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";
import {
  canToggleDuplicateFile,
  type DuplicateQuickRule,
} from "../store/useCleanStore";
import { BulkActionBar } from "../components/BulkActionBar";
import { LazyMediaThumb } from "../components/LazyMediaThumb";

interface DuplicatesPageProps {
  platform: PlatformKind;
  duplicateGroups: DuplicateGroup[];
  similarGroups: SimilarPhotoGroup[];
  selectedIds: Set<string>;
  totalPlanCount: number;
  totalPlanBytes: number;
  onToggleFile: (id: string) => void;
  onClearBatchFiles: (ids: string[]) => void;
  onApplyQuickRule: (rule: DuplicateQuickRule) => void;
  onRevealPath: (path: string) => void;
  onCleanSingleFile: (file: FileEntry) => void;
  onOpenReview: (fileIds: string[]) => void;
  t: Translations;
}

export const DuplicatesPage: React.FC<DuplicatesPageProps> = ({
  platform,
  duplicateGroups,
  similarGroups,
  selectedIds,
  totalPlanCount,
  totalPlanBytes,
  onToggleFile,
  onClearBatchFiles,
  onApplyQuickRule,
  onRevealPath,
  onCleanSingleFile,
  onOpenReview,
  t,
}) => {
  const [tab, setTab] = useState<"exact" | "similar">("exact");

  const allDupIds = duplicateGroups.flatMap((g) => g.files.map((f) => f.id));
  const selectedDups = duplicateGroups
    .flatMap((g) => g.files)
    .filter((f) => selectedIds.has(f.id));
  const selectedSim = similarGroups
    .flatMap((g) => g.files)
    .filter((f) => selectedIds.has(f.id));

  const pageSelected = tab === "exact" ? selectedDups : selectedSim;
  const pageSelectedBytes = pageSelected.reduce((s, f) => s + f.size_bytes, 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          {t.nav.duplicates}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          {t.duplicates.description}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab("exact")}
            className={`px-4 py-2 rounded-xl text-sm font-medium border ${
              tab === "exact"
                ? "bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/40"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800"
            }`}
          >
            {t.duplicates.exact} ({duplicateGroups.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("similar")}
            className={`px-4 py-2 rounded-xl text-sm font-medium border ${
              tab === "similar"
                ? "bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/40"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800"
            }`}
          >
            {t.duplicates.similar} ({similarGroups.length})
          </button>
        </div>

        {tab === "exact" && duplicateGroups.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 mr-1">
              <Wand2 className="w-3.5 h-3.5 text-blue-500" /> {t.duplicates.quick}:
            </span>
            <button
              type="button"
              onClick={() => onApplyQuickRule("prefer_non_downloads")}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:border-blue-500/50"
            >
              {t.duplicates.removeDownloads}
            </button>
            <button
              type="button"
              onClick={() => onApplyQuickRule("keep_newest")}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:border-blue-500/50"
            >
              {t.duplicates.keepNewest}
            </button>
            <button
              type="button"
              onClick={() => onApplyQuickRule("keep_shortest_path")}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:border-blue-500/50"
            >
              {t.duplicates.keepShortestPath}
            </button>
          </div>
        )}
      </div>

      <BulkActionBar
        t={t}
        pageSelectedCount={pageSelected.length}
        pageSelectedBytes={pageSelectedBytes}
        totalPlanCount={totalPlanCount}
        totalPlanBytes={totalPlanBytes}
        onSelectSafe={
          tab === "exact" && duplicateGroups.length > 0
            ? () => onApplyQuickRule("keep_newest")
            : undefined
        }
        safeLabel={t.duplicates.safeRule}
        onClearAll={() =>
          onClearBatchFiles(
            tab === "exact"
              ? allDupIds
              : similarGroups.flatMap((g) => g.files.map((f) => f.id))
          )
        }
        onOpenReview={() => onOpenReview(pageSelected.map((f) => f.id))}
      />

      {tab === "exact" ? (
        <div className="space-y-4">
          {duplicateGroups.length === 0 ? (
            <div
              role="status"
              className="rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-6 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
            >
              {platform === "Ios" ? t.duplicates.iosScopeNote : t.duplicates.empty}
            </div>
          ) : duplicateGroups.map((group) => (
            <div
              key={group.group_id}
              className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {formatBytes(group.size_bytes)} / bản • {group.files.length} bản
                  </span>
                  {group.byte_verified && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                      <CheckCircle2 className="w-3 h-3" /> {t.common.byteVerified}
                    </span>
                  )}
                </div>
                <span className="text-slate-400 dark:text-slate-500 font-mono">
                  BLAKE3: {group.blake3_hash.slice(0, 16)}…
                </span>
              </div>

              <div className="space-y-2">
                {group.files.map((f) => {
                  const checked = selectedIds.has(f.id);
                  const allowed = canToggleDuplicateFile(group, f.id, selectedIds, !checked);
                  return (
                    <div
                      key={f.id}
                      className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${
                        checked
                          ? "bg-blue-500/5 border-blue-500/30"
                          : "bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-800"
                      }`}
                    >
                      <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!allowed}
                          onChange={() => {
                            if (allowed) onToggleFile(f.id);
                          }}
                          className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-blue-500"
                        />
                        <span className="text-xs text-slate-800 dark:text-slate-200 truncate">
                          {f.path}
                        </span>
                      </label>
                      <div className="flex items-center gap-2 shrink-0">
                        {!checked && !allowed ? (
                          <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                            <Lock className="w-3 h-3" /> {t.common.keptCopy}
                          </span>
                        ) : f.is_kept_copy ? (
                          <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                            {t.common.keptCopy}
                          </span>
                        ) : null}
                        {group.files.length >= 2 && !f.is_kept_copy && f.risk !== "Protected" && (
                          <button
                            type="button"
                            aria-label={`${t.leftovers.clean} ${f.path.split(/[\\/]/).pop() ?? f.path}`}
                            onClick={() => onCleanSingleFile(f)}
                            className="px-2 py-1 rounded bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" /> {t.leftovers.clean}
                          </button>
                        )}
                        <button
                          type="button"
                          title={t.common.reveal}
                          onClick={() => onRevealPath(f.path)}
                          className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200">
            {platform === "Ios"
              ? t.duplicates.iosSimilarScopeNote
              : "Ảnh chỉ tương tự luôn để chọn thủ công và so sánh cạnh nhau — Mai Clean không tự chọn xóa."}
          </div>
          {similarGroups.length === 0 ? (
            <div
              role="status"
              className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
            >
              {t.duplicates.empty}
            </div>
          ) : similarGroups.map((g) => (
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
                    <LazyMediaThumb path={f.path} kind="image" className="h-28 w-full" />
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
                            {formatBytes(f.size_bytes)}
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
          ))}
        </div>
      )}
    </div>
  );
};

import React from "react";
import { Cpu, FolderOpen, Trash2 } from "lucide-react";
import type { FileEntry } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";
import { RiskBadge } from "../components/RiskBadge";
import { BulkActionBar } from "../components/BulkActionBar";

interface DeveloperCleanPageProps {
  artifacts: FileEntry[];
  selectedIds: Set<string>;
  totalPlanCount: number;
  totalPlanBytes: number;
  onToggleFile: (id: string) => void;
  onSelectBatchFiles: (ids: string[]) => void;
  onClearBatchFiles: (ids: string[]) => void;
  onRevealPath: (path: string) => void;
  onCleanSingleFile: (file: FileEntry) => void;
  onOpenReview: (fileIds: string[]) => void;
  t: Translations;
}

export const DeveloperCleanPage: React.FC<DeveloperCleanPageProps> = ({
  artifacts,
  selectedIds,
  totalPlanCount,
  totalPlanBytes,
  onToggleFile,
  onSelectBatchFiles,
  onClearBatchFiles,
  onRevealPath,
  onCleanSingleFile,
  onOpenReview,
  t,
}) => {
  const aiItems = artifacts.filter((a) =>
    a.evidence.some((e) => e.kind === "local_ai_cache")
  );
  const projectItems = artifacts.filter(
    (a) => !a.evidence.some((e) => e.kind === "local_ai_cache")
  );

  const dormantSafeIds = projectItems
    .filter((a) => !a.is_active_project && a.risk === "Low")
    .map((a) => a.id);
  const allDevIds = artifacts.map((a) => a.id);
  const selectedOnPage = artifacts.filter((a) => selectedIds.has(a.id));
  const pageSelectedBytes = selectedOnPage.reduce((s, a) => s + a.size_bytes, 0);

  const renderCard = (a: FileEntry) => (
    <div
      key={a.id}
      className="flex items-start justify-between gap-4 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
    >
      <label className="flex items-start gap-3 min-w-0 flex-1 cursor-pointer">
        <input
          type="checkbox"
          checked={selectedIds.has(a.id)}
          onChange={() => onToggleFile(a.id)}
          className="mt-1 rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-teal-500"
        />
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {a.project_name ?? t.developer.project}
            </span>
            <RiskBadge risk={a.risk} t={t} />
            {a.is_active_project && (
              <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                {t.developer.active.replace("{days}", String(a.project_last_active_days ?? 0))}
              </span>
            )}
            {!a.is_active_project &&
              a.project_last_active_days !== null &&
              a.project_last_active_days !== undefined && (
                <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                  {t.developer.dormant.replace("{days}", String(a.project_last_active_days))}
                </span>
              )}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 break-all mt-1">{a.path}</div>
          <div className="text-xs text-teal-600 dark:text-teal-400/90 mt-1">{a.reason}</div>
        </div>
      </label>
      <div className="flex items-center gap-2 shrink-0">
        <span className="text-sm font-bold text-slate-800 dark:text-slate-200">
          {formatBytes(a.size_bytes)}
        </span>
        {a.risk !== "Protected" && (
          <button
            type="button"
            aria-label={`${t.leftovers.clean} ${a.project_name ?? a.path.split(/[\\/]/).pop() ?? a.path}`}
            onClick={() => onCleanSingleFile(a)}
            className="px-2.5 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
          >
            <Trash2 className="w-3.5 h-3.5" /> {t.leftovers.clean}
          </button>
        )}
        <button
          type="button"
          title={t.common.reveal}
          onClick={() => onRevealPath(a.path)}
          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <FolderOpen className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          {t.nav.developer} ({artifacts.length})
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          {t.developer.description}
        </p>
      </div>

      <BulkActionBar
        t={t}
        pageSelectedCount={selectedOnPage.length}
        pageSelectedBytes={pageSelectedBytes}
        totalPlanCount={totalPlanCount}
        totalPlanBytes={totalPlanBytes}
        onSelectSafe={() => onSelectBatchFiles(dormantSafeIds)}
        safeLabel={`${t.developer.dormantBuilds} (${dormantSafeIds.length})`}
        onSelectAll={() => onSelectBatchFiles(allDevIds)}
        selectAllLabel={`${t.developer.all} (${allDevIds.length})`}
        onClearAll={() => onClearBatchFiles(allDevIds)}
        onOpenReview={() => onOpenReview(selectedOnPage.map((a) => a.id))}
      />

      {aiItems.length > 0 && (
        <div className="space-y-2.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
            <Cpu className="w-4 h-4" /> {t.developer.aiCaches} ({aiItems.length})
          </div>
          {aiItems.map(renderCard)}
        </div>
      )}

      <div className="space-y-2.5">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {t.developer.projectCaches} ({projectItems.length})
        </div>
        {projectItems.map(renderCard)}
      </div>
    </div>
  );
};

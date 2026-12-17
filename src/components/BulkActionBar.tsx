import React from "react";
import { CheckSquare, Square, Sparkles } from "lucide-react";
import { formatBytes } from "../utils/format";
import type { Translations } from "../i18n/vi";

interface BulkActionBarProps {
  t: Translations;
  pageSelectedCount: number;
  pageSelectedBytes: number;
  totalPlanCount: number;
  totalPlanBytes: number;
  onSelectSafe?: () => void;
  safeLabel?: string;
  onSelectAll?: () => void;
  selectAllLabel?: string;
  onClearAll?: () => void;
  clearLabel?: string;
  onOpenReview: () => void;
  ctaLabel?: string;
  actionCount?: number;
  actionBytes?: number;
  actionDisabled?: boolean;
  selectionNote?: string;
  sticky?: boolean;
}

export const BulkActionBar: React.FC<BulkActionBarProps> = ({
  t,
  pageSelectedCount,
  pageSelectedBytes,
  totalPlanCount,
  totalPlanBytes,
  onSelectSafe,
  safeLabel = t.bulk.selectSafe,
  onSelectAll,
  selectAllLabel = t.bulk.selectAll,
  onClearAll,
  clearLabel = t.bulk.clear,
  onOpenReview,
  ctaLabel = t.overview.reviewSelected,
  actionCount = pageSelectedCount,
  actionBytes = pageSelectedBytes,
  actionDisabled = false,
  selectionNote,
  sticky = false,
}) => {
  return (
    <div className={`${sticky ? "sticky bottom-3 z-20 " : ""}p-3 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 shadow-lg`}>
      <div className="flex flex-wrap items-center gap-2">
        {onSelectSafe && (
          <button
            type="button"
            onClick={onSelectSafe}
            className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-medium flex items-center gap-1.5"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            {safeLabel}
          </button>
        )}
        {onSelectAll && (
          <button
            type="button"
            onClick={onSelectAll}
            className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            {selectAllLabel}
          </button>
        )}
        {onClearAll && (
          <button
            type="button"
            onClick={onClearAll}
            className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-xs flex items-center gap-1.5"
          >
            <Square className="w-3.5 h-3.5" />
            {clearLabel}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="text-xs text-slate-600 dark:text-slate-400">
          {t.bulk.page}:{" "}
          <strong className="text-slate-900 dark:text-slate-100">
            {pageSelectedCount} ({formatBytes(pageSelectedBytes)})
          </strong>
          {totalPlanCount > pageSelectedCount && (
            <span className="ml-2 text-teal-600 dark:text-teal-400">
              • {t.bulk.plan}: {totalPlanCount} ({formatBytes(totalPlanBytes)})
            </span>
          )}
          {selectionNote && <div className="mt-1 text-amber-700 dark:text-amber-300">{selectionNote}</div>}
        </div>

        <button
          type="button"
          disabled={actionDisabled || actionCount === 0}
          onClick={onOpenReview}
          className="px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {ctaLabel} ({actionCount}{actionBytes > 0 ? ` • ${formatBytes(actionBytes)}` : ""})
        </button>
      </div>
    </div>
  );
};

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
    <div className={`${sticky ? "sticky bottom-3 z-20 " : ""}p-2.5 sm:p-3 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 sm:gap-3 shadow-lg`}>
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        {onSelectSafe && (
          <button
            type="button"
            onClick={onSelectSafe}
            title={safeLabel}
            aria-label={safeLabel}
            className="grid min-h-11 min-w-11 place-items-center rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-medium sm:flex sm:min-h-9 sm:min-w-0 sm:gap-1.5 sm:px-3 sm:py-1.5"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{safeLabel}</span>
          </button>
        )}
        {onSelectAll && (
          <button
            type="button"
            onClick={onSelectAll}
            title={selectAllLabel}
            aria-label={selectAllLabel}
            className="grid min-h-11 min-w-11 place-items-center rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium sm:flex sm:min-h-9 sm:min-w-0 sm:gap-1.5 sm:px-3 sm:py-1.5"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{selectAllLabel}</span>
          </button>
        )}
        {onClearAll && (
          <button
            type="button"
            onClick={onClearAll}
            title={clearLabel}
            aria-label={clearLabel}
            className="grid min-h-11 min-w-11 place-items-center rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-xs sm:flex sm:min-h-9 sm:min-w-0 sm:gap-1.5 sm:px-3 sm:py-1.5"
          >
            <Square className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{clearLabel}</span>
          </button>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 sm:flex-none sm:justify-end sm:gap-3">
        <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400">
          {t.bulk.page}:{" "}
          <strong className="text-slate-900 dark:text-slate-100">
            {pageSelectedCount} ({formatBytes(pageSelectedBytes)})
          </strong>
          {totalPlanCount > pageSelectedCount && (
            <span className="ml-2 text-blue-600 dark:text-blue-400">
              • {t.bulk.plan}: {totalPlanCount} ({formatBytes(totalPlanBytes)})
            </span>
          )}
          {selectionNote && <div className="mt-1 text-amber-700 dark:text-amber-300">{selectionNote}</div>}
        </div>

        <button
          type="button"
          disabled={actionDisabled || actionCount === 0}
          onClick={onOpenReview}
          className="min-h-11 flex-1 justify-center px-2.5 py-2 rounded-xl bg-blue-500 hover:bg-blue-400 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 text-slate-950 font-semibold text-[10px] sm:flex-none sm:px-4 sm:text-xs flex items-center gap-1.5 transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {ctaLabel} ({actionCount}{actionBytes > 0 ? ` • ${formatBytes(actionBytes)}` : ""})
        </button>
      </div>
    </div>
  );
};

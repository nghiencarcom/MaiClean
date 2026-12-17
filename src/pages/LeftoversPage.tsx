import React, { useMemo, useState } from "react";
import { Eye, EyeOff, FolderOpen, Trash2 } from "lucide-react";
import type { LeftoverDto } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";
import { RiskBadge } from "../components/RiskBadge";
import { BulkActionBar } from "../components/BulkActionBar";

interface LeftoversPageProps {
  leftovers: LeftoverDto[];
  selectedIds: Set<string>;
  totalPlanCount: number;
  totalPlanBytes: number;
  onToggleLeftover: (id: string) => void;
  onSelectBatchLeftovers: (ids: string[]) => void;
  onClearBatchLeftovers: (ids: string[]) => void;
  onQuickCleanLeftover: (item: LeftoverDto) => void;
  onScanLeftovers: () => void;
  onRevealPath: (path: string) => void;
  onOpenReview: (leftoverIds: string[]) => void;
  t: Translations;
}

export const LeftoversPage: React.FC<LeftoversPageProps> = ({
  leftovers,
  selectedIds,
  totalPlanCount,
  totalPlanBytes,
  onToggleLeftover,
  onSelectBatchLeftovers,
  onClearBatchLeftovers,
  onQuickCleanLeftover,
  onScanLeftovers,
  onRevealPath,
  onOpenReview,
  t,
}) => {
  const [showProtected, setShowProtected] = useState(false);

  const protectedCount = useMemo(
    () => leftovers.filter((l) => l.component.risk === "Protected").length,
    [leftovers]
  );

  const visible = useMemo(
    () =>
      showProtected
        ? leftovers
        : leftovers.filter((l) => l.component.risk !== "Protected"),
    [leftovers, showProtected]
  );

  const actionableIds = visible
    .filter((l) => l.component.risk !== "Protected")
    .map((l) => l.component.id);
  const safeIds = visible
    .filter((l) => l.component.risk === "Low")
    .map((l) => l.component.id);

  const selectedItems = visible.filter((l) => selectedIds.has(l.component.id));
  const pageSelectedBytes = selectedItems.reduce(
    (s, l) => s + l.component.size_bytes,
    0
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t.nav.leftovers} ({visible.length})
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t.leftovers.description}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {protectedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowProtected((v) => !v)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5"
            >
              {showProtected ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showProtected
                ? `${t.leftovers.hideProtected} (${protectedCount})`
                : `${t.leftovers.showProtected} (${protectedCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={onScanLeftovers}
            className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
          >
            {t.leftovers.rescan}
          </button>
        </div>
      </div>

      <BulkActionBar
        t={t}
        pageSelectedCount={selectedItems.length}
        pageSelectedBytes={pageSelectedBytes}
        totalPlanCount={totalPlanCount}
        totalPlanBytes={totalPlanBytes}
        onSelectSafe={() => onSelectBatchLeftovers(safeIds)}
        safeLabel={`${t.bulk.selectSafe} (${safeIds.length})`}
        onSelectAll={() => onSelectBatchLeftovers(actionableIds)}
        selectAllLabel={`${t.bulk.selectAll} (${actionableIds.length})`}
        onClearAll={() => onClearBatchLeftovers(actionableIds)}
        onOpenReview={() => onOpenReview(selectedItems.map((l) => l.component.id))}
        ctaLabel={t.leftovers.preview}
      />

      {visible.length === 0 ? (
        <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
          <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
            {t.leftovers.empty}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t.leftovers.emptyHint}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {visible.map((item) => {
            const c = item.component;
            const isProtected = c.risk === "Protected";
            return (
              <div
                key={c.id}
                className="flex items-start justify-between gap-4 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              >
                <label className="flex items-start gap-3 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={isProtected}
                    checked={selectedIds.has(c.id)}
                    onChange={() => !isProtected && onToggleLeftover(c.id)}
                    className="mt-1 rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-teal-500"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {item.app_name_guess}
                      </span>
                      <RiskBadge risk={c.risk} t={t} />
                      <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                        {c.kind}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 break-all mt-1">
                      {c.path}
                    </div>
                    {c.evidence.map((ev, idx) => (
                      <div key={idx} className="text-xs text-teal-600 dark:text-teal-400/90 mt-1">
                      {t.leftovers.evidence} ({ev.kind} • {ev.confidence_score}%): {ev.detail}
                      </div>
                    ))}
                  </div>
                </label>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    {formatBytes(c.size_bytes)}
                  </span>
                  {!isProtected && (
                    <button
                      type="button"
                      onClick={() => onQuickCleanLeftover(item)}
                      className="px-2.5 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> {t.leftovers.clean}
                    </button>
                  )}
                  <button
                    type="button"
                    title={t.common.reveal}
                    onClick={() => onRevealPath(c.path)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <FolderOpen className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

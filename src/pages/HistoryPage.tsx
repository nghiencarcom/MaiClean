import React, { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import type { CleanupJobRecord } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";

interface HistoryPageProps {
  runs: CleanupJobRecord[];
  onClearHistory: () => void;
  onRestoreItem: (path: string, trashedPath?: string | null) => Promise<boolean>;
  t: Translations;
}

export const HistoryPage: React.FC<HistoryPageProps> = ({
  runs,
  onClearHistory,
  onRestoreItem,
  t,
}) => {
  const [restoreMsg, setRestoreMsg] = useState<string | null>(null);
  const [restoredIds, setRestoredIds] = useState<Set<string>>(new Set());

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t.nav.history}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t.common.offlineNotice}
          </p>
        </div>
        {runs.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" /> {t.history.clear}
          </button>
        )}
      </div>

      {restoreMsg && (
        <div className="p-3 rounded-xl bg-teal-500/15 border border-teal-500/30 text-xs text-teal-800 dark:text-teal-200">
          {restoreMsg}
        </div>
      )}

      {runs.length === 0 ? (
        <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500 dark:text-slate-400">
          {t.history.empty}
        </div>
      ) : (
        <div className="space-y-4">
          {runs.map((run) => (
            <div
              key={run.run_id}
              className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {new Date(run.started_at).toLocaleString(t.common.locale)} • {t.history.runStatuses[run.status]}
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {run.items.length} {t.history.items}
                </span>
              </div>

              {run.drive_deltas.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {run.drive_deltas.map((d) => (
                    <div
                      key={d.drive_id}
                      className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/60 text-xs"
                    >
                      <div className="text-slate-500 dark:text-slate-400">{t.queue.drive.replace("{name}", d.drive_id)}</div>
                      <div className="font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                        {t.history.changed}: {d.reclaimed_bytes >= 0 ? "+" : ""}
                        {formatBytes(Math.abs(d.reclaimed_bytes))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {run.items.map((item) => {
                  const canRestore =
                    item.recoverable === "Trash" &&
                    item.status === "VerifiedSuccess" &&
                    Boolean(item.path) &&
                    !restoredIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {item.display_name} ({formatBytes(item.size_bytes)})
                        </div>
                        {item.path && (
                          <div className="text-slate-500 dark:text-slate-400 truncate">
                            {item.path}
                          </div>
                        )}
                      </div>
                      {canRestore && item.path ? (
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await onRestoreItem(item.path!, item.trashed_path);
                            if (ok) {
                              setRestoredIds((prev) => new Set(prev).add(item.id));
                              setRestoreMsg(`${item.display_name} · ${t.history.restored}`);
                            } else {
                              setRestoreMsg(`${item.display_name} · ${t.history.restoreUnavailable}`);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg border border-teal-500/40 text-teal-700 dark:text-teal-300 hover:bg-teal-500/10 flex items-center gap-1 shrink-0"
                        >
                          <RotateCcw className="w-3 h-3" /> {t.history.restore}
                        </button>
                      ) : restoredIds.has(item.id) ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium shrink-0">
                          {t.history.restored}
                        </span>
                      ) : (
                        <span className="text-slate-400 shrink-0">{t.queue.statuses[item.status]}</span>
                      )}
                    </div>
                  );
                })}
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                {run.disclaimer}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

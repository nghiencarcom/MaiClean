import React from "react";
import {
  CheckCircle2,
  PauseOctagon,
  Play,
  SkipForward,
  XCircle,
  AlertCircle,
  FolderSearch,
} from "lucide-react";
import type {
  CleanupJobRecord,
  JobProgressEvent,
  LeftoverDto,
  QueueItemStatus,
} from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";

interface QueueModalProps {
  open: boolean;
  running: boolean;
  record: CleanupJobRecord | null;
  totalItems?: number;
  liveEvents: Record<string, JobProgressEvent>;
  postUninstallLeftovers: LeftoverDto[];
  t: Translations;
  onStop: () => void;
  onSkip: () => void;
  onResume: (runId: string) => void;
  onReviewLeftovers: (leftovers: LeftoverDto[]) => void;
  onClose: () => void;
}

function StatusPill({ status, t }: { status: QueueItemStatus; t: Translations }) {
  const styles: Record<QueueItemStatus, string> = {
    Pending: "bg-slate-200 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300",
    Running: "bg-cyan-500/20 text-cyan-700 dark:text-cyan-300",
    WaitingConfirmation: "bg-amber-500/20 text-amber-700 dark:text-amber-300",
    VerifiedSuccess: "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300",
    Denied: "bg-rose-500/20 text-rose-700 dark:text-rose-300",
    Skipped: "bg-slate-200 dark:bg-slate-600/40 text-slate-600 dark:text-slate-300",
    Failed: "bg-rose-500/20 text-rose-700 dark:text-rose-300",
    PendingReboot: "bg-amber-500/20 text-amber-700 dark:text-amber-300",
    Undetermined: "bg-amber-500/20 text-amber-700 dark:text-amber-300",
  };
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${styles[status]}`}>
      {t.queue.statuses[status]}
    </span>
  );
}

export const QueueModal: React.FC<QueueModalProps> = ({
  open,
  running,
  record,
  totalItems = 0,
  liveEvents,
  postUninstallLeftovers,
  t,
  onStop,
  onSkip,
  onResume,
  onReviewLeftovers,
  onClose,
}) => {
  if (!open) return null;

  const hasPendingOrFailed =
    record?.items.some((i) => i.status === "Pending" || i.status === "Failed") ?? false;

  const leftoverTotalBytes = postUninstallLeftovers.reduce(
    (sum, l) => sum + l.component.size_bytes,
    0
  );

  const eventList = Object.values(liveEvents);
  const latestEvent = eventList.length > 0 ? eventList[eventList.length - 1] : null;
  const liveTotal = latestEvent?.total_count ?? totalItems;
  const liveCompleted = latestEvent?.completed_count ?? 0;
  const livePct =
    liveTotal > 0 ? Math.min(100, Math.round((liveCompleted / liveTotal) * 100)) : 0;

  const liveSkipCount = eventList.filter((e) => e.status === "Skipped").length;
  const liveFailCount = eventList.filter(
    (e) => e.status === "Failed" || e.status === "Denied"
  ).length;
  const liveDoneCount = Math.max(0, liveCompleted - liveSkipCount - liveFailCount);

  const recordDoneCount =
    record?.items.filter((i) => i.status === "VerifiedSuccess").length ?? 0;
  const recordSkipCount = record?.items.filter((i) => i.status === "Skipped").length ?? 0;
  const recordFailCount =
    record?.items.filter((i) => i.status === "Failed" || i.status === "Denied").length ?? 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-t-2xl sm:rounded-2xl max-w-3xl w-full max-h-[92dvh] sm:max-h-[88vh] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {t.queue.title}
            </h2>
            {record && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Run ID: {record.run_id.slice(0, 8)} •{" "}
                {t.history.runStatuses[record.status] ?? record.status}
              </p>
            )}
          </div>
          {running ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onSkip}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs flex items-center gap-1"
              >
                <SkipForward className="w-3.5 h-3.5" /> {t.queue.skip}
              </button>
              <button
                type="button"
                onClick={onStop}
                className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-700 dark:text-rose-300 hover:bg-rose-500/30 text-xs flex items-center gap-1"
              >
                <PauseOctagon className="w-3.5 h-3.5" /> {t.queue.stop}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              {record && hasPendingOrFailed && (
                <button
                  type="button"
                  onClick={() => onResume(record.run_id)}
                  className="px-3 py-1.5 rounded-lg bg-blue-500 text-slate-950 font-semibold text-xs flex items-center gap-1"
                >
                  <Play className="w-3.5 h-3.5" /> {t.queue.resume}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-xs"
              >
                {t.queue.done}
              </button>
            </div>
          )}
        </div>

        <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6 overflow-y-auto space-y-4">
          {running && !record && (
            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  {liveCompleted} / {liveTotal} {t.common.countItems}
                </span>
                <span className="font-bold text-blue-600 dark:text-blue-400">
                  {livePct}%
                </span>
              </div>

              <div className="h-3 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <div
                  role="progressbar"
                  aria-valuenow={livePct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-150"
                  style={{ width: `${livePct}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="truncate max-w-md">
                  {latestEvent?.display_name ?? t.overview.initialized}
                </span>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {t.queue.statuses.VerifiedSuccess}: {liveDoneCount}
                  </span>
                  {liveSkipCount > 0 && (
                    <span>
                      {t.queue.statuses.Skipped}: {liveSkipCount}
                    </span>
                  )}
                  {liveFailCount > 0 && (
                    <span className="text-rose-600 dark:text-rose-400">
                      {t.queue.statuses.Failed}: {liveFailCount}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {record && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {record.drive_deltas.map((d) => (
                  <div
                    key={d.drive_id}
                    className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700"
                  >
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {t.queue.drive.replace("{name}", d.drive_id)}
                    </div>
                    <div className="text-base font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {d.reclaimed_bytes >= 0 ? "+" : ""}
                      {formatBytes(Math.abs(d.reclaimed_bytes))}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {t.queue.before}: {formatBytes(d.before_free_bytes)} → {t.queue.after}:{" "}
                      {formatBytes(d.after_free_bytes)}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs px-1">
                <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold">
                  {t.queue.statuses.VerifiedSuccess}: {recordDoneCount}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {t.queue.statuses.Skipped}: {recordSkipCount}
                </span>
                {recordFailCount > 0 && (
                  <span className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold">
                    {t.queue.statuses.Failed}: {recordFailCount}
                  </span>
                )}
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                {record.disclaimer}
              </p>

              {!running && postUninstallLeftovers.length > 0 && (
                <div className="p-4 rounded-xl bg-blue-500/10 border border-blue-500/30 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-xs text-blue-800 dark:text-blue-200">
                    <FolderSearch className="w-5 h-5 text-blue-500 shrink-0" />
                    <div>
                      <div className="font-semibold">
                        {t.queue.leftoverFound
                          .replace("{count}", String(postUninstallLeftovers.length))
                          .replace("{size}", formatBytes(leftoverTotalBytes))}
                      </div>
                      <div className="text-blue-700/80 dark:text-blue-300/80">
                        {t.queue.leftoverHint}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onReviewLeftovers(postUninstallLeftovers)}
                    className="px-3.5 py-2 rounded-lg bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold text-xs"
                  >
                    {t.queue.reviewLeftovers}
                  </button>
                </div>
              )}

              <div className="space-y-2">
                {record.items.slice(0, 100).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {item.status === "VerifiedSuccess" ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400 shrink-0" />
                        ) : item.status === "Denied" || item.status === "Failed" ? (
                          <XCircle className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
                        )}
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.display_name}
                        </span>
                      </div>
                      {item.error_message && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 pl-6">
                          {item.error_message}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {formatBytes(item.size_bytes)}
                      </span>
                      <StatusPill status={item.status} t={t} />
                    </div>
                  </div>
                ))}
                {record.items.length > 100 && (
                  <div className="text-center text-xs text-slate-500 dark:text-slate-400 py-1">
                    {t.media.totalShown
                      .replace("{shown}", "100")
                      .replace("{total}", String(record.items.length))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

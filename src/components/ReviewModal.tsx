import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Flame, HardDrive, ShieldAlert, X } from "lucide-react";
import type { CleanupPlan, PlanPreviewSummary } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";
import { RiskBadge } from "./RiskBadge";

const REVIEW_PAGE_SIZE = 80;

interface ReviewModalProps {
  open: boolean;
  plan: CleanupPlan;
  summary: PlanPreviewSummary | null;
  error: string | null;
  previewing: boolean;
  permanentDelete?: boolean;
  onTogglePermanentDelete?: (val: boolean) => void;
  t: Translations;
  onClose: () => void;
  onConfirm: () => void;
  onRemoveItem: (id: string) => void;
}

export const ReviewModal: React.FC<ReviewModalProps> = ({
  open,
  plan,
  summary,
  error,
  previewing,
  permanentDelete = false,
  onTogglePermanentDelete,
  t,
  onClose,
  onConfirm,
  onRemoveItem,
}) => {
  const [visibleCount, setVisibleCount] = useState(REVIEW_PAGE_SIZE);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setVisibleCount(REVIEW_PAGE_SIZE);
  }, [open, plan.plan_id]);

  useEffect(() => {
    if (!open) {
      previousFocus.current?.focus();
      previousFocus.current = null;
      return;
    }
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
      ));
      if (focusable.length === 0) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  if (!open) return null;

  const hiddenItems = plan.items.filter((i) => i.hidden_by_filter);
  const hasFileItems = plan.items.some(
    (i) =>
      i.action === "TrashFile" ||
      i.action === "CleanAppCache" ||
      i.action === "DeletePermanentAfterConfirm"
  );
  const visibleItems = plan.items.slice(0, visibleCount);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="cleanup-review-title" tabIndex={-1} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-t-2xl sm:rounded-2xl max-w-4xl w-full max-h-[92dvh] sm:max-h-[88vh] flex flex-col shadow-2xl focus:outline-none">
        <div className="flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <h2 id="cleanup-review-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {t.review.title}
            </h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
              {plan.items.length}
            </span>
          </div>
          <button
            type="button"
            aria-label={t.review.close}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto space-y-5">
          {previewing && (
            <div role="status" className="p-3 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-800 dark:text-blue-200 text-sm">
              Đang xác minh các mục trong kế hoạch...
            </div>
          )}
          {error && (
            <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-700 dark:text-rose-300 text-sm flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {summary && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {t.common.trashRecoverable}
                </div>
                <div className="text-xl font-bold text-blue-600 dark:text-blue-400 mt-1">
                  {formatBytes(summary.total_trash_bytes)}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  {summary.trash_note}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {permanentDelete ? t.common.permanentDelete : t.common.uninstallIrreversible}
                </div>
                <div className="text-xl font-bold text-amber-600 dark:text-amber-400 mt-1">
                  {formatBytes(summary.total_uninstall_bytes)}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  {summary.uninstall_note}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1 text-xs">
                <div className="text-slate-700 dark:text-slate-300 font-medium">
                  {t.review.byDrive}
                </div>
                {summary.drive_estimates.map((d) => (
                  <div
                    key={d.drive_id}
                    className="flex items-center justify-between text-slate-500 dark:text-slate-400"
                  >
                    <span className="flex items-center gap-1">
                      <HardDrive className="w-3.5 h-3.5" /> {d.drive_id}
                    </span>
                    <span className="text-slate-900 dark:text-slate-100 font-medium">
                      {formatBytes(d.total_estimated_bytes)}
                    </span>
                  </div>
                ))}
                <div className="pt-1 border-t border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                  {t.review.interactiveNote}:{" "}
                  <strong className="text-slate-900 dark:text-slate-200">
                    {summary.interactive_app_count}
                  </strong>
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  {t.review.adminNote}:{" "}
                  <strong className="text-slate-900 dark:text-slate-200">
                    {summary.admin_app_count}
                  </strong>
                </div>
                {summary.unknown_size_count > 0 && (
                  <div className="text-amber-600 dark:text-amber-400">
                    {t.common.unknownSize}: {summary.unknown_size_count}
                  </div>
                )}
              </div>
            </div>
          )}

          {hasFileItems && onTogglePermanentDelete && (
            <label
              className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition ${
                permanentDelete
                  ? "bg-rose-500/10 border-rose-500/40 text-rose-900 dark:text-rose-200"
                  : "bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              }`}
            >
              <input
                type="checkbox"
                checked={permanentDelete}
                onChange={(e) => onTogglePermanentDelete(e.target.checked)}
                className="mt-0.5 rounded border-slate-400 dark:border-slate-600 text-rose-500"
              />
              <div className="space-y-0.5">
                <div className="text-xs font-semibold flex items-center gap-1.5">
                  <Flame className={`w-3.5 h-3.5 ${permanentDelete ? "text-rose-500" : "text-amber-500"}`} />
                  {t.review.permanentToggleTitle}
                </div>
                <p className="text-[11px] opacity-85">{t.review.permanentToggleDesc}</p>
              </div>
            </label>
          )}

          {hiddenItems.length > 0 && (
            <div role="alert" className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-sm space-y-1.5">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                {t.review.hiddenWarning} ({hiddenItems.length})
              </div>
              <ul className="list-disc pl-5 space-y-0.5 opacity-90">
                {hiddenItems.map((h) => (
                  <li key={h.id}>
                    {h.display_name} ({formatBytes(h.size_bytes)})
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-2">
            {visibleItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate">
                      {item.display_name}
                    </span>
                    <RiskBadge risk={item.risk} t={t} />
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded ${
                        item.recoverability === "Permanent"
                          ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                          : "bg-slate-200 dark:bg-slate-700/80 text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      {item.recoverability === "Trash"
                        ? t.common.trashRecoverable
                        : item.recoverability === "Permanent"
                          ? t.common.permanentDelete
                          : item.recoverability === "ManualOnly"
                            ? t.common.manualOnly
                            : t.common.uninstallIrreversible}
                    </span>
                    {item.hidden_by_filter && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300">
                        Đang ẩn bởi bộ lọc
                      </span>
                    )}
                  </div>
                  {item.path && (
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {item.path}
                    </div>
                  )}
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {item.reason}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    {item.is_size_known ? formatBytes(item.size_bytes) : t.common.unknownSize}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onRemoveItem(item.id);
                      requestAnimationFrame(() => dialogRef.current?.focus());
                    }}
                    aria-label={t.review.removeItem.replace("{name}", item.display_name)}
                    className="text-sm text-slate-600 dark:text-slate-300 hover:text-rose-500 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                  >
                    Bỏ
                  </button>
                </div>
              </div>
            ))}

            {plan.items.length > visibleCount && (
              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {t.review.showingOf
                    .replace("{shown}", String(visibleItems.length))
                    .replace("{total}", String(plan.items.length))}
                </span>
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + REVIEW_PAGE_SIZE)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500/40"
                >
                  {t.review.loadMore.replace(
                    "{count}",
                    String(Math.min(REVIEW_PAGE_SIZE, plan.items.length - visibleCount))
                  )}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-3 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/95 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
          <span className="hidden text-xs text-slate-500 dark:text-slate-400 sm:block">
            {t.common.offlineNotice}
          </span>
          <div className="flex items-center justify-end gap-2 sm:gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 flex-1 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 text-sm sm:flex-none"
            >
              {t.review.close}
            </button>
            <button
              type="button"
              disabled={plan.items.length === 0 || Boolean(error) || previewing || !summary}
              onClick={onConfirm}
              className={`min-h-11 flex-1 justify-center px-5 py-2 rounded-lg disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 font-semibold text-sm flex items-center gap-2 sm:flex-none ${
                permanentDelete
                  ? "bg-rose-500 hover:bg-rose-400 text-white"
                  : "bg-blue-500 hover:bg-blue-400 text-slate-950"
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {permanentDelete ? t.review.confirmPermanent : t.review.confirmRun}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

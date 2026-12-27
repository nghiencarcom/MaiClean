import React, { useEffect, useState } from "react";
import { Archive, File as FileIcon, Folder, X } from "lucide-react";
import type { ArchiveInspectResult } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { cleanApi } from "../api/cleanApi";
import { formatBytes } from "../utils/format";

interface ArchiveInspectorModalProps {
  path: string | null;
  onClose: () => void;
  t: Translations;
}

export const ArchiveInspectorModal: React.FC<ArchiveInspectorModalProps> = ({
  path,
  onClose,
  t,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ArchiveInspectResult | null>(null);

  useEffect(() => {
    if (!path) return;
    let active = true;
    setLoading(true);
    setError(null);
    setResult(null);
    cleanApi
      .inspectArchiveContents(path)
      .then((res) => {
        if (active) setResult(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path]);

  useEffect(() => {
    if (!path) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [path, onClose]);

  if (!path) return null;

  const fileName = path.split(/[\\/]/).pop() ?? path;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.archiveModal.title}
        className="w-full max-w-2xl max-h-[92dvh] flex flex-col rounded-t-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden sm:max-h-[82vh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800 sm:px-5 sm:py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Archive className="w-5 h-5 text-amber-500 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                {t.archiveModal.title}: {fileName}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {path}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.archiveModal.close}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 sm:p-5">
          {loading && (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              {t.archiveModal.loading}
            </div>
          )}

          {error && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-700 dark:text-rose-300">
              {t.archiveModal.error}: {error}
            </div>
          )}

          {result && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 pb-2 border-b border-slate-200 dark:border-slate-800">
                <span className="font-medium">
                  {t.archiveModal.totalEntries.replace(
                    "{count}",
                    result.total_entries.toLocaleString()
                  )}
                </span>
                {result.total_uncompressed_bytes > 0 && (
                  <span>
                    {t.archiveModal.uncompressedSize.replace(
                      "{size}",
                      formatBytes(result.total_uncompressed_bytes)
                    )}
                  </span>
                )}
              </div>

              {result.truncated && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-1.5">
                  {t.archiveModal.truncatedNote}
                </div>
              )}

              {result.entries.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  {t.archiveModal.empty}
                </div>
              ) : (
                <div className="space-y-1">
                  {result.entries.map((entry, idx) => (
                    <div
                      key={`${entry.name}-${idx}`}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {entry.is_dir ? (
                          <Folder className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                        ) : (
                          <FileIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate text-slate-800 dark:text-slate-200">
                          {entry.name}
                        </span>
                      </div>
                      {!entry.is_dir && entry.size_bytes > 0 && (
                        <span className="shrink-0 font-semibold text-slate-600 dark:text-slate-300">
                          {formatBytes(entry.size_bytes)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-800 flex justify-end sm:px-5 sm:py-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 sm:min-h-9"
          >
            {t.archiveModal.close}
          </button>
        </div>
      </div>
    </div>
  );
};

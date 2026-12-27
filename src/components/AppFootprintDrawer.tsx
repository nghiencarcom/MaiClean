import React from "react";
import { X, Trash2 } from "lucide-react";
import type { InstalledApp } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";

interface AppFootprintDrawerProps {
  app: InstalledApp | null;
  t: Translations;
  cacheSelected: boolean;
  onClose: () => void;
  onToggleCacheOnly: (appId: string) => void;
}

export const AppFootprintDrawer: React.FC<AppFootprintDrawerProps> = ({
  app,
  t,
  cacheSelected,
  onClose,
  onToggleCacheOnly,
}) => {
  if (!app) return null;

  return (
    <div className="fixed inset-0 z-40 bg-black/50 flex justify-end">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6 flex flex-col justify-between overflow-y-auto">
        <div className="space-y-5">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                {app.name}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {app.publisher} • v{app.version}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.uninstaller.footprint}
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-600 dark:text-slate-300">{t.footprint.app}</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {formatBytes(app.footprint.app_bytes)}
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-600 dark:text-slate-300">{t.footprint.cache}</span>
              <span className="font-medium text-emerald-600 dark:text-emerald-400">
                {formatBytes(app.footprint.cache_bytes)}
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-600 dark:text-slate-300">{t.footprint.logs}</span>
              <span className="font-medium text-emerald-600 dark:text-emerald-400">
                {formatBytes(app.footprint.logs_bytes)}
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-600 dark:text-slate-300">
                {t.footprint.userData}
              </span>
              <span className="font-medium text-rose-600 dark:text-rose-300">
                {formatBytes(app.footprint.user_data_bytes)}
              </span>
            </div>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-between text-sm font-bold">
              <span className="text-slate-900 dark:text-slate-100">{t.footprint.total}</span>
              <span className="text-blue-600 dark:text-blue-400">
                {formatBytes(app.footprint.total_bytes)}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.footprint.evidence}
            </div>
            {app.footprint.components.map((c) => (
              <div
                key={c.id}
                className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs"
              >
                <div className="flex justify-between font-medium text-slate-800 dark:text-slate-200">
                  <span>{c.kind}</span>
                  <span>{formatBytes(c.size_bytes)}</span>
                </div>
                <div className="text-slate-500 dark:text-slate-400 break-all mt-1">{c.path}</div>
                {c.evidence.map((ev, i) => (
                  <div key={i} className="text-blue-600 dark:text-blue-400/90 mt-1">
                    {ev.detail}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <button
            type="button"
            disabled={app.footprint.cache_bytes + app.footprint.logs_bytes === 0}
            onClick={() => onToggleCacheOnly(app.id)}
            className={`w-full py-2.5 px-4 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 ${
              cacheSelected
                ? "bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40"
                : "bg-blue-500 hover:bg-blue-400 text-slate-950 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500"
            }`}
          >
            <Trash2 className="w-4 h-4" />
            {cacheSelected ? t.footprint.selectedCache : t.footprint.removeCache}
          </button>
        </div>
      </div>
    </div>
  );
};

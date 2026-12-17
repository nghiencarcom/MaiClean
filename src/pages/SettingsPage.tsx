import React, { useEffect, useState } from "react";
import { Database, FolderPlus, Lock, PinOff, Trash2 } from "lucide-react";
import type {
  AppCacheInfo,
  AppSettings,
  FeatureSupport,
  InstalledApp,
  LanguageCode,
  PlatformCapabilities,
} from "../types/clean";
import type { Translations } from "../i18n/vi";
import { localeNames } from "../i18n";
import { cleanApi } from "../api/cleanApi";
import { formatBytes } from "../utils/format";

interface SettingsPageProps {
  settings: AppSettings;
  capabilities: PlatformCapabilities | null;
  pinnedApps: InstalledApp[];
  onUpdateSettings: (next: AppSettings) => void;
  onUnpinApp: (app: InstalledApp) => void;
  onPickFolder: () => Promise<string | null>;
  t: Translations;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  capabilities,
  pinnedApps,
  onUpdateSettings,
  onUnpinApp,
  onPickFolder,
  t,
}) => {
  const [manualRoot, setManualRoot] = useState("");
  const [cacheInfo, setCacheInfo] = useState<AppCacheInfo | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheClearedMsg, setCacheClearedMsg] = useState(false);

  useEffect(() => {
    cleanApi
      .getAppCacheInfo()
      .then(setCacheInfo)
      .catch(() => {});
  }, []);

  const handleClearThumbCache = async () => {
    setClearingCache(true);
    setCacheClearedMsg(false);
    try {
      const updated = await cleanApi.clearAppThumbCache();
      setCacheInfo(updated);
      setCacheClearedMsg(true);
    } finally {
      setClearingCache(false);
    }
  };

  const supportText = (value: FeatureSupport) => {
    if (value === "Supported") return t.settings.supported;
    if (value === "Limited") return t.settings.limited;
    return t.settings.unsupported;
  };

  const addRoot = (path: string) => {
    const trimmed = path.trim();
    if (!trimmed || settings.scan_roots.includes(trimmed)) return;
    onUpdateSettings({
      ...settings,
      scan_roots: [...settings.scan_roots, trimmed],
    });
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          {t.nav.settings}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          {t.common.offlineNotice}
        </p>
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-1.5 text-sm">
            <span className="text-slate-700 dark:text-slate-300 font-medium">
              {t.settings.language}
            </span>
            <select
              value={settings.language}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  language: e.target.value as LanguageCode,
                })
              }
              className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              {Object.entries(localeNames).map(([code, name]) => (
                <option key={code} value={code}>{name}</option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 text-sm">
            <span className="text-slate-700 dark:text-slate-300 font-medium">
              {t.settings.theme}
            </span>
            <select
              value={settings.theme}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  theme: e.target.value as "dark" | "light",
                })
              }
              className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              <option value="light">{t.settings.light}</option>
              <option value="dark">{t.settings.dark}</option>
            </select>
          </label>
        </div>

        <label className="flex items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.storage_monitor_enabled}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                storage_monitor_enabled: e.target.checked,
              })
            }
            className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-teal-500"
          />
          {t.settings.storageAlerts.replace("{percent}", String(settings.storage_alert_threshold_percent))}
        </label>
      </div>

      {/* Custom Scan Roots Manager */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              {t.settings.customRoots}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t.settings.rootsHint}
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              const picked = await onPickFolder();
              if (picked) addRoot(picked);
            }}
            className="px-3 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5"
          >
            <FolderPlus className="w-3.5 h-3.5" /> {t.settings.chooseFolder}
          </button>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={manualRoot}
            onChange={(e) => setManualRoot(e.target.value)}
            placeholder={t.settings.pathPlaceholder}
            className="flex-1 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={() => {
              addRoot(manualRoot);
              setManualRoot("");
            }}
            className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700"
          >
            {t.settings.add}
          </button>
        </div>

        {settings.scan_roots.length > 0 && (
          <div className="space-y-1.5">
            {settings.scan_roots.map((r) => (
              <div
                key={r}
                className="flex items-center justify-between p-2 rounded-lg bg-slate-100 dark:bg-slate-800/60 text-xs"
              >
                <span className="truncate text-slate-700 dark:text-slate-300 pr-3">{r}</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      scan_roots: settings.scan_roots.filter((x) => x !== r),
                    })
                  }
                  className="text-rose-500 hover:text-rose-400 p-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-amber-500" />
              {t.folders.protectedFoldersTitle}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t.folders.protectedFoldersHint}
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              const picked = await onPickFolder();
              if (picked) {
                const current = settings.protected_folders ?? [];
                if (!current.includes(picked)) {
                  onUpdateSettings({
                    ...settings,
                    protected_folders: [...current, picked],
                  });
                }
              }
            }}
            className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-800 dark:text-amber-300 font-semibold text-xs flex items-center gap-1.5"
          >
            <FolderPlus className="w-3.5 h-3.5" /> {t.settings.chooseFolder}
          </button>
        </div>

        {(settings.protected_folders ?? []).length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t.folders.noProtectedFolders}
          </p>
        ) : (
          <div className="space-y-1.5">
            {(settings.protected_folders ?? []).map((pf) => (
              <div
                key={pf}
                className="flex items-center justify-between p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs"
              >
                <span className="truncate text-slate-800 dark:text-slate-200 pr-3" title={pf}>
                  {pf}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      protected_folders: (settings.protected_folders ?? []).filter(
                        (x) => x !== pf
                      ),
                    })
                  }
                  className="text-amber-700 dark:text-amber-300 hover:underline flex items-center gap-1 shrink-0"
                >
                  <PinOff className="w-3.5 h-3.5" /> {t.folders.unprotect}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
          {t.settings.pinnedApps}
        </h2>
        {pinnedApps.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.settings.noPinnedApps}</p>
        ) : (
          <div className="space-y-2">
            {pinnedApps.map((app) => (
              <div
                key={app.id}
                className="flex items-center justify-between p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/60 text-xs"
              >
                <span className="text-slate-800 dark:text-slate-200 font-medium">{app.name}</span>
                <button
                  type="button"
                  onClick={() => onUnpinApp(app)}
                  className="text-amber-600 dark:text-amber-300 hover:underline"
                >
                  {t.settings.unpin}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Database className="w-4 h-4 text-teal-500" />
              {t.settings.internalCacheTitle}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t.settings.internalCacheHint}
            </p>
          </div>
          <button
            type="button"
            disabled={clearingCache}
            onClick={handleClearThumbCache}
            className="px-3 py-1.5 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 border border-teal-500/30 text-teal-700 dark:text-teal-300 font-semibold text-xs disabled:opacity-50"
          >
            {clearingCache ? t.settings.clearingThumbCache : t.settings.clearThumbCache}
          </button>
        </div>
        {cacheInfo && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/60">
              <div className="text-slate-500 dark:text-slate-400">{t.settings.dbLabel}</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {formatBytes(cacheInfo.db_bytes + cacheInfo.wal_bytes)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/60">
              <div className="text-slate-500 dark:text-slate-400">
                {t.settings.thumbsLabel} ({cacheInfo.thumbs_count.toLocaleString()})
              </div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {formatBytes(cacheInfo.thumbs_bytes)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/60">
              <div className="text-slate-500 dark:text-slate-400">{t.settings.scanCacheLabel}</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {formatBytes(cacheInfo.scan_cache_bytes)}
              </div>
            </div>
          </div>
        )}
        {cacheClearedMsg && (
          <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
            {t.settings.cacheCleared}
          </p>
        )}
      </div>

      {capabilities && (
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {t.settings.platformLimits.replace("{platform}", capabilities.platform)}
          </h2>
          <div className="grid grid-cols-2 gap-2 text-xs text-slate-700 dark:text-slate-300">
            <div>
              {t.settings.scanLarge}: <strong>{supportText(capabilities.large_files)}</strong>
            </div>
            <div>
              {t.settings.findDuplicates}: <strong>{supportText(capabilities.duplicate_files)}</strong>
            </div>
            <div>
              {t.settings.batchApps}: <strong>{supportText(capabilities.batch_app_selection)}</strong>
            </div>
            <div>
              {t.settings.unattended}: <strong>{supportText(capabilities.unattended_uninstall)}</strong>
            </div>
            <div>
              {t.settings.trash}: <strong>{capabilities.supports_trash ? t.common.yes : t.common.no}</strong>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

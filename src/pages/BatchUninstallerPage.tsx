import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pin, PinOff, Info, ShieldAlert, Power, Eye, EyeOff } from "lucide-react";
import type { InstalledApp, PlatformCapabilities } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { daysSince, formatBytes } from "../utils/format";
import { isAppSelectableInBulk, isCleanAppSelf } from "../store/useCleanStore";
import { AppFootprintDrawer } from "../components/AppFootprintDrawer";
import { BulkActionBar } from "../components/BulkActionBar";

interface BatchUninstallerPageProps {
  apps: InstalledApp[];
  capabilities: PlatformCapabilities | null;
  selectedAppIds: Set<string>;
  selectedAppCacheIds: Set<string>;
  onToggleApp: (id: string) => void;
  onSelectAllFiltered: (ids: string[]) => void;
  onClearFiltered: (ids: string[]) => void;
  onTogglePin: (app: InstalledApp) => void;
  onToggleCacheOnly: (appId: string) => void;
  onQuitApp: (app: InstalledApp) => void;
  onOpenReview: (visibleAppIds: string[]) => void;
  t: Translations;
}

export const BatchUninstallerPage: React.FC<BatchUninstallerPageProps> = ({
  apps,
  capabilities,
  selectedAppIds,
  selectedAppCacheIds,
  onToggleApp,
  onSelectAllFiltered,
  onClearFiltered,
  onTogglePin,
  onToggleCacheOnly,
  onQuitApp,
  onOpenReview,
  t,
}) => {
  const [search, setSearch] = useState("");
  const [publisherFilter, setPublisherFilter] = useState("ALL");
  const [unusedDays, setUnusedDays] = useState<number>(0);
  const [sortBy, setSortBy] = useState<"size" | "install" | "lastUsed">("size");
  const [showProtected, setShowProtected] = useState(false);
  const [drawerApp, setDrawerApp] = useState<InstalledApp | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  const protectedCount = useMemo(
    () => apps.filter((a) => a.is_system_or_protected).length,
    [apps]
  );
  const hiddenProtectedCount = Math.max(0, protectedCount - apps.filter(isCleanAppSelf).length);


  const publishers = useMemo(() => {
    const set = new Set(
      apps
        .filter((a) => showProtected || !a.is_system_or_protected || isCleanAppSelf(a))
        .map((a) => a.publisher)
        .filter(Boolean)
    );
    return Array.from(set).sort();
  }, [apps, showProtected]);

  const filteredApps = useMemo(() => {
    return apps
      .filter((a) => {
        if (!showProtected && a.is_system_or_protected && !isCleanAppSelf(a)) {
          return false;
        }
        if (search && !a.name.toLowerCase().includes(search.toLowerCase())) {
          return false;
        }
        if (publisherFilter !== "ALL" && a.publisher !== publisherFilter) {
          return false;
        }
        if (unusedDays > 0) {
          const days = daysSince(a.last_used_at);
          if (days === null || days < unusedDays) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "size") return b.size_bytes - a.size_bytes;
        if (sortBy === "install") {
          return (b.install_date ?? "").localeCompare(a.install_date ?? "");
        }
        return (a.last_used_at ?? "").localeCompare(b.last_used_at ?? "");
      });
  }, [apps, showProtected, search, publisherFilter, unusedDays, sortBy]);

  const selectableFilteredIds = filteredApps
    .filter(isAppSelectableInBulk)
    .map((a) => a.id);

  const selectedAppsOnPage = apps.filter((a) => selectedAppIds.has(a.id) && isAppSelectableInBulk(a));
  const pageSelectedBytes = selectedAppsOnPage.reduce((s, a) => s + a.size_bytes, 0);
  const selectedVisibleCount = filteredApps.filter((a) => selectedAppIds.has(a.id) && isAppSelectableInBulk(a)).length;
  const hiddenSelectedCount = selectedAppsOnPage.length - selectedVisibleCount;
  const visibleUserAppsCount = filteredApps.filter((a) => !a.is_system_or_protected).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t.uninstaller.title} ({visibleUserAppsCount})
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            {t.uninstaller.protectedBanner}
          </p>
        </div>

        {hiddenProtectedCount > 0 && (
          <button
            type="button"
            onClick={() => setShowProtected((v) => !v)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 flex items-center gap-1.5"
          >
            {showProtected ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showProtected
              ? t.uninstaller.hideProtected.replace("{count}", String(hiddenProtectedCount))
              : t.uninstaller.showProtected.replace("{count}", String(hiddenProtectedCount))}
          </button>
        )}
      </div>

      {capabilities && capabilities.limits_summary.length > 0 && (
        <details className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-700 dark:text-slate-300">
          <summary className="cursor-pointer px-3.5 py-2.5 font-medium flex items-center gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 rounded-xl">
            <ShieldAlert className="w-4 h-4 text-blue-500" /> {t.uninstaller.scope.replace("{platform}", capabilities.platform)}
          </summary>
          <div className="px-4 pb-3 space-y-1 text-sm text-slate-600 dark:text-slate-300">
            {capabilities.limits_summary.map((line, i) => <div key={i}>• {line}</div>)}
          </div>
        </details>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <input
          ref={searchRef}
          type="text"
          aria-label={t.uninstaller.searchPlaceholder}
          aria-keyshortcuts="Meta+F"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t.uninstaller.searchPlaceholder}
          className="flex-1 min-w-[200px] min-h-10 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
        />
        <select
          value={publisherFilter}
          onChange={(e) => setPublisherFilter(e.target.value)}
          aria-label={t.uninstaller.filterPublisher}
          className="min-h-10 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-800 dark:text-slate-200"
        >
          <option value="ALL">{t.uninstaller.allPublishers}</option>
          {publishers.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select
          value={unusedDays}
          onChange={(e) => setUnusedDays(Number(e.target.value))}
          aria-label={t.uninstaller.filterUsage}
          className="min-h-10 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-800 dark:text-slate-200"
        >
          <option value={0}>{t.uninstaller.unusedAll}</option>
          <option value={30}>{t.uninstaller.unused30}</option>
          <option value={60}>{t.uninstaller.unused60}</option>
          <option value={90}>{t.uninstaller.unused90}</option>
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as "size" | "install" | "lastUsed")}
          aria-label={t.uninstaller.sortApps}
          className="min-h-10 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-800 dark:text-slate-200"
        >
          <option value="size">{t.uninstaller.sortSize}</option>
          <option value="install">{t.uninstaller.sortInstall}</option>
          <option value="lastUsed">{t.uninstaller.sortLastUsed}</option>
        </select>
      </div>

      <div className="max-h-[calc(100dvh-16rem)] min-h-[180px] sm:min-h-[220px] overflow-y-auto pr-1 space-y-2">
        {filteredApps.length === 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-center">
            <p className="text-sm text-slate-700 dark:text-slate-200">{t.uninstaller.noResults}</p>
            <button
              type="button"
              onClick={() => { setSearch(""); setPublisherFilter("ALL"); setUnusedDays(0); }}
              className="mt-3 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm text-blue-700 dark:text-blue-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
            >{t.uninstaller.clearFilters}</button>
          </div>
        )}
        {filteredApps.map((app) => {
          const selectable = isAppSelectableInBulk(app);
          const isCleanSelf = isCleanAppSelf(app);
          const checked = selectedAppIds.has(app.id);
          const days = daysSince(app.last_used_at);
          return (
            <div
              key={app.id}
              className="flex flex-col gap-3 rounded-xl bg-white p-3 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:p-3.5"
            >
              <div className="flex min-w-0 items-start gap-2 sm:items-center sm:gap-3">
                <label className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center sm:h-5 sm:w-5">
                <input
                  type="checkbox"
                  disabled={!selectable}
                  checked={checked}
                  aria-label={selectable ? `${app.name} · ${t.uninstaller.previewUninstall}` : `${app.name} · ${t.common.protectedRisk}`}
                  title={app.protection_reason ?? undefined}
                  onChange={() => selectable && onToggleApp(app.id)}
                  className="h-5 w-5 shrink-0 rounded border-slate-400 dark:border-slate-500 bg-white dark:bg-slate-800 text-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                />
                </label>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm text-slate-900 dark:text-slate-100">
                      {app.name}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {app.publisher}
                    </span>
                    {app.is_running && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30">
                        {t.common.running}
                      </span>
                    )}
                    {app.source_kind && app.source_kind !== "Standard" && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
                        {app.source_kind}
                      </span>
                    )}
                    {app.is_system_or_protected && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                        {isCleanSelf ? "Mai Clean" : t.common.protectedRisk}
                      </span>
                    )}
                    {app.is_pinned && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                        {t.common.pinned}
                      </span>
                    )}
                    {app.has_background_services && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {t.common.backgroundService}
                      </span>
                    )}
                  </div>
                  <div className="text-sm text-slate-600 dark:text-slate-300 truncate mt-0.5" title={`${app.install_location}${days !== null ? ` • ${days === 0 ? t.common.today : t.common.daysAgo.replace("{days}", String(days))}` : ""}`}>
                    {app.install_location}
                    {days !== null ? ` • ${days === 0 ? t.common.today : t.common.daysAgo.replace("{days}", String(days))}` : ""}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800 sm:shrink-0 sm:justify-end sm:border-0 sm:pt-0">
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-200 sm:w-24 sm:text-right">
                  {app.is_size_known ? formatBytes(app.size_bytes) : t.common.unknownSize}
                </span>
                {app.is_running && !isCleanSelf && (
                  <button
                    type="button"
                    onClick={() => onQuitApp(app)}
                    aria-label={`${t.common.closeApp}: ${app.name}`}
                    title={`${t.common.closeApp}: ${app.name}`}
                    className="grid min-h-11 min-w-11 place-items-center rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-cyan-700 hover:bg-cyan-500/20 dark:text-cyan-300 sm:flex sm:min-h-8 sm:min-w-0 sm:gap-1 sm:px-2 sm:py-1 sm:text-xs"
                  >
                    <Power className="w-4 h-4 sm:h-3.5 sm:w-3.5" /> <span className="hidden sm:inline">{t.common.closeApp}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDrawerApp(app)}
                  title={t.uninstaller.footprint}
                  aria-label={`${t.uninstaller.footprint}: ${app.name}`}
                  className="grid min-h-11 min-w-11 place-items-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 sm:min-h-8 sm:min-w-8 sm:p-1.5"
                >
                  <Info className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onTogglePin(app)}
                  title={app.is_pinned ? t.uninstaller.unpin : t.uninstaller.pin}
                  aria-label={`${app.is_pinned ? t.uninstaller.unpin : t.uninstaller.pin}: ${app.name}`}
                  className={`grid min-h-11 min-w-11 place-items-center rounded-lg border sm:min-h-8 sm:min-w-8 sm:p-1.5 ${
                    app.is_pinned
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-300"
                      : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  {app.is_pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <BulkActionBar
        t={t}
        sticky
        pageSelectedCount={selectedAppsOnPage.length}
        pageSelectedBytes={pageSelectedBytes}
        totalPlanCount={selectedAppsOnPage.length}
        totalPlanBytes={pageSelectedBytes}
        onSelectAll={() => onSelectAllFiltered(selectableFilteredIds)}
        selectAllLabel={`${t.uninstaller.selectAllFiltered} (${selectableFilteredIds.length})`}
        onClearAll={() => onClearFiltered(filteredApps.map((a) => a.id))}
        clearLabel={t.uninstaller.clearCurrentResults}
        onOpenReview={() => onOpenReview(filteredApps.map((a) => a.id))}
        ctaLabel={t.uninstaller.previewUninstall}
        actionCount={selectedAppsOnPage.length}
        actionBytes={pageSelectedBytes}
        actionDisabled={selectedAppsOnPage.length === 0}
        selectionNote={hiddenSelectedCount > 0 ? `${hiddenSelectedCount} ${t.uninstaller.hiddenSelectedNote}` : undefined}
      />

      <AppFootprintDrawer
        app={drawerApp}
        t={t}
        cacheSelected={drawerApp ? selectedAppCacheIds.has(drawerApp.id) : false}
        onClose={() => setDrawerApp(null)}
        onToggleCacheOnly={onToggleCacheOnly}
      />
    </div>
  );
};

import React from "react";
import {
  LayoutDashboard,
  Sparkles,
  Image as ImageIcon,
  FileText,
  Copy,
  FileBox,
  PieChart,
  Grid2x2,
  FolderSearch,
  Code2,
  Rocket,
  History,
  Settings,
  ShieldCheck,
  Globe2,
  ChevronDown,
  Download,
  RefreshCw,
  X,
} from "lucide-react";
import type { AppUpdateStatus, LanguageCode, NavTab } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { localeNames } from "../i18n";
import { formatBytes } from "../utils/format";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  t: Translations;
  selectedCount: number;
  selectedBytes: number;
  onOpenReview: () => void;
  platformName: string;
  language: LanguageCode;
  onChangeLanguage: (language: LanguageCode) => void;
  updateStatus?: AppUpdateStatus | null;
  checkingUpdate?: boolean;
  applyingUpdate?: boolean;
  updateFeedback?: string | null;
  onTriggerUpdate?: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

interface NavItemProps {
  id: NavTab;
  label: string;
  icon: React.ReactNode;
  active: boolean;
  onSelect: (tab: NavTab) => void;
}

const NavItem: React.FC<NavItemProps> = ({ id, label, icon, active, onSelect }) => (
  <button
    type="button"
    onClick={() => onSelect(id)}
    className={`w-full min-h-11 md:min-h-9 flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
      active
        ? "bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-500/30"
        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800/60"
    }`}
  >
    {icon}
    <span className="truncate">{label}</span>
  </button>
);

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  t,
  selectedCount,
  selectedBytes,
  onOpenReview,
  platformName,
  language,
  onChangeLanguage,
  updateStatus,
  checkingUpdate = false,
  applyingUpdate = false,
  updateFeedback,
  onTriggerUpdate,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const isIos = platformName === "Ios";
  const handleTabSelect = (tab: NavTab) => {
    onSelectTab(tab);
    onCloseMobile?.();
  };

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 w-64 md:w-56 md:static md:h-full shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] overflow-hidden transition-transform duration-200 ${
        mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full md:translate-x-0"
      }`}
    >
      <div className="shrink-0 pb-3">
        <div className="flex items-center justify-between px-2">
          <div className="flex items-center gap-2">
            <img
              src="/logo.png"
              alt={t.appTitle}
              className="h-8 w-8 rounded-lg shadow-sm shrink-0 object-cover"
            />
            <div>
              <div className="font-semibold text-base tracking-tight text-slate-900 dark:text-slate-100">
                {t.appTitle}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {platformName} • Offline
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
            {onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label={t.review.close}
                className="md:hidden grid min-h-11 min-w-11 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      <nav className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-0.5 py-1">
          <NavItem
            id="overview"
            label={t.nav.overview}
            icon={<LayoutDashboard className="w-4 h-4" />}
            active={activeTab === "overview"}
            onSelect={handleTabSelect}
          />

          <div className="space-y-1">
            <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {t.nav.sectionClean}
            </div>
            {!isIos && (
              <NavItem
                id="smart_clean"
                label={t.nav.smartClean}
                icon={<Sparkles className="w-4 h-4" />}
                active={activeTab === "smart_clean"}
                onSelect={handleTabSelect}
              />
            )}
            <NavItem
              id="media"
              label={t.nav.media}
              icon={<ImageIcon className="w-4 h-4" />}
              active={activeTab === "media"}
              onSelect={handleTabSelect}
            />
            <NavItem
              id="documents"
              label={t.nav.documents}
              icon={<FileText className="w-4 h-4" />}
              active={activeTab === "documents"}
              onSelect={handleTabSelect}
            />
            <NavItem
              id="duplicates"
              label={t.nav.duplicates}
              icon={<Copy className="w-4 h-4" />}
              active={activeTab === "duplicates"}
              onSelect={handleTabSelect}
            />
            <NavItem
              id="large_files"
              label={t.nav.largeFiles}
              icon={<FileBox className="w-4 h-4" />}
              active={activeTab === "large_files"}
              onSelect={handleTabSelect}
            />
            {!isIos && (
              <NavItem
                id="space"
                label={t.nav.space}
                icon={<PieChart className="w-4 h-4" />}
                active={activeTab === "space"}
                onSelect={handleTabSelect}
              />
            )}
          </div>

          {!isIos && (
            <div className="space-y-1">
              <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {t.nav.sectionApps}
              </div>
              <NavItem
                id="uninstaller"
                label={t.nav.uninstaller}
                icon={<Grid2x2 className="w-4 h-4" />}
                active={activeTab === "uninstaller"}
                onSelect={handleTabSelect}
              />
              <NavItem
                id="leftovers"
                label={t.nav.leftovers}
                icon={<FolderSearch className="w-4 h-4" />}
                active={activeTab === "leftovers"}
                onSelect={handleTabSelect}
              />
            </div>
          )}

          <div className="space-y-1">
            <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {t.nav.sectionTools}
            </div>
            {!isIos && (
              <>
                <NavItem
                  id="developer"
                  label={t.nav.developer}
                  icon={<Code2 className="w-4 h-4" />}
                  active={activeTab === "developer"}
                  onSelect={handleTabSelect}
                />
                <NavItem
                  id="startup"
                  label={t.nav.startup}
                  icon={<Rocket className="w-4 h-4" />}
                  active={activeTab === "startup"}
                  onSelect={handleTabSelect}
                />
              </>
            )}
            <NavItem
              id="history"
              label={t.nav.history}
              icon={<History className="w-4 h-4" />}
              active={activeTab === "history"}
              onSelect={handleTabSelect}
            />
            <NavItem
              id="settings"
              label={t.nav.settings}
              icon={<Settings className="w-4 h-4" />}
              active={activeTab === "settings"}
              onSelect={handleTabSelect}
            />
          </div>
      </nav>

      <div className="shrink-0 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
          <span>
            {selectedCount} {t.common.selectedItems}
          </span>
          <span className="font-semibold text-blue-600 dark:text-blue-400">
            {formatBytes(selectedBytes)}
          </span>
        </div>
        <button
          type="button"
          disabled={selectedCount === 0}
          onClick={onOpenReview}
          className="min-h-11 w-full py-2.5 px-3 rounded-lg bg-blue-500 hover:bg-blue-400 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 text-slate-950 font-semibold text-sm transition-colors"
        >
          {t.common.reviewAndClean}
        </button>

        {onTriggerUpdate && (
          <div className="space-y-1">
            <button
              type="button"
              onClick={onTriggerUpdate}
              disabled={checkingUpdate || applyingUpdate}
              title={updateStatus?.note ?? t.updater.checkHint}
              className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-60 ${
                updateStatus?.has_update
                  ? "border-amber-500/45 bg-amber-500/15 text-amber-800 hover:bg-amber-500/25 dark:text-amber-200"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                {checkingUpdate || applyingUpdate ? (
                  <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-600 dark:text-blue-400" />
                ) : (
                  <Download className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                )}
                <span className="truncate">
                  {applyingUpdate
                    ? t.updater.updating
                    : checkingUpdate
                      ? t.updater.checking
                      : updateStatus?.has_update && updateStatus.latest_version
                        ? t.updater.updateNow.replace("{version}", updateStatus.latest_version)
                        : t.updater.checkUpdate}
                </span>
              </span>
              <span
                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                  updateStatus?.has_update
                    ? "bg-amber-500 text-slate-950"
                    : "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                }`}
              >
                {updateStatus?.has_update
                  ? t.updater.availableTag
                  : updateStatus?.current_version
                    ? `v${updateStatus.current_version}`
                    : t.updater.upToDateTag}
              </span>
            </button>
            {updateFeedback && (
              <div className="px-1 text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                {updateFeedback}
              </div>
            )}
          </div>
        )}

        <div className="relative">
          <Globe2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
          <select
            aria-label={t.settings.language}
            value={language}
            onChange={(event) => onChangeLanguage(event.target.value as LanguageCode)}
            className="min-h-11 w-full appearance-none rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-xs font-medium text-slate-700 outline-none transition-colors hover:bg-slate-100 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {Object.entries(localeNames).map(([code, name]) => (
              <option key={code} value={code}>{name}</option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
        </div>
      </div>
    </aside>
  );
};

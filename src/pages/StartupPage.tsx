import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  FolderOpen,
  Power,
  RefreshCw,
  Rocket,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type { StartupItem } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { cleanApi } from "../api/cleanApi";

interface StartupPageProps {
  onRevealPath: (path: string) => void;
  t: Translations;
}

type StartupFilter = "all" | "enabled" | "orphaned" | "disabled";

export const StartupPage: React.FC<StartupPageProps> = ({
  onRevealPath,
  t,
}) => {
  const [items, setItems] = useState<StartupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<StartupFilter>("all");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadItems = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await cleanApi.listStartupItems();
      setItems(list);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadItems();
  }, []);

  const enabledCount = useMemo(
    () => items.filter((i) => i.enabled).length,
    [items]
  );
  const orphanedCount = useMemo(
    () => items.filter((i) => i.is_orphaned).length,
    [items]
  );

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "enabled" && !item.enabled) return false;
      if (filter === "orphaned" && !item.is_orphaned) return false;
      if (filter === "disabled" && item.enabled) return false;
      if (
        q &&
        !item.label.toLowerCase().includes(q) &&
        !(item.program ?? "").toLowerCase().includes(q) &&
        !item.plist_path.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [items, filter, query]);

  const handleToggle = async (item: StartupItem) => {
    if (!item.can_toggle) return;
    const nextEnabled = !item.enabled;
    setBusyId(item.id);
    setErrorMsg(null);
    try {
      await cleanApi.toggleStartupItem(item.plist_path, nextEnabled);
      setItems((prev) =>
        prev.map((x) =>
          x.id === item.id
            ? {
                ...x,
                enabled: nextEnabled,
                reason: nextEnabled
                  ? item.run_at_load
                    ? "Tự khởi chạy cùng máy khi đăng nhập"
                    : "Dịch vụ nền đang bật"
                  : "Đã tắt khởi chạy cùng máy",
              }
            : x
        )
      );
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveOrphan = async (item: StartupItem) => {
    if (!item.is_orphaned || !item.can_toggle) return;
    setBusyId(item.id);
    setErrorMsg(null);
    try {
      await cleanApi.removeOrphanedStartupItem(item.plist_path);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Rocket className="w-6 h-6 text-blue-500" />
            {t.startup.title} ({items.length})
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t.startup.subtitle}
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadItems()}
          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          {t.startup.rescan}
        </button>
      </div>

      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-200">
        <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
        <span>{t.startup.safetyNotice}</span>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {t.startup.statTotal}
          </div>
          <div className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            {items.length}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-blue-500/30">
          <div className="text-xs text-blue-700 dark:text-blue-300">
            {t.startup.statEnabled}
          </div>
          <div className="text-xl font-bold text-blue-600 dark:text-blue-400 mt-1">
            {enabledCount}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-amber-500/30">
          <div className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" />
            {t.startup.statOrphaned}
          </div>
          <div className="text-xl font-bold text-amber-600 dark:text-amber-400 mt-1">
            {orphanedCount}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.startup.searchPlaceholder}
            aria-label={t.startup.searchPlaceholder}
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>

        {(
          [
            ["all", t.startup.filterAll, items.length],
            ["orphaned", t.startup.filterOrphaned, orphanedCount],
            ["enabled", t.startup.filterEnabled, enabledCount],
            ["disabled", t.startup.filterDisabled, items.length - enabledCount],
          ] as [StartupFilter, string, number][]
        ).map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
              filter === id
                ? "bg-blue-500/15 border-blue-500/50 text-blue-800 dark:text-blue-200"
                : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400"
            }`}
          >
            {label} ({count})
          </button>
        ))}
      </div>

      {filteredItems.length === 0 ? (
        <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500 dark:text-slate-400">
          {t.startup.empty}
        </div>
      ) : (
        <div className="space-y-2">
          {filteredItems.map((item) => (
            <div
              key={item.id}
              className={`flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl border ${
                item.is_orphaned
                  ? "bg-amber-500/5 border-amber-500/35"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"
              }`}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.label}
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                    {item.scope}
                  </span>
                  {item.is_apple_system && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 font-medium">
                      {t.startup.badgeSystem}
                    </span>
                  )}
                  {item.is_orphaned && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 font-semibold">
                      {t.startup.badgeOrphaned}
                    </span>
                  )}
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                      item.enabled
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {item.enabled ? t.startup.badgeEnabled : t.startup.badgeDisabled}
                  </span>
                </div>
                {item.program && (
                  <div className="text-xs text-slate-600 dark:text-slate-400 truncate">
                    {item.program}
                  </div>
                )}
                <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                  {item.reason} · {item.plist_path}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {item.can_toggle && (
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void handleToggle(item)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 ${
                      item.enabled
                        ? "border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        : "bg-blue-500 hover:bg-blue-400 border-blue-400 text-slate-950"
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    {item.enabled ? t.startup.disable : t.startup.enable}
                  </button>
                )}
                {item.is_orphaned && item.can_toggle && (
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void handleRemoveOrphan(item)}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {t.startup.removeOrphan}
                  </button>
                )}
                <button
                  type="button"
                  title={t.common.reveal}
                  onClick={() => onRevealPath(item.plist_path)}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <FolderOpen className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

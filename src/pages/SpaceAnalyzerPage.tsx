import React, { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Code2,
  File as FileIcon,
  Folder,
  FolderOpen,
  FolderTree,
  HardDrive,
  LayoutGrid,
  Lock,
  Pin,
  PinOff,
  Search,
  Shield,
  Trash2,
  TrendingUp,
} from "lucide-react";
import type {
  CategoryBreakdown,
  FileEntry,
  FolderContentItem,
  FolderGrowthResult,
  FolderSizeNode,
  NavTab,
} from "../types/clean";
import type { Translations } from "../i18n/vi";
import { cleanApi } from "../api/cleanApi";
import { formatBytes } from "../utils/format";
import {
  folderContainsProtectedChild,
  isFolderBlockedForDelete,
  isPathProtectedByFolder,
} from "../utils/folders";
import { BulkActionBar } from "../components/BulkActionBar";
import { RiskBadge } from "../components/RiskBadge";
import { VisualTreemap } from "../components/VisualTreemap";

interface SpaceAnalyzerPageProps {
  trees: FolderSizeNode[];
  breakdown: CategoryBreakdown[];
  growth: FolderGrowthResult;
  totalDiskUsedBytes?: number;
  totalScannedBytes?: number;
  unscannedSystemBytes?: number;
  trashSizeBytes?: number;
  hiddenSpaceHogs?: FileEntry[];
  timeMachineSnapshots?: string[];
  protectedFolders?: string[];
  folderRefreshVersion?: number;
  onToggleProtectFolder?: (folderPath: string) => void;
  onCleanDirectPaths?: (items: FolderContentItem[]) => void;
  onCleanHogFile?: (file: FileEntry) => void;
  onRevealPath?: (path: string) => void;
  onNavigate?: (tab: NavTab) => void;
  t: Translations;
}

const DIRECT_FILES_PAGE = 50;

function localizeSpaceCategory(category: string, t: Translations): string {
  const c = t.space.categories;
  switch (category) {
    case "Ứng dụng":
      return c.apps;
    case "Gói cài đặt":
      return c.installers;
    case "Video":
      return c.video;
    case "Hình ảnh":
      return c.images;
    case "Âm thanh":
      return c.audio;
    case "Tài liệu văn phòng":
    case "Tài liệu":
      return c.officeDocs;
    case "File nén & Sao lưu":
      return c.archives;
    case "Thiết kế & Đồ họa":
      return c.design;
    case "Developer & Build":
      return c.devBuild;
    case "Cache & Nhật ký":
    case "Cache":
      return c.cacheLogs;
    case "Thùng rác":
      return c.trash;
    case "Hệ thống & Dữ liệu bảo vệ (không xóa)":
      return c.systemProtected;
    case "Dữ liệu ứng dụng nặng (Media/Chat/VM)":
      return c.heavyAppData;
    case "Khác":
      return c.other;
    default:
      return category;
  }
}

function targetTabForCategory(category: string): NavTab | null {
  switch (category) {
    case "Tài liệu văn phòng":
    case "Tài liệu":
    case "File nén & Sao lưu":
    case "Thiết kế & Đồ họa":
      return "documents";
    case "Video":
    case "Hình ảnh":
    case "Âm thanh":
      return "media";
    case "Developer & Build":
      return "developer";
    case "Cache & Nhật ký":
    case "Cache":
    case "Gói cài đặt":
      return "smart_clean";
    case "Ứng dụng":
      return "uninstaller";
    default:
      return null;
  }
}

export const SpaceAnalyzerPage: React.FC<SpaceAnalyzerPageProps> = ({
  trees,
  breakdown,
  growth,
  totalDiskUsedBytes = 0,
  totalScannedBytes = 0,
  unscannedSystemBytes = 0,
  trashSizeBytes = 0,
  hiddenSpaceHogs = [],
  timeMachineSnapshots = [],
  protectedFolders = [],
  folderRefreshVersion = 0,
  onToggleProtectFolder,
  onCleanDirectPaths,
  onCleanHogFile,
  onRevealPath,
  onNavigate,
  t,
}) => {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<"tree" | "treemap">("tree");
  const [contentsByPath, setContentsByPath] = useState<
    Record<string, FolderContentItem[]>
  >({});
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(new Set());
  const [selectedMap, setSelectedMap] = useState<Map<string, FolderContentItem>>(
    new Map()
  );
  const [fileLimits, setFileLimits] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");

  useEffect(() => {
    setContentsByPath({});
    setSelectedMap(new Map());
  }, [trees, folderRefreshVersion]);

  useEffect(() => {
    if (protectedFolders.length === 0) return;
    setSelectedMap((prev) => {
      let changed = false;
      const next = new Map(prev);
      for (const [p] of next) {
        if (isFolderBlockedForDelete(p, protectedFolders)) {
          next.delete(p);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [protectedFolders]);

  const totalCat = breakdown.reduce((s, c) => s + c.size_bytes, 0) || 1;
  const treesSum = trees.reduce((s, n) => s + n.size_bytes, 0);
  const displayDiskUsed = totalDiskUsedBytes > 0 ? totalDiskUsedBytes : totalCat;
  const displayScanned = totalScannedBytes > 0 ? totalScannedBytes : treesSum;

  const sortedRoots = useMemo(
    () => [...trees].sort((a, b) => b.size_bytes - a.size_bytes),
    [trees]
  );

  const normalizedQuery = query.trim().toLowerCase();
  const filteredRoots = useMemo(() => {
    if (!normalizedQuery) return sortedRoots;
    const nodeMatches = (n: FolderSizeNode): boolean =>
      n.name.toLowerCase().includes(normalizedQuery) ||
      n.path.toLowerCase().includes(normalizedQuery) ||
      n.children.some(nodeMatches);
    return sortedRoots.filter(nodeMatches);
  }, [sortedRoots, normalizedQuery]);

  const loadContents = async (folderPath: string) => {
    if (contentsByPath[folderPath] || loadingPaths.has(folderPath)) return;
    setLoadingPaths((prev) => new Set(prev).add(folderPath));
    try {
      const res = await cleanApi.listFolderContents(folderPath);
      setContentsByPath((prev) => ({ ...prev, [folderPath]: res.items }));
    } catch {
      setContentsByPath((prev) => ({ ...prev, [folderPath]: [] }));
    } finally {
      setLoadingPaths((prev) => {
        const next = new Set(prev);
        next.delete(folderPath);
        return next;
      });
    }
  };

  const toggleExpand = (folderPath: string) => {
    const willOpen = !expanded.has(folderPath);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (willOpen) next.add(folderPath);
      else next.delete(folderPath);
      return next;
    });
    if (willOpen) {
      void loadContents(folderPath);
    }
  };

  const expandLargestChain = () => {
    const next = new Set<string>();
    let cur = sortedRoots[0];
    while (cur) {
      next.add(cur.path);
      void loadContents(cur.path);
      cur = cur.children[0];
    }
    setExpanded(next);
  };

  const toggleItemSelection = (item: FolderContentItem) => {
    if (item.is_protected || isFolderBlockedForDelete(item.path, protectedFolders)) {
      return;
    }
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(item.path)) next.delete(item.path);
      else next.set(item.path, item);
      return next;
    });
  };

  const selectedItems = useMemo(() => Array.from(selectedMap.values()), [selectedMap]);
  const selectedTotalBytes = useMemo(
    () => selectedItems.reduce((s, it) => s + it.size_bytes, 0),
    [selectedItems]
  );

  const renderTreeNode = (
    node: FolderSizeNode,
    depth: number,
    scaleBaseBytes: number
  ): React.ReactNode => {
    const isRoot = depth === 0;
    const isOpen = expanded.has(node.path);
    const isPinned = isPathProtectedByFolder(node.path, protectedFolders);
    const hasProtChild = folderContainsProtectedChild(node.path, protectedFolders);
    const isBlocked = isFolderBlockedForDelete(node.path, protectedFolders);
    const pct = Math.min(100, Math.round((node.size_bytes / Math.max(1, scaleBaseBytes)) * 100));

    const fetched = contentsByPath[node.path] ?? [];
    const scannedChildMap = new Map(node.children.map((c) => [c.path, c]));
    const extraDirs: FolderSizeNode[] = fetched
      .filter((it) => it.is_dir && !scannedChildMap.has(it.path))
      .map((it) => ({
        path: it.path,
        name: it.name,
        size_bytes: it.size_bytes,
        file_count: it.file_count,
        children: [],
        type_breakdown: [],
        is_code_project: it.is_code_project,
      }));

    const childDirs = [...node.children, ...extraDirs].filter((c) => {
      if (!normalizedQuery) return true;
      return (
        c.name.toLowerCase().includes(normalizedQuery) ||
        c.path.toLowerCase().includes(normalizedQuery) ||
        node.name.toLowerCase().includes(normalizedQuery)
      );
    });
    const directFiles = fetched.filter((it) => {
      if (it.is_dir) return false;
      if (!normalizedQuery) return true;
      return (
        it.name.toLowerCase().includes(normalizedQuery) ||
        node.name.toLowerCase().includes(normalizedQuery)
      );
    });
    const limit = fileLimits[node.path] ?? DIRECT_FILES_PAGE;
    const visibleFiles = directFiles.slice(0, limit);

    const directItemPayload: FolderContentItem = {
      path: node.path,
      name: node.name,
      is_dir: true,
      size_bytes: node.size_bytes,
      file_count: node.file_count,
      modified_at: null,
      category_label: t.folders.folderLabel,
      is_protected: isBlocked,
    };
    const isChecked = selectedMap.has(node.path);

    return (
      <div key={node.path} className="space-y-1.5">
        <div
          className={`flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border transition ${
            isPinned
              ? "bg-amber-500/5 border-amber-500/35"
              : isChecked
                ? "bg-blue-500/5 border-blue-500/35"
                : "bg-slate-50/70 dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
          }`}
          style={{ marginLeft: depth > 0 ? `${Math.min(depth, 5) * 16}px` : undefined }}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => toggleExpand(node.path)}
              aria-label={isOpen ? "Collapse folder" : "Expand folder"}
              className="p-1 rounded-md text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 shrink-0"
            >
              {isOpen ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </button>

            {!isRoot && onCleanDirectPaths && (
              <input
                type="checkbox"
                checked={isChecked}
                disabled={isBlocked}
                aria-label={`${node.name} · ${formatBytes(node.size_bytes)}`}
                onChange={() => toggleItemSelection(directItemPayload)}
                className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-blue-500 shrink-0"
              />
            )}

            <button
              type="button"
              onClick={() => toggleExpand(node.path)}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
              title={node.path}
            >
              <Folder
                className={`w-4 h-4 shrink-0 ${
                  isPinned ? "text-amber-500" : isRoot ? "text-cyan-500" : "text-blue-500"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {node.name}
                  </span>
                  {isRoot && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                      {t.folders.rootProtectedNote}
                    </span>
                  )}
                  {node.is_code_project && (
                    <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 font-medium">
                      <Code2 className="w-3 h-3" /> {t.folders.codeProjectBadge}
                    </span>
                  )}
                  {isPinned && (
                    <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                      <Lock className="w-3 h-3" /> {t.folders.protected}
                    </span>
                  )}
                  {!isPinned && hasProtChild && (
                    <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                      <Lock className="w-3 h-3" /> {t.folders.containsProtected}
                    </span>
                  )}
                  {(node.type_breakdown ?? []).slice(0, 3).map((tb) => (
                    <span
                      key={tb.category}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    >
                      {localizeSpaceCategory(tb.category, t)}: {formatBytes(tb.size_bytes)}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <div className="w-28 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden shrink-0">
                    <div
                      className={`h-full rounded-full ${
                        isPinned ? "bg-amber-500" : "bg-blue-500"
                      }`}
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {node.file_count.toLocaleString()} {t.space.files} · {node.path}
                  </span>
                </div>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {formatBytes(node.size_bytes)}
            </span>
            {onToggleProtectFolder && (
              <button
                type="button"
                onClick={() => onToggleProtectFolder(node.path)}
                aria-label={`${isPinned ? t.folders.unprotect : t.folders.protect} ${node.name}`}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1 ${
                  isPinned
                    ? "bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300"
                    : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {isPinned ? (
                  <>
                    <PinOff className="w-3.5 h-3.5" /> {t.folders.unprotect}
                  </>
                ) : (
                  <>
                    <Pin className="w-3.5 h-3.5" /> {t.folders.protect}
                  </>
                )}
              </button>
            )}
            {!isRoot && !isBlocked && onCleanDirectPaths && (
              <button
                type="button"
                aria-label={`${t.leftovers.clean} ${node.name}`}
                onClick={() => onCleanDirectPaths([directItemPayload])}
                className="px-2.5 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" /> {t.leftovers.clean}
              </button>
            )}
            {onRevealPath && (
              <button
                type="button"
                title={t.common.reveal}
                onClick={() => onRevealPath(node.path)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <FolderOpen className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {isOpen && (
          <div className="space-y-1.5">
            {loadingPaths.has(node.path) && (
              <div
                className="text-xs text-slate-500 dark:text-slate-400 py-1"
                style={{ marginLeft: `${Math.min(depth + 1, 6) * 16}px` }}
              >
                {t.folders.loadingContents}
              </div>
            )}

            {childDirs.map((child) =>
              renderTreeNode(child, depth + 1, Math.max(1, node.size_bytes))
            )}

            {visibleFiles.map((file) => {
              const fileProtected =
                file.is_protected ||
                isPathProtectedByFolder(file.path, protectedFolders);
              const checked = selectedMap.has(file.path);
              return (
                <div
                  key={file.path}
                  className={`flex items-center justify-between gap-3 p-2.5 rounded-lg border ${
                    fileProtected
                      ? "bg-amber-500/5 border-amber-500/25 opacity-80"
                      : checked
                        ? "bg-blue-500/5 border-blue-500/35"
                        : "bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-800"
                  }`}
                  style={{ marginLeft: `${Math.min(depth + 1, 6) * 16}px` }}
                >
                  <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                    {onCleanDirectPaths && (
                      <input
                        type="checkbox"
                        disabled={fileProtected}
                        checked={checked}
                        onChange={() => toggleItemSelection(file)}
                        className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-blue-500 shrink-0"
                      />
                    )}
                    <FileIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {file.name}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                          {localizeSpaceCategory(file.category_label, t)}
                        </span>
                        {fileProtected && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300">
                            <Lock className="w-2.5 h-2.5" /> {t.folders.protected}
                          </span>
                        )}
                      </div>
                    </div>
                  </label>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {formatBytes(file.size_bytes)}
                    </span>
                    {!fileProtected && onCleanDirectPaths && (
                      <button
                        type="button"
                        aria-label={`${t.leftovers.clean} ${file.name}`}
                        onClick={() => onCleanDirectPaths([file])}
                        className="px-2 py-1 rounded-md bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" /> {t.leftovers.clean}
                      </button>
                    )}
                    {onRevealPath && (
                      <button
                        type="button"
                        title={t.common.reveal}
                        onClick={() => onRevealPath(file.path)}
                        className="p-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {directFiles.length > limit && (
              <div style={{ marginLeft: `${Math.min(depth + 1, 6) * 16}px` }}>
                <button
                  type="button"
                  onClick={() =>
                    setFileLimits((prev) => ({
                      ...prev,
                      [node.path]: limit + DIRECT_FILES_PAGE,
                    }))
                  }
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline py-1"
                >
                  {t.folders.showMoreFiles.replace(
                    "{count}",
                    String(directFiles.length - limit)
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          {t.nav.space}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          {t.space.description}
        </p>
      </div>

      {breakdown.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {t.space.totalDiskUsed}
            </div>
            <div className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">
              {formatBytes(displayDiskUsed)}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-blue-500/30">
            <div className="text-xs text-blue-700 dark:text-blue-300">
              {t.space.scannedCleanable}
            </div>
            <div className="text-xl font-bold text-blue-600 dark:text-blue-400 mt-1">
              {formatBytes(displayScanned)}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Shield className="w-3.5 h-3.5 text-slate-400" />
              {t.space.systemProtected}
            </div>
            <div className="text-xl font-bold text-slate-700 dark:text-slate-200 mt-1">
              {formatBytes(unscannedSystemBytes)}
            </div>
          </div>
        </div>
      )}

      {protectedFolders.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2">
          <div className="text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            {t.folders.protectedFoldersTitle} ({protectedFolders.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {protectedFolders.map((pf) => (
              <div
                key={pf}
                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-900 border border-amber-500/30 text-xs text-slate-800 dark:text-slate-200"
              >
                <span className="truncate max-w-md" title={pf}>
                  {pf}
                </span>
                {onToggleProtectFolder && (
                  <button
                    type="button"
                    onClick={() => onToggleProtectFolder(pf)}
                    className="text-amber-700 dark:text-amber-300 hover:underline font-medium"
                  >
                    {t.folders.unprotect}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
          {t.space.allocation}
        </div>
        {breakdown.map((c) => {
          const pct = Math.min(100, (c.size_bytes / totalCat) * 100);
          const navTarget = onNavigate ? targetTabForCategory(c.category) : null;
          const displayLabel = localizeSpaceCategory(c.category, t);
          const barContent = (
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <span>{displayLabel}</span>
                  {navTarget && (
                    <span className="text-[10px] text-blue-600 dark:text-blue-400 font-medium">
                      →
                    </span>
                  )}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  {formatBytes(c.size_bytes)} • {pct.toFixed(1)}%
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div className="h-full bg-blue-500 rounded-full" style={{ width: `${pct}%` }} />
              </div>
            </div>
          );

          if (navTarget && onNavigate) {
            return (
              <button
                key={c.category}
                type="button"
                onClick={() => onNavigate(navTarget)}
                className="w-full text-left rounded-lg p-1.5 -mx-1.5 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 transition"
              >
                {barContent}
              </button>
            );
          }

          return <div key={c.category}>{barContent}</div>;
        })}
      </div>

      {hiddenSpaceHogs.length > 0 && (
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-amber-500/35 space-y-3">
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-amber-500" />
              {t.space.hogsTitle} ({hiddenSpaceHogs.length})
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t.space.hogsHint}
            </p>
          </div>
          <div className="space-y-2">
            {hiddenSpaceHogs.map((hog) => {
              const title = hog.evidence[0]?.detail ?? (hog.path.split(/[\\/]/).pop() || hog.path);
              const isProtected =
                hog.risk === "Protected" || isFolderBlockedForDelete(hog.path, protectedFolders);
              return (
                <div
                  key={hog.id}
                  className={`flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border ${
                    isProtected
                      ? "bg-amber-500/5 border-amber-500/25"
                      : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {title}
                      </span>
                      {hog.project_name && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                          {hog.project_name}
                        </span>
                      )}
                      <RiskBadge risk={isProtected ? "Protected" : hog.risk} t={t} />
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {hog.reason} · {hog.path}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {formatBytes(hog.size_bytes)}
                    </span>
                    {!isProtected && onCleanHogFile && (
                      <button
                        type="button"
                        aria-label={`${t.leftovers.clean} ${title}`}
                        onClick={() => onCleanHogFile(hog)}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> {t.leftovers.clean}
                      </button>
                    )}
                    {onRevealPath && (
                      <button
                        type="button"
                        title={t.common.reveal}
                        onClick={() => onRevealPath(hog.path)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <FolderOpen className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(trees.length > 0 || unscannedSystemBytes > 0) && (
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              {t.space.treemap}: {t.space.rootFolders} ({formatBytes(treesSum)})
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode("tree")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 ${
                    viewMode === "tree"
                      ? "bg-blue-500/20 text-blue-700 dark:text-blue-300"
                      : "text-slate-600 dark:text-slate-400"
                  }`}
                >
                  <FolderTree className="w-3.5 h-3.5" /> {t.space.viewTree}
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("treemap")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 ${
                    viewMode === "treemap"
                      ? "bg-blue-500/20 text-blue-700 dark:text-blue-300"
                      : "text-slate-600 dark:text-slate-400"
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" /> {t.space.viewTreemap}
                </button>
              </div>
              {viewMode === "tree" && (
                <>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={t.folders.searchPlaceholder}
                      aria-label={t.folders.searchPlaceholder}
                      className="pl-8 pr-3 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={expandLargestChain}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {t.folders.expandLargest}
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpanded(new Set())}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {t.folders.collapseAll}
                  </button>
                </>
              )}
            </div>
          </div>

          {viewMode === "treemap" ? (
            <VisualTreemap trees={trees} onRevealPath={onRevealPath} t={t} />
          ) : (
            <>
              {onCleanDirectPaths && selectedItems.length > 0 && (
                <BulkActionBar
                  t={t}
                  pageSelectedCount={selectedItems.length}
                  pageSelectedBytes={selectedTotalBytes}
                  totalPlanCount={selectedItems.length}
                  totalPlanBytes={selectedTotalBytes}
                  onClearAll={() => setSelectedMap(new Map())}
                  onOpenReview={() => onCleanDirectPaths(selectedItems)}
                />
              )}

              <div className="space-y-2">
                {filteredRoots.map((rootNode) =>
                  renderTreeNode(rootNode, 0, Math.max(1, treesSum))
                )}

                {trashSizeBytes > 0 && (
                  <div className="flex items-center justify-between gap-3 p-3 rounded-xl border bg-amber-500/10 border-amber-500/30">
                    <div className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-200">
                      <Trash2 className="w-4 h-4 shrink-0" />
                      <span>{t.overview.trashPending}</span>
                      <span className="text-xs font-normal opacity-80">(~/.Trash)</span>
                    </div>
                    <span className="text-sm font-bold text-amber-900 dark:text-amber-100">
                      {formatBytes(trashSizeBytes)}
                    </span>
                  </div>
                )}

                {unscannedSystemBytes > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border bg-slate-100 dark:bg-slate-800/70 border-slate-300 dark:border-slate-700">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                        <Shield className="w-4 h-4 shrink-0 text-slate-500" />
                        <span>{t.space.systemProtected}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {t.space.systemProtectedDesc}
                      </div>
                      {timeMachineSnapshots.length > 0 && (
                        <div className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-1">
                          {t.space.tmSnapshotsTitle} ({timeMachineSnapshots.length}):{" "}
                          {timeMachineSnapshots.slice(0, 2).join(", ")}
                          {timeMachineSnapshots.length > 2 ? "…" : ""}
                        </div>
                      )}
                    </div>
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100 shrink-0">
                      {formatBytes(unscannedSystemBytes)}
                    </span>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="text-sm font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-amber-500 dark:text-amber-400" />
          {t.space.growth}
        </div>
        {growth.status === "insufficient_history" ? (
          <p role="status" className="text-xs leading-5 text-slate-600 dark:text-slate-300">
            {t.space.growthInsufficientHistory}
          </p>
        ) : growth.status === "scope_changed" ? (
          <p role="status" className="text-xs leading-5 text-amber-800 dark:text-amber-200">
            {t.space.growthScopeChanged}
          </p>
        ) : growth.status === "scope_unknown" ? (
          <p role="status" className="text-xs leading-5 text-amber-800 dark:text-amber-200">
            {t.space.growthScopeUnknown}
          </p>
        ) : growth.deltas.length === 0 ? (
          <p role="status" className="text-xs leading-5 text-slate-600 dark:text-slate-300">
            {t.space.growthNoChange}
          </p>
        ) : (
          growth.deltas.slice(0, 6).map((g) => (
            <div
              key={g.path}
              className="flex justify-between text-xs p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800/60"
            >
              <span className="text-slate-700 dark:text-slate-300 truncate pr-4">{g.path}</span>
              <span className={`font-semibold shrink-0 ${g.delta_bytes >= 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"}`}>
                {g.delta_bytes >= 0 ? "+" : "−"}{formatBytes(Math.abs(g.delta_bytes))}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

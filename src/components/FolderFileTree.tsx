import React, { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Lock,
  Pin,
  PinOff,
  Trash2,
} from "lucide-react";
import type { FileCategory, FileEntry } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";
import {
  buildFileEntryTree,
  collectSubtreeFiles,
  folderContainsProtectedChild,
  isFolderBlockedForDelete,
  isPathProtectedByFolder,
  type FileTreeNode,
} from "../utils/folders";
import { RiskBadge } from "./RiskBadge";

const FILES_PER_FOLDER_PAGE = 50;

interface FolderFileTreeProps {
  files: FileEntry[];
  selectedIds: Set<string>;
  protectedFolders: string[];
  onToggleFile: (id: string) => void;
  onSelectBatchFiles: (ids: string[]) => void;
  onClearBatchFiles: (ids: string[]) => void;
  onToggleProtectFolder: (folderPath: string) => void;
  onCleanSingleFile: (file: FileEntry) => void;
  onCleanFolderFiles: (fileIds: string[]) => void;
  onRevealPath: (path: string) => void;
  t: Translations;
}

export const FolderFileTree: React.FC<FolderFileTreeProps> = ({
  files,
  selectedIds,
  protectedFolders,
  onToggleFile,
  onSelectBatchFiles,
  onClearBatchFiles,
  onToggleProtectFolder,
  onCleanSingleFile,
  onCleanFolderFiles,
  onRevealPath,
  t,
}) => {
  const tree = useMemo(() => buildFileEntryTree(files), [files]);
  const totalBytes = useMemo(
    () => Math.max(1, tree.reduce((s, n) => s + n.totalBytes, 0)),
    [tree]
  );

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [folderFileLimits, setFolderFileLimits] = useState<Record<string, number>>({});

  useEffect(() => {
    if (files.length <= 30) {
      const all = new Set<string>();
      const collect = (nodes: FileTreeNode[]) => {
        for (const n of nodes) {
          all.add(n.path);
          collect(n.children);
        }
      };
      collect(tree);
      setExpanded(all);
    } else if (tree.length > 0) {
      setExpanded(new Set([tree[0].path]));
    } else {
      setExpanded(new Set());
    }
    setFolderFileLimits({});
  }, [tree, files.length]);

  const toggleExpand = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const expandLargestChain = () => {
    const next = new Set<string>();
    let cur = tree[0];
    while (cur) {
      next.add(cur.path);
      cur = cur.children[0];
    }
    setExpanded(next);
  };

  const renderNode = (node: FileTreeNode, depth: number): React.ReactNode => {
    const isOpen = expanded.has(node.path);
    const isPinnedProtected = isPathProtectedByFolder(node.path, protectedFolders);
    const hasProtectedChild = folderContainsProtectedChild(node.path, protectedFolders);
    const isBlockedFolder = isFolderBlockedForDelete(node.path, protectedFolders);

    const subtreeFiles = collectSubtreeFiles(node);
    const actionableIds = subtreeFiles
      .filter(
        (f) =>
          f.risk !== "Protected" &&
          !isPathProtectedByFolder(f.path, protectedFolders)
      )
      .map((f) => f.id);

    const selectedCount = actionableIds.filter((id) => selectedIds.has(id)).length;
    const allSelected = actionableIds.length > 0 && selectedCount === actionableIds.length;
    const someSelected = selectedCount > 0 && !allSelected;
    const pct = Math.min(100, Math.round((node.totalBytes / totalBytes) * 100));

    const topCategories = Object.entries(node.categoryTotals)
      .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
      .slice(0, 2);

    const limit = folderFileLimits[node.path] ?? FILES_PER_FOLDER_PAGE;
    const visibleDirectFiles = node.directFiles.slice(0, limit);

    return (
      <div key={node.path} className="space-y-1.5">
        <div
          className={`tree-indent flex flex-col items-stretch gap-3 p-3 rounded-xl border transition sm:flex-row sm:flex-wrap sm:items-center sm:justify-between ${
            isPinnedProtected
              ? "bg-amber-500/5 border-amber-500/35"
              : selectedCount > 0
                ? "bg-blue-500/5 border-blue-500/35"
                : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
          }`}
          style={{
            "--tree-indent": `${Math.min(depth, 5) * 16}px`,
            "--tree-indent-mobile": `${Math.min(depth, 5) * 8}px`,
          } as React.CSSProperties}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => toggleExpand(node.path)}
              aria-label={isOpen ? "Collapse folder" : "Expand folder"}
              className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 sm:min-h-8 sm:min-w-8"
            >
              {isOpen ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </button>

            <label className="grid h-11 w-11 shrink-0 place-items-center sm:h-5 sm:w-5">
            <input
              type="checkbox"
              ref={(el) => {
                if (el) el.indeterminate = someSelected;
              }}
              checked={allSelected}
              disabled={actionableIds.length === 0 || isBlockedFolder}
              aria-label={`${node.name} (${node.fileCount} ${t.space.files})`}
              onChange={() => {
                if (actionableIds.length === 0 || isBlockedFolder) return;
                if (allSelected) onClearBatchFiles(actionableIds);
                else onSelectBatchFiles(actionableIds);
              }}
              className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-blue-500 shrink-0"
            />
            </label>

            <button
              type="button"
              onClick={() => toggleExpand(node.path)}
              className="flex items-center gap-2 min-w-0 flex-1 text-left"
              title={node.path}
            >
              <Folder
                className={`w-4 h-4 shrink-0 ${
                  isPinnedProtected ? "text-amber-500" : "text-blue-500"
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {node.name}
                  </span>
                  {isPinnedProtected && (
                    <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                      <Lock className="w-3 h-3" /> {t.folders.protected}
                    </span>
                  )}
                  {!isPinnedProtected && hasProtectedChild && (
                    <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                      <Lock className="w-3 h-3" /> {t.folders.containsProtected}
                    </span>
                  )}
                  {topCategories.map(([cat, bytes]) => (
                    <span
                      key={cat}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                    >
                      {t.categories[cat as FileCategory] ?? cat}: {formatBytes(bytes ?? 0)}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <div className="w-24 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden shrink-0">
                    <div
                      className={`h-full rounded-full ${
                        isPinnedProtected ? "bg-amber-500" : "bg-blue-500"
                      }`}
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {node.fileCount.toLocaleString()} {t.space.files} · {node.path}
                  </span>
                </div>
              </div>
            </button>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0 sm:justify-end">
            <span className="mr-auto text-sm font-bold text-slate-800 dark:text-slate-200 sm:mr-0">
              {formatBytes(node.totalBytes)}
            </span>
            <button
              type="button"
              onClick={() => onToggleProtectFolder(node.path)}
              aria-label={`${isPinnedProtected ? t.folders.unprotect : t.folders.protect} ${node.name}`}
              className={`min-h-11 px-2.5 py-2 rounded-lg border text-xs font-medium flex items-center gap-1 sm:min-h-9 sm:py-1.5 ${
                isPinnedProtected
                  ? "bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300"
                  : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              {isPinnedProtected ? (
                <>
                  <PinOff className="w-3.5 h-3.5" /> {t.folders.unprotect}
                </>
              ) : (
                <>
                  <Pin className="w-3.5 h-3.5" /> {t.folders.protect}
                </>
              )}
            </button>
            {!isBlockedFolder && actionableIds.length > 0 && (
              <button
                type="button"
                aria-label={`${t.folders.cleanFolder} ${node.name}`}
                onClick={() => onCleanFolderFiles(actionableIds)}
                className="min-h-11 px-2.5 py-2 rounded-lg bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold text-xs flex items-center gap-1 sm:min-h-9 sm:py-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> {t.folders.cleanFolder}
              </button>
            )}
            <button
              type="button"
              title={t.common.reveal}
              onClick={() => onRevealPath(node.path)}
              className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 sm:min-h-8 sm:min-w-8 sm:p-1.5"
            >
              <FolderOpen className="w-4 h-4" />
            </button>
          </div>
        </div>

        {isOpen && (
          <div className="space-y-1.5">
            {node.children.map((child) => renderNode(child, depth + 1))}

            {visibleDirectFiles.map((f) => {
              const fileName = f.path.split(/[\\/]/).pop() ?? f.path;
              const fileProtected =
                f.risk === "Protected" ||
                isPathProtectedByFolder(f.path, protectedFolders);
              return (
                <div
                  key={f.id}
                  className={`tree-indent flex flex-col gap-2.5 p-2.5 rounded-lg border sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${
                    fileProtected
                      ? "bg-amber-500/5 border-amber-500/25 opacity-80"
                      : "bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800"
                  }`}
                  style={{
                    "--tree-indent": `${Math.min(depth + 1, 6) * 16}px`,
                    "--tree-indent-mobile": `${Math.min(depth + 1, 6) * 8}px`,
                  } as React.CSSProperties}
                >
                  <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={fileProtected}
                      checked={selectedIds.has(f.id)}
                      onChange={() => onToggleFile(f.id)}
                      className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-blue-500"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {fileName}
                        </span>
                        <RiskBadge risk={fileProtected ? "Protected" : f.risk} t={t} />
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                          {t.categories[f.category] ?? f.category}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {f.reason}
                      </div>
                    </div>
                  </label>
                  <div className="flex items-center justify-between gap-2 sm:shrink-0 sm:justify-end">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {formatBytes(f.size_bytes)}
                    </span>
                    {!fileProtected && (
                      <button
                        type="button"
                        aria-label={`${t.leftovers.clean} ${fileName}`}
                        onClick={() => onCleanSingleFile(f)}
                        className="min-h-11 px-2.5 py-2 rounded-md bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold text-xs flex items-center gap-1 sm:min-h-8 sm:px-2 sm:py-1"
                      >
                        <Trash2 className="w-3 h-3" /> {t.leftovers.clean}
                      </button>
                    )}
                    <button
                      type="button"
                      title={t.common.reveal}
                      onClick={() => onRevealPath(f.path)}
                      className="grid min-h-11 min-w-11 place-items-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 sm:min-h-8 sm:min-w-8 sm:p-1"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}

            {node.directFiles.length > limit && (
              <div style={{ marginLeft: `${Math.min(depth + 1, 6) * 16}px` }}>
                <button
                  type="button"
                  onClick={() =>
                    setFolderFileLimits((prev) => ({
                      ...prev,
                      [node.path]: limit + FILES_PER_FOLDER_PAGE,
                    }))
                  }
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline py-1"
                >
                  {t.folders.showMoreFiles.replace(
                    "{count}",
                    String(node.directFiles.length - limit)
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  if (tree.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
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
      </div>
      <div className="space-y-2">{tree.map((node) => renderNode(node, 0))}</div>
    </div>
  );
};

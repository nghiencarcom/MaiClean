import React, { useState } from "react";
import { FolderOpen, FolderTree, List, Lock, Trash2 } from "lucide-react";
import type { FileCategory, FileEntry } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";
import { isPathProtectedByFolder } from "../utils/folders";
import { RiskBadge } from "../components/RiskBadge";
import { BulkActionBar } from "../components/BulkActionBar";
import { FolderFileTree } from "../components/FolderFileTree";

interface SmartCleanPageProps {
  files: FileEntry[];
  selectedIds: Set<string>;
  protectedFolders?: string[];
  totalPlanCount: number;
  totalPlanBytes: number;
  onToggleFile: (id: string) => void;
  onSelectBatchFiles: (ids: string[]) => void;
  onClearBatchFiles: (ids: string[]) => void;
  onToggleProtectFolder?: (folderPath: string) => void;
  onRevealPath: (path: string) => void;
  onCleanSingleFile: (file: FileEntry) => void;
  onOpenReview: (fileIds: string[]) => void;
  t: Translations;
}

const SMART_CATEGORIES: FileCategory[] = [
  "Temporary",
  "BrowserCache",
  "SystemLog",
  "OldInstaller",
  "Download",
];

export const SmartCleanPage: React.FC<SmartCleanPageProps> = ({
  files,
  selectedIds,
  protectedFolders = [],
  totalPlanCount,
  totalPlanBytes,
  onToggleFile,
  onSelectBatchFiles,
  onClearBatchFiles,
  onToggleProtectFolder,
  onRevealPath,
  onCleanSingleFile,
  onOpenReview,
  t,
}) => {
  const [filterCategory, setFilterCategory] = useState<string>("ALL");
  const [viewMode, setViewMode] = useState<"tree" | "list">("tree");

  const smartFiles = files.filter((f) => SMART_CATEGORIES.includes(f.category));
  const visible =
    filterCategory === "ALL"
      ? smartFiles
      : smartFiles.filter((f) => f.category === filterCategory);

  const safeIds = visible
    .filter(
      (f) => f.risk === "Low" && !isPathProtectedByFolder(f.path, protectedFolders)
    )
    .map((f) => f.id);
  const allActionableIds = visible
    .filter(
      (f) =>
        f.risk !== "Protected" &&
        !isPathProtectedByFolder(f.path, protectedFolders)
    )
    .map((f) => f.id);
  const selectedOnPage = visible.filter((f) => selectedIds.has(f.id));
  const pageSelectedBytes = selectedOnPage.reduce((s, f) => s + f.size_bytes, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t.nav.smartClean} ({visible.length})
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t.smartClean.description}
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5">
          <button
            type="button"
            onClick={() => setViewMode("tree")}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 ${
              viewMode === "tree"
                ? "bg-teal-500/20 text-teal-700 dark:text-teal-300"
                : "text-slate-600 dark:text-slate-400"
            }`}
          >
            <FolderTree className="w-3.5 h-3.5" /> {t.folders.viewTree}
          </button>
          <button
            type="button"
            onClick={() => setViewMode("list")}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 ${
              viewMode === "list"
                ? "bg-teal-500/20 text-teal-700 dark:text-teal-300"
                : "text-slate-600 dark:text-slate-400"
            }`}
          >
            <List className="w-3.5 h-3.5" /> {t.folders.viewList}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {["ALL", ...SMART_CATEGORIES].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setFilterCategory(cat)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
              filterCategory === cat
                ? "bg-teal-500/20 text-teal-700 dark:text-teal-300 border-teal-500/40"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            {t.categories[cat as keyof typeof t.categories] ?? cat}
          </button>
        ))}
      </div>

      <BulkActionBar
        t={t}
        pageSelectedCount={selectedOnPage.length}
        pageSelectedBytes={pageSelectedBytes}
        totalPlanCount={totalPlanCount}
        totalPlanBytes={totalPlanBytes}
        onSelectSafe={() => onSelectBatchFiles(safeIds)}
        safeLabel={`${t.bulk.selectSafe} (${safeIds.length})`}
        onSelectAll={() => onSelectBatchFiles(allActionableIds)}
        selectAllLabel={`${t.bulk.selectAll} (${allActionableIds.length})`}
        onClearAll={() => onClearBatchFiles(allActionableIds)}
        onOpenReview={() => onOpenReview(selectedOnPage.map((f) => f.id))}
      />

      {visible.length === 0 ? (
        <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500 dark:text-slate-400">
          {t.smartClean.empty}
        </div>
      ) : viewMode === "tree" ? (
        <FolderFileTree
          files={visible}
          selectedIds={selectedIds}
          protectedFolders={protectedFolders}
          onToggleFile={onToggleFile}
          onSelectBatchFiles={onSelectBatchFiles}
          onClearBatchFiles={onClearBatchFiles}
          onToggleProtectFolder={onToggleProtectFolder ?? (() => {})}
          onCleanSingleFile={onCleanSingleFile}
          onCleanFolderFiles={onOpenReview}
          onRevealPath={onRevealPath}
          t={t}
        />
      ) : (
        <div className="space-y-2">
          {visible.map((f) => {
            const fileProtected =
              f.risk === "Protected" ||
              isPathProtectedByFolder(f.path, protectedFolders);
            return (
              <div
                key={f.id}
                className="flex items-start justify-between gap-4 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
              >
                <label className="flex items-start gap-3 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={fileProtected}
                    checked={selectedIds.has(f.id)}
                    onChange={() => onToggleFile(f.id)}
                    className="mt-1 rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-teal-500"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {f.path.split(/[\\/]/).pop()}
                      </span>
                      <RiskBadge risk={fileProtected ? "Protected" : f.risk} t={t} />
                      <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                        {f.category}
                      </span>
                      {fileProtected && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300">
                          <Lock className="w-2.5 h-2.5" /> {t.folders.protected}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 break-all mt-1">
                      {f.path}
                    </div>
                    <div className="text-xs text-teal-600 dark:text-teal-400/90 mt-1">
                      {f.reason}
                    </div>
                  </div>
                </label>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    {formatBytes(f.size_bytes)}
                  </span>
                  {!fileProtected && (
                    <button
                      type="button"
                      aria-label={`${t.leftovers.clean} ${f.path.split(/[\\/]/).pop() ?? f.path}`}
                      onClick={() => onCleanSingleFile(f)}
                      className="px-2.5 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> {t.leftovers.clean}
                    </button>
                  )}
                  <button
                    type="button"
                    title={t.common.reveal}
                    onClick={() => onRevealPath(f.path)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <FolderOpen className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

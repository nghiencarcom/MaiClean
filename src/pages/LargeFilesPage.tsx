import React, { useMemo, useState } from "react";
import { Eye, FolderOpen, FolderTree, List, Lock, PackageSearch, Trash2 } from "lucide-react";
import type { FileEntry } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";
import { isPathProtectedByFolder } from "../utils/folders";
import { RiskBadge } from "../components/RiskBadge";
import { BulkActionBar } from "../components/BulkActionBar";
import { FolderFileTree } from "../components/FolderFileTree";

type LargeTypeFilter =
  | "all"
  | "office"
  | "archive"
  | "installer"
  | "design"
  | "media"
  | "other";

interface LargeFilesPageProps {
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
  onQuickLook?: (path: string) => void;
  onInspectArchive?: (path: string) => void;
  onCleanSingleFile: (file: FileEntry) => void;
  onOpenReview: (fileIds: string[]) => void;
  t: Translations;
}

function isInspectableArchivePath(path: string): boolean {
  const lower = path.toLowerCase();
  return (
    lower.endsWith(".zip") ||
    lower.endsWith(".tar") ||
    lower.endsWith(".tar.gz") ||
    lower.endsWith(".tgz") ||
    lower.endsWith(".tar.bz2") ||
    lower.endsWith(".tar.xz")
  );
}

function classifyLargeFileBucket(f: FileEntry): Exclude<LargeTypeFilter, "all"> {
  if (
    f.category === "PdfDocument" ||
    f.category === "OfficeWord" ||
    f.category === "OfficeSpreadsheet" ||
    f.category === "OfficePresentation"
  ) {
    return "office";
  }
  if (f.category === "Archive") {
    return "archive";
  }
  if (f.category === "OldInstaller") {
    return "installer";
  }
  if (f.category === "DesignFile") {
    return "design";
  }
  if (
    f.category === "Photo" ||
    f.category === "Screenshot" ||
    f.category === "ScreenRecording" ||
    f.category === "LargeVideo" ||
    f.category === "LargeAudio"
  ) {
    return "media";
  }

  const ext = f.path.split(".").pop()?.toLowerCase() ?? "";
  if (
    [
      "pdf",
      "doc",
      "docx",
      "xls",
      "xlsx",
      "ppt",
      "pptx",
      "pages",
      "numbers",
      "key",
      "odt",
      "ods",
      "odp",
      "epub",
      "csv",
      "txt",
      "md",
    ].includes(ext)
  ) {
    return "office";
  }
  if (
    ["zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz", "zst", "iso"].includes(
      ext
    )
  ) {
    return "archive";
  }
  if (["dmg", "pkg", "exe", "msi", "apk", "ipa", "ipsw"].includes(ext)) {
    return "installer";
  }
  if (
    [
      "psd",
      "psb",
      "ai",
      "indd",
      "fig",
      "sketch",
      "xd",
      "dwg",
      "dxf",
      "blend",
      "prproj",
      "aep",
    ].includes(ext)
  ) {
    return "design";
  }
  if (
    [
      "mp4",
      "mov",
      "mkv",
      "avi",
      "webm",
      "m4v",
      "wav",
      "flac",
      "mp3",
      "m4a",
      "jpg",
      "jpeg",
      "png",
      "heic",
    ].includes(ext)
  ) {
    return "media";
  }
  return "other";
}

export const LargeFilesPage: React.FC<LargeFilesPageProps> = ({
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
  onQuickLook,
  onInspectArchive,
  onCleanSingleFile,
  onOpenReview,
  t,
}) => {
  const [minMb, setMinMb] = useState(100);
  const [typeFilter, setTypeFilter] = useState<LargeTypeFilter>("all");
  const [viewMode, setViewMode] = useState<"tree" | "list">("tree");

  const sizeFiltered = useMemo(
    () =>
      files
        .filter((f) => f.size_bytes >= minMb * 1024 * 1024)
        .sort((a, b) => b.size_bytes - a.size_bytes),
    [files, minMb]
  );

  const typeCounts = useMemo(() => {
    const counts: Record<LargeTypeFilter, number> = {
      all: sizeFiltered.length,
      office: 0,
      archive: 0,
      installer: 0,
      design: 0,
      media: 0,
      other: 0,
    };
    for (const f of sizeFiltered) {
      counts[classifyLargeFileBucket(f)] += 1;
    }
    return counts;
  }, [sizeFiltered]);

  const largeFiles = useMemo(
    () =>
      typeFilter === "all"
        ? sizeFiltered
        : sizeFiltered.filter((f) => classifyLargeFileBucket(f) === typeFilter),
    [sizeFiltered, typeFilter]
  );

  const visibleIds = largeFiles
    .filter(
      (f) =>
        f.risk !== "Protected" &&
        !isPathProtectedByFolder(f.path, protectedFolders)
    )
    .map((f) => f.id);
  const selectedOnPage = largeFiles.filter((f) => selectedIds.has(f.id));
  const pageSelectedBytes = selectedOnPage.reduce(
    (s, f) => s + f.size_bytes,
    0
  );

  const filterChips: { id: LargeTypeFilter; label: string }[] = [
    { id: "all", label: t.largeFiles.typeAll },
    { id: "office", label: t.largeFiles.typeOffice },
    { id: "archive", label: t.largeFiles.typeArchive },
    { id: "installer", label: t.largeFiles.typeInstaller },
    { id: "design", label: t.largeFiles.typeDesign },
    { id: "media", label: t.largeFiles.typeMedia },
    { id: "other", label: t.largeFiles.typeOther },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t.nav.largeFiles} ({largeFiles.length})
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t.largeFiles.description}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("tree")}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 ${
                viewMode === "tree"
                  ? "bg-blue-500/20 text-blue-700 dark:text-blue-300"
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
                  ? "bg-blue-500/20 text-blue-700 dark:text-blue-300"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              <List className="w-3.5 h-3.5" /> {t.folders.viewList}
            </button>
          </div>
          <select
            value={minMb}
            onChange={(e) => setMinMb(Number(e.target.value))}
            className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200"
          >
            <option value={50}>≥ 50 MB</option>
            <option value={100}>≥ 100 MB</option>
            <option value={500}>≥ 500 MB</option>
            <option value={1024}>≥ 1 GB</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {filterChips.map((chip) => {
          const active = typeFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => setTypeFilter(chip.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                active
                  ? "bg-blue-500/15 border-blue-500/50 text-blue-800 dark:text-blue-200"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700"
              }`}
            >
              {chip.label} ({typeCounts[chip.id]})
            </button>
          );
        })}
      </div>

      <BulkActionBar
        t={t}
        pageSelectedCount={selectedOnPage.length}
        pageSelectedBytes={pageSelectedBytes}
        totalPlanCount={totalPlanCount}
        totalPlanBytes={totalPlanBytes}
        onSelectAll={() => onSelectBatchFiles(visibleIds)}
        selectAllLabel={`${t.largeFiles.selectAll} (${visibleIds.length})`}
        onClearAll={() => onClearBatchFiles(visibleIds)}
        onOpenReview={() => onOpenReview(selectedOnPage.map((f) => f.id))}
      />

      {viewMode === "tree" ? (
        <FolderFileTree
          files={largeFiles}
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
          {largeFiles.map((f) => {
            const fileProtected =
              f.risk === "Protected" ||
              isPathProtectedByFolder(f.path, protectedFolders);
            return (
              <div
                key={f.id}
                className="flex items-center justify-between gap-4 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              >
                <label className="flex items-start gap-3 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={fileProtected}
                    checked={selectedIds.has(f.id)}
                    onChange={() => onToggleFile(f.id)}
                    className="mt-1 rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-blue-500"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {f.path.split(/[\\/]/).pop()}
                      </span>
                      <RiskBadge
                        risk={fileProtected ? "Protected" : f.risk}
                        t={t}
                      />
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                        {t.categories[f.category] ?? f.category}
                      </span>
                      {fileProtected && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300">
                          <Lock className="w-2.5 h-2.5" /> {t.folders.protected}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {f.path}
                    </div>
                  </div>
                </label>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {formatBytes(f.size_bytes)}
                  </span>
                  {onInspectArchive && isInspectableArchivePath(f.path) && (
                    <button
                      type="button"
                      title={t.documents.inspectArchive}
                      onClick={() => onInspectArchive(f.path)}
                      className="p-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20"
                    >
                      <PackageSearch className="w-4 h-4" />
                    </button>
                  )}
                  {onQuickLook && (
                    <button
                      type="button"
                      title={t.documents.quickLook}
                      onClick={() => onQuickLook(f.path)}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                  )}
                  {!fileProtected && (
                    <button
                      type="button"
                      aria-label={`${t.leftovers.clean} ${f.path.split(/[\\/]/).pop() ?? f.path}`}
                      onClick={() => onCleanSingleFile(f)}
                      className="px-2.5 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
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

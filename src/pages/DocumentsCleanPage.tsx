import React, { useEffect, useMemo, useState } from "react";
import {
  Archive,
  Clock,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  FolderPlus,
  FolderTree,
  List,
  Lock,
  MessageSquare,
  PackageSearch,
  Palette,
  Presentation,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type {
  DocumentSummary,
  FileEntry,
  PlatformKind,
} from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";
import { isPathProtectedByFolder } from "../utils/folders";
import { BulkActionBar } from "../components/BulkActionBar";
import { FolderFileTree } from "../components/FolderFileTree";
import { RiskBadge } from "../components/RiskBadge";

type DocumentSubTab =
  | "all"
  | "stale"
  | "pdf"
  | "word"
  | "spreadsheet"
  | "presentation"
  | "archives"
  | "design"
  | "attachments";

type DocumentSortBy = "oldest_unused" | "largest" | "newest";

interface DocumentsCleanPageProps {
  documentItems: FileEntry[];
  documentSummary?: DocumentSummary;
  selectedIds: Set<string>;
  totalPlanCount: number;
  totalPlanBytes: number;
  hasFullDiskAccess: boolean;
  platform: PlatformKind;
  scannedRoots: string[];
  protectedFolders?: string[];
  onToggleProtectFolder?: (folderPath: string) => void;
  onOpenFullDiskAccess: () => void;
  onRefreshPermissionsAndScan: () => void;
  onPickAndScanFolder: () => void;
  onToggleFile: (id: string) => void;
  onSelectBatchFiles: (ids: string[]) => void;
  onClearBatchFiles: (ids: string[]) => void;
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

const PAGE_SIZE = 40;
const DAY_MS = 24 * 60 * 60 * 1000;

function lastUsedTimestamp(f: FileEntry): number | null {
  const iso = f.last_used_at ?? f.modified_at;
  if (!iso) return null;
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? null : ts;
}

function unusedDaysOf(f: FileEntry): number {
  const ts = lastUsedTimestamp(f);
  if (ts === null) return 0;
  return Math.max(0, Math.floor((Date.now() - ts) / DAY_MS));
}

function formatUnusedLabel(f: FileEntry, t: Translations): string {
  const iso = f.last_used_at ?? f.modified_at;
  if (!iso) return "";
  const days = unusedDaysOf(f);
  if (days === 0) return t.common.today;
  if (days >= 30) return t.media.notUsedFor.replace("{days}", String(days));
  return t.common.daysAgo.replace("{days}", String(days));
}

function hasExtractedArchiveEvidence(f: FileEntry): boolean {
  return f.evidence.some((e) => e.kind === "extracted_archive");
}

function getAttachmentSource(f: FileEntry): string | null {
  const ev = f.evidence.find((e) => e.kind === "chat_mail_attachment");
  return ev?.detail ?? null;
}

export const DocumentsCleanPage: React.FC<DocumentsCleanPageProps> = ({
  documentItems,
  documentSummary,
  selectedIds,
  totalPlanCount,
  totalPlanBytes,
  hasFullDiskAccess,
  platform,
  scannedRoots,
  protectedFolders = [],
  onToggleProtectFolder,
  onOpenFullDiskAccess,
  onRefreshPermissionsAndScan,
  onPickAndScanFolder,
  onToggleFile,
  onSelectBatchFiles,
  onClearBatchFiles,
  onRevealPath,
  onQuickLook,
  onInspectArchive,
  onCleanSingleFile,
  onOpenReview,
  t,
}) => {
  const [subTab, setSubTab] = useState<DocumentSubTab>("all");
  const [query, setQuery] = useState("");
  const [minUnusedDays, setMinUnusedDays] = useState<number>(0);
  const [minSizeBytes, setMinSizeBytes] = useState<number>(0);
  const [sortBy, setSortBy] = useState<DocumentSortBy>("oldest_unused");
  const [viewMode, setViewMode] = useState<"tree" | "list">("tree");
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [subTab, query, minUnusedDays, minSizeBytes, sortBy]);

  const handleSelectSubTab = (next: DocumentSubTab) => {
    setSubTab(next);
    if (next === "stale") {
      setMinUnusedDays((d) => (d >= 90 ? d : 90));
      setSortBy("oldest_unused");
    } else if (subTab === "stale") {
      setMinUnusedDays(0);
    }
  };

  const pdfItems = useMemo(
    () => documentItems.filter((i) => i.category === "PdfDocument"),
    [documentItems]
  );
  const wordItems = useMemo(
    () => documentItems.filter((i) => i.category === "OfficeWord"),
    [documentItems]
  );
  const spreadsheetItems = useMemo(
    () => documentItems.filter((i) => i.category === "OfficeSpreadsheet"),
    [documentItems]
  );
  const presentationItems = useMemo(
    () => documentItems.filter((i) => i.category === "OfficePresentation"),
    [documentItems]
  );
  const archiveItems = useMemo(
    () => documentItems.filter((i) => i.category === "Archive"),
    [documentItems]
  );
  const designItems = useMemo(
    () => documentItems.filter((i) => i.category === "DesignFile"),
    [documentItems]
  );
  const attachmentItems = useMemo(
    () => documentItems.filter((i) => getAttachmentSource(i) !== null),
    [documentItems]
  );
  const staleItems = useMemo(
    () => documentItems.filter((i) => unusedDaysOf(i) >= 90),
    [documentItems]
  );

  const normalizedQuery = query.trim().toLowerCase();

  const filteredDocs = useMemo(() => {
    const base =
      subTab === "all" || subTab === "stale"
        ? documentItems
        : subTab === "pdf"
          ? pdfItems
          : subTab === "word"
            ? wordItems
            : subTab === "spreadsheet"
              ? spreadsheetItems
              : subTab === "presentation"
                ? presentationItems
                : subTab === "archives"
                  ? archiveItems
                  : subTab === "design"
                    ? designItems
                    : attachmentItems;

    const effectiveMinDays =
      subTab === "stale" ? Math.max(90, minUnusedDays) : minUnusedDays;

    const list = base.filter((f) => {
      if (effectiveMinDays > 0 && unusedDaysOf(f) < effectiveMinDays) {
        return false;
      }
      if (minSizeBytes > 0 && f.size_bytes < minSizeBytes) {
        return false;
      }
      if (normalizedQuery && !f.path.toLowerCase().includes(normalizedQuery)) {
        return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === "largest") {
        return b.size_bytes - a.size_bytes;
      }
      if (sortBy === "newest") {
        return (lastUsedTimestamp(b) ?? 0) - (lastUsedTimestamp(a) ?? 0);
      }
      const aTs = lastUsedTimestamp(a) ?? Number.MAX_SAFE_INTEGER;
      const bTs = lastUsedTimestamp(b) ?? Number.MAX_SAFE_INTEGER;
      if (aTs !== bTs) return aTs - bTs;
      return b.size_bytes - a.size_bytes;
    });
    return sorted;
  }, [
    subTab,
    documentItems,
    pdfItems,
    wordItems,
    spreadsheetItems,
    presentationItems,
    archiveItems,
    designItems,
    attachmentItems,
    minUnusedDays,
    minSizeBytes,
    normalizedQuery,
    sortBy,
  ]);

  const visibleItems = useMemo(
    () => filteredDocs.slice(0, visibleCount),
    [filteredDocs, visibleCount]
  );

  const visibleIds = useMemo(
    () =>
      filteredDocs
        .filter(
          (f) =>
            f.risk !== "Protected" &&
            !isPathProtectedByFolder(f.path, protectedFolders)
        )
        .map((f) => f.id),
    [filteredDocs, protectedFolders]
  );

  const extractedArchives = useMemo(
    () =>
      archiveItems.filter(
        (f) =>
          hasExtractedArchiveEvidence(f) &&
          f.risk !== "Protected" &&
          !isPathProtectedByFolder(f.path, protectedFolders)
      ),
    [archiveItems, protectedFolders]
  );

  const extractedArchiveBytes = useMemo(
    () => extractedArchives.reduce((s, f) => s + f.size_bytes, 0),
    [extractedArchives]
  );

  const unused90Ids = useMemo(
    () =>
      filteredDocs
        .filter(
          (f) =>
            unusedDaysOf(f) >= 90 &&
            f.risk !== "Protected" &&
            !isPathProtectedByFolder(f.path, protectedFolders)
        )
        .map((f) => f.id),
    [filteredDocs, protectedFolders]
  );

  const selectedOnPage = useMemo(
    () => filteredDocs.filter((f) => selectedIds.has(f.id)),
    [filteredDocs, selectedIds]
  );

  const pageSelectedBytes = useMemo(
    () => selectedOnPage.reduce((s, f) => s + f.size_bytes, 0),
    [selectedOnPage]
  );

  const summary = {
    totalCount: documentSummary?.total_count ?? documentItems.length,
    totalBytes:
      documentSummary?.total_bytes ??
      documentItems.reduce((s, f) => s + f.size_bytes, 0),
    pdfCount: documentSummary?.pdf_count ?? pdfItems.length,
    pdfBytes:
      documentSummary?.pdf_bytes ??
      pdfItems.reduce((s, f) => s + f.size_bytes, 0),
    wordCount: documentSummary?.word_count ?? wordItems.length,
    wordBytes:
      documentSummary?.word_bytes ??
      wordItems.reduce((s, f) => s + f.size_bytes, 0),
    spreadsheetCount:
      documentSummary?.spreadsheet_count ?? spreadsheetItems.length,
    spreadsheetBytes:
      documentSummary?.spreadsheet_bytes ??
      spreadsheetItems.reduce((s, f) => s + f.size_bytes, 0),
    presentationCount:
      documentSummary?.presentation_count ?? presentationItems.length,
    presentationBytes:
      documentSummary?.presentation_bytes ??
      presentationItems.reduce((s, f) => s + f.size_bytes, 0),
    archiveCount: documentSummary?.archive_count ?? archiveItems.length,
    archiveBytes:
      documentSummary?.archive_bytes ??
      archiveItems.reduce((s, f) => s + f.size_bytes, 0),
    designCount: documentSummary?.design_count ?? designItems.length,
    designBytes:
      documentSummary?.design_bytes ??
      designItems.reduce((s, f) => s + f.size_bytes, 0),
    attachmentCount: documentSummary?.attachment_count ?? attachmentItems.length,
    attachmentBytes:
      documentSummary?.attachment_bytes ??
      attachmentItems.reduce((s, f) => s + f.size_bytes, 0),
    staleCount: documentSummary?.unused_90d_count ?? staleItems.length,
    staleBytes:
      documentSummary?.unused_90d_bytes ??
      staleItems.reduce((s, f) => s + f.size_bytes, 0),
  };

  const tabs: {
    id: DocumentSubTab;
    label: string;
    count: number;
    bytes: number;
    icon: React.ReactNode;
  }[] = [
    {
      id: "all",
      label: t.documents.tabAll,
      count: summary.totalCount,
      bytes: summary.totalBytes,
      icon: <FileText className="w-4 h-4" />,
    },
    {
      id: "stale",
      label: t.documents.tabStale,
      count: summary.staleCount,
      bytes: summary.staleBytes,
      icon: <Clock className="w-4 h-4" />,
    },
    {
      id: "pdf",
      label: t.documents.tabPdf,
      count: summary.pdfCount,
      bytes: summary.pdfBytes,
      icon: <FileText className="w-4 h-4" />,
    },
    {
      id: "word",
      label: t.documents.tabWord,
      count: summary.wordCount,
      bytes: summary.wordBytes,
      icon: <FileText className="w-4 h-4" />,
    },
    {
      id: "spreadsheet",
      label: t.documents.tabSpreadsheet,
      count: summary.spreadsheetCount,
      bytes: summary.spreadsheetBytes,
      icon: <FileSpreadsheet className="w-4 h-4" />,
    },
    {
      id: "presentation",
      label: t.documents.tabPresentation,
      count: summary.presentationCount,
      bytes: summary.presentationBytes,
      icon: <Presentation className="w-4 h-4" />,
    },
    {
      id: "archives",
      label: t.documents.tabArchives,
      count: summary.archiveCount,
      bytes: summary.archiveBytes,
      icon: <Archive className="w-4 h-4" />,
    },
    {
      id: "design",
      label: t.documents.tabDesign,
      count: summary.designCount,
      bytes: summary.designBytes,
      icon: <Palette className="w-4 h-4" />,
    },
    {
      id: "attachments",
      label: t.documents.tabAttachments,
      count: summary.attachmentCount,
      bytes: summary.attachmentBytes,
      icon: <MessageSquare className="w-4 h-4" />,
    },
  ];

  const isCapped = summary.totalCount > documentItems.length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t.documents.title} ({summary.totalCount})
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t.documents.subtitle}
          </p>
          {scannedRoots.length > 0 && (
            <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1 truncate max-w-2xl">
              {t.media.scannedRootsLabel} {scannedRoots.join(", ")}
            </p>
          )}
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
          <button
            type="button"
            onClick={onPickAndScanFolder}
            className="px-3.5 py-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/35 text-blue-700 dark:text-blue-300 text-xs font-semibold flex items-center gap-1.5"
          >
            <FolderPlus className="w-4 h-4" />
            {t.documents.scanFolderBtn}
          </button>
        </div>
      </div>

      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-200">
        <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
        <span>{t.documents.safetyNotice}</span>
      </div>

      {platform === "MacOS" && !hasFullDiskAccess && (
        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/35 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200 max-w-2xl">
            <ShieldCheck className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">{t.media.fdaMissingTitle}</div>
              <p className="text-amber-800/80 dark:text-amber-300/80 mt-0.5">
                {t.media.fdaMissingDesc}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenFullDiskAccess}
              className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs"
            >
              {t.media.fdaOpenBtn}
            </button>
            <button
              type="button"
              onClick={onRefreshPermissionsAndScan}
              className="px-3 py-1.5 rounded-xl border border-amber-500/40 text-amber-800 dark:text-amber-200 text-xs flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" /> {t.media.fdaRescanBtn}
            </button>
          </div>
        </div>
      )}

      {isCapped && (
        <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-800 dark:text-sky-200">
          {t.documents.cappedNotice
            .replace("{shown}", documentItems.length.toLocaleString())
            .replace("{total}", summary.totalCount.toLocaleString())}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {tabs.map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectSubTab(tab.id)}
              className={`text-left p-3 rounded-xl border transition ${
                active
                  ? "bg-blue-500/15 border-blue-500/50 text-blue-800 dark:text-blue-200"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700"
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-medium">
                {tab.icon}
                <span className="truncate">{tab.label}</span>
              </div>
              <div className="text-sm font-bold mt-1">
                {formatBytes(tab.bytes)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {tab.count.toLocaleString()} {t.common.countItems}
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.documents.searchPlaceholder}
            aria-label={t.documents.searchPlaceholder}
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>

        <select
          value={minUnusedDays}
          onChange={(e) => setMinUnusedDays(Number(e.target.value))}
          aria-label={t.media.unusedAll}
          className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200"
        >
          <option value={0}>{t.media.unusedAll}</option>
          <option value={30}>{t.media.unused30}</option>
          <option value={60}>{t.media.unused60}</option>
          <option value={90}>{t.media.unused90}</option>
          <option value={180}>{t.media.unused180}</option>
          <option value={365}>{t.media.unused365}</option>
        </select>

        <select
          value={minSizeBytes}
          onChange={(e) => setMinSizeBytes(Number(e.target.value))}
          aria-label={t.media.minSize}
          className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200"
        >
          <option value={0}>{t.documents.sizeAll}</option>
          <option value={1024 * 1024}>≥ 1 MB</option>
          <option value={10 * 1024 * 1024}>≥ 10 MB</option>
          <option value={50 * 1024 * 1024}>≥ 50 MB</option>
          <option value={100 * 1024 * 1024}>≥ 100 MB</option>
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as DocumentSortBy)}
          className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200"
        >
          <option value="oldest_unused">{t.media.sortOldestUnused}</option>
          <option value="largest">{t.media.sortLargest}</option>
          <option value="newest">{t.media.sortNewest}</option>
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {extractedArchives.length > 0 && (
          <button
            type="button"
            onClick={() =>
              onSelectBatchFiles(extractedArchives.map((f) => f.id))
            }
            className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-xs font-medium"
          >
            {t.documents.selectExtractedArchives} ({extractedArchives.length} •{" "}
            {formatBytes(extractedArchiveBytes)})
          </button>
        )}
        {unused90Ids.length > 0 && (
          <button
            type="button"
            onClick={() => onSelectBatchFiles(unused90Ids)}
            className="px-3 py-1.5 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/35 text-blue-700 dark:text-blue-300 text-xs font-medium"
          >
            {t.documents.selectUnused90} ({unused90Ids.length})
          </button>
        )}
        <span className="text-xs text-slate-500 dark:text-slate-400 ml-auto">
          {t.documents.totalShown
            .replace("{shown}", visibleItems.length.toLocaleString())
            .replace("{total}", filteredDocs.length.toLocaleString())}
        </span>
      </div>

      <BulkActionBar
        t={t}
        pageSelectedCount={selectedOnPage.length}
        pageSelectedBytes={pageSelectedBytes}
        totalPlanCount={totalPlanCount}
        totalPlanBytes={totalPlanBytes}
        onSelectAll={() => onSelectBatchFiles(visibleIds)}
        selectAllLabel={`${t.bulk.selectAll} (${visibleIds.length})`}
        onClearAll={() => onClearBatchFiles(visibleIds)}
        onOpenReview={() => onOpenReview(selectedOnPage.map((f) => f.id))}
      />

      {filteredDocs.length === 0 ? (
        <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500 dark:text-slate-400">
          {t.documents.empty}
        </div>
      ) : viewMode === "tree" ? (
        <FolderFileTree
          files={filteredDocs}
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
        <>
          <div className="space-y-2">
            {visibleItems.map((f) => {
              const fileName = f.path.split(/[\\/]/).pop() ?? f.path;
              const fileProtected =
                f.risk === "Protected" ||
                isPathProtectedByFolder(f.path, protectedFolders);
              const extracted = hasExtractedArchiveEvidence(f);
              const attachmentSource = getAttachmentSource(f);
              const unusedText = formatUnusedLabel(f, t);

              return (
                <div
                  key={f.id}
                  className={`flex items-center justify-between gap-4 p-3.5 rounded-xl border ${
                    fileProtected
                      ? "bg-amber-500/5 border-amber-500/30 opacity-85"
                      : selectedIds.has(f.id)
                        ? "bg-blue-500/5 border-blue-500/35"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"
                  }`}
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
                          {fileName}
                        </span>
                        <RiskBadge
                          risk={fileProtected ? "Protected" : f.risk}
                          t={t}
                        />
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                          {t.categories[f.category] ?? f.category}
                        </span>
                        {extracted && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 font-semibold">
                            {t.documents.extractedBadge}
                          </span>
                        )}
                        {attachmentSource && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 font-medium">
                            {t.documents.sourceBadge.replace(
                              "{source}",
                              attachmentSource
                            )}
                          </span>
                        )}
                        {unusedText && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                            {unusedText}
                          </span>
                        )}
                        {fileProtected && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300">
                            <Lock className="w-2.5 h-2.5" />{" "}
                            {t.folders.protected}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {f.path}
                      </div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                        {f.reason}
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
                        aria-label={`${t.documents.inspectArchive} ${fileName}`}
                        onClick={() => onInspectArchive(f.path)}
                        className="px-2 py-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 text-xs font-medium flex items-center gap-1"
                      >
                        <PackageSearch className="w-3.5 h-3.5" /> {t.documents.inspectArchive}
                      </button>
                    )}
                    {onQuickLook && (
                      <button
                        type="button"
                        title={t.documents.quickLook}
                        aria-label={`${t.documents.quickLook} ${fileName}`}
                        onClick={() => onQuickLook(f.path)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    )}
                    {!fileProtected && (
                      <button
                        type="button"
                        aria-label={`${t.leftovers.clean} ${fileName}`}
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

          {visibleItems.length < filteredDocs.length && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {t.documents.loadMore.replace(
                  "{count}",
                  String(
                    Math.min(PAGE_SIZE, filteredDocs.length - visibleItems.length)
                  )
                )}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

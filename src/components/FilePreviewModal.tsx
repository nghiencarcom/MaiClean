import React, { useEffect, useMemo, useState } from "react";
import {
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Columns2,
  ExternalLink,
  File as FileIcon,
  FileText,
  Film,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Lock,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type {
  ArchiveInspectResult,
  FileEntry,
  FilePreviewResult,
  PlatformKind,
} from "../types/clean";
import type { Translations } from "../i18n/vi";
import { cleanApi } from "../api/cleanApi";
import { formatBytes } from "../utils/format";

export interface FilePreviewGroupMeta {
  blake3Hash?: string;
  byteVerified?: boolean;
  similarityScore?: number;
}

interface FilePreviewModalProps {
  file: FileEntry | null;
  groupFiles?: FileEntry[];
  groupMeta?: FilePreviewGroupMeta;
  defaultCompare?: boolean;
  platform: PlatformKind;
  selectedIds: Set<string>;
  canToggleFile?: (file: FileEntry) => boolean;
  onToggleFile: (id: string) => void;
  onRevealPath: (path: string) => void;
  onQuickLook?: (path: string) => void;
  onClose: () => void;
  t: Translations;
}

function getFileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function getParentDir(path: string): string {
  const idx = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return idx > 0 ? path.slice(0, idx) : path;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

function useFilePreviewData(path: string | null) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<FilePreviewResult | null>(null);
  const [archive, setArchive] = useState<ArchiveInspectResult | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  useEffect(() => {
    if (!path) {
      setPreview(null);
      setArchive(null);
      setError(null);
      setArchiveError(null);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    setPreview(null);
    setArchive(null);
    setArchiveError(null);

    cleanApi
      .readFilePreview(path)
      .then((res) => {
        if (!active) return;
        setPreview(res);
        if (res.kind === "archive") {
          cleanApi
            .inspectArchiveContents(path)
            .then((arc) => {
              if (active) setArchive(arc);
            })
            .catch((err) => {
              if (active) {
                setArchiveError(err instanceof Error ? err.message : String(err));
              }
            });
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [path]);

  return { loading, error, preview, archive, archiveError };
}

interface PreviewPaneProps {
  file: FileEntry;
  compact?: boolean;
  label?: string;
  isKept?: boolean;
  isSelected?: boolean;
  canToggle?: boolean;
  onToggle?: () => void;
  onRevealPath: (path: string) => void;
  onQuickLook?: (path: string) => void;
  isDesktop: boolean;
  t: Translations;
}

const PreviewPane: React.FC<PreviewPaneProps> = ({
  file,
  compact = false,
  label,
  isKept = false,
  isSelected = false,
  canToggle = true,
  onToggle,
  onRevealPath,
  onQuickLook,
  isDesktop,
  t,
}) => {
  const { loading, error, preview, archive, archiveError } = useFilePreviewData(file.path);
  const fileName = getFileName(file.path);
  const ext = (fileName.split(".").pop() ?? "").toUpperCase();
  const dimsWidth = preview?.image_width ?? file.image_width ?? null;
  const dimsHeight = preview?.image_height ?? file.image_height ?? null;
  const modifiedAt = preview?.modified_at ?? file.modified_at;

  return (
    <div className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 overflow-hidden min-w-0">
      {label && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 text-xs">
          <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
            {label}
          </span>
          {isKept ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[11px] shrink-0">
              <Lock className="w-3 h-3" /> {t.common.keptCopy}
            </span>
          ) : isSelected ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-700 dark:text-blue-300 text-[11px] shrink-0">
              {t.duplicates.selectedForDelete}
            </span>
          ) : null}
        </div>
      )}

      <div
        className={`flex items-center justify-center bg-slate-950/5 dark:bg-slate-950/60 p-3 min-h-[220px] ${
          compact ? "max-h-[40vh]" : "max-h-[52vh]"
        } overflow-auto`}
      >
        {loading && (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            {t.duplicates.loadingPreview}
          </div>
        )}

        {!loading && error && (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 max-w-md text-center">
            {t.duplicates.previewError}: {error}
          </div>
        )}

        {!loading && !error && preview?.kind === "image" && preview.data_url && (
          <img
            src={preview.data_url}
            alt={fileName}
            className={`w-full object-contain rounded-lg ${
              compact ? "max-h-[36vh]" : "max-h-[48vh]"
            }`}
          />
        )}

        {!loading && !error && preview?.kind === "image" && !preview.data_url && (
          <div className="flex flex-col items-center gap-2 text-center py-6 px-4 max-w-sm">
            <ImageIcon className="w-10 h-10 text-slate-400" />
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {preview.note ?? t.duplicates.binaryPreviewHint}
            </p>
          </div>
        )}

        {!loading && !error && preview?.kind === "video" && (
          <div className="flex flex-col items-center gap-2 w-full">
            {preview.data_url ? (
              <div className="relative flex items-center justify-center w-full">
                <img
                  src={preview.data_url}
                  alt={fileName}
                  className={`w-full object-contain rounded-lg ${
                    compact ? "max-h-[32vh]" : "max-h-[44vh]"
                  }`}
                />
                <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950/80 text-white text-[11px] font-medium">
                  <Film className="w-3 h-3" /> Video
                </span>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 py-6 text-slate-500 dark:text-slate-400">
                <Film className="w-10 h-10" />
                <p className="text-xs text-center max-w-sm">
                  {preview.note ?? t.duplicates.binaryPreviewHint}
                </p>
              </div>
            )}
          </div>
        )}

        {!loading && !error && preview?.kind === "text" && (
          <div className="w-full h-full flex flex-col gap-2">
            {preview.text_truncated && (
              <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1">
                {t.duplicates.textTruncated}
              </div>
            )}
            <pre
              className={`w-full overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words ${
                compact ? "max-h-[30vh]" : "max-h-[42vh]"
              }`}
            >
              {preview.text_content ?? ""}
            </pre>
          </div>
        )}

        {!loading && !error && preview?.kind === "archive" && (
          <div className="w-full space-y-2 self-start">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 pb-1 border-b border-slate-200 dark:border-slate-800">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Archive className="w-3.5 h-3.5 text-amber-500" />
                {archive
                  ? t.archiveModal.totalEntries.replace(
                      "{count}",
                      archive.total_entries.toLocaleString()
                    )
                  : t.archiveModal.loading}
              </span>
              {archive && archive.total_uncompressed_bytes > 0 && (
                <span>
                  {t.archiveModal.uncompressedSize.replace(
                    "{size}",
                    formatBytes(archive.total_uncompressed_bytes)
                  )}
                </span>
              )}
            </div>
            {archiveError && (
              <div className="text-xs text-rose-600 dark:text-rose-400">
                {t.archiveModal.error}: {archiveError}
              </div>
            )}
            {archive && archive.truncated && (
              <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1">
                {t.archiveModal.truncatedNote}
              </div>
            )}
            {archive && archive.entries.length > 0 && (
              <div
                className={`space-y-1 overflow-y-auto ${
                  compact ? "max-h-[26vh]" : "max-h-[38vh]"
                }`}
              >
                {archive.entries.map((entry, idx) => (
                  <div
                    key={`${entry.name}-${idx}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 text-xs"
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      {entry.is_dir ? (
                        <Folder className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                      ) : (
                        <FileIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                      <span className="truncate text-slate-800 dark:text-slate-200">
                        {entry.name}
                      </span>
                    </div>
                    {!entry.is_dir && entry.size_bytes > 0 && (
                      <span className="shrink-0 font-medium text-slate-600 dark:text-slate-300">
                        {formatBytes(entry.size_bytes)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
            {archive && archive.entries.length === 0 && (
              <div className="py-4 text-center text-xs text-slate-500">
                {t.archiveModal.empty}
              </div>
            )}
          </div>
        )}

        {!loading && !error && preview?.kind === "unsupported" && (
          <div className="flex flex-col items-center gap-3 text-center py-6 px-4 max-w-md">
            <div className="w-14 h-14 rounded-2xl bg-slate-200/70 dark:bg-slate-800 flex items-center justify-center">
              <FileText className="w-7 h-7 text-slate-500 dark:text-slate-400" />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-100 break-all">
                {fileName}
              </div>
              {ext && ext !== fileName.toUpperCase() && (
                <span className="inline-block px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                  {ext}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-5">
              {preview.note ?? t.duplicates.binaryPreviewHint}
            </p>
          </div>
        )}
      </div>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2 text-xs">
        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate" title={fileName}>
          {fileName}
        </div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 break-all">
          {getParentDir(file.path)}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
          <span className="font-semibold">{formatBytes(preview?.size_bytes || file.size_bytes)}</span>
          {dimsWidth && dimsHeight && (
            <span>
              {t.duplicates.dimensions}: {dimsWidth}×{dimsHeight}
            </span>
          )}
          <span>
            {t.duplicates.modifiedAt}: {formatDate(modifiedAt)}
          </span>
        </div>

        {compact && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {onToggle && (
              <button
                type="button"
                disabled={!canToggle}
                onClick={onToggle}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition ${
                  !canToggle
                    ? "bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed"
                    : isSelected
                    ? "bg-blue-500 text-slate-950 hover:bg-blue-400"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-500/20"
                }`}
              >
                {!canToggle ? (
                  <>
                    <Lock className="w-3 h-3" /> {t.common.keptCopy}
                  </>
                ) : isSelected ? (
                  <>
                    <Trash2 className="w-3 h-3" /> {t.duplicates.selectedForDelete}
                  </>
                ) : (
                  t.duplicates.selectToDelete
                )}
              </button>
            )}
            {isDesktop && onQuickLook && (
              <button
                type="button"
                onClick={() => onQuickLook(file.path)}
                className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
              >
                <ExternalLink className="w-3 h-3" /> {t.duplicates.quickLook}
              </button>
            )}
            <button
              type="button"
              onClick={() => onRevealPath(file.path)}
              className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
            >
              <FolderOpen className="w-3 h-3" /> {t.common.reveal}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({
  file,
  groupFiles,
  groupMeta,
  defaultCompare = false,
  platform,
  selectedIds,
  canToggleFile,
  onToggleFile,
  onRevealPath,
  onQuickLook,
  onClose,
  t,
}) => {
  const copies = useMemo(() => {
    if (!file) return [];
    if (groupFiles && groupFiles.length > 0) return groupFiles;
    return [file];
  }, [file, groupFiles]);

  const [activeId, setActiveId] = useState<string | null>(file?.id ?? null);
  const [compareMode, setCompareMode] = useState<boolean>(
    defaultCompare && copies.length >= 2
  );

  useEffect(() => {
    if (!file) {
      setActiveId(null);
      return;
    }
    setActiveId(file.id);
    setCompareMode(defaultCompare && (groupFiles?.length ?? 0) >= 2);
  }, [file, groupFiles, defaultCompare]);

  const activeIndex = Math.max(
    0,
    copies.findIndex((c) => c.id === activeId)
  );
  const activeFile = copies[activeIndex] ?? file;

  const referenceFile = useMemo(() => {
    if (copies.length < 2 || !activeFile) return null;
    const kept = copies.find((c) => c.is_kept_copy && c.id !== activeFile.id);
    if (kept) return kept;
    return copies.find((c) => c.id !== activeFile.id) ?? null;
  }, [copies, activeFile]);

  const compareCandidate = useMemo(() => {
    if (!activeFile || !referenceFile) return activeFile;
    if (activeFile.id === referenceFile.id) {
      return copies.find((c) => c.id !== referenceFile.id) ?? activeFile;
    }
    return activeFile;
  }, [copies, activeFile, referenceFile]);

  useEffect(() => {
    if (!activeFile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft" && copies.length > 1) {
        const nextIdx = (activeIndex - 1 + copies.length) % copies.length;
        setActiveId(copies[nextIdx].id);
      } else if (e.key === "ArrowRight" && copies.length > 1) {
        const nextIdx = (activeIndex + 1) % copies.length;
        setActiveId(copies[nextIdx].id);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [activeFile, activeIndex, copies, onClose]);

  if (!activeFile) return null;

  const isDesktop =
    platform === "MacOS" || platform === "Windows" || platform === "Linux";
  const activeSelected = selectedIds.has(activeFile.id);
  const activeAllowed = canToggleFile ? canToggleFile(activeFile) : true;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${t.duplicates.preview}: ${getFileName(activeFile.path)}`}
        className="w-full max-w-5xl max-h-[94dvh] flex flex-col rounded-t-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden sm:max-h-[90vh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800 sm:px-5 sm:py-3.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                {getFileName(activeFile.path)}
              </h2>
              {groupMeta?.byteVerified && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 text-[11px]">
                  <CheckCircle2 className="w-3 h-3" /> {t.common.byteVerified}
                </span>
              )}
              {typeof groupMeta?.similarityScore === "number" && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[11px]">
                  ~{groupMeta.similarityScore.toFixed(1)}%
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              <span className="truncate">{activeFile.path}</span>
              {groupMeta?.blake3Hash && (
                <span className="font-mono shrink-0">
                  BLAKE3: {groupMeta.blake3Hash.slice(0, 16)}…
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {copies.length >= 2 && (
              <button
                type="button"
                onClick={() => setCompareMode((prev) => !prev)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                  compareMode
                    ? "bg-blue-500/15 border-blue-500/40 text-blue-700 dark:text-blue-300"
                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {compareMode ? (
                  <>
                    <Square className="w-3.5 h-3.5" /> {t.duplicates.singleView}
                  </>
                ) : (
                  <>
                    <Columns2 className="w-3.5 h-3.5" /> {t.duplicates.compare}
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t.review.close}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {copies.length >= 2 && (
          <div className="flex items-center gap-2 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 overflow-x-auto sm:px-5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
              {t.duplicates.copiesInGroup.replace("{count}", String(copies.length))}:
            </span>
            <button
              type="button"
              onClick={() =>
                setActiveId(copies[(activeIndex - 1 + copies.length) % copies.length].id)
              }
              aria-label="Previous copy"
              className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-white dark:hover:bg-slate-800 shrink-0"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            {copies.map((c, idx) => {
              const isAct = c.id === activeFile.id;
              const isSel = selectedIds.has(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveId(c.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border shrink-0 transition flex items-center gap-1.5 ${
                    isAct
                      ? "bg-blue-500/15 border-blue-500/50 text-blue-700 dark:text-blue-300"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-500/40"
                  }`}
                >
                  <span>#{idx + 1}</span>
                  <span className="max-w-[140px] truncate">{getFileName(c.path)}</span>
                  {c.is_kept_copy && (
                    <Lock className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  )}
                  {isSel && (
                    <Trash2 className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setActiveId(copies[(activeIndex + 1) % copies.length].id)}
              aria-label="Next copy"
              className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-white dark:hover:bg-slate-800 shrink-0"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5">
          {compareMode && referenceFile && compareCandidate ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <PreviewPane
                file={referenceFile}
                compact
                label={referenceFile.is_kept_copy ? t.duplicates.kept : `#1 ${getFileName(referenceFile.path)}`}
                isKept={referenceFile.is_kept_copy}
                isSelected={selectedIds.has(referenceFile.id)}
                canToggle={canToggleFile ? canToggleFile(referenceFile) : true}
                onToggle={() => onToggleFile(referenceFile.id)}
                onRevealPath={onRevealPath}
                onQuickLook={onQuickLook}
                isDesktop={isDesktop}
                t={t}
              />
              <PreviewPane
                file={compareCandidate}
                compact
                label={getFileName(compareCandidate.path)}
                isKept={compareCandidate.is_kept_copy}
                isSelected={selectedIds.has(compareCandidate.id)}
                canToggle={canToggleFile ? canToggleFile(compareCandidate) : true}
                onToggle={() => onToggleFile(compareCandidate.id)}
                onRevealPath={onRevealPath}
                onQuickLook={onQuickLook}
                isDesktop={isDesktop}
                t={t}
              />
            </div>
          ) : (
            <PreviewPane
              file={activeFile}
              isKept={activeFile.is_kept_copy}
              isSelected={activeSelected}
              canToggle={activeAllowed}
              onRevealPath={onRevealPath}
              onQuickLook={onQuickLook}
              isDesktop={isDesktop}
              t={t}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-800 sm:px-5 sm:py-3">
          <div className="flex flex-wrap items-center gap-2">
            {!activeAllowed && !activeSelected ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300">
                <Lock className="w-3.5 h-3.5" /> {t.duplicates.keptCopyProtected}
              </span>
            ) : (
              <button
                type="button"
                disabled={!activeAllowed}
                onClick={() => onToggleFile(activeFile.id)}
                className={`min-h-10 px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                  activeSelected
                    ? "bg-blue-500 text-slate-950 hover:bg-blue-400"
                    : "bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200"
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {activeSelected
                  ? t.duplicates.selectedForDelete
                  : t.duplicates.selectToDelete}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isDesktop && onQuickLook && (
              <button
                type="button"
                onClick={() => onQuickLook(activeFile.path)}
                className="min-h-10 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" /> {t.duplicates.quickLook}
              </button>
            )}
            <button
              type="button"
              onClick={() => onRevealPath(activeFile.path)}
              className="min-h-10 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
            >
              <FolderOpen className="w-3.5 h-3.5" /> {t.common.reveal}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-10 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              {t.review.close}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

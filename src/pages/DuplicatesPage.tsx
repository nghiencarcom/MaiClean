import React, { useState } from "react";
import {
  Archive,
  CheckCircle2,
  Columns2,
  Eye,
  File as FileIcon,
  FileText,
  FolderOpen,
  Lock,
  Music,
  Trash2,
  Wand2,
} from "lucide-react";
import type { DuplicateGroup, FileEntry, PlatformKind, SimilarPhotoGroup } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";
import {
  canToggleDuplicateFile,
  type DuplicateQuickRule,
} from "../store/useCleanStore";
import { BulkActionBar } from "../components/BulkActionBar";
import { LazyMediaThumb } from "../components/LazyMediaThumb";
import {
  FilePreviewModal,
  type FilePreviewGroupMeta,
} from "../components/FilePreviewModal";

type InlinePreviewKind =
  | "image"
  | "video"
  | "archive"
  | "pdf"
  | "text"
  | "audio"
  | "other";

function getInlinePreviewKind(path: string): InlinePreviewKind {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (
    ["jpg", "jpeg", "png", "webp", "gif", "bmp", "tif", "tiff", "heic", "heif"].includes(ext)
  ) {
    return "image";
  }
  if (["mp4", "mov", "mkv", "m4v", "webm", "avi", "3gp", "flv", "wmv", "mts"].includes(ext)) {
    return "video";
  }
  if (["zip", "rar", "7z", "tar", "gz", "bz2", "xz"].includes(ext)) {
    return "archive";
  }
  if (ext === "pdf") {
    return "pdf";
  }
  if (["mp3", "wav", "m4a", "flac", "aac", "ogg", "opus"].includes(ext)) {
    return "audio";
  }
  if (
    [
      "txt",
      "md",
      "markdown",
      "json",
      "yaml",
      "yml",
      "toml",
      "xml",
      "csv",
      "tsv",
      "log",
      "ini",
      "env",
      "conf",
      "cfg",
      "html",
      "htm",
      "css",
      "scss",
      "js",
      "jsx",
      "ts",
      "tsx",
      "py",
      "rs",
      "go",
      "java",
      "kt",
      "swift",
      "c",
      "h",
      "cpp",
      "hpp",
      "cs",
      "php",
      "rb",
      "sh",
      "zsh",
      "bash",
      "sql",
    ].includes(ext)
  ) {
    return "text";
  }
  return "other";
}

function getFileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function getParentFolder(path: string): string {
  const idx = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return idx > 0 ? path.slice(0, idx) : path;
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString();
}

const FileExtBadge: React.FC<{ kind: InlinePreviewKind; path: string }> = ({ kind, path }) => {
  const ext = (getFileName(path).split(".").pop() ?? "").slice(0, 4).toUpperCase();
  const styles: Record<Exclude<InlinePreviewKind, "image" | "video">, string> = {
    archive: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
    pdf: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
    text: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
    audio: "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30",
    other: "bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border-slate-300 dark:border-slate-700",
  };
  const icon =
    kind === "archive" ? (
      <Archive className="w-4 h-4" />
    ) : kind === "audio" ? (
      <Music className="w-4 h-4" />
    ) : kind === "pdf" || kind === "text" ? (
      <FileText className="w-4 h-4" />
    ) : (
      <FileIcon className="w-4 h-4" />
    );

  const tone = kind === "image" || kind === "video" ? styles.other : styles[kind];

  return (
    <div
      className={`w-12 h-12 shrink-0 rounded-lg border flex flex-col items-center justify-center gap-0.5 ${tone}`}
    >
      {icon}
      {ext && <span className="text-[9px] font-bold leading-none tracking-tight">{ext}</span>}
    </div>
  );
};

interface ActivePreviewState {
  file: FileEntry;
  groupFiles: FileEntry[];
  groupMeta: FilePreviewGroupMeta;
  defaultCompare: boolean;
  exactGroup?: DuplicateGroup;
}

interface DuplicatesPageProps {
  platform: PlatformKind;
  duplicateGroups: DuplicateGroup[];
  similarGroups: SimilarPhotoGroup[];
  selectedIds: Set<string>;
  totalPlanCount: number;
  totalPlanBytes: number;
  onToggleFile: (id: string) => void;
  onClearBatchFiles: (ids: string[]) => void;
  onApplyQuickRule: (rule: DuplicateQuickRule) => void;
  onRevealPath: (path: string) => void;
  onQuickLook?: (path: string) => void;
  onCleanSingleFile: (file: FileEntry) => void;
  onOpenReview: (fileIds: string[]) => void;
  t: Translations;
}

export const DuplicatesPage: React.FC<DuplicatesPageProps> = ({
  platform,
  duplicateGroups,
  similarGroups,
  selectedIds,
  totalPlanCount,
  totalPlanBytes,
  onToggleFile,
  onClearBatchFiles,
  onApplyQuickRule,
  onRevealPath,
  onQuickLook,
  onCleanSingleFile,
  onOpenReview,
  t,
}) => {
  const [tab, setTab] = useState<"exact" | "similar">("exact");
  const [previewState, setPreviewState] = useState<ActivePreviewState | null>(null);

  const allDupIds = duplicateGroups.flatMap((g) => g.files.map((f) => f.id));
  const selectedDups = duplicateGroups
    .flatMap((g) => g.files)
    .filter((f) => selectedIds.has(f.id));
  const selectedSim = similarGroups
    .flatMap((g) => g.files)
    .filter((f) => selectedIds.has(f.id));

  const pageSelected = tab === "exact" ? selectedDups : selectedSim;
  const pageSelectedBytes = pageSelected.reduce((s, f) => s + f.size_bytes, 0);

  const openExactPreview = (group: DuplicateGroup, file: FileEntry, defaultCompare = false) => {
    setPreviewState({
      file,
      groupFiles: group.files,
      groupMeta: {
        blake3Hash: group.blake3_hash,
        byteVerified: group.byte_verified,
      },
      defaultCompare,
      exactGroup: group,
    });
  };

  const openSimilarPreview = (group: SimilarPhotoGroup, file: FileEntry, defaultCompare = true) => {
    setPreviewState({
      file,
      groupFiles: group.files,
      groupMeta: {
        similarityScore: group.similarity_score,
      },
      defaultCompare,
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          {t.nav.duplicates}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          {t.duplicates.description}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab("exact")}
            className={`px-4 py-2 rounded-xl text-sm font-medium border ${
              tab === "exact"
                ? "bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/40"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800"
            }`}
          >
            {t.duplicates.exact} ({duplicateGroups.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("similar")}
            className={`px-4 py-2 rounded-xl text-sm font-medium border ${
              tab === "similar"
                ? "bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/40"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800"
            }`}
          >
            {t.duplicates.similar} ({similarGroups.length})
          </button>
        </div>

        {tab === "exact" && duplicateGroups.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 mr-1">
              <Wand2 className="w-3.5 h-3.5 text-blue-500" /> {t.duplicates.quick}:
            </span>
            <button
              type="button"
              onClick={() => onApplyQuickRule("prefer_non_downloads")}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:border-blue-500/50"
            >
              {t.duplicates.removeDownloads}
            </button>
            <button
              type="button"
              onClick={() => onApplyQuickRule("keep_newest")}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:border-blue-500/50"
            >
              {t.duplicates.keepNewest}
            </button>
            <button
              type="button"
              onClick={() => onApplyQuickRule("keep_shortest_path")}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:border-blue-500/50"
            >
              {t.duplicates.keepShortestPath}
            </button>
          </div>
        )}
      </div>

      <BulkActionBar
        t={t}
        pageSelectedCount={pageSelected.length}
        pageSelectedBytes={pageSelectedBytes}
        totalPlanCount={totalPlanCount}
        totalPlanBytes={totalPlanBytes}
        onSelectSafe={
          tab === "exact" && duplicateGroups.length > 0
            ? () => onApplyQuickRule("keep_newest")
            : undefined
        }
        safeLabel={t.duplicates.safeRule}
        onClearAll={() =>
          onClearBatchFiles(
            tab === "exact"
              ? allDupIds
              : similarGroups.flatMap((g) => g.files.map((f) => f.id))
          )
        }
        onOpenReview={() => onOpenReview(pageSelected.map((f) => f.id))}
      />

      {tab === "exact" ? (
        <div className="space-y-4">
          {duplicateGroups.length === 0 ? (
            <div
              role="status"
              className="rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-6 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
            >
              {platform === "Ios" ? t.duplicates.iosScopeNote : t.duplicates.empty}
            </div>
          ) : duplicateGroups.map((group) => (
            <div
              key={group.group_id}
              className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {formatBytes(group.size_bytes)} / bản • {group.files.length} bản
                  </span>
                  {group.byte_verified && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                      <CheckCircle2 className="w-3 h-3" /> {t.common.byteVerified}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {group.files.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => openExactPreview(group, group.files[0], true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500/50 hover:bg-blue-500/10 text-[11px] font-medium"
                    >
                      <Columns2 className="w-3 h-3 text-blue-500" /> {t.duplicates.compare}
                    </button>
                  )}
                  <span className="text-slate-400 dark:text-slate-500 font-mono">
                    BLAKE3: {group.blake3_hash.slice(0, 16)}…
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                {group.files.map((f) => {
                  const checked = selectedIds.has(f.id);
                  const allowed = canToggleDuplicateFile(group, f.id, selectedIds, !checked);
                  const previewKind = getInlinePreviewKind(f.path);
                  const fileName = getFileName(f.path);
                  const modifiedLabel = formatShortDate(f.modified_at);
                  return (
                    <div
                      key={f.id}
                      className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 p-3 rounded-xl border ${
                        checked
                          ? "bg-blue-500/5 border-blue-500/30"
                          : "bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-800"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          aria-label={fileName}
                          checked={checked}
                          disabled={!allowed}
                          onChange={() => {
                            if (allowed) onToggleFile(f.id);
                          }}
                          className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-blue-500 shrink-0"
                        />
                        <button
                          type="button"
                          onClick={() => openExactPreview(group, f, false)}
                          title={`${t.duplicates.preview} ${fileName}`}
                          aria-label={`${t.duplicates.preview} ${fileName}`}
                          className="shrink-0 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 hover:opacity-90 transition"
                        >
                          {previewKind === "image" || previewKind === "video" ? (
                            <LazyMediaThumb
                              path={f.path}
                              kind={previewKind}
                              className="w-12 h-12 shrink-0"
                            />
                          ) : (
                            <FileExtBadge kind={previewKind} path={f.path} />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openExactPreview(group, f, false)}
                          className="min-w-0 flex-1 text-left group"
                        >
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate group-hover:text-blue-600 dark:group-hover:text-blue-400">
                            {fileName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {getParentFolder(f.path)}
                            {modifiedLabel ? ` • ${modifiedLabel}` : ""}
                          </div>
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!checked && !allowed ? (
                          <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                            <Lock className="w-3 h-3" /> {t.common.keptCopy}
                          </span>
                        ) : f.is_kept_copy ? (
                          <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                            {t.common.keptCopy}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          title={t.duplicates.preview}
                          aria-label={`${t.duplicates.preview} ${fileName}`}
                          onClick={() => openExactPreview(group, f, false)}
                          className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs inline-flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span className="hidden md:inline">{t.duplicates.preview}</span>
                        </button>
                        {group.files.length >= 2 && !f.is_kept_copy && f.risk !== "Protected" && (
                          <button
                            type="button"
                            aria-label={`${t.leftovers.clean} ${fileName}`}
                            onClick={() => onCleanSingleFile(f)}
                            className="px-2 py-1 rounded bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" /> {t.leftovers.clean}
                          </button>
                        )}
                        <button
                          type="button"
                          title={t.common.reveal}
                          onClick={() => onRevealPath(f.path)}
                          className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200">
            {platform === "Ios"
              ? t.duplicates.iosSimilarScopeNote
              : "Ảnh chỉ tương tự luôn để chọn thủ công và so sánh cạnh nhau — Mai Clean không tự chọn xóa."}
          </div>
          {similarGroups.length === 0 ? (
            <div
              role="status"
              className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
            >
              {t.duplicates.empty}
            </div>
          ) : similarGroups.map((g) => (
            <div
              key={g.group_id}
              className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-700 dark:text-slate-300 font-semibold">
                  Độ tương đồng ~{g.similarity_score.toFixed(1)}%
                </div>
                {g.files.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => openSimilarPreview(g, g.files[0], true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500/50 hover:bg-blue-500/10 text-[11px] font-medium"
                  >
                    <Columns2 className="w-3 h-3 text-blue-500" /> {t.duplicates.compare}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {g.files.map((f) => {
                  const fileName = getFileName(f.path);
                  const modifiedLabel = formatShortDate(f.modified_at);
                  return (
                    <div
                      key={f.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2"
                    >
                      <button
                        type="button"
                        onClick={() => openSimilarPreview(g, f, g.files.length >= 2)}
                        aria-label={`${t.duplicates.preview} ${fileName}`}
                        className="block w-full rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 hover:opacity-95 transition"
                      >
                        <LazyMediaThumb path={f.path} kind="image" className="h-36 w-full" />
                      </button>
                      <div className="flex items-center justify-between gap-3">
                        <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(f.id)}
                            onChange={() => onToggleFile(f.id)}
                            className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-800 text-blue-500 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                              {fileName}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {f.image_width && f.image_height
                                ? `${f.image_width}×${f.image_height} • `
                                : ""}
                              {formatBytes(f.size_bytes)}
                              {modifiedLabel ? ` • ${modifiedLabel}` : ""}
                            </div>
                            <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                              {getParentFolder(f.path)}
                            </div>
                          </div>
                        </label>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            title={t.duplicates.preview}
                            aria-label={`${t.duplicates.preview} ${fileName}`}
                            onClick={() => openSimilarPreview(g, f, g.files.length >= 2)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {f.risk !== "Protected" && (
                            <button
                              type="button"
                              aria-label={`${t.leftovers.clean} ${fileName}`}
                              onClick={() => onCleanSingleFile(f)}
                              className="px-2 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" /> {t.leftovers.clean}
                            </button>
                          )}
                          <button
                            type="button"
                            title={t.common.reveal}
                            onClick={() => onRevealPath(f.path)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <FilePreviewModal
        file={previewState?.file ?? null}
        groupFiles={previewState?.groupFiles}
        groupMeta={previewState?.groupMeta}
        defaultCompare={previewState?.defaultCompare ?? false}
        platform={platform}
        selectedIds={selectedIds}
        canToggleFile={(target) => {
          if (!previewState?.exactGroup) return true;
          const isSelected = selectedIds.has(target.id);
          return canToggleDuplicateFile(
            previewState.exactGroup,
            target.id,
            selectedIds,
            !isSelected
          );
        }}
        onToggleFile={onToggleFile}
        onRevealPath={onRevealPath}
        onQuickLook={onQuickLook}
        onClose={() => setPreviewState(null)}
        t={t}
      />
    </div>
  );
};

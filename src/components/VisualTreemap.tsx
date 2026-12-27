import React, { useMemo, useState } from "react";
import { ChevronRight, Folder, FolderOpen } from "lucide-react";
import type { FolderSizeNode } from "../types/clean";
import type { Translations } from "../i18n/vi";
import { formatBytes } from "../utils/format";

interface VisualTreemapProps {
  trees: FolderSizeNode[];
  onRevealPath?: (path: string) => void;
  t: Translations;
}

const TILE_PALETTE = [
  "bg-blue-500/20 border-blue-500/40 hover:bg-blue-500/30 text-blue-950 dark:text-blue-100",
  "bg-cyan-500/20 border-cyan-500/40 hover:bg-cyan-500/30 text-cyan-950 dark:text-cyan-100",
  "bg-indigo-500/20 border-indigo-500/40 hover:bg-indigo-500/30 text-indigo-950 dark:text-indigo-100",
  "bg-amber-500/20 border-amber-500/40 hover:bg-amber-500/30 text-amber-950 dark:text-amber-100",
  "bg-emerald-500/20 border-emerald-500/40 hover:bg-emerald-500/30 text-emerald-950 dark:text-emerald-100",
  "bg-rose-500/15 border-rose-500/35 hover:bg-rose-500/25 text-rose-950 dark:text-rose-100",
  "bg-violet-500/20 border-violet-500/40 hover:bg-violet-500/30 text-violet-950 dark:text-violet-100",
];

function findNodeByPath(nodes: FolderSizeNode[], targetPath: string): FolderSizeNode | null {
  for (const n of nodes) {
    if (n.path === targetPath) return n;
    const found = findNodeByPath(n.children, targetPath);
    if (found) return found;
  }
  return null;
}

export const VisualTreemap: React.FC<VisualTreemapProps> = ({
  trees,
  onRevealPath,
  t,
}) => {
  const [trail, setTrail] = useState<string[]>([]);

  const currentParent = useMemo(() => {
    const activePath = trail[trail.length - 1];
    if (!activePath) return null;
    return findNodeByPath(trees, activePath);
  }, [trees, trail]);

  const activeNodes = useMemo(() => {
    const list = currentParent ? currentParent.children : trees;
    return [...list].filter((n) => n.size_bytes > 0).sort((a, b) => b.size_bytes - a.size_bytes);
  }, [currentParent, trees]);

  const totalBytes = useMemo(
    () => Math.max(1, activeNodes.reduce((s, n) => s + n.size_bytes, 0)),
    [activeNodes]
  );

  if (trees.length === 0) {
    return (
      <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 text-center">
        {t.space.treemapEmpty}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <button
          type="button"
          onClick={() => setTrail([])}
          className={`px-2 py-1 rounded-md font-medium ${
            trail.length === 0
              ? "bg-blue-500/20 text-blue-700 dark:text-blue-300"
              : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          }`}
        >
          {t.space.treemapRoot}
        </button>
        {trail.map((p, idx) => {
          const node = findNodeByPath(trees, p);
          const label = node?.name ?? (p.split(/[\\/]/).pop() || p);
          const isLast = idx === trail.length - 1;
          return (
            <React.Fragment key={p}>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              <button
                type="button"
                onClick={() => setTrail(trail.slice(0, idx + 1))}
                className={`px-2 py-1 rounded-md font-medium truncate max-w-[200px] ${
                  isLast
                    ? "bg-blue-500/20 text-blue-700 dark:text-blue-300"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {label}
              </button>
            </React.Fragment>
          );
        })}
      </div>

      <div className="grid grid-cols-12 auto-rows-[minmax(84px,auto)] gap-2">
        {activeNodes.slice(0, 18).map((node, idx) => {
          const ratio = node.size_bytes / totalBytes;
          const pct = (ratio * 100).toFixed(1);
          const colSpan =
            ratio >= 0.45
              ? "col-span-12 md:col-span-7 row-span-2"
              : ratio >= 0.22
                ? "col-span-12 sm:col-span-6 md:col-span-5"
                : ratio >= 0.1
                  ? "col-span-6 sm:col-span-4"
                  : "col-span-6 sm:col-span-3";
          const hasChildren = node.children.length > 0;
          const palette = TILE_PALETTE[idx % TILE_PALETTE.length];
          const topCat = node.type_breakdown?.[0]?.category;

          return (
            <div
              key={node.path}
              className={`${colSpan} rounded-xl border p-3 flex flex-col justify-between transition ${palette}`}
            >
              <div className="flex items-start justify-between gap-2 min-w-0">
                <button
                  type="button"
                  disabled={!hasChildren}
                  onClick={() => {
                    if (hasChildren) setTrail((prev) => [...prev, node.path]);
                  }}
                  title={node.path}
                  className={`flex items-center gap-1.5 min-w-0 text-left ${
                    hasChildren ? "cursor-pointer" : "cursor-default"
                  }`}
                >
                  <Folder className="w-4 h-4 shrink-0 opacity-80" />
                  <span className="text-xs font-bold truncate">{node.name}</span>
                </button>
                {onRevealPath && (
                  <button
                    type="button"
                    title={t.common.reveal}
                    onClick={() => onRevealPath(node.path)}
                    className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="mt-2">
                <div className="text-sm font-extrabold">
                  {formatBytes(node.size_bytes)}{" "}
                  <span className="text-[11px] font-semibold opacity-75">
                    ({pct}%)
                  </span>
                </div>
                <div className="text-[10px] opacity-75 truncate mt-0.5">
                  {node.file_count.toLocaleString()} {t.space.files}
                  {topCat ? ` · ${topCat}` : ""}
                  {hasChildren ? " · ▸" : ""}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

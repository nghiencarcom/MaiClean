import type { FileCategory, FileEntry, FolderSizeNode } from "../types/clean";

export interface FileTreeNode {
  path: string;
  name: string;
  children: FileTreeNode[];
  directFiles: FileEntry[];
  totalBytes: number;
  fileCount: number;
  categoryTotals: Partial<Record<FileCategory, number>>;
}

export function normalizePath(p: string): string {
  const replaced = p.replace(/\\/g, "/");
  if (replaced.length > 1 && replaced.endsWith("/")) {
    return replaced.slice(0, -1);
  }
  return replaced;
}

export function parentDirOf(filePath: string): string {
  const norm = normalizePath(filePath);
  const idx = norm.lastIndexOf("/");
  if (idx <= 0) return norm.startsWith("/") ? "/" : ".";
  return norm.slice(0, idx);
}

function isChildOrEqual(childNorm: string, parentNorm: string): boolean {
  if (!parentNorm) return false;
  if (childNorm === parentNorm) return true;
  if (parentNorm === "/") return childNorm.startsWith("/");
  return childNorm.startsWith(`${parentNorm}/`);
}

export function isPathProtectedByFolder(
  targetPath: string,
  protectedFolders: string[]
): boolean {
  if (protectedFolders.length === 0) return false;
  const target = normalizePath(targetPath).toLowerCase();
  return protectedFolders.some((pf) =>
    isChildOrEqual(target, normalizePath(pf).toLowerCase())
  );
}

export function folderContainsProtectedChild(
  folderPath: string,
  protectedFolders: string[]
): boolean {
  if (protectedFolders.length === 0) return false;
  const folder = normalizePath(folderPath).toLowerCase();
  return protectedFolders.some((pf) => {
    const prot = normalizePath(pf).toLowerCase();
    return prot !== folder && isChildOrEqual(prot, folder);
  });
}

export function isFolderBlockedForDelete(
  folderPath: string,
  protectedFolders: string[]
): boolean {
  return (
    isPathProtectedByFolder(folderPath, protectedFolders) ||
    folderContainsProtectedChild(folderPath, protectedFolders)
  );
}

export function collectSubtreeFiles(node: FileTreeNode): FileEntry[] {
  const out: FileEntry[] = [...node.directFiles];
  for (const child of node.children) {
    out.push(...collectSubtreeFiles(child));
  }
  return out;
}

interface MutableNode {
  path: string;
  name: string;
  childrenMap: Map<string, MutableNode>;
  directFiles: FileEntry[];
}

function splitSegments(dirNorm: string): string[] {
  if (dirNorm === "/") return ["/"];
  const raw = dirNorm.split("/").filter(Boolean);
  if (dirNorm.startsWith("/") && raw.length > 0) {
    return raw;
  }
  return raw.length > 0 ? raw : [dirNorm];
}

function finalizeNode(m: MutableNode, rootPrefix: string): FileTreeNode {
  let children: FileTreeNode[] = Array.from(m.childrenMap.values()).map((c) =>
    finalizeNode(c, rootPrefix)
  );
  const directFiles = [...m.directFiles].sort((a, b) => b.size_bytes - a.size_bytes);
  children.sort((a, b) => b.totalBytes - a.totalBytes);

  // Compress single-child wrapper folders that hold no files directly
  if (directFiles.length === 0 && children.length === 1) {
    const only = children[0];
    return {
      ...only,
      name:
        m.path === rootPrefix || m.name === "/"
          ? only.name
          : `${m.name}/${only.name}`,
    };
  }

  let totalBytes = 0;
  let fileCount = directFiles.length;
  const categoryTotals: Partial<Record<FileCategory, number>> = {};

  for (const f of directFiles) {
    totalBytes += f.size_bytes;
    categoryTotals[f.category] = (categoryTotals[f.category] ?? 0) + f.size_bytes;
  }
  for (const child of children) {
    totalBytes += child.totalBytes;
    fileCount += child.fileCount;
    for (const [cat, bytes] of Object.entries(child.categoryTotals)) {
      const k = cat as FileCategory;
      categoryTotals[k] = (categoryTotals[k] ?? 0) + (bytes ?? 0);
    }
  }

  return {
    path: m.path,
    name: m.name,
    children,
    directFiles,
    totalBytes,
    fileCount,
    categoryTotals,
  };
}

/**
 * Builds a directory tree from a flat list of FileEntry items, computing recursive
 * per-folder sizes, file counts, and category breakdowns, and sorting branches largest-first.
 */
export function buildFileEntryTree(files: FileEntry[]): FileTreeNode[] {
  if (files.length === 0) return [];

  const root: MutableNode = {
    path: "",
    name: "",
    childrenMap: new Map(),
    directFiles: [],
  };

  for (const file of files) {
    const dirNorm = parentDirOf(file.path);
    const segments = splitSegments(dirNorm);
    const isLeadingSlash = normalizePath(file.path).startsWith("/");

    let cur = root;
    let builtPath = "";
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg === "/") {
        builtPath = "/";
      } else if (i === 0 && !isLeadingSlash && /^[a-zA-Z]:$/.test(seg)) {
        builtPath = seg;
      } else {
        builtPath = builtPath === "/" || builtPath === "" ? `${isLeadingSlash ? "/" : ""}${seg}` : `${builtPath}/${seg}`;
      }

      let next = cur.childrenMap.get(builtPath);
      if (!next) {
        next = {
          path: builtPath,
          name: seg,
          childrenMap: new Map(),
          directFiles: [],
        };
        cur.childrenMap.set(builtPath, next);
      }
      cur = next;
    }
    cur.directFiles.push(file);
  }

  const finalized = Array.from(root.childrenMap.values()).map((c) =>
    finalizeNode(c, "")
  );
  // Strip redundant single common top-level ancestor wrappers (e.g. /Users -> /Users/name)
  let top = finalized;
  while (
    top.length === 1 &&
    top[0].directFiles.length === 0 &&
    top[0].children.length > 0
  ) {
    top = top[0].children;
  }
  top.sort((a, b) => b.totalBytes - a.totalBytes);
  return top;
}

/**
 * Updates `folder_trees` in-place copy after deleting specific paths so SpaceAnalyzer
 * reflects cleaned items immediately without waiting for a full rescan.
 */
export function pruneDeletedPathsFromFolderTrees(
  trees: FolderSizeNode[],
  deletedPaths: Set<string>
): FolderSizeNode[] {
  if (deletedPaths.size === 0) return trees;
  const normalizedDeleted = Array.from(deletedPaths).map((p) =>
    normalizePath(p).toLowerCase()
  );

  const pruneNode = (node: FolderSizeNode): FolderSizeNode | null => {
    const nodeNorm = normalizePath(node.path).toLowerCase();
    if (normalizedDeleted.some((dp) => isChildOrEqual(nodeNorm, dp))) {
      return null;
    }
    let removedBytes = 0;
    let removedFiles = 0;
    const nextChildren: FolderSizeNode[] = [];
    for (const child of node.children) {
      const prunedChild = pruneNode(child);
      if (!prunedChild) {
        removedBytes += child.size_bytes;
        removedFiles += child.file_count;
      } else {
        removedBytes += Math.max(0, child.size_bytes - prunedChild.size_bytes);
        removedFiles += Math.max(0, child.file_count - prunedChild.file_count);
        nextChildren.push(prunedChild);
      }
    }
    return {
      ...node,
      size_bytes: Math.max(0, node.size_bytes - removedBytes),
      file_count: Math.max(0, node.file_count - removedFiles),
      children: nextChildren,
    };
  };

  return trees
    .map(pruneNode)
    .filter((n): n is FolderSizeNode => n !== null);
}

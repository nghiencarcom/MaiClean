import type {
  CleanupPlan,
  DuplicateGroup,
  FileEntry,
  InstalledApp,
  LeftoverDto,
  PlanItem,
  ScanOutput,
} from "../types/clean";
import { isFolderBlockedForDelete } from "../utils/folders";

/**
 * Pure selection helpers ensuring:
 * 1. Selections persist across filters & screens.
 * 2. Selecting all filtered apps excludes system/driver/runtime/pinned apps.
 * 3. Cannot select all copies of a DuplicateGroup (must keep >= 1 copy).
 */
export function isAppSelectableInBulk(app: InstalledApp): boolean {
  return !app.is_system_or_protected && !app.is_pinned;
}

export function isCleanAppSelf(app: InstalledApp): boolean {
  const reason = app.protection_reason?.toLowerCase() ?? "";
  return (
    app.bundle_or_package_id?.toLowerCase() === "app.clean.desktop" ||
    reason.includes("không thể gỡ clean") ||
    reason.includes("không thể gỡ mai clean")
  );
}

export function canToggleDuplicateFile(
  group: DuplicateGroup,
  fileId: string,
  currentlySelectedIds: Set<string>,
  nextChecked: boolean
): boolean {
  if (!nextChecked) return true;
  const remainingUnselected = group.files.filter(
    (f) => f.id !== fileId && !currentlySelectedIds.has(f.id)
  );
  // Must leave at least 1 copy unselected!
  return remainingUnselected.length >= 1;
}

export type DuplicateQuickRule =
  | "prefer_non_downloads"
  | "keep_newest"
  | "keep_shortest_path";

/**
 * Selects removable copies across duplicate groups according to a smart rule,
 * strictly keeping at least 1 canonical copy unselected in every group.
 */
export function selectDuplicatesByRule(
  groups: DuplicateGroup[],
  rule: DuplicateQuickRule
): Set<string> {
  const selected = new Set<string>();
  for (const g of groups) {
    if (g.files.length < 2) continue;
    const sorted = [...g.files].sort((a, b) => {
      if (rule === "prefer_non_downloads") {
        const aDl = a.path.toLowerCase().includes("/downloads/") || a.path.toLowerCase().includes("\\downloads\\") ? 1 : 0;
        const bDl = b.path.toLowerCase().includes("/downloads/") || b.path.toLowerCase().includes("\\downloads\\") ? 1 : 0;
        if (aDl !== bDl) return aDl - bDl;
      } else if (rule === "keep_newest") {
        const aTs = a.modified_at ? Date.parse(a.modified_at) : 0;
        const bTs = b.modified_at ? Date.parse(b.modified_at) : 0;
        if (aTs !== bTs) return bTs - aTs;
      }
      return a.path.length - b.path.length || a.path.localeCompare(b.path);
    });
    // Index 0 is the kept canonical copy; mark 1..N for removal
    for (let i = 1; i < sorted.length; i++) {
      selected.add(sorted[i].id);
    }
  }
  return selected;
}

export function buildUnifiedPlan(params: {
  scan: ScanOutput | null;
  apps: InstalledApp[];
  leftovers: LeftoverDto[];
  selectedFileIds: Set<string>;
  selectedAppIds: Set<string>;
  selectedAppCacheIds: Set<string>;
  selectedLeftoverIds: Set<string>;
  visibleFileIds?: Set<string>;
  visibleAppIds?: Set<string>;
  protectedFolders?: string[];
}): CleanupPlan {
  const items: PlanItem[] = [];
  const {
    scan,
    apps,
    leftovers,
    selectedFileIds,
    selectedAppIds,
    selectedAppCacheIds,
    selectedLeftoverIds,
    visibleFileIds,
    visibleAppIds,
    protectedFolders = [],
  } = params;

  const allFiles: FileEntry[] = [];
  if (scan) {
    allFiles.push(...scan.smart_clean_files);
    for (const g of scan.duplicate_groups) allFiles.push(...g.files);
    for (const g of scan.similar_photo_groups) allFiles.push(...g.files);
    allFiles.push(...scan.developer_artifacts);
    allFiles.push(...(scan.media_items ?? []));
    allFiles.push(...(scan.document_items ?? []));
    allFiles.push(...(scan.hidden_space_hogs ?? []));
  }

  const seenPaths = new Set<string>();
  const verifiedDuplicateHashByFile = new Map<string, string>();
  for (const group of scan?.duplicate_groups ?? []) {
    if (!group.byte_verified || !group.blake3_hash) continue;
    for (const file of group.files) {
      verifiedDuplicateHashByFile.set(file.id, group.blake3_hash);
    }
  }
  for (const f of allFiles) {
    if (!selectedFileIds.has(f.id)) continue;
    if (f.risk === "Protected") continue;
    if (isFolderBlockedForDelete(f.path, protectedFolders)) continue;
    if (seenPaths.has(f.path)) continue;
    seenPaths.add(f.path);
    items.push({
      id: f.id,
      action: "TrashFile",
      display_name: f.path.split(/[\\/]/).pop() || f.path,
      path: f.path,
      drive_id: f.drive_id,
      size_bytes: f.size_bytes,
      is_size_known: f.size_bytes > 0,
      risk: f.risk,
      recoverability: f.recoverability === "ManualOnly" ? "Trash" : f.recoverability,
      reason: f.reason,
      duplicate_group_id: f.duplicate_group_id,
      app_id: null,
      expected_modified_at: f.modified_at,
      expected_blake3: verifiedDuplicateHashByFile.get(f.id) ?? null,
      needs_interaction: false,
      needs_admin: false,
      hidden_by_filter: visibleFileIds ? !visibleFileIds.has(f.id) : false,
    });
  }

  for (const app of apps) {
    if (selectedAppIds.has(app.id) && isAppSelectableInBulk(app)) {
      items.push({
        id: `uninstall-${app.id}`,
        action: "UninstallApp",
        display_name: app.name,
        path: app.install_location,
        drive_id: app.drive_id,
        size_bytes: app.size_bytes,
        is_size_known: app.is_size_known,
        risk: "Review",
        recoverability: "UninstallIrreversible",
        reason: `Gỡ ứng dụng (${app.publisher})`,
        duplicate_group_id: null,
        app_id: app.id,
        expected_modified_at: null,
        needs_interaction: app.needs_interaction,
        needs_admin: app.needs_admin,
        hidden_by_filter: visibleAppIds ? !visibleAppIds.has(app.id) : false,
      });
    } else if (selectedAppCacheIds.has(app.id)) {
      for (const comp of app.footprint.components) {
        if (comp.kind === "Cache" || comp.kind === "Logs") {
          items.push({
            id: `appcache-${comp.id}`,
            action: "CleanAppCache",
            display_name: `${app.name} (${comp.kind})`,
            path: comp.path,
            drive_id: app.drive_id,
            size_bytes: comp.size_bytes,
            is_size_known: true,
            risk: comp.risk,
            recoverability: "Trash",
            reason: `Chỉ dọn ${comp.kind} của ${app.name}, giữ lại dữ liệu cá nhân`,
            duplicate_group_id: null,
            app_id: null,
            expected_modified_at: null,
            needs_interaction: false,
            needs_admin: false,
            hidden_by_filter: false,
          });
        }
      }
    }
  }

  for (const l of leftovers) {
    if (!selectedLeftoverIds.has(l.component.id)) continue;
    if (l.component.risk === "Protected") continue;
    items.push({
      id: `left-${l.component.id}`,
      action: "TrashFile",
      display_name: l.app_name_guess,
      path: l.component.path,
      drive_id: "Macintosh HD",
      size_bytes: l.component.size_bytes,
      is_size_known: true,
      risk: l.component.risk,
      recoverability: l.component.recoverability,
      reason: l.component.evidence[0]?.detail ?? "Dữ liệu còn sót sau khi gỡ",
      duplicate_group_id: null,
      app_id: null,
      expected_modified_at: null,
      needs_interaction: false,
      needs_admin: false,
      hidden_by_filter: false,
    });
  }

  return {
    plan_id: `plan-${Date.now()}`,
    created_at: new Date().toISOString(),
    approved_roots: scan?.roots ?? [],
    items,
  };
}

import type { ManagedFolder } from '@n8n-fm/shared';

function toFolderMap(foldersOrMap: ManagedFolder[] | Map<string, ManagedFolder>): Map<string, ManagedFolder> {
  return foldersOrMap instanceof Map
    ? foldersOrMap
    : new Map(foldersOrMap.map((f) => [f.id, f]));
}

export function getFolderAncestors(
  folderId: string,
  foldersOrMap: ManagedFolder[] | Map<string, ManagedFolder>,
): ManagedFolder[] {
  const byId = toFolderMap(foldersOrMap);
  const trail: ManagedFolder[] = [];
  const seen = new Set<string>();
  let cursor: string | null | undefined = folderId;
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const folder = byId.get(cursor);
    if (!folder) break;
    trail.unshift(folder);
    cursor = folder.parentId;
  }
  return trail;
}

export function buildFolderPathLabel(
  folderId: string,
  foldersOrMap: ManagedFolder[] | Map<string, ManagedFolder>,
): string {
  return getFolderAncestors(folderId, foldersOrMap)
    .map((f) => f.name)
    .join(' / ');
}

export function collectFolderSubtreeIds(
  folderId: string,
  foldersOrMap: ManagedFolder[] | Map<string, ManagedFolder>,
): Set<string> {
  const byId = toFolderMap(foldersOrMap);
  const childrenByParent = new Map<string, string[]>();
  for (const folder of byId.values()) {
    if (!folder.parentId) continue;
    const list = childrenByParent.get(folder.parentId) ?? [];
    list.push(folder.id);
    childrenByParent.set(folder.parentId, list);
  }

  const result = new Set<string>();
  const stack: string[] = [folderId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (result.has(current) || !byId.has(current)) continue;
    result.add(current);
    for (const childId of childrenByParent.get(current) ?? []) {
      if (!result.has(childId)) {
        stack.push(childId);
      }
    }
  }
  return result;
}

export type FolderReorderPlacement =
  | { position: 'before' | 'after'; anchorFolderId: string }
  | { position: 'end' };

export function computeReorderedSiblingIds(
  folders: ManagedFolder[],
  folderId: string,
  targetParentId: string | null,
  placement: FolderReorderPlacement = { position: 'end' },
): string[] {
  const siblingIds = folders
    .filter((f) => f.parentId === targetParentId && f.id !== folderId)
    .sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.name.localeCompare(b.name, 'en'); // as the Folder Service sorts
    })
    .map((f) => f.id);

  let insertAt = siblingIds.length;
  if (placement.position !== 'end') {
    const anchorIdx = siblingIds.indexOf(placement.anchorFolderId);
    if (anchorIdx >= 0) {
      insertAt = placement.position === 'before' ? anchorIdx : anchorIdx + 1;
    }
  }

  const next = [...siblingIds];
  next.splice(insertAt, 0, folderId);
  return next;
}

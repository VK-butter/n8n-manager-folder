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

import { useRef } from 'preact/hooks';
import type { CommandHubController, CommandHubSnapshot } from '../domain/command-hub-controller.js';
import { RotateCcw, Trash2, X } from './Icons.js';
import { Dialog } from './layers.js';

interface TrashProps {
  snapshot: CommandHubSnapshot;
  controller: CommandHubController;
}

const DAY = 24 * 60 * 60 * 1000;
const deletedOn = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

function daysLeft(expiresAt: string): string {
  const days = Math.max(1, Math.ceil((Date.parse(expiresAt) - Date.now()) / DAY));
  return days === 1 ? '1 day left' : `${days} days left`;
}

/** The last row of the Folder Panel. */
export function TrashRow({ snapshot, controller }: TrashProps) {
  return (
    <div class="fm-trash-row">
      <button type="button" class="fm-tree-row" data-testid="fm-open-trash" onClick={() => controller.openTrash()}>
        <span class="fm-row-icon">
          <Trash2 size={14} />
        </span>
        <span class="fm-row-label">Trash</span>
        <span class="fm-count-badge">{snapshot.deletedFolders.length}</span>
      </button>
    </div>
  );
}

export function TrashDialog({ snapshot, controller }: TrashProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const restore = async (folderId: string) => {
    // The button that had focus is gone with its row
    if (await controller.restoreFolder(folderId)) closeRef.current?.focus();
  };
  return (
    <Dialog data-testid="fm-trash-dialog" aria-label="Trash" onClose={() => controller.closeModal()}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ margin: 0 }}>Trash</h3>
        <button ref={closeRef} type="button" class="fm-icon-btn" aria-label="Close" onClick={() => controller.closeModal()}>
          <X size={15} />
        </button>
      </div>
      {snapshot.error && (
        <div class="fm-banner" role="alert">
          {snapshot.error}
        </div>
      )}
      {snapshot.deletedFolders.length === 0 ? (
        <p style={{ margin: 0 }}>The trash is empty. A deleted folder stays here for 30 days.</p>
      ) : (
        <ul class="fm-trash-list">
          {snapshot.deletedFolders.map((folder) => {
            const parent = folder.parentId && snapshot.folderPathById.get(folder.parentId);
            return (
              <li key={folder.id} data-testid={`fm-trash-item-${folder.name}`}>
                <div>
                  <strong>{folder.name}</strong>
                  <span>
                    Deleted by {folder.deletedBy}, {deletedOn.format(new Date(folder.deletedAt))}
                  </span>
                  <span>
                    {parent ? `Goes back to ${parent}` : 'Goes back to the top level'} · {daysLeft(folder.expiresAt)}
                  </span>
                </div>
                <button
                  type="button"
                  class="fm-btn fm-btn-sm"
                  aria-label={`Restore ${folder.name}`}
                  data-testid={`fm-restore-folder-${folder.name}`}
                  disabled={snapshot.busyAction !== null}
                  onClick={() => void restore(folder.id)}
                >
                  <RotateCcw size={12} />
                  <span>Restore</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}

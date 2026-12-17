import { useState } from 'preact/hooks';
import { X } from './Icons.js';
import { buildFolderPathLabel, type PluginState } from './state.js';

interface BulkOrganizerModalProps {
  state: PluginState;
  onClose: () => void;
  onBulkMove: (workflowIds: string[], folderId: string | null) => Promise<void>;
  onBulkArchive: (workflowIds: string[], archive: boolean) => Promise<void>;
  onBulkAddTag: (workflowIds: string[], tagName: string) => Promise<void>;
}

export function BulkOrganizerModal({
  state,
  onClose,
  onBulkMove,
  onBulkArchive,
  onBulkAddTag,
}: BulkOrganizerModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [targetFolderId, setTargetFolderId] = useState<string>('');
  const [tagName, setTagName] = useState('');
  const [busy, setBusy] = useState(false);

  const visible = state.workflows.filter((w) => state.prefs.showArchived || !w.isArchived);
  const selectedSet = new Set(selectedIds);

  const toggle = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const run = async (fn: () => Promise<void>) => {
    if (selectedIds.length === 0 || busy) return;
    setBusy(true);
    try {
      await fn();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="fm-backdrop" onClick={onClose}>
      <div class="fm-modal" data-testid="fm-bulk-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Bulk Organizer ({selectedIds.length} selected)</h3>
          <button type="button" class="fm-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            class="fm-btn fm-btn-sm"
            onClick={() => setSelectedIds(visible.map((w) => w.id))}
          >
            Select all ({visible.length})
          </button>
          <button type="button" class="fm-btn fm-btn-sm" onClick={() => setSelectedIds([])}>
            Clear
          </button>
        </div>

        <div
          style={{
            maxHeight: '220px',
            overflowY: 'auto',
            border: '1px solid var(--border-color, rgba(148,163,184,0.3))',
            borderRadius: '6px',
            padding: '6px',
          }}
        >
          {visible.map((wf) => (
            <label
              key={wf.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '4px 6px',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={selectedSet.has(wf.id)}
                onChange={() => toggle(wf.id)}
              />
              <span class="fm-row-label">{wf.name}</span>
            </label>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <select
            class="fm-select"
            value={targetFolderId}
            onChange={(e) => setTargetFolderId((e.target as HTMLSelectElement).value)}
          >
            <option value="">Unassigned</option>
            {state.folders.map((f) => (
              <option key={f.id} value={f.id}>
                {buildFolderPathLabel(f.id, state.folders)}
              </option>
            ))}
          </select>
          <button
            type="button"
            class="fm-btn fm-btn-primary"
            disabled={busy || selectedIds.length === 0}
            onClick={() => void run(() => onBulkMove(selectedIds, targetFolderId || null))}
          >
            Move Selected
          </button>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <input
            class="fm-input"
            placeholder="Tag name to add..."
            value={tagName}
            onInput={(e) => setTagName((e.target as HTMLInputElement).value)}
          />
          <button
            type="button"
            class="fm-btn"
            disabled={busy || selectedIds.length === 0 || !tagName.trim()}
            onClick={() => void run(() => onBulkAddTag(selectedIds, tagName.trim()))}
          >
            Add Tag
          </button>
        </div>

        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button
            type="button"
            class="fm-btn"
            disabled={busy || selectedIds.length === 0}
            onClick={() => void run(() => onBulkArchive(selectedIds, true))}
          >
            Archive Selected
          </button>
          <button
            type="button"
            class="fm-btn"
            disabled={busy || selectedIds.length === 0}
            onClick={() => void run(() => onBulkArchive(selectedIds, false))}
          >
            Unarchive Selected
          </button>
        </div>
      </div>
    </div>
  );
}

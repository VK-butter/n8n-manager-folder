import { useState } from 'preact/hooks';
import type { SmartGroup, SmartGroupRule, SmartGroupStatusFilter } from '@n8n-fm/shared';
import type { FolderModalController, FolderModalSnapshot } from '../domain/folder-modal-controller.js';
import { X } from './Icons.js';

interface SmartGroupModalProps {
  editing?: SmartGroup;
  snapshot: FolderModalSnapshot;
  controller: FolderModalController;
}

export function SmartGroupModal({ editing, snapshot, controller }: SmartGroupModalProps) {
  const [name, setName] = useState(editing?.name ?? '');
  const [status, setStatus] = useState<SmartGroupStatusFilter>(editing?.rule.status ?? 'any');
  const [namePrefix, setNamePrefix] = useState(editing?.rule.namePrefix ?? '');
  const [nameContains, setNameContains] = useState(editing?.rule.nameContains ?? '');
  const [tagsAny, setTagsAny] = useState((editing?.rule.tagsAny ?? []).join(', '));
  const [tagsAll, setTagsAll] = useState((editing?.rule.tagsAll ?? []).join(', '));
  const [validationError, setValidationError] = useState<string | null>(null);

  const busy = snapshot.busyAction !== null;
  const activeError = validationError ?? snapshot.error;

  const parseTags = (raw: string): string[] | undefined => {
    const items = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return items.length > 0 ? items : undefined;
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setValidationError('Smart Group name is required');
      return;
    }
    setValidationError(null);
    const rule: SmartGroupRule = {
      status,
      ...(namePrefix.trim() ? { namePrefix: namePrefix.trim() } : {}),
      ...(nameContains.trim() ? { nameContains: nameContains.trim() } : {}),
      ...(parseTags(tagsAny) ? { tagsAny: parseTags(tagsAny) } : {}),
      ...(parseTags(tagsAll) ? { tagsAll: parseTags(tagsAll) } : {}),
    };
    await controller.saveSmartGroup(name.trim(), rule, editing?.id);
  };

  return (
    <div class="fm-backdrop" onClick={() => controller.closeModal()}>
      <div class="fm-modal" data-testid="fm-smart-group-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>{editing ? 'Edit Smart Group' : 'New Smart Group'}</h3>
          <button
            type="button"
            class="fm-icon-btn"
            aria-label="Close"
            onClick={() => controller.closeModal()}
          >
            <X size={15} />
          </button>
        </div>

        {activeError && (
          <div
            class="fm-banner"
            role="alert"
            data-testid="fm-error-banner"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}
          >
            <span>{activeError}</span>
            <button
              type="button"
              class="fm-icon-btn"
              aria-label="Dismiss error"
              onClick={() => {
                setValidationError(null);
                controller.dismissError();
              }}
            >
              <X size={12} />
            </button>
          </div>
        )}

        <label>
          <div style={{ fontSize: '12px', marginBottom: '4px' }}>Name</div>
          <input
            class="fm-input"
            data-testid="fm-sg-name-input"
            placeholder="e.g. ETL Pipelines"
            value={name}
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
          />
        </label>

        <label>
          <div style={{ fontSize: '12px', marginBottom: '4px' }}>Status</div>
          <select
            class="fm-select"
            value={status}
            onChange={(e) =>
              setStatus((e.target as HTMLSelectElement).value as SmartGroupStatusFilter)
            }
          >
            <option value="any">Any</option>
            <option value="published">Published only</option>
            <option value="draft">Drafts only</option>
            <option value="archived">Archived only</option>
          </select>
        </label>

        <label>
          <div style={{ fontSize: '12px', marginBottom: '4px' }}>Name Prefix (e.g. etl__)</div>
          <input
            class="fm-input"
            data-testid="fm-sg-prefix-input"
            placeholder="etl__"
            value={namePrefix}
            onInput={(e) => setNamePrefix((e.target as HTMLInputElement).value)}
          />
        </label>

        <label>
          <div style={{ fontSize: '12px', marginBottom: '4px' }}>Name Contains</div>
          <input
            class="fm-input"
            value={nameContains}
            onInput={(e) => setNameContains((e.target as HTMLInputElement).value)}
          />
        </label>

        <label>
          <div style={{ fontSize: '12px', marginBottom: '4px' }}>Tags (any of, comma separated)</div>
          <input
            class="fm-input"
            placeholder="env:prod, area:etl"
            value={tagsAny}
            onInput={(e) => setTagsAny((e.target as HTMLInputElement).value)}
          />
        </label>

        <label>
          <div style={{ fontSize: '12px', marginBottom: '4px' }}>Tags (all of, comma separated)</div>
          <input
            class="fm-input"
            value={tagsAll}
            onInput={(e) => setTagsAll((e.target as HTMLInputElement).value)}
          />
        </label>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px' }}>
          {editing ? (
            <button
              type="button"
              class="fm-btn fm-btn-danger"
              disabled={busy}
              onClick={() => void controller.deleteSmartGroup(editing.id)}
            >
              Delete
            </button>
          ) : (
            <span />
          )}
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" class="fm-btn" onClick={() => controller.closeModal()}>
              Cancel
            </button>
            <button
              type="button"
              class="fm-btn fm-btn-primary"
              data-testid="fm-sg-save-btn"
              disabled={busy}
              onClick={() => void handleSave()}
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

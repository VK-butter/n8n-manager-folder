import { useState } from 'preact/hooks';
import type { SmartGroup, SmartGroupRule, SmartGroupStatusFilter } from '@n8n-fm/shared';
import { X } from './Icons.js';

interface SmartGroupModalProps {
  editing?: SmartGroup;
  onClose: () => void;
  onSave: (name: string, rule: SmartGroupRule, existingId?: string) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

export function SmartGroupModal({ editing, onClose, onSave, onDelete }: SmartGroupModalProps) {
  const [name, setName] = useState(editing?.name ?? '');
  const [status, setStatus] = useState<SmartGroupStatusFilter>(editing?.rule.status ?? 'any');
  const [namePrefix, setNamePrefix] = useState(editing?.rule.namePrefix ?? '');
  const [nameContains, setNameContains] = useState(editing?.rule.nameContains ?? '');
  const [tagsAny, setTagsAny] = useState((editing?.rule.tagsAny ?? []).join(', '));
  const [tagsAll, setTagsAll] = useState((editing?.rule.tagsAll ?? []).join(', '));
  const [error, setError] = useState<string | null>(null);

  const parseTags = (raw: string): string[] | undefined => {
    const items = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return items.length > 0 ? items : undefined;
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setError('Smart Group name is required');
      return;
    }
    const rule: SmartGroupRule = {
      status,
      ...(namePrefix.trim() ? { namePrefix: namePrefix.trim() } : {}),
      ...(nameContains.trim() ? { nameContains: nameContains.trim() } : {}),
      ...(parseTags(tagsAny) ? { tagsAny: parseTags(tagsAny) } : {}),
      ...(parseTags(tagsAll) ? { tagsAll: parseTags(tagsAll) } : {}),
    };
    try {
      await onSave(name.trim(), rule, editing?.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Smart Group');
    }
  };

  return (
    <div class="fm-backdrop" onClick={onClose}>
      <div class="fm-modal" data-testid="fm-smart-group-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>{editing ? 'Edit Smart Group' : 'New Smart Group'}</h3>
          <button type="button" class="fm-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {error && <div class="fm-banner">{error}</div>}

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
          {editing && onDelete ? (
            <button
              type="button"
              class="fm-btn fm-btn-danger"
              onClick={() => void onDelete(editing.id).then(onClose)}
            >
              Delete
            </button>
          ) : (
            <span />
          )}
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" class="fm-btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              class="fm-btn fm-btn-primary"
              data-testid="fm-sg-save-btn"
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

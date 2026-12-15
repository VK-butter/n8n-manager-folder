import { useState } from 'preact/hooks';
import type { WorkflowSummary } from '@n8n-fm/shared';
import type { PluginState } from './state.js';
import { BulkOrganizerModal } from './BulkOrganizerModal.js';
import { SidebarTree, type SidebarActions } from './SidebarTree.js';
import { SmartGroupModal } from './SmartGroupModal.js';

interface PortalRootProps {
  state: PluginState;
  sidebarActions: SidebarActions;
  onCloseModal: () => void;
  onConfirmDeleteFolder: (folderId: string) => Promise<void>;
  onSaveSmartGroup: (
    name: string,
    rule: Parameters<typeof SmartGroupModal>[0]['onSave'] extends (
      n: string,
      r: infer R,
      id?: string
    ) => Promise<void>
      ? R
      : never,
    existingId?: string
  ) => Promise<void>;
  onDeleteSmartGroup: (id: string) => Promise<void>;
  onBulkMove: (workflowIds: string[], folderId: string | null) => Promise<void>;
  onBulkArchive: (workflowIds: string[], archive: boolean) => Promise<void>;
  onBulkAddTag: (workflowIds: string[], tagName: string) => Promise<void>;
  onSaveWorkflowTags: (workflow: WorkflowSummary, tagNames: string[]) => Promise<void>;
}

function TagsEditorModal({
  workflow,
  allTags,
  onClose,
  onSave,
}: {
  workflow: WorkflowSummary;
  allTags: Array<{ id: string; name: string }>;
  onClose: () => void;
  onSave: (tagNames: string[]) => Promise<void>;
}) {
  const [selected, setSelected] = useState<string[]>(workflow.tags.map((t) => t.name));
  const [newTag, setNewTag] = useState('');

  const allNames = Array.from(new Set([...allTags.map((t) => t.name), ...selected])).sort();

  const toggle = (name: string) => {
    setSelected((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  const addNew = () => {
    const trimmed = newTag.trim();
    if (!trimmed) return;
    if (!selected.includes(trimmed)) setSelected([...selected, trimmed]);
    setNewTag('');
  };

  return (
    <div class="fm-backdrop" onClick={onClose}>
      <div class="fm-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Tags: {workflow.name}</h3>
          <button type="button" class="fm-icon-btn" onClick={onClose}>
            ✕
          </button>
        </div>

        <div style={{ display: 'flex', gap: '6px' }}>
          <input
            class="fm-input"
            placeholder="Create or add tag..."
            value={newTag}
            onInput={(e) => setNewTag((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addNew();
            }}
          />
          <button type="button" class="fm-btn" onClick={addNew}>
            Add
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {allNames.map((name) => {
            const active = selected.includes(name);
            return (
              <button
                key={name}
                type="button"
                class={`fm-btn fm-btn-sm ${active ? 'fm-btn-primary' : ''}`}
                onClick={() => toggle(name)}
              >
                {active ? '✓ ' : ''}
                {name}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
          <button type="button" class="fm-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            class="fm-btn fm-btn-primary"
            onClick={() => void onSave(selected).then(onClose)}
          >
            Save Tags
          </button>
        </div>
      </div>
    </div>
  );
}

export function PortalRoot(props: PortalRootProps) {
  const { state, sidebarActions, onCloseModal } = props;

  return (
    <>
      {state.collapsedRail && state.flyoutOpen && (
        <div class="fm-flyout" data-testid="fm-collapsed-flyout">
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '4px' }}>
            <button
              type="button"
              class="fm-icon-btn"
              onClick={() => sidebarActions.onToggleFlyout(false)}
            >
              ✕
            </button>
          </div>
          <SidebarTree state={state} actions={sidebarActions} inFlyout />
        </div>
      )}

      {state.modal.kind === 'bulk-organizer' && (
        <BulkOrganizerModal
          state={state}
          onClose={onCloseModal}
          onBulkMove={props.onBulkMove}
          onBulkArchive={props.onBulkArchive}
          onBulkAddTag={props.onBulkAddTag}
        />
      )}

      {state.modal.kind === 'smart-group' && (
        <SmartGroupModal
          editing={state.modal.editing}
          onClose={onCloseModal}
          onSave={props.onSaveSmartGroup}
          onDelete={props.onDeleteSmartGroup}
        />
      )}

      {state.modal.kind === 'delete-folder' && (
        <div class="fm-backdrop" onClick={onCloseModal}>
          <div
            class="fm-modal"
            data-testid="fm-delete-folder-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: 0 }}>Delete Managed Folder “{state.modal.folder.name}”?</h3>
            <p style={{ margin: 0 }}>
              This will promote <strong>{state.modal.childCount}</strong> child folder(s) and{' '}
              <strong>{state.modal.workflowCount}</strong> workflow assignment(s){' '}
              {state.modal.folder.parentId ? 'to its parent folder' : 'to Unassigned'}. Workflows in
              n8n will <strong>not</strong> be deleted.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" class="fm-btn" onClick={onCloseModal}>
                Cancel
              </button>
              <button
                type="button"
                class="fm-btn fm-btn-danger"
                data-testid="fm-confirm-delete-folder"
                onClick={() => {
                  const id = state.modal.kind === 'delete-folder' ? state.modal.folder.id : '';
                  onCloseModal();
                  if (id) void props.onConfirmDeleteFolder(id);
                }}
              >
                Delete Folder
              </button>
            </div>
          </div>
        </div>
      )}

      {state.modal.kind === 'edit-tags' && (
        <TagsEditorModal
          workflow={state.modal.workflow}
          allTags={state.tags}
          onClose={onCloseModal}
          onSave={(tagNames) => {
            const wf = state.modal.kind === 'edit-tags' ? state.modal.workflow : null;
            return wf ? props.onSaveWorkflowTags(wf, tagNames) : Promise.resolve();
          }}
        />
      )}
    </>
  );
}

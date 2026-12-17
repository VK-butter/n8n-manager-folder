import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { FolderModalController } from '../domain/folder-modal-controller.js';
import type { WorkflowSummary } from '../domain/workflows.js';
import {
  Copy,
  Cpu,
  Crosshair,
  ExternalLink,
  FolderOpen,
  Pause,
  Play,
  Tag,
  Trash2,
} from './Icons.js';

export interface MenuAnchor {
  workflowId: string;
  rect: {
    top: number;
    bottom: number;
    left: number;
    right: number;
    width: number;
    height: number;
  };
  triggerEl: HTMLElement | null;
}

interface WorkflowActionMenuProps {
  workflow: WorkflowSummary;
  mcpEnabled: boolean;
  anchor: MenuAnchor | null;
  controller: FolderModalController;
  onClose: () => void;
}

export function WorkflowActionMenu({
  workflow,
  mcpEnabled,
  anchor,
  controller,
  onClose,
}: WorkflowActionMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [measuredSize, setMeasuredSize] = useState<{ width: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    if (el.offsetWidth > 0 && el.offsetHeight > 0) {
      setMeasuredSize({ width: el.offsetWidth, height: el.offsetHeight });
    }
  }, [workflow.id, workflow.isArchived, mcpEnabled]);

  useLayoutEffect(() => {
    const firstItem = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
    firstItem?.focus();
  }, [workflow.id]);

  useLayoutEffect(() => {
    const onOutsidePointer = (e: Event) => {
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
      if (menuRef.current && path.includes(menuRef.current)) return;
      if (anchor?.triggerEl && path.includes(anchor.triggerEl)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onOutsidePointer, true);
    document.addEventListener('mousedown', onOutsidePointer, true);
    return () => {
      document.removeEventListener('pointerdown', onOutsidePointer, true);
      document.removeEventListener('mousedown', onOutsidePointer, true);
    };
  }, [anchor, onClose]);

  const itemCount =
    4 + // Open, Open in new tab, Edit Tags, Focus on 2.5D Map
    (workflow.isArchived ? 1 : 2) + // Delete OR (Publish/Unpublish + Duplicate)
    (mcpEnabled ? 1 : 0);
  const estimatedHeight = itemCount * 30 + (workflow.isArchived ? 10 : 0) + 12;
  const estimatedWidth = 204;
  const menuHeight = measuredSize?.height || estimatedHeight;
  const menuWidth = measuredSize?.width || estimatedWidth;

  const winH = typeof window !== 'undefined' ? window.innerHeight : 800;
  const winW = typeof window !== 'undefined' ? window.innerWidth : 1200;

  let positionStyle: Record<string, string>;
  if (anchor && anchor.workflowId === workflow.id) {
    const flipUp = anchor.rect.bottom + menuHeight > winH - 16;
    const top = flipUp
      ? Math.max(8, anchor.rect.top - menuHeight - 4)
      : Math.min(winH - menuHeight - 8, anchor.rect.bottom + 4);
    const left = Math.max(8, Math.min(winW - menuWidth - 8, anchor.rect.right - menuWidth));
    positionStyle = { top: `${top}px`, left: `${left}px` };
  } else {
    positionStyle = { top: '64px', right: '24px' };
  }

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      controller.handleEscapeKey();
      return;
    }
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
    if (items.length === 0) return;
    const root = menuRef.current?.getRootNode() as ShadowRoot | Document | undefined;
    const activeEl = root?.activeElement ?? document.activeElement;
    const idx = items.indexOf(activeEl as HTMLButtonElement);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(idx + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      class="fm-menu-popover"
      data-testid="fm-wf-action-menu"
      aria-label={`Actions for ${workflow.name}`}
      style={positionStyle}
      onKeyDown={handleKeyDown}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        role="menuitem"
        class="fm-menu-item"
        data-testid="fm-wf-menu-open"
        onClick={() => controller.openWorkflow(workflow.id)}
      >
        <FolderOpen size={13} />
        <span>Open</span>
      </button>

      <button
        type="button"
        role="menuitem"
        class="fm-menu-item"
        data-testid="fm-wf-menu-open-tab"
        onClick={() => controller.openWorkflowInNewTab(workflow.id)}
      >
        <ExternalLink size={13} />
        <span>Open in new tab</span>
      </button>

      {!workflow.isArchived && (
        <button
          type="button"
          role="menuitem"
          class="fm-menu-item"
          data-testid="fm-wf-menu-publish"
          onClick={() => void controller.togglePublish(workflow)}
        >
          {workflow.active ? <Pause size={13} /> : <Play size={13} />}
          <span>{workflow.active ? 'Unpublish' : 'Publish'}</span>
        </button>
      )}

      {!workflow.isArchived && (
        <button
          type="button"
          role="menuitem"
          class="fm-menu-item"
          data-testid="fm-wf-menu-duplicate"
          onClick={() => void controller.duplicateWorkflow(workflow.id)}
        >
          <Copy size={13} />
          <span>Duplicate</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        class="fm-menu-item"
        data-testid="fm-wf-menu-tags"
        onClick={() => controller.openTagsModal(workflow)}
      >
        <Tag size={13} />
        <span>Edit Tags</span>
      </button>

      <button
        type="button"
        role="menuitem"
        class="fm-menu-item"
        data-testid="fm-wf-menu-focus-map"
        onClick={() => controller.focusWorkflowOnMap(workflow.id)}
      >
        <Crosshair size={13} />
        <span>Focus on 2.5D Map</span>
      </button>

      {mcpEnabled && (
        <button
          type="button"
          role="menuitem"
          class="fm-menu-item"
          data-testid="fm-wf-menu-mcp"
          onClick={() => void controller.toggleMcpAccess(workflow)}
        >
          <Cpu size={13} />
          <span>{workflow.availableInMCP ? 'Disable MCP Access' : 'Enable MCP Access'}</span>
        </button>
      )}

      {workflow.isArchived && (
        <>
          <div class="fm-menu-divider" role="separator" />
          <button
            type="button"
            role="menuitem"
            class="fm-menu-item is-danger"
            data-testid="fm-wf-menu-delete"
            onClick={() => controller.requestDeleteWorkflow(workflow)}
          >
            <Trash2 size={13} />
            <span>Delete</span>
          </button>
        </>
      )}
    </div>
  );
}

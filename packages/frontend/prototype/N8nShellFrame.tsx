import type { ComponentChildren } from 'preact';
import {
  ActivityIcon,
  ActopusMark,
  FolderIcon,
  HomeIcon,
  KeyIcon,
  ZapIcon,
} from './Icons.js';
import { SIDEBAR_FOLDERS } from './mock-data.js';

interface N8nShellFrameProps {
  children: ComponentChildren;
  /** Amended ADR-0004: folders live in the mascot's modal, so the sidebar has no folder tree. */
  plain?: boolean;
  /** ADR-0007: nothing of ours in the sidebar. */
  noEntry?: boolean;
}

export function N8nShellFrame({ children, plain, noEntry }: N8nShellFrameProps) {
  return (
    <div class={`n8n-shell ${plain ? 'is-plain' : ''}`}>
      <aside class="n8n-sidebar" aria-label="n8n Sidebar Simulation">
        <div class="n8n-brand-row">
          <div class="n8n-logo-pill">n8n</div>
          <span class="n8n-workspace-label">self-hosted · prod</span>
        </div>

        <nav class="n8n-nav-group">
          <div class="n8n-nav-item">
            <HomeIcon size={15} />
            <span>Overview</span>
          </div>
          <div class="n8n-nav-item">
            <ActivityIcon size={15} />
            <span>Executions</span>
          </div>
          <div class="n8n-nav-item">
            <KeyIcon size={15} />
            <span>Credentials</span>
          </div>
          {plain && !noEntry && (
            <div class="n8n-nav-item is-active">
              <ActopusMark size={15} />
              <span>Command Hub</span>
            </div>
          )}
        </nav>

        {!plain && <div class="actopus-sidebar-block">
          <div class="actopus-sidebar-head">
            <span class="actopus-brand-inline">
              <ActopusMark size={16} />
              <span>Actopus</span>
            </span>
          </div>

          <div class="n8n-nav-item is-active">
            <ZapIcon size={14} />
            <span>Command Hub</span>
            <span class="nav-count">17</span>
          </div>

          <div class="actopus-section-label">Managed Folders</div>
          {SIDEBAR_FOLDERS.map((folder) => (
            <div key={folder.id} class="n8n-nav-item">
              <FolderIcon size={14} />
              <span>{folder.name}</span>
              <span class="nav-count">{folder.count}</span>
            </div>
          ))}
        </div>}

        <div class="n8n-sidebar-foot">
          <span>v2.52 · Community</span>
          {!plain && <span>12 flows</span>}
        </div>
      </aside>

      <main class="n8n-main-slot">{children}</main>
    </div>
  );
}

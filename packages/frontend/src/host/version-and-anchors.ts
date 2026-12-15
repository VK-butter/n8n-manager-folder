import { loadPrefs, savePrefs } from './prefs.js';

export interface HostVersionInfo {
  rawRelease: string;
  major: number | null;
  minor: number | null;
  patch: number | null;
  restEndpointPrefix: string;
}

export interface HostDomAnchors {
  sideMenu: HTMLElement;
  sidebarSlot: HTMLElement;
  mainContent: HTMLElement;
}

export const TREE_HOST_ATTR = 'data-n8n-folder-tree-host';
export const VIEW_HOST_ATTR = 'data-n8n-folder-view-host';
export const PORTAL_HOST_ATTR = 'data-n8n-folder-portal-host';
export const FALLBACK_TOAST_ATTR = 'data-n8n-folder-fallback-toast';
export const HIDDEN_ATTR = 'data-n8n-fm-hidden';

export function readCspNonce(): string {
  const meta = document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]');
  if (meta?.nonce) return meta.nonce;
  const current = document.currentScript as HTMLScriptElement | null;
  if (current?.nonce) return current.nonce;
  return '';
}

export function detectHostVersion(): HostVersionInfo {
  let rawRelease = 'unknown';
  let major: number | null = null;
  let minor: number | null = null;
  let patch: number | null = null;
  let restEndpointPrefix = 'rest';

  try {
    const sentryMeta = document.querySelector<HTMLMetaElement>('meta[name="n8n:config:sentry"]');
    if (sentryMeta?.content) {
      const decoded = JSON.parse(atob(sentryMeta.content)) as { release?: string };
      if (decoded.release) {
        rawRelease = decoded.release;
        const m = decoded.release.match(/(\d+)\.(\d+)\.(\d+)/);
        if (m) {
          major = Number(m[1]);
          minor = Number(m[2]);
          patch = Number(m[3]);
        }
      }
    }
  } catch {
    // Keep fallback metadata
  }

  try {
    const restMeta = document.querySelector<HTMLMetaElement>('meta[name="n8n:config:rest-endpoint"]');
    if (restMeta?.content) {
      const decoded = atob(restMeta.content).replace(/^\/+|\/+$/g, '');
      if (decoded) restEndpointPrefix = decoded;
    }
  } catch {
    // Default 'rest'
  }

  return { rawRelease, major, minor, patch, restEndpointPrefix };
}

export function isSidebarBearingPath(pathname: string): boolean {
  const skipPrefixes = ['/signin', '/setup', '/signup', '/forgot-password', '/mfa', '/settings', '/workflows/demo'];
  return !skipPrefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Resolves `#side-menu`, `#sidebar`, and the INNER `#content` slot safely across n8n 2.x and 3.x.
 * Avoids `document.querySelector('#content')`, which returns the OUTER `#content` wrapper in 2.50+/3.x.
 */
export function resolveHostAnchors(): HostDomAnchors | null {
  const sideMenu = document.getElementById('side-menu');
  if (!sideMenu) return null;

  const sidebarSlot = sideMenu.closest<HTMLElement>('#sidebar');
  if (!sidebarSlot || !sidebarSlot.parentElement) return null;

  const mainContent =
    Array.from(sidebarSlot.parentElement.children).find(
      (el): el is HTMLElement => el instanceof HTMLElement && el.id === 'content'
    ) ?? null;
  if (!mainContent) return null;

  return { sideMenu, sidebarSlot, mainContent };
}

export function injectShadowStyles(shadowRoot: ShadowRoot, cssText: string, nonce: string): void {
  try {
    if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in shadowRoot) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(cssText);
      shadowRoot.adoptedStyleSheets = [sheet];
      return;
    }
  } catch {
    // Fallback to nonce-stamped <style>
  }
  const style = document.createElement('style');
  if (nonce) style.nonce = nonce;
  style.textContent = cssText;
  shadowRoot.appendChild(style);
}

export function restoreNativeMainContent(mainContent?: HTMLElement | null): void {
  const scope = mainContent ?? document;
  scope.querySelectorAll<HTMLElement>(`[${HIDDEN_ATTR}]`).forEach((el) => {
    el.removeAttribute(HIDDEN_ATTR);
  });
}

export class GracefulFallbackController {
  private triggered = false;
  private cleanups: Array<() => void> = [];

  constructor(private readonly versionInfo: HostVersionInfo, private readonly nonce: string) {}

  isTriggered(): boolean {
    return this.triggered;
  }

  registerCleanup(fn: () => void): void {
    this.cleanups.push(fn);
  }

  trigger(reason: string): void {
    if (this.triggered) return;
    this.triggered = true;

    console.warn(`[n8n-manager-folder] Graceful Fallback activated (${this.versionInfo.rawRelease}):`, reason);

    restoreNativeMainContent();

    for (const cleanup of this.cleanups) {
      try {
        cleanup();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.cleanups = [];

    document
      .querySelectorAll(`[${TREE_HOST_ATTR}], [${VIEW_HOST_ATTR}], [${PORTAL_HOST_ATTR}]`)
      .forEach((node) => node.remove());

    this.showOncePerVersionToast(reason);
  }

  private showOncePerVersionToast(reason: string): void {
    const versionKey = this.versionInfo.rawRelease || 'unknown';
    const prefs = loadPrefs();
    if (prefs.dismissedFallbackVersions.includes(versionKey)) {
      return;
    }

    document.querySelectorAll(`[${FALLBACK_TOAST_ATTR}]`).forEach((n) => n.remove());
    if (!document.body) return;

    const host = document.createElement('div');
    host.setAttribute(FALLBACK_TOAST_ATTR, 'true');
    const shadow = host.attachShadow({ mode: 'open' });

    const css = `
      .toast {
        position: fixed;
        right: 16px;
        bottom: 16px;
        z-index: 99999;
        max-width: 340px;
        padding: 10px 12px;
        border-radius: 8px;
        background: var(--background--surface, var(--color--background--light-3, #1f2937));
        color: var(--text-color, var(--color--text, #f9fafb));
        border: 1px solid var(--border-color, rgba(148, 163, 184, 0.35));
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
        font-family: var(--font-family, system-ui, -apple-system, sans-serif);
        font-size: 12px;
        line-height: 1.45;
        display: flex;
        align-items: flex-start;
        gap: 10px;
      }
      .title { font-weight: 600; margin-bottom: 2px; }
      .sub { opacity: 0.85; word-break: break-word; }
      button {
        border: none;
        background: transparent;
        color: inherit;
        cursor: pointer;
        font-size: 14px;
        line-height: 1;
        padding: 2px 4px;
        opacity: 0.75;
      }
      button:hover { opacity: 1; }
    `;
    injectShadowStyles(shadow, css, this.nonce);

    const wrap = document.createElement('div');
    wrap.className = 'toast';

    const body = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'title';
    title.textContent = 'Folder Manager paused (Safe Fallback)';
    const sub = document.createElement('div');
    sub.className = 'sub';
    sub.textContent = `Disabled cleanly on ${versionKey} (${reason}). Native n8n UI is unaffected.`;
    body.appendChild(title);
    body.appendChild(sub);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Dismiss notice');
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => {
      const latest = loadPrefs();
      if (!latest.dismissedFallbackVersions.includes(versionKey)) {
        savePrefs({
          ...latest,
          dismissedFallbackVersions: [...latest.dismissedFallbackVersions, versionKey],
        });
      }
      host.remove();
    });

    wrap.appendChild(body);
    wrap.appendChild(closeBtn);
    shadow.appendChild(wrap);
    document.body.appendChild(host);
  }
}

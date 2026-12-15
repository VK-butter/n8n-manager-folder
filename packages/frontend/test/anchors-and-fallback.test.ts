// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  detectHostVersion,
  FALLBACK_TOAST_ATTR,
  GracefulFallbackController,
  HIDDEN_ATTR,
  PORTAL_HOST_ATTR,
  resolveHostAnchors,
  restoreNativeMainContent,
  TREE_HOST_ATTR,
  VIEW_HOST_ATTR,
} from '../src/host/version-and-anchors.js';

describe('Dual-#content anchor resolution & Graceful Fallback', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    const store = new Map<string, string>();
    const memoryStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (k: string) => store.get(k) ?? null,
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      removeItem: (k: string) => {
        store.delete(k);
      },
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
    };
    Object.defineProperty(window, 'localStorage', { value: memoryStorage, configurable: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves the INNER #content element instead of the outer #content wrapper in n8n 2.50+/3.x DOM', () => {
    const sentryB64 = btoa(JSON.stringify({ release: 'n8n@3.5.6' }));
    const restB64 = btoa('rest');
    document.head.innerHTML = `
      <meta name="n8n:config:sentry" content="${sentryB64}">
      <meta name="n8n:config:rest-endpoint" content="${restB64}">
    `;

    document.body.innerHTML = `
      <div id="n8n-app" class="app-grid">
        <main id="content" data-role="outer-content">
          <div class="outer-wrapper">
            <div class="app-grid">
              <aside id="sidebar">
                <div id="side-menu">
                  <a data-test-id="project-home-menu-item">Overview</a>
                </div>
              </aside>
              <main id="content" data-role="inner-content">
                <div class="native-workflows-list" ${HIDDEN_ATTR}="true">Native list</div>
              </main>
            </div>
          </div>
        </main>
      </div>
    `;

    const version = detectHostVersion();
    expect(version).toMatchObject({
      rawRelease: 'n8n@3.5.6',
      major: 3,
      minor: 5,
      patch: 6,
      restEndpointPrefix: 'rest',
    });

    const anchors = resolveHostAnchors();
    expect(anchors).not.toBeNull();
    expect(anchors!.mainContent.getAttribute('data-role')).toBe('inner-content');
    expect(document.querySelector('#content')?.getAttribute('data-role')).toBe('outer-content');

    restoreNativeMainContent(anchors!.mainContent);
    expect(document.querySelector(`[${HIDDEN_ATTR}]`)).toBeNull();
  });

  it('strips hidden markers, detaches plugin hosts, and shows once-per-version dismissible toast on fallback', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sentryB64 = btoa(JSON.stringify({ release: 'n8n@4.0.0' }));
    document.head.innerHTML = `<meta name="n8n:config:sentry" content="${sentryB64}">`;
    document.body.innerHTML = `
      <div ${TREE_HOST_ATTR}="true"></div>
      <div ${VIEW_HOST_ATTR}="true"></div>
      <div ${PORTAL_HOST_ATTR}="true"></div>
      <div id="native" ${HIDDEN_ATTR}="true">Native UI</div>
    `;

    const version = detectHostVersion();
    const cleanupSpy = vi.fn();
    const ctrl1 = new GracefulFallbackController(version, '');
    ctrl1.registerCleanup(cleanupSpy);
    ctrl1.trigger('missing #side-menu');

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelector(`[${HIDDEN_ATTR}]`)).toBeNull();
    expect(document.querySelector(`[${TREE_HOST_ATTR}]`)).toBeNull();
    expect(document.querySelector(`[${VIEW_HOST_ATTR}]`)).toBeNull();
    expect(document.querySelector(`[${PORTAL_HOST_ATTR}]`)).toBeNull();

    const toastHost = document.querySelector(`[${FALLBACK_TOAST_ATTR}]`);
    expect(toastHost).not.toBeNull();
    const dismissBtn = toastHost!.shadowRoot!.querySelector('button')!;
    dismissBtn.click();
    expect(document.querySelector(`[${FALLBACK_TOAST_ATTR}]`)).toBeNull();

    // Subsequent fallback on the same n8n version stays dismissed
    const ctrl2 = new GracefulFallbackController(version, '');
    ctrl2.trigger('missing #side-menu');
    expect(document.querySelector(`[${FALLBACK_TOAST_ATTR}]`)).toBeNull();
  });
});

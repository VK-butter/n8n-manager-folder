// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  detectHostVersion,
  FALLBACK_TOAST_ATTR,
  GracefulFallbackController,
  isAuthenticatedAppPath,
  MASCOT_HOST_ATTR,
  PORTAL_HOST_ATTR,
} from '../src/host/version-and-anchors.js';

describe('Host version detection, route filtering & Graceful Fallback', () => {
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

  it('parses host release metadata and distinguishes authenticated vs auth paths', () => {
    const sentryB64 = btoa(JSON.stringify({ release: 'n8n@3.5.6' }));
    const restB64 = btoa('rest');
    document.head.innerHTML = `
      <meta name="n8n:config:sentry" content="${sentryB64}">
      <meta name="n8n:config:rest-endpoint" content="${restB64}">
    `;

    const version = detectHostVersion();
    expect(version).toMatchObject({
      rawRelease: 'n8n@3.5.6',
      major: 3,
      minor: 5,
      patch: 6,
      restEndpointPrefix: 'rest',
    });

    expect(isAuthenticatedAppPath('/home/workflows')).toBe(true);
    expect(isAuthenticatedAppPath('/workflow/abc123')).toBe(true);
    expect(isAuthenticatedAppPath('/signin')).toBe(false);
    expect(isAuthenticatedAppPath('/setup')).toBe(false);
  });

  it('detaches portal and mascot hosts and shows once-per-version dismissible toast on fallback', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sentryB64 = btoa(JSON.stringify({ release: 'n8n@4.0.0' }));
    document.head.innerHTML = `<meta name="n8n:config:sentry" content="${sentryB64}">`;
    document.body.innerHTML = `
      <div ${PORTAL_HOST_ATTR}="true"></div>
      <div ${MASCOT_HOST_ATTR}="true"></div>
    `;

    const version = detectHostVersion();
    const cleanupSpy = vi.fn();
    const ctrl1 = new GracefulFallbackController(version, '');
    ctrl1.registerCleanup(cleanupSpy);
    ctrl1.trigger('simulated-fallback');

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelector(`[${PORTAL_HOST_ATTR}]`)).toBeNull();
    expect(document.querySelector(`[${MASCOT_HOST_ATTR}]`)).toBeNull();

    const toastHost = document.querySelector(`[${FALLBACK_TOAST_ATTR}]`);
    expect(toastHost).not.toBeNull();
    const dismissBtn = toastHost!.shadowRoot!.querySelector('button')!;
    dismissBtn.click();
    expect(document.querySelector(`[${FALLBACK_TOAST_ATTR}]`)).toBeNull();

    // Subsequent fallback on the same n8n version stays dismissed
    const ctrl2 = new GracefulFallbackController(version, '');
    ctrl2.trigger('simulated-fallback');
    expect(document.querySelector(`[${FALLBACK_TOAST_ATTR}]`)).toBeNull();
  });
});

import { useEffect } from 'preact/hooks';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MoonIcon,
  SunIcon,
  TerminalIcon,
} from './Icons.js';

export type VariantKey = 'A' | 'B' | 'C' | 'I' | 'J' | 'K' | 'L' | 'M' | 'N' | 'O';

export interface VariantMeta {
  key: VariantKey;
  label: string;
}

interface PrototypeSwitcherProps {
  variants: VariantMeta[];
  current: VariantKey;
  onSelect: (next: VariantKey) => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  asciiEnabled: boolean;
  onToggleAscii: () => void;
  /** J, K, L: all four tabs, or the two that ship first */
  twoTabs?: boolean;
  onToggleTabs?: () => void;
}

export function PrototypeSwitcher({
  variants,
  current,
  onSelect,
  theme,
  onToggleTheme,
  asciiEnabled,
  onToggleAscii,
  twoTabs,
  onToggleTabs,
}: PrototypeSwitcherProps) {
  if (import.meta.env.PROD) return null;

  const currentIdx = Math.max(
    0,
    variants.findIndex((v) => v.key === current)
  );
  const activeMeta = variants[currentIdx] ?? variants[0];

  const step = (delta: -1 | 1) => {
    const nextIdx = (currentIdx + delta + variants.length) % variants.length;
    onSelect(variants[nextIdx].key);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        step(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        step(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentIdx, variants]);

  return (
    <div class="proto-switcher" role="region" aria-label="Prototype Variant Switcher">
      <button
        type="button"
        class="proto-sw-btn"
        title="Previous variant (←)"
        onClick={() => step(-1)}
      >
        <ChevronLeftIcon size={14} />
      </button>

      <div class="proto-sw-label">
        <span class="proto-sw-key">{activeMeta.key}</span>
        <span>{activeMeta.label}</span>
      </div>

      <button
        type="button"
        class="proto-sw-btn"
        title="Next variant (→)"
        onClick={() => step(1)}
      >
        <ChevronRightIcon size={14} />
      </button>

      <span class="proto-sw-sep" />

      {onToggleTabs && (
        <button type="button" class="proto-sw-chip" title="Show all four tabs, or only the two that ship first" onClick={onToggleTabs}>
          {twoTabs ? '2 tabs (first release)' : '4 tabs (final)'}
        </button>
      )}

      <button
        type="button"
        class={`proto-sw-chip ${asciiEnabled ? 'is-on' : ''}`}
        title="Toggle Interactive ASCII Background"
        onClick={onToggleAscii}
      >
        <TerminalIcon size={13} />
        <span>ASCII {asciiEnabled ? 'On' : 'Off'}</span>
      </button>

      <button
        type="button"
        class="proto-sw-chip"
        title="Switch Dark / Light n8n Theme"
        onClick={onToggleTheme}
      >
        {theme === 'dark' ? <SunIcon size={13} /> : <MoonIcon size={13} />}
        <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
      </button>
    </div>
  );
}

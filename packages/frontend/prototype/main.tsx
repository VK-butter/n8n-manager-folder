// PROTOTYPE: Three radically different layouts for Actopus Command Hub inside n8n's #content slot, switchable via ?variant=A|B|C.
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import {
  INITIAL_DASHBOARD_LINKS,
  INITIAL_TRIGGERS,
  type DashboardCategory,
  type ProtoDashboardLink,
  type ProtoTriggerEntry,
} from './mock-data.js';
import { N8nShellFrame } from './N8nShellFrame.js';
import { PrototypeSwitcher, type VariantKey, type VariantMeta } from './PrototypeSwitcher.js';
import { VariantA } from './VariantA.js';
import { VariantB } from './VariantB.js';
import { VariantC } from './VariantC.js';
import './prototype.css';

const VARIANTS: VariantMeta[] = [
  { key: 'A', label: '3-Tab Command Hub' },
  { key: 'B', label: '24h Swimlane & Inspector' },
  { key: 'C', label: '7×24 Ops Matrix & Dock' },
];

function readVariantFromUrl(): VariantKey {
  const raw = new URLSearchParams(window.location.search).get('variant')?.toUpperCase();
  if (raw === 'B' || raw === 'C') return raw;
  return 'A';
}

function readThemeFromUrl(): 'dark' | 'light' {
  const raw = new URLSearchParams(window.location.search).get('theme')?.toLowerCase();
  return raw === 'light' ? 'light' : 'dark';
}

function PrototypeApp() {
  const [variant, setVariant] = useState<VariantKey>(() => readVariantFromUrl());
  const [theme, setTheme] = useState<'dark' | 'light'>(() => readThemeFromUrl());
  const [asciiEnabled, setAsciiEnabled] = useState(true);
  const [triggers, setTriggers] = useState<ProtoTriggerEntry[]>(INITIAL_TRIGGERS);
  const [dashboards, setDashboards] = useState<ProtoDashboardLink[]>(INITIAL_DASHBOARD_LINKS);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const selectVariant = (next: VariantKey) => {
    setVariant(next);
    const url = new URL(window.location.href);
    url.searchParams.set('variant', next);
    window.history.replaceState({}, '', url.toString());
  };

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    const url = new URL(window.location.href);
    url.searchParams.set('theme', next);
    window.history.replaceState({}, '', url.toString());
  };

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 2200);
  };

  const toggleActive = (id: string) => {
    setTriggers((prev) =>
      prev.map((t) => (t.id === id ? { ...t, active: !t.active } : t))
    );
  };

  const togglePinDashboard = (id: string) => {
    setDashboards((prev) =>
      prev.map((d) => (d.id === id ? { ...d, pinned: !d.pinned } : d))
    );
  };

  const addDashboard = (input: {
    title: string;
    url: string;
    category: DashboardCategory;
    description: string;
  }) => {
    setDashboards((prev) => [
      {
        id: `dash-${Date.now()}`,
        title: input.title,
        url: input.url,
        category: input.category,
        description: input.description,
        pinned: true,
      },
      ...prev,
    ]);
    notify(`Added "${input.title}" (in-memory prototype)`);
  };

  const deleteDashboard = (id: string) => {
    setDashboards((prev) => prev.filter((d) => d.id !== id));
    notify('Removed dashboard link');
  };

  const sharedProps = {
    triggers,
    dashboards,
    theme,
    asciiEnabled,
    onToggleActive: toggleActive,
    onTogglePinDashboard: togglePinDashboard,
    onAddDashboard: addDashboard,
    onDeleteDashboard: deleteDashboard,
    onNotify: notify,
  };

  return (
    <>
      <N8nShellFrame>
        {variant === 'A' && <VariantA {...sharedProps} />}
        {variant === 'B' && <VariantB {...sharedProps} />}
        {variant === 'C' && <VariantC {...sharedProps} />}
      </N8nShellFrame>

      {toast && <div class="proto-toast">{toast}</div>}

      <PrototypeSwitcher
        variants={VARIANTS}
        current={variant}
        onSelect={selectVariant}
        theme={theme}
        onToggleTheme={toggleTheme}
        asciiEnabled={asciiEnabled}
        onToggleAscii={() => setAsciiEnabled((v) => !v)}
      />
    </>
  );
}

render(<PrototypeApp />, document.getElementById('root')!);

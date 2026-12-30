// PROTOTYPE: Three radically different layouts for Actopus Command Hub inside n8n's #content slot, switchable via ?variant=A|B|C.
import { render } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';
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
import { FolderTabs } from './FolderTabs.js';
import { DashboardRound } from './DashboardRound.js';
import { VariantI } from './VariantI.js';
import './prototype.css';

// A-C were the first round, kept for comparison. D-H were rejected and removed.
const VARIANTS: VariantMeta[] = [
  // Fourth round: how adding, picking and editing a Dashboard card looks. The poster look and the frame (L) are decided.
  { key: 'M', label: 'Side drawer' },
  { key: 'N', label: 'On the card' },
  { key: 'O', label: 'Full list' },
  // Third round: how the stacked folder tabs of the single Command Hub window look (ADR-0007).
  { key: 'J', label: 'One folder, tabs on its edge' },
  { key: 'K', label: 'Stack of folders' },
  { key: 'L', label: 'Panel on the desk, folders beside it' },
  // Agreed with the user: C's week grid first, B's lanes on click, ASCII in the free hours, one calm accent.
  { key: 'I', label: 'Week grid' },
  { key: 'A', label: '3-Tab Command Hub' },
  { key: 'B', label: '24h Swimlane & Inspector' },
  { key: 'C', label: '7×24 Ops Matrix & Dock' },
];

function readVariantFromUrl(): VariantKey {
  const raw = new URLSearchParams(window.location.search).get('variant')?.toUpperCase();
  return VARIANTS.find((v) => v.key === raw)?.key ?? 'M';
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
  const [twoTabs, setTwoTabs] = useState(() => new URLSearchParams(window.location.search).get('tabs') === '2');
  const [toast, setToast] = useState<string | null>(null);

  // Layout effect: the ASCII canvas reads theme colours in its own effect, so the attribute must be set first.
  useLayoutEffect(() => {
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

  const toggleTabs = () => {
    setTwoTabs(!twoTabs);
    const url = new URL(window.location.href);
    url.searchParams.set('tabs', twoTabs ? '4' : '2');
    window.history.replaceState({}, '', url.toString());
  };

  const isCardRound = variant === 'M' || variant === 'N' || variant === 'O';
  const isFolderRound = variant === 'J' || variant === 'K' || variant === 'L';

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
      <N8nShellFrame plain={variant === 'I' || isFolderRound || isCardRound} noEntry={isFolderRound || isCardRound}>
        {variant === 'A' && <VariantA {...sharedProps} />}
        {variant === 'B' && <VariantB {...sharedProps} />}
        {variant === 'C' && <VariantC {...sharedProps} />}
        {variant === 'I' && <VariantI {...sharedProps} />}
      </N8nShellFrame>

      {/* Outside the shell, as in n8n. Not keyed by variant, so that tab, scope and search survive a switch. */}
      {isFolderRound && <FolderTabs {...sharedProps} look={variant} twoTabs={twoTabs} />}

      {isCardRound && <DashboardRound look={variant} onNotify={notify} />}

      {toast && <div class="proto-toast">{toast}</div>}

      <PrototypeSwitcher
        variants={isCardRound ? VARIANTS.slice(0, 3) : VARIANTS}
        current={variant}
        onSelect={selectVariant}
        theme={theme}
        onToggleTheme={toggleTheme}
        asciiEnabled={asciiEnabled}
        onToggleAscii={() => setAsciiEnabled((v) => !v)}
        twoTabs={twoTabs}
        onToggleTabs={isFolderRound ? toggleTabs : undefined}
      />
    </>
  );
}

render(<PrototypeApp />, document.getElementById('root')!);

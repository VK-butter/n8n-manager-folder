// PROTOTYPE round 3. Question: what do the stacked folder tabs of the single Command Hub window look like?
// J: one folder holds the panel and the page, tabs on its top edge.
// K: every page is a whole folder, the others stay visible behind it and the clicked one comes to the front.
// L: the Folder Panel lies on the desk, only the pages are folders; search shares the row with the tabs.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { ActivityIcon, ActopusMark, CheckIcon, ChevronRightIcon, ClockIcon, FolderIcon, PinIcon, SearchIcon, WebhookIcon, XIcon, ZapIcon } from './Icons.js';
import { JOBS } from './mock-data-i.js';
import { Dashboards, Endpoints, Schedules, Switch, folderClass } from './VariantI.js';
import type { VariantSharedProps } from './VariantA.js';
import './folder-tabs.css';

type Look = 'J' | 'K' | 'L';
type Tab = 'workflow' | 'schedule' | 'endpoints' | 'dashboard';
type Scope = { id: string; name: string; folder: string; only?: 'on' | 'off' };

const TABS: { id: Tab; label: string; icon: typeof ZapIcon; search: string }[] = [
  { id: 'workflow', label: 'Workflow', icon: ZapIcon, search: 'Search workflows' },
  { id: 'schedule', label: 'Schedule', icon: ClockIcon, search: 'Search schedules' },
  { id: 'endpoints', label: 'Form & Webhook', icon: WebhookIcon, search: 'Search forms and webhooks' },
  { id: 'dashboard', label: 'Dashboard', icon: ActivityIcon, search: 'Search dashboards' },
];

const ALL: Scope = { id: 'all', name: 'All workflows', folder: '' };
const folder = (name: string, ...inside: string[]): Scope => ({ id: name, name, folder: [name, ...inside].join('|') });
const TREE: { scope: Scope; children?: Scope[] }[] = [
  { scope: folder('Finance Ops') },
  { scope: folder('Operations', 'Infrastructure', 'Branch Ops'), children: [folder('Infrastructure'), folder('Branch Ops')] },
  { scope: folder('Customer Intake') },
  { scope: folder('Growth') },
  { scope: folder('People') },
];
const SMART: Scope[] = [
  { id: 'published', name: 'Published', folder: '', only: 'on' },
  { id: 'drafts', name: 'Drafts', folder: '', only: 'off' },
];

const isIn = (scope: Scope, job: (typeof JOBS)[number]) =>
  (!scope.folder || scope.folder.split('|').includes(job.folder)) && (!scope.only || job.active === (scope.only === 'on'));

function FolderPanel({ scope, onPick }: { scope: Scope; onPick: (s: Scope) => void }) {
  const [open, setOpen] = useState(true);
  const row = (s: Scope, opts: { icon?: 'pin' | 'smart'; child?: boolean; parent?: boolean } = {}) => (
    <div class={`ft-row ${opts.child ? 'is-child' : ''} ${scope.id === s.id ? 'is-picked' : ''}`}>
      {opts.parent ? (
        <button type="button" class="ft-twist" aria-expanded={open} aria-label={`Subfolders of ${s.name}`} onClick={() => setOpen(!open)}>
          <ChevronRightIcon size={12} />
        </button>
      ) : (
        <span class="ft-twist" />
      )}
      <button type="button" class="ft-pick" aria-current={scope.id === s.id ? 'true' : undefined} onClick={() => onPick(s)}>
        {opts.icon === 'pin' ? <PinIcon size={13} filled /> : opts.icon === 'smart' ? <CheckIcon size={13} /> : <FolderIcon size={14} />}
        <span>{s.name}</span>
        <small>{JOBS.filter((j) => isIn(s, j)).length}</small>
      </button>
    </div>
  );
  return (
    <nav class="ft-nav" aria-label="Folders">
      <div class="ft-brand">
        <ActopusMark size={18} />
        <strong>Actopus</strong>
      </div>
      {row(ALL)}
      <h3>Pinned</h3>
      {row({ ...folder('Finance Ops'), id: 'pin-finance' }, { icon: 'pin' })}
      <h3>Managed folders</h3>
      {TREE.map(({ scope: s, children }) => (
        <div key={s.id}>
          {row(s, { parent: Boolean(children) })}
          {open && children?.map((c) => row(c, { child: true }))}
        </div>
      ))}
      <h3>Smart groups</h3>
      {SMART.map((s) => row(s, { icon: 'smart' }))}
    </nav>
  );
}

function Workflows({ scope, search, onNotify }: { scope: Scope; search: string; onNotify: (m: string) => void }) {
  const [off, setOff] = useState(() => new Set(JOBS.filter((j) => !j.active).map((j) => j.id)));
  const rows = JOBS.filter((j) => isIn(scope, j) && j.name.toLowerCase().includes(search));
  if (!rows.length) return <p class="vi-empty vi-none">No workflow matches. Try another name or choose all workflows.</p>;
  return (
    <table class="ft-table">
      <thead>
        <tr><th>Name</th><th>Folder</th><th>Updated</th><th>Published</th><th /></tr>
      </thead>
      <tbody>
        {rows.map((j, i) => (
          <tr key={j.id}>
            <td><strong>{j.name}</strong></td>
            <td><span class="ft-in"><i class={`vi-dot ${folderClass(j.folder)}`} />{j.folder}</span></td>
            <td>{(i % 27) + 1} days ago</td>
            <td>
              <Switch on={!off.has(j.id)} name={j.name} onClick={() => setOff((s) => { const n = new Set(s); if (!n.delete(j.id)) n.add(j.id); return n; })} />
            </td>
            <td><button type="button" class="vi-btn" aria-label={`Open ${j.name}`} onClick={() => onNotify(`Open workflow: ${j.name}`)}>Open</button></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function FolderTabs({ look, twoTabs, ...props }: VariantSharedProps & { look: Look; twoTabs: boolean }) {
  const tabs = useMemo(() => (twoTabs ? TABS.slice(0, 2) : TABS), [twoTabs]);
  const [isOpen, setIsOpen] = useState(true);
  const [order, setOrder] = useState<Tab[]>(() => {
    const first = TABS.find((t) => `#${t.id}` === window.location.hash)?.id ?? 'workflow';
    return [first, ...TABS.map((t) => t.id).filter((t) => t !== first)];
  }); // front to back
  const [scope, setScope] = useState(ALL);
  const [queries, setQueries] = useState<Partial<Record<Tab, string>>>({});

  const shownOrder = order.filter((id) => tabs.some((t) => t.id === id));
  const tab = shownOrder[0]!;
  const meta = TABS.find((t) => t.id === tab)!;
  const query = queries[tab] ?? '';
  const search = query.trim().toLowerCase();
  const bringToFront = (id: Tab) => setOrder((o) => [id, ...o.filter((t) => t !== id)]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return setIsOpen(false);
      const target = e.altKey && !e.ctrlKey && !e.metaKey && ({ KeyA: 'workflow', KeyS: 'schedule' } as const)[e.code as 'KeyA' | 'KeyS'];
      if (!target) return;
      e.preventDefault();
      if (isOpen && tab === target) return setIsOpen(false);
      bringToFront(target);
      setIsOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, tab]);

  const onTabKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation(); // the prototype switcher listens for left/right on window
    const next = tabs[(tabs.findIndex((t) => t.id === tab) + step + tabs.length) % tabs.length]!.id;
    bringToFront(next);
    document.getElementById(`ft-tab-${next}`)?.focus();
  };

  if (!isOpen) {
    return (
      <button type="button" class="ft-mascot" aria-label="Open the Command Hub" title="Workflow: Alt+A, Schedule: Alt+S" onClick={() => { bringToFront('workflow'); setIsOpen(true); }}>
        <ActopusMark size={40} />
      </button>
    );
  }

  const tools = (
    <div class="ft-tools">
      <label class="vi-search">
        <SearchIcon size={15} />
        <input type="search" placeholder={meta.search} aria-label={meta.search} value={query} onInput={(e) => setQueries((q) => ({ ...q, [tab]: e.currentTarget.value }))} />
      </label>
      <button type="button" class="ft-close" aria-label="Close" title="Close (Esc)" onClick={() => setIsOpen(false)}><XIcon size={16} /></button>
    </div>
  );
  const heading = (
    <h1 class="ft-scope">
      {scope.name}
      {scope.id !== 'all' && (
        <button type="button" onClick={() => setScope(ALL)} title="Show all workflows">
          <XIcon size={12} /> Clear
        </button>
      )}
    </h1>
  );
  const panel = <FolderPanel scope={scope} onPick={setScope} />;
  const page = (
    <div class="ft-page" id="ft-page" role="tabpanel" aria-labelledby={`ft-tab-${tab}`}>
      <div class="ft-head">{heading}{look !== 'L' && tools}</div>
      <div class="ft-scroll">
        {tab === 'workflow' && <Workflows scope={scope} search={search} onNotify={props.onNotify} />}
        {tab === 'schedule' && <Schedules search={search} folder={scope.folder} only={scope.only} theme={props.theme} ascii={props.asciiEnabled} onNotify={props.onNotify} />}
        {tab === 'endpoints' && <Endpoints triggers={props.triggers} search={search} folder={scope.folder} only={scope.only} onNotify={props.onNotify} />}
        {tab === 'dashboard' && <Dashboards {...props} search={search} folder={scope.folder} />}
      </div>
    </div>
  );

  return (
    <div class="ft-backdrop" onClick={() => setIsOpen(false)}>
      <div
        class={`vi-root ft-window ft-${look}`}
        role="dialog"
        aria-modal="true"
        aria-label="Command Hub"
        style={{ '--behind': shownOrder.length - 1 }}
        onClick={(e) => e.stopPropagation()}
      >
        {look === 'L' && panel}
        <div class="ft-stack">
          {look === 'K' && shownOrder.slice(1).map((id, i) => <div key={id} class="ft-sheet" style={{ '--depth': i + 1, zIndex: 8 - i * 2 }} />)}
          <div class="ft-tabs" role="tablist" aria-label="Pages" onKeyDown={onTabKey}>
            {tabs.map((t, i) => {
              const depth = shownOrder.indexOf(t.id);
              // J and L: tabs left and right of the picked one go down away from it, like cards in a box
              const z = look === 'K' ? 10 - depth * 2 : t.id === tab ? 10 : 9 - Math.abs(i - tabs.findIndex((x) => x.id === tab));
              return (
                <button
                  key={t.id}
                  id={`ft-tab-${t.id}`}
                  type="button"
                  role="tab"
                  class="ft-tab"
                  aria-selected={t.id === tab}
                  aria-controls="ft-page"
                  tabIndex={t.id === tab ? 0 : -1}
                  style={{ '--depth': depth, zIndex: z }}
                  onClick={() => bringToFront(t.id)}
                >
                  <t.icon size={15} />
                  {t.label}
                </button>
              );
            })}
          </div>
          {look === 'L' && tools}
          <div class="ft-body">
            {look !== 'L' && panel}
            {page}
          </div>
        </div>
      </div>
    </div>
  );
}

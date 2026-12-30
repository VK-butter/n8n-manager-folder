// PROTOTYPE round 4. Question: how do adding, picking and editing a Dashboard card look?
// M: a drawer beside the cards. N: the poster opens in the grid. O: a page with every form and webhook, one click each.
// Decided before and the same in all three: the poster cards (variant I) and the frame of the window (variant L).
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { draftOf, newDraft, useHub, visible, type Card, type Draft, type Hub, type Scope } from './cards-model.js';
import { ActivityIcon, ActopusMark, CheckIcon, ClockIcon, FolderIcon, SearchIcon, TrashIcon, WebhookIcon, XIcon, ZapIcon } from './Icons.js';
import { VariantM } from './VariantM.js';
import { VariantN } from './VariantN.js';
import { VariantO } from './VariantO.js';
import './variant-i.css';
import './folder-tabs.css';
import './cards.css';

export type View = { at: 'cards' } | { at: 'trash' } | { at: 'form'; draft: Draft };
export interface PageProps {
  hub: Hub;
  shown: Card[];
  scope: Scope;
  view: View;
  setView: (view: View) => void;
  empty: ComponentChildren;
}

const folder = (name: string, ...inside: string[]): Scope => ({ id: name, name, folder: [name, ...inside].join('|') });
const ALL: Scope = { id: 'all', name: 'All folders', folder: '' };
const UNASSIGNED: Scope = { id: 'unassigned', name: 'Unassigned', folder: '' };
const FOLDERS: [Scope, child?: boolean][] = [
  [folder('Finance Ops')], [folder('Operations', 'Infrastructure', 'Branch Ops')], [folder('Infrastructure'), true], [folder('Branch Ops'), true],
  [folder('Customer Intake')], [folder('Growth')], [folder('People')],
];
const SMART: Scope[] = [{ id: 'published', name: 'Published', folder: '', only: 'on' }, { id: 'drafts', name: 'Drafts', folder: '', only: 'off' }];
const TABS = [['Workflow', ZapIcon], ['Schedule', ClockIcon], ['Form & Webhook', WebhookIcon], ['Dashboard', ActivityIcon]] as const;

export function DashboardRound({ look, onNotify }: { look: 'M' | 'N' | 'O'; onNotify: (msg: string) => void }) {
  const hub = useHub(onNotify);
  const [scope, setScope] = useState(ALL);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>({ at: 'cards' });
  const [isEmpty, setIsEmpty] = useState(false);
  const [guide, setGuide] = useState(true);
  const { shown, leftOut } = visible(hub, scope, query.trim().toLowerCase());

  const go = (next: View, where = ALL) => { setQuery(''); setScope(where); setView(next); };
  const edit = (id: string) => {
    const card = hub.cards.find((c) => c.id === id);
    if (card) go({ at: 'form', draft: draftOf(hub, card) });
    else onNotify('That card was deleted. Reload the page to start again.');
  };
  const typed = (url: string, name = '') => go({ at: 'form', draft: { ...newDraft(ALL, url), name } });

  // For the user, so in Thai. Everything else is the interface under review.
  const STORIES: [string, () => void][] = [
    ['เพิ่มการ์ดหน้าสรุปยอดขายจาก Webhook', () => go({ at: 'form', draft: newDraft(ALL) })],
    ['พิมพ์ URL ที่เป็นของ workflow เรา', () => typed('https://n8n.example.com/webhook/sales-summary', 'Sales')],
    ['พิมพ์ URL ที่มีรหัสติดมา', () => typed('https://courier.example.com/track?token=abc123', 'Courier tracking')],
    ['พิมพ์ URL ที่มีการ์ดอยู่แล้ว', () => typed('https://grafana.example.com', 'Grafana for Finance')],
    ['แก้การ์ดที่พิมพ์เอง', () => edit('c1')],
    ['แก้การ์ดที่ผูกกับ workflow', () => edit('c3')],
    ['การ์ดที่ workflow ถูกลบ', () => edit('c8')],
    ['ถังขยะ', () => go({ at: 'trash' })],
    ['โฟลเดอร์ที่ไม่มีการ์ด', () => go({ at: 'cards' }, FOLDERS[4]![0])],
    ['Smart Group', () => go({ at: 'cards' }, SMART[0])],
  ];

  const empty = shown.length > 0 ? null : (
    <p class="vi-empty vi-none">
      {hub.cards.length === 0 ? 'No dashboards yet. Add the first page your team opens next to n8n.'
        : query ? 'No dashboard matches. Try another name or choose all folders.'
          : scope.only ? `No card of a workflow in ${scope.name}.` : `No dashboards in ${scope.name}. A card you add now goes here.`}
    </p>
  );
  const page: PageProps = { hub, shown, scope, view, setView, empty };
  const row = (s: Scope, icon: ComponentChildren, child?: boolean) => (
    <div key={s.id} class={`ft-row ${child ? 'is-child' : ''} ${scope.id === s.id ? 'is-picked' : ''}`}>
      <span class="ft-twist" />
      <button type="button" class="ft-pick" aria-current={scope.id === s.id ? 'true' : undefined} onClick={() => { setScope(s); setView({ at: 'cards' }); }}>{icon}<span>{s.name}</span></button>
    </div>
  );

  return (
    <div class="ft-backdrop">
      <div class={`vi-root ft-window ft-L dc-window ${guide ? 'has-guide' : ''}`} role="dialog" aria-label="Command Hub">
        <nav class="ft-nav dc-nav" aria-label="Folders">
          <div class="ft-brand"><ActopusMark size={18} /><strong>Actopus</strong></div>
          {row(ALL, <FolderIcon size={14} />)}
          {row(UNASSIGNED, <FolderIcon size={14} />)}
          <h3>Managed folders</h3>
          {FOLDERS.map(([s, child]) => row(s, <FolderIcon size={14} />, child))}
          <h3>Smart groups</h3>
          {SMART.map((s) => row(s, <CheckIcon size={13} />))}
          <div class="ft-row dc-nav-trash">
            <span class="ft-twist" />
            <button type="button" class="ft-pick" onClick={() => (look !== 'N' ? setView({ at: 'trash' }) : onNotify('Here this Trash holds only folders. Cards have their own on the Dashboard tab.'))}>
              <TrashIcon size={14} /><span>Trash</span><small>{look !== 'N' ? hub.trash.length + 1 : 1}</small>
            </button>
          </div>
        </nav>
        <div class="ft-stack">
          <div class="ft-tabs" role="tablist" aria-label="Pages">
            {TABS.map(([label, Icon], i) => (
              <button key={label} type="button" role="tab" class="ft-tab" aria-selected={i === 3} style={{ zIndex: i === 3 ? 10 : 6 + i }} onClick={() => i < 3 && onNotify(`${label} is not part of this round`)}><Icon size={15} />{label}</button>
            ))}
          </div>
          <div class="ft-tools">
            <label class="vi-search"><SearchIcon size={15} /><input type="search" placeholder="Search dashboards" aria-label="Search dashboards" value={query} onInput={(e) => setQuery(e.currentTarget.value)} /></label>
          </div>
          <div class="ft-body">
            <div class="ft-page">
              <div class="ft-head">
                <h1 class="ft-scope">{scope.name}{scope.id !== 'all' && <button type="button" onClick={() => setScope(ALL)}><XIcon size={12} /> Clear</button>}</h1>
                {leftOut > 0 && <p class="dc-left">{leftOut} cards with a typed address are not shown: a Smart Group is about workflows.</p>}
              </div>
              <div class="ft-scroll">
                {look === 'M' && <VariantM {...page} />}
                {look === 'N' && <VariantN {...page} />}
                {look === 'O' && <VariantO {...page} />}
              </div>
            </div>
          </div>
        </div>
      </div>

      <aside class={`dc-guide ${guide ? '' : 'is-shut'}`} lang="th" aria-label="ตัวช่วยลอง prototype">
        <button type="button" class="dc-guide-head" aria-expanded={guide} onClick={() => setGuide(!guide)}>ลองกดดู (ไม่ใช่ส่วนของแบบ) {guide ? '▾' : '▴'}</button>
        {guide && (
          <>
            <ol>{STORIES.map(([label, run]) => <li key={label}><button type="button" onClick={run}>{label}</button></li>)}</ol>
            <label><input type="checkbox" checked={!hub.reader} onChange={(e) => hub.setReader(!e.currentTarget.checked)} /> มองแบบคนที่ไม่มีสิทธิ์อ่าน workflow</label>
            <label><input type="checkbox" checked={isEmpty} onChange={(e) => { setIsEmpty(e.currentTarget.checked); hub.setEmpty(e.currentTarget.checked); go({ at: 'cards' }); }} /> ยังไม่มีการ์ดเลย</label>
          </>
        )}
      </aside>
    </div>
  );
}

// PROTOTYPE round 4: invented cards, forms and webhooks, and the rules that were decided for them. In memory only.
import { useState } from 'preact/hooks';
import { randomArt } from './dashboard-art.js';

export interface Trigger {
  id: string;
  workflow: string;
  name: string;
  kind: 'form' | 'webhook';
  folder: string;
  url: string;
  signIn?: string; // none when missing
  ips?: boolean;
  refused?: string; // why a card cannot link to it
  state?: 'off' | 'archived' | 'gone' | 'deleted';
}
interface Mark { by: string; day: string }
export interface Card {
  id: string;
  name: string; // typed cards; a linked one shows its workflow
  url: string;
  folder: string; // '' = Unassigned
  trigger?: string;
  art: string;
  pin: boolean;
  added: Mark;
  changed?: Mark;
  deleted?: Mark & { left: number };
}
export interface Scope { id: string; name: string; folder: string; only?: 'on' | 'off' }

const N8N = 'https://n8n.example.com';
export const TRIGGERS: Trigger[] = [
  { id: 't1', workflow: 'Daily sales summary', name: 'Summary page', kind: 'webhook', folder: 'Growth', url: `${N8N}/webhook/sales-summary` },
  { id: 't2', workflow: 'New summary page', name: 'Request form', kind: 'form', folder: 'Growth', url: `${N8N}/form/new-summary`, signIn: 'n8n login' },
  { id: 't3', workflow: 'Leave requests', name: 'Leave form', kind: 'form', folder: 'People', url: `${N8N}/form/leave` },
  { id: 't4', workflow: 'Stock levels by branch', name: 'All branches', kind: 'webhook', folder: 'Branch Ops', url: `${N8N}/webhook/stock`, signIn: 'Basic auth' },
  { id: 't5', workflow: 'Stock levels by branch', name: 'Low stock only', kind: 'webhook', folder: 'Branch Ops', url: `${N8N}/webhook/stock-low`, signIn: 'Basic auth' },
  { id: 't6', workflow: 'แจ้งเหตุสาขา', name: 'ฟอร์มแจ้งเหตุ', kind: 'form', folder: 'Branch Ops', url: `${N8N}/form/incident`, ips: true },
  { id: 't7', workflow: 'Cash position', name: 'Cash page', kind: 'webhook', folder: 'Finance Ops', url: `${N8N}/webhook/cash` },
  { id: 't8', workflow: 'Order intake', name: 'New order', kind: 'webhook', folder: 'Customer Intake', url: `${N8N}/webhook/order`, refused: 'Takes only POST, so a link cannot open it' },
  { id: 't9', workflow: 'Partner price feed', name: 'Prices', kind: 'webhook', folder: 'Finance Ops', url: `${N8N}/webhook/prices`, signIn: 'Header auth', refused: 'Asks for Header auth, which a link cannot send' },
  { id: 't10', workflow: 'Campaign results', name: 'By team', kind: 'webhook', folder: 'Growth', url: `${N8N}/webhook/campaign/:team`, refused: 'Its address has a part to fill in. Type the full address instead' },
  { id: 't11', workflow: 'Supplier sign-up', name: 'Sign-up form', kind: 'form', folder: 'Finance Ops', url: `${N8N}/form/supplier`, state: 'off' },
  { id: 't12', workflow: 'KPI board 2025', name: 'Board', kind: 'webhook', folder: 'Growth', url: `${N8N}/webhook/kpi-2025`, state: 'deleted' },
];
const ann = (day: string): Mark => ({ by: 'ann@example.com', day });
const ben = (day: string): Mark => ({ by: 'ben@example.com', day });
const CARDS: Card[] = [
  { id: 'c1', name: 'Grafana', url: 'https://grafana.example.com', folder: 'Infrastructure', art: 'dash-1', pin: true, added: ann('3 Nov'), changed: ben('18 Dec') },
  { id: 'c2', name: '', url: '', trigger: 't2', folder: '', art: 'sunrise', pin: true, added: ben('12 Dec') },
  { id: 'c3', name: '', url: '', trigger: 't4', folder: '', art: 'parcel', pin: false, added: ann('22 Dec') },
  { id: 'c4', name: '', url: '', trigger: 't5', folder: '', art: 'dash-2', pin: false, added: ann('22 Dec') },
  { id: 'c5', name: 'งบประมาณปี 2570', url: 'https://sheets.example.com/budget', folder: 'Finance Ops', art: 'coins', pin: false, added: ben('15 Dec') },
  { id: 'c6', name: '', url: '', trigger: 't11', folder: '', art: 'dash-4', pin: false, added: ann('9 Dec') },
  { id: 'c7', name: '', url: '', trigger: 't3', folder: '', art: 'letter-1', pin: false, added: ben('1 Dec') },
  { id: 'c8', name: '', url: '', trigger: 't12', folder: '', art: 'letter-0', pin: false, added: ann('20 Nov') },
  { id: 'c9', name: 'Uptime Kuma', url: 'https://status.example.com', folder: 'Infrastructure', art: 'dash-3', pin: false, added: ann('4 Nov') },
  { id: 'c10', name: 'Team handbook', url: 'https://wiki.example.com/handbook', folder: '', art: 'dash-5', pin: false, added: ben('2 Nov') },
];
const TRASH: Card[] = [
  { id: 'd1', name: '', url: '', trigger: 't7', folder: '', art: 'letter-2', pin: true, added: ann('5 Dec'), deleted: { ...ben('28 Dec'), left: 28 } },
  { id: 'd2', name: 'Old ticket board', url: 'https://tickets.example.com/old', folder: 'Customer Intake', art: 'letter-3', pin: false, added: ann('8 Oct'), deleted: { ...ann('4 Dec'), left: 4 } },
];
/** The folder trash from the pull request, for the variant that puts both in one place. */
export const DELETED_FOLDERS = [{ name: 'Holiday campaign', by: 'ben@example.com', day: '20 Dec', back: 'Growth', left: 20 }];

const ME = 'you@example.com';
const TODAY = '30 Dec';

export interface Draft {
  id?: string;
  url: string;
  name: string;
  folder: string;
  art: string;
  trigger?: string;
  kept?: string; // the address for which the person said no to a link
}
const plain = (url: string) => url.trim().replace(/\/$/, '');
export const isAddress = (url: string) => {
  try {
    return /^https?:$/.test(new URL(url.trim()).protocol);
  } catch {
    return false;
  }
};
const SECRET = /[?&#][^=&#]*(token|key|secret|password|passwd|pwd)[^=&#]*=[^&#]|^https?:\/\/[^/@]+:[^/@]+@/i;

export function useHub(notify: (msg: string) => void) {
  const [cards, setCards] = useState(CARDS);
  const [trash, setTrash] = useState(TRASH);
  const [reader, setReader] = useState(true);

  const triggerOf = (card: { trigger?: string }) => TRIGGERS.find((t) => t.id === card.trigger);
  const nameOf = (card: Card) => triggerOf(card)?.workflow ?? card.name;
  const urlOf = (card: Card) => triggerOf(card)?.url ?? card.url;
  const folderOf = (card: Card) => {
    const t = triggerOf(card);
    return t ? (t.state === 'deleted' ? '' : t.folder) : card.folder;
  };
  const lineOf = (card: Card) => triggerOf(card)?.name ?? (isAddress(card.url) ? new URL(card.url).host : '');
  /** Why the page cannot be opened, in the words for this viewer. */
  const closedOf = (card: Card) => {
    const state = triggerOf(card)?.state;
    if (!state) return '';
    if (state === 'deleted') return 'Workflow deleted';
    return reader ? { off: 'Switched off', archived: 'Archived', gone: 'Trigger removed' }[state] : 'Cannot be opened now';
  };
  const cardOfTrigger = (id?: string, not?: string) => (id ? [...cards, ...trash].find((c) => c.trigger === id && c.id !== not) : undefined);

  const open = (id: string) => TRIGGERS.find((t) => t.id === id)!;
  const save = (d: Draft) => {
    const values = { name: d.name.trim(), url: d.url.trim(), folder: d.folder, trigger: d.trigger, art: d.art };
    if (d.id) {
      setCards((all) => all.map((c) => (c.id === d.id ? { ...c, ...values, changed: { by: ME, day: TODAY } } : c)));
      notify('Saved for everyone');
      return d.id;
    }
    const id = `n${Date.now()}`;
    setCards((all) => [{ id, ...values, pin: false, added: { by: ME, day: TODAY } }, ...all]);
    notify(`Added ${d.trigger ? open(d.trigger).workflow : values.name}. Everyone sees it.`);
    return id;
  };
  const remove = (id: string) => {
    const card = cards.find((c) => c.id === id);
    if (!card) return;
    setCards((all) => all.filter((c) => c.id !== id));
    setTrash((all) => [{ ...card, deleted: { by: ME, day: TODAY, left: 30 } }, ...all]);
    notify(`${nameOf(card)} is in the trash for 30 days`);
  };
  const restore = (id: string) => {
    const card = trash.find((c) => c.id === id);
    if (!card) return;
    setTrash((all) => all.filter((c) => c.id !== id));
    setCards((all) => {
      const at = all.findIndex((c) => c.id === 'c7');
      return at < 0 ? [...all, { ...card, deleted: undefined }] : [...all.slice(0, at), { ...card, deleted: undefined }, ...all.slice(at)];
    });
    notify(`Restored ${nameOf(card)}`);
  };
  const pin = (id: string) => setCards((all) => all.map((c) => (c.id === id ? { ...c, pin: !c.pin } : c)));

  /** Everything the form has to say about a draft. */
  const check = (d: Draft) => {
    const linked = triggerOf(d);
    const url = linked?.url ?? d.url;
    const typedOk = Boolean(d.url.trim()) && isAddress(d.url);
    const same = !linked && typedOk ? cards.find((c) => c.id !== d.id && plain(urlOf(c)) === plain(d.url)) : undefined;
    const own = !linked && typedOk && reader ? TRIGGERS.find((t) => !t.refused && !t.state && plain(t.url) === plain(d.url)) : undefined;
    const ask = own && d.kept !== plain(d.url) && !cardOfTrigger(own.id, d.id) ? own : undefined;
    const taken = cardOfTrigger(d.trigger, d.id);
    const notes: string[] = [];
    if (linked && reader && !linked.state) {
      if (linked.ips) notes.push('Only the IP addresses that are set in the workflow can open this page.');
      else if (!linked.signIn) notes.push('Anyone who has the address and can reach the server can open this page, also without an n8n account. A sign-in with n8n can be set in the workflow.');
      if (linked.kind === 'webhook') notes.push('The workflow runs once each time somebody opens the card.');
    }
    if (typedOk && !linked && SECRET.test(url)) notes.push('This address seems to hold a secret, such as a password or a token. Everyone who sees the card can read it.');
    const old = !linked && typedOk ? trash.find((c) => plain(urlOf(c)) === plain(d.url)) : undefined;
    if (old) notes.push(`A card for this address is in the trash: ${nameOf(old)}. You can restore it there, or save this one.`);
    if (same) notes.push(`There is a card for this address already: ${nameOf(same)}, in ${folderOf(same) || 'Unassigned'}. You can still save this one.`);
    const wrong = d.url.trim() && !typedOk && !linked ? 'Start with http:// or https://' : '';
    return { linked, notes, ask, taken, wrong, canSave: linked ? !taken : Boolean(d.name.trim()) && typedOk && !ask };
  };

  return {
    cards, trash, reader, setReader,
    triggers: reader ? TRIGGERS.filter((t) => !t.state) : [],
    triggerOf, nameOf, urlOf, folderOf, lineOf, closedOf, cardOfTrigger, save, remove, restore, pin, check, notify,
    setEmpty: (empty: boolean) => setCards(empty ? [] : CARDS),
  };
}
export type Hub = ReturnType<typeof useHub>;

export const newDraft = (scope: Scope, url = ''): Draft => ({ url, name: '', folder: scope.id === 'unassigned' ? '' : (scope.folder.split('|')[0] ?? ''), art: randomArt() });
export const draftOf = (hub: Hub, card: Card): Draft => ({
  id: card.id, url: hub.urlOf(card), name: hub.nameOf(card), folder: hub.folderOf(card), art: card.art, trigger: card.trigger, kept: plain(hub.urlOf(card)),
});
export const keepTyped = (d: Draft): Draft => ({ ...d, kept: plain(d.url) });

export function visible(hub: Hub, scope: Scope, search: string) {
  const found = hub.cards.filter((c) => `${hub.nameOf(c)} ${hub.lineOf(c)} ${hub.urlOf(c)}`.toLowerCase().includes(search));
  if (scope.only) {
    const inGroup = found.filter((c) => hub.reader && c.trigger && hub.triggerOf(c)?.state !== 'deleted' && (scope.only === 'on') === !hub.triggerOf(c)?.state);
    return { shown: sort(inGroup), leftOut: found.filter((c) => !c.trigger).length };
  }
  if (scope.id === 'unassigned') return { shown: sort(found.filter((c) => !hub.folderOf(c))), leftOut: 0 };
  return { shown: sort(found.filter((c) => !scope.folder || scope.folder.split('|').includes(hub.folderOf(c)))), leftOut: 0 };
}
const sort = (cards: Card[]) => [...cards].sort((a, b) => Number(b.pin) - Number(a.pin)); // the list itself is newest first

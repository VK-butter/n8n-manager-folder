// PROTOTYPE round 4: the small pieces that M, N and O arrange in their own way.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { ARTWORKS, artFor, randomArt } from './dashboard-art.js';
import { FormIcon, PinIcon, TrashIcon, WebhookIcon } from './Icons.js';
import { keepTyped, type Card, type Draft, type Hub, type Trigger } from './cards-model.js';
import { FOLDERS } from './mock-data-i.js';
import { folderClass } from './VariantI.js';

export const PencilIcon = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
  </svg>
);
export const KindIcon = ({ kind }: { kind: Trigger['kind'] }) => (kind === 'form' ? <FormIcon size={15} /> : <WebhookIcon size={15} />);
export const focusOnce = (el: HTMLElement | null) => el?.focus();
export const FolderName = ({ name }: { name: string }) => (
  <span class="dc-folder"><i class={`vi-dot ${name ? folderClass(name) : ''}`} />{name || 'Unassigned'}</span>
);

/** The poster that was decided in round 2. The same in every variant. */
export function Poster({ hub, card, onEdit, editing }: { hub: Hub; card: Card; onEdit: () => void; editing?: boolean }) {
  const [sure, setSure] = useState(false);
  const name = hub.nameOf(card);
  const closed = hub.closedOf(card);
  const art = artFor(card.art, name);
  return (
    <div class={`vi-card dc-card ${closed ? 'is-closed' : ''} ${editing ? 'is-editing' : ''}`} style={{ background: art.bg, color: art.fg }} onMouseLeave={() => setSure(false)}>
      <button type="button" class="vi-card-open" title={`${name}\n${hub.urlOf(card)}`} onClick={() => hub.notify(`Opens in a new tab: ${hub.urlOf(card)}`)}>
        <strong>{name}</strong>
        <small>{hub.lineOf(card)}</small>
        {closed && <b class="dc-closed">{closed}</b>}
        <svg viewBox="0 0 100 100" aria-hidden="true">{art.glyph}</svg>
      </button>
      <span class="vi-card-tools">
        <button type="button" aria-pressed={card.pin} aria-label={`Pin ${name} for everyone`} title={card.pin ? 'Unpin for everyone' : 'Pin for everyone'} onClick={() => hub.pin(card.id)}>
          <PinIcon size={14} filled={card.pin} />
        </button>
        <button type="button" aria-label={`Change ${name}`} title="Change" onClick={onEdit}><PencilIcon /></button>
        <button type="button" aria-label={sure ? `Confirm: delete ${name}` : `Delete ${name}`} title="Delete" onBlur={() => setSure(false)} onClick={() => (sure ? hub.remove(card.id) : setSure(true))}>
          {sure ? 'Delete?' : <TrashIcon size={14} />}
        </button>
      </span>
    </div>
  );
}

export function ArtPicker({ draft, name, set }: { draft: Draft; name: string; set: (d: Draft) => void }) {
  return (
    <div class="dc-arts" role="group" aria-label="Artwork">
      {ARTWORKS.map((a, i) => {
        const art = artFor(a, name || 'A');
        return (
          <button key={a} type="button" aria-pressed={draft.art === a} aria-label={`Artwork ${i + 1}`} style={{ background: art.bg }} onClick={() => set({ ...draft, art: a })}>
            <svg viewBox="0 0 100 100" aria-hidden="true">{art.glyph}</svg>
          </button>
        );
      })}
      <button type="button" class="vi-btn" onClick={() => set({ ...draft, art: randomArt(draft.art) })}>Surprise me</button>
    </div>
  );
}

export function FolderSelect({ value, onChange }: { value: string; onChange: (folder: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.currentTarget.value)}>
      <option value="">Unassigned</option>
      {FOLDERS.map((f) => <option key={f} value={f}>{f}</option>)}
    </select>
  );
}

export const Notes = ({ notes }: { notes: string[] }) => (notes.length ? <ul class="dc-notes" role="status">{notes.map((n) => <li key={n}>{n}</li>)}</ul> : null);

/** A typed address turns out to be one of our own. */
export function LinkQuestion({ hub, draft, set }: { hub: Hub; draft: Draft; set: (d: Draft) => void }) {
  const { ask } = hub.check(draft);
  if (!ask) return null;
  return (
    <div class="dc-ask" role="status">
      <p><strong>This is a {ask.kind} here: {ask.workflow}, {ask.name}.</strong> Link the card to it? Then its name and folder come from the workflow and stay up to date.</p>
      <button type="button" class="vi-btn is-solid" onClick={() => set({ ...draft, trigger: ask.id })}>Link it</button>
      <button type="button" class="vi-btn" onClick={() => set(keepTyped(draft))}>Keep what I typed</button>
    </div>
  );
}

/** Form or webhook has a card: show it, or bring it back. */
export function Taken({ hub, trigger, onDone, not }: { hub: Hub; trigger: Trigger; onDone?: () => void; not?: string }) {
  const card = hub.cardOfTrigger(trigger.id, not);
  if (!card) return null;
  return card.deleted
    ? <span class="dc-taken">In the trash <button type="button" class="vi-btn" onClick={() => { hub.restore(card.id); onDone?.(); }}>Restore</button></span>
    : <span class="dc-taken">Has a card</span>;
}

/** The trigger line of a linked card: what it follows, and the sign-in for people who may read the workflow. */
export function LinkInfo({ hub, draft, children }: { hub: Hub; draft: Draft; children?: ComponentChildren }) {
  const t = hub.triggerOf(draft);
  if (!t) return null;
  return (
    <div class="dc-link">
      <p class="dc-link-head"><KindIcon kind={t.kind} /><span><strong>{t.workflow}</strong><small>{t.name}</small></span></p>
      {t.state === 'deleted' ? (
        <p>The workflow was deleted. The card is in Unassigned until somebody links it again, gives it an address or deletes it.</p>
      ) : (
        <p>Name, address and folder come from the workflow. To move the card, move the workflow on the Workflow tab.</p>
      )}
      {hub.reader && t.state !== 'deleted' && <p>Sign-in: <strong>{t.signIn ?? (t.ips ? 'none, limited to IP addresses' : 'none')}</strong></p>}
      {children}
    </div>
  );
}

export function Byline({ hub, id }: { hub: Hub; id?: string }) {
  const card = hub.cards.find((c) => c.id === id);
  if (!card) return null;
  return (
    <p class="dc-by">
      Added by {card.added.by}, {card.added.day}.{card.changed && <> Last changed by {card.changed.by}, {card.changed.day}.</>}
    </p>
  );
}

export const goesBack = (hub: Hub, card: Card) => `Goes back to ${hub.folderOf(card) || 'Unassigned'} · ${card.deleted!.left} days left`;

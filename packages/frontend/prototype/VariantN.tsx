// PROTOTYPE variant N, "On the card": the poster itself opens in the grid, its name is typed on it, both ways to add lie side by side.
import { useState } from 'preact/hooks';
import { ArtPicker, Byline, focusOnce, FolderSelect, goesBack, KindIcon, LinkInfo, LinkQuestion, Notes, Poster, Taken } from './card-parts.js';
import { draftOf, isAddress, newDraft, type Card, type Draft, type Hub } from './cards-model.js';
import type { PageProps } from './DashboardRound.js';
import { artFor } from './dashboard-art.js';
import { PlusIcon } from './Icons.js';

function Workbench({ hub, draft, set, onDone }: { hub: Hub; draft: Draft; set: (d: Draft) => void; onDone: () => void }) {
  const { linked, notes, wrong, canSave } = hub.check(draft);
  const [choosing, setChoosing] = useState(!draft.id);
  const gone = linked?.state === 'deleted';
  const name = linked?.workflow ?? draft.name;
  const art = artFor(draft.art, name || '?');
  const save = (e: Event) => { e.preventDefault(); if (canSave) { hub.save(draft); onDone(); } };
  return (
    <form class="dn-bench" onSubmit={save} aria-label={draft.id ? 'Change dashboard' : 'Add dashboard'}>
      <div class="dn-left">
        <div class="vi-card dn-poster" style={{ background: art.bg, color: art.fg }}>
          {linked
            ? <strong>{linked.workflow}</strong>
            : <input aria-label="Name" placeholder="Type a name here" value={draft.name} maxLength={120} ref={draft.id ? undefined : focusOnce} onInput={(e) => set({ ...draft, name: e.currentTarget.value })} />}
          <small>{linked?.name ?? (isAddress(draft.url) ? new URL(draft.url).host : 'Its address is shown here')}</small>
          <svg viewBox="0 0 100 100" aria-hidden="true">{art.glyph}</svg>
        </div>
        <ArtPicker draft={draft} name={name} set={set} />
      </div>
      <div class="dn-right">
        {linked && !choosing && (
          <LinkInfo hub={hub} draft={draft}>
            <div class="dc-actions">
              <button type="button" class="vi-btn" onClick={() => setChoosing(true)}>{gone ? 'Link it again or type an address' : 'Open something else'}</button>
              {gone && <button type="button" class="vi-btn" onClick={() => { hub.remove(draft.id!); onDone(); }}>Delete card</button>}
            </div>
          </LinkInfo>
        )}
        {(choosing || !linked) && (
          <div class="dn-ways">
            <fieldset>
              <legend>Any address</legend>
              <label class="dc-field">Address<input value={linked ? '' : draft.url} placeholder="https://" onInput={(e) => set({ ...draft, trigger: undefined, name: draft.name || (linked && draft.id ? linked.workflow : ''), url: e.currentTarget.value })} /></label>
              {wrong && <p class="dc-wrong" role="alert">{wrong}</p>}
              <LinkQuestion hub={hub} draft={draft} set={set} />
              {!linked && <label class="dc-field">Folder<FolderSelect value={draft.folder} onChange={(folder) => set({ ...draft, folder })} /></label>}
            </fieldset>
            <fieldset>
              <legend>Or a form or webhook here</legend>
              {!hub.reader && <p class="dc-hint">You cannot read a workflow with a form or webhook.</p>}
              <ul class="dc-rows dn-list">
                {hub.triggers.map((t) => {
                  const taken = hub.cardOfTrigger(t.id, draft.id);
                  return (
                    <li key={t.id} class={t.refused || taken ? 'is-no' : ''}>
                      {t.refused || taken ? (
                        <span class="dc-row"><KindIcon kind={t.kind} /><span><strong>{t.workflow}</strong><small>{t.refused ?? t.name}</small></span>{!t.refused && <Taken hub={hub} trigger={t} not={draft.id} onDone={onDone} />}</span>
                      ) : (
                        <label class="dc-row"><input type="radio" name="trigger" checked={draft.trigger === t.id} onChange={() => set({ ...draft, trigger: t.id })} /><span><strong>{t.workflow}</strong><small>{t.name}, {t.kind}, {t.folder}</small></span></label>
                      )}
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          </div>
        )}
        <Notes notes={notes} />
        <div class="dc-actions dc-end">
          <button type="submit" class="vi-btn is-solid" disabled={!canSave}>{draft.id ? 'Save' : 'Save dashboard'}</button>
          <button type="button" class="vi-btn" onClick={onDone}>Cancel</button>
          <Byline hub={hub} id={draft.id} />
        </div>
      </div>
    </form>
  );
}

function Deleted({ hub, card }: { hub: Hub; card: Card }) {
  const art = artFor(card.art, hub.nameOf(card));
  return (
    <li class="dn-deleted">
      <span class="dn-thumb" style={{ background: art.bg }}><svg viewBox="0 0 100 100" aria-hidden="true">{art.glyph}</svg></span>
      <span><strong>{hub.nameOf(card)}</strong><small>Deleted by {card.deleted!.by}, {card.deleted!.day}</small><small>{goesBack(hub, card)}</small></span>
      <button type="button" class="vi-btn" aria-label={`Restore ${hub.nameOf(card)}`} onClick={() => hub.restore(card.id)}>Restore</button>
    </li>
  );
}

export function VariantN({ hub, shown, scope, view, setView, empty }: PageProps) {
  const close = () => setView({ at: 'cards' });
  const draft = view.at === 'form' ? view.draft : undefined;
  const bench = draft && <li class="dn-wide"><Workbench key={draft.id ?? 'new'} hub={hub} draft={draft} set={(d) => setView({ at: 'form', draft: d })} onDone={close} /></li>;
  return (
    <>
      <div class="vi-bar"><p>Pages your team opens next to n8n.</p></div>
      {empty}
      <ul class="vi-cards dn-grid">
        {draft && !draft.id ? bench : (
          <li><button type="button" class="dn-add" onClick={() => setView({ at: 'form', draft: newDraft(scope) })}><PlusIcon size={20} />Add dashboard</button></li>
        )}
        {shown.map((c) => (draft?.id === c.id ? bench : <li key={c.id}><Poster hub={hub} card={c} onEdit={() => setView({ at: 'form', draft: draftOf(hub, c) })} /></li>))}
      </ul>
      {hub.trash.length > 0 && (
        <details class="dn-trash" open={view.at === 'trash'} key={String(view.at === 'trash')} ref={(el) => { if (view.at === 'trash') el?.scrollIntoView({ block: 'end' }); }}>
          <summary>Deleted in the last 30 days <small>{hub.trash.length}</small></summary>
          <ul>{hub.trash.map((c) => <Deleted key={c.id} hub={hub} card={c} />)}</ul>
        </details>
      )}
    </>
  );
}

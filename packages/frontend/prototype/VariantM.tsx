// PROTOTYPE variant M, "Side drawer": the cards stay in view, one box takes an address or searches the forms and webhooks.
import { useState } from 'preact/hooks';
import { ArtPicker, Byline, focusOnce, FolderName, FolderSelect, goesBack, KindIcon, LinkInfo, LinkQuestion, Notes, Poster, Taken } from './card-parts.js';
import { draftOf, newDraft, type Draft, type Hub } from './cards-model.js';
import type { PageProps } from './DashboardRound.js';
import { PlusIcon, TrashIcon, XIcon } from './Icons.js';

const looksTyped = (text: string) => /:|^www\.|^[^\s]+\.[^\s]+/.test(text.trim());

function Pick({ hub, draft, set, onDone }: { hub: Hub; draft: Draft; set: (d: Draft) => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const query = text.trim().toLowerCase();
  const rows = hub.triggers.filter((t) => `${t.workflow} ${t.name} ${t.folder}`.toLowerCase().includes(query));
  return (
    <>
      <label class="dc-field">
        {draft.id ? 'Search your forms and webhooks' : 'Paste an address, or search your forms and webhooks'}
        <input ref={focusOnce} value={text} onInput={(e) => {
          const next = e.currentTarget.value;
          setText(next);
          if (looksTyped(next)) set({ ...draft, trigger: undefined, url: next });
        }} />
      </label>
      {!hub.reader && <p class="dc-hint">You cannot read a workflow with a form or webhook. Paste an address instead.</p>}
      {hub.reader && rows.length === 0 && <p class="dc-hint">Nothing here is called that. To use a page from somewhere else, paste its address.</p>}
      <ul class="dc-rows">
        {rows.map((t) => {
          const taken = hub.cardOfTrigger(t.id, draft.id);
          const body = <><KindIcon kind={t.kind} /><span><strong>{t.workflow}</strong><small>{t.refused ?? t.name}</small></span></>;
          return (
            <li key={t.id} class={t.refused || taken ? 'is-no' : ''}>
              {t.refused || taken
                ? <span class="dc-row">{body}{!t.refused && <Taken hub={hub} trigger={t} not={draft.id} onDone={onDone} />}</span>
                : <button type="button" class="dc-row" onClick={() => set({ ...draft, trigger: t.id })}>{body}<FolderName name={t.folder} /></button>}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Form({ hub, draft, set, onDone }: { hub: Hub; draft: Draft; set: (d: Draft) => void; onDone: () => void }) {
  const [picking, setPicking] = useState(false);
  const { linked, notes, wrong, canSave } = hub.check(draft);
  if (picking || (!draft.id && !linked && !draft.url)) {
    return <Pick hub={hub} draft={draft} set={(d) => { setPicking(false); set(d); }} onDone={onDone} />;
  }
  const name = linked?.workflow ?? draft.name;
  const gone = linked?.state === 'deleted';
  return (
    <form class="dc-form" onSubmit={(e) => { e.preventDefault(); if (canSave) { hub.save(draft); onDone(); } }}>
      {linked ? (
        <LinkInfo hub={hub} draft={draft}>
          <div class="dc-actions">
            {hub.reader && <button type="button" class="vi-btn" onClick={() => setPicking(true)}>{gone ? 'Link it again' : 'Choose another'}</button>}
            <button type="button" class="vi-btn" onClick={() => set({ ...draft, trigger: undefined, name, url: draft.id ? hub.urlOf(hub.cards.find((c) => c.id === draft.id)!) : linked.url, kept: linked.url })}>Use a typed address</button>
            {gone && <button type="button" class="vi-btn" onClick={() => { hub.remove(draft.id!); onDone(); }}>Delete card</button>}
          </div>
        </LinkInfo>
      ) : (
        <>
          <label class="dc-field">Address<input ref={focusOnce} value={draft.url} placeholder="https://" onInput={(e) => set({ ...draft, url: e.currentTarget.value })} /></label>
          {wrong && <p class="dc-wrong" role="alert">{wrong}</p>}
          <LinkQuestion hub={hub} draft={draft} set={set} />
          <label class="dc-field">Name<input value={draft.name} maxLength={120} onInput={(e) => set({ ...draft, name: e.currentTarget.value })} /></label>
          <label class="dc-field">Folder<FolderSelect value={draft.folder} onChange={(folder) => set({ ...draft, folder })} /></label>
          {draft.id && hub.reader && <button type="button" class="vi-btn dc-self" onClick={() => setPicking(true)}>Link to a form or webhook</button>}
        </>
      )}
      <Notes notes={notes} />
      <div class="dc-field">Artwork<ArtPicker draft={draft} name={name} set={set} /></div>
      <div class="dc-actions dc-end">
        <button type="submit" class="vi-btn is-solid" disabled={!canSave}>{draft.id ? 'Save' : 'Save dashboard'}</button>
        <button type="button" class="vi-btn" onClick={() => (draft.id ? onDone() : set({ ...draft, url: '', trigger: undefined }))}>{draft.id ? 'Cancel' : 'Back'}</button>
      </div>
      <Byline hub={hub} id={draft.id} />
    </form>
  );
}

export function VariantM({ hub, shown, scope, view, setView, empty }: PageProps) {
  const close = () => setView({ at: 'cards' });
  const isTrash = view.at === 'trash';
  return (
    <>
      <div class="vi-bar">
        <p>Pages your team opens next to n8n.</p>
        <span class="dc-actions">
          <button type="button" class="vi-btn" aria-expanded={isTrash} onClick={() => setView({ at: isTrash ? 'cards' : 'trash' })}><TrashIcon size={14} /> Trash {hub.trash.length}</button>
          <button type="button" class="vi-btn is-solid" onClick={() => setView({ at: 'form', draft: newDraft(scope) })}><PlusIcon size={14} /> Add dashboard</button>
        </span>
      </div>
      <div class={`dm-split ${view.at === 'cards' ? '' : 'is-open'}`}>
        <div>
          {empty}
          <ul class="vi-cards">
            {shown.map((c) => <li key={c.id}><Poster hub={hub} card={c} editing={view.at === 'form' && view.draft.id === c.id} onEdit={() => setView({ at: 'form', draft: draftOf(hub, c) })} /></li>)}
          </ul>
        </div>
        {view.at !== 'cards' && (
          <aside class="dm-drawer" aria-label={isTrash ? 'Trash' : 'Dashboard'}>
            <header>
              <h2>{isTrash ? 'Trash' : view.at === 'form' && view.draft.id ? 'Change dashboard' : 'Add dashboard'}</h2>
              <button type="button" class="ft-close" aria-label="Close" onClick={close}><XIcon size={16} /></button>
            </header>
            {view.at === 'form' && <Form key={view.draft.id ?? 'new'} hub={hub} draft={view.draft} set={(draft) => setView({ at: 'form', draft })} onDone={close} />}
            {isTrash && (
              <>
                {hub.trash.length === 0 && <p class="dc-hint">The trash is empty. A deleted card stays here for 30 days.</p>}
                <ul class="dc-rows">
                  {hub.trash.map((c) => (
                    <li key={c.id}>
                      <span class="dc-row"><span><strong>{hub.nameOf(c)}</strong><small>Deleted by {c.deleted!.by}, {c.deleted!.day}</small><small>{goesBack(hub, c)}</small></span><button type="button" class="vi-btn" aria-label={`Restore ${hub.nameOf(c)}`} onClick={() => hub.restore(c.id)}>Restore</button></span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </aside>
        )}
      </div>
    </>
  );
}

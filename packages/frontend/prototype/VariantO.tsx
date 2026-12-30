// PROTOTYPE variant O, "Full list": adding is a page with every form and webhook, one click each. Changing is a dialog. One Trash for cards and folders.
import { useState } from 'preact/hooks';
import { ArtPicker, Byline, FolderName, FolderSelect, goesBack, LinkInfo, LinkQuestion, Notes, Poster, Taken } from './card-parts.js';
import { DELETED_FOLDERS, draftOf, newDraft, type Draft, type Hub, type Trigger } from './cards-model.js';
import type { PageProps } from './DashboardRound.js';
import { ChevronLeftIcon, PlusIcon, XIcon } from './Icons.js';

const goodToKnow = (t: Trigger) =>
  [t.ips ? 'Only the IP addresses set in the workflow can open it.' : t.signIn ? '' : 'Anyone with the address can open it, also without an n8n account.', t.kind === 'webhook' ? 'Each opening runs the workflow.' : ''].filter(Boolean).join(' ') || 'Nothing special.';

function TriggerTable({ hub, not, action, onPick, onDone }: { hub: Hub; not?: string; action: string; onPick: (t: Trigger) => void; onDone?: () => void }) {
  if (!hub.reader) return <p class="dc-hint">You cannot read a workflow with a form or webhook. Type an address instead.</p>;
  return (
    <table class="ft-table do-table">
      <thead><tr><th>Workflow</th><th>Folder</th><th>Sign-in</th><th>Good to know</th><th /></tr></thead>
      <tbody>
        {hub.triggers.map((t) => {
          const taken = hub.cardOfTrigger(t.id, not);
          return (
            <tr key={t.id} class={t.refused || taken ? 'is-no' : ''}>
              <td><strong>{t.workflow}</strong><small>{t.name}, {t.kind}</small></td>
              <td><FolderName name={t.folder} /></td>
              <td>{t.signIn ?? 'None'}</td>
              <td class="do-know">{t.refused ? `${t.refused}.` : goodToKnow(t)}</td>
              <td>{t.refused ? null : taken ? <Taken hub={hub} trigger={t} not={not} onDone={onDone} /> : <button type="button" class="vi-btn" aria-label={`${action} ${t.workflow}, ${t.name}`} onClick={() => onPick(t)}>{action}</button>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function AddPage({ hub, draft, set, scope, onBack }: { hub: Hub; draft: Draft; set: (d: Draft) => void; scope: PageProps['scope']; onBack: () => void }) {
  const { notes, wrong, canSave } = hub.check({ ...draft, trigger: undefined });
  const linkIt = (d: Draft) => (d.trigger ? (hub.save(d), set(newDraft(scope))) : set(d));
  return (
    <>
      <div class="vi-bar"><button type="button" class="vi-btn" onClick={onBack}><ChevronLeftIcon size={14} /> Back to the cards</button></div>
      <section class="do-typed" aria-labelledby="do-typed">
        <h2 id="do-typed">Any address</h2>
        <form onSubmit={(e) => { e.preventDefault(); if (canSave) { hub.save(draft); set(newDraft(scope)); } }}>
          <label class="dc-field do-url">Address<input value={draft.url} placeholder="https://" onInput={(e) => set({ ...draft, url: e.currentTarget.value })} /></label>
          <label class="dc-field">Name<input value={draft.name} maxLength={120} onInput={(e) => set({ ...draft, name: e.currentTarget.value })} /></label>
          <label class="dc-field">Folder<FolderSelect value={draft.folder} onChange={(folder) => set({ ...draft, folder })} /></label>
          <button type="submit" class="vi-btn is-solid" disabled={!canSave}>Add</button>
        </form>
        {wrong && <p class="dc-wrong" role="alert">{wrong}</p>}
        <LinkQuestion hub={hub} draft={draft} set={linkIt} />
        <Notes notes={notes} />
      </section>
      <section aria-labelledby="do-list">
        <h2 id="do-list">Forms and webhooks here<span>One click adds a card. Name and folder come from the workflow.</span></h2>
        <TriggerTable hub={hub} action="Add" onPick={(t) => hub.save({ ...newDraft(scope), trigger: t.id })} />
      </section>
    </>
  );
}

function EditDialog({ hub, draft, set, onDone }: { hub: Hub; draft: Draft; set: (d: Draft) => void; onDone: () => void }) {
  const [picking, setPicking] = useState(false);
  const { linked, notes, wrong, canSave } = hub.check(draft);
  const card = hub.cards.find((c) => c.id === draft.id);
  const gone = linked?.state === 'deleted';
  const name = linked?.workflow ?? draft.name;
  return (
    <div class="do-shade" onClick={onDone}>
      <div class={`do-dialog ${picking ? 'is-wide' : ''}`} role="dialog" aria-modal="true" aria-label="Change dashboard" onClick={(e) => e.stopPropagation()}>
        <header><h2>{picking ? 'Link to a form or webhook' : 'Change dashboard'}</h2><button type="button" class="ft-close" aria-label="Close" onClick={onDone}><XIcon size={16} /></button></header>
        {picking ? (
          <>
            <TriggerTable hub={hub} not={draft.id} action="Choose" onPick={(t) => { set({ ...draft, trigger: t.id }); setPicking(false); }} onDone={onDone} />
            <div class="dc-actions dc-end"><button type="button" class="vi-btn" onClick={() => setPicking(false)}>Back</button></div>
          </>
        ) : (
          <form class="dc-form" onSubmit={(e) => { e.preventDefault(); if (canSave) { hub.save(draft); onDone(); } }}>
            {linked ? (
              <LinkInfo hub={hub} draft={draft}>
                <div class="dc-actions">
                  {hub.reader && <button type="button" class="vi-btn" onClick={() => setPicking(true)}>{gone ? 'Link it again' : 'Choose another'}</button>}
                  <button type="button" class="vi-btn" onClick={() => set({ ...draft, trigger: undefined, name, url: linked.url, kept: linked.url })}>Use a typed address</button>
                  {gone && <button type="button" class="vi-btn" onClick={() => { hub.remove(card!.id); onDone(); }}>Delete card</button>}
                </div>
              </LinkInfo>
            ) : (
              <>
                <label class="dc-field">Name<input value={draft.name} maxLength={120} onInput={(e) => set({ ...draft, name: e.currentTarget.value })} /></label>
                <label class="dc-field">Address<input value={draft.url} onInput={(e) => set({ ...draft, url: e.currentTarget.value })} /></label>
                {wrong && <p class="dc-wrong" role="alert">{wrong}</p>}
                <LinkQuestion hub={hub} draft={draft} set={set} />
                <label class="dc-field">Folder<FolderSelect value={draft.folder} onChange={(folder) => set({ ...draft, folder })} /></label>
                {hub.reader && <button type="button" class="vi-btn dc-self" onClick={() => setPicking(true)}>Link to a form or webhook</button>}
              </>
            )}
            <Notes notes={notes} />
            <div class="dc-field">Artwork<ArtPicker draft={draft} name={name} set={set} /></div>
            <div class="dc-actions dc-end">
              <button type="submit" class="vi-btn is-solid" disabled={!canSave}>Save</button>
              <button type="button" class="vi-btn" onClick={onDone}>Cancel</button>
            </div>
            <Byline hub={hub} id={draft.id} />
          </form>
        )}
      </div>
    </div>
  );
}

export function TrashDialog({ hub, onDone }: { hub: Hub; onDone: () => void }) {
  const [folders, setFolders] = useState(DELETED_FOLDERS);
  return (
    <div class="do-shade" onClick={onDone}>
      <div class="do-dialog" role="dialog" aria-modal="true" aria-label="Trash" onClick={(e) => e.stopPropagation()}>
        <header><h2>Trash<span>Everything here can be restored for 30 days</span></h2><button type="button" class="ft-close" aria-label="Close" onClick={onDone}><XIcon size={16} /></button></header>
        <h3>Dashboards</h3>
        {hub.trash.length === 0 && <p class="dc-hint">No deleted cards.</p>}
        <ul class="dc-rows">
          {hub.trash.map((c) => (
            <li key={c.id}><span class="dc-row"><span><strong>{hub.nameOf(c)}</strong><small>Deleted by {c.deleted!.by}, {c.deleted!.day}</small><small>{goesBack(hub, c)}</small></span><button type="button" class="vi-btn" aria-label={`Restore ${hub.nameOf(c)}`} onClick={() => hub.restore(c.id)}>Restore</button></span></li>
          ))}
        </ul>
        <h3>Folders</h3>
        {folders.length === 0 && <p class="dc-hint">No deleted folders.</p>}
        <ul class="dc-rows">
          {folders.map((f) => (
            <li key={f.name}><span class="dc-row"><span><strong>{f.name}</strong><small>Deleted by {f.by}, {f.day}</small><small>Goes back to {f.back} · {f.left} days left</small></span><button type="button" class="vi-btn" onClick={() => { setFolders([]); hub.notify(`Restored ${f.name}`); }}>Restore</button></span></li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function VariantO({ hub, shown, scope, view, setView, empty }: PageProps) {
  const close = () => setView({ at: 'cards' });
  const set = (draft: Draft) => setView({ at: 'form', draft });
  if (view.at === 'form' && !view.draft.id) return <AddPage hub={hub} draft={view.draft} set={set} scope={scope} onBack={close} />;
  return (
    <>
      <div class="vi-bar">
        <p>Pages your team opens next to n8n.</p>
        <button type="button" class="vi-btn is-solid" onClick={() => set(newDraft(scope))}><PlusIcon size={14} /> Add dashboards</button>
      </div>
      {empty}
      <ul class="vi-cards">
        {shown.map((c) => <li key={c.id}><Poster hub={hub} card={c} onEdit={() => set(draftOf(hub, c))} /></li>)}
      </ul>
      {view.at === 'form' && <EditDialog key={view.draft.id} hub={hub} draft={view.draft} set={set} onDone={close} />}
      {view.at === 'trash' && <TrashDialog hub={hub} onDone={close} />}
    </>
  );
}

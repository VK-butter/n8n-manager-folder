import { useMemo, useState } from 'preact/hooks';
import { AsciiGlyphCanvas } from './AsciiGlyphCanvas.js';
import {
  ActopusMark,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  ExternalIcon,
  FormIcon,
  LinkIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
  WebhookIcon,
} from './Icons.js';
import {
  CURRENT_HOUR,
  DAY_LABELS,
  type DashboardCategory,
} from './mock-data.js';
import type { VariantSharedProps } from './VariantA.js';

type DockFilter = 'all' | 'dashboards' | 'forms' | 'webhooks';

export function VariantC({
  triggers,
  dashboards,
  theme,
  asciiEnabled,
  onToggleActive,
  onTogglePinDashboard,
  onAddDashboard,
  onDeleteDashboard,
  onNotify,
}: VariantSharedProps) {
  const [search, setSearch] = useState('');
  const [slot, setSlot] = useState<{ day: number; hour: number } | null>(null);
  const [dockFilter, setDockFilter] = useState<DockFilter>('all');
  const [env, setEnv] = useState<'prod' | 'test'>('prod');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newCat, setNewCat] = useState<DashboardCategory>('dashboard');

  const schedules = useMemo(
    () => triggers.filter((t) => t.kind === 'schedule'),
    [triggers]
  );

  // 7x24 matrix of matching schedule entries
  const matrix = useMemo(() => {
    const grid: Array<Array<typeof schedules>> = Array.from({ length: 7 }, () =>
      Array.from({ length: 24 }, () => [])
    );
    for (const s of schedules) {
      if (!s.active) continue;
      for (const d of s.days ?? []) {
        for (const h of s.hours ?? []) {
          grid[d][h].push(s);
        }
      }
    }
    return grid;
  }, [schedules]);

  const queueItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      slot === null
        ? schedules
        : schedules.filter(
            (s) =>
              (s.days ?? []).includes(slot.day) &&
              (s.hours ?? []).includes(slot.hour)
          );
    return base
      .filter(
        (s) =>
          !q ||
          s.workflowName.toLowerCase().includes(q) ||
          s.folderName.toLowerCase().includes(q)
      )
      .sort((a, b) => (a.nextRunMinutes ?? 99999) - (b.nextRunMinutes ?? 99999));
  }, [schedules, slot, search]);

  const nextJob = schedules
    .filter((s) => s.active)
    .sort((a, b) => (a.nextRunMinutes ?? 99999) - (b.nextRunMinutes ?? 99999))[0];

  const endpoints = useMemo(() => {
    const q = search.trim().toLowerCase();
    return triggers.filter((t) => {
      if (!t.productionUrl) return false;
      if (dockFilter === 'dashboards') return false;
      if (dockFilter === 'forms' && t.kind !== 'form') return false;
      if (dockFilter === 'webhooks' && t.kind !== 'webhook' && t.kind !== 'chat') return false;
      if (
        q &&
        !t.workflowName.toLowerCase().includes(q) &&
        !(t.productionUrl ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [triggers, dockFilter, search]);

  const dockDashboards = useMemo(() => {
    if (dockFilter === 'forms' || dockFilter === 'webhooks') return [];
    const q = search.trim().toLowerCase();
    return [...dashboards]
      .filter((d) => !q || d.title.toLowerCase().includes(q) || d.url.toLowerCase().includes(q))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [dashboards, dockFilter, search]);

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    onNotify('Copied URL');
    window.setTimeout(() => setCopiedId((p) => (p === id ? null : p)), 1400);
  };

  const submitUrl = (e: Event) => {
    e.preventDefault();
    if (!newTitle.trim() || !newUrl.trim()) return;
    onAddDashboard({
      title: newTitle.trim(),
      url: newUrl.trim(),
      category: newCat,
      description: 'Saved in Launchpad Dock',
    });
    setNewTitle('');
    setNewUrl('');
    setDrawerOpen(false);
  };

  // Current simulated day = Wednesday (index 2)
  const TODAY_IDX = 2;

  return (
    <div class="hub-root variant-c">
      {/* Compact ASCII-framed command bar */}
      <header class="mc-header">
        <AsciiGlyphCanvas enabled={asciiEnabled} theme={theme} />
        <div class="mc-header-inner">
          <div class="hub-title-left">
            <ActopusMark size={24} />
            <h1 class="hub-h1">Actopus Ops Matrix</h1>
          </div>

          <div class="mc-pulse-pill tabular">
            <ClockIcon size={13} />
            <span>
              Next fire:{' '}
              <strong>{nextJob ? `${nextJob.workflowName} · ${nextJob.nextRuns?.[0]}` : 'None'}</strong>
            </span>
          </div>

          <label class="hub-search">
            <SearchIcon size={14} />
            <input
              type="text"
              placeholder="Search matrix & dock..."
              value={search}
              onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
            />
          </label>
        </div>
      </header>

      {/* Asymmetric 2-Column Mission Control */}
      <div class="mc-columns">
        {/* Left (~62%): 7x24 Weekly Schedule Matrix + Slot Queue */}
        <section class="mc-left">
          <div class="panel-surface">
            <div class="panel-head">
              <div>
                <h2 class="panel-title">7 × 24 Weekly Schedule Matrix</h2>
                <p class="panel-sub">
                  Spot recurring overlaps across days and hours. Click any cell to inspect.
                </p>
              </div>
              {slot && (
                <button type="button" class="btn-ghost" onClick={() => setSlot(null)}>
                  {DAY_LABELS[slot.day]} {String(slot.hour).padStart(2, '0')}:00 · Clear
                </button>
              )}
            </div>

            <div class="matrix-wrap">
              <div class="matrix-head-row">
                <div class="matrix-day-lbl" />
                {Array.from({ length: 24 }, (_, h) => (
                  <div
                    key={h}
                    class={`matrix-h-lbl tabular ${h === CURRENT_HOUR ? 'is-now' : ''}`}
                  >
                    {h % 2 === 0 ? String(h).padStart(2, '0') : ''}
                  </div>
                ))}
              </div>

              {DAY_LABELS.map((dayName, dayIdx) => (
                <div
                  key={dayName}
                  class={`matrix-row ${dayIdx === TODAY_IDX ? 'is-today' : ''}`}
                >
                  <div class="matrix-day-lbl">{dayName}</div>
                  {Array.from({ length: 24 }, (_, h) => {
                    const count = matrix[dayIdx][h].length;
                    const level = count === 0 ? 0 : count === 1 ? 1 : count === 2 ? 2 : 3;
                    const isSelected = slot?.day === dayIdx && slot?.hour === h;
                    const isNowCell = dayIdx === TODAY_IDX && h === CURRENT_HOUR;
                    return (
                      <button
                        key={h}
                        type="button"
                        class={`matrix-cell lvl-${level} ${isSelected ? 'is-selected' : ''} ${isNowCell ? 'is-now' : ''}`}
                        title={`${dayName} ${String(h).padStart(2, '0')}:00 — ${count} flow(s)`}
                        onClick={() =>
                          setSlot((prev) =>
                            prev?.day === dayIdx && prev?.hour === h
                              ? null
                              : { day: dayIdx, hour: h }
                          )
                        }
                      >
                        {count > 0 ? count : ''}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          <div class="panel-surface">
            <div class="panel-head">
              <h2 class="panel-title">
                {slot
                  ? `Scheduled in ${DAY_LABELS[slot.day]} ${String(slot.hour).padStart(2, '0')}:00`
                  : 'Chronological Upcoming Queue'}
              </h2>
              <span class="panel-meta tabular">{queueItems.length} flows</span>
            </div>

            <div class="queue-list">
              {queueItems.map((s) => (
                <div key={s.id} class={`queue-row ${!s.active ? 'is-paused' : ''}`}>
                  <div class="queue-left">
                    <span class="queue-time tabular">{s.nextRuns?.[0] ?? s.humanSchedule}</span>
                    <div>
                      <div class="cell-primary">{s.workflowName}</div>
                      <div class="cell-sub">
                        {s.folderName} · <code class="mono-inline">{s.cron}</code>
                      </div>
                    </div>
                  </div>
                  <div class="queue-right">
                    <button
                      type="button"
                      class={`status-pill ${s.active ? 'is-active' : 'is-draft'}`}
                      onClick={() => onToggleActive(s.id)}
                    >
                      <span class="status-dot" />
                      <span>{s.active ? 'Active' : 'Paused'}</span>
                    </button>
                    <button
                      type="button"
                      class="btn-row"
                      onClick={() => onNotify(`Stub: open /workflow/${s.workflowId}`)}
                    >
                      <ExternalIcon size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Right (~38%): Unified Launchpad & Endpoint Dock */}
        <aside class="mc-right">
          <div class="panel-surface dock-surface">
            <div class="panel-head">
              <h2 class="panel-title">Entrypoints &amp; URL Dock</h2>
              <div class="seg-group">
                <button
                  type="button"
                  class={`seg-btn ${env === 'prod' ? 'is-active' : ''}`}
                  onClick={() => setEnv('prod')}
                >
                  Prod
                </button>
                <button
                  type="button"
                  class={`seg-btn ${env === 'test' ? 'is-active' : ''}`}
                  onClick={() => setEnv('test')}
                >
                  Test
                </button>
              </div>
            </div>

            <div class="filter-bar">
              {(
                [
                  ['all', 'All'],
                  ['dashboards', 'Dashboards'],
                  ['forms', 'Forms'],
                  ['webhooks', 'Webhooks'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  class={`pill-filter ${dockFilter === k ? 'is-active' : ''}`}
                  onClick={() => setDockFilter(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {dockDashboards.length > 0 && (
              <div class="dock-section">
                <div class="dock-section-head">
                  <span>Custom Dashboards</span>
                  <button
                    type="button"
                    class="btn-row"
                    onClick={() => setDrawerOpen((v) => !v)}
                  >
                    <PlusIcon size={12} />
                    <span>Add URL</span>
                  </button>
                </div>

                {drawerOpen && (
                  <form class="dock-add-form" onSubmit={submitUrl}>
                    <input
                      class="form-input"
                      type="text"
                      placeholder="Dashboard title"
                      value={newTitle}
                      onInput={(e) => setNewTitle((e.target as HTMLInputElement).value)}
                      required
                    />
                    <input
                      class="form-input"
                      type="url"
                      placeholder="https://..."
                      value={newUrl}
                      onInput={(e) => setNewUrl((e.target as HTMLInputElement).value)}
                      required
                    />
                    <div class="dock-add-foot">
                      <select
                        class="form-input"
                        value={newCat}
                        onChange={(e) =>
                          setNewCat((e.target as HTMLSelectElement).value as DashboardCategory)
                        }
                      >
                        <option value="dashboard">Dashboard</option>
                        <option value="docs">Docs</option>
                        <option value="other">Other</option>
                      </select>
                      <button type="submit" class="btn-primary">
                        Save
                      </button>
                    </div>
                  </form>
                )}

                {dockDashboards.map((d) => (
                  <div key={d.id} class="dock-item">
                    <div class="dock-item-top">
                      <span class="dock-icon">
                        <LinkIcon size={13} />
                      </span>
                      <span class="dock-title">{d.title}</span>
                      <button
                        type="button"
                        class={`btn-icon-sq ${d.pinned ? 'is-pinned' : ''}`}
                        onClick={() => onTogglePinDashboard(d.id)}
                        title={d.pinned ? 'Unpin' : 'Pin'}
                      >
                        <PinIcon size={12} filled={d.pinned} />
                      </button>
                      <button
                        type="button"
                        class="btn-icon-sq btn-danger"
                        onClick={() => onDeleteDashboard(d.id)}
                        title="Delete"
                      >
                        <TrashIcon size={12} />
                      </button>
                    </div>
                    <div class="dock-item-bot">
                      <code class="dock-url">{d.url}</code>
                      <button
                        type="button"
                        class="btn-row"
                        onClick={() => handleCopy(d.id, d.url)}
                      >
                        {copiedId === d.id ? <CheckIcon size={11} /> : <CopyIcon size={11} />}
                      </button>
                      <button
                        type="button"
                        class="btn-row"
                        onClick={() => onNotify(`Stub: open ${d.url}`)}
                      >
                        <ExternalIcon size={11} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {endpoints.length > 0 && (
              <div class="dock-section">
                <div class="dock-section-head">
                  <span>n8n Entrypoints ({endpoints.length})</span>
                </div>
                {endpoints.map((ep) => {
                  const target =
                    env === 'prod' ? ep.productionUrl! : (ep.testUrl ?? ep.productionUrl!);
                  return (
                    <div key={ep.id} class="dock-item">
                      <div class="dock-item-top">
                        <span class="dock-icon">
                          {ep.kind === 'form' ? (
                            <FormIcon size={13} />
                          ) : (
                            <WebhookIcon size={13} />
                          )}
                        </span>
                        <span class="dock-title">{ep.workflowName}</span>
                        <span
                          class={`method-badge method-${(ep.httpMethod ?? 'POST').toLowerCase()}`}
                        >
                          {ep.httpMethod ?? 'POST'}
                        </span>
                      </div>
                      <div class="dock-item-bot">
                        <code class="dock-url">{target}</code>
                        <button
                          type="button"
                          class="btn-row"
                          onClick={() => handleCopy(`${ep.id}-${env}`, target)}
                        >
                          {copiedId === `${ep.id}-${env}` ? (
                            <CheckIcon size={11} />
                          ) : (
                            <CopyIcon size={11} />
                          )}
                        </button>
                        <button
                          type="button"
                          class="btn-row"
                          onClick={() => onNotify(`Stub: open /workflow/${ep.workflowId}`)}
                        >
                          <ExternalIcon size={11} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

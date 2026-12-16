import { useMemo, useState } from 'preact/hooks';
import { AsciiGlyphCanvas } from './AsciiGlyphCanvas.js';
import {
  ActopusMark,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  ExternalIcon,
  LinkIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
  XIcon,
} from './Icons.js';
import {
  CURRENT_HOUR,
  type DashboardCategory,
  type ProtoDashboardLink,
  type ProtoTriggerEntry,
} from './mock-data.js';
import type { VariantSharedProps } from './VariantA.js';

type RegistryFilter = 'all' | 'schedule' | 'form' | 'webhook' | 'dashboard' | 'other';

type Selection =
  | { kind: 'trigger'; id: string }
  | { kind: 'dashboard'; id: string };

export function VariantB({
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
  const [hoverHour, setHoverHour] = useState<number | null>(null);
  const [filter, setFilter] = useState<RegistryFilter>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Selection>({ kind: 'trigger', id: 'tr-1' });
  const [urlMode, setUrlMode] = useState<'prod' | 'test'>('prod');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newCat, setNewCat] = useState<DashboardCategory>('dashboard');

  const schedules = useMemo(
    () => triggers.filter((t) => t.kind === 'schedule'),
    [triggers]
  );

  const q = search.trim().toLowerCase();

  const filteredTriggers = useMemo(() => {
    if (filter === 'dashboard') return [];
    return triggers.filter((t) => {
      if (filter === 'schedule' && t.kind !== 'schedule') return false;
      if (filter === 'form' && t.kind !== 'form') return false;
      if (filter === 'webhook' && t.kind !== 'webhook' && t.kind !== 'chat') return false;
      if (filter === 'other' && ['schedule', 'form', 'webhook', 'chat'].includes(t.kind)) {
        return false;
      }
      if (
        q &&
        !t.workflowName.toLowerCase().includes(q) &&
        !t.folderName.toLowerCase().includes(q) &&
        !(t.productionUrl ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [triggers, filter, q]);

  const filteredDashboards = useMemo(() => {
    if (filter !== 'all' && filter !== 'dashboard') return [];
    return dashboards.filter(
      (d) => !q || d.title.toLowerCase().includes(q) || d.url.toLowerCase().includes(q)
    );
  }, [dashboards, filter, q]);

  const selectedTrigger: ProtoTriggerEntry | undefined =
    selected.kind === 'trigger'
      ? triggers.find((t) => t.id === selected.id) ?? triggers[0]
      : undefined;
  const selectedDash: ProtoDashboardLink | undefined =
    selected.kind === 'dashboard'
      ? dashboards.find((d) => d.id === selected.id)
      : undefined;

  const copyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    onNotify('Copied to clipboard');
    window.setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 1400);
  };

  const handleAdd = (e: Event) => {
    e.preventDefault();
    if (!newTitle.trim() || !newUrl.trim()) return;
    onAddDashboard({
      title: newTitle.trim(),
      url: newUrl.trim(),
      category: newCat,
      description: 'Added via Command Hub',
    });
    setNewTitle('');
    setNewUrl('');
    setShowAdd(false);
  };

  const hourRatio = hoverHour !== null ? (hoverHour + 0.5) / 24 : null;

  return (
    <div class="hub-root variant-b">
      {/* Top 24h Horizontal Swimlane Gantt with synced ASCII crosshair */}
      <section class="swimlane-hero">
        <AsciiGlyphCanvas
          enabled={asciiEnabled}
          theme={theme}
          highlightColumnRatio={hourRatio}
        />
        <div class="swimlane-inner">
          <div class="swimlane-topbar">
            <div class="hub-title-left">
              <ActopusMark size={24} />
              <h1 class="hub-h1">24h Automation Swimlane</h1>
            </div>
            <div class="swimlane-legend">
              <span class="legend-item">
                <span class="pip-sample is-active" /> Active fire
              </span>
              <span class="legend-item">
                <span class="pip-sample is-paused" /> Paused
              </span>
              <span class="legend-item tabular">
                {hoverHour !== null
                  ? `Inspecting ${String(hoverHour).padStart(2, '0')}:00`
                  : `Now ${String(CURRENT_HOUR).padStart(2, '0')}:23 (Asia/Bangkok)`}
              </span>
            </div>
          </div>

          <div class="gantt-grid">
            {/* Hour ruler */}
            <div class="gantt-row gantt-ruler">
              <div class="gantt-label-col">Scheduled Flow</div>
              <div class="gantt-hours-col">
                {Array.from({ length: 24 }, (_, h) => (
                  <div
                    key={h}
                    class={`gantt-hour-head tabular ${h === CURRENT_HOUR ? 'is-now' : ''} ${hoverHour === h ? 'is-hover' : ''}`}
                    onMouseEnter={() => setHoverHour(h)}
                    onMouseLeave={() => setHoverHour(null)}
                  >
                    {String(h).padStart(2, '0')}
                  </div>
                ))}
              </div>
            </div>

            {/* Swimlane rows */}
            {schedules.map((s) => {
              const isSelected = selected.kind === 'trigger' && selected.id === s.id;
              const hourSet = new Set(s.hours ?? []);
              return (
                <div
                  key={s.id}
                  class={`gantt-row gantt-track ${isSelected ? 'is-selected' : ''} ${!s.active ? 'is-paused' : ''}`}
                  onClick={() => setSelected({ kind: 'trigger', id: s.id })}
                >
                  <div class="gantt-label-col">
                    <span class={`track-dot ${s.active ? 'is-active' : ''}`} />
                    <span class="track-name">{s.workflowName}</span>
                    <span class="track-cron tabular">{s.cron}</span>
                  </div>
                  <div class="gantt-hours-col">
                    {Array.from({ length: 24 }, (_, h) => {
                      const fires = hourSet.has(h);
                      return (
                        <div
                          key={h}
                          class={`gantt-cell ${h === CURRENT_HOUR ? 'is-now' : ''} ${hoverHour === h ? 'is-hover' : ''}`}
                          onMouseEnter={() => setHoverHour(h)}
                          onMouseLeave={() => setHoverHour(null)}
                          title={`${s.workflowName} at ${String(h).padStart(2, '0')}:00`}
                        >
                          {fires && (
                            <span
                              class={`gantt-pip ${s.active ? 'is-active' : 'is-paused'}`}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Master-Detail Split Workspace */}
      <section class="split-workspace">
        <div class="split-master">
          <div class="master-toolbar">
            <label class="hub-search">
              <SearchIcon size={14} />
              <input
                type="text"
                placeholder="Search triggers, forms, webhooks, dashboards..."
                value={search}
                onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
              />
            </label>
            <button
              type="button"
              class="btn-primary"
              onClick={() => setShowAdd((v) => !v)}
            >
              <PlusIcon size={14} />
              <span>Add URL</span>
            </button>
          </div>

          <div class="filter-bar">
            {(
              [
                ['all', 'All'],
                ['schedule', 'Schedules'],
                ['form', 'Forms'],
                ['webhook', 'Webhooks & Chat'],
                ['dashboard', 'Dashboards'],
                ['other', 'Internal Triggers'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                class={`pill-filter ${filter === k ? 'is-active' : ''}`}
                onClick={() => setFilter(k)}
              >
                {label}
              </button>
            ))}
          </div>

          {showAdd && (
            <form class="add-url-inline" onSubmit={handleAdd}>
              <input
                class="form-input"
                type="text"
                placeholder="Dashboard title"
                value={newTitle}
                onInput={(e) => setNewTitle((e.target as HTMLInputElement).value)}
                required
              />
              <input
                class="form-input form-input-wide"
                type="url"
                placeholder="https://grafana.internal/..."
                value={newUrl}
                onInput={(e) => setNewUrl((e.target as HTMLInputElement).value)}
                required
              />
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
              <button type="button" class="btn-icon-sq" onClick={() => setShowAdd(false)}>
                <XIcon size={13} />
              </button>
            </form>
          )}

          <div class="registry-list">
            {filteredTriggers.map((item) => {
              const isSelected = selected.kind === 'trigger' && selected.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  class={`registry-row ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => setSelected({ kind: 'trigger', id: item.id })}
                >
                  <span class={`kind-badge kind-${item.kind}`}>{item.kind}</span>
                  <span class="reg-main">
                    <span class="reg-title">{item.workflowName}</span>
                    <span class="reg-meta">
                      {item.folderName} · {item.humanSchedule ?? item.productionUrl ?? item.nodeName}
                    </span>
                  </span>
                  <span class="reg-right tabular">
                    {item.nextRuns?.[0] ?? item.httpMethod ?? item.lastTriggered}
                  </span>
                </button>
              );
            })}

            {filteredDashboards.map((dash) => {
              const isSelected = selected.kind === 'dashboard' && selected.id === dash.id;
              return (
                <button
                  key={dash.id}
                  type="button"
                  class={`registry-row ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => setSelected({ kind: 'dashboard', id: dash.id })}
                >
                  <span class="kind-badge kind-dashboard">URL</span>
                  <span class="reg-main">
                    <span class="reg-title">{dash.title}</span>
                    <span class="reg-meta">{dash.url}</span>
                  </span>
                  <span class="reg-right">
                    {dash.pinned && <PinIcon size={12} filled />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sticky Live Inspector Rail */}
        <aside class="split-inspector" aria-label="Live Inspector">
          {selectedTrigger && (
            <div class="inspector-card">
              <div class="insp-head">
                <div>
                  <span class={`kind-badge kind-${selectedTrigger.kind}`}>
                    {selectedTrigger.kind}
                  </span>
                  <h2 class="insp-title">{selectedTrigger.workflowName}</h2>
                  <p class="insp-sub">
                    {selectedTrigger.folderName} · {selectedTrigger.nodeName}
                  </p>
                </div>
                <button
                  type="button"
                  class={`status-pill ${selectedTrigger.active ? 'is-active' : 'is-draft'}`}
                  onClick={() => onToggleActive(selectedTrigger.id)}
                >
                  <span class="status-dot" />
                  <span>{selectedTrigger.active ? 'Active' : 'Paused'}</span>
                </button>
              </div>

              {selectedTrigger.kind === 'schedule' && (
                <div class="insp-section">
                  <div class="insp-label">Schedule &amp; Upcoming Runs</div>
                  <div class="insp-kv">
                    <span>Expression</span>
                    <code class="mono-pill">{selectedTrigger.cron}</code>
                  </div>
                  <div class="insp-kv">
                    <span>Rule</span>
                    <span>{selectedTrigger.humanSchedule}</span>
                  </div>
                  <div class="insp-kv">
                    <span>Timezone</span>
                    <span class="tabular">{selectedTrigger.timezone}</span>
                  </div>
                  <ul class="next-runs-list">
                    {(selectedTrigger.nextRuns ?? []).map((nr, i) => (
                      <li key={i} class="tabular">
                        <ClockIcon size={12} />
                        <span>{nr}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedTrigger.productionUrl && (
                <div class="insp-section">
                  <div class="insp-head-inline">
                    <span class="insp-label">Endpoint URL</span>
                    <div class="seg-group">
                      <button
                        type="button"
                        class={`seg-btn ${urlMode === 'prod' ? 'is-active' : ''}`}
                        onClick={() => setUrlMode('prod')}
                      >
                        Prod
                      </button>
                      <button
                        type="button"
                        class={`seg-btn ${urlMode === 'test' ? 'is-active' : ''}`}
                        onClick={() => setUrlMode('test')}
                      >
                        Test
                      </button>
                    </div>
                  </div>
                  {(() => {
                    const activeUrl =
                      urlMode === 'prod'
                        ? selectedTrigger.productionUrl!
                        : (selectedTrigger.testUrl ?? selectedTrigger.productionUrl!);
                    const curlCmd = `curl -X ${selectedTrigger.httpMethod ?? 'POST'} "${activeUrl}" -H "Content-Type: application/json" -d '{"source":"actopus"}'`;
                    return (
                      <>
                        <div class="code-box">
                          <code>{activeUrl}</code>
                          <button
                            type="button"
                            class="btn-row"
                            onClick={() => copyText('url', activeUrl)}
                          >
                            {copiedKey === 'url' ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                          </button>
                        </div>
                        <div class="insp-label" style={{ marginTop: '10px' }}>
                          Quick curl
                        </div>
                        <div class="code-box code-box-pre">
                          <code>{curlCmd}</code>
                          <button
                            type="button"
                            class="btn-row"
                            onClick={() => copyText('curl', curlCmd)}
                          >
                            {copiedKey === 'curl' ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              <div class="insp-section">
                <div class="insp-label">Metadata</div>
                <div class="insp-kv">
                  <span>Node Type</span>
                  <code class="mono-inline">{selectedTrigger.nodeType}</code>
                </div>
                <div class="insp-kv">
                  <span>Auth</span>
                  <span>{selectedTrigger.authType ?? 'Internal'}</span>
                </div>
                <div class="insp-kv">
                  <span>Last Triggered</span>
                  <span class="tabular">{selectedTrigger.lastTriggered ?? '—'}</span>
                </div>
              </div>

              <div class="insp-actions">
                <button
                  type="button"
                  class="btn-primary"
                  onClick={() =>
                    onNotify(`Stub: open /workflow/${selectedTrigger.workflowId}`)
                  }
                >
                  <span>Open in Workflow Editor</span>
                  <ExternalIcon size={13} />
                </button>
              </div>
            </div>
          )}

          {selectedDash && (
            <div class="inspector-card">
              <div class="insp-head">
                <div>
                  <span class="kind-badge kind-dashboard">{selectedDash.category}</span>
                  <h2 class="insp-title">{selectedDash.title}</h2>
                  <p class="insp-sub">{selectedDash.description}</p>
                </div>
                <button
                  type="button"
                  class={`btn-icon-sq ${selectedDash.pinned ? 'is-pinned' : ''}`}
                  onClick={() => onTogglePinDashboard(selectedDash.id)}
                >
                  <PinIcon size={13} filled={selectedDash.pinned} />
                </button>
              </div>

              <div class="insp-section">
                <div class="insp-label">Destination URL</div>
                <div class="code-box">
                  <code>{selectedDash.url}</code>
                  <button
                    type="button"
                    class="btn-row"
                    onClick={() => copyText('dash', selectedDash.url)}
                  >
                    {copiedKey === 'dash' ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                  </button>
                </div>
              </div>

              <div class="insp-actions">
                <button
                  type="button"
                  class="btn-primary"
                  onClick={() => onNotify(`Stub: open ${selectedDash.url}`)}
                >
                  <LinkIcon size={13} />
                  <span>Launch Dashboard</span>
                  <ExternalIcon size={13} />
                </button>
                <button
                  type="button"
                  class="btn-ghost btn-danger"
                  onClick={() => {
                    onDeleteDashboard(selectedDash.id);
                    setSelected({ kind: 'trigger', id: 'tr-1' });
                  }}
                >
                  <TrashIcon size={13} />
                </button>
              </div>
            </div>
          )}
        </aside>
      </section>
    </div>
  );
}

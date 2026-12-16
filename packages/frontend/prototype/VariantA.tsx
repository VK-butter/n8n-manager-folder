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
  ZapIcon,
} from './Icons.js';
import {
  CURRENT_HOUR,
  type DashboardCategory,
  type ProtoDashboardLink,
  type ProtoTriggerEntry,
  type TriggerKind,
} from './mock-data.js';

export interface VariantSharedProps {
  triggers: ProtoTriggerEntry[];
  dashboards: ProtoDashboardLink[];
  theme: 'dark' | 'light';
  asciiEnabled: boolean;
  onToggleActive: (id: string) => void;
  onTogglePinDashboard: (id: string) => void;
  onAddDashboard: (input: {
    title: string;
    url: string;
    category: DashboardCategory;
    description: string;
  }) => void;
  onDeleteDashboard: (id: string) => void;
  onNotify: (msg: string) => void;
}

type HubTab = 'schedule' | 'triggers' | 'urls';

const TRIGGER_LABELS: Record<TriggerKind, string> = {
  schedule: 'Schedule',
  form: 'Form',
  webhook: 'Webhook',
  chat: 'Chat',
  subworkflow: 'Sub-workflow',
  error: 'Error',
  'app-event': 'App Event',
};

export function VariantA({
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
  const [tab, setTab] = useState<HubTab>('schedule');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused'>('all');
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [kindFilter, setKindFilter] = useState<'all' | TriggerKind>('all');
  const [urlEnv, setUrlEnv] = useState<'prod' | 'test'>('prod');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [addingLink, setAddingLink] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newCat, setNewCat] = useState<DashboardCategory>('dashboard');
  const [newDesc, setNewDesc] = useState('');

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    onNotify(`Copied URL to clipboard`);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1400);
  };

  const q = search.trim().toLowerCase();
  const matchesFilter = (t: ProtoTriggerEntry) => {
    if (statusFilter === 'active' && !t.active) return false;
    if (statusFilter === 'paused' && t.active) return false;
    if (
      q &&
      !t.workflowName.toLowerCase().includes(q) &&
      !t.folderName.toLowerCase().includes(q) &&
      !t.nodeName.toLowerCase().includes(q) &&
      !(t.productionUrl ?? '').toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  };

  const schedules = useMemo(
    () => triggers.filter((t) => t.kind === 'schedule' && matchesFilter(t)),
    [triggers, q, statusFilter]
  );

  const hourBuckets = useMemo(() => {
    const counts = Array.from({ length: 24 }, () => 0);
    for (const s of schedules) {
      if (!s.active) continue;
      for (const h of s.hours ?? []) {
        counts[h] += 1;
      }
    }
    return counts;
  }, [schedules]);

  const maxBucket = Math.max(1, ...hourBuckets);

  const visibleSchedules = useMemo(() => {
    const list =
      selectedHour === null
        ? schedules
        : schedules.filter((s) => (s.hours ?? []).includes(selectedHour));
    return [...list].sort(
      (a, b) => (a.nextRunMinutes ?? 99999) - (b.nextRunMinutes ?? 99999)
    );
  }, [schedules, selectedHour]);

  const triggerEntries = useMemo(
    () =>
      triggers.filter((t) => {
        if (!matchesFilter(t)) return false;
        if (kindFilter !== 'all' && t.kind !== kindFilter) return false;
        return true;
      }),
    [triggers, q, statusFilter, kindFilter]
  );

  const endpoints = useMemo(
    () =>
      triggers.filter(
        (t) => Boolean(t.productionUrl) && matchesFilter(t)
      ),
    [triggers, q, statusFilter]
  );

  const visibleDashboards = useMemo(
    () =>
      dashboards.filter(
        (d) =>
          !q ||
          d.title.toLowerCase().includes(q) ||
          d.url.toLowerCase().includes(q) ||
          d.description.toLowerCase().includes(q)
      ),
    [dashboards, q]
  );

  const submitLink = (e: Event) => {
    e.preventDefault();
    if (!newTitle.trim() || !newUrl.trim()) return;
    onAddDashboard({
      title: newTitle.trim(),
      url: newUrl.trim(),
      category: newCat,
      description: newDesc.trim() || 'Custom external destination',
    });
    setNewTitle('');
    setNewUrl('');
    setNewDesc('');
    setAddingLink(false);
  };

  const activeScheduleCount = triggers.filter((t) => t.kind === 'schedule' && t.active).length;
  const formCount = triggers.filter((t) => t.kind === 'form').length;
  const endpointCount = triggers.filter((t) => Boolean(t.productionUrl)).length;

  return (
    <div class="hub-root variant-a">
      {/* Header band with subtle interactive ASCII backdrop */}
      <header class="hub-hero-band">
        <AsciiGlyphCanvas enabled={asciiEnabled} theme={theme} />
        <div class="hub-hero-inner">
          <div class="hub-title-row">
            <div class="hub-title-left">
              <ActopusMark size={26} />
              <h1 class="hub-h1">Actopus Command Hub</h1>
            </div>
            <div class="hub-controls-row">
              <label class="hub-search">
                <SearchIcon size={14} />
                <input
                  type="text"
                  placeholder="Filter flows, triggers, URLs..."
                  value={search}
                  onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
                />
              </label>
              <div class="seg-group" role="group" aria-label="Workflow status filter">
                {(['all', 'active', 'paused'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    class={`seg-btn ${statusFilter === s ? 'is-active' : ''}`}
                    onClick={() => setStatusFilter(s)}
                  >
                    {s === 'all' ? 'All' : s === 'active' ? 'Active' : 'Paused'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Hairline-separated telemetry strip (no generic 4-card grid) */}
          <div class="telemetry-strip">
            <div class="telemetry-cell">
              <span class="telemetry-val tabular">{activeScheduleCount}</span>
              <span class="telemetry-lbl">Active schedules</span>
            </div>
            <div class="telemetry-cell">
              <span class="telemetry-val tabular">{triggers.length}</span>
              <span class="telemetry-lbl">Total triggers</span>
            </div>
            <div class="telemetry-cell">
              <span class="telemetry-val tabular">{formCount}</span>
              <span class="telemetry-lbl">Intake forms</span>
            </div>
            <div class="telemetry-cell">
              <span class="telemetry-val tabular">{endpointCount}</span>
              <span class="telemetry-lbl">Discovered URLs</span>
            </div>
            <div class="telemetry-cell">
              <span class="telemetry-val tabular">{dashboards.length}</span>
              <span class="telemetry-lbl">Saved dashboards</span>
            </div>
            <div class="telemetry-cell telemetry-tz">
              <span class="telemetry-val tabular">16:23</span>
              <span class="telemetry-lbl">Asia/Bangkok</span>
            </div>
          </div>

          {/* 3-Tab navigation */}
          <nav class="hub-tabs" aria-label="Command Hub sections">
            <button
              type="button"
              class={`hub-tab ${tab === 'schedule' ? 'is-active' : ''}`}
              onClick={() => setTab('schedule')}
            >
              <ClockIcon size={14} />
              <span>Schedule Timeline</span>
              <span class="tab-count tabular">{schedules.length}</span>
            </button>
            <button
              type="button"
              class={`hub-tab ${tab === 'triggers' ? 'is-active' : ''}`}
              onClick={() => setTab('triggers')}
            >
              <ZapIcon size={14} />
              <span>Triggers &amp; Forms</span>
              <span class="tab-count tabular">{triggers.length}</span>
            </button>
            <button
              type="button"
              class={`hub-tab ${tab === 'urls' ? 'is-active' : ''}`}
              onClick={() => setTab('urls')}
            >
              <LinkIcon size={14} />
              <span>Webhooks &amp; Dashboards</span>
              <span class="tab-count tabular">{endpoints.length + dashboards.length}</span>
            </button>
          </nav>
        </div>
      </header>

      <div class="hub-body">
        {tab === 'schedule' && (
          <section class="tab-panel">
            <div class="panel-surface">
              <div class="panel-head">
                <div>
                  <h2 class="panel-title">24-Hour Execution Density</h2>
                  <p class="panel-sub">
                    Click any hour bar to inspect workflows scheduled in that window.
                  </p>
                </div>
                {selectedHour !== null && (
                  <button
                    type="button"
                    class="btn-ghost"
                    onClick={() => setSelectedHour(null)}
                  >
                    Showing {String(selectedHour).padStart(2, '0')}:00 · Clear
                  </button>
                )}
              </div>

              <div class="heatmap-24h" role="group" aria-label="24-hour schedule density">
                {hourBuckets.map((count, hour) => {
                  const pct = count === 0 ? 6 : Math.round((count / maxBucket) * 100);
                  const isNow = hour === CURRENT_HOUR;
                  const isSelected = selectedHour === hour;
                  return (
                    <button
                      key={hour}
                      type="button"
                      class={`hm-col ${isNow ? 'is-now' : ''} ${isSelected ? 'is-selected' : ''} ${count === 0 ? 'is-empty' : ''}`}
                      onClick={() =>
                        setSelectedHour((prev) => (prev === hour ? null : hour))
                      }
                      title={`${String(hour).padStart(2, '0')}:00 — ${count} active schedule(s)`}
                    >
                      <span class="hm-count tabular">{count > 0 ? count : ''}</span>
                      <span class="hm-track">
                        <span class="hm-bar" style={{ height: `${pct}%` }} />
                      </span>
                      <span class="hm-hour tabular">{String(hour).padStart(2, '0')}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div class="panel-surface">
              <div class="panel-head">
                <h2 class="panel-title">
                  Scheduled Workflows{' '}
                  <span class="muted-count tabular">({visibleSchedules.length})</span>
                </h2>
                <span class="panel-meta">Sorted by next run</span>
              </div>

              <div class="data-table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Workflow</th>
                      <th>Folder</th>
                      <th>Schedule</th>
                      <th>Cron</th>
                      <th>Next Run</th>
                      <th>State</th>
                      <th class="col-actions">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleSchedules.map((item) => (
                      <tr key={item.id} class={!item.active ? 'is-paused' : ''}>
                        <td>
                          <div class="cell-primary">{item.workflowName}</div>
                          <div class="cell-sub">{item.nodeName}</div>
                        </td>
                        <td>
                          <span class="folder-tag">{item.folderName}</span>
                        </td>
                        <td>{item.humanSchedule}</td>
                        <td>
                          <code class="mono-pill">{item.cron}</code>
                        </td>
                        <td class="tabular">{item.nextRuns?.[0] ?? '—'}</td>
                        <td>
                          <button
                            type="button"
                            class={`status-pill ${item.active ? 'is-active' : 'is-draft'}`}
                            onClick={() => onToggleActive(item.id)}
                          >
                            <span class="status-dot" />
                            <span>{item.active ? 'Active' : 'Paused'}</span>
                          </button>
                        </td>
                        <td class="col-actions">
                          <button
                            type="button"
                            class="btn-row"
                            onClick={() =>
                              onNotify(`Stub: open /workflow/${item.workflowId}`)
                            }
                          >
                            <span>Open</span>
                            <ExternalIcon size={12} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {tab === 'triggers' && (
          <section class="tab-panel">
            <div class="filter-bar">
              {(['all', 'form', 'webhook', 'schedule', 'chat', 'app-event', 'subworkflow', 'error'] as const).map(
                (k) => (
                  <button
                    key={k}
                    type="button"
                    class={`pill-filter ${kindFilter === k ? 'is-active' : ''}`}
                    onClick={() => setKindFilter(k)}
                  >
                    {k === 'all' ? 'All Entrypoints' : TRIGGER_LABELS[k]}
                  </button>
                )
              )}
            </div>

            <div class="panel-surface">
              <div class="data-table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Workflow &amp; Entrypoint</th>
                      <th>Folder</th>
                      <th>Auth / Rule</th>
                      <th>Last Activity</th>
                      <th class="col-actions">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {triggerEntries.map((item) => (
                      <tr key={item.id} class={!item.active ? 'is-paused' : ''}>
                        <td>
                          <span class={`kind-badge kind-${item.kind}`}>
                            {TRIGGER_LABELS[item.kind]}
                          </span>
                        </td>
                        <td>
                          <div class="cell-primary">
                            {item.formTitle ? `${item.workflowName} · ${item.formTitle}` : item.workflowName}
                          </div>
                          <div class="cell-sub">
                            {item.formSummary ?? `${item.nodeName} (${item.nodeType})`}
                          </div>
                        </td>
                        <td>
                          <span class="folder-tag">{item.folderName}</span>
                        </td>
                        <td>
                          <span class="mono-inline">
                            {item.cron ?? item.authType ?? 'Internal'}
                          </span>
                        </td>
                        <td class="tabular">{item.lastTriggered ?? '—'}</td>
                        <td class="col-actions">
                          <div class="row-btn-group">
                            {item.productionUrl && (
                              <button
                                type="button"
                                class="btn-row"
                                onClick={() => handleCopy(item.id, item.productionUrl!)}
                              >
                                {copiedId === item.id ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                                <span>{copiedId === item.id ? 'Copied' : 'Copy URL'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              class="btn-row"
                              onClick={() =>
                                onNotify(`Stub: open /workflow/${item.workflowId}`)
                              }
                            >
                              <span>Editor</span>
                              <ExternalIcon size={12} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {tab === 'urls' && (
          <section class="tab-panel">
            <div class="panel-surface">
              <div class="panel-head">
                <div>
                  <h2 class="panel-title">Auto-Discovered n8n Endpoints</h2>
                  <p class="panel-sub">
                    Webhooks, Form Trigger URLs, and Chat entrypoints extracted from workflows.
                  </p>
                </div>
                <div class="seg-group" role="group" aria-label="Webhook URL environment">
                  <button
                    type="button"
                    class={`seg-btn ${urlEnv === 'prod' ? 'is-active' : ''}`}
                    onClick={() => setUrlEnv('prod')}
                  >
                    Production
                  </button>
                  <button
                    type="button"
                    class={`seg-btn ${urlEnv === 'test' ? 'is-active' : ''}`}
                    onClick={() => setUrlEnv('test')}
                  >
                    Test URL
                  </button>
                </div>
              </div>

              <div class="endpoint-list">
                {endpoints.map((ep) => {
                  const targetUrl =
                    urlEnv === 'prod' ? ep.productionUrl! : (ep.testUrl ?? ep.productionUrl!);
                  return (
                    <div key={ep.id} class="endpoint-row">
                      <div class="ep-left">
                        <span class={`method-badge method-${(ep.httpMethod ?? 'POST').toLowerCase()}`}>
                          {ep.httpMethod ?? 'POST'}
                        </span>
                        <span class="ep-icon">
                          {ep.kind === 'form' ? <FormIcon size={14} /> : <WebhookIcon size={14} />}
                        </span>
                        <div>
                          <div class="cell-primary">
                            {ep.workflowName}
                            {!ep.active && <span class="muted-tag">Paused</span>}
                          </div>
                          <code class="ep-url">{targetUrl}</code>
                        </div>
                      </div>
                      <div class="ep-right">
                        <span class="auth-pill">{ep.authType ?? 'None'}</span>
                        <button
                          type="button"
                          class="btn-row"
                          onClick={() => handleCopy(`${ep.id}-${urlEnv}`, targetUrl)}
                        >
                          {copiedId === `${ep.id}-${urlEnv}` ? (
                            <CheckIcon size={12} />
                          ) : (
                            <CopyIcon size={12} />
                          )}
                          <span>{copiedId === `${ep.id}-${urlEnv}` ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          class="btn-row"
                          onClick={() => onNotify(`Stub: open ${targetUrl}`)}
                        >
                          <ExternalIcon size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div class="panel-surface">
              <div class="panel-head">
                <div>
                  <h2 class="panel-title">Saved Dashboard &amp; Ops URLs</h2>
                  <p class="panel-sub">
                    External monitoring, BI dashboards, and team portals stored in Folder Service.
                  </p>
                </div>
                <button
                  type="button"
                  class="btn-primary"
                  onClick={() => setAddingLink((v) => !v)}
                >
                  <PlusIcon size={14} />
                  <span>{addingLink ? 'Cancel' : 'Add Dashboard URL'}</span>
                </button>
              </div>

              {addingLink && (
                <form class="add-url-form" onSubmit={submitLink}>
                  <input
                    class="form-input"
                    type="text"
                    placeholder="Title (e.g. Grafana Workers)"
                    value={newTitle}
                    onInput={(e) => setNewTitle((e.target as HTMLInputElement).value)}
                    required
                  />
                  <input
                    class="form-input form-input-wide"
                    type="url"
                    placeholder="https://..."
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
                  <input
                    class="form-input"
                    type="text"
                    placeholder="Short note (optional)"
                    value={newDesc}
                    onInput={(e) => setNewDesc((e.target as HTMLInputElement).value)}
                  />
                  <button type="submit" class="btn-primary">
                    Save
                  </button>
                </form>
              )}

              <div class="endpoint-list">
                {visibleDashboards.map((link) => (
                  <div key={link.id} class="endpoint-row">
                    <div class="ep-left">
                      <span class="ep-icon">
                        <LinkIcon size={14} />
                      </span>
                      <div>
                        <div class="cell-primary">
                          {link.title}
                          {link.folderName && <span class="folder-tag">{link.folderName}</span>}
                        </div>
                        <div class="cell-sub">{link.description}</div>
                        <code class="ep-url">{link.url}</code>
                      </div>
                    </div>
                    <div class="ep-right">
                      <button
                        type="button"
                        class={`btn-icon-sq ${link.pinned ? 'is-pinned' : ''}`}
                        title={link.pinned ? 'Unpin' : 'Pin'}
                        onClick={() => onTogglePinDashboard(link.id)}
                      >
                        <PinIcon size={13} filled={link.pinned} />
                      </button>
                      <button
                        type="button"
                        class="btn-row"
                        onClick={() => handleCopy(link.id, link.url)}
                      >
                        {copiedId === link.id ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                        <span>{copiedId === link.id ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        class="btn-row"
                        onClick={() => onNotify(`Stub: open ${link.url}`)}
                      >
                        <span>Open</span>
                        <ExternalIcon size={12} />
                      </button>
                      <button
                        type="button"
                        class="btn-icon-sq btn-danger"
                        title="Delete URL"
                        onClick={() => onDeleteDashboard(link.id)}
                      >
                        <TrashIcon size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

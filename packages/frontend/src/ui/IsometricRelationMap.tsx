import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  computeIsometricLayout,
  getBlockFaces,
  isoProject,
  type ProjectedNode,
  type RelationGraphEdge,
  type RelationGraphNode,
  type RelationGraphResult,
} from '../domain/relation-graph.js';
import { Database, ExternalLink, KeyRound, Pause, Play, RotateCcw, ZoomIn, ZoomOut } from './Icons.js';

interface IsometricRelationMapProps {
  graph: RelationGraphResult;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  onOpenWorkflow: (workflowId: string) => void;
  showDataTables: boolean;
  showCredentials: boolean;
  onToggleDataTables: () => void;
  onToggleCredentials: () => void;
  dataTableCount: number;
  credentialCount: number;
  mode: 'split' | 'map';
}

const EDGE_META: Record<
  RelationGraphEdge['kind'],
  { strokeVar: string; packetColor: string; dashed: boolean; speed: number }
> = {
  workflowCall: {
    strokeVar: 'var(--accent)',
    packetColor: '#d97757',
    dashed: false,
    speed: 0.34,
  },
  errorWorkflow: {
    strokeVar: 'var(--status-paused)',
    packetColor: '#f59e0b',
    dashed: true,
    speed: 0.24,
  },
  dataTableId: {
    strokeVar: 'var(--status-running)',
    packetColor: '#38bdf8',
    dashed: false,
    speed: 0.27,
  },
  credentialId: {
    strokeVar: 'var(--iso-cred-stroke)',
    packetColor: '#a78bfa',
    dashed: true,
    speed: 0.22,
  },
};

function truncateLabel(name: string, max = 20): string {
  if (name.length <= max) return name;
  return `${name.slice(0, max - 1)}…`;
}

export function IsometricRelationMap(props: IsometricRelationMapProps) {
  const {
    graph,
    selectedNodeId,
    onSelectNode,
    onOpenWorkflow,
    showDataTables,
    showCredentials,
    onToggleDataTables,
    onToggleCredentials,
    dataTableCount,
    credentialCount,
    mode,
  } = props;

  const prefersReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [paused, setPaused] = useState<boolean>(prefersReduced);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [failedIcons, setFailedIcons] = useState<Set<string>>(() => new Set());
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0, moved: false });
  const packetCircleRefs = useRef<Map<string, SVGCircleElement>>(new Map());

  const viewWidth = 880;
  const viewHeight = mode === 'map' ? 460 : 300;

  // Deterministic centered diamond layout from layered coordinates.
  const layout = useMemo(
    () => computeIsometricLayout(graph.nodes, viewWidth, viewHeight),
    [graph.nodes, viewHeight],
  );

  const nodeById = useMemo(
    () => new Map(layout.nodes.map((n) => [n.node.id, n])),
    [layout.nodes],
  );

  // Each cable is one quadratic curve: start, bend, end.
  const curves = useMemo(() => {
    const map = new Map<string, { x0: number; y0: number; cx: number; cy: number; x1: number; y1: number }>();
    for (const edge of graph.edges) {
      const src = nodeById.get(edge.source);
      const dst = nodeById.get(edge.target);
      if (!src || !dst) continue;
      const start = isoProject(src.gx, src.gy, 14);
      const end = isoProject(dst.gx, dst.gy, 14);
      map.set(edge.id, {
        x0: start.x, y0: start.y, x1: end.x, y1: end.y,
        cx: (start.x + end.x) / 2,
        cy: (start.y + end.y) / 2 - (edge.kind === 'errorWorkflow' ? 24 : 14),
      });
    }
    return map;
  }, [graph.edges, nodeById]);

  const focusId = hoveredId ?? selectedNodeId;
  const incidentEdgeIds = useMemo(() => {
    if (!focusId) return new Set<string>();
    return new Set(
      graph.edges
        .filter((e) => e.source === focusId || e.target === focusId)
        .map((e) => e.id),
    );
  }, [graph.edges, focusId]);

  const connectedNodeIds = useMemo(() => {
    if (!focusId) return new Set<string>();
    const set = new Set<string>([focusId]);
    for (const e of graph.edges) {
      if (e.source === focusId) set.add(e.target);
      if (e.target === focusId) set.add(e.source);
    }
    return set;
  }, [graph.edges, focusId]);

  // Pooled RAF loop animating luminous packets. The point is worked out from the curve: asking the browser
  // (getTotalLength, getPointAtLength) cost about 28 ms a frame for 300 cables on a slow CPU.
  useEffect(() => {
    if (paused || graph.edges.length === 0 || typeof requestAnimationFrame === 'undefined') {
      return;
    }

    let rafId = 0;
    let simTime = 0;
    let lastTs = performance.now();

    const tick = (ts: number) => {
      const dt = Math.min((ts - lastTs) / 1000, 0.05);
      lastTs = ts;
      simTime += dt;

      graph.edges.forEach((edge, idx) => {
        const c = curves.get(edge.id);
        const dotEl = packetCircleRefs.current.get(edge.id);
        if (!c || !dotEl) return;

        const meta = EDGE_META[edge.kind];
        const boost = incidentEdgeIds.has(edge.id) ? 1.9 : 1;
        // ponytail: even steps along t, not along the length, so a packet runs a little faster mid-cable
        const t = (simTime * meta.speed * boost + idx * 0.27) % 1;
        const a = (1 - t) * (1 - t);
        const b = 2 * (1 - t) * t;
        dotEl.setAttribute('cx', (a * c.x0 + b * c.cx + t * t * c.x1).toFixed(1));
        dotEl.setAttribute('cy', (a * c.y0 + b * c.cy + t * t * c.y1).toFixed(1));
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [paused, graph.edges, curves, incidentEdgeIds]);

  const activeNode =
    (selectedNodeId ? nodeById.get(selectedNodeId)?.node : null) ??
    graph.nodes.find((n) => n.kind === 'workflow' && (n.inDegree > 0 || n.outDegree > 0)) ??
    graph.nodes[0] ??
    null;

  const activeCallers = activeNode
    ? graph.edges
        .filter((e) => e.target === activeNode.id)
        .map((e) => ({ edge: e, node: nodeById.get(e.source)?.node }))
        .filter((x): x is { edge: RelationGraphEdge; node: RelationGraphNode } => Boolean(x.node))
    : [];

  const activeCallees = activeNode
    ? graph.edges
        .filter((e) => e.source === activeNode.id)
        .map((e) => ({ edge: e, node: nodeById.get(e.target)?.node }))
        .filter((x): x is { edge: RelationGraphEdge; node: RelationGraphNode } => Boolean(x.node))
    : [];

  const effectiveScale = layout.fitScale * zoom;
  const worldTransform = `translate(${(layout.fitX + pan.x).toFixed(1)}, ${(layout.fitY + pan.y).toFixed(1)}) scale(${effectiveScale.toFixed(3)})`;

  const floorGrid = useMemo(() => {
    const lines: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const span = 3;
    for (let i = -span; i <= span; i++) {
      const a = isoProject(i * 1.4, -span * 1.4, 0);
      const b = isoProject(i * 1.4, span * 1.4, 0);
      lines.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      const c = isoProject(-span * 1.4, i * 1.4, 0);
      const d = isoProject(span * 1.4, i * 1.4, 0);
      lines.push({ x1: c.x, y1: c.y, x2: d.x, y2: d.y });
    }
    return lines;
  }, []);

  const markIconFailed = (key: string) => {
    setFailedIcons((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const resolveIconUrl = (node: RelationGraphNode): string | undefined => {
    const root = stageRef.current?.getRootNode();
    const hostTheme = root instanceof ShadowRoot ? root.host.getAttribute('data-theme') : null;
    const isLight =
      hostTheme === 'light' ||
      (typeof document !== 'undefined' && document.documentElement?.getAttribute('data-theme') === 'light');
    return isLight ? (node.iconUrlLight ?? node.iconUrl) : (node.iconUrl ?? node.iconUrlLight);
  };

  return (
    <div
      ref={stageRef}
      class={`fm-split-stage ${mode === 'map' ? 'is-full' : ''}`}
      data-testid="fm-stage-container"
    >
      {/* Top-Left Layer Toggles */}
      <div class="fm-stage-top-left">
        <button
          type="button"
          class={`fm-layer-toggle ${showDataTables ? 'is-active' : ''}`}
          data-testid="fm-toggle-datatables"
          aria-pressed={showDataTables}
          onClick={onToggleDataTables}
        >
          <Database size={12} />
          <span>Data Tables</span>
          <span class="fm-num-pill">{dataTableCount}</span>
        </button>
        <button
          type="button"
          class={`fm-layer-toggle ${showCredentials ? 'is-active' : ''}`}
          data-testid="fm-toggle-credentials"
          aria-pressed={showCredentials}
          onClick={onToggleCredentials}
        >
          <KeyRound size={12} />
          <span>Systems &amp; Creds</span>
          <span class="fm-num-pill">{credentialCount}</span>
        </button>
      </div>

      {/* Top-Right Camera & Motion Controls */}
      <div class="fm-stage-top-right">
        <button
          type="button"
          class="fm-stage-ctrl"
          data-testid="fm-iso-zoom-out"
          title="Zoom out"
          aria-label="Zoom out"
          onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
        >
          <ZoomOut size={12} />
        </button>
        <button
          type="button"
          class="fm-stage-ctrl"
          data-testid="fm-iso-zoom-in"
          title="Zoom in"
          aria-label="Zoom in"
          onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.15).toFixed(2))))}
        >
          <ZoomIn size={12} />
        </button>
        <button
          type="button"
          class="fm-stage-ctrl"
          data-testid="fm-iso-reset"
          title="Reset camera"
          aria-label="Reset camera"
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
        >
          <RotateCcw size={12} />
        </button>
        <button
          type="button"
          class={`fm-stage-ctrl ${paused ? 'is-active' : ''}`}
          data-testid="fm-iso-pause"
          aria-pressed={paused}
          onClick={() => setPaused((p) => !p)}
        >
          {paused ? <Play size={12} /> : <Pause size={12} />}
          <span>{paused ? 'Play' : 'Pause'}</span>
        </button>
      </div>

      {/* 2.5D Isometric Vector Canvas */}
      <svg
        class="fm-iso-svg"
        data-testid="fm-iso-svg"
        viewBox={`0 0 ${viewWidth} ${viewHeight}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          dragRef.current = {
            active: true,
            startX: e.clientX,
            startY: e.clientY,
            origX: pan.x,
            origY: pan.y,
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.startX;
          const dy = e.clientY - dragRef.current.startY;
          if (Math.hypot(dx, dy) > 5) {
            dragRef.current.moved = true;
            setPan({ x: dragRef.current.origX + dx, y: dragRef.current.origY + dy });
          }
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onPointerLeave={() => {
          dragRef.current.active = false;
        }}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.1 : -0.1;
          setZoom((z) => Math.min(1.8, Math.max(0.65, Number((z + delta).toFixed(2)))));
        }}
      >
        <defs>
          <filter id="fm-packet-glow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <g transform={worldTransform}>
          {/* Diamond Lattice Ground Grid */}
          <g class="fm-iso-grid" aria-hidden="true">
            {floorGrid.map((line, i) => (
              <line key={i} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} />
            ))}
          </g>

          {/* Cables + Animated Luminous Packets */}
          <g class="fm-iso-edges">
            {graph.edges.map((edge) => {
              const src = nodeById.get(edge.source);
              const dst = nodeById.get(edge.target);
              const c = curves.get(edge.id);
              if (!src || !dst || !c) return null;

              const meta = EDGE_META[edge.kind];
              const isGhost = src.node.kind === 'external-workflow' || dst.node.kind === 'external-workflow';
              const isFocused = focusId ? incidentEdgeIds.has(edge.id) : true;

              const d = `M ${c.x0.toFixed(1)} ${c.y0.toFixed(1)} Q ${c.cx.toFixed(1)} ${c.cy.toFixed(1)} ${c.x1.toFixed(1)} ${c.y1.toFixed(1)}`;
              const initPtX = ((c.x0 + 2 * c.cx + c.x1) / 4).toFixed(1);
              const initPtY = ((c.y0 + 2 * c.cy + c.y1) / 4).toFixed(1);

              return (
                <g
                  key={edge.id}
                  style={{ opacity: focusId && !isFocused ? 0.2 : isGhost && !isFocused ? 0.55 : 1 }}
                >
                  {/* Halo backing */}
                  <path d={d} class="fm-iso-cable-halo" />
                  <path
                    d={d}
                    class="fm-iso-cable"
                    stroke={meta.strokeVar}
                    stroke-dasharray={meta.dashed ? '5 4' : undefined}
                    stroke-width={incidentEdgeIds.has(edge.id) ? 2.2 : 1.5}
                  />
                  <circle
                    ref={(el) => {
                      if (el) packetCircleRefs.current.set(edge.id, el);
                      else packetCircleRefs.current.delete(edge.id);
                    }}
                    cx={initPtX}
                    cy={initPtY}
                    r={incidentEdgeIds.has(edge.id) ? 3.4 : 2.6}
                    fill={meta.packetColor}
                    filter="url(#fm-packet-glow)"
                  />
                </g>
              );
            })}
          </g>

          {/* Back-to-Front Depth-Sorted 2.5D Blocks */}
          <g class="fm-iso-nodes">
            {layout.nodes.map(({ node, gx, gy }) => {
              const isSelected = activeNode?.id === node.id;
              const isDimmed = Boolean(focusId && !connectedNodeIds.has(node.id));
              const isExternal = node.kind === 'external-workflow';

              if (node.kind === 'data-table') {
                const c = isoProject(gx, gy, 16);
                const b = isoProject(gx, gy, 0);
                return (
                  <g
                    key={node.id}
                    role="button"
                    tabIndex={0}
                    class={`fm-iso-node is-table ${isSelected ? 'is-selected' : ''}`}
                    data-testid={`fm-iso-node-${node.resourceId}`}
                    aria-label={`Data Table ${node.name}`}
                    style={{ opacity: isDimmed ? 0.3 : 1 }}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!dragRef.current.moved) onSelectNode(node.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectNode(node.id);
                      }
                    }}
                  >
                    <ellipse cx={b.x} cy={b.y + 4} rx="22" ry="11" class="fm-iso-cylinder-side" />
                    <rect
                      x={c.x - 22}
                      y={c.y}
                      width="44"
                      height={Math.max(8, b.y - c.y + 4)}
                      class="fm-iso-cylinder-side"
                    />
                    <ellipse cx={c.x} cy={c.y} rx="22" ry="11" class="fm-iso-cylinder-top" />
                  </g>
                );
              }

              if (node.kind === 'database' || node.kind === 'external-system') {
                const isDb = node.kind === 'database';
                const faces = getBlockFaces(gx, gy, 0.64, 0.64, isSelected ? 18 : 15);
                const iconUrl = resolveIconUrl(node);
                const iconKey = `${node.id}:${iconUrl ?? ''}`;
                const showImg = Boolean(iconUrl && !failedIcons.has(iconKey));

                return (
                  <g
                    key={node.id}
                    role="button"
                    tabIndex={0}
                    class={`fm-iso-node ${isDb ? 'is-db' : 'is-sys'} ${isSelected ? 'is-selected' : ''}`}
                    data-testid={`fm-iso-node-${node.resourceId}`}
                    aria-label={`${isDb ? 'Database' : 'External System'} ${node.name}`}
                    style={{ opacity: isDimmed ? 0.3 : 1 }}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!dragRef.current.moved) onSelectNode(node.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectNode(node.id);
                      }
                    }}
                  >
                    <polygon
                      points={faces.left}
                      class={isDb ? 'fm-iso-face-db-left' : 'fm-iso-face-sys-left'}
                    />
                    <polygon
                      points={faces.right}
                      class={isDb ? 'fm-iso-face-db-right' : 'fm-iso-face-sys-right'}
                    />
                    <polygon
                      points={faces.top}
                      class={isDb ? 'fm-iso-face-db-top' : 'fm-iso-face-sys-top'}
                    />
                    {showImg ? (
                      <>
                        <circle
                          cx={faces.cx}
                          cy={faces.cy - 2}
                          r="10.5"
                          class="fm-iso-icon-badge"
                        />
                        <image
                          href={iconUrl}
                          x={faces.cx - 8}
                          y={faces.cy - 10}
                          width="16"
                          height="16"
                          preserveAspectRatio="xMidYMid meet"
                          onError={() => markIconFailed(iconKey)}
                        />
                      </>
                    ) : isDb ? (
                      <g data-testid="fm-iso-fallback-icon" aria-hidden="true">
                        <ellipse
                          cx={faces.cx}
                          cy={faces.cy - 5}
                          rx="6"
                          ry="2.4"
                          fill="none"
                          stroke="#38bdf8"
                          stroke-width="1.3"
                        />
                        <path
                          d={`M ${faces.cx - 6} ${faces.cy - 5} v 6 c 0 1.4 2.7 2.4 6 2.4 s 6 -1 6 -2.4 v -6`}
                          fill="none"
                          stroke="#38bdf8"
                          stroke-width="1.3"
                        />
                      </g>
                    ) : (
                      <g data-testid="fm-iso-fallback-icon" aria-hidden="true">
                        <circle
                          cx={faces.cx}
                          cy={faces.cy - 2}
                          r="6"
                          fill="none"
                          stroke="#34d399"
                          stroke-width="1.3"
                        />
                        <ellipse
                          cx={faces.cx}
                          cy={faces.cy - 2}
                          rx="2.6"
                          ry="6"
                          fill="none"
                          stroke="#34d399"
                          stroke-width="1.1"
                        />
                        <line
                          x1={faces.cx - 6}
                          y1={faces.cy - 2}
                          x2={faces.cx + 6}
                          y2={faces.cy - 2}
                          stroke="#34d399"
                          stroke-width="1.1"
                        />
                      </g>
                    )}
                  </g>
                );
              }

              if (node.kind === 'credential') {
                const faces = getBlockFaces(gx, gy, 0.56, 0.56, 13);
                return (
                  <g
                    key={node.id}
                    role="button"
                    tabIndex={0}
                    class={`fm-iso-node is-cred ${isSelected ? 'is-selected' : ''}`}
                    data-testid={`fm-iso-node-${node.resourceId}`}
                    aria-label={`Credential ${node.name}`}
                    style={{ opacity: isDimmed ? 0.3 : 1 }}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!dragRef.current.moved) onSelectNode(node.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectNode(node.id);
                      }
                    }}
                  >
                    <polygon points={faces.left} class="fm-iso-face-cred-left" />
                    <polygon points={faces.right} class="fm-iso-face-cred-right" />
                    <polygon points={faces.top} class="fm-iso-face-cred-top" />
                    <circle cx={faces.cx} cy={faces.cy} r="3" fill="#a78bfa" />
                  </g>
                );
              }

              const height = isSelected ? 22 : isExternal ? 13 : 17;
              const faces = getBlockFaces(gx, gy, 0.78, 0.78, height);
              const statusColor = node.archived
                ? '#f59e0b'
                : node.active
                  ? '#10b981'
                  : '#6b7280';

              return (
                <g
                  key={node.id}
                  role="button"
                  tabIndex={0}
                  class={`fm-iso-node ${isSelected ? 'is-selected' : ''} ${isExternal ? 'is-external' : ''}`}
                  data-testid={`fm-iso-node-${node.name}`}
                  aria-label={`${isExternal ? 'External workflow' : 'Workflow'} ${node.name}`}
                  style={{ opacity: isDimmed ? 0.3 : isExternal ? 0.76 : 1 }}
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!dragRef.current.moved) onSelectNode(node.id);
                  }}
                  onDblClick={(e) => {
                    e.stopPropagation();
                    onOpenWorkflow(node.resourceId);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectNode(node.id);
                    }
                  }}
                >
                  <polygon
                    points={faces.left}
                    class="fm-iso-face-left"
                    stroke-dasharray={isExternal ? '4 3' : undefined}
                  />
                  <polygon
                    points={faces.right}
                    class="fm-iso-face-right"
                    stroke-dasharray={isExternal ? '4 3' : undefined}
                  />
                  <polygon
                    points={faces.top}
                    class="fm-iso-face-top"
                    stroke-dasharray={isExternal ? '4 3' : undefined}
                  />
                  <circle cx={faces.cx} cy={faces.cy} r="3.4" fill={statusColor} />
                </g>
              );
            })}
          </g>

          {/* Top-Most Vector Label Layer (never occluded by cables/blocks) */}
          <g class="fm-iso-labels" aria-hidden="true">
            {layout.nodes.map(({ node, gx, gy }) => {
              const isSelected = activeNode?.id === node.id;
              const isDimmed = Boolean(focusId && !connectedNodeIds.has(node.id));
              const base = isoProject(gx, gy, 0);
              const labelY = base.y + 18;
              return (
                <g
                  key={`lbl-${node.id}`}
                  style={{ opacity: isDimmed ? 0.35 : 1, pointerEvents: 'none' }}
                >
                  <rect
                    x={base.x - 56}
                    y={labelY - 10}
                    width="112"
                    height={node.kind === 'external-workflow' && node.folderName ? 24 : 15}
                    rx="4"
                    class={`fm-iso-label-bg ${isSelected ? 'is-selected' : ''}`}
                  />
                  <text x={base.x} y={labelY + 1} text-anchor="middle" class="fm-iso-label-text">
                    {truncateLabel(node.name, 18)}
                  </text>
                  {node.kind === 'external-workflow' && node.folderName && (
                    <text x={base.x} y={labelY + 11} text-anchor="middle" class="fm-iso-label-sub">
                      {truncateLabel(node.folderName, 18)}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </g>
      </svg>

      {/* Bottom Selected-Node Inspector Bar */}
      <div class="fm-inspector-bar" data-testid="fm-iso-inspector">
        {activeNode ? (
          <>
            <div class="fm-inspector-left">
              <span
                class={`fm-status-dot ${
                  activeNode.kind === 'data-table' || activeNode.kind === 'database'
                    ? 'dot-running'
                    : activeNode.kind === 'external-system'
                      ? 'dot-healthy'
                      : activeNode.kind === 'credential'
                        ? 'dot-paused'
                        : activeNode.archived
                          ? 'dot-paused'
                          : activeNode.active
                            ? 'dot-healthy'
                            : 'dot-idle'
                }`}
              />
              <span class="fm-inspector-name" title={activeNode.name}>
                {activeNode.name}
              </span>
              <span class="fm-inspector-meta">
                {activeNode.kind === 'external-workflow'
                  ? `External (${activeNode.folderName ?? 'Unassigned'})`
                  : activeNode.kind === 'data-table'
                    ? 'Data Table'
                    : activeNode.kind === 'database'
                      ? `Database${activeNode.displayType || activeNode.credentialType ? ` (${activeNode.displayType ?? activeNode.credentialType})` : ''}`
                      : activeNode.kind === 'external-system'
                        ? `External System${activeNode.displayType || activeNode.credentialType ? ` (${activeNode.displayType ?? activeNode.credentialType})` : ''}`
                        : activeNode.kind === 'credential'
                          ? `Credential${activeNode.displayType || activeNode.credentialType ? ` (${activeNode.displayType ?? activeNode.credentialType})` : ''}`
                          : activeNode.folderName ?? 'Current Scope'}
                {' · '}
                {activeCallers.length} caller{activeCallers.length === 1 ? '' : 's'} ·{' '}
                {activeCallees.length} callee{activeCallees.length === 1 ? '' : 's'}
              </span>
            </div>

            <div class="fm-inspector-right">
              <div class="fm-edge-legend" aria-hidden="true">
                <span class="fm-legend-item">
                  <span class="fm-legend-line is-call" />
                  Call
                </span>
                <span class="fm-legend-item">
                  <span class="fm-legend-line is-err" />
                  Error
                </span>
              </div>
              {(activeNode.kind === 'workflow' || activeNode.kind === 'external-workflow') && (
                <button
                  type="button"
                  class="fm-btn fm-btn-sm fm-btn-primary"
                  data-testid="fm-iso-open-workflow"
                  onClick={() => onOpenWorkflow(activeNode.resourceId)}
                >
                  <ExternalLink size={12} />
                  <span>Open Workflow</span>
                </button>
              )}
            </div>
          </>
        ) : (
          <div class="fm-inspector-meta">
            No workflow-to-workflow calls detected in this view. Toggle Data Tables or Systems &amp; Creds above.
          </div>
        )}
      </div>
    </div>
  );
}

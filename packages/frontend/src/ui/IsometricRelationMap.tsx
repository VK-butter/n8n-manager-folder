import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { RelationGraphEdge, RelationGraphNode, RelationGraphResult } from '@n8n-fm/shared';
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

interface ProjectedNode {
  node: RelationGraphNode;
  gx: number;
  gy: number;
  sx: number;
  sy: number;
  depth: number;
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

function isoProject(gx: number, gy: number, z = 0): { x: number; y: number } {
  const kx = 74;
  const ky = 37;
  return {
    x: (gx - gy) * kx,
    y: (gx + gy) * ky - z,
  };
}

function truncateLabel(name: string, max = 20): string {
  if (name.length <= max) return name;
  return `${name.slice(0, max - 1)}…`;
}

function getBlockFaces(
  gx: number,
  gy: number,
  w: number,
  d: number,
  h: number,
): { top: string; left: string; right: string; cx: number; cy: number; topY: number; botY: number } {
  const hw = w / 2;
  const hd = d / 2;
  const p01 = isoProject(gx - hw, gy + hd, 0);
  const p10 = isoProject(gx + hw, gy - hd, 0);
  const p11 = isoProject(gx + hw, gy + hd, 0);

  const t00 = isoProject(gx - hw, gy - hd, h);
  const t10 = isoProject(gx + hw, gy - hd, h);
  const t11 = isoProject(gx + hw, gy + hd, h);
  const t01 = isoProject(gx - hw, gy + hd, h);
  const center = isoProject(gx, gy, h);

  const pts = (arr: Array<{ x: number; y: number }>) =>
    arr.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return {
    top: pts([t00, t10, t11, t01]),
    left: pts([p01, p11, t11, t01]),
    right: pts([p10, p11, t11, t10]),
    cx: center.x,
    cy: center.y,
    topY: t00.y,
    botY: p11.y,
  };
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
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0, moved: false });
  const edgePathRefs = useRef<Map<string, SVGPathElement>>(new Map());
  const packetCircleRefs = useRef<Map<string, SVGCircleElement>>(new Map());

  const viewWidth = 880;
  const viewHeight = mode === 'map' ? 460 : 300;

  // Deterministic centered diamond layout from layered coordinates.
  const layout = useMemo(() => {
    const byLayer = new Map<number, RelationGraphNode[]>();
    let maxLayer = 0;
    for (const node of graph.nodes) {
      if (node.layer > maxLayer) maxLayer = node.layer;
      const list = byLayer.get(node.layer) ?? [];
      list.push(node);
      byLayer.set(node.layer, list);
    }

    const raw: ProjectedNode[] = [];
    for (const node of graph.nodes) {
      const bucket = byLayer.get(node.layer) ?? [node];
      const u = (node.layer - maxLayer / 2) * 1.48;
      const v = (node.row - (bucket.length - 1) / 2) * 1.38;
      const p = isoProject(u, v, 14);
      raw.push({ node, gx: u, gy: v, sx: p.x, sy: p.y, depth: u + v });
    }

    raw.sort((a, b) => a.depth - b.depth);

    if (raw.length === 0) {
      return { nodes: raw, fitScale: 1, fitX: viewWidth / 2, fitY: viewHeight / 2 };
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const item of raw) {
      minX = Math.min(minX, item.sx - 75);
      maxX = Math.max(maxX, item.sx + 75);
      minY = Math.min(minY, item.sy - 48);
      maxY = Math.max(maxY, item.sy + 68);
    }

    const spanW = Math.max(240, maxX - minX);
    const spanH = Math.max(150, maxY - minY);
    const usableW = viewWidth - 130;
    const usableH = viewHeight - 92;
    const fitScale = Math.min(1.18, Math.max(0.55, Math.min(usableW / spanW, usableH / spanH)));
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;

    return {
      nodes: raw,
      fitScale,
      fitX: viewWidth / 2 - midX * fitScale,
      fitY: viewHeight * 0.46 - midY * fitScale,
    };
  }, [graph.nodes, viewHeight]);

  const nodeById = useMemo(
    () => new Map(layout.nodes.map((n) => [n.node.id, n])),
    [layout.nodes],
  );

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

  // Pooled RAF loop animating luminous packets via SVG path.getPointAtLength.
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
        const pathEl = edgePathRefs.current.get(edge.id);
        const dotEl = packetCircleRefs.current.get(edge.id);
        if (!pathEl || !dotEl || typeof pathEl.getTotalLength !== 'function') return;

        const total = pathEl.getTotalLength();
        if (!total || !Number.isFinite(total)) return;

        const meta = EDGE_META[edge.kind];
        const boost = incidentEdgeIds.has(edge.id) ? 1.9 : 1;
        const progress = (simTime * meta.speed * boost + idx * 0.27) % 1;
        const pt = pathEl.getPointAtLength(progress * total);
        dotEl.setAttribute('cx', pt.x.toFixed(1));
        dotEl.setAttribute('cy', pt.y.toFixed(1));
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [paused, graph.edges, incidentEdgeIds]);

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

  return (
    <div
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
          <span>Credentials</span>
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
              if (!src || !dst) return null;

              const meta = EDGE_META[edge.kind];
              const isGhost = src.node.kind === 'external-workflow' || dst.node.kind === 'external-workflow';
              const isFocused = focusId ? incidentEdgeIds.has(edge.id) : true;

              const start = isoProject(src.gx, src.gy, 14);
              const end = isoProject(dst.gx, dst.gy, 14);
              const midX = (start.x + end.x) / 2;
              const midY = (start.y + end.y) / 2 - (edge.kind === 'errorWorkflow' ? 24 : 14);
              const d = `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
              const initPtX = ((start.x + 2 * midX + end.x) / 4).toFixed(1);
              const initPtY = ((start.y + 2 * midY + end.y) / 4).toFixed(1);

              return (
                <g
                  key={edge.id}
                  style={{ opacity: focusId && !isFocused ? 0.2 : isGhost && !isFocused ? 0.55 : 1 }}
                >
                  {/* Halo backing */}
                  <path d={d} class="fm-iso-cable-halo" />
                  <path
                    ref={(el) => {
                      if (el) edgePathRefs.current.set(edge.id, el);
                      else edgePathRefs.current.delete(edge.id);
                    }}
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
              const h = node.kind === 'data-table' ? 16 : node.kind === 'credential' ? 13 : isSelected ? 22 : 17;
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
                  activeNode.kind === 'data-table'
                    ? 'dot-running'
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
                    : activeNode.kind === 'credential'
                      ? 'Credential'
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
            No workflow-to-workflow calls detected in this view. Toggle Data Tables or Credentials above.
          </div>
        )}
      </div>
    </div>
  );
}

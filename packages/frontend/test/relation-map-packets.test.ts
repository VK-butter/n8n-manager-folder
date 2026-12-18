// @vitest-environment happy-dom
import { h, render } from 'preact';
import { afterEach, expect, it, vi } from 'vitest';
import type { RelationGraphResult } from '../src/domain/relation-graph.js';
import { IsometricRelationMap } from '../src/ui/IsometricRelationMap.js';

const node = (id: string, layer: number) => ({
  id, resourceId: id, name: id, kind: 'workflow' as const, inScope: true, inDegree: 0, outDegree: 0, layer, row: 0,
});

afterEach(() => vi.unstubAllGlobals());

it('moves the packets without asking the browser to measure the cables', async () => {
  // Measuring every cable in every frame took about 28 ms a frame for 300 cables on a slowed-down CPU
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const proto = window.SVGPathElement.prototype as unknown as Record<string, unknown>;
  const measure = vi.fn(() => 100);
  const point = vi.fn(() => ({ x: 0, y: 0 }));
  proto.getTotalLength = measure;
  proto.getPointAtLength = point;

  const graph: RelationGraphResult = {
    nodes: [node('a', 0), node('b', 1)],
    edges: [{ id: 'e1', source: 'a', target: 'b', kind: 'workflowCall' }],
    workflowRelationCounts: {},
    workflowResourceBreakdown: {},
    hasWorkflowRelations: true,
  };
  const host = document.createElement('div');
  document.body.appendChild(host);
  render(h(IsometricRelationMap, {
    graph, selectedNodeId: null, onSelectNode: vi.fn(), onOpenWorkflow: vi.fn(), showDataTables: false,
    showCredentials: false, onToggleDataTables: vi.fn(), onToggleCredentials: vi.fn(), dataTableCount: 0,
    credentialCount: 0, mode: 'map',
  }), host);
  frames.shift()?.(performance.now()); // Preact runs effects after a frame and a timeout
  await new Promise((r) => setTimeout(r, 0));
  expect(frames).toHaveLength(1);
  for (let i = 0; i < 3; i++) frames.shift()?.(performance.now() + 40 * (i + 1));

  expect(measure).not.toHaveBeenCalled();
  expect(point).not.toHaveBeenCalled();
  const cable = host.querySelector('path.fm-iso-cable')!;
  const [x0, y0, cx, cy, x1, y1] = cable.getAttribute('d')!.match(/-?\d+(\.\d+)?/g)!.map(Number);
  const dot = host.querySelector('.fm-iso-edges circle')!;
  const [px, py] = [Number(dot.getAttribute('cx')), Number(dot.getAttribute('cy'))];
  let nearest = Infinity;
  for (let t = 0; t <= 1; t += 0.001) {
    const bx = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1;
    const by = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1;
    nearest = Math.min(nearest, Math.hypot(bx - px, by - py));
  }
  expect(nearest).toBeLessThan(0.5);
  render(null, host);
  host.remove();
});

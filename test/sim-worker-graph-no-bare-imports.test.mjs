// Module workers cannot use the page's import map. One bare import prevents Swarm launching.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceGraph } from '../scripts/lib/sourceGraph.mjs';

const graph = sourceGraph();

test('the simulation worker graph has no bare import specifiers', () => {
  const sim = graph.closures['worker:simLane'];
  assert.ok(sim.has('src/core/wholeSimBrowserWorker.js'));
  assert.ok(sim.has('src/runtime/laneSimulationService.js'));
  assert.deepEqual(graph.bareImports, [], 'a source-served module worker cannot resolve bare imports');
});

test('the sim worker only crosses named page boundaries, even when another edge disappears', () => {
  assert.deepEqual(graph.pageEdges, graph.baseline.pageEdges);
});

test('the sim worker gains no DOM dependencies outside the page directories either', () => {
  assert.deepEqual(graph.domEdges, graph.baseline.domEdges);
});

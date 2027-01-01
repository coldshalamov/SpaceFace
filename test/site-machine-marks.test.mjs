import test from 'node:test';
import assert from 'node:assert/strict';
import { SITE_MACHINE_BY_ID } from '../src/data/sites.js';
import { machineMark } from '../src/ui/asteroid/machineMark.js';

test('each buildable site machine has a distinct silhouette, independent of its status', () => {
  const silhouettes = new Set();
  for (const id of SITE_MACHINE_BY_ID.keys()) {
    const svg = machineMark(id);
    assert.match(svg, /aria-hidden="true"/, id);
    const silhouette = svg.match(/ d="([^"]+)"/)?.[1];
    assert.ok(silhouette, id);
    assert.ok(!silhouettes.has(silhouette), id);
    silhouettes.add(silhouette);
  }
});

test('unknown site machines leave the name and state to carry the row', () => {
  for (const id of [undefined, 'sm_unknown', 'constructor', 'sm_<img>']) {
    assert.equal(machineMark(id), '');
  }
});

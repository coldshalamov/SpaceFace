import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { MAP_LEGEND_ORDER, TACTICAL_MAP_PALETTE, TACTICAL_SYMBOLS, contrastRatio, symbolDescriptor } from '../src/ui/map/tacticalMapGrammar.js';
import {
  mapParityLegendModel,
  resolveMapObjectiveTarget,
} from '../src/ui/map/mapParityBridge.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('primary tactical identities use unique shapes, redundant channels, and executable contrast', () => {
  const required = ['player', 'objective', 'hostile', 'station', 'gate'];
  const shapes = new Set();
  for (const kind of required) {
    const descriptor = symbolDescriptor(kind);
    assert.ok(descriptor.shape && descriptor.channel, `${kind} needs shape and redundant channel`);
    assert.equal(shapes.has(descriptor.shape), false, `${kind} shape must be unique`);
    shapes.add(descriptor.shape);
    assert.ok(
      contrastRatio(descriptor.colour, TACTICAL_MAP_PALETTE.ground) >= 3,
      `${kind} must preserve >=3:1 non-text contrast`,
    );
  }
  assert.equal(TACTICAL_SYMBOLS.player.shape, 'asymmetric-hull');
  assert.equal(TACTICAL_SYMBOLS.objective.shape, 'open-corner-bracket');
  assert.match(TACTICAL_SYMBOLS.objective.channel, /route corridor/);
});

test('the full chart teaches the exact vocabulary and brackets the actual live objective', () => {
  const legend = mapParityLegendModel();
  assert.deepEqual(legend.map((entry) => entry.id), MAP_LEGEND_ORDER);
  for (const entry of legend) {
    const canonical = symbolDescriptor(entry.id);
    assert.equal(entry.shape, canonical.shape);
    assert.equal(entry.colour, canonical.colour);
    assert.match(entry.svg, /<svg/);
  }

  const bridge = read('../src/ui/map/mapParityBridge.js');
  assert.match(bridge, /const rootStates = new WeakMap\(\)/);
  assert.doesNotMatch(bridge, /let installed = false/,
    'one process-global installed bit would strand a remounted chart');
  assert.match(bridge, /gm-parity-overlay__objective/,
    'parity must reach the chart marker itself, not stop at a legend');
  assert.match(bridge, /screenModule\._clickTargets/,
    'the overlay must consume the chart authority instead of reimplementing projection');
  assert.match(bridge, /import\('\.\.\/chart\/chartScreen\.js'\)/,
    'the bridge reads the one chart host directly, never a second map module');
  // The bracket follows the chart on the one UI frame clock (uiFrameClock.js), not a private rAF.
  assert.match(bridge, /requestUiFrame\(draw\)/);
  assert.match(bridge, /visibilityOwner\.style\.display === 'none'/,
    'the overlay loop must sleep with the cached chart screen');
  assert.doesNotMatch(bridge, /if \(!root \|\| rootStates\.has\(root\)\)/,
    'same-root innerHTML remounts must be able to reinstall a removed key/overlay');
});

test('chart objective resolution scans once and preserves canonical and fallback priority', () => {
  const canonical = { id: 'active-waypoint', sx: 9, sy: 4 };
  const fallback = { markerKind: 'mission-objective', sx: 2, sy: 3 };
  let visited = 0;
  const targets = {
    *[Symbol.iterator]() {
      visited += 1;
      yield { objective: true, sx: 1, sy: 1 };
      visited += 1;
      yield fallback;
      visited += 1;
      yield canonical;
      visited += 1;
      yield { id: 'later-waypoint' };
    },
  };

  assert.equal(resolveMapObjectiveTarget(targets), canonical,
    'the canonical waypoint wins even when a legacy objective appears first');
  assert.equal(visited, 3, 'the scan stops as soon as the canonical target is found');
  assert.equal(resolveMapObjectiveTarget([
    { objective: true }, fallback, { markerKind: 'mission-objective', sx: 8, sy: 8 },
  ]), fallback, 'the first mission objective retains priority over generic objective markers');
  const generic = { objective: true };
  assert.equal(resolveMapObjectiveTarget([null, generic]), generic,
    'generic objective remains the final compatibility fallback');
  assert.equal(resolveMapObjectiveTarget([]), null);
});

test('changed map UI obeys the repository-wide 12px text floor', () => {
  for (const path of [
    '../src/ui/chart/chartMinimap.js',
    '../src/ui/map/tacticalMapGrammar.js',
  ]) {
    const source = read(path);
    const sizes = [
      ...[...source.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map((match) => Number(match[1])),
      ...[...source.matchAll(/\.font\s*=\s*['"`][^'"`]*?(\d+(?:\.\d+)?)px/g)].map((match) => Number(match[1])),
    ];
    assert.ok(sizes.every((size) => size === 0 || size >= 12), `${path}: ${sizes}`);
  }
});

// test/j07-hud-contract.test.mjs — J07 Tactical HUD Overhaul, cross-file contracts.
//
// These assertions exist because every one of them names a pair of numbers that live in different
// files and MUST agree. A comment saying "keep these in sync" has never once prevented that drift
// in this repo, and a green check that inspects only one side of a pair proves nothing.
//
// Each test below is written so that breaking EITHER side turns it red. Verified by mutation, not
// by reading it and agreeing with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = (p) => fileURLToPath(new URL('../' + p, import.meta.url));
const hudCssSrc = readFileSync(root('src/ui/views/hudStyles.js'), 'utf8');

test('the generated bracket CSS contains no backtick', async () => {
  // Consumers interpolate this into template literals. One backtick closes the string and takes the
  // whole HUD stylesheet with it — this build has shipped that bug, in a CSS *comment*, this week.
  // Assert on the generated output, which is what actually gets interpolated, not on source text.
  const { bracketCss, deboxCss, INK_SHADOW } = await import('../src/ui/hudBrackets.js');
  for (const css of [bracketCss(), bracketCss('#fff', 6), deboxCss(), INK_SHADOW]) {
    assert.ok(!String(css).includes('`'), 'generated CSS must not contain a backtick');
  }
});

test('bracketCss draws all four corners', async () => {
  // Eight layers: a horizontal and a vertical arm at each of four corners. Seven means a corner is
  // missing and the surface reads as a broken frame rather than open telemetry.
  const { bracketCss } = await import('../src/ui/hudBrackets.js');
  const css = bracketCss();
  const positions = /background-position:([^;]*);/.exec(css);
  assert.ok(positions, 'bracketCss must set background-position');
  const slots = positions[1].split(',').map((s) => s.trim());
  assert.equal(slots.length, 8);
  for (const corner of ['left top', 'right top', 'left bottom', 'right bottom']) {
    assert.equal(slots.filter((s) => s === corner).length, 2, `corner "${corner}" needs both arms`);
  }
});

test('the selected-target arrow follows the displayed frame while the camera settles and covers locks under the deck', async () => {
  const { resolveSelectedTargetMarker } = await import('../src/ui/flightViewProjection.js');
  const { formatDistance } = await import('../src/ui/units.js');

  const player = { pos: { x: 0, z: 0 }, rot: 0 };
  const target = { alive: true, pos: { x: 3000, z: 4000 } };   // 5000 wu away

  // Past the ceiling: the raw projection sits on the raw screen (inside the bottom inset) yet
  // the arrow must show, edge-clamped inside the frame margin.
  const inset = resolveSelectedTargetMarker(player, target, { x: 640, y: 700, onScreen: true }, 1280, 720, {}, true);
  assert.equal(inset.offscreen, true, 'targetOffFrame true shows the arrow even when the raw projection is on the raw screen');
  assert.equal(inset.targetOffFrame, true);
  assert.equal(inset.edge, 'bottom');
  assert.ok(inset.x >= 0 && inset.x <= 1280 && inset.y > 360 && inset.y <= 720 - 66 + 1e-9,
    `the inset placement stays inside the 66px edge margin (x=${inset.x}, y=${inset.y})`);
  assert.equal(inset.distance, 5000);
  assert.equal(formatDistance(inset.distance), '5.0 km', 'the arrow distance is the shared formatDistance reading, not raw metres');

  // A predicted fit does not put the hull inside the current frame.
  const framedOff = resolveSelectedTargetMarker(player, target, { x: 1500, y: 360, onScreen: false }, 1280, 720, {}, false);
  assert.equal(framedOff.offscreen, true, 'the pilot can follow the lock until the hull arrives');
  assert.equal(framedOff.edge, 'right');
  const visible = resolveSelectedTargetMarker(player, target, { x: 640, y: 360, onScreen: true }, 1280, 720, {}, true);
  assert.equal(visible.offscreen, false, 'a failed camera fit cannot hide the lock on a visible hull');
  const framedOn = resolveSelectedTargetMarker(player, target, { x: 640, y: 360, onScreen: true }, 1280, 720, {}, false);
  assert.equal(framedOn.offscreen, false, 'a framed lock never wears the arrow');
  assert.equal(framedOn.x, 640);

  // No camera controller to ask (bench mounts): the raw projection fallback is unchanged.
  const legacy = resolveSelectedTargetMarker(player, target, { x: 1500, y: 360, onScreen: false }, 1280, 720, {});
  assert.equal(legacy.offscreen, true, 'without a framing verdict the raw projection still gates');
  assert.equal(legacy.edge, 'right');
});

test('the edge arrow chevron wears the lock class colour (hostile red, object grey, friendly blue)', async () => {
  // The class comes from the selection itself: the sim chooser stamps player.targetKind on the
  // pick (the sigil reads the same stamp), and the contact classifier answers otherwise. Each
  // class the resolver can return has a hud toggle in hud.js AND a chevron rule in hudStyles —
  // a class with no rule renders in the objective arrow's signal colour and the pin fails.
  const { resolveTargetEdgeLockClass } = await import('../src/ui/flightViewProjection.js');
  const hudSrc = readFileSync(root('src/ui/hud.js'), 'utf8');

  assert.equal(resolveTargetEdgeLockClass('hostile', 'neutral'), 'hostile', 'the selection stamp wins, as the sigil reads it');
  assert.equal(resolveTargetEdgeLockClass('object', 'hostile'), 'object', 'an object pick stays grey even on a hostile hull');
  assert.equal(resolveTargetEdgeLockClass(null, 'hostile'), 'hostile');
  assert.equal(resolveTargetEdgeLockClass(null, 'friendly'), 'friendly');
  assert.equal(resolveTargetEdgeLockClass(null, 'self'), 'friendly');
  assert.equal(resolveTargetEdgeLockClass(null, 'neutral'), 'object');

  assert.match(hudSrc, /state\.player \? state\.player\.targetKind : null/,
    'hud must take the lock class from the live selection stamp');
  assert.match(hudSrc, /classifyContact\(state, tgt, targetEdgeClassify/,
    'hud must take the fallback relation from the live contact classifier');
  for (const klass of ['hostile', 'object', 'friendly']) {
    assert.match(hudSrc, new RegExp(`setClass\\(targetEdge, 'sf-target-edge--${klass}'`),
      `hud must toggle sf-target-edge--${klass}`);
    assert.match(hudCssSrc, new RegExp(`\\.sf-target-edge--${klass} \\.sf-objarrow__chev \\{ fill:`),
      `hudStyles must colour the chevron for sf-target-edge--${klass}`);
  }
  // The objective arrow keeps its own signal colour: the base rule is untouched.
  assert.match(hudCssSrc, /\.sf-objarrow__chev \{ fill:var\(--k-signal\); \}/);
});

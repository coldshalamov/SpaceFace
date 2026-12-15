// A Telekinesis cast lights the selected power. The clock alone must never fade
// flight controls, objectives, or radar during ordinary flight or autopilot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { resolveHudTimeStop, HUD_TIMESTOP_MAX_TIMESCALE } from '../src/ui/hudAttention.js';
import { HUD_CSS } from '../src/ui/views/hudStyles.js';

const HUD_SRC = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
const BENCH_SRC = readFileSync(new URL('../tools/ui-bench.js', import.meta.url), 'utf8');
const CATALOG_SRC = readFileSync(new URL('../scripts/lib/uiBenchCatalog.mjs', import.meta.url), 'utf8');

const at = (timeScale, phase = 'aim') => ({ timeScale, player: { telekinesis: { phase } } });

test('automatic pacing, a paused clock and an idle power never imply a cast', () => {
  for (const timeScale of [0, 0.03, 0.1, 0.25, 0.88, 1]) {
    assert.equal(resolveHudTimeStop({ timeScale }), false);
    assert.equal(resolveHudTimeStop(at(timeScale, 'idle')), false);
  }
  assert.equal(resolveHudTimeStop(at(0)), false);
});

test('time-stop trips at 0.25 and releases above it (0.26, 1)', () => {
  assert.equal(HUD_TIMESTOP_MAX_TIMESCALE, 0.25);
  assert.equal(resolveHudTimeStop(at(0.1)), true, 'a TK cast target');
  assert.equal(resolveHudTimeStop(at(0.25)), true, 'the threshold itself');
  assert.equal(resolveHudTimeStop(at(0.26)), false, 'just past the threshold releases');
  assert.equal(resolveHudTimeStop(at(1)), false, 'released cast: full strength back');
});

test('battle pacing and moment slow-mo never trigger the cast cue', () => {
  assert.equal(resolveHudTimeStop(at(0.88)), false);
  assert.equal(resolveHudTimeStop(at(0.8)), false);
});

test('an unknown clock never reads as time-stop', () => {
  assert.equal(resolveHudTimeStop(null), false);
  assert.equal(resolveHudTimeStop({}), false);
  assert.equal(resolveHudTimeStop({ timeScale: NaN }), false);
  assert.equal(resolveHudTimeStop({ timeScale: undefined }), false);
});

test('a held cast works in both Swarm and Adventure flight', () => {
  for (const run of [
    { kind: 'survival', phase: 'active', ruleset: 'swarm' },
    { kind: 'adventure', phase: 'active' },
  ]) {
    assert.equal(resolveHudTimeStop({ ...at(0.1), run, mode: 'flight' }), true);
    assert.equal(resolveHudTimeStop({ ...at(1), run, mode: 'flight' }), false);
  }
});

// ── Wiring: hud.js ticks timestop beside quiet, ungated, before the lean paint ─
test('hud.js sets data-sf-timestop from resolveHudTimeStop beside data-sf-quiet in the slow pass', () => {
  const start = HUD_SRC.indexOf('function runSlowTetherBlock');
  const end = HUD_SRC.indexOf('function paintSlowTetherReadouts', start);
  assert.ok(start > 0 && end > start, 'runSlowTetherBlock exists');
  const block = HUD_SRC.slice(start, end);
  assert.match(HUD_SRC, /resolveHudTimeStop,/,
    'hud.js imports the one definition');
  assert.match(HUD_SRC, /from '\.\/hudAttention\.js'/);
  const quietAt = block.indexOf("setAttr(root, 'data-sf-quiet'");
  const stopAt = block.indexOf("setAttr(root, 'data-sf-timestop'");
  const leanAt = block.indexOf('leanFamilyDue(HUD_FAMILY.READOUTS');
  assert.ok(quietAt > 0 && stopAt > quietAt, 'timestop is set right beside quiet in the slow pass');
  assert.ok(leanAt > 0 && stopAt < leanAt,
    'timestop ticks before the lean-gated READOUTS paint, like quiet');
  assert.match(block, /setAttr\(root, 'data-sf-timestop', resolveHudTimeStop\(state\) \? '1' : '0'\)/,
    'the attribute lands on the HUD root from state.timeScale via the resolver');
});

test('a cast lights the lead power without fading the gauges, map, mission or controls', () => {
  assert.match(HUD_CSS, /#hud\[data-sf-timestop="1"\] \.sf-pslot\[data-rail-lead="1"\],\s*#hud\[data-sf-timestop="1"\] \.orr-cluster__key\[data-power="telekinesis"\] \{\s*box-shadow:inset 0 0 0 2px var\(--dp-hand,/);
  assert.doesNotMatch(HUD_CSS, /#hud\[data-sf-timestop="1"\][^{]*\{[^}]*(?:opacity|filter):/,
    'no automatic group dim or compensating brightness filter');
});

test('the flight-timestop bench retains the power and seeds its aim phase', () => {
  assert.match(CATALOG_SRC, /\{ id: 'flight-timestop', screen: 'flight', backdrop: 'world', timestop: true, tk: 'ready' \}/,
    'the shot also seats the ready Telekinesis tile (tk precedent) so the frame photographs');
  assert.match(BENCH_SRC, /if \(opts\.timestop\) \{[^}]*state\.timeScale = 0\.03;[^}]*phase: 'aim'/);
  assert.match(BENCH_SRC, /timestop: shot\.timestop/, 'the catalog opt reaches mountFlightHud');
});

// Time-stop HUD dim: while a Telekinesis cast holds timeScale <= 0.25, hud.js's
// slow pass sets data-sf-timestop on #hud and the radar, objective line and lower
// cluster step back to a third strength while the lead socket takes a 2 px lit
// frame; release (timeScale back to 1) restores everything. Drives the real
// resolveHudTimeStop from hudAttention.js (the one definition hud.js ticks),
// never a reimplementation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { resolveHudTimeStop, HUD_TIMESTOP_MAX_TIMESCALE } from '../src/ui/hudAttention.js';
import { HUD_CSS } from '../src/ui/views/hudStyles.js';

const HUD_SRC = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
const BENCH_SRC = readFileSync(new URL('../tools/ui-bench.js', import.meta.url), 'utf8');
const CATALOG_SRC = readFileSync(new URL('../scripts/lib/uiBenchCatalog.mjs', import.meta.url), 'utf8');

// Live-shaped state: timeEffects writes state.timeScale (the TK target); the HUD
// slow pass reads exactly this field.
const at = (timeScale) => ({ timeScale, simTime: 0, playerId: 1, entities: new Map() });

test('time-stop trips at 0.25 and releases above it (0.26, 1)', () => {
  assert.equal(HUD_TIMESTOP_MAX_TIMESCALE, 0.25);
  assert.equal(resolveHudTimeStop(at(0.1)), true, 'a TK cast target');
  assert.equal(resolveHudTimeStop(at(0.25)), true, 'the threshold itself');
  assert.equal(resolveHudTimeStop(at(0.26)), false, 'just past the threshold releases');
  assert.equal(resolveHudTimeStop(at(1)), false, 'released cast: full strength back');
});

test('moment slow-mo (0.80) never trips the time-stop dim', () => {
  assert.equal(resolveHudTimeStop(at(0.8)), false);
});

test('an unknown clock never reads as time-stop', () => {
  assert.equal(resolveHudTimeStop(null), false);
  assert.equal(resolveHudTimeStop({}), false);
  assert.equal(resolveHudTimeStop({ timeScale: NaN }), false);
  assert.equal(resolveHudTimeStop({ timeScale: undefined }), false);
});

test('fires in both Swarm and Adventure flight (keyed on timeScale alone)', () => {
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

// ── CSS: dim to .33, 120 ms down / 200 ms back, instant under reduce-motion ───
test('the timestop CSS dims radar, objective line and lower cluster to .33 with the brief timings', () => {
  assert.match(HUD_CSS,
    /#hud\[data-sf-timestop="1"\] :is\(\.sf-kit-radar, \.orr-hud-cluster\) \{\s*\n?\s*opacity:\.33; transition:opacity 120ms ease; \}/,
    'radar + lower cluster dim to a third, fast in');
  assert.match(HUD_CSS,
    /#hud\[data-sf-timestop="1"\] > \.sf-leftcontext > :is\(\.sf-mission-tracker, \.sf-objectives, \.sf-nav-readout\) \{\s*\n?\s*opacity:\.33; transition:opacity 120ms ease; \}/,
    'the objective strip head dims with them');
  assert.match(HUD_CSS, /#hud :is\(\.sf-kit-radar, \.orr-hud-cluster\) \{ transition:opacity 200ms ease; \}/,
    'the resting rule carries the slower 200 ms return');
  assert.match(HUD_CSS,
    /> :is\(\.sf-mission-tracker, \.sf-objectives, \.sf-nav-readout\) \{\s*\n?\s*transition:opacity 200ms ease; \}/,
    'objective returns over 200 ms too');
  assert.match(HUD_CSS,
    /html\.sf-reduce-motion #hud :is\(\.sf-kit-radar, \.orr-hud-cluster\),\s*\n?\s*html\.sf-reduce-motion #hud > \.sf-leftcontext > :is\(\.sf-mission-tracker, \.sf-objectives, \.sf-nav-readout\) \{\s*\n?\s*transition:none; \}/,
    'no transition under sf-reduce-motion');
});

test('the lead Telekinesis socket takes a 2 px lit frame that out-specifies the 1 px ready rim', () => {
  assert.match(HUD_CSS,
    /#hud\[data-sf-timestop="1"\] \.sf-pslot\[data-rail-lead="1"\] \{\s*\n?\s*box-shadow:inset 0 0 0 2px var\(--dp-hand, #f2b950\); \}/,
    '2 px frame on the lead socket while time is stopped');
  assert.match(HUD_CSS,
    /\.sf-pslot\[data-rail-lead="1"\]\[data-state="ready"\],\s*\n?\s*\.sf-pslot\[data-rail-lead="1"\]\[data-state="armed"\] \{ box-shadow:inset 0 0 0 1px var\(--dp-hand, #f2b950\); \}/,
    'the existing 1 px rim stays for ordinary ready/armed sockets');
  assert.match(HUD_CSS,
    /#hud\[data-sf-timestop="1"\] \.orr-cluster__key\[data-power="telekinesis"\] \{\s*\n?\s*box-shadow:inset 0 0 0 2px var\(--dp-hand, #f2b950\); filter:brightness\(3\); \}/,
    'the live visor-bar Telekinesis key takes the same frame at full strength inside the dimmed cluster');
});

test('time-stop stacks with calm-dim and the power rail stays full', () => {
  // Calm dim fades the cluster's inner readouts; timestop fades the container —
  // different elements, so they multiply/stack instead of fighting over one property.
  assert.match(HUD_CSS, /#hud\[data-sf-quiet="1"\] \.orr-hud-cluster :is\([^)]*\.orr-numeral[^)]*\)/);
  assert.match(HUD_CSS, /#hud\[data-sf-timestop="1"\] \.sf-prail \{ opacity:1; \}/,
    'the power rail (sibling of the dimmed cluster) is explicitly exempt: labels stay full');
  assert.doesNotMatch(HUD_CSS, /#hud\[data-sf-timestop="1"\][^{]*\.sf-pslot__name\s*\{[^}]*opacity/,
    'no timestop rule dims a socket label');
});

// ── Bench: the flight-timestop shot seeds the live-shaped state ───────────────
test('the bench seeds state.timeScale for flight-timestop (catalog alone photographs plain flight)', () => {
  assert.match(CATALOG_SRC, /\{ id: 'flight-timestop', screen: 'flight', backdrop: 'world', timestop: true, tk: 'ready' \}/,
    'the shot also seats the ready Telekinesis tile (tk precedent) so the frame photographs');
  assert.match(BENCH_SRC, /if \(opts\.timestop\) \{[^}]*state\.timeScale = 0\.1;/,
    'the shot opt seeds the TK target timeScale like the tk precedent seeds its recharge');
  assert.match(BENCH_SRC, /timestop: shot\.timestop/, 'the catalog opt reaches mountFlightHud');
});

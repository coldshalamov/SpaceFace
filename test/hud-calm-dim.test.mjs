// Bottom-third calm dim: the live flight cluster fades to half strength after
// 2.5 s with no hull/shield/armor/energy/heat/charge/lock change, and rises the
// moment any of them changes. Drives the real resolveHudQuiet/tracker from
// hudAttention.js (the one quiet definition hud.js ticks), never a reimplementation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  createHudQuietTracker,
  resolveHudAttention,
  resolveHudQuiet,
  HUD_QUIET_AFTER_S,
} from '../src/ui/hudAttention.js';
import { HUD_CSS } from '../src/ui/views/hudStyles.js';
import { shipConditionMarkup } from '../src/ui/views/hullIntegrity.js';
import { playerImpulseCharges } from '../src/systems/powerVerbs.js';

const HUD_SRC = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
const LINE_RATCHET_SRC = readFileSync(new URL('../src/ui/orrery/lineRatchet.js', import.meta.url), 'utf8');
const FLIGHT_CLUSTER_SRC = readFileSync(new URL('../src/ui/orrery/flightCluster.js', import.meta.url), 'utf8');
const VISOR_SRC = readFileSync(new URL('../src/ui/orrery/visorInstruments.js', import.meta.url), 'utf8');
const HULL_INTEGRITY_SRC = readFileSync(new URL('../src/ui/views/hullIntegrity.js', import.meta.url), 'utf8');

// Live-shaped state: vitals on the player entity (state.entities.get(state.playerId)),
// lock + armed charges on state.player — the same fields hud.js's slow pass reads.
function flightState(t, patch = {}) {
  const p = {
    id: 1,
    hull: 100, hullMax: 100,
    shield: 80, shieldMax: 80,
    armorHp: 50, armorMax: 50,
    cap: 100, capMax: 100,
    boost: { energy: 100, max: 100 },
    data: { weapons: [{ _heat: 0, heatMax: 100 }] },
    ...(patch.p || {}),
  };
  return {
    simTime: t,
    playerId: 1,
    entities: new Map([[1, p]]),
    // Live producer shape: cargo owns the impulse-charge count
    // (powerVerbs.playerImpulseCharges reads player.cargo.items.cmdty_impulse_charge).
    player: { targetId: null, cargo: { items: { cmdty_impulse_charge: 3 } }, ...(patch.player || {}) },
    run: patch.run || { kind: 'adventure', phase: 'active' },
    mode: 'flight',
  };
}

test('quiet arrives after 2.5 s of nothing changing, and not before', () => {
  assert.equal(HUD_QUIET_AFTER_S, 2.5);
  const tracker = createHudQuietTracker();
  assert.equal(resolveHudQuiet(flightState(0), tracker), false, 'first sight arms the window');
  assert.equal(resolveHudQuiet(flightState(2.4), tracker), false);
  assert.equal(resolveHudQuiet(flightState(2.5), tracker), true);
  assert.equal(resolveHudQuiet(flightState(30), tracker), true, 'stays quiet while nothing changes');
});

test('a hull hit wakes the cluster and re-arms the full window', () => {
  const tracker = createHudQuietTracker();
  resolveHudQuiet(flightState(0), tracker);
  assert.equal(resolveHudQuiet(flightState(3), tracker), true);
  // Hull drops at t=3 (the live hit path also stamps lastPlayerHullHitAt).
  assert.equal(resolveHudQuiet(flightState(3, { p: { hull: 84 } }), tracker, { lastPlayerHullHitAt: 3 }), false);
  assert.equal(resolveHudQuiet(flightState(5.4, { p: { hull: 84 } }), tracker, { lastPlayerHullHitAt: 3 }), false);
  assert.equal(resolveHudQuiet(flightState(5.5, { p: { hull: 84 } }), tracker, { lastPlayerHullHitAt: 3 }), true);
});

test('a hull hit inside the window holds the dim off even when the hull value settles', () => {
  const tracker = createHudQuietTracker();
  resolveHudQuiet(flightState(0), tracker);
  assert.equal(resolveHudQuiet(flightState(3), tracker), true);
  assert.equal(resolveHudQuiet(flightState(3, {}), tracker, { lastPlayerHullHitAt: 3 }), false,
    'same signature, fresh hit: not quiet');
  assert.equal(resolveHudQuiet(flightState(5.4), tracker, { lastPlayerHullHitAt: 3 }), false);
  assert.equal(resolveHudQuiet(flightState(5.5), tracker, { lastPlayerHullHitAt: 3 }), true);
});

test('shield, armor, energy (power), boost and heat changes each wake the cluster', () => {
  const cases = [
    ['shield', { p: { shield: 12 } }],
    ['armor', { p: { armorHp: 9 } }],
    ['power pool (cap)', { p: { cap: 41 } }],
    ['boost energy', { p: { boost: { energy: 55, max: 100 } } }],
    ['weapon heat', { p: { data: { weapons: [{ _heat: 80, heatMax: 100 }] } } }],
  ];
  for (const [name, patch] of cases) {
    const tracker = createHudQuietTracker();
    resolveHudQuiet(flightState(0), tracker);
    assert.equal(resolveHudQuiet(flightState(3), tracker), true, `${name}: quiet first`);
    assert.equal(resolveHudQuiet(flightState(3, patch), tracker), false, `${name} change wakes`);
    assert.equal(resolveHudQuiet(flightState(5.4, patch), tracker), false, `${name}: still inside window`);
    assert.equal(resolveHudQuiet(flightState(5.5, patch), tracker), true, `${name}: quiet again after 2.5 s`);
  }
});

test('spending or picking up impulse charges (the live cargo ammo) wakes the cluster', () => {
  // The synthetic state must be the shape the live producer reads.
  assert.equal(playerImpulseCharges(flightState(0)), 3, 'cargo fixture feeds the real producer');
  const held = (n) => ({ player: { cargo: { items: { cmdty_impulse_charge: n } } } });
  const tracker = createHudQuietTracker();
  resolveHudQuiet(flightState(0), tracker);
  assert.equal(resolveHudQuiet(flightState(3), tracker), true);
  assert.equal(resolveHudQuiet(flightState(3, held(2)), tracker), false, 'spending a charge wakes');
  assert.equal(resolveHudQuiet(flightState(5.5, held(2)), tracker), true);
  assert.equal(resolveHudQuiet(flightState(5.5, held(3)), tracker), false, 'picking one up wakes');
  assert.equal(resolveHudQuiet(flightState(8, held(3)), tracker), true);
  // A throw wakes even when the stock number does not move: throwCdT starts counting.
  const thrown = { ...held(3), p: { data: { weapons: [{ _heat: 0, heatMax: 100 }], impulseCharges: { throwCdT: 2 } } } };
  assert.equal(resolveHudQuiet(flightState(8, thrown), tracker), false, 'throw cooldown wakes');
});

test('a lock change wakes the cluster', () => {
  const tracker = createHudQuietTracker();
  resolveHudQuiet(flightState(0), tracker);
  assert.equal(resolveHudQuiet(flightState(3), tracker), true);
  assert.equal(resolveHudQuiet(flightState(3, { player: { targetId: 7 } }), tracker), false,
    'acquiring a lock wakes');
  assert.equal(resolveHudQuiet(flightState(5.5, { player: { targetId: 7 } }), tracker), true);
  assert.equal(resolveHudQuiet(flightState(5.5, { player: { targetId: null } }), tracker), false,
    'dropping the lock wakes');
});

test('quiet runs in a live Swarm (survival) fight, where attention stays "fight"', () => {
  const tracker = createHudQuietTracker();
  const run = { kind: 'survival', phase: 'active', ruleset: 'swarm' };
  const at = (t) => flightState(t, { run });
  assert.equal(resolveHudAttention(at(0), {}), 'fight', 'survival attention is fight for the whole round');
  assert.equal(resolveHudQuiet(at(0), tracker), false);
  assert.equal(resolveHudQuiet(at(2.4), tracker), false);
  assert.equal(resolveHudQuiet(at(2.5), tracker), true,
    'quiet is its own tracker: the dim fires inside a live Swarm round');
  assert.equal(resolveHudAttention(at(2.5), {}), 'fight', 'attention and quiet are independent');
  assert.equal(resolveHudQuiet(at(2.5, { p: { hull: 70 } }), tracker, { lastPlayerHullHitAt: 2.5 }), false,
    'taking a hit in Swarm rises the cluster at once');
});

test('an unknown clock never reads as quiet', () => {
  const tracker = createHudQuietTracker();
  const s = flightState(0);
  s.simTime = NaN;
  assert.equal(resolveHudQuiet(s, tracker), false);
});

// ── Wiring: hud.js ticks quiet beside the attention resolve, ungated ─────────
test('hud.js sets data-sf-quiet in runSlowTetherBlock before the lean-gated paint', () => {
  const start = HUD_SRC.indexOf('function runSlowTetherBlock');
  const end = HUD_SRC.indexOf('function paintSlowTetherReadouts', start);
  assert.ok(start > 0 && end > start, 'runSlowTetherBlock exists');
  const block = HUD_SRC.slice(start, end);
  assert.match(HUD_SRC, /const hudQuietTracker = createHudQuietTracker\(\)/,
    'the tracker instance is the hudAttention one');
  const quietAt = block.indexOf('resolveHudQuiet(state, hudQuietTracker');
  const leanAt = block.indexOf('leanFamilyDue(HUD_FAMILY.READOUTS');
  assert.ok(quietAt > 0, 'quiet is resolved in the slow tether block');
  assert.ok(leanAt > 0 && quietAt < leanAt,
    'quiet ticks before the lean-gated READOUTS paint, so the dim cannot stutter with lean cadence');
  assert.match(block, /setAttr\(root, 'data-sf-quiet'/, 'the attribute lands on the HUD root');
  assert.match(HUD_SRC, /from '\.\/hudAttention\.js'/);
});

// ── CSS: the dim targets the live visor cluster readouts, at the brief's levels ─
test('the quiet CSS dims the live cluster numerals and bars to .55, labels to .8, rise .12s fall .9s', () => {
  assert.match(HUD_CSS, /#hud\[data-sf-quiet="1"\] \.orr-hud-cluster :is\([^)]*\.orr-numeral[^)]*\) \{\s*\n?\s*opacity:\.55; transition:opacity 900ms ease; \}/);
  assert.match(HUD_CSS, /#hud\[data-sf-quiet="1"\] \.orr-hud-cluster :is\([^)]*\.orr-ratchet__numeral[^)]*\) \{\s*\n?\s*opacity:\.55;/,
    'the Line Class numeral dims with the other readings');
  assert.match(HUD_CSS, /#hud\[data-sf-quiet="1"\] \.orr-hud-cluster \.orr-visor__meter-fill \{\s*\n?\s*opacity:\.55; transition:opacity 900ms ease, transform 180ms/);
  assert.match(HUD_CSS, /#hud\[data-sf-quiet="1"\] \.orr-hud-cluster :is\([^)]*\.sf-integrity__label[^)]*\) \{\s*\n?\s*opacity:\.8; transition:opacity 900ms ease; \}/);
  assert.match(HUD_CSS, /#hud \.orr-hud-cluster :is\([^)]*\.orr-numeral[^)]*\) \{ transition:opacity 120ms ease; \}/,
    'the resting rule carries the fast 120 ms rise');
  assert.match(HUD_CSS, /html\.sf-reduce-motion #hud \.orr-hud-cluster :is\([^)]*\.orr-numeral[^)]*\) \{ transition:none; \}/,
    'no transition under sf-reduce-motion');
  assert.doesNotMatch(HUD_CSS, /#hud\[data-sf-quiet="1"\][^{]*\.sf-bar/,
    'no quiet rule targets the legacy .sf-bar rows (fixture-only markup, no live caller)');
});

// Every class the quiet CSS dims is emitted by a shipped builder that mounts
// into the live flight HUD — the selectors cannot match nothing.
test('every dimmed selector target is emitted by the live flight builders', () => {
  // Hull/shield values, labels and meter-fill bars: the shipped compact markup
  // createVisorReadouts mounts verbatim into the visor cluster.
  const markup = shipConditionMarkup('ship_kestrel', undefined, { compact: true });
  for (const cls of [
    'sf-integrity__hull-value', 'sf-integrity__shield-value',
    'sf-integrity__label', 'sf-integrity__shield-label',
    'orr-visor__meter-fill', 'sf-integrity__bar-fill--hull', 'sf-integrity__bar-fill--shield',
  ]) {
    assert.ok(markup.includes(cls), `shipConditionMarkup compact emits .${cls}`);
  }
  assert.match(HULL_INTEGRITY_SRC, /data-meter="hull"/);
  assert.match(HULL_INTEGRITY_SRC, /data-meter="shield"/);

  // Line Class numeral + its labels: lineRatchet.js builds them into the cluster's left instrument.
  assert.match(LINE_RATCHET_SRC, /el\('b', 'orr-ratchet__numeral'/);
  assert.match(LINE_RATCHET_SRC, /el\('span', 'orr-label orr-ratchet__word', 'Line'\)/);

  // Heat label/value: flightCluster builds .orr-label + .orr-value, visorInstruments
  // seats them in .orr-visor__line inside .orr-visor__reading[data-meter="heat"].
  assert.match(FLIGHT_CLUSTER_SRC, /el\('span', 'orr-label', 'Heat'\)/);
  assert.match(FLIGHT_CLUSTER_SRC, /el\('b', 'orr-value'\)/);
  assert.match(VISOR_SRC, /heat\.dataset\.meter = 'heat'/);
  assert.match(VISOR_SRC, /el\('span', 'orr-visor__meter-fill'\)/);

  // Ammo counts on the power sockets.
  assert.match(FLIGHT_CLUSTER_SRC, /el\('span', 'orr-cluster__count'\)/);

  // And the host they all mount under.
  assert.match(readFileSync(new URL('../src/ui/orrery/hudAdapter.js', import.meta.url), 'utf8'),
    /host\.className = 'orr-hud-cluster'/);
});

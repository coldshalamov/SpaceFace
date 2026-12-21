// R113 reserve packet — aceMemory ordinary-route repeat screening (run 20261219T000100Z).
//
// Changed site: _tickRamPasses fused Object.keys(returns) into a for...in consumer walk
// (own-key guard keeps Object.keys semantics). Pins: populate+order, shrink during the
// voice callback, empty, role/passive/dead/range/stale gates, re-entrant tick.
// NO_CHANGE sites pinned so a future optimization must keep their exact semantics:
// applyStyleLoadoutToSpec (first-match/dedupe/order/retained array), matchingRecentTrick
// newest-wins through _playerKill, normalizeActiveReturnsSteps trim/recycle/empty.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { factions } from '../src/systems/factions.js';
import { aceMemory, applyStyleLoadoutToSpec } from '../src/systems/aceMemory.js';
import {
  ACE_RAM_PASS_TELEGRAPH_TICKS,
  ACE_RAM_PASS_WINDOW_TICKS,
  aceById,
  styleLoadoutForAce,
} from '../src/data/namedAces.js';

function boot(seed = 90210) {
  const sim = createSimulation({ seed, systems: [factions, aceMemory] });
  const state = sim.state;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 100, hull: 100, hullMax: 100,
    data: { intent: {}, ai: {} },
  });
  state.playerId = player.id;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  return { sim, state, bus: sim.bus, player, sys: sim.registry.get('aceMemory') };
}

function armBoss(t, pos, { passState = 'armed', ai = {} } = {}) {
  return t.sim.spawn({
    type: 'ship', team: 1, pos, vel: { x: 0, z: 0 },
    radius: 8, mass: 100, hull: 100, hullMax: 100,
    data: { intent: {}, ai, acePass: { kind: 'ram_pass', state: passState } },
  });
}

function bindReturn(t, boss, aceId = 'ace_yara_no_cut', requestId = 'req') {
  t.state.aceMemory.activeReturns[String(boss.id)] = { aceId, requestId, role: 'boss' };
}

function tickRamPasses(t) {
  t.sys._returnAccum = 0;
  t.sys.update(0.5, t.state);
}

test('R113 _tickRamPasses: populated returns telegraph in ascending key order with tick math', () => {
  const t = boot(90210);
  const b1 = armBoss(t, { x: 100, z: 0 });
  const b2 = armBoss(t, { x: 200, z: 0 });
  // Inserted in reverse; integer-like keys enumerate ascending either way.
  bindReturn(t, b2, 'ace_yara_no_cut', 'req2');
  bindReturn(t, b1, 'ace_yara_no_cut', 'req1');
  const seen = [];
  t.bus.on('aceMemory:ramPass', (p) => seen.push(p));
  t.state.tick = 1000;
  tickRamPasses(t);
  assert.deepEqual(seen.map((p) => p.entityId), [b1.id, b2.id]);
  for (const boss of [b1, b2]) {
    assert.equal(boss.data.acePass.state, 'telegraphed');
    assert.equal(boss.data.acePass.telegraphTick, 1000);
    assert.equal(boss.data.acePass.authorizedAtTick, 1000 + ACE_RAM_PASS_TELEGRAPH_TICKS);
    assert.equal(boss.data.acePass.untilTick, 1000 + ACE_RAM_PASS_TELEGRAPH_TICKS + ACE_RAM_PASS_WINDOW_TICKS);
  }
});

test('R113 _tickRamPasses: a return deleted by the voice callback is not telegraphed (shrink)', () => {
  const t = boot(90210);
  const b1 = armBoss(t, { x: 100, z: 0 });
  const b2 = armBoss(t, { x: 200, z: 0 });
  bindReturn(t, b1, 'ace_yara_no_cut', 'req1');
  bindReturn(t, b2, 'ace_yara_no_cut', 'req2');
  const seen = [];
  t.bus.on('aceMemory:ramPass', (p) => seen.push(p));
  let shrunk = false;
  t.bus.on('aceMemory:voice', () => {
    if (shrunk) return;
    shrunk = true;
    delete t.state.aceMemory.activeReturns[String(b2.id)];
  });
  tickRamPasses(t);
  assert.equal(shrunk, true, 'shrink happened during the first bark');
  assert.deepEqual(seen.map((p) => p.entityId), [b1.id], 'deleted-later return never telegraphs');
  assert.equal(b1.data.acePass.state, 'telegraphed');
  assert.equal(b2.data.acePass.state, 'armed', 'removed binding leaves the hull untouched');
});

test('R113 _tickRamPasses: re-entrant tick from the voice callback telegraphs each boss once', () => {
  const t = boot(90210);
  const b1 = armBoss(t, { x: 100, z: 0 });
  const b2 = armBoss(t, { x: 200, z: 0 });
  bindReturn(t, b1, 'ace_yara_no_cut', 'req1');
  bindReturn(t, b2, 'ace_yara_no_cut', 'req2');
  const seen = [];
  t.bus.on('aceMemory:ramPass', (p) => seen.push(p));
  let nested = false;
  t.bus.on('aceMemory:voice', () => {
    if (nested) return;
    nested = true;
    t.sys._tickRamPasses(t.state);
  });
  t.state.tick = 500;
  tickRamPasses(t);
  assert.equal(nested, true);
  assert.deepEqual(seen.map((p) => p.entityId), [b2.id, b1.id],
    'nested telegraph emits inside the outer bark, before the outer ramPass emit; no duplicates');
  assert.equal(b1.data.acePass.telegraphTick, 500);
  assert.equal(b2.data.acePass.state, 'telegraphed');
});

test('R113 _tickRamPasses: empty returns are a no-op', () => {
  const t = boot(90210);
  const boss = armBoss(t, { x: 100, z: 0 });
  const seen = [];
  t.bus.on('aceMemory:ramPass', (p) => seen.push(p));
  tickRamPasses(t);
  assert.deepEqual(seen, []);
  assert.equal(boss.data.acePass.state, 'armed');
});

test('R113 _tickRamPasses: escort/passive/dead/far/telegraphed/stale bindings are skipped', () => {
  const t = boot(90210);
  const valid = armBoss(t, { x: 100, z: 0 });
  const escort = armBoss(t, { x: 100, z: 0 });
  const passive = armBoss(t, { x: 100, z: 0 }, { ai: { passive: true } });
  const dead = armBoss(t, { x: 100, z: 0 });
  dead.alive = false;
  const far = armBoss(t, { x: 5000, z: 0 });
  const already = armBoss(t, { x: 100, z: 0 }, { passState: 'telegraphed' });
  already.data.acePass.telegraphTick = 42;
  bindReturn(t, valid);
  t.state.aceMemory.activeReturns[String(escort.id)] = { aceId: 'ace_yara_no_cut', requestId: 'r', role: 'escort' };
  bindReturn(t, passive);
  bindReturn(t, dead);
  bindReturn(t, far);
  bindReturn(t, already);
  t.state.aceMemory.activeReturns['999999'] = { aceId: 'ace_yara_no_cut', requestId: 'r', role: 'boss' };
  const seen = [];
  t.bus.on('aceMemory:ramPass', (p) => seen.push(p));
  tickRamPasses(t);
  assert.deepEqual(seen.map((p) => p.entityId), [valid.id]);
  assert.equal(already.data.acePass.telegraphTick, 42, 'preset telegraph untouched');
  assert.equal(escort.data.acePass.state, 'armed');
  assert.equal(passive.data.acePass.state, 'armed');
  assert.equal(far.data.acePass.state, 'armed');
});

// ── NO_CHANGE pins ──────────────────────────────────────────────────────────────

test('R113 applyStyleLoadoutToSpec (no change): capability order/dedupe, retained array untouched', () => {
  const ace = aceById('ace_yara_no_cut');
  const loadout = styleLoadoutForAce(ace, 'fling');
  const existingCaps = ['tug'];
  const spec = { data: { ai: { capabilities: existingCaps }, weapons: [] } };
  applyStyleLoadoutToSpec(spec, loadout);
  assert.deepEqual(spec.data.ai.capabilities, ['tug', 'counter_tether_cut']);
  assert.deepEqual(existingCaps, ['tug'], 'original capabilities array is not mutated');
  assert.notEqual(spec.data.ai.capabilities, existingCaps, 'result is a fresh array');
});

test('R113 applyStyleLoadoutToSpec (no change): existing/duplicate/unknown weapon defs resolve once', () => {
  const ace = aceById('ace_yara_no_cut');
  const fling = styleLoadoutForAce(ace, 'fling');
  const held = { data: { ai: {}, weapons: [{ defId: 'wpn_momentum_sink_s' }] } };
  applyStyleLoadoutToSpec(held, fling);
  assert.equal(held.data.weapons.length, 1, 'defId already on the hull is not re-added');

  const fresh = { data: { ai: {}, weapons: [] } };
  applyStyleLoadoutToSpec(fresh, fling);
  assert.equal(fresh.data.weapons.length, 1);
  assert.equal(fresh.data.weapons[0].defId, 'wpn_momentum_sink_s');
  assert.equal(fresh.data.weapons[0].name, 'Momentum Sink S', 'base def fields spread first-match');
  assert.equal(fresh.data.weapons[0].slotIndex, 0);
  assert.deepEqual(fresh.data.styleWeapons, ['wpn_momentum_sink_s']);

  const dupLoadout = { style: 'gun', weapons: ['wpn_pulse_laser_s', 'wpn_pulse_laser_s', 'wpn_nope_x'], capabilities: [] };
  const dup = { data: { ai: {}, weapons: [] } };
  applyStyleLoadoutToSpec(dup, dupLoadout);
  assert.deepEqual(dup.data.weapons.map((w) => w.defId), ['wpn_pulse_laser_s'],
    'second duplicate sees the first push; unknown id skipped');
});

test('R113 matchingRecentTrick via _playerKill (no change): newest trick wins, secondary matches', () => {
  const t = boot(90210);
  const kill = (id) => t.bus.emit('entity:killed', {
    id, killerId: t.player.id, type: 'ship', factionId: 'faction_reach',
  });
  t.state.stunts = { recentTricks: [
    { trickId: 'tow_kill', targetId: 111 },
    { trickId: 'rock_discovery', secondaryIds: [222, 111] },
  ] };
  kill(111);
  assert.equal(t.state.aceMemory.playerStyle.counts.rock, 1, 'newest trick wins over older targetId match');
  assert.equal(t.state.aceMemory.playerStyle.lastStyle, 'rock');

  t.state.stunts = { recentTricks: [
    { trickId: 'rock_discovery', secondaryIds: [222, 111] },
    { trickId: 'tow_kill', targetId: 111 },
  ] };
  kill(111);
  assert.equal(t.state.aceMemory.playerStyle.counts.fling, 1, 'reversed order: newest fling trick wins');

  kill(333);
  assert.equal(t.state.aceMemory.playerStyle.counts.gun, 1, 'no matching trick falls back to gun');
});

test('R113 normalizeActiveReturnsSteps (no change): bound hulls kept, stale/recycled trimmed, empty clears', () => {
  const t = boot(90210);
  const hull = armBoss(t, { x: 0, z: 0 });
  hull.data.aceMemory = { aceId: 'ace_yara_no_cut', requestId: 'req1' };
  const recycled = armBoss(t, { x: 0, z: 0 });
  recycled.data.aceMemory = { aceId: 'ace_other', requestId: 'req1' };
  t.sys.deserialize({
    schemaVersion: 2, news: {}, cultureIntros: {}, planetChallenges: {},
    playerStyle: { counts: { fling: 0, gun: 0, rock: 0 } },
    ace_yara_no_cut: {
      id: 'ace_yara_no_cut', encountered: true, returnRequestId: 'req1',
      activeReturnIds: [hull.id, 88888, recycled.id],
    },
    activeReturns: {
      [String(hull.id)]: { aceId: 'ace_yara_no_cut', requestId: 'req1', role: 'boss' },
      [String(recycled.id)]: { aceId: 'ace_yara_no_cut', requestId: 'req1', role: 'escort' },
      77777: { aceId: 'ace_yara_no_cut', requestId: 'req1', role: 'boss' },
    },
  });
  assert.deepEqual(Object.keys(t.state.aceMemory.activeReturns), [String(hull.id)]);
  assert.equal(t.state.aceMemory.activeReturns[String(hull.id)].role, 'boss');
  assert.deepEqual(t.state.aceMemory.ace_yara_no_cut.activeReturnIds, [hull.id]);

  t.sys.deserialize({
    schemaVersion: 2, news: {}, cultureIntros: {}, planetChallenges: {},
    ace_yara_no_cut: { id: 'ace_yara_no_cut', encountered: true, returnRequestId: 'req1', activeReturnIds: [1, 2] },
    activeReturns: {},
  });
  assert.deepEqual(t.state.aceMemory.activeReturns, {});
  assert.deepEqual(t.state.aceMemory.ace_yara_no_cut.activeReturnIds, []);
});

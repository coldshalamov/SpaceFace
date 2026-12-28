// The Swarm's small ships fight where the pilot can see them: they wait, dive and shoot inside
// pairs of distances shaped like the picture, wide to the side and short above and below.
import assert from 'node:assert/strict';
import test from 'node:test';

import { AICoreBrain, PACK_PHASE } from '../src/ai/core/brain.js';
import { pdGlassPosition } from '../src/ai/pdScreen.js';
import { captureFighterRows, resumeFighter } from '../src/ai/core/save.js';
import { PACK_ARCHETYPES, SWARM_FIGHT_PAIRS, SWARM_PACK_ARCHETYPES, packArchetypeFor, pairRadius, pairReach, waitPairFor } from '../src/data/aiBehaviours.js';
import { createBus } from '../src/core/eventBus.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { bootFoundrySwarm, DT } from './helpers/foundryHallRuntime.mjs';

const { fire, leash, dive } = SWARM_FIGHT_PAIRS;
const SMALL = new Set(Object.keys(SWARM_PACK_ARCHETYPES));
const kindOf = (e) => e?.data?.lootTableId || e?.data?.enemyTypeId;

test('round two, a pilot who sits still: the pack shoots, and never from outside the picture', { timeout: 300_000 }, async (t) => {
  const { runtime, state, bus, player } = await bootFoundrySwarm({ startWave: 2 });
  t.after(() => runtime.dispose());
  const shots = [];
  bus.on('combat:fire', (p) => {
    const e = state.entities.get(p.ownerId);
    if (!SMALL.has(kindOf(e)) || e.data.runCohort !== 'survival') return;
    const from = p.origin || p.pos || e.pos;
    shots.push({ kind: kindOf(e), reach: pairReach(from.x - player.pos.x, from.z - player.pos.z, fire) });
  });
  const inside = new Set();
  const away = new Map();
  let worst = 0;
  for (let i = 0; i < 40 * 60; i++) {
    if (i % 60 === 0) player.hull = player.hullMax;
    runtime.step(DT);
    for (const e of state.entityList) {
      if (e.alive === false || !SMALL.has(kindOf(e)) || e.data.runCohort !== 'survival') continue;
      if (pairReach(e.pos.x - player.pos.x, e.pos.z - player.pos.z, leash) <= 1) { inside.add(e.id); away.set(e.id, 0); }
      else if (inside.has(e.id)) { away.set(e.id, away.get(e.id) + 1); worst = Math.max(worst, away.get(e.id)); }
    }
  }
  assert.ok(shots.filter((s) => s.kind === 'wasp_swarmer').length >= 20, `Wasps shoot (${shots.length})`);
  const far = shots.filter((s) => s.reach > 1.05);
  assert.equal(far.length, 0, `no small ship shoots from off the glass (${far.map((s) => `${s.kind} ${s.reach.toFixed(2)}`).slice(0, 4)})`);
  assert.ok(inside.size >= 6, 'the pack reached the pilot');
  assert.ok(worst <= 8 * 60, `nobody drifts off for good (${(worst / 60).toFixed(1)} s)`);
});

function world(spots, kind = 'wasp_swarmer', { swarm = true, wave = 3, rocks = [], vel = { x: 0, z: 0 } } = {}) {
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel, radius: 10, rot: 0, data: {} };
  const rows = spots.map(([x, z], i) => ({ id: i + 2, type: 'ship', alive: true, team: 1, pos: { x, z }, vel: { x: 0, z: 0 },
    radius: 12, rot: Math.atan2(-z, -x), data: { runCohort: 'survival', lootTableId: kind, enemyTypeId: kind,
      ...(swarm ? { swarmFeel: true } : {}),
      ai: { wingId: 'one', activity: { kind: 'attack_run', startedTick: 0 }, motive: 'arena_contract',
        engagementTrigger: 'authorized_hostile_spawn', zoneId: 'foundry', approachTelegraph: 'engine_flare',
        noFireResponseWindowS: 1, huntPlayer: true } } }));
  const ships = [player, ...rows];
  const bodies = [...ships, ...rocks.map(([x, z], i) => ({ id: 100 + i, type: 'asteroid', alive: true, collides: true,
    pos: { x, z }, vel: { x: 0, z: 0 }, radius: 14, mass: 120, data: {} }))];
  const state = {
    playerId: 1, tick: 0, simTime: 0, entities: new Map(bodies.map((e) => [e.id, e])), entityList: bodies,
    settings: { gameplay: { physicsBackend: 'rapier-dynamic' } },
    physicsRuntime: { diagnostics: { backend: 'rapier-dynamic', sg02Ready: true } },
    input: { actions: {} }, simCatchupIndex: 0, run: { kind: 'survival', phase: 'active', wave },
  };
  const brain = new AICoreBrain({ seed: 11 });
  const ctx = { bus: createBus() };
  const step = () => {
    const tick = ++state.tick;
    state.simTime = tick * DT;
    brain.step(state, ctx, ships, tick);
    brain.submitControls(state, (e, control) => {
      const c = Math.cos(e.rot), s = Math.sin(e.rot);
      const f = (control.forceLocal ? control.forceLocal.forward : 0) * 96;
      const r = (control.forceLocal ? control.forceLocal.right : 0) * 52;
      e.vel.x += (c * f - s * r) * DT; e.vel.z += (s * f + c * r) * DT;
      e.rot += (control.torqueYaw || 0) * 2.4 * DT;
    });
    for (const e of ships) { e.pos.x += e.vel.x * DT; e.pos.z += e.vel.z * DT; }
  };
  return { state, brain, player, rows, step };
}
const ten = (ox, oz) => Array.from({ length: 10 }, (_, i) => [ox + (i % 5 - 2) * 26 * (oz ? 1 : 0) + (i > 4 ? 26 : 0) * (ox ? 1 : 0),
  oz + (i % 5 - 2) * 26 * (ox ? 1 : 0) + (i > 4 ? 26 : 0) * (oz ? 1 : 0)]);

for (const [where, spots] of [['the side', ten(400, 0)], ['above', ten(0, 400)]]) {
  test(`ten Wasps from ${where} all keep diving, the back rank too`, () => {
    const w = world(spots);
    const runs = new Map(w.rows.map((e) => [e.id, 0]));
    const was = new Map();
    for (let i = 0; i < 40 * 60; i++) {
      w.step();
      for (const e of w.rows) {
        const phase = w.brain.records.get(e.id)?.phase;
        if (phase === PACK_PHASE.STRIKE && was.get(e.id) !== phase) runs.set(e.id, runs.get(e.id) + 1);
        was.set(e.id, phase);
      }
    }
    for (const [id, n] of runs) assert.ok(n >= 5, `Wasp ${id} dives again and again (${[...runs.values()]})`);
  });
}

test('a pack behind loose rocks closes on a pilot flying away from it', () => {
  // A band of drifting rocks, each a ship's length or two from the next, between the pack and the pilot.
  const rocks = [];
  for (let row = 0; row < 4; row++) for (let i = -6; i <= 6; i++) rocks.push([150 + row * 85, i * 85 + (row % 2) * 42]);
  const w = world(ten(560, 0), 'wasp_swarmer', { rocks, vel: { x: -90, z: 0 } });
  const met = new Set();
  let first = null;
  for (let i = 0; i < 12 * 60; i++) {
    w.step();
    for (const e of w.rows) {
      if (pairReach(e.pos.x - w.player.pos.x, e.pos.z - w.player.pos.z, leash) > 1) continue;
      met.add(e.id);
      first ??= i / 60;
    }
  }
  const gaps = w.rows.map((e) => Math.round(Math.hypot(e.pos.x - w.player.pos.x, e.pos.z - w.player.pos.z)));
  assert.ok(first != null && first <= 8.5, `the first gets through and catches the pilot (${first} s; now at ${gaps})`);
  assert.equal(met.size, 10, `the pack follows it (${met.size} of 10; now at ${gaps})`);
});

test('a Dart lights its fuse inside the dive pair', () => {
  const w = world([[400, 0]], 'detonator_dart');
  let lit = null;
  for (let i = 0; i < 900 && !lit; i++) {
    w.step();
    if (w.brain.records.get(2)?.phase === PACK_PHASE.WINDUP) lit = pairReach(w.rows[0].pos.x, w.rows[0].pos.z, dive);
  }
  assert.ok(lit && lit <= 1.05, `lit at ${lit}`);
});

test('only a Swarm fighter gets the glass rows, and rounds one and two wait inside a crate\'s swing', () => {
  assert.equal(packArchetypeFor('wasp_swarmer'), PACK_ARCHETYPES.wasp_swarmer);
  assert.equal(packArchetypeFor('wasp_swarmer', true), SWARM_PACK_ARCHETYPES.wasp_swarmer);
  assert.equal(packArchetypeFor('lancer_sniper'), PACK_ARCHETYPES.lancer_sniper);
  assert.equal(!!packArchetypeFor('quiet_ghost').adventure, false, 'an Adventure Ghost still snipes from far out');
  const w = world([[400, 0]], 'wasp_swarmer', { swarm: false });
  w.step();
  assert.equal(w.brain.records.get(2).arch, PACK_ARCHETYPES.wasp_swarmer);
  const place = (round, lane) => Math.hypot(pairRadius(1, 0, waitPairFor(round)), lane);
  assert.ok(place(1, 60) <= 113 && place(2, 60) <= 113, 'a crate at 108 meets a Wasp 12 wide');
  assert.ok(place(3, 0) >= 120, 'from round three you go to them or bring a bigger haul');
});

// Round seven also flies the harmless Gold Wasp through the room: the Lancers' business is with the pilot.
// Seed 7 is a round eight whose Jackals sweep out of the picture in the middle of their drop runs.
for (const [round, kind, runs, shotsAtLeast, seed = 4242] of [[6, 'bruiser_brawler', 4, 6], [7, 'lancer_sniper', 8, 6], [8, 'mine_layer_jackal', 4, 8], [8, 'mine_layer_jackal', 4, 8, 7],
  [13, 'quiet_ghost', 6, 6], [11, 'warden_escort', 3, 20], [14, 'field_anchor_controller', 3, 1], [17, 'pd_screen_escort', 8, 60]]) {
  test(`round ${round}${seed === 4242 ? '' : ` (seed ${seed})`}, a pilot who sits still: every ${kind} winds up and fires from inside the picture`, { timeout: 300_000 }, async (t) => {
    const { runtime, state, bus, player } = await bootFoundrySwarm({ seed, startWave: round });
    t.after(() => runtime.dispose());
    const reach = (at, pair) => pairReach(at.x - player.pos.x, at.z - player.pos.z, pair);
    const lit = [], shots = [], strangers = [];
    const one = (id) => { const e = state.entities.get(id); return e?.data?.runCohort === 'survival' && kindOf(e) === kind ? e : null; };
    bus.on('ai:telegraph', (p) => {
      const e = one(p.entityId);
      if (!e || p.phase === 'incoming_mass') return;
      lit.push({ reach: reach(e.pos, dive), tick: state.tick, id: e.id, phase: p.phase,
        mine: p.mineId, x: e.pos.x - player.pos.x, z: e.pos.z - player.pos.z });
      if (p.targetId != null && p.targetId !== player.id) strangers.push(p.targetId);
    });
    bus.on('combat:fire', (p) => { const e = one(p.ownerId); if (e) shots.push(reach(p.origin || p.pos || e.pos, fire)); });
    noteSwarmPilotAction(state);
    let linked = false;
    // The Anchors come behind the rest of their round, some twenty seconds in.
    for (let i = 0; i < (round === 14 ? 50 : 40) * 60; i++) {
      player.hull = player.hullMax; runtime.step(DT);
      if (kind === 'warden_escort' && i % 30 === 0) linked ||= state.entityList.some((e) => kindOf(e) === kind && e.data.swarmSpecialist?.linkEnergy > 0);
    }
    assert.equal(linked, kind === 'warden_escort', 'a Warden on the pack brain still throws its guard link over a packmate');
    assert.ok(lit.length >= runs && shots.length >= shotsAtLeast, `they wind up and fire (${lit.length} runs, ${shots.length} shots)`);
    assert.deepEqual(strangers, [], 'every attack is aimed at the pilot');
    const outside = lit.find(cue => !(cue.reach <= 1.1));
    if (outside) assert.fail(`lit at ${outside.reach.toFixed(2)} ${JSON.stringify(lit.filter(c => c.id === outside.id))}`);
    if (kind === 'mine_layer_jackal') {
      // The placement mark also emits ai:telegraph. It must never stand in for a real windup.
      const flares = lit.filter(cue => cue.phase === 'wake_cue');
      assert.ok(flares.length >= runs, `only ${flares.length} wake flares`);
      for (const cue of flares) assert.ok(pairReach(cue.x, cue.z, fire) <= 1, `wake flare outside the gun line ${JSON.stringify(cue)}`);
      assert.ok(lit.some(cue => cue.mine != null), 'at least one forecast became a real mine');
    }
    // A Jackal's gun shuts at the line; its muzzle can still sit a few units past it as the hull sweeps out.
    const off = shots.filter((r) => r > 1.05).length;
    assert.ok(off <= (kind === 'mine_layer_jackal' ? shots.length * 0.15 : 0), `${off} of ${shots.length} from outside`);
  });
}

test('an Anchor holds still while it spools, so only a shove breaks its field', { timeout: 300_000 }, async (t) => {
  const { runtime, state, player } = await bootFoundrySwarm({ startWave: 14 });
  t.after(() => runtime.dispose());
  noteSwarmPilotAction(state);
  const held = new Set(), broken = new Set();
  for (let i = 0; i < 50 * 60; i++) {
    player.hull = player.hullMax; runtime.step(DT);
    for (const e of state.entityList) {
      const view = kindOf(e) === 'field_anchor_controller' ? e.data.swarmSpecialist : null;
      if (view?.anchorActive) held.add(`${e.id}:${view.phaseStartedAt}`);
      if (view?.interrupted) broken.add(`${e.id}:${view.interruptedAt}`);
    }
  }
  assert.ok(held.size >= 3, `the field comes up again and again (${held.size})`);
  assert.ok(broken.size <= held.size * 0.25, `${broken.size} broke with nobody shoving, ${held.size} held`);
});

test('a guard stands on the pilot\'s side of its ward and swings round him, never through him', () => {
  const pair = SWARM_FIGHT_PAIRS.wait, out = {};
  pdGlassPosition({ pos: { x: 300, z: 0 } }, { pos: { x: 120, z: 0 } }, 0, 0, pair, 0.85, out);
  assert.ok(out.x > 0 && out.x < 120 && Math.abs(out.z) < 1e-6, 'in front of the ward');
  pdGlassPosition({ pos: { x: 100, z: 0 } }, { pos: { x: 75, z: 0 } }, 0, 0, pair, 0.85, out);
  assert.ok(out.x > 40 && out.x < 60, 'a ward that comes in close still has its guard in front of it');
  pdGlassPosition({ pos: { x: 100, z: 1 } }, { pos: { x: -120, z: 0 } }, 0, 0, pair, 0.85, out);
  assert.ok(out.x > 0 && out.z > 20, 'the ward crossed over: the guard goes round');
});

test('the first three Wasps go down at the door and the other seven are diving four seconds later', { timeout: 300_000 }, async (t) => {
  const { runtime, state, bus, player } = await bootFoundrySwarm({ startWave: 1 });
  t.after(() => runtime.dispose());
  const pack = () => state.entityList.filter((e) => e.alive !== false && e.data?.runCohort === 'survival' && kindOf(e) === 'wasp_swarmer');
  for (let i = 0; i < 60; i++) runtime.step(DT);
  const first = pack();
  assert.equal(first.length, 3);
  for (let i = 0; i < 180; i++) runtime.step(DT);
  for (const e of first) { e.alive = false; e.hull = 0; bus.emit('entity:killed', { id: e.id, killerId: player.id }); }
  let dive1 = null; let near = Infinity;
  const came = new Set();
  bus.on('ai:telegraph', (p) => { if (kindOf(state.entities.get(p.entityId)) === 'wasp_swarmer') dive1 ??= state.tick; });
  const t0 = state.tick;
  for (let i = 0; i < 10 * 60; i++) {
    player.hull = player.hullMax; runtime.step(DT);
    for (const e of pack()) {
      const gap = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
      near = Math.min(near, gap);
      if (gap < 90) came.add(e.id);
    }
  }
  assert.ok(dive1 && dive1 - t0 <= 4.5 * 60, `first dive after ${((dive1 - t0) / 60).toFixed(1)} s`);
  assert.ok(near < 90, `they come in past the wreckage (${near.toFixed(0)})`);
  // One lucky ship is not the pack: the crate, the rocks and the three wrecks lie between them and him.
  assert.ok(came.size >= 5, `most of the seven come in (${came.size})`);
});

test('a ship outside its leash comes back on the same tick after a save', () => {
  const w = world([[260, 0]]);
  w.step(); w.step(); w.step();
  const row = captureFighterRows(w.brain, w.state).find((r) => r.entityId === 2);
  const rec = w.brain.records.get(2);
  assert.ok(rec.farTick >= 0, 'it has been counted as away');
  assert.equal(row.farTick, rec.farTick);
  const fresh = (farTick) => { const r = { ...rec, farTick: -7 }; resumeFighter(r, { ...JSON.parse(JSON.stringify(row)), farTick }, w.state, { byEntity: new Map() }); return r.farTick; };
  assert.equal(fresh(row.farTick), rec.farTick);
  for (const bad of [undefined, null, 1.5, -3, w.state.tick + 1]) assert.equal(fresh(bad), -1);
});

test('nobody parks for free: a pilot who stops between machines is found and shot at', { timeout: 300_000 }, async () => {
  // Hall-local: inside the gatehouse, two slots between a press line and a wall, two between slabs.
  for (const [x, z] of [[-400, 220], [2160, 180], [-2280, 180], [-160, 1260], [560, -980]]) {
    const { runtime, state, player } = await bootFoundrySwarm({ startWave: 2 });
    try {
      const { at } = activeFoundryHall(state);
      let hits = 0;
      let last = null;
      let quiet = 0;
      for (let i = 0; i < 32 * 60; i++) {
        player.pos.x = at.x + x; player.pos.z = at.z + z;
        player.vel.x = 0; player.vel.z = 0;
        if (i === 20) noteSwarmPilotAction(state);
        const before = player.hull + (player.shield || 0);
        runtime.step(DT);
        if (player.hull + (player.shield || 0) < before - 0.01) { hits += 1; last = i; }
        if (last != null) quiet = Math.max(quiet, i - last);
        player.hull = player.hullMax;
      }
      assert.ok(hits >= 20, `parked at ${x},${z}: hit ${hits} times in half a minute`);
      assert.ok(quiet <= 12 * 60, `parked at ${x},${z}: left alone for ${(quiet / 60).toFixed(1)} s`);
    } finally { runtime.dispose(); }
  }
});

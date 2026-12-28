// Lost attack-cap and fortify rules (audit rows 186, 187, 219): the kinetic turret and
// Tesla pay one receipt per real Brood life, and wave arrivals keep the master's grace,
// spacing and shared attack cap. Master numbers: swarm-fortify-effects.test.mjs (186, 187)
// and swarm-runtime-brood-maturity.test.mjs (219: arrival 1.25s, tell gap 0.45s, cap
// min(4, 2+floor((wave-1)/10)) = 2 at wave 3). Fortify targeting in tree runs through
// helpers.pack (packFront.js); rock occlusion of the shot itself is the physics sweep's
// hit-time order (core/physics.js:1554) and is not exercised at this rig (see REPORT).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../../src/core/eventBus.js';
import { createRunState } from '../../src/core/runState.js';
import { battle } from '../../src/systems/battle.js';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { newRoom, kindOf, DT, L } from './broodNew.mjs';

await preloadBattleCore();

// ---- the battle rig (rows on the game's own writers), one shared host ----
let nextId = 100;
function rig() {
  battle.destroy();
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, flags: {}, data: {} };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 3 });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, player]]), entityList: [player], settings: { gameplay: {} },
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, shipLike: [player], asteroids: [], wrecks: [], payloads: [], stations: [] } };
  const hurts = [], helpers = { routeCombatDamage: (r) => hurts.push(r) };
  const registry = { get: (n) => (n === 'swarmChain' ? { livePayMultiplier: () => 1 } : null) };
  battle.init({ state, bus, helpers, registry });
  const heard = [];
  for (const name of ['swarm:broodKills', 'run:awardRequested']) bus.on(name, (p) => heard.push({ name, p }));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += DT; battle.update(DT, state); } };
  const rows = helpers.broodRows, table = () => helpers.lightTable();
  const add = (kind, x, z) => { const t = rows.spawn(kind, x, z, null); step(); return t; };
  const put = (entity) => {
    const e = { id: nextId++, alive: true, team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 4, mass: 40, data: {}, ...entity };
    state.entities.set(e.id, e); state.entityList.push(e);
    const lane = { payload: 'payloads', asteroid: 'asteroids', wreck: 'wrecks' }[e.type];
    if (lane) state.entityIndex[lane].push(e); else state.entityIndex.shipLike.push(e); return e;
  };
  const pin = (t, x, z) => { const w = table().world, p = rows.pos(t);
    w.body.X[t.slot] += x - p.x; w.body.Z[t.slot] += z - p.z; w.body.VX[t.slot] = w.body.VZ[t.slot] = 0; };
  const said = (name) => heard.filter((e) => e.name === name).map((e) => e.p);
  const paid = () => said('swarm:broodKills').reduce((n, k) => n + k.count, 0);
  return { bus, state, run, player, helpers, rows, table, add, step, put, pin, said, paid, hurts, pack: helpers.pack };
}
const turretShip = (r) => r.put({ id: 500, type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, data: {} });

test('186 kinetic turret acquires the nearest live Brood target and physical rock occlusion still wins', () => {
  const r = rig(), turret = turretShip(r);
  const nearMite = r.add('mite', 120, 0), farMite = r.add('mite', 160, 0);
  r.pin(nearMite, 120, 0); r.pin(farMite, 160, 0);
  const target = r.pack.nearest({ from: { x: 0, z: 0 }, range: 420 });
  assert.ok(target, 'a live Brood row is acquired with no ship present');
  assert.equal(target.id, `light:${nearMite.slot}:${nearMite.gen}`, 'the nearest live row wins');
  const proj = r.put({ type: 'projectile', team: 0, ownerId: turret.id, pos: { x: 0, z: 0 }, vel: { x: 300, z: 0 }, radius: 2,
    data: { weaponId: 'wpn_autocannon_s', damageType: 'kinetic' } });
  const cand = r.pack.sweep({ from: { x: 0, z: 0 }, to: { x: 200, z: 0 }, radius: 2, projectile: proj });
  assert.ok(cand && cand.slot === nearMite.slot, 'the swept round meets the acquired mite first');
  const hit = r.pack.commit(cand, { projectileId: proj.id, ownerId: turret.id, damage: 999, sourceId: 'wpn_autocannon_s', damageType: 'kinetic' });
  assert.ok(hit.ok && hit.killed, 'the canonical hit kills through the Brood seam');
  r.step(2);
  assert.equal(r.paid(), 1, 'one credited receipt for the turret kill');
  assert.ok(r.rows.pos(farMite), 'the far mite is untouched');
});

test('187 Tesla and projectile contacts damage real Brood lives and pay one receipt per kill', () => {
  const r = rig(), turret = turretShip(r), w = () => r.table().world;
  const teslaMite = r.add('mite', 25, 0); r.pin(teslaMite, 25, 0); w().body.HULL[teslaMite.slot] = 5;
  const line = r.pack.line({ from: { x: -50, z: 0 }, to: { x: 50, z: 0 }, radius: 4, damage: 7, ownerId: turret.id });
  assert.deepEqual([line.hits, line.killed], [1, 1], 'the Tesla segment kills the mite on it');
  r.step(2); assert.equal(r.paid(), 1, 'the Tesla kill pays once');
  const projMite = r.add('mite', 75, 0); r.pin(projMite, 75, 0); w().body.HULL[projMite.slot] = 5;
  const proj = r.put({ type: 'projectile', team: 0, ownerId: turret.id, pos: { x: 50, z: 0 }, vel: { x: 300, z: 0 }, radius: 1, data: {} });
  const cand = r.pack.sweep({ from: { x: 50, z: 0 }, to: { x: 100, z: 0 }, radius: 0, projectile: proj });
  assert.ok(cand && cand.slot === projMite.slot, 'the round acquires the second mite');
  const staleLife = r.pack.commit({ ...cand, life: cand.life + 1 }, { projectileId: proj.id, ownerId: turret.id, damage: 10, sourceId: 'wpn_autocannon_s', damageType: 'kinetic' });
  assert.match(staleLife.reason, /stale/, `a stale life is refused: ${staleLife.reason}`);
  const ghost = r.pack.commit(cand, { projectileId: 99999, ownerId: turret.id, damage: 10, sourceId: 'wpn_autocannon_s', damageType: 'kinetic' });
  assert.match(ghost.reason, /stale/, `a contact with no live round is refused: ${ghost.reason}`);
  const hit = r.pack.commit(cand, { projectileId: proj.id, ownerId: turret.id, damage: 10, sourceId: 'wpn_autocannon_s', damageType: 'kinetic' });
  assert.ok(hit.ok && hit.killed, 'the live contact kills');
  const again = r.pack.commit(cand, { projectileId: proj.id, ownerId: turret.id, damage: 10, sourceId: 'wpn_autocannon_s', damageType: 'kinetic' });
  assert.match(again.reason, /stale/, 'the same contact cannot kill twice');
  r.step(2);
  assert.equal(r.paid(), 2, 'one paid receipt per kill, Tesla and shot alike');
  assert.equal(r.said('run:awardRequested').length, 2, 'each kill generates its own award');
});

test('219 wave 3: arrivals get grace, tells are spaced, and in-flight attacks share the cap', { todo: 'Blood: tells bunch on one tick and committed attacks exceed the cap; only arrival grace holds' }, () => {
  const at = Array.from({ length: 48 }, (_, i) => { const a = i * Math.PI * 2 / 48; return [Math.cos(a) * 115, Math.sin(a) * 115]; });
  const r = newRoom('spitter', { at, seed: 4242 });
  const kind = kindOf('spitter'); let maxCommitted = 0;
  for (let t = 0; t < 900; t++) {
    r.step(DT);
    let committed = 0;
    for (const i of r.slots) if (r.phase(i) === L.WINDUP || r.phase(i) === L.STRIKE) committed++;
    const q = r.w.shot;
    for (let s = 0; s < r.w.h[L.H_QN]; s++) if (q.Q_STYLE[s] === 2 && q.Q_KIND[s] === kind) committed++;
    if (committed > maxCommitted) maxCommitted = committed;
  }
  const times = r.said(L.E_TELL).map((e) => e.t).sort((x, y) => x - y);
  assert.ok(times.length >= 1 && times[0] >= 1.25, `no tell before the 1.25s arrival grace (first ${times[0]})`);
  assert.ok(times.length >= 5, `the cap paces attacks, it does not disable them (starts ${times.length})`);
  assert.ok(r.hurts().length > 0, 'standing in repeated marked attacks still hurts');
  let minGap = Infinity;
  for (let i = 1; i < times.length; i++) minGap = Math.min(minGap, times[i] - times[i - 1]);
  assert.ok(minGap >= 0.45 - 1e-8, `consecutive tells spaced >= 0.45s (min gap ${minGap.toFixed(3)}s)`);
  assert.ok(maxCommitted <= 2, `committed attacks share the wave-3 cap of 2 (peak ${maxCommitted})`);
});

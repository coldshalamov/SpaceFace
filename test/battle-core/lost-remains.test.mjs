// Lost rules around what a death leaves and does to the pack (audit rows 248, 251, 255, 257, 260,
// 40, 41, 42, 49, 52, 22). Blood keeps bodies as table rows in one grid pass, so these assert the
// player-visible outcome (piece place and speed, burst reach, who pays) on the authored numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newRoom, DT, L, family, rowOf } from './broodNew.mjs';
import { BROOD_AGGRESSION } from '../../src/data/broodKinds.js';
import { BROOD_GRIEF_S, BROOD_PANIC_REFORM_S, BROOD_PANIC_SCATTER_MAX_S, BROOD_CASCADE_RADIUS } from '../../src/data/swarmBrood.js';
import { createBus } from '../../src/core/eventBus.js';
import { createRunState } from '../../src/core/runState.js';
import { battle } from '../../src/systems/battle.js';
import { combat } from '../../src/systems/combat.js';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';

await preloadBattleCore();
const pieces = (r) => r.said(L.E_BORN).filter((e) => e.a === L.PIECE);
const die = (r, i, owned = 1) => { r.w.call.hit(i, r.w.mark.GEN[i], 9999, L.C_BLAST, owned); r.step(); };

test('248: a death leaves one body at the death spot with the victim momentum', () => {
  const r = newRoom('mite', { at: [[900, 900]] });
  r.pilot.x = 900; r.pilot.z = 900;
  const i = r.slots[0];
  r.w.body.VX[i] = 30; r.w.body.VZ[i] = -10;
  const px = r.w.body.X[i], pz = r.w.body.Z[i];
  r.kill(L.C_BLAST);
  r.step();
  const born = pieces(r);
  assert.equal(born.length, 1, 'exactly one remain');
  assert.equal(born[0].x, px); assert.equal(born[0].z, pz);
  assert.equal(r.w.body.VX[born[0].slot], 30); assert.equal(r.w.body.VZ[born[0].slot], -10);
  const kind = r.w.mark.KIND[born[0].slot];
  assert.equal(r.w.k[kind * L.K_W + L.K_LIFE], 45, 'finite despawn life, 45 s');
  assert.equal(rowOf('remain:cracked_shell').SHARD, 26, 'shell splashRadius');
  assert.equal(rowOf('remain:spent_charge').SHARD, 34, 'charge splashRadius');
});

test('255: glass, leech and eel remains carry their authored numbers at the victim speed', () => {
  assert.equal(family('glassback').remains.splashRadius, 40);
  assert.equal(family('leecher').remains.glueS, 3);
  assert.equal(family('wake_eel').remains.whipMult, 1.9);
  assert.equal(rowOf('remain:glass_shards').SHARD, 40);
  assert.equal(rowOf('remain:leech_glue').GLUE, 3);
  for (const id of ['glassback', 'leecher', 'wake_eel']) {
    const r = newRoom(id, { at: [[900, 900]] });
    r.pilot.x = 900; r.pilot.z = 900;
    r.w.body.VX[r.slots[0]] = 30; r.w.body.VZ[r.slots[0]] = -10;
    r.kill(id === 'glassback' ? L.C_CRASH : L.C_BLAST);
    r.step();
    const born = pieces(r);
    assert.equal(born.length, 1, id);
    assert.equal(r.w.body.VX[born[0].slot], 30, id);
    assert.equal(r.w.body.VZ[born[0].slot], -10, id);
  }
});

test('251: the gloomcap bursts at its authored radius and shoves the pack; the keelback shatters it', () => {
  const r = newRoom('gloomcap', { at: [[300, 0]] });
  const nb = r.spawn('mite', 340, 0);
  r.step();
  r.kill(L.C_BLAST);
  r.step();
  const blasts = r.said(L.E_BLAST);
  assert.equal(blasts.length, 1);
  assert.equal(blasts[0].a, family('gloomcap').burstRadius, 'burst radius 88');
  assert.ok(Math.hypot(r.w.body.VX[nb], r.w.body.VZ[nb]) > 1, 'neighbour shoved');
  assert.equal(pieces(r).length, 0, 'the burst leaves no remain');
  const k = newRoom('keelback', { at: [[300, 0]] });
  const near = k.spawn('mite', 320, 0);
  k.step();
  k.kill(L.C_SHOT);
  k.step();
  assert.ok(k.alive(), 'gunfire pings off massOnly armour');
  k.kill(L.C_CRASH);
  k.step();
  assert.ok(!k.alive() && !k.alive(near), 'the crash shatters the near pack too');
});

test('257: a plain remain plows and keeps flying; an unstamped payload never plows', () => {
  const r = newRoom(null);
  const m = r.spawn('mite', 300, 0);
  const plate = r.spawn('remain:scrap_plate', 270, 0);
  r.w.call.push(plate, 120, 0, 1, 5);
  r.step(0.5);
  assert.ok(!r.alive(m), 'the plate kills on contact');
  assert.ok(r.alive(plate), 'and keeps flying');
  // JS side: a fast payload with no broodRemain stamp is just cargo.
  battle.destroy();
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, flags: {}, data: {} };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 1 });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, player]]), entityList: [player], settings: { gameplay: {} },
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, shipLike: [player], asteroids: [], wrecks: [], payloads: [], stations: [] } };
  const helpers = { routeCombatDamage: () => {} };
  battle.init({ state, bus, helpers, registry: { get: () => null } });
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += DT; battle.update(DT, state); } };
  const t = helpers.broodRows.spawn('mite', 300, 0); step();
  const at = helpers.broodRows.pos(t);
  const cargo = { id: 700, alive: true, type: 'payload', team: 0, pos: { x: at.x - 30, z: at.z }, vel: { x: 120, z: 0 }, radius: 4, mass: 30, data: {} };
  state.entities.set(700, cargo);
  state.entityList.push(cargo);
  state.entityIndex.payloads.push(cargo);
  step(30);
  assert.ok(helpers.broodRows.pos(t), 'unstamped cargo passes without killing');
});

test('260: the remain pool caps at 16 evicting the oldest, clears at run end, ignores stale receipts', () => {
  const payloads = [], entities = new Map();
  let id = 5000;
  const state = { simTime: 10, tick: 600, run: { kind: 'survival', phase: 'active', wave: 3 }, entities, entityList: [], entityIndex: { payloads }, combat: { attachments: { byId: {} } } };
  const fake = Object.create(combat);
  fake.state = state;
  fake.helpers = {
    spawnEntity(e) { e.id = id++; entities.set(e.id, e); payloads.push(e); state.entityList.push(e); return e; },
    removeEntity(eid) { const e = entities.get(eid); if (e) e.alive = false; },
  };
  for (let i = 0; i < 20; i++) {
    state.tick += 1; state.simTime += 1 / 60;
    fake._onBroodRemains({ familyId: 'mite', kind: 'husk_shards', name: 'Husk shards', mass: 6, radius: 2.6, splashRadius: 0, glueS: 0, whipMult: 1, pos: { x: i * 10, z: 0 }, vel: { x: 0, z: 0 }, wave: 3 });
  }
  const alive = payloads.filter((e) => e.alive);
  assert.equal(alive.length, 16, 'pool bounded at 16');
  assert.equal(alive[0].pos.x, 40, 'oldest four evicted first');
  fake._onBroodRemainSpent({ entityId: 999999 });
  assert.equal(payloads.filter((e) => e.alive).length, 16, 'stale receipt spawns and clears nothing');
  fake._clearBroodRemains((e) => e.data.runCohort === 'survival');
  assert.equal(payloads.filter((e) => e.alive).length, 0, 'run end clears the pool');
});

test('40: a linked node dying flinches its partner outward the moment it dies', { todo: 'Blood: flinch lands in the step deaths pass (~24.9 after one step), not instantly at 26' }, () => {
  const r = newRoom('shield_linker', { at: [[150, 0]] });
  const mite = r.spawn('mite', 200, 0);
  r.step(0.1);
  const before = r.w.body.VX[mite];
  r.kill(L.C_BLAST);
  assert.ok(Math.abs(r.w.body.VX[mite] - before - 26) < 1e-3, 'instant 26 wu/s along the web, no step run');
});

test('42: an uncredited linked death still flinches the partner but arms no mourning', () => {
  const r = newRoom('shield_linker', { at: [[150, 0]] });
  const mite = r.spawn('mite', 200, 0);
  r.step(0.1);
  const before = r.w.body.VX[mite];
  r.w.call.hit(r.slots[0], r.w.mark.GEN[r.slots[0]], 9999, L.C_BLAST, 0);
  r.step();
  assert.ok(Math.abs(r.w.body.VX[mite] - before) > 1, 'the flinch still landed');
  assert.equal(r.w.body.GRIEF[mite], 0, 'no mourning for a kill nobody credits');
});

test('41: a credited kill mourns: the mourner closes on the corpse, then the clock lets go', () => {
  const r = newRoom('mite', { at: [[300, 40]] });
  die(r, r.spawn('mite', 300, 0));
  const i = r.slots[0];
  assert.ok(r.w.body.GRIEF[i] > 0);
  const atBlast = Math.hypot(r.w.body.X[i] - 300, r.w.body.Z[i]);
  r.step(0.6);
  assert.ok(Math.hypot(r.w.body.X[i] - 300, r.w.body.Z[i]) < atBlast - 1, 'bends toward the corpse');
  r.step(BROOD_GRIEF_S);
  assert.equal(r.w.body.GRIEF[i], 0, 'the authored window expires');
});

test('22: a live panic outranks the rush, and both hand back to quiet', () => {
  const r = newRoom('mite', { at: [[120, 20], [120, -20]] });
  die(r, r.spawn('bellows', 120, 0));
  const i = r.slots[0];
  assert.ok(r.w.body.PANIC[i] > 0 && r.w.body.KNOT[i] > 0);
  r.w.call.anger(r.pilot.x, r.pilot.z, BROOD_AGGRESSION.radius, BROOD_AGGRESSION.seconds);
  assert.ok(r.w.body.AGGR[i] > 0, 'the rush is armed too');
  const before = Math.hypot(r.w.body.X[i] - 120, r.w.body.Z[i]);
  r.step(0.5);
  assert.ok(Math.hypot(r.w.body.X[i] - 120, r.w.body.Z[i]) > before, 'scatters from the corpse, not at the pilot');
  r.step(BROOD_PANIC_SCATTER_MAX_S + BROOD_PANIC_REFORM_S + BROOD_AGGRESSION.seconds + BROOD_GRIEF_S);
  for (const name of ['PANIC', 'KNOT', 'AGGR', 'GRIEF']) assert.equal(r.w.body[name][i], 0, name);
});

test('49: a winding body holds its telegraph while the pack breaks around it', () => {
  const r = newRoom('charger', { at: [[300, 40]] });
  const wit = r.spawn('mite', 300, -40);
  assert.ok(r.until(() => r.phase() === L.WINDUP, 10) < 10);
  die(r, r.spawn('bellows', 300, 0));
  const cx = r.w.body.X[r.slots[0]], cz = r.w.body.Z[r.slots[0]];
  r.step(0.5);
  assert.equal(r.phase(), L.WINDUP);
  assert.ok(Math.hypot(r.w.body.X[r.slots[0]] - cx, r.w.body.Z[r.slots[0]] - cz) < 2, 'planted');
  assert.ok(Math.hypot(r.w.body.X[wit] - 300, r.w.body.Z[wit]) > 50, 'the witness bolts past 50 wu');
});

test('52: the knot re-tightens the scattered pack as one animal', () => {
  const r = newRoom('mite', { at: [[300, 20], [300, -20]] });
  die(r, r.spawn('bellows', 300, 0));
  r.step(1);
  const spread = () => Math.abs(r.w.body.Z[r.slots[0]] - r.w.body.Z[r.slots[1]]);
  const scattered = spread();
  r.step(BROOD_PANIC_REFORM_S + 2);
  assert.ok(spread() < scattered - 10, `spread ${scattered} -> ${spread()}`);
  for (const i of r.slots) assert.ok(Math.hypot(r.w.body.X[i] - 300, r.w.body.Z[i]) < BROOD_CASCADE_RADIUS, 'back inside the cascade reach');
});

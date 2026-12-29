// Lost pay, loader and relay rules (audit rows 177, 70, 80, 81, 63-67, 19, 24). One shared rig
// per file in the swarm-brood-room pattern; loader rows stub only WebAssembly.Instance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compiled } from './host.mjs';
import { createBus } from '../../src/core/eventBus.js';
import { createRunState } from '../../src/core/runState.js';
import { battle, SWARM_BROOD_KILL_XP } from '../../src/systems/battle.js';
import { swarmArena } from '../../src/systems/swarmArena.js';
import { createBroodWaves } from '../../src/systems/swarmBroodWaves.js';
import { createGameState } from '../../src/core/gameState.js';
import { BROOD_QUEEN_LOOT_ID, TENDRIL_HEAD_LOOT_ID } from '../../src/data/swarmBrood.js';
import { swarmKillCauseWord } from '../../src/data/swarmJuice.js';
import { preloadBattleCore, laneBattle, releaseLaneBattle, createBattleCore } from '../../src/core/battle/battleCore.js';
import * as L from '../../src/core/battle/battleLayout.js';

await preloadBattleCore();
const DT = 1 / 60;
const MOD = () => compiled(new URL('../../src/core/battle/battle.wasm', import.meta.url));

function rig({ fields = [] } = {}) {
  battle.destroy();
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 400, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, flags: {}, data: {} };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 1 });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, player]]), entityList: [player], settings: { gameplay: {} },
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, shipLike: [player], asteroids: [], wrecks: [], payloads: [], stations: [] } };
  const helpers = { routeCombatDamage: () => {} };
  const registry = { get: (name) => (name === 'swarmChain' ? { livePayMultiplier: () => 1 } : name === 'fields' ? { kernelList: () => fields } : null) };
  battle.init({ state, bus, helpers, registry });
  const heard = [];
  for (const name of ['swarm:broodKills', 'run:awardRequested', 'swarm:broodDeathPositions']) bus.on(name, (p) => heard.push({ name, p }));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += DT; battle.update(DT, state); } };
  const rows = helpers.broodRows;
  const add = (kind, x, z) => { const t = rows.spawn(kind, x, z, undefined); step(); return t; };
  const said = (name) => heard.filter((e) => e.name === name).map((e) => e.p);
  const put = (entity) => {
    const e = { id: 900, alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 400, data: {}, ...entity };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    state.entityIndex.asteroids.push(e);
    return e;
  };
  return { state, player, helpers, rows, table: () => helpers.lightTable(), add, step, said, heard, put, pack: helpers.pack };
}

test('177: kill receipts speak the kill words and pay one credit a mite', () => {
  // Blood credits a slam through the victim CREDIT column a credited graze leaves (move.blood:232),
  // where the old engine read the victim speed alone; the receipt numbers are the authored ones.
  const r = rig();
  r.player.pos.x = 0; r.player.pos.z = 0;
  const t = r.add('mite', 100, 0);
  r.put({ type: 'asteroid', pos: { x: 130, z: 0 }, radius: 12, mass: 99999, physics: { bodyType: 'dynamic' } });
  r.step();
  r.table().hit(t.slot, 1, L.C_BLAST, true);
  r.table().world.body.VX[t.slot] = 200;
  r.step(30);
  const kills = r.said('swarm:broodKills');
  assert.equal(kills.length, 1);
  assert.equal(kills[0].cause, 'terrain');
  assert.equal(swarmKillCauseWord({ cause: kills[0].cause }), 'SLAMMED');
  assert.equal(kills[0].count, 1);
  assert.equal(kills[0].credits, kills[0].count);
  assert.equal(kills[0].score, kills[0].count * 12);
  assert.equal(kills[0].wave, 1);
  const awards = r.said('run:awardRequested');
  assert.equal(awards[0].credits, 1); assert.equal(awards[0].score, 12);
});

test('70: the Brood kill XP constant stays a small positive award', () => {
  assert.ok(Number.isFinite(SWARM_BROOD_KILL_XP));
  assert.ok(SWARM_BROOD_KILL_XP > 0 && SWARM_BROOD_KILL_XP <= 10, `XP ${SWARM_BROOD_KILL_XP}`);
});

test('80: environmental Brood deaths never reach the Domino ledger', () => {
  const r = rig();
  r.add('mite', 500, 0);
  r.pack.strike({ pos: { x: 500, z: 0 }, radius: 50, damage: 1e6, cause: 'explosive', ownerId: 99999, anyone: true });
  r.step(2);
  const kills = r.said('swarm:broodKills');
  assert.ok(kills.length >= 1 && kills.every((k) => k.count === 0 && k.credits === 0));
  assert.equal(r.said('swarm:broodDeathPositions').length, 0, 'no Domino batch for an uncredited death');
});

test('81: the Heart gathers the Brood inward against an identical unequipped control', () => {
  const run = (withWell) => {
    const fields = withWell ? [{ kind: 'well', ownerId: 1, center: { x: 400, z: 0 }, radius: 500, strength: 120, falloff: 1.6, damping: 0.5 }] : [];
    const r = rig({ fields });
    const ts = [r.add('mite', 700, 0), r.add('mite', 760, 60), r.add('mite', 640, -70)];
    r.step(120);
    return ts.map((t) => { const p = r.rows.pos(t); assert.ok(p, 'still flying'); return Math.hypot(p.x - 400, p.z); });
  };
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  assert.ok(mean(run(true)) < mean(run(false)), 'the well pulls the flock closer');
});

test('63: concurrent lane loads share one in-flight load', async () => {
  releaseLaneBattle(laneBattle());
  const mod = MOD();
  const p1 = preloadBattleCore(mod), p2 = preloadBattleCore(mod);
  assert.equal(p1, p2, 'one promise for every waiter');
  assert.equal(laneBattle(), null, 'nothing published while pending');
  const w = await p1;
  assert.equal(laneBattle(), w);
  releaseLaneBattle(w);
});

test('64: a failed lane load rejects with the original error and frees the retry', async () => {
  const sentinel = new Error('boot sentinel');
  const Real = WebAssembly.Instance;
  WebAssembly.Instance = class { constructor() { throw sentinel; } };
  try {
    await assert.rejects(preloadBattleCore(MOD()), (e) => e === sentinel);
  } finally { WebAssembly.Instance = Real; }
  assert.equal(laneBattle(), null);
  const w = await preloadBattleCore(MOD());
  assert.equal(laneBattle(), w, 'the retry loads fresh');
  releaseLaneBattle(w);
});

test('65: an invalid compiled module rejects by type and the retry succeeds', async () => {
  await assert.rejects(preloadBattleCore({}), TypeError);
  assert.equal(laneBattle(), null);
  const w = await preloadBattleCore(MOD());
  assert.ok(w);
  releaseLaneBattle(w);
});

test('66: a stale release cannot clear a newer in-flight load', async () => {
  const mod = MOD();
  const w1 = await preloadBattleCore(mod);
  releaseLaneBattle(w1);
  const p2 = preloadBattleCore(mod);
  releaseLaneBattle(w1);
  releaseLaneBattle(null);
  releaseLaneBattle({});
  assert.equal(preloadBattleCore(mod), p2, 'the newer load stands');
  const w2 = await p2;
  assert.equal(laneBattle(), w2);
  releaseLaneBattle(w2);
});

test('67: direct core loads stay independent and never publish the lane', () => {
  const mod = MOD();
  const a = createBattleCore(mod), b = createBattleCore(mod);
  assert.notEqual(a, b);
  assert.equal(laneBattle(), null);
  a.call.spawn(1, L.ENEMY, 0, 0, 0, 0, 1, 0);
  assert.equal(b.h[L.H_BLIVE], 0, 'one world knows nothing of the other');
  const sentinel = new Error('late sentinel');
  const Real = WebAssembly.Instance;
  let calls = 0;
  WebAssembly.Instance = class extends Real { constructor(...args) { if (++calls === 1) throw sentinel; super(...args); } };
  try {
    assert.throws(() => createBattleCore(mod), (e) => e === sentinel);
    assert.ok(createBattleCore(mod), 'the late failure leaves the sibling standing');
  } finally { WebAssembly.Instance = Real; }
  assert.equal(laneBattle(), null);
});

test('19: only relay loot ids arm the rush; a stranger hit arms nothing', () => {
  const hits = [];
  const arena = Object.create(swarmArena);
  arena._brood = { relayHit: (p) => hits.push(p) };
  const queen = { id: 41, alive: true, data: { lootTableId: BROOD_QUEEN_LOOT_ID }, pos: { x: 10, z: 20 } };
  const head = { id: 42, alive: true, data: { lootTableId: TENDRIL_HEAD_LOOT_ID }, pos: { x: -5, z: 7 } };
  const drone = { id: 43, alive: true, data: { lootTableId: 'drone_swarm' }, pos: { x: 1, z: 2 } };
  arena.state = { entities: new Map([[41, queen], [42, head], [43, drone]]) };
  arena._onBroodRelayHit({ targetId: 43 });
  assert.deepEqual(hits, [], 'a drone_swarm hit receipts nothing');
  arena._onBroodRelayHit({ targetId: 41 });
  arena._onBroodRelayHit({ targetId: 42 });
  assert.deepEqual(hits, [
    { relayLootId: BROOD_QUEEN_LOOT_ID, x: 10, z: 20 },
    { relayLootId: TENDRIL_HEAD_LOOT_ID, x: -5, z: 7 },
  ]);
});

test('24: a relay hit arms the rush and receipts its loot id', () => {
  const state = createGameState(7);
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 7 }), { wave: 5, phase: 'active', arenaId: 'crucible_probe', arenaMutators: [] });
  const angered = [], events = []; let flock = [{ pos: { x: 12, z: 20 } }];
  const waves = createBroodWaves({ state: () => state, emit: (name, p) => events.push({ name, p }), clear: () => {},
    spawn: () => null, phase: () => 0, pos: () => null, holdFire: () => {}, aim: () => {}, steady: () => {},
    anger: (x, z) => angered.push({ x, z }), live: () => flock });
  const arena = Object.create(swarmArena);
  arena._brood = waves;
  const queen = { id: 41, alive: true, data: { lootTableId: BROOD_QUEEN_LOOT_ID }, pos: { x: 10, z: 20 } };
  arena.state = { entities: new Map([[41, queen]]) };
  arena._onBroodRelayHit({ targetId: 41 });
  assert.deepEqual(angered, [{ x: 10, z: 20 }], 'the flock turns');
  const receipts = events.filter((e) => e.name === 'swarm:broodAggression');
  assert.equal(receipts.length, 1, 'one receipt');
  assert.equal(receipts[0].p.relayLootId, BROOD_QUEEN_LOOT_ID);
  assert.equal(receipts[0].p.members, 1);
  flock = [];
  arena._onBroodRelayHit({ targetId: 41 });
  assert.equal(events.filter((e) => e.name === 'swarm:broodAggression').length, 1, 'nobody in reach, nothing to announce');
});

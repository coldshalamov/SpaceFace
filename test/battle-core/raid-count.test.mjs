// Adventure raids own their head count: one claim number per pack (still to come + asked-for-not-born +
// alive + held), raised at plan/load, moved at birth, lowered once at death, leaving, refusal or cancel.
// Fake battle in the shape of test/light-pack-save.test.mjs, with blood's free() (CLASS 0, GEN+1) and
// _enqueue's false-on-refusal, so the run before the fix shows each bug.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLightPacks } from '../../src/systems/lightPacks.js';
import { LIGHT_PACK } from '../../src/data/lightPacks.js';
import * as L from '../../src/core/battle/battleLayout.js';

const KINDS = ['wasp_swarmer', 'reaver_pirate', 'detonator_dart', 'quiet_ghost'];
const HULL = 120, SHIELD = 10, N = 2048;

function fakeBattle() {
  const rows = [null, ...KINDS.map(() => ({ HULL, SHIELD }))];
  const meta = [null, ...KINDS.map((id) => ({ id, pattern: 'GUN', role: 'mass', factionId: 'faction_reach' }))];
  const kinds = { rows, meta, broodFirst: rows.length, indexOf: (id) => KINDS.indexOf(id) + 1 || 0 };
  const mark = { CLASS: new Uint32Array(N), GEN: new Uint32Array(N), KIND: new Uint32Array(N),
    FLAGS: new Uint32Array(N), OWNERID: new Uint32Array(N), SERIAL: new Uint32Array(N).fill(1) };
  const body = Object.fromEntries(['X', 'Z', 'VX', 'VZ', 'HX', 'HZ', 'HULL', 'HULLMAX', 'SHIELD', 'BURN', 'CREDIT']
    .map((k) => [k, new Float32Array(N)]));
  const origin = { x: 0, z: 0 };
  const table = { world: { mark, body }, origin,
    x: (i) => body.X[i] + origin.x, z: (i) => body.Z[i] + origin.z,
    dead: (i) => (mark.FLAGS[i] & L.FLAG_DEAD) !== 0,
    free: (i) => { if (mark.CLASS[i]) { mark.CLASS[i] = 0; mark.GEN[i] = (mark.GEN[i] + 1) & 16777215; } } };
  const player = { id: 1, type: 'ship', team: 1, alive: true, pos: { x: 0, z: 0 } };
  const state = { simTime: 100, mode: 'flight', settings: { gameplay: { lightSwarm: true } },
    meta: { seed: 7 }, playerId: 1, entities: new Map([[1, player]]), encounterDirector: { live: {} } };
  const battle = { state, _table: table, _queue: [],
    kinds: () => kinds,
    pack: { spawn: (req) => {
      const kind = kinds.indexOf(req.enemyId, true);
      if (!kind || !Number.isFinite(req.x) || !Number.isFinite(req.z)) return false;
      battle._queue.push({ kind, x: req.x, z: req.z, vx: req.vx || 0, vz: req.vz || 0,
        hx: req.hx || 0, hz: req.hz || 0, tag: req.tag || null, hull: req.hull, shield: req.shield,
        burn: req.burn, credit: req.credit });
      return true;
    } },
    bodies: { bodyFacts: () => null },
    dropQueued: (tag) => { for (let i = battle._queue.length - 1; i >= 0; i--) if (battle._queue[i].tag?.packId === tag.packId) battle._queue.splice(i, 1); },
  };
  const packs = createLightPacks(battle);
  let nextGen = 3;
  const birthAll = (from = 10) => {
    const out = [];
    battle._queue.splice(0).forEach((q, n) => {
      const slot = from + n, gen = nextGen++;
      mark.CLASS[slot] = L.ENEMY; mark.GEN[slot] = gen; mark.KIND[slot] = q.kind;
      body.X[slot] = q.x - origin.x; body.Z[slot] = q.z - origin.z;
      body.VX[slot] = q.vx; body.VZ[slot] = q.vz; body.HX[slot] = q.hx || 1; body.HZ[slot] = q.hz;
      body.HULL[slot] = body.HULLMAX[slot] = q.hull ?? HULL;
      body.SHIELD[slot] = q.shield ?? SHIELD; body.BURN[slot] = q.burn || 0; body.CREDIT[slot] = q.credit || 0;
      if (q.tag) packs.born(slot, gen, q.tag);
      out.push({ slot, gen, tag: q.tag });
    });
    return out;
  };
  /** _birth against a full table: every queued entry is refused, born() is never called. */
  const refuseAll = () => { battle._queue.length = 0; };
  return { battle, packs, state, player, mark, body, origin, table, birthAll, refuseAll };
}

const row = (n = 0) => ['wasp_swarmer', 500, 100, 0, 0, 1, 0, 100, 0, 0, 0, n];
const packOf = (id, nRows, left = 0, over = {}) => ({ id, factionId: 'faction_reach', share: 0.02, xp: 3.25,
  cleared: true, left, next: nRows, wave: 1, wait: 30,
  rows: Array.from({ length: nRows }, (_, n) => row(n)), ...over });
const section = (packs) => ({ v: 1, packs });
const savedPack = (f) => f.packs.serialize()?.packs.find((p) => p.id === 'fresh') || null;

/** A live fresh encounter with 2 raiders: plan size is round(2*40*1*1.2)=96 at security 0.5. */
function freshEncounter(f, id = 'fresh') {
  const ids = [];
  for (let i = 0; i < 2; i++) {
    const e = { id: 1000 + i, type: 'ship', team: 2, alive: true, hullMax: 150, factionId: 'faction_reach',
      pos: { x: 100, z: 0 }, data: { ai: {}, combat: { targetId: 1 } } };
    f.state.entities.set(e.id, e); ids.push(e.id);
  }
  f.state.encounterDirector.live[id] = { id, deck: 'combat', shapeId: 'ambush_snare', phase: 'conflict', tier: 'minor', ids };
}

test('bug 1: two loaded packs of 300 with none left to come block a fresh pack on the first step (no 624)', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(section([packOf('a', 300), packOf('b', 300)])));
  assert.equal(f.battle._queue.length, 600, 'saved rows queued, none born yet');
  freshEncounter(f);
  f.packs.update(); // production order: update (plan) runs before births and steer
  assert.equal(savedPack(f), null, 'no room: fresh encounter brings nothing');
  assert.equal(f.battle._queue.filter((q) => q.tag?.packId === 'fresh').length, 0, 'no fresh wave queued');
  // A held row still counts: birth all, hold one, steer, still no room.
  const born = f.birthAll();
  f.mark.CLASS[born[0].slot] = L.HELD;
  f.packs.steer(f.table, []);
  f.packs.update();
  assert.equal(savedPack(f), null, 'held row is part of the claim');
});

test('bug 2: the save check counts rows plus reinforcements still to come, against the same 600', () => {
  const f = fakeBattle();
  // The room fits 600, but no single encounter may exceed 400.
  const full = [packOf('a', 150, 150), packOf('b', 150, 150)];
  const out = f.packs.restoreData(section([...full, packOf('c', 1)]));
  assert.deepEqual(out?.map((p) => p.id), ['a', 'b'], '300 rows + 300 to come fills the room; the next pack drops');
  assert.deepEqual(f.packs.restoreData(section([full[0], packOf('b', 150, 151)]))?.map(p => p.id),
    ['a'], 'the shared limit rejects a 601st reservation even when both encounters fit separately');
  assert.equal(f.packs.restoreData(section([packOf('a', 300, 101)])), null, '401 in one encounter is over');
  assert.equal(f.packs.restoreData(section(full))?.length, 2, 'exactly 600 kept');
});

test('bug 3: a saved faction naming an inherited property ("constructor") is dropped whole', () => {
  const f = fakeBattle();
  for (const factionId of ['constructor', 'toString', 'hasOwnProperty']) {
    const out = f.packs.restoreData(section([packOf('bad', 1, 0, { factionId }), packOf('good', 1)]));
    assert.deepEqual(out?.map((p) => p.id), ['good'], `${factionId} is not an own kinds array`);
  }
});

test('bug 4: after the last leaving row is freed, its tag is gone and active becomes false', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(section([packOf('a', 1)])));
  const [born] = f.birthAll();
  f.body.X[born.slot] = LIGHT_PACK.goneWu + 600; // past a screenful: leave() frees it
  f.state.settings.gameplay.lightSwarm = false;
  f.packs.update(); // pack starts leaving
  f.packs.steer(f.table, []); // the row leaves and is freed here
  assert.equal(f.packs.tagAt(born.slot, born.gen), null, 'freed row keeps no tag');
  f.packs.update(); // next step, before any steer (production skips steer on an idle table)
  assert.equal(f.packs.active, false, 'nothing alive or queued: the raid is over');
  assert.equal(f.battle._queue.length, 0);
});

test('the next wave retains its enemy kinds and reward identities across Continue', () => {
  const straight = fakeBattle(), restored = fakeBattle();
  freshEncounter(straight);
  straight.packs.update();
  const checkpoint = straight.packs.serialize();
  assert.ok(checkpoint.packs[0].left >= LIGHT_PACK.waveSize);
  restored.packs.install(restored.packs.restoreData(checkpoint));
  const nextWave = f => {
    f.birthAll();
    f.state.simTime += LIGHT_PACK.waveGapS + 1;
    f.packs.update();
    assert.equal(f.battle._queue.length, LIGHT_PACK.waveSize);
    return f.battle._queue.map(({ kind, tag }) => [kind, tag.identity, tag.n, tag.turn]);
  };
  assert.deepEqual(nextWave(restored), nextWave(straight));
});

test('a leaving pack keeps a dead row until its deferred death is paid once', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(section([packOf('a', 1)])));
  const [{ slot, gen, tag }] = f.birthAll();
  f.mark.FLAGS[slot] |= L.FLAG_DEAD;
  f.body.X[slot] = LIGHT_PACK.goneWu + 600;
  f.state.settings.gameplay.lightSwarm = false;
  f.packs.update();
  f.packs.steer(f.table, []);
  assert.equal(f.mark.GEN[slot], gen, 'only native reap can release the pending death');
  assert.equal(f.packs.died(slot, gen)?.identity, tag.identity);
  assert.equal(f.packs.died(slot, gen), null);
  f.packs.update();
  assert.equal(f.packs.active, false);
});

test('deaths lower the claim exactly once, with no steer in between', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(section([packOf('a', 300), packOf('other', 290)])));
  const born = f.birthAll();
  f.packs.steer(f.table, []);
  freshEncounter(f);
  f.packs.update();
  assert.equal(savedPack(f), null, 'room for 10 is under the minimum pack');
  for (const r of born.slice(0, 70)) f.packs.died(r.slot, r.gen);
  f.packs.died(born[0].slot, born[0].gen); // again: must not free a second room slot
  f.packs.update(); // plan sees claim 520 before any steer recounts alive
  assert.equal(savedPack(f)?.left, 80 - LIGHT_PACK.waveSize, 'room 80, first wave 24 sent');
});

test('refused births lower the claim once, at the steer that finds them unborn and unqueued', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(section([packOf('a', 220, 80), packOf('other', 300)])));
  const born = f.birthAll();
  f.packs.steer(f.table, []);
  f.state.simTime += 31;
  f.packs.update(); // wave of 24 asked for, still queued
  assert.equal(f.battle._queue.length, LIGHT_PACK.waveSize);
  f.refuseAll(); // table full at birth: queue drained, born() never called
  f.packs.steer(f.table, []); // 24 refused lowered here: claim 576
  for (const r of born.slice(0, 40)) f.packs.died(r.slot, r.gen); // claim 536
  freshEncounter(f);
  f.packs.update();
  assert.equal(savedPack(f)?.left, 64 - LIGHT_PACK.waveSize, 'room 64 after refusal and deaths');
});

test('a slot reused before steer sweeps its last life lowers the old pack once, at the new birth', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(section([packOf('a', 300), packOf('other', 290)])));
  const born = f.birthAll();
  f.packs.steer(f.table, []);
  f.table.free(born[0].slot); // a held body let go of its row: freed, tag not yet swept
  f.packs.install(f.packs.restoreData(section([packOf('b', 1)])));
  const [reuse] = f.birthAll(born[0].slot); // the freed slot is born again before any steer
  assert.equal(f.packs.tagAt(reuse.slot, born[0].gen), null, 'old life reads as no tag');
  assert.equal(f.packs.died(reuse.slot, born[0].gen), null, 'old death cannot lower again');
  for (const r of born.slice(1, 70)) f.packs.died(r.slot, r.gen); // 590 - 1 reuse - 69 deaths + 1 new row = 521
  freshEncounter(f);
  f.packs.update();
  assert.equal(savedPack(f)?.left, 79 - LIGHT_PACK.waveSize, 'room 79: reuse lowered A exactly once');
});

test('cancelling a leaving pack lowers still-to-come and queued-once, and steer does not lower again', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(section([packOf('a', 260, 40), packOf('other', 300)])));
  const born = f.birthAll();
  f.packs.steer(f.table, []);
  f.state.simTime += 31;
  f.packs.update(); // wave of 24 queued: left 16, pending 24, claim 600
  assert.equal(f.battle._queue.length, LIGHT_PACK.waveSize);
  f.state.settings.gameplay.lightSwarm = false;
  f.packs.update(); // leaving: left and queue cancelled, claim 560
  assert.equal(f.battle._queue.length, 0, 'queued births dropped');
  f.packs.steer(f.table, []); // rows are near the pilot: they turn away, none freed, none re-lowered
  f.state.settings.gameplay.lightSwarm = true;
  for (const r of born.slice(0, 30)) f.packs.died(r.slot, r.gen); // claim 530
  freshEncounter(f);
  f.packs.update();
  assert.equal(savedPack(f)?.left, 70 - LIGHT_PACK.waveSize, 'room 70 after cancel and deaths');
});

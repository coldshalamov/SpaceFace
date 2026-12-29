// Fast checks for the lightPacks save section: unit tests over a fake battle (no raid host).
// Production-host checks live in test/light-pack-save-host.test.mjs; the long raid story in
// test/raid-save-continuity.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLightPacks } from '../src/systems/lightPacks.js';
import { LIGHT_PACK } from '../src/data/lightPacks.js';
import * as L from '../src/core/battle/battleLayout.js';

const KINDS = ['wasp_swarmer', 'reaver_pirate', 'detonator_dart', 'quiet_ghost'];
const HULL = 120, SHIELD = 10;

function fakeBattle() {
  const rows = [null, ...KINDS.map(() => ({ HULL, SHIELD }))];
  const meta = [null, ...KINDS.map((id) => ({ id, pattern: 'GUN', role: 'mass', factionId: 'faction_reach' }))];
  const kinds = { rows, meta, broodFirst: rows.length, indexOf: (id) => KINDS.indexOf(id) + 1 || 0 };
  const N = 256;
  const mark = { CLASS: new Uint32Array(N), GEN: new Uint32Array(N), KIND: new Uint32Array(N), FLAGS: new Uint32Array(N) };
  const body = Object.fromEntries(['X', 'Z', 'VX', 'VZ', 'HX', 'HZ', 'HULL', 'HULLMAX', 'SHIELD', 'BURN', 'HEAT', 'CREDIT']
    .map((k) => [k, new Float32Array(N)]));
  const origin = { x: 1000, z: 2000 };
  const table = { world: { mark, body }, origin,
    x: (i) => body.X[i] + origin.x, z: (i) => body.Z[i] + origin.z,
    dead: (i) => (mark.FLAGS[i] & L.FLAG_DEAD) !== 0 };
  const player = { id: 1, type: 'ship', team: 1, alive: true, pos: { x: 0, z: 0 } };
  const state = { simTime: 100, mode: 'flight', settings: { gameplay: { lightSwarm: true } },
    meta: { seed: 7 }, playerId: 1, entities: new Map([[1, player]]), encounterDirector: { live: {} } };
  const battle = { state, _table: table, _queue: [],
    kinds: () => kinds,
    pack: { spawn: (req) => {
      battle._queue.push({ kind: kinds.indexOf(req.enemyId, true), x: req.x, z: req.z, vx: req.vx || 0, vz: req.vz || 0,
        hx: req.hx || 0, hz: req.hz || 0, tag: req.tag || null, hull: req.hull, shield: req.shield,
        burn: req.burn, credit: req.credit });
      return true;
    } },
    bodies: { bodyFacts: () => null },
    dropQueued: (tag) => { for (let i = battle._queue.length - 1; i >= 0; i--) if (battle._queue[i].tag?.packId === tag.packId) battle._queue.splice(i, 1); },
  };
  const packs = createLightPacks(battle);
  // Simulate _birth: every queued entry becomes a table row tagged like battle does.
  const birthAll = (from = 10) => {
    const out = [];
    battle._queue.splice(0).forEach((q, n) => {
      const slot = from + n, gen = 3 + n;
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
  return { battle, packs, state, player, mark, body, origin, table, birthAll, spawned: battle._queue };
}

const ROW = (n = 0) => ['wasp_swarmer', 1100.5, 2200.25, 10, -5, 1, 0, 100, 5, 0, 0, n];
const PACK = (over = {}) => ({ id: 'raid1', factionId: 'faction_reach', share: 0.02, xp: 3.25, cleared: true,
  left: 0, next: LIGHT_PACK.max - (over.left ?? 0), wave: 2, wait: 5, rows: [ROW()], ...over });
const SECTION = (packs) => ({ v: 1, packs });

test('restored gunners target current defenders in outside order and never reuse last step’s slots', () => {
  const f = fakeBattle();
  f.player.team = 0;
  f.packs.install(f.packs.restoreData(SECTION([PACK({ rows: [ROW(0), ROW(1), ROW(2)] })])));
  const [a, b, c] = f.birthAll().map(row => row.slot);
  f.mark.SERIAL = new Uint32Array(f.mark.CLASS.length);
  f.mark.OWNERID = new Uint32Array(f.mark.CLASS.length);
  f.mark.SERIAL[a] = LIGHT_PACK.preyEvery;
  f.mark.SERIAL[b] = 2 * LIGHT_PACK.preyEvery;
  f.mark.SERIAL[c] = 1; // this gunner stays on the pilot
  f.body.X[b] += 120;
  const ally = offset => ({ type: 'ship', team: 0, data: { weapons: ['gun'] },
    pos: { x: f.table.x(a) + offset, z: f.table.z(a) } });
  const left = ally(-100), right = ally(100), passive = ally(0);
  passive.data.ai = { passive: true };
  const outside = [f.player, passive, left, { type: 'asteroid' }, right];
  function targets() {
    f.packs.steer(f.table, outside);
    return [a, b, c].map(i => f.mark.OWNERID[i]);
  }
  assert.deepEqual(targets(), [3, 5, 0], 'equal distance favours the first eligible ship');
  outside.splice(1, 4, right, left);
  assert.deepEqual(targets(), [2, 2, 0], 'the same two ships changed slots');
  right.team = 1;
  assert.deepEqual(targets(), [3, 3, 0], 'a teammate is no longer prey');
  left.alive = false;
  assert.deepEqual(targets(), [0, 0, 0], 'no defenders remain');
  outside.length = 1;
  outside.push(ally(-LIGHT_PACK.preyWu));
  assert.deepEqual(targets(), [0, 0, 0], 'the range limit is exclusive');
});

test('serialize: nothing left is absent; live rows round to 1/100 and 1/10; wait counts down', () => {
  const f = fakeBattle();
  assert.equal(f.packs.serialize(), undefined, 'no pack, no section');
  f.packs.install(f.packs.restoreData(SECTION([PACK({ rows: [ROW()], wait: 5 })])));
  const [born] = f.birthAll();
  f.body.HULL[born.slot] = 100.26; f.body.SHIELD[born.slot] = 5.04; f.body.X[born.slot] += 0.004;
  f.state.simTime = 102.5;
  const s = f.packs.serialize();
  assert.equal(s.v, 1);
  assert.equal(s.packs.length, 1);
  assert.equal(s.packs[0].id, 'saved:raid1', 'a restored pack carries the saved: prefix');
  assert.deepEqual(s.packs[0].rows[0].slice(0, 1), ['wasp_swarmer']);
  assert.equal(s.packs[0].rows[0][7], 100.3, 'hull to 1/10');
  assert.equal(s.packs[0].rows[0][8], 5, 'shield to 1/10');
  assert.equal(s.packs[0].rows[0][1], 1100.5, 'x to 1/100 (world)');
  assert.equal(s.packs[0].wait, 2.5, 'wait is seconds to the next wave');
  assert.equal(s.packs[0].share, 0.02, 'pay rates are not rounded away');
});

test('serialize: a body with a sliver of hull left does not lose its whole pack on load', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(SECTION([PACK({ left: 12, rows: [ROW(), ROW(1)] })])));
  const born = f.birthAll();
  f.body.HULL[born[1].slot] = 0.04;
  const [back] = f.packs.restoreData(JSON.parse(JSON.stringify(f.packs.serialize())));
  assert.equal(back.rows.length, 2);
  assert.equal(back.left, 12);
});

test('serialize: a queued birth counts as a row at full kind hull', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(SECTION([PACK()])));
  const [born] = f.birthAll();
  const tag = f.packs.tagAt(born.slot, born.gen);
  assert.ok(tag, 'born row carries the pack tag');
  f.battle.pack.spawn({ enemyId: 'reaver_pirate', x: 1500, z: 2600, tag: { ...tag, n: 1 } });
  const s = f.packs.serialize();
  assert.equal(s.packs[0].rows.length, 2, 'born row + queued birth');
  assert.deepEqual(s.packs[0].rows[1], ['reaver_pirate', 1500, 2600, 0, 0, 0, 0, HULL, SHIELD, 0, 0, 1]);
});

test('serialize: a held row is written from its body, and the body is not disturbed', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(SECTION([PACK({ rows: [ROW(), ROW(1)] })])));
  const [a, b] = f.birthAll();
  f.mark.CLASS[a.slot] = L.HELD;
  const bodyFacts = { x: 3333.3, z: 4444.4, vx: 7, vz: -8, hx: 0.6, hz: 0.8, hull: 42.24, shield: 3.33, burn: 1.567 };
  let reads = 0;
  f.battle.bodies.bodyFacts = (slot, gen) => { reads++; return slot === a.slot && gen === a.gen ? bodyFacts : null; };
  f.body.X[a.slot] = 0; f.body.HULL[a.slot] = 999; // stale table row must not win over the body
  const s = f.packs.serialize();
  const held = s.packs[0].rows.find((r) => r[1] === 3333.3);
  assert.ok(held, 'held row serialized from the body');
  assert.equal(held[7], 42.2, 'body hull');
  assert.equal(held[8], 3.3, 'body shield');
  assert.equal(held[9], 1.57, 'body fire');
  assert.equal(held[3], 7);
  assert.ok(reads >= 1);
  assert.equal(f.mark.CLASS[a.slot], L.HELD, 'still held after serialize');
  assert.deepEqual([a, b].map((r) => f.packs.tagAt(r.slot, r.gen).n), [0, 1], 'tags intact');
  assert.equal(held[11], 0, 'and it is still the same enemy');
  // A held row whose body is gone is skipped rather than written from the stale row.
  f.battle.bodies.bodyFacts = () => null;
  assert.equal(f.packs.serialize().packs[0].rows.length, 1);
});

test('serialize: dead-marked rows, other classes and leaving packs are not written', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(SECTION([PACK({ rows: [ROW(), ROW(1), ROW(2)] })])));
  const [a, b, c] = f.birthAll();
  f.mark.FLAGS[a.slot] |= L.FLAG_DEAD;
  f.mark.CLASS[b.slot] = L.PIECE; // a wreck piece wearing a tag must not ride along
  const s = f.packs.serialize();
  assert.equal(s.packs[0].rows.length, 1, 'only the live enemy row');
  // Leaving: settings off marks the pack leaving and drops its queue; its rows stop being written.
  f.state.settings.gameplay.lightSwarm = false;
  f.packs.update();
  assert.equal(f.packs.serialize(), undefined, 'a leaving pack saves nothing');
});

test('serialize: a pack with only waves to come still saves (rows empty, left > 0)', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(SECTION([PACK({ rows: [], left: 24, wait: 2 })])));
  const s = f.packs.serialize();
  assert.equal(s.packs[0].left, 24);
  assert.deepEqual(s.packs[0].rows, []);
});

test('validation: every bad-pack rule drops that pack whole and keeps the good one', () => {
  const f = fakeBattle();
  const good = PACK({ id: 'good' });
  assert.equal(f.packs.restoreData(SECTION([PACK({ rows: [ROW().with(10, 5)] })]))[0].rows[0][10], 5);
  const bads = [
    ['unknown enemy kind', PACK({ id: 'b1', rows: [ROW().with(0, 'no_such_ship')] })],
    ['hull zero', PACK({ id: 'b2', rows: [ROW().with(7, 0)] })],
    ['NaN position', PACK({ id: 'b4', rows: [ROW().with(1, NaN)] })],
    ['infinite velocity', PACK({ id: 'b5', rows: [ROW().with(3, Infinity)] })],
    ['string number', PACK({ id: 'b6', rows: [ROW().with(2, '12')] })],
    ['short row', PACK({ id: 'b7', rows: [ROW().slice(0, 11)] })],
    ['one enemy twice', PACK({ id: 'b7a', rows: [ROW(3), ROW(3)] })],
    ['a number never given out', PACK({ id: 'b7b', next: 3, rows: [ROW(3)] })],
    ['negative share', PACK({ id: 'b8', share: -1 })],
    ['unbounded standing payout', PACK({ id: 'badpay', share: 1e100 })],
    ['unbounded XP payout', PACK({ id: 'badxp', xp: 1e100 })],
    ['non-decaying credit', PACK({ id: 'credit', rows: [ROW().with(10, 1e30)] })],
    ['negative credit', PACK({ id: 'neg', rows: [ROW().with(10, -1)] })],
    ['overlong credit', PACK({ id: 'extra', rows: [ROW().with(10, 5.01)] })],
    ['finite double overflows the battle table', PACK({ id: 'badpos', rows: [ROW().with(1, 1e100)] })],
    ['inherited faction name', PACK({ id: 'badfaction', factionId: 'constructor' })],
    ['unbounded reinforcements', PACK({ id: 'future', next: 1, left: 1e100 })],
    ['overbooked pack', PACK({ id: 'sum', next: LIGHT_PACK.max, left: 1 })],
    ['empty pack', PACK({ id: 'empty', rows: [] })],
    ['unbounded wave index', PACK({ id: 'wave', wave: 1e100 })],
    ['NaN xp', PACK({ id: 'b9', xp: NaN })],
    ['negative left', PACK({ id: 'b10', left: -1 })],
    ['fractional wave', PACK({ id: 'b11', wave: 1.5 })],
    ['negative wait', PACK({ id: 'b12', wait: -0.5 })],
    ['cleared not boolean', PACK({ id: 'b13', cleared: 'yes' })],
    ['unknown faction', PACK({ id: 'b14', factionId: 'faction_nope' })],
    ['duplicate id', PACK({ id: 'good' })],
    ['row not an array', PACK({ id: 'b16', rows: ['wasp_swarmer'] })],
    ['piece kind is not an enemy kind', PACK({ id: 'b17', rows: [ROW().with(0, 'piece')] })],
  ];
  for (const [name, bad] of bads) {
    const out = f.packs.restoreData(SECTION([bad, good]));
    assert.deepEqual(out?.map((p) => p.id), ['good'], `${name}: bad pack dropped, good kept`);
  }
  assert.equal(f.packs.restoreData(null), null, 'absent section (old save)');
  assert.equal(f.packs.restoreData(undefined), null);
  assert.equal(f.packs.restoreData({ v: 2, packs: [PACK()] }), null, 'future version dropped whole');
  assert.equal(f.packs.restoreData({ v: 1, packs: 'nope' }), null);
  assert.equal(f.packs.restoreData(SECTION([PACK({ rows: [ROW().with(7, HULL)] })]))?.length, 1, 'hull at max is kept');
  assert.equal(f.packs.restoreData(SECTION([PACK({ rows: [ROW().with(7, HULL + 0.05)] })]))?.length, 1, 'a hull rounded up past the kind is kept; the birth caps it');
  assert.equal(f.packs.restoreData(SECTION([PACK({ share: 0, xp: 0 })]))?.length, 1, 'zero share/xp kept');
});

test('validation: total rows over maxAlive drops the packs that do not fit', () => {
  const f = fakeBattle();
  const many = (n, id) => PACK({ id, next: n, rows: Array.from({ length: n }, (_, i) => ROW(i)) });
  const cap = LIGHT_PACK.maxAlive;
  const full = many(LIGHT_PACK.max, 'first');
  const out = f.packs.restoreData(SECTION([full, many(cap - LIGHT_PACK.max - 1, 'a'), many(2, 'b'), many(1, 'c')]));
  assert.deepEqual(out.map((p) => p.id), ['first', 'a', 'c'], 'kept packs never exceed maxAlive rows in all');
  assert.equal(f.packs.restoreData(SECTION([many(cap + 1, 'huge')])), null);
});

test('validation reserves room for unsent rows, ignores aliases and keeps the next pack that fits', () => {
  const f = fakeBattle();
  const left = LIGHT_PACK.maxAlive - LIGHT_PACK.max;
  const input = SECTION([
    PACK({ id: 'a', next: 1, left: LIGHT_PACK.max - 1 }),
    PACK({ id: 'saved:a' }),
    PACK({ id: 'overflow', left }),
    PACK({ id: 'fits', left: left - 1 }),
  ]);
  const saved = f.packs.restoreData(input);
  assert.deepEqual(saved.map(p => p.id), ['a', 'fits']);
  assert.equal(f.battle._queue.length, 0);
  f.packs.install(saved);
  assert.equal(f.battle._queue.length, 2);
  assert.equal(f.packs.serialize().packs.reduce((n, p) => n + p.left + p.rows.length, 0), LIGHT_PACK.maxAlive);
});

test('install: id gains saved: once only; placing twice spawns nothing twice', () => {
  const f = fakeBattle();
  const saved = f.packs.restoreData(SECTION([PACK({ id: 'raid1' })]));
  f.packs.install(saved);
  assert.equal(f.packs.serialize().packs[0].id, 'saved:raid1');
  const queued = f.battle._queue.length;
  f.packs.install(saved);
  assert.equal(f.battle._queue.length, queued, 'second install is a no-op for a known pack');
  const g = fakeBattle();
  g.packs.install(g.packs.restoreData(SECTION([PACK({ id: 'saved:raid1' })])));
  assert.equal(g.packs.serialize().packs[0].id, 'saved:raid1', 'no second prefix on re-save');
});

test('a restored combat encounter and its restored fighters share one reinforcement budget', () => {
  const f = fakeBattle();
  const ids = [2, 3];
  for (const id of ids) f.state.entities.set(id, { id, alive: true, type: 'ship', team: 2,
    factionId: 'faction_reach', pos: { x: 250, z: 50 } });
  f.state.encounterDirector.live.raid1 = { id: 'raid1', deck: 'combat', phase: 'conflict',
    shapeId: 'cargo_weir_ambush', ids };
  f.packs.install([PACK()]);
  const [born] = f.birthAll();
  f.packs.update();
  assert.deepEqual(f.packs.serialize().packs.map(p => p.id), ['saved:raid1']);
  f.packs.died(born.slot, born.gen);
  f.packs.update();
  f.packs.update();
  assert.equal(f.spawned.length, 0, 'a spent encounter cannot restart the wave on the next step');
  delete f.state.encounterDirector.live.raid1;
  f.packs.update();
  assert.equal(f.packs.active, false);
});

test('only the matching restored director can recall its rows and cancel the next wave', async () => {
  const { encounterDirector } = await import('../src/systems/encounterDirector.js');
  const f = fakeBattle(), live = f.state.encounterDirector.live;
  const sectorId = 'sector_tethys_junction';
  f.state.world = { currentSectorId: sectorId };
  const lead = { id: 2, type: 'ship', alive: true, team: 2, factionId: 'faction_reach', pos: { x: 0, z: 5000 } };
  f.state.entities.set(lead.id, lead);
  f.packs.install([PACK({ id: 'saved:raid1', left: 30, wait: 0 }), PACK({ id: 'other' })]);
  const [a, b] = f.birthAll();
  // The director's save:loaded listener can run after battle's.
  const owner = encounterDirector.restoreEncounterRecord.call({ state: f.state, now: () => f.state.simTime },
    { encounterId: 'raid1', sectorId, shapeId: 'cargo_weir_ambush', squadId: 'raid1', ships: [] });
  owner.phase = 'conflict';
  owner.ids.push(lead.id);
  f.packs.update();
  assert.equal(f.spawned.length, 0, 'the restored lead is still outside reinforcement range');
  lead.pos.z = 300;
  f.packs.update();
  assert.equal(f.spawned.length, LIGHT_PACK.waveSize);
  assert.ok(f.spawned.every(q => q.z > 0), 'the wave approaches from the live lead');
  live.other = { ...owner, id: 'other', restoredFromSave: true }; // too late for this restore
  f.packs.update();
  delete live.raid1;
  delete live.other;
  f.packs.update();
  assert.equal(f.spawned.length, 0);
  assert.deepEqual(f.packs.serialize().packs.map(p => p.id), ['saved:other']);
  assert.equal(f.mark.CLASS[a.slot], L.ENEMY, 'the returning row still has to fly clear');
  f.packs.died(b.slot, b.gen);
  f.packs.update();
  f.table.free = slot => { f.mark.CLASS[slot] = 0; };
  f.mark.OWNERID = new Uint32Array(f.mark.CLASS.length);
  f.packs.steer(f.table, [f.player]);
  assert.equal(f.mark.CLASS[a.slot], 0, 'past the departure boundary, the recalled raider is free');
  f.packs.update();
  assert.equal(f.packs.active, false);
});

test('a mismatched encounter record has no authority over a restored pack', () => {
  const currentSectorId = 'sector_sker_haven';
  for (const wrong of [{ restoredFromSave: false }, { id: 'another' }, { sectorId: 'sector_ceres_belt' },
    { deck: 'civilian' }, { factionId: 'faction_choir' }]) {
    const f = fakeBattle();
    f.state.world = { currentSectorId };
    f.packs.install([PACK()]);
    f.state.encounterDirector.live.raid1 = { id: 'raid1', sectorId: currentSectorId, deck: 'combat',
      phase: 'done', restoredFromSave: true, factionId: 'faction_reach', ...wrong };
    f.packs.update();
    assert.equal(f.spawned.length, 1);
    assert.equal(f.packs.serialize().packs[0].id, 'saved:raid1');
  }
});

test('unled pack: later waves come in beside its own living rows, then beside the pilot', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(SECTION([PACK({ left: 24, wave: 1, wait: 0, rows: [ROW()] })])));
  const [born] = f.birthAll();
  f.body.X[born.slot] = 5000 - f.origin.x; f.body.Z[born.slot] = 5000 - f.origin.z;
  const before = f.battle._queue.length;
  f.packs.update();
  const sent = f.battle._queue.slice(before);
  assert.equal(sent.length, LIGHT_PACK.waveSize, 'a full wave sent with no encounter live');
  for (const q of sent) {
    const d = Math.hypot(q.x - 5000, q.z - 5000);
    assert.ok(d >= LIGHT_PACK.spawnWu - 1 && d <= LIGHT_PACK.spawnWu + LIGHT_PACK.depthWu + 1,
      `wave born beside the living row (dist ${d.toFixed(0)})`);
    assert.ok(q.kind >= 1 && q.kind <= KINDS.length, 'wave rows are pack kinds');
  }
  assert.equal(f.packs.serialize().packs[0].left, 0);
});

test('unled pack with no living row sends beside the pilot and ends when spent', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(SECTION([PACK({ left: 5, wave: 0, wait: 0, rows: [ROW()] })])));
  const [born] = f.birthAll();
  assert.equal(f.packs.active, true);
  f.packs.died(born.slot, born.gen); // the last living row dies
  f.state.simTime += 10;
  f.packs.update();
  const sent = f.battle._queue;
  assert.equal(sent.length, 5, 'remaining wave sent beside the pilot');
  for (const q of sent) assert.ok(Math.hypot(q.x - f.player.pos.x, q.z - f.player.pos.z) > 1000);
  // Born rows die one by one; at the end (left 0, no tags, no queue) the pack is gone.
  const bornRows = f.birthAll(30);
  for (const r of bornRows) f.packs.died(r.slot, r.gen);
  f.battle._queue.length = 0;
  f.packs.update();
  assert.equal(f.packs.active, false, 'pack ends when nothing is left to send and no row lives');
});

test('a dead pilot sends a restored pack out like any other', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(SECTION([PACK({ left: 24, rows: [ROW()] })])));
  f.birthAll();
  f.battle.pack.spawn({ enemyId: 'wasp_swarmer', x: 1, z: 2, tag: f.packs.tagAt(10, 3) });
  f.player.alive = false;
  f.packs.update();
  assert.equal(f.battle._queue.length, 0, 'queued births dropped');
  assert.equal(f.packs.serialize(), undefined, 'leaving pack is not saved');
});

test('roundtrip: serialize -> restoreData -> install -> serialize is stable (rows, left, wave)', () => {
  const f = fakeBattle();
  f.packs.install(f.packs.restoreData(SECTION([PACK({ left: 30, wave: 3, wait: 1.25 })])));
  const first = f.packs.serialize();
  const g = fakeBattle();
  g.state.simTime = 500;
  g.packs.install(g.packs.restoreData(JSON.parse(JSON.stringify(first))));
  const second = g.packs.serialize();
  assert.deepEqual(second.packs[0].rows, first.packs[0].rows, 'queued rows survive the roundtrip exactly');
  assert.equal(second.packs[0].left, 30);
  assert.equal(second.packs[0].wave, 3);
  assert.equal(second.packs[0].wait, 1.25);
});


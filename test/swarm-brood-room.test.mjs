// The game's side of the Brood rows: who is paid, what a wreck does when thrown or swung, who a commander and a linker
// pick, and what a full table gives up first. The battle system alone, on a live Swarm round.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { battle, SWARM_BROOD_KILL_XP } from '../src/systems/battle.js';
import { swarmDrops } from '../src/systems/swarmDrops.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';
import * as L from '../src/core/battle/battleLayout.js';

await preloadBattleCore();
const DT = 1 / 60;
let nextId = 100;

function rig({ phase = 'active', chain = 1, lure = null } = {}) {
  battle.destroy();
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, flags: {}, data: {} };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase, wave: 3 });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, player]]), entityList: [player], settings: { gameplay: {} },
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, shipLike: [player], asteroids: [], wrecks: [], payloads: [], stations: [] } };
  const hurts = [], helpers = { routeCombatDamage: (r) => hurts.push(r) };
  const registry = { get: (name) => (name === 'swarmChain' ? { livePayMultiplier: () => chain } : null) };
  battle.init({ state, bus, helpers, registry });
  const heard = [];
  for (const name of ['swarm:broodKills', 'run:awardRequested', 'swarm:broodRemains', 'swarm:broodRemainsSpent']) bus.on(name, (p) => heard.push({ name, p }));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += DT; battle.update(DT, state); } };
  const rows = helpers.broodRows;
  const table = () => helpers.lightTable();
  const add = (kind, x, z, member) => { const t = rows.spawn(kind, x, z, member); step(); return t; };
  const said = (name) => heard.filter((e) => e.name === name).map((e) => e.p);
  const put = (entity) => {
    const e = { id: nextId++, alive: true, team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 4, mass: 40, data: {}, ...entity };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    const lane = { payload: 'payloads', asteroid: 'asteroids', wreck: 'wrecks' }[e.type];
    if (lane) state.entityIndex[lane].push(e); else state.entityIndex.shipLike.push(e);
    return e;
  };
  return { bus, state, run, player, helpers, rows, table, add, step, said, put, heard, hurts, pack: helpers.pack };
}
const paid = (r) => r.said('swarm:broodKills').reduce((n, k) => n + k.count, 0);
const gone = (r) => r.said('swarm:broodKills').reduce((n, k) => n + k.removedCount, 0);
const awards = (r, key) => r.said('run:awardRequested').reduce((n, a) => n + a[key], 0);
const blast = (r, extra) => r.pack.strike({ pos: { x: 100, z: 0 }, radius: 200, damage: 1e6, cause: 'explosive', ...extra });

test("the pilot's kills pay credits, score and XP on the live chain; nobody else's pay anything", () => {
  const own = rig({ chain: 3 });
  for (let i = 0; i < 4; i++) own.add('mite', 100 + i * 12, 0);
  blast(own, { ownerId: 1 });
  own.step(2);
  assert.equal(paid(own), 4);
  assert.ok(awards(own, 'credits') > 0);
  const base = rig({ chain: 1 });
  for (let i = 0; i < 4; i++) base.add('mite', 100 + i * 12, 0);
  blast(base, { ownerId: 1 });
  base.step(2);
  assert.equal(awards(base, 'xp'), 4 * SWARM_BROOD_KILL_XP);
  assert.ok(awards(own, 'xp') > awards(base, 'xp'), 'the chain scales it');
  const other = rig();
  other.add('mite', 100, 0);
  blast(other, { ownerId: 99, anyone: true });
  other.step(2);
  assert.deepEqual([gone(other), paid(other), awards(other, 'xp')], [1, 0, 0]);
});

test('a paused round pays nothing and its Brood hurts nobody', () => {
  const r = rig({ phase: 'draft' });
  r.add('mite', 100, 0);
  blast(r, { ownerId: 1 });
  r.step(2);
  // Row 227 as decided, as main does: a paused round's strike is refused outright
  // (master-b swarmBrood.js:3611) — no removal and no receipt, not merely no pay.
  assert.deepEqual([gone(r), paid(r), awards(r, 'xp')], [0, 0, 0]);
  r.add('charger', 120, 0);
  r.step(600);
  assert.equal(r.hurts.length, 0);
});

test('loose rock kills unpaid; the same rock the pilot threw pays', () => {
  const run = (thrown) => {
    const r = rig();
    r.add('mite', 100, 0);
    const at = r.rows.pos(r.add('mite', 100, 30));
    const rock = r.put({ type: 'asteroid', pos: { x: at.x - 8, z: at.z }, vel: { x: 90, z: 0 }, radius: 6, mass: 200,
      physics: { bodyType: 'dynamic' } });
    // Still in the rope's custody: the one thing that makes a flying rock the pilot's.
    if (thrown) r.state.player.masslineImpacts = { tracking: true, slung: false, massId: rock.id };
    r.step(12);
    return r;
  };
  const loose = run(false);
  assert.ok(gone(loose) >= 1 && paid(loose) === 0, `${gone(loose)}/${paid(loose)}`);
  const thrown = run(true);
  assert.ok(gone(thrown) >= 1 && paid(thrown) === gone(thrown), `${gone(thrown)}/${paid(thrown)}`);
});

test('a ramming pilot is paid for what he ploughs; cruising, he only pops them', () => {
  const run = (boosting) => {
    const r = rig();
    r.player.flags.boosting = boosting;
    r.add('mite', 60, 0);
    r.player.vel.x = 120;
    for (let i = 0; i < 90; i++) { r.player.pos.x += 2; r.step(); }
    return r;
  };
  assert.deepEqual([gone(run(false)), paid(run(false))], [1, 0]);
  assert.deepEqual([gone(run(true)), paid(run(true))], [1, 1]);
});

const wreck = (r, x, z, vx, remain) => r.put({ type: 'payload', team: 0, pos: { x, z }, vel: { x: vx, z: 0 }, radius: 4, mass: 30,
  data: { broodRemain: remain } });

test('a thrown glue wreck pins the first body it meets and is used up; a resting one is not', () => {
  const r = rig();
  const a = r.add('mite', 200, 0), b = r.add('mite', 200, 40);
  const at = r.rows.pos(a), w = r.table().world;
  // Both against the wreck in the one step: it has glue for one.
  w.body.X[b.slot] = w.body.X[a.slot] - 9;
  w.body.Z[b.slot] = w.body.Z[a.slot];
  const glue = wreck(r, at.x - 4.5, at.z, 90, { glueS: 3 });
  r.step();
  assert.deepEqual(r.said('swarm:broodRemainsSpent'), [{ entityId: glue.id }], 'used once');
  assert.ok(r.rows.pos(a) && r.rows.pos(b), 'nobody killed');
  const pinned = [a, b].filter((t) => w.body.MIRE[t.slot] > 0);
  assert.equal(pinned.length, 1, 'only one body');
  glue.alive = false; // what combat does with a spent wreck
  const held = r.rows.pos(pinned[0]);
  r.step(90);
  const later = r.rows.pos(pinned[0]);
  assert.ok(Math.hypot(later.x - held.x, later.z - held.z) < 2, 'stuck where it was caught');
  const resting = rig();
  const c = resting.add('mite', 200, 0);
  wreck(resting, resting.rows.pos(c).x - 5, resting.rows.pos(c).z, 0, { glueS: 3 });
  resting.step(3);
  assert.equal(resting.said('swarm:broodRemainsSpent').length, 0);
});

test('the eel held on the rope is a wider whip', () => {
  const swing = (whipMult) => {
    const r = rig();
    const ticket = r.add('mite', 100, 9);
    const load = wreck(r, 200, 0, 0, { whipMult });
    load.vel.z = 90;
    r.state.player.tether = { active: true, targetId: load.id };
    const at = r.rows.pos(ticket);
    load.pos.x = at.x * 2; load.pos.z = (at.z - 6) * 2;
    r.step();
    return !r.rows.pos(ticket);
  };
  assert.equal(swing(1), false);
  assert.equal(swing(2.5), true);
});

test('a commander rallies and a linker shields only the Brood', () => {
  const r = rig();
  r.pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x: 210, z: 0 });
  r.add('mite:commander', 200, 0);
  const mite = r.add('mite', 225, 0);
  r.step(2);
  const t = r.table(), { mark, body } = t.world;
  const wasp = [...Array(t.world.h[L.H_BHIGH]).keys()].find((i) => mark.KIND[i] < battle.kinds().broodFirst);
  assert.equal(body.RALLY[wasp], 0, 'a light ship takes no orders');
  assert.equal(body.RALLY[mite.slot], 1);
  const link = rig();
  link.pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x: 205, z: 0 });
  link.add('shield_linker', 200, 0);
  const charge = link.add('mite', 250, 0);
  link.step(5);
  const w = link.table().world;
  for (let i = 0; i < w.h[L.H_BHIGH]; i++) {
    assert.equal(!!(w.mark.FLAGS[i] & L.FLAG_SHIELDED), i === charge.slot, `row ${i}`);
  }
});

test('six born together are one squad, and a grabbed one keeps its seat', () => {
  const r = rig();
  const seats = [];
  for (let n = 0; n < 7; n++) seats.push(r.add('formation_drone', 300 + n * 10, 0, n));
  const { mark } = r.table().world;
  assert.deepEqual(seats.map((t) => mark.SQUAD[t.slot]), [1, 2, 3, 4, 5, 6, 7]);
  const t = r.table(), i = seats[2].slot;
  t.hold(i);
  t.release(i, { x: 0, z: 100, vx: 0, vz: 0, hx: 1, hz: 0, hull: 5 });
  assert.equal(mark.SQUAD[i], 3);
});

test('a nearly full table stops making wreck pieces but still takes enemies', () => {
  const r = rig();
  r.add('mite', 300, 0);
  const t = r.table(), cap = t.world.caps.bodies, { h } = t.world;
  const pieces = () => { let n = 0; for (let i = 0; i < h[L.H_BHIGH]; i++) if (t.world.mark.CLASS[i] === L.PIECE) n++; return n; };
  const fill = (to) => { while (h[L.H_BLIVE] < to) assert.ok(t.spawn(1, L.ENEMY, 2000, 2000) >= 0); };
  fill(Math.floor(cap * 0.75));
  assert.ok(t.spawn(1, L.PIECE, 2000, 2000) >= 0, 'a quarter free: still made');
  assert.equal(t.spawn(1, L.PIECE, 2000, 2000), -1, 'under a quarter: not made');
  assert.equal(h[L.H_REFUSED], 0, 'and it is not a refused spawn');
  assert.ok(t.spawn(1, L.ENEMY, 2000, 2000) >= 0, 'enemies always');
  assert.equal(pieces(), 1);
});

test('one wipe of more than forty pays every drop it earned, the same drops as one kill at a time', () => {
  // The drop owner as it is: what it paid, in order, by its own count and its own words.
  const paidOut = (kill) => {
    const r = rig();
    r.player.data = { weapons: [] };
    r.player.hull = r.player.hullMax = 100;
    const words = [], emit = r.bus.emit.bind(r.bus);
    r.bus.emit = (name, p) => { if (name.startsWith('swarm:drop')) words.push(`${name} ${p?.dropId ?? ''}`); emit(name, p); };
    swarmDrops.init({ state: r.state, bus: r.bus, helpers: {}, registry: { get: () => null } });
    kill(r);
    const out = { index: swarmDrops._dropIndex, left: swarmDrops.killsSinceDrop(), words };
    swarmDrops.destroy();
    return out;
  };
  const wipe = paidOut((r) => {
    for (let i = 0; i < 90; i++) r.rows.spawn('mite', 60 + (i % 10) * 12, (i / 10 | 0) * 12);
    r.step();
    blast(r, { ownerId: 1 });
    r.step(2);
    assert.equal(paid(r), 90);
    assert.equal(r.said('swarm:broodKills').length, 1, 'one batch');
  });
  const singles = paidOut((r) => {
    for (let i = 0; i < 90; i++) r.bus.emit('swarm:broodKills', { count: 1, wave: r.run.wave, pos: { x: 100, z: 0 } });
  });
  assert.ok(singles.index >= 2, `${singles.index} drops`);
  assert.deepEqual([wipe.index, wipe.left, wipe.words], [singles.index, singles.left, singles.words]);
});

test('a hot towed lure draws the Brood off the hull', () => {
  const r = rig();
  const mite = r.add('mite', 200, 0);
  const lure = wreck(r, 200, 200, 0, undefined);
  lure.data = { lureSignature: 1 };
  r.state.player.tether = { active: true, targetId: lure.id };
  r.step(180);
  const at = r.rows.pos(mite);
  assert.ok(at.z > 30, `heads for the lure: ${at.x.toFixed(0)},${at.z.toFixed(0)}`);
});

test("the Tendril's bite pays the ram scale, like a dash", () => {
  const bite = (modifiers) => {
    const r = rig();
    r.run.modifiers = modifiers;
    r.add('tendril', 10, 0);
    r.step(60);
    const hit = r.hurts[0]?.packet.channels;
    return hit ? Object.values(hit).reduce((n, v) => n + v, 0) : 0;
  };
  const plain = bite([]);
  assert.ok(plain > 0, 'it bites');
  assert.equal(bite([{ kind: 'swarm_tap', offerId: 'bumper_rails' }]), plain / 2);
});

test('a body with a part in the Bank keeps its beat: a heavy kill beside it sends off only the others', () => {
  const r = rig();
  const staged = r.add('mite', 260, 0), other = r.add('mite', 260, 20), heavy = r.add('bellows', 250, 10);
  const { body } = r.table().world;
  r.pack.strike({ pos: r.rows.pos(heavy), radius: 2, damage: 1e6, cause: 'explosive', ownerId: 1 });
  r.step(2);
  assert.ok(body.PANIC[staged.slot] > 0 && body.PANIC[other.slot] > 0);
  r.rows.steady(staged);
  assert.equal(body.PANIC[staged.slot] + body.KNOT[staged.slot] + body.GRIEF[staged.slot], 0);
  assert.ok(body.PANIC[other.slot] > 0);
});

test('the Domino shove moves the Brood around the fallen', () => {
  const r = rig();
  r.add('mite', 100, 0);
  assert.equal(r.rows.shove({ x: 90, z: 0 }), 1);
  assert.equal(r.rows.shove({ x: 4000, z: 0 }), 0);
});

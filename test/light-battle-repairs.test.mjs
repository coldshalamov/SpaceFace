// What the battle core and its glue must say and keep, through the production sim host: warnings and shield
// refusals are heard, the dead keep their speed, a full list costs whole rows and is counted, and a grabbed
// enemy keeps what was on it.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createBus } from '../src/core/eventBus.js';
import { CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID, crucibleSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import * as L from '../src/core/battle/battleLayout.js';
import { lightGrabOf } from '../src/core/battle/lightGrab.js';
import { readTumbleStatus } from '../src/combat/tumbleStatus.js';

function swarmOptions() {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET, seed: 73311 });
  assert.ok(setup?.ok && requestCrucibleRun(bus, setup, SWARM_RULESET));
  return opts;
}

let h, state, pack, rows, grab, battle;
const told = [], warded = [], remains = [];
const player = () => state.entities.get(state.playerId);
const table = () => h.runtime.getHelpers().lightTable();
const step = async (n = 1) => { for (let i = 0; i < n; i++) { player().flags.invuln = true; await h.send(1); } };

before(async () => {
  h = await bootSimHost({ seed: 73311, initExtra: { bridgeAll: true }, boot: { kind: 'swarm', opts: swarmOptions(),
    beforeCommands: [{ kind: 'settings', key: 'settings.gameplay.lightSwarm', value: true }] } });
  state = h.state;
  h.bus.on('swarm:broodTelegraph', (p) => told.push(p.familyId));
  h.bus.on('swarm:broodShielded', (p) => warded.push(p));
  h.bus.on('swarm:broodRemains', (p) => remains.push(p));
  await h.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  await h.enterFlight({ steps: 1 });
  for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await h.send(1); }
  for (let i = 0; i < 900 && !(state.run.phase === 'active' && state.battle?.enemies >= 24); i++) {
    player().flags.invuln = true;
    await h.send(4);
  }
  battle = h.registry.get('battle');
  pack = h.runtime.getHelpers().pack;
  rows = h.runtime.getHelpers().broodRows;
  grab = lightGrabOf(state);
  h.registry.get('survivalWave')._light.nextAt = Infinity;
});
after(() => h?.dispose());

const liveSlots = () => {
  const w = table().world;
  return [...Array(w.h[L.H_BHIGH]).keys()].filter((i) => w.mark.CLASS[i] && w.mark.CLASS[i] !== L.HELD && !(w.mark.FLAGS[i] & L.FLAG_DEAD));
};
async function clear() {
  for (const i of liveSlots()) table().world.call.free(i);
  await step(2);
  told.length = warded.length = remains.length = 0;
}
/** A Brood body `dx` ahead of the pilot, born and in the grid. */
async function brood(id, dx, dz = 0) {
  const ticket = rows.spawn(id, player().pos.x + dx, player().pos.z + dz);
  await step(1);
  assert.ok(ticket.slot != null, `${id} born`);
  return ticket.slot;
}
function place(slot, dx, dz = 0) {
  const w = table().world, p = player(), o = table().origin;
  w.body.X[slot] = p.pos.x + dx - o.x; w.body.Z[slot] = p.pos.z + dz - o.z;
  w.body.VX[slot] = w.body.VZ[slot] = 0;
}
const hit = (slot, amount = 1e6, cause = L.C_SHOT) => table().hit(slot, amount, cause, true);
const count = (id) => told.filter((f) => f === id).length;

// First in the file: the pilot has not been pushed yet, so he is truly at rest.
test('a cloud speaks only to a pilot it can cling to', async () => {
  await clear();
  const still = () => { player().vel.x = player().vel.z = 0; };
  // Born out of reach, then brought onto a pilot who has been at rest.
  const haze = await brood('spore_drift', 400);
  for (let i = 0; i < 30; i++) { still(); place(haze, i < 2 ? 400 : 6); await step(1); }
  assert.equal(count('spore_drift'), 0, `a still pilot: ${told}`);
});

test('a linker says it has linked, and only a weapon on its partner hears the shield refuse', async () => {
  await clear();
  await brood('shield_linker', 260);
  const mite = await brood('mite', 270, 20);
  await step(30);
  assert.equal(count('shield_linker'), 1, `told ${told}`);
  assert.equal(count('mite'), 0, 'a mite never speaks');
  assert.ok(table().world.mark.FLAGS[mite] & L.FLAG_SHIELDED);
  table().crush(mite, 1e6, L.C_ROPE, true);
  await step(1);
  assert.equal(warded.length, 0, 'the room\'s own law is refused in silence');
  pack.wound(`light:${mite}:${table().world.mark.GEN[mite]}`, 5, state.playerId);
  await step(1);
  assert.equal(warded.length, 1);
  assert.equal(warded[0].targetId, `light:${mite}:${table().world.mark.GEN[mite]}`);
});

test('a swell speaks when a blow arms it, a burrower only when its rock opens', async () => {
  await clear();
  const bellows = await brood('bellows', 250);
  hit(bellows);
  await step(1);
  assert.equal(count('bellows'), 1, `told ${told}`);
  await clear();
  const cap = await brood('gloomcap', 30);
  await step(120);
  assert.equal(count('gloomcap'), 1, 'it cracked out of its rock');
  const w = table().world;
  if (w.mark.CLASS[cap] === L.ENEMY && w.body.SWELL[cap] > 0) hit(cap);
  await step(1);
  assert.equal(count('gloomcap'), 1, `the swell adds nothing: ${told}`);
});

test('a leecher speaks when it takes hold, not at a lunge that misses', async () => {
  await clear();
  const leech = await brood('leecher', 20);
  const w = table().world;
  let latched = false;
  for (let i = 0; i < 240 && !latched; i++) { await step(1); latched = w.mark.PHASE[leech] === L.LATCHED; }
  assert.ok(latched, 'it took hold');
  await step(1);
  assert.equal(count('leecher'), 1, `told ${told}`);
});

test('the dead Brood leave wrecks that keep their speed', async () => {
  await clear();
  const g = await brood('glassback', 320);
  const w = table().world;
  w.body.VX[g] = 40; w.body.VZ[g] = -25;
  hit(g, 1e6, L.C_CRASH);
  await step(1);
  assert.equal(remains.length, 1, 'one wreck');
  assert.ok(Math.hypot(remains[0].vel.x, remains[0].vel.z) > 20, `it flies on: ${JSON.stringify(remains[0].vel)}`);
});

test('a full event list loses whole rows, is counted, and later rows still say who did it', async () => {
  await clear();
  const w = table().world;
  const a = await brood('spitter', 300), b = await brood('spitter', 330);
  const cap = w.h[L.H_ECAP];
  w.h[L.H_EN] = 0;
  w.h[L.H_ECAP] = 0;
  hit(a, 1);
  assert.ok(w.h[L.H_EDROP] > 0, 'the row was lost');
  w.h[L.H_ECAP] = cap;
  hit(b, 1);
  let row = null;
  for (let i = 0; i < w.h[L.H_EN]; i++) if (w.e[i * L.E_W] === L.E_HURT) row = w.e.slice(i * L.E_W, (i + 1) * L.E_W);
  assert.equal(row[8], w.mark.KIND[b], 'kind');
  assert.equal(row[11], w.mark.TEAM[b], 'team');
  const warn = console.warn; let warned = 0; console.warn = () => { warned++; };
  try { await step(1); } finally { console.warn = warn; }
  assert.ok(state.battle.lost?.events >= 1, 'said out loud');
  assert.equal(warned, 1);
  table().reset(1);
  battle.reset();
  await step(1);
  assert.equal(state.battle.lost, undefined);
});

/** A fresh swarm ship row, held still ahead of the pilot. */
async function ship(dx = 200) {
  const seen = new Set(liveSlots());
  pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x: player().pos.x + dx, z: player().pos.z });
  await step(1);
  const slot = liveSlots().find((i) => !seen.has(i));
  place(slot, dx);
  table().world.body.HULLMAX[slot] = table().world.body.HULL[slot] = 500;
  return slot;
}
const idOf = (slot) => `light:${slot}:${table().world.mark.GEN[slot]}`;
const settled = async () => { for (let i = 0; i < 1500 && [...state.entities.values()].some((e) => e.data?.lightRow); i++) await step(1); };

test('a row\'s tumble goes onto the body it becomes', async () => {
  await clear();
  const slot = await ship();
  table().tumble(slot, 1.5);
  const body = grab.take(idOf(slot));
  await step(2);
  assert.ok(readTumbleStatus(state, body), 'the body tumbles too');
  await settled();
  assert.ok([...state.entities.values()].every((e) => !e.data?.lightRow), 'and it goes back once it has recovered');
});

test('fire and the pilot\'s claim survive the change of shape, even within one step', async () => {
  await clear();
  const slot = await ship();
  const w = table().world;
  table().burn(slot, 2, 8);
  w.body.CREDIT[slot] = 4;
  const body = grab.take(idOf(slot));
  assert.ok(body, 'taken');
  grab.giveBack(body.id);
  assert.equal(w.mark.CLASS[slot], L.ENEMY, 'its row again');
  assert.ok(w.body.CREDIT[slot] > 0, 'still the pilot\'s');
  assert.ok(w.body.BURN[slot] > 1.5, `still burning: ${w.body.BURN[slot]}`);
  await settled();
});

test('a wound the pilot gives the body is still his when it is a row again', async () => {
  await clear();
  const slot = await ship();
  const w = table().world;
  w.body.CREDIT[slot] = 0;
  const body = grab.take(idOf(slot));
  await step(1);
  h.bus.emit('combat:damage', { targetId: body.id, attackerId: state.playerId });
  // While held, the body owns the claim. Check the live row after the handoff.
  grab.giveBack(body.id);
  assert.equal(w.mark.CLASS[slot], L.ENEMY);
  assert.ok(table().claimed(slot), 'pilot damage survived the return to the swarm');
});

test('no enemy the Rope can take carries a ward a body would not honour', async () => {
  const kinds = battle.kinds();
  for (let k = 1; k < kinds.broodFirst; k++) assert.ok(!(kinds.rows[k]?.WARD > 0), `${kinds.meta[k]?.id} has a ward`);
});

// Last: it starves the outside list on purpose.
test('a solid body the table has no room to see is counted, not forgotten', async () => {
  await clear();
  await ship();
  battle.reset();
  await step(1);
  await ship();
  const w = table().world, caps = w.caps, warn = console.warn;
  console.warn = () => {};
  w.caps = { ...caps, outside: 1 };
  try { await step(1); } finally { w.caps = caps; console.warn = warn; }
  assert.ok(state.battle.lost?.outside > 0, JSON.stringify(state.battle.lost));
});

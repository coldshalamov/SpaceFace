// The moment host is the one owner of a moment's per-run state. Proved through the real New Game boot
// and the real save and load: no hand-sent game:new, game:newGame or save:loaded.
import assert from 'node:assert/strict';
import test from 'node:test';

import { runNewGameSimBoot } from '../src/core/newGameBoot.js';
import { bindPlants } from '../src/runtime/plantRuntime.js';
import flight from '../src/runtime/flightPlants.js';
import swarm from '../src/runtime/swarmPlants.js';
import { pl13NumberStation, PL13_SEDNA_CACHE_POS } from '../src/systems/plants/pl13NumberStation.js';
import { PL45_TUNING } from '../src/systems/plants/pl45LooseWasps.js';
import { PL_124_BEATS_FLAG, PL_124_RACE_OVER_FLAG } from '../src/systems/plants/pl124ParkedLight.js';
import { traffic } from '../src/systems/traffic.js';
import { campaignFlight, campaignHost, campaignStore } from './helpers/campaignStore.mjs';
import { checkpointFlight } from './helpers/checkpoint-flight.mjs';
import { carryBodies } from './helpers/plantPhysics.mjs';

const moments = () => bindPlants(flight, swarm);

// A pilot with every moment bound to the live bus. `disk` shares one campaign folder between pilots.
async function pilot(t, disk, slots = new Map()) {
  const hub = moments();
  let run;
  if (!disk) run = await campaignFlight(t, [hub]);
  else {
    run = { ...disk, ...checkpointFlight(t, [hub], slots) };
    run.save.helpers.saveFileStore = disk.store;
    run.bus = run.sim.bus;
  }
  const live = run.sim.registry.get('plants');
  // A moment belongs to one live host, so a pilot must hand them back before the next one boots.
  const close = () => { live.destroy(); run.sim.dispose(); };
  t.after(() => live.destroy());
  assert.ok(live._owned.length > 300, 'this pilot owns the moments');
  const grants = [];
  run.bus.on('economy:grantCredits', (p) => grants.push(p.reason));
  const fly = (sectorId, at, turns = 40) => {
    const { state } = run;
    state.mode = 'flight';
    state.world.currentSectorId = sectorId;
    const player = state.entities.get(state.playerId);
    player.pos.x = at.x;
    player.pos.z = at.z;
    player.vel.x = player.vel.z = 0;
    for (let i = 0; i < turns; i++) {
      state.tick++;
      state.simTime += 1 / 60; carryBodies(state, 1 / 60);
      live.update(1 / 60, state);
    }
  };
    // How the title screen names a slot: a second process is not yet inside the campaign.
  const slot = (name) => `${run.save._campaignId}:${name}`;
  return { ...run, live, grants, fly, close, slot };
}

const wasps = (run) => run.state.entityList.filter((e) => e.alive !== false && e.data?.pl45Wasp);
function cleanLane(run) {
  run.fly('sector_tethys_junction', PL45_TUNING.anchor);
  const lane = wasps(run);
  for (const wasp of lane) wasp.alive = false;
  run.fly('sector_tethys_junction', PL45_TUNING.anchor);
  return lane.length;
}
const openCache = (run) => run.fly('sector_sedna_dark', PL13_SEDNA_CACHE_POS);
const paid = (run, reason) => run.grants.filter((r) => r === reason).length;

// Every field a moment holds, comparable across two boots. The sim handles it keeps are not memory.
const HANDLES = new Set(['state', 'bus', 'helpers', 'registry', 'kit', '_unsubs']);
function held(live) {
  const seen = new Set();
  const plain = (v) => {
    if (typeof v === 'function') return 'fn';
    if (!v || typeof v !== 'object') return v;
    if (seen.has(v)) return 'seen';
    seen.add(v);
    const out = v instanceof Map ? [...v].map(plain) : v instanceof Set ? [...v].map(plain)
      : Array.isArray(v) || ArrayBuffer.isView(v) ? Array.from(v, plain)
        : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
    seen.delete(v);
    return out;
  };
  return Object.fromEntries(live.children.map((moment) => [moment.name, plain(Object.fromEntries(Object.entries(moment)
    .filter(([k, v]) => typeof v !== 'function' && !HANDLES.has(k) && !/(TowInstalled|Off)$/.test(k))))]));
}

// What a game leaves behind in memory: held ids, latches, clocks, ledgers.
function soil(live) {
  for (const moment of live.children) {
    for (const [key, value] of Object.entries(moment)) {
      if (HANDLES.has(key) || ['name', 'sectors', 'modes'].includes(key)) continue;
      if (typeof value === 'boolean') moment[key] = !value;
      else if (typeof value === 'number') moment[key] = 4242;
      else if (value instanceof Map) value.set(4242, { lastAt: 4242 });
      else if (value instanceof Set) value.add(4242);
      else if (value === null && /Id$/.test(key)) moment[key] = 4242;
    }
    moment._heldFromTheLastGame = 4242;
  }
}

const listeners = (bus) => Object.fromEntries([...bus._listeners].map(([event, set]) => [event, set.size]).sort());

test('after a real load every moment holds exactly what a fresh process loading that save holds', async (t) => {
  const disk = await campaignStore(t);
  const slots = new Map();
  const first = await pilot(t, disk, slots);
  assert.equal(await first.save.saveAsync('quick'), true);
  assert.equal(await first.save.load('quick'), true);
  const bound = listeners(first.bus);
  // What this game has done since the save must not come back through a moment's memory.
  Object.assign((first.state.story.flags ||= {}), { [PL_124_RACE_OVER_FLAG]: true, [PL_124_BEATS_FLAG]: 3 });
  soil(first.live);
  assert.equal(await first.save.load('quick'), true);
  const reloaded = held(first.live);
  const quick = first.slot('quick');
  assert.deepEqual(listeners(first.bus), bound, 'a restart neither drops nor stacks a listener');
  first.close();

  const cold = await pilot(t, disk, slots);
  assert.equal(await cold.save.load(quick), true);
  assert.equal(cold.live.children.length, reloaded ? Object.keys(reloaded).length : 0);
  assert.deepEqual(reloaded, held(cold.live));
});

test('after a real New Game every moment holds exactly what a first New Game holds', async (t) => {
  const boot = (run) => runNewGameSimBoot({ state: run.state, helpers: run.sim.helpers, bus: run.bus,
    registry: run.sim.registry, opts: { seed: 47 } });
  const slots = new Map();
  const disk = await campaignStore(t);
  const played = await pilot(t, disk, slots);
  assert.deepEqual(await boot(played), { ok: true });
  soil(played.live);
  played.state.world.pl92CleanSeconds = 4242;
  assert.deepEqual(await boot(played), { ok: true });
  const again = held(played.live);
  assert.equal(played.state.world.pl92CleanSeconds, undefined);
  played.close();

  const fresh = await pilot(t, disk, slots);
  assert.deepEqual(await boot(fresh), { ok: true });
  assert.deepEqual(again, held(fresh.live));
});

test('a paid scene stays paid through load and Continue, returns with an earlier save and with New Game', async (t) => {
  const run = await pilot(t);
  run.fly('sector_helios_prime', { x: 0, z: 0 }, 1);
  assert.equal(await run.save.saveAsync('manual-1'), true, 'the save from before any pay');
  assert.ok(cleanLane(run) > 0);
  openCache(run);
  assert.equal(paid(run, 'pl45_lane_cleanup'), 1);
  assert.equal(paid(run, 'pl13_sedna_cache'), 1);
  assert.equal(await run.save.saveAsync('manual-2'), true);
  const paidSave = run.slot('manual-2');

  assert.equal(await run.save.load('manual-2'), true);
  assert.equal(cleanLane(run), 0, 'a settled lane does not spill again after a load');
  openCache(run);
  assert.equal(paid(run, 'pl45_lane_cleanup'), 1);
  assert.equal(paid(run, 'pl13_sedna_cache'), 1);

  assert.equal(await run.save.load('manual-1'), true);
  assert.ok(cleanLane(run) > 0, 'the save from before the pay gets the scene back with its credits');
  openCache(run);
  assert.equal(paid(run, 'pl45_lane_cleanup'), 2);
  assert.equal(paid(run, 'pl13_sedna_cache'), 2);

  assert.deepEqual(await runNewGameSimBoot({ state: run.state, helpers: run.sim.helpers, bus: run.bus,
    registry: run.sim.registry, opts: { seed: 9 } }), { ok: true });
  assert.ok(cleanLane(run) > 0, 'another pilot gets the scene');
  assert.equal(paid(run, 'pl45_lane_cleanup'), 3);

  // Continue after a restart: a second process, only the save carries over.
  run.close();
  const cold = await pilot(t, { store: run.store }, run.slots);
  assert.equal(await cold.save.load(paidSave), true);
  assert.equal(cleanLane(cold), 0);
  openCache(cold);
  assert.deepEqual(cold.grants, []);
});

test('what a save already settled is read back by a load and by Continue, and dropped by New Game', async (t) => {
  const settled = { plantsPl278GoneElsewhere: ['plantsPl278', '_goneElsewhere'], plantsPl279Kept: ['plantsPl279', '_kept'],
    plantsPl281BoxGone: ['plantsPl281', '_boxGone'], plantsPl284BellDown: ['plantsPl284', '_down'],
    plantsPl285Forgot: ['plantsPl285', '_forgot'], plantsPl286NoMug: ['plantsPl286', '_noMug'],
    plantsPl288Dry: ['plantsPl288', '_dry'], plantsPl289Trashed: ['plantsPl289', '_trashed'] };
  const read = (run) => Object.values(settled).map(([name, field]) => run.live.children.find((m) => m.name === name)[field]);
  const all = (value) => Object.values(settled).map(() => value);
  const run = await pilot(t);
  for (const flag of Object.keys(settled)) (run.state.story.flags ||= {})[flag] = true;
  assert.equal(await run.save.saveAsync('manual-1'), true);
  const kept = run.slot('manual-1');
  assert.deepEqual(await runNewGameSimBoot({ state: run.state, helpers: run.sim.helpers, bus: run.bus,
    registry: run.sim.registry, opts: { seed: 9 } }), { ok: true });
  assert.deepEqual(read(run), all(false));
  assert.equal(await run.save.load(kept), true);
  assert.deepEqual(read(run), all(true));
  run.close();
  const cold = await pilot(t, { store: run.store }, run.slots);
  assert.equal(await cold.save.load(kept), true);
  assert.deepEqual(read(cold), all(true));
});

test('New Game recycles ids: no moment moves the body that took a number it used to hold', async (t) => {
  const run = await pilot(t);
  run.fly('sector_tethys_junction', PL45_TUNING.anchor);
  const old = wasps(run).map((e) => e.id);
  assert.ok(old.length > 0);
  assert.deepEqual(await runNewGameSimBoot({ state: run.state, helpers: run.sim.helpers, bus: run.bus,
    registry: run.sim.registry, opts: { seed: 9 } }), { ok: true });
  // The boot hands the old numbers out again to whatever it builds.
  const inherited = [...run.state.entities.values()].filter((e) => old.includes(e.id));
  assert.ok(inherited.length > 0, 'the old numbers are in use again');
  for (const e of inherited) e.vel = { x: 5, z: 5 }; // a held id would be flown along like a wasp
  run.fly('sector_tethys_junction', { x: 0, z: 0 });
  for (const e of inherited) assert.deepEqual({ x: e.vel.x, z: e.vel.z }, { x: 5, z: 5 });
  assert.ok(inherited.every((e) => e.alive !== false));
});

test('a spot built on a claim is still there after Continue', async (t) => {
  const run = await pilot(t);
  run.state.claims.bodies.push({ id: 'rock-1', x: 400, z: 300 });
  run.bus.emit('claim:claimed', { body: run.state.claims.bodies[0] });
  run.bus.emit('claim:moduleBuilt', { bodyId: 'rock-1', modId: 'mod_turret_a' });
  assert.equal(await run.save.saveAsync('manual-1'), true);
  const built = run.slot('manual-1');
  run.close();
  const cold = await pilot(t, { store: run.store }, run.slots);
  assert.equal(await cold.save.load(built), true);
  assert.deepEqual(cold.live.children.find((m) => m.name === 'plantsPl150')._spot, { x: 400, z: 300 });
});

test('the moments traffic hosts start over on a real load and New Game, without stacking listeners', async (t) => {
  const run = await campaignFlight(t, [traffic]);
  const host = run.sim.registry.get('traffic');
  const maps = () => Object.keys(host).filter((k) => /^_(bus|doorstop|duckling|farBerth|manners|known|litter|mistaken|oneYank|orphan|paperTrail|perspective|redAtHome|sweep|otherName|twoNames|wrongWay|yourBerth|gutter|lesson|umbrella|kit|wake).*(Memory|Hulls|Passes|Stations)$/.test(k));
  assert.ok(maps().length > 20);
  const soilMaps = () => { for (const k of maps()) host[k].set(4242, { lastAt: 4242 }); };
  const held = () => maps().reduce((n, k) => n + host[k].size, 0);
  assert.equal(await run.save.saveAsync('quick'), true);
  assert.equal(await run.save.load('quick'), true);
  const bound = listeners(run.bus);

  soilMaps();
  assert.equal(await run.save.load('quick'), true);
  assert.equal(held(), 0);
  assert.deepEqual(listeners(run.bus), bound);

  soilMaps();
  assert.deepEqual(await runNewGameSimBoot({ state: run.state, helpers: run.sim.helpers, bus: run.bus,
    registry: run.sim.registry, opts: { seed: 47 } }), { ok: true });
  assert.equal(held(), 0);
});

test('the production host keeps world facts and claims through its own save and load', async (t) => {
  const { h, save } = await campaignHost(t);
  await h.step(2);
  const rock = { id: 'claim_900', sectorId: 'sector_helios_prime', x: 400, z: 300, claimedAt: 5, owned: true, modules: [] };
  const following = () => h.registry.get('plants').children
    .filter((m) => /^plantsPl(146|149|150|37[0-3])$/.test(m.name)).map((m) => [m.name, m._claim?.bodyId ?? null]);
  const load = async () => {
    const done = [];
    const offs = ['save:loaded', 'save:error'].map((name) => h.bus.on(name, () => done.push(name)));
    void save.load('quick');
    for (let i = 0; i < 6000 && !done.length; i++) { await h.send(0); await new Promise((r) => setTimeout(r, 5)); }
    for (const off of offs) off();
    assert.deepEqual(done, ['save:loaded']);
  };
  const keepNow = async () => {
    const saving = save.saveAsync('quick');
    let done = false;
    void saving.then(() => { done = true; });
    for (let i = 0; i < 6000 && !done; i++) { await h.send(0); await new Promise((r) => setTimeout(r, 5)); }
    assert.equal(await saving, true);
  };

  h.state.claims.bodies.push(rock);
  Object.assign(h.state.world, { pl16Found: { sector_helios_prime: true }, pl07PendingFine: 300,
    tumblerVaultClaimed: true, pl92CleanSeconds: 41 });
  await keepNow();
  Object.assign(h.state.world, { pl17Beaten: true, pl16Found: {}, pl07PendingFine: 0, tumblerVaultClaimed: false });
  await load();

  assert.deepEqual(h.state.world.pl16Found, { sector_helios_prime: true });
  assert.equal(h.state.world.pl07PendingFine, 300);
  assert.equal(h.state.world.tumblerVaultClaimed, true);
  assert.equal(h.state.world.pl17Beaten, undefined, 'what happened after the save is gone');
  assert.equal(h.state.world.pl92CleanSeconds, undefined, 'a session counter starts over');
  const claims = following();
  assert.ok(claims.length >= 7);
  assert.deepEqual(claims.filter(([, id]) => id !== rock.id), [], 'every claim moment found the saved rock');
});

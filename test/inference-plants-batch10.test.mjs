// Batch 10 plants: PL-13/14/16/17/18/19/20 + Static PL-135 — every secret exercised
// deterministically through its real bus seams.
import test from 'node:test';
import assert from 'node:assert/strict';

import { pl13NumberStation, PL13_PATTERN_EVENT, PL13_CACHE_EVENT, PL13_SEDNA_CACHE_POS, PL13_TUNING } from '../src/systems/plants/pl13NumberStation.js';
import { pl14DoNotTilt, PL14_TILTED_EVENT, PL14_BELL_EVENT, PL14_TILTED_DELIVERY_EVENT } from '../src/systems/plants/pl14DoNotTilt.js';
import { pl16TwelvePointFour, PL16_FOUND_EVENT, PL16_KESSLER_EVENT, PL16_MARKS } from '../src/systems/plants/pl16TwelvePointFour.js';
import { pl17OldRacer, PL17_PACING_EVENT, PL17_BEATEN_EVENT, PL17_TUNING as PL17T } from '../src/systems/plants/pl17OldRacer.js';
import { pl18LostStop, PL18_BENNY_EVENT, PL18_DEPARTED_EVENT, PL18_TUNING as PL18T } from '../src/systems/plants/pl18LostStop.js';
import { pl19BellsTwin, PL19_RUNG_EVENT, PL19_LIT_EVENT, PL135_CRACKED_EVENT } from '../src/systems/plants/pl19BellsTwin.js';
import { pl20JC, PL20_SEEN_EVENT, PL20_UPDATED_EVENT, PL20_FIRST_EVENT, PL20_MARKS } from '../src/systems/plants/pl20JC.js';
import { deriveBandEventKeys } from '../src/systems/bandRadio.js';
import { plantsRuntime, PLANT_COUNT } from '../src/systems/plants/plantsRuntime.js';
import { pl181HotCargo, PL_181_HEATED_EVENT, PL_181_QUENCHED_EVENT, coolantPointFor } from '../src/systems/plants/pl181HotCargo.js';
import { FURNACE_INTAKE } from '../src/data/furnace.js';
import { checkpointFlight } from './helpers/checkpoint-flight.mjs';
import { spawnJettisonedCargoPod } from '../src/systems/lootShards.js';
import { plantLogBus as makeBus } from './helpers/eventBuses.mjs';
import { carryBodies } from './helpers/plantPhysics.mjs';

function boot(plant, { sectorId = 'sector_helios_prime', run = null, registryGet = null } = {}) {
  const state = {
    simTime: 0, mode: 'flight', playerId: 1,
    meta: { seed: 4242 },
    player: {},
    world: { currentSectorId: sectorId },
    entities: new Map(),
    entityList: [],
    run,
    ui: {},
    combat: { attachments: { byId: {} } },
  };
  let nextId = 100;
  const bus = makeBus();
  const helpers = {
    spawnEntity(spec) {
      const e = {
        ...spec, id: spec.id ?? nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 },
        data: spec.data ? { ...spec.data } : {},
      };
      state.entities.set(e.id, e);
      state.entityList.push(e);
      return e;
    },
  };
  const inst = Object.assign(Object.create(Object.getPrototypeOf(plant)), plant);
  inst.init({ state, bus, helpers, registry: { get: registryGet || (() => null) } });
  const player = helpers.spawnEntity({ id: 1, type: 'ship', team: 1, mass: 60, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
  state.entities.set(1, player);
  return { state, bus, helpers, inst, player };
}

function tick(inst, state, seconds) {
  const steps = Math.ceil(seconds * 60);
  for (let i = 0; i < steps; i++) {
    state.simTime += 1 / 60; carryBodies(state, 1 / 60);
    inst.update(1 / 60, state);
  }
}

test('all 7 batch-10 plant modules carry lifecycle and door scope; census grew', () => {
  for (const plant of [pl13NumberStation, pl14DoNotTilt, pl16TwelvePointFour, pl17OldRacer,
    pl18LostStop, pl19BellsTwin, pl20JC]) {
    assert.ok(typeof plant.init === 'function' && typeof plant.destroy === 'function', `${plant.name} lifecycle`);
    assert.ok(Array.isArray(plant.modes), `${plant.name} door scope`);
    assert.ok(plantsRuntime.children.includes(plant), `${plant.name} wired into plantsRuntime`);
  }
  assert.ok(PLANT_COUNT >= 236, `census ${PLANT_COUNT}`);
});

// ─── PL-13 ───
test('PL-13: the Orcus beacon encodes the Sedna coordinate and the cache pays once', () => {
  const h = boot(pl13NumberStation, { sectorId: 'sector_orcus_shadow' });
  tick(h.inst, h.state, 0.2);
  const beacon = h.state.entityList.find((e) => e.data && e.data.pl13OrcusBeacon);
  assert.ok(beacon, 'beacon materialized off-lane in Orcus');
  // Player outside range: nothing heard.
  tick(h.inst, h.state, 0.5);
  assert.equal(h.bus.find(PL13_PATTERN_EVENT).length, 0);
  // Close in.
  h.player.pos.x = PL13_TUNING.orcusBeaconPos.x + 100;
  h.player.pos.z = PL13_TUNING.orcusBeaconPos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL13_PATTERN_EVENT).length, 1, 'pattern heard once');
  assert.equal(h.state.world.pl13PatternKnown, true);
  const heard = h.bus.find(PL13_PATTERN_EVENT)[0].payload;
  assert.deepEqual(heard.cachePos, PL13_SEDNA_CACHE_POS, 'the encoded coordinate is the Sedna cache');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Beacon blinks: -1340, 960 — Sedna.'));
  h.inst.destroy();

  // Sedna: cache + second beacon, claim once through the economy seam.
  const h2 = boot(pl13NumberStation, { sectorId: 'sector_sedna_dark' });
  tick(h2.inst, h2.state, 0.2);
  const cache = h2.state.entityList.find((e) => e.data && e.data.pl13SednaCache);
  const second = h2.state.entityList.find((e) => e.data && e.data.pl13SednaSecondBeacon);
  assert.ok(cache, 'cache body at the encoded coordinate');
  assert.deepEqual({ x: cache.pos.x, z: cache.pos.z }, { x: PL13_SEDNA_CACHE_POS.x, z: PL13_SEDNA_CACHE_POS.z });
  assert.ok(second, 'the second beacon rides with it (PL-155 harmony)');
  h2.player.pos.x = PL13_SEDNA_CACHE_POS.x + 40;
  h2.player.pos.z = PL13_SEDNA_CACHE_POS.z;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL13_CACHE_EVENT).length, 1);
  const grant = h2.bus.find('economy:grantCredits');
  assert.equal(grant.length, 1, 'paid once');
  assert.equal(grant[0].payload.amount, 1800);
  assert.equal(h2.state.story.flags.plants13Done, true);
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'Sedna cache opened — a second beacon blinks deeper out.'));
  h2.inst.destroy();
});

// ─── PL-14 ───
test('PL-14: carried like an egg to Phoebe the bell rings and pays; knocked it is dust', () => {
  const h = boot(pl14DoNotTilt, { sectorId: 'sector_tethys_junction' });
  tick(h.inst, h.state, 0.2);
  const pod = h.state.entityList.find((e) => e.data && e.data.pl14DoNotTilt);
  assert.ok(pod, 'the pod is real');
  assert.equal(pod.data.scanLabel, 'DO NOT TILT');
  assert.equal(pod.data.tetherable, true);
  // Haul it close, then jump the gate to Phoebe — the handoff carries it aboard.
  h.player.pos.x = pod.pos.x + 30;
  h.player.pos.z = pod.pos.z;
  h.state.world.currentSectorId = 'sector_phoebe_echo';
  tick(h.inst, h.state, 0.2);
  assert.ok(Math.hypot(pod.pos.x - h.player.pos.x, pod.pos.z - h.player.pos.z) <= 100,
    'the pod crosses the gate with the player');
  tick(h.inst, h.state, 0.3);
  assert.equal(h.bus.find(PL14_BELL_EVENT).length, 1, 'the bell rings by itself');
  assert.ok(h.bus.find('audio:cue').some((e) => e.payload.id === 'world.toll'), 'bell routes through live audio:cue');
  assert.equal(h.bus.find('economy:grantCredits')[0].payload.amount, 2200);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'A bell rings by itself across Phoebe dock.'));
  assert.equal(h.bus.find(PL14_TILTED_DELIVERY_EVENT).length, 0, 'no dust on a clean carry');
  h.inst.destroy();
});

test('PL-14: one hard knock rattles it forever — Phoebe opens dust', () => {
  const h = boot(pl14DoNotTilt, { sectorId: 'sector_tethys_junction' });
  tick(h.inst, h.state, 0.2);
  const pod = h.state.entityList.find((e) => e.data && e.data.pl14DoNotTilt);
  h.bus.emit('physics:impact', { aId: 1, bId: pod.id, preSolveClosingSpeed: 34 });
  assert.equal(h.bus.find(PL14_TILTED_EVENT).length, 1, 'tilted once');
  assert.ok(h.bus.find('audio:cue').some((e) => e.payload.id === 'combat.impact.ceramic'), 'glass rattle routes through live audio:cue');
  assert.equal(pod.data.knockCount, 1);
  assert.ok(h.bus.find('toast').some((e) => /rattles loudly/.test(e.payload.text)));
  // Soft bumps do not count.
  h.bus.emit('physics:impact', { aId: 1, bId: pod.id, preSolveClosingSpeed: 10 });
  assert.equal(pod.data.knockCount, 1);
  // Deliver knocked: dust. Haul it aboard first — the gate handoff is physical.
  h.player.pos.x = pod.pos.x + 30;
  h.player.pos.z = pod.pos.z;
  h.state.world.currentSectorId = 'sector_phoebe_echo';
  tick(h.inst, h.state, 0.5);
  assert.equal(h.bus.find(PL14_BELL_EVENT).length, 0, 'no bell for a rattled pod');
  assert.equal(h.bus.find(PL14_TILTED_DELIVERY_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => /glass chimes, mostly dust/.test(e.payload.text)));
  assert.equal(h.bus.find('economy:grantCredits').length, 0, 'dust pays nothing');
  h.inst.destroy();
});

test('PL-14: a live whip impact knocks the pod; another hull\'s whip does not', () => {
  const h = boot(pl14DoNotTilt, { sectorId: 'sector_tethys_junction' });
  tick(h.inst, h.state, 0.2);
  const pod = h.state.entityList.find((e) => e.data && e.data.pl14DoNotTilt);
  assert.ok(pod, 'the pod is real');
  // Someone else's whip: the pod is untouched.
  h.bus.emit('tether:whipImpact', { sourceId: 999, targetId: 999, victimId: pod.id, relSpeed: 60, rating: 'solid' });
  assert.equal(pod.data.knockCount | 0, 0);
  assert.equal(h.bus.find(PL14_TILTED_EVENT).length, 0);
  // The player's own whip, in the live record shape (sourceId, targetId, victimId, relSpeed).
  h.bus.emit('tether:whipImpact', { sourceId: h.state.playerId, targetId: pod.id, victimId: 999, relSpeed: 60, rating: 'solid' });
  assert.equal(h.bus.find(PL14_TILTED_EVENT).length, 1, 'tilted by the whip');
  assert.equal(pod.data.knockCount, 1);
  assert.equal(h.bus.find(PL14_TILTED_EVENT)[0].payload.source, 'tether:whipImpact');
  h.inst.destroy();
});

// ─── PL-16 ───
test('PL-16: all five town marks found in order, then Kessler speaks once', () => {
  const h = boot(pl16TwelvePointFour, { sectorId: 'sector_helios_prime' });
  const sectors = Object.keys(PL16_MARKS);
  assert.equal(sectors.length, 5, 'five towns');
  for (const sectorId of sectors) {
    h.state.world.currentSectorId = sectorId;
    const pos = PL16_MARKS[sectorId];
    h.player.pos.x = pos.x + 50;
    h.player.pos.z = pos.z;
    tick(h.inst, h.state, 0.2);
    const mark = h.state.entityList.find((e) => e.data && e.data.pl16Mark && Math.abs(e.pos.x - pos.x) < 1);
    assert.ok(mark, `plaque in ${sectorId}`);
  }
  const found = h.bus.find(PL16_FOUND_EVENT);
  assert.equal(found.length, 5, 'all five recorded');
  assert.equal(found[4].payload.count, 5);
  assert.deepEqual(Object.keys(h.state.world.pl16Found).sort(), sectors.sort());
  assert.ok(h.bus.find('toast').some((e) => /12\.4 \(5\/5\)/.test(e.payload.text)), 'the count speaks in the toast');
  assert.equal(h.bus.find(PL16_KESSLER_EVENT).length, 1, 'Kessler delivers his one line');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === "Kessler: '12.4 was the keel draft before they raised the line.'"));
  // Never twice.
  h.bus.emit('dock:docked', {});
  assert.equal(h.bus.find(PL16_KESSLER_EVENT).length, 1);
  h.inst.destroy();
});

test('PL-16: partial finds name the count honestly', () => {
  const h = boot(pl16TwelvePointFour, { sectorId: 'sector_ceres_belt' });
  const pos = PL16_MARKS.sector_ceres_belt;
  h.player.pos.x = pos.x; h.player.pos.z = pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL16_FOUND_EVENT).length, 1);
  assert.equal(h.bus.find(PL16_KESSLER_EVENT).length, 0, 'Kessler waits for all five');
  h.inst.destroy();
});

// ─── PL-17 ───
test('PL-17: match speed, it paces; finish ahead and it flashes once, silent forever', () => {
  const h = boot(pl17OldRacer, { sectorId: 'sector_tethys_junction' });
  tick(h.inst, h.state, 0.2);
  const racer = h.state.entityList.find((e) => e.data && e.data.pl17OldRacer);
  assert.ok(racer, 'the unmarked light cruises the bypass');
  // Player alongside at matching speed.
  h.player.pos.x = racer.pos.x + 30;
  h.player.pos.z = racer.pos.z + 10;
  h.player.vel.x = racer.vel.x;
  tick(h.inst, h.state, 2.4);
  assert.equal(h.bus.find(PL17_PACING_EVENT).length, 1, 'it locks in and paces');
  // Player pulls ahead across the finish.
  h.player.vel.x = 160;
  racer.pos.x = PL17T.laneEnd.x - 40;
  h.player.pos.x = PL17T.laneEnd.x + 2;
  racer.pos.x = h.player.pos.x - 30;
  tick(h.inst, h.state, 0.1);
  assert.equal(h.bus.find(PL17_BEATEN_EVENT).length, 1, 'beaten');
  assert.equal(h.state.world.pl17Beaten, true);
  assert.equal(racer.data.lampsFlashing, true, 'farewell lamp flag set for shipEffectPools');
  assert.ok(racer.data.lampFlashUntil > h.state.simTime, 'farewell lamp window active');
  assert.ok(h.bus.find('presentation:vfxCue').some((e) => e.payload.id === 'plants.pl17.lampFlash' && e.payload.lights > 0), 'the lamp flash on live presentation:vfxCue');
  assert.equal(h.bus.find('comms:popup').length, 0, 'not one word on the radio — the silence is the plant');
  assert.equal(h.bus.find('toast').length, 0, 'not even a toast');
  h.inst.destroy();
});

// ─── PL-18 ───
test('PL-18: thirty patient seconds bring Benny, his exact line, and the Helios ride', () => {
  const entered = [];
  const registryGet = (name) => (name === 'world' ? { enterSector: (id) => entered.push(id) } : null);
  const h = boot(pl18LostStop, { sectorId: 'sector_triton_wake', registryGet });
  tick(h.inst, h.state, 0.2);
  const shelter = h.state.entityList.find((e) => e.data && e.data.pl18BusShelter);
  assert.ok(shelter, 'the bus shelter floats in Triton Wake');
  assert.deepEqual({ x: shelter.pos.x, z: shelter.pos.z }, { x: PL18T.shelterPos.x, z: PL18T.shelterPos.z });
  // Park beside it. 20 s is not enough.
  h.player.pos.x = shelter.pos.x + 40;
  h.player.pos.z = shelter.pos.z;
  h.player.vel.x = 0; h.player.vel.z = 0;
  tick(h.inst, h.state, 20);
  assert.equal(h.bus.find(PL18_BENNY_EVENT).length, 0, 'the wait is real');
  tick(h.inst, h.state, 11);
  assert.equal(h.bus.find(PL18_BENNY_EVENT).length, 1, 'Benny arrives at thirty seconds');
  const benny = h.state.entityList.find((e) => e.data && e.data.pl18BennyBus);
  assert.ok(benny, 'the bus is a real hull beside the shelter');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === "This isn't on my route."), 'the exact authored line');
  // Board inside the window: the ride fires through the world system seam.
  h.player.pos.x = benny.pos.x + 40;
  h.player.pos.z = benny.pos.z;
  tick(h.inst, h.state, 0.3);
  assert.equal(h.bus.find(PL18_DEPARTED_EVENT).length, 1, 'departed');
  assert.deepEqual(entered, ['sector_helios_prime'], 'carried straight to Helios Prime');
  h.inst.destroy();
});

test('PL-18: moving too fast resets the wait', () => {
  const h = boot(pl18LostStop, { sectorId: 'sector_triton_wake' });
  tick(h.inst, h.state, 0.2);
  const shelter = h.state.entityList.find((e) => e.data && e.data.pl18BusShelter);
  h.player.pos.x = shelter.pos.x + 40;
  h.player.pos.z = shelter.pos.z;
  h.player.vel.x = 60; // powering past, not waiting
  tick(h.inst, h.state, 35);
  assert.equal(h.bus.find(PL18_BENNY_EVENT).length, 0);
  h.inst.destroy();
});

// ─── PL-19 + PL-135 ───
test('PL-19: both bells inside 5 s light the hidden mouth and its cache pays once', () => {
  const h = boot(pl19BellsTwin, { sectorId: 'sector_ceres_belt' });
  tick(h.inst, h.state, 0.2);
  const twin = h.state.entityList.find((e) => e.data && e.data.pl19TwinBell);
  assert.ok(twin, 'the twin bell hangs in the service mouth');
  // Strike the twin.
  h.bus.emit('physics:impact', { aId: 1, bId: twin.id, preSolveClosingSpeed: 30 });
  assert.equal(h.bus.find(PL19_RUNG_EVENT).length, 1, 'the twin rings');
  assert.ok(h.bus.find('audio:cue').some((e) => e.payload.id === 'world.toll'), 'twin ring routes through audio:cue');
  // Main bell rings 3 s later — inside the window.
  tick(h.inst, h.state, 3);
  h.bus.emit('plants:pl245:ring', {});
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL19_LIT_EVENT).length, 1, 'the hidden mouth lights');
  assert.equal(h.state.world.pl19HiddenMouthLit, true);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === "A hidden service mouth's lamp blinks on."));
  // The cache is real and pays once.
  tick(h.inst, h.state, 0.2);
  const cache = h.state.entityList.find((e) => e.data && e.data.pl19HiddenCache);
  assert.ok(cache, 'rich salvage inside the lit mouth');
  h.player.pos.x = cache.pos.x + 30;
  h.player.pos.z = cache.pos.z;
  tick(h.inst, h.state, 0.2);
  const grants = h.bus.find('economy:grantCredits');
  assert.equal(grants.length, 1);
  assert.equal(grants[0].payload.amount, 2000);
  assert.equal(h.state.story.flags.plants19Done, true);
  h.inst.destroy();
});

test('PL-19: rings wider than 5 s apart light nothing', () => {
  const h = boot(pl19BellsTwin, { sectorId: 'sector_ceres_belt' });
  tick(h.inst, h.state, 0.2);
  const twin = h.state.entityList.find((e) => e.data && e.data.pl19TwinBell);
  h.bus.emit('physics:impact', { aId: 1, bId: twin.id, preSolveClosingSpeed: 30 });
  tick(h.inst, h.state, 6);
  h.bus.emit('plants:pl245:ring', {});
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL19_LIT_EVENT).length, 0, 'the window is honest');
  h.inst.destroy();
});

test('PL-135: an extreme strike cracks the bell and Static has the line ready', async () => {
  const h = boot(pl19BellsTwin, { sectorId: 'sector_ceres_belt' });
  tick(h.inst, h.state, 0.2);
  const twin = h.state.entityList.find((e) => e.data && e.data.pl19TwinBell);
  h.bus.emit('physics:impact', { aId: 1, bId: twin.id, preSolveClosingSpeed: 95 });
  const cracked = h.bus.find(PL135_CRACKED_EVENT);
  assert.equal(cracked.length, 1, 'the bell cracks at 90+ WU/s');
  assert.equal(twin.data.bellCracked, true);
  // Once only.
  h.bus.emit('physics:impact', { aId: 1, bId: twin.id, preSolveClosingSpeed: 120 });
  assert.equal(h.bus.find(PL135_CRACKED_EVENT).length, 1);
  // The radio seam: same authored eventKey, exact line already in the band flavor table.
  assert.deepEqual(deriveBandEventKeys('plants:pl135:bellCracked', {}), ['player.cracked_ceres_bell']);
  const flavor = (await import('node:fs')).readFileSync(
    new URL('../src/data/flavor/040-band.js', import.meta.url), 'utf8');
  assert.ok(flavor.includes('player.cracked_ceres_bell'), 'eventKey authored');
  assert.ok(flavor.includes("Bell sounds different. Nobody's saying who."), 'exact PL-135 line');
  // A soft strike never cracks.
  const h2 = boot(pl19BellsTwin, { sectorId: 'sector_ceres_belt' });
  tick(h2.inst, h2.state, 0.2);
  const twin2 = h2.state.entityList.find((e) => e.data && e.data.pl19TwinBell);
  h2.bus.emit('physics:impact', { aId: 1, bId: twin2.id, preSolveClosingSpeed: 40 });
  assert.equal(h2.bus.find(PL135_CRACKED_EVENT).length, 0, 'rings, but does not crack');
  assert.equal(h2.bus.find(PL19_RUNG_EVENT).length, 1);
  h2.inst.destroy();
  h.inst.destroy();
});

test('PL-19 + PL-135: striking the live pl245 main bell rings the pair and cracks the main bell itself', () => {
  const h = boot(pl19BellsTwin, { sectorId: 'sector_ceres_belt' });
  tick(h.inst, h.state, 0.2);
  const twin = h.state.entityList.find((e) => e.data && e.data.pl19TwinBell);
  const mainBell = h.helpers.spawnEntity({
    type: 'beacon', pos: { x: 100, z: 100 }, vel: { x: 0, z: 0 },
    data: { plantsPl245Bell: true },
  });
  h.bus.emit('physics:impact', { aId: 1, bId: twin.id, preSolveClosingSpeed: 30 });
  tick(h.inst, h.state, 2);
  // Main bell in bId, player in aId: rings the pair AND cracks mainBell (never the player).
  h.bus.emit('physics:impact', { aId: 1, bId: mainBell.id, preSolveClosingSpeed: 95 });
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL19_LIT_EVENT).length, 1, 'physical impact on plantsPl245Bell completes the dual ring');
  const cracked = h.bus.find(PL135_CRACKED_EVENT);
  assert.equal(cracked.length, 1, 'main bell cracks at 90+ WU/s');
  assert.equal(cracked[0].payload.bellId, mainBell.id, 'cracked event names the main bell, not the player');
  assert.equal(mainBell.data.bellCracked, true, 'main bell carries bellCracked');
  assert.equal(h.player.data.bellCracked, undefined, 'player is untouched');
  h.inst.destroy();
});

// ─── PL-20 ───
test('PL-20: marks inspect, a job with Juno relabels them all, and the third site can be yours', () => {
  const h = boot(pl20JC, { sectorId: 'sector_ceres_belt' });
  const pos = PL20_MARKS.sector_ceres_belt;
  h.player.pos.x = pos.x + 40;
  h.player.pos.z = pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL20_SEEN_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Scorch mark on the rock: J.C.'));
  const mark = h.state.entityList.find((e) => e.data && e.data.pl20JCMark);
  assert.equal(mark.data.scanLabel, 'J.C.');
  // A job completed alongside Juno relabels every mark.
  h.bus.emit('mission:completed', { partnerName: 'Juno Castellane' });
  assert.equal(h.state.world.junoJobTogether, true);
  assert.equal(h.bus.find(PL20_UPDATED_EVENT).length, 1);
  assert.equal(mark.data.scanLabel, 'J.C. + you');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'The scorch mark reads: J.C. + you.'));
  // A job with anybody else does nothing.
  const h2 = boot(pl20JC, { sectorId: 'sector_ceres_belt' });
  h2.bus.emit('mission:completed', { partnerName: 'Kessler' });
  assert.equal(h2.state.world.junoJobTogether, undefined);
  assert.equal(h2.bus.find(PL20_UPDATED_EVENT).length, 0);
  h2.inst.destroy();
  h.inst.destroy();
});

for (const [name, plant, marks, flag] of [
  ['PL-16', pl16TwelvePointFour, PL16_MARKS, 'pl16Mark'],
  ['PL-20', pl20JC, PL20_MARKS, 'pl20JCMark'],
]) {
  test(`${name}: a mark dropped with its sector comes back even when its id now names a stranger`, () => {
    const h = boot(plant, { sectorId: 'sector_ceres_belt' });
    const pos = marks.sector_ceres_belt;
    h.player.pos.x = pos.x + 4000;
    h.player.pos.z = pos.z;
    tick(h.inst, h.state, 0.2);
    const old = h.state.entityList.find((e) => e.data[flag]);
    // Leaving the sector drops the mark and frees its id; a new ship is handed that number.
    h.state.entityList.splice(h.state.entityList.indexOf(old), 1);
    const stranger = h.helpers.spawnEntity({ id: old.id, type: 'ship', pos: { x: pos.x + 4000, z: pos.z }, data: { scanLabel: 'Hauler' } });
    tick(h.inst, h.state, 0.2);
    const back = h.state.entityList.filter((e) => e.data[flag]);
    assert.equal(back.length, 1, 'the mark is on its rock again, once');
    assert.equal(h.bus.find('toast').length, 0, 'flying beside the stranger is not finding the mark');
    h.bus.emit('mission:completed', { partnerName: 'Juno Castellane' });
    assert.equal(stranger.data.scanLabel, 'Hauler', 'the stranger keeps its own label');
    h.inst.destroy();
  });
}

test('PL-20: reach the third site before Juno and the tag is yours', () => {
  const h = boot(pl20JC, { sectorId: 'sector_io_reach' });
  const pos = PL20_MARKS.sector_io_reach;
  h.player.pos.x = pos.x;
  h.player.pos.z = pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL20_FIRST_EVENT).length, 1, 'got there first');
  assert.equal(h.state.world.pl20GotThereFirst, true);
  // If Juno already reached it, the tag is gone.
  const h2 = boot(pl20JC, { sectorId: 'sector_io_reach' });
  h2.state.world.junoReachedThird = true;
  h2.player.pos.x = pos.x;
  h2.player.pos.z = pos.z;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL20_FIRST_EVENT).length, 0);
  h2.inst.destroy();
  h.inst.destroy();
});

test('PL-181: Continue keeps a hot pod in transit and quenches it exactly once', (t) => {
  const { sim, state, save } = checkpointFlight(t, [pl181HotCargo]);
  state.world.currentSectorId = 'sector_vesta_forge';
  const plant = sim.registry.get(pl181HotCargo.name);
  const forge = () => sim.spawn({
    type: 'station', pos: { x: 0, z: 0 }, radius: 60, mass: 1e6,
    data: { stationId: 'station_forge', dockRadius: 72 },
  });
  forge();
  const pod = spawnJettisonedCargoPod(state, {
    commodityId: 'ore', amount: 3, unitMass: 1, ownerId: state.playerId,
    pos: { x: FURNACE_INTAKE.mouth.x + 130, z: FURNACE_INTAKE.mouth.z },
  }, { spawnEntity: spec => sim.spawn(spec) });
  const heated = [], quenched = [];
  sim.bus.on(PL_181_HEATED_EVENT, e => heated.push(e.entityId));
  sim.bus.on(PL_181_QUENCHED_EVENT, e => quenched.push(e.entityId));
  plant.update(1, state);
  assert.deepEqual(heated, [pod.id]);
  pod.pos.x += 150;
  const reload = () => {
    save._restore(JSON.parse(JSON.stringify(save.serializeData())), 'crossing');
    const pods = state.entityList.filter(e => e.alive && e.data?.jettisonedCargo);
    assert.equal(pods.length, 1, 'one jettisoned pod returns');
    assert.equal(pods[0].data.amount, 3);
    return pods[0];
  };
  const restored = reload();
  assert.equal(restored.data.plantsPl181Hot, true);
  const station = state.entityList.find(e => e.alive && e.data?.stationId === 'station_forge') || forge();
  Object.assign(restored.pos, coolantPointFor(station));
  plant.update(1, state);
  assert.deepEqual(quenched, [restored.id]);
  const delivered = reload();
  assert.equal(delivered.data.plantsPl181Quenched, true);
  Object.assign(delivered.pos, { x: FURNACE_INTAKE.mouth.x + 130, z: FURNACE_INTAKE.mouth.z });
  plant.update(1, state);
  assert.equal(heated.length, 1, 'a quenched pod cannot earn another crossing');
  assert.equal(quenched.length, 1);
});

// A small roadside scene steers its ship every turn. While the pilot has that ship on the Line, or
// his throw still carries it, the scene must leave its velocity alone, and take it up again after.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { bindPlants } from '../src/runtime/plantRuntime.js';
import { SECTORS } from '../src/data/sectors.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { pl22SlipwayKids, PL22_TUNING } from '../src/systems/plants/pl22SlipwayKids.js';
import { pl26SleepingTug, PL26_TUNING } from '../src/systems/plants/pl26SleepingTug.js';
import { createPl106PartsSled } from '../src/systems/plants/pl106PartsSled.js';
import { createPl107EmptySlot } from '../src/systems/plants/pl107EmptySlot.js';
import { createPl128TheSurge } from '../src/systems/plants/pl128TheSurge.js';
import { createPl146FirstCaller, FIRST_CALLER_TUNING } from '../src/systems/plants/pl146FirstCaller.js';
import { createPl148TheCount } from '../src/systems/plants/pl148TheCount.js';
import { pl173HesperLight, HESPER_LIGHT_TUNING } from '../src/systems/plants/pl173HesperLight.js';
import { createPl175First, FIRST_RACE_TUNING, circuitFor } from '../src/systems/plants/pl175First.js';
import { createPl200TwoTaps, TWO_TAPS_TUNING, offShiftAt } from '../src/systems/plants/pl200TwoTaps.js';
import { createPl203TheTour, THE_TOUR_TUNING } from '../src/systems/plants/pl203TheTour.js';
import { createPl233TheFreshMark, FRESH_MARK_TUNING, inNightBand } from '../src/systems/plants/pl233TheFreshMark.js';
import { createPl246WallTime, WALL_TIME_TUNING, plumePhaseAt } from '../src/systems/plants/pl246WallTime.js';
import { createFarePool, FARE_POOL_TUNING } from '../src/systems/plants/farePool.js';
import { pipsCountsPlant, PIPS_TUNING } from '../src/systems/plants/pipsCounts.js';
import { jobFiveMinutesLate, J13_LATE_TUNING } from '../src/systems/plants/jobFiveMinutesLate.js';
import { theBrightOnePlant, BRIGHT_ONE_TUNING, towPassing } from '../src/systems/plants/theBrightOne.js';
import { createCoveredWindow, COVERED_WINDOW_TUNING, nightAt } from '../src/systems/plants/coveredWindow.js';
import { createGoodWord, GOOD_WORD_TUNING } from '../src/systems/plants/goodWord.js';
import { createWalkingLunch, WALKING_LUNCH_TUNING } from '../src/systems/plants/walkingLunch.js';
import { createKidMechanic, KID_MECHANIC_TUNING } from '../src/systems/plants/kidMechanic.js';
import { createPl204TheHook, THE_HOOK_TUNING } from '../src/systems/plants/pl204TheHook.js';
import { createPl232TheValidInstruction, VALID_INSTRUCTION_TUNING } from '../src/systems/plants/pl232TheValidInstruction.js';
import { pl237HonkAtHeat, HONK_AT_HEAT_TUNING } from '../src/systems/plants/pl237HonkAtHeat.js';
import { pl238SeeHim, SEE_HIM_TUNING } from '../src/systems/plants/pl238SeeHim.js';

const TICK = 1 / 60;
const HELIOS = 'sector_helios_prime';
const DRIFT = { x: 3, z: -4 };

function stage(make, { sectorId, stationId = null, at = null, simTime = 100 }) {
  const plant = typeof make === 'function' ? make() : make;
  const plants = bindPlants([plant]);
  const sim = createSimulation({ seed: 4242, systems: [plants] });
  const door = sim.registry.get('plants');
  const { state } = sim;
  Object.assign(state, { mode: 'flight', run: { kind: 'adventure' }, simTime });
  state.world.currentSectorId = sectorId;
  const sector = SECTORS.find((s) => s.id === sectorId);
  let anchor = at;
  if (stationId) {
    const record = sector.stations.find((s) => s.id === stationId);
    anchor = sectorLocalToGlobalForSector(record.pos, sectorId);
    sim.spawn({ type: 'station', pos: { ...anchor }, radius: 40, mass: 1e7,
      data: { stationId, dockRadius: record.dockRadius || 80 } });
  }
  const pilot = sim.spawn({ type: 'ship', isPlayer: true, team: 0, radius: 9, mass: 60, hull: 100, hullMax: 100,
    pos: { x: anchor.x + 60, z: anchor.z + 90 }, vel: { x: 0, z: 0 }, data: {} });
  state.playerId = pilot.id;
  sim.bus.emit('sector:enter', { sectorId, sector });
  return { sim, state, pilot, plant, anchor,
    close: () => { door.destroy(); sim.dispose(); },
    find: (mark) => state.entityList.find((e) => e.alive !== false && (e.data?.[mark] || e.data?.storyPropKind === mark)),
    run: (seconds) => { for (let i = 0; i < Math.round(seconds * 60); i += 1) sim.step(TICK); } };
}

const NIGHT = 185;
// The Plume's own clock, a few seconds inside the wait against the Plate.
const parkTime = () => {
  for (let at = 0; at < 1000; at += 0.5) if (plumePhaseAt(at, WALL_TIME_TUNING).shouldPark) return at;
  throw new Error('the lane never parks');
};

const SCENES = [
  { name: 'PL-22 a Slipway kid', make: pl22SlipwayKids, mark: 'pl22Kid', where: { sectorId: HELIOS, at: PL22_TUNING.anchor } },
  { name: 'PL-26 the woken tug', make: pl26SleepingTug, mark: 'pl26SleepingTug', where: { sectorId: PL26_TUNING.sectorId, at: PL26_TUNING.anchor },
    ready: (h) => { h.run(0.5); h.plant._scene.awake = true; } },
  { name: 'PL-106 the parts sled', make: createPl106PartsSled, mark: 'plantsPl106Sled', where: { sectorId: 'sector_sker_haven', stationId: 'station_sker' } },
  { name: 'PL-107 barge nine', make: createPl107EmptySlot, mark: 'plantsPl107Barge', where: { sectorId: 'sector_ceres_belt', stationId: 'station_ceres' } },
  { name: 'PL-128 a hull in the surge', make: createPl128TheSurge, mark: (h) => h.state.entities.get(h.plant._surge.moverIds[0]), where: { sectorId: HELIOS, stationId: 'station_helios' },
    ready: (h) => { h.run(0.2); h.plant._startSurge(h.plant._station(h.state), h.state.simTime); } },
  { name: 'PL-146 the hauler you never hired', make: createPl146FirstCaller, mark: 'plantsPl146Visitor', where: { sectorId: HELIOS, at: { x: 3000, z: 0 } },
    ready: (h) => { h.plant._claim = { ...h.anchor }; h.plant._spawnVisitor(h.state.simTime); } },
  { name: 'PL-148 the counting skiff', make: createPl148TheCount, mark: 'plantsPl148Skiff', where: { sectorId: HELIOS, at: { x: 3000, z: 0 } },
    ready: (h) => { h.plant._pendingWarning = { bodyId: null, ...h.anchor }; h.plant._launch(); } },
  { name: 'PL-173 the looker', make: pl173HesperLight, mark: 'pl173Looker', where: { sectorId: HESPER_LIGHT_TUNING.sectorId, stationId: HESPER_LIGHT_TUNING.stationId },
    ready: (h) => { h.run(0.5); h.plant._spawnLooker(h.state, h.state.entities.get(h.plant._lampId).pos, h.state.simTime); } },
  { name: 'PL-175 J.C.', make: createPl175First, mark: 'plantsPl175Juno', where: { sectorId: FIRST_RACE_TUNING.sectorId, at: circuitFor(FIRST_RACE_TUNING.sectorId)[0] } },
  { name: 'PL-200 Moreau', make: createPl200TwoTaps, mark: 'plantsPl200Moreau', where: { sectorId: TWO_TAPS_TUNING.sectorId, stationId: TWO_TAPS_TUNING.stationId, simTime: NIGHT } },
  { name: 'PL-203 the tender', make: createPl203TheTour, mark: 'plantsPl203Tender', where: { sectorId: THE_TOUR_TUNING.sectorId, stationId: THE_TOUR_TUNING.stationId } },
  { name: 'PL-233 the knocker', make: createPl233TheFreshMark, mark: 'plantsPl233Knocker', where: { sectorId: FRESH_MARK_TUNING.sectorId, stationId: FRESH_MARK_TUNING.stationId, simTime: NIGHT } },
  { name: 'PL-246 a hull in Wall Time', make: createPl246WallTime, mark: 'plantsPl246Parker', where: { sectorId: WALL_TIME_TUNING.sectorId, stationId: WALL_TIME_TUNING.stationId, simTime: parkTime() } },
  { name: 'the fare pool tug', make: createFarePool, mark: 'plantsPl285Tug', where: { sectorId: FARE_POOL_TUNING.sectorId, stationId: FARE_POOL_TUNING.stationId },
    ready: (h) => {
      h.state.story = { ...h.state.story, flags: { ...h.state.story?.flags, plantsPl285Covered: true } };
      h.sim.bus.emit('save:loaded', {});
      Object.assign(h.pilot.pos, { x: h.anchor.x + 900, z: h.anchor.z });
      h.pilot.hull = 5;
      h.run(1.2);
    } },
  { name: 'Pip', make: pipsCountsPlant, mark: 'pips_pacer', where: { sectorId: PIPS_TUNING.sectorId, stationId: PIPS_TUNING.stationId } },
  { name: "Late Benny's stalled bus", make: jobFiveMinutesLate, mark: 'jobBus', where: { sectorId: J13_LATE_TUNING.sector, at: J13_LATE_TUNING.anchor } },
];

const HANDS = {
  'on the Line': (h, ship) => {
    const lines = ((h.state.combat ||= {}).attachments ||= { byId: {} }).byId;
    lines.test = { id: 'test', ownerId: h.pilot.id, targetId: ship.id };
    return () => { delete lines.test; };
  },
  'thrown by the pilot': (h, ship) => {
    ship.data.thrownByPlayerUntil = h.state.simTime + 60;
    return () => { delete ship.data.thrownByPlayerUntil; };
  },
};

for (const scene of SCENES) {
  test(`${scene.name} is not steered out of the pilot's hands, and goes back to its own course`, () => {
    for (const [how, take] of Object.entries(HANDS)) {
      const h = stage(scene.make, scene.where);
      if (scene.ready) scene.ready(h); else h.run(1.2);
      const ship = typeof scene.mark === 'function' ? scene.mark(h) : h.find(scene.mark);
      assert.ok(ship, 'the scene is running');
      ship._physicsPartition = 0; // out of the solver's hands: the velocity a scene asks for is the one it gets
      const letGo = take(h, ship);
      Object.assign(ship.vel, DRIFT);
      h.run(5); // the walkers may be standing at a stop
      assert.equal(ship.alive, true, `${how}: still there`);
      assert.deepEqual({ x: ship.vel.x, z: ship.vel.z }, DRIFT, `${how}: it keeps its own momentum`);
      letGo();
      h.run(5);
      assert.ok(Math.hypot(ship.vel.x - DRIFT.x, ship.vel.z - DRIFT.z) > 0.5, `${how}: let go, the scene has it again`);
      assert.ok(Math.hypot(ship.vel.x, ship.vel.z) < 700, `${how}: and it does not blink home`);
      h.close();
    }
  });
}

// A scene whose time is up takes its ship away. Off the pilot's Line it may not: the ship waits, and
// leaves (or takes up its work) once he lets go.
const skipTo = (h, over) => { while (!over(h.state.simTime)) h.state.simTime += 1; };
const sceneNamed = (name) => SCENES.find((scene) => scene.name.startsWith(name));
const ENDINGS = [
  { name: 'PL-106 the parts sled', stays: true,
    ready: (h) => { h.run(1.2); h.plant._shadow = { until: h.state.simTime + 2 }; }, over: () => {} },
  { name: 'PL-128 a hull in the surge', over: (h) => { h.plant._surge.until = h.state.simTime; } },
  { name: 'PL-128 a harbour tug', scene: 'PL-128', mark: (h) => h.state.entities.get(h.plant._box.tugIds[0]),
    ready: (h) => { h.run(0.2); h.plant._startBox(h.plant._station(h.state), h.state.simTime); },
    over: (h) => { h.plant._box.until = h.state.simTime; } },
  { name: 'PL-146 the hauler', over: (h) => { h.state.simTime += FIRST_CALLER_TUNING.visitCircuitS + 1; } },
  { name: 'PL-200 Moreau', over: (h) => skipTo(h, (at) => !offShiftAt(at)) },
  { name: 'PL-233 the knocker', over: (h) => skipTo(h, (at) => !inNightBand(at)) },
  { name: 'a hull in the valid string', make: createPl232TheValidInstruction, mark: 'plantsPl232Mover',
    where: { sectorId: VALID_INSTRUCTION_TUNING.sectorId, stationId: VALID_INSTRUCTION_TUNING.stationId },
    over: (h) => { h.state.simTime += VALID_INSTRUCTION_TUNING.shiftLengthS; } },
  { name: 'the funeral tow', make: theBrightOnePlant, mark: 'funeral_tow',
    where: { sectorId: BRIGHT_ONE_TUNING.sectorId, stationId: BRIGHT_ONE_TUNING.stationId, simTime: BRIGHT_ONE_TUNING.towPeriodS },
    over: (h) => skipTo(h, (at) => !towPassing(at)) },
  { name: 'the plate in the covered window', make: createCoveredWindow, mark: (h) => h.plate,
    where: { sectorId: COVERED_WINDOW_TUNING.sectorId, stationId: COVERED_WINDOW_TUNING.stationId, simTime: NIGHT + 10 },
    ready: (h) => {
      h.run(1.2);
      h.plate = h.sim.spawn({ type: 'payload', pos: { ...h.anchor }, radius: 2, mass: 3, data: {} });
      h.plant._plateId = h.plate.id;
    },
    over: (h) => skipTo(h, (at) => !nightAt(at)) },
  { name: 'the fare pool tug', over: (h, ship) => { Object.assign(h.pilot.pos, { x: ship.pos.x + 12, z: ship.pos.z }); } },
];

for (const end of ENDINGS) {
  test(`${end.name} does not vanish off the pilot's Line when its scene is over`, () => {
    const scene = end.make ? end : sceneNamed(end.scene || end.name);
    for (const [how, take] of Object.entries(HANDS)) {
      const h = stage(scene.make, scene.where);
      const ready = end.ready || scene.ready;
      if (ready) ready(h); else h.run(1.2);
      const mark = end.mark || scene.mark;
      const ship = typeof mark === 'function' ? mark(h) : h.find(mark);
      const letGo = take(h, ship);
      h.run(0.5);
      end.over(h, ship);
      if (ship.data.thrownByPlayerUntil) ship.data.thrownByPlayerUntil = h.state.simTime + 60;
      h.run(3);
      assert.equal(h.state.entities.get(ship.id), ship, `${how}: it is still there`);
      assert.equal(ship.alive, true, `${how}: alive`);
      letGo();
      h.run(3);
      assert.equal(h.state.entities.get(ship.id) === ship && ship.alive, end.stays === true, `${how}: let go, the scene ends`);
      h.close();
    }
  });
}

// These ride a path drawn against the clock, and used to jump back onto it from anywhere past 60 WU.
const at = (tuning, simTime = 100) => ({ sectorId: tuning.sectorId, stationId: tuning.stationId, simTime });
const PATHS = [
  { name: 'the hauler on the good word line', make: createGoodWord, mark: 'plantsPl290Hauler', where: at(GOOD_WORD_TUNING) },
  { name: 'the lunch vendor', make: createWalkingLunch, mark: 'plantsPl278Vendor', where: at(WALKING_LUNCH_TUNING) },
  { name: 'the kid at the fence', make: createKidMechanic, mark: 'plantsPl276Kid', where: at(KID_MECHANIC_TUNING) },
  { name: 'a pilot on the hook', make: createPl204TheHook, mark: 'plantsPl204Pilot', where: at(THE_HOOK_TUNING) },
  { name: 'a hull in the valid string', make: createPl232TheValidInstruction, mark: 'plantsPl232Mover', where: at(VALID_INSTRUCTION_TUNING) },
  { name: 'the claim hauler', make: pl237HonkAtHeat, mark: 'pl237Hauler', where: at(HONK_AT_HEAT_TUNING) },
  { name: 'Coldburn Rey', make: pl238SeeHim, mark: 'pl238Rey', where: at(SEE_HIM_TUNING) },
];

for (const scene of PATHS) {
  test(`${scene.name} is not snatched back onto its path from the pilot's hands`, () => {
    for (const [how, take] of Object.entries(HANDS)) {
      const h = stage(scene.make, scene.where);
      h.run(1.2);
      const ship = h.find(scene.mark);
      assert.ok(ship, 'the scene is running');
      ship._physicsPartition = 0;
      const letGo = take(h, ship);
      ship.pos.x += 200;
      Object.assign(ship.vel, DRIFT);
      const held = { x: ship.pos.x, z: ship.pos.z };
      h.run(3);
      assert.ok(Math.hypot(ship.pos.x - held.x, ship.pos.z - held.z) < 30, `${how}: it goes where the pilot takes it`);
      letGo();
      let jump = 0;
      for (let i = 0; i < 60; i += 1) {
        const before = { x: ship.pos.x, z: ship.pos.z };
        h.run(1 / 6);
        jump = Math.max(jump, Math.hypot(ship.pos.x - before.x, ship.pos.z - before.z));
      }
      assert.ok(jump < 40, `${how}: let go, it flies back and does not blink (${jump.toFixed(0)} WU in one turn)`);
      assert.ok(Math.hypot(ship.pos.x - held.x, ship.pos.z - held.z) > 60, `${how}: and it does go back`);
      h.close();
    }
  });
}

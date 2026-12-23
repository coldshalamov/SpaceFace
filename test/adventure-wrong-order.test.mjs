// Adventure's first five minutes for a pilot who does things in the wrong order: docks before roping
// the rock, presses F with a hauler in the way, ropes the hauler on purpose, flies off instead.
import { emitGalaxyMapPrimaryAction, resolveGalaxyMapPrimaryAction } from '../src/ui/chart/chartScreen.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { openingQuiet } from '../src/onboarding/openingQuiet.js';
import { PRACTICE_GOAL_LEASH_WU } from '../src/onboarding/rescueOpening.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { ATTACHMENT_DEFS } from '../src/data/combatDefs.js';
import { missionDockAttention } from '../src/ui/station/missionDockAttention.js';
import { heldOpeningJob } from '../src/ui/station/stationMissionModel.js';
import { createContractsScreen } from '../src/ui/station/screens/contracts.js';
import { createBus } from '../src/core/eventBus.js';
import { createUiInput } from '../src/ui/input.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { fittingsFromDefaultModules } from '../src/systems/ships.js';
import { openingFlight } from './helpers/opening-flight.mjs';
import { installDom } from './helpers/mini-dom.mjs';

const HELIOS = 'station_helios';

function fly(t) {
  const h = openingFlight(t);
  const kit = NEW_GAME_STARTERS.find((row) => row.id === 'starter_hitch');
  h.state.player.activeShipIndex = 0;
  h.state.player.ownedShips = [{ defId: kit.shipId, fittings: fittingsFromDefaultModules(kit.shipId, kit.fittedModules) }];
  const rock = () => h.state.entities.get(h.ob.openingCast.rock);
  const hauler = (x, z) => h.sim.spawn({ type: 'ship', team: 2, mass: 60, radius: 14, hull: 100, hullMax: 100,
    pos: { x, z }, vel: { x: 0, z: 0 }, data: { defId: 'ship_mule' } });
  const def = ATTACHMENT_DEFS.find((row) => row.id === 'tether_standard');
  const kernel = { attachments: { listForEntity: () => [], get: () => null }, catalog: { attachments: new Map([[def.id, def]]) } };
  const line = Object.assign({}, tetherGameplay);
  line.init({ state: h.state, bus: createBus(), helpers: { isMasslineObstructed: () => false },
    registry: { get: () => ({ kernel }) } });
  // The body the live press would attach to with the cursor at `aim`.
  const press = (aim) => line._refreshAcquisitionPreview(h.pilot, def, h.state, 2, true, false, null,
    { x: aim.x, z: aim.z, active: true })?.selected?.targetId;
  return { ...h, rock, hauler, press };
}

test('F takes the marked rock when a passing hauler is nearer', (t) => {
  const h = fly(t);
  const rock = h.rock();
  const between = { x: h.pilot.pos.x + (rock.pos.x - h.pilot.pos.x) * .5, z: h.pilot.pos.z - 45 };
  const hauler = h.hauler(between.x, between.z);
  assert.equal(h.press({ x: hauler.pos.x + 24, z: hauler.pos.z }), rock.id, 'a cursor near the hauler still means the rock');
  assert.equal(h.press(hauler.pos), hauler.id, 'a cursor on the hauler means the hauler');
});

test('roping anything else also counts, and the goal never drifts out of reach', (t) => {
  const h = fly(t);
  const first = h.rock().id;
  h.pilot.pos = { x: h.pilot.pos.x + 1100, z: h.pilot.pos.z };
  for (let i = 0; i < 40; i++) h.tick();
  const rock = h.rock();
  assert.ok(rock?.alive);
  assert.ok(Math.hypot(rock.pos.x - h.pilot.pos.x, rock.pos.z - h.pilot.pos.z) <= PRACTICE_GOAL_LEASH_WU,
    'the rock is beside the pilot who left it');
  assert.equal(h.ob.beatDoneAt.rope, undefined, `${first} -> ${rock.id}`);
  const hauler = h.hauler(h.pilot.pos.x + 40, h.pilot.pos.z);
  h.state.combat = { ...(h.state.combat || {}), attachments: { byId: { line: { state: 'active', ownerId: h.pilot.id, targetId: hauler.id } } } };
  h.bus.emit('tether:latched', { ownerId: h.pilot.id, targetId: hauler.id });
  assert.ok(Number.isFinite(h.ob.beatDoneAt.rope));
});

test('docking before the rock: the board leads with the 47-A job, its key undocks, and the talk stays down', (t) => {
  const h = fly(t);
  h.state.ui = { ...(h.state.ui || {}), docked: true, dockedStationId: HELIOS };
  h.bus.emit('dock:docked', { stationId: HELIOS });
  h.tick();
  const board = h.jobs.ensureBoard(HELIOS);
  const job = heldOpeningJob(h.state);
  assert.ok(job, 'the job is in hand');
  assert.equal(board.openingGated, true);
  assert.deepEqual(board.slots.map((row) => row.source), ['starterJob'], 'the hull ticket hangs under it');
  assert.equal(missionDockAttention(h.state, HELIOS).focusMissionId, String(job.id));

  const dom = installDom();
  t.after(() => dom.restore());
  const screen = createContractsScreen({ state: h.state, bus: h.bus, station: { name: 'Helios Station' } });
  const panel = screen.el || screen.root || screen.panel || screen;
  screen.onShow({ state: h.state, attention: missionDockAttention(h.state, HELIOS) });
  const html = panel.innerHTML || panel.textContent;
  assert.match(html, /Fly to the sample/);
  assert.match(html, /47-A/);
  assert.doesNotMatch(html, /busier|another station|Swarm|Nothing under seal/);
  const tracked = [], left = [];
  h.bus.on('ui:trackMission', (p) => tracked.push(p.missionId));
  h.bus.on('dock:undocked', (p) => left.push(p.held));
  // This small sector has no rock field to hang the sample in, so it floats where a tow left it.
  job.params.sampleBodyPos = { x: 900, z: 300 };
  const courses = [];
  h.bus.on('ui:setCourse', (p) => courses.push(p));
  panel.querySelector('[data-fly]').click();
  assert.deepEqual([tracked, left], [[String(job.id)], [true]], 'a full hold does not stop the key');
  assert.deepEqual([courses[0].label, courses[0].pos], ['47-A sample', { x: 900, z: 300 }],
    'the ship flies itself to the sample');
  assert.equal(openingQuiet(h.state), true, 'nobody else talks until the job is handed in');
  h.state.missions.completedLog = [{ type: 'mining', count: 1, success: 1, fail: 0 }];
  assert.equal(openingQuiet(h.state), false, 'the hull ticket handed in first counts as the first job');
  h.state.missions.completedLog = [];
  h.state.world.currentSectorId = 'sector_ceres_belt';
  assert.equal(openingQuiet(h.state), false, 'a pilot who leaves home gets the whole world back');
});

test('one press of Fly to berth ends docked', (t) => {
  const dom = installDom();
  const bus = createBus();
  const pilot = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 5,
    hull: 100, hullMax: 100, data: { defId: 'ship_kestrel', weapons: [] } };
  const port = { id: 10, type: 'station', alive: true, name: 'Helios Station', radius: 90, pos: { x: 1400, z: 200 },
    data: { stationId: HELIOS } };
  const state = { mode: 'flight', playerId: 1, simTime: 10, tick: 600, player: {}, story: {},
    entities: new Map([[1, pilot], [10, port]]), entityList: [pilot, port], nav: { waypoint: null, autopilot: null },
    ui: {}, input: { actions: {}, pointerScreen: { active: false } }, world: { currentSectorId: 'sector_helios_prime' },
    missions: { active: [] }, settings: { ui: {}, controls: {}, gameplay: {}, accessibility: {} } };
  const input = createUiInput({ state, bus, helpers: {} }, { isOpen: () => false, top: () => null });
  t.after(() => { input.dispose(); dom.restore(); });
  const docks = [];
  bus.on('dock:docked', (receipt) => { docks.push(receipt.stationId); });
  bus.on('ui:setCourse', (course) => { state.nav.autopilot = { active: true, targetEntityId: course.targetEntityId, status: 'enroute' }; });
  // The chart's station card is the same press.
  const card = resolveGalaxyMapPrimaryAction(state, { kind: 'station', id: HELIOS, stationId: HELIOS, name: 'Helios Station', x: 1400, z: 200 });
  assert.equal(card.label, 'Fly to berth');
  assert.equal(emitGalaxyMapPrimaryAction(bus, card), true);
  input.tick(1 / 60);
  assert.deepEqual(docks, [], 'not until it arrives');
  state.nav.autopilot.status = 'arrived';
  bus.emit('dock:range', { stationId: HELIOS, inRange: true });
  input.tick(1 / 60);
  input.tick(1 / 60);
  assert.deepEqual(docks, [HELIOS]);
});

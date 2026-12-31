import test from 'node:test';
import assert from 'node:assert/strict';
import { FLIGHT_PASSAGES, passagePoint, PASSAGE_ENTRY, PASSAGE_EXIT } from '../src/data/flightPassages.js';
import { WRECK_VAULTS } from '../src/data/wreckVaults.js';
import { SECTORS } from '../src/data/sectors.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { isChaseFlight, levelChaseFlight, stepChaseFlight, usesSpatialGunAim } from '../src/core/flight/chaseFlight.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { requestedSteeringView, resolveSteeringView } from '../src/systems/racingSteer.js';
import { world } from '../src/systems/world.js';
import { toggleSteeringView } from '../src/ui/racingControls.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';

const dt = 1 / 60;

function rig(site = FLIGHT_PASSAGES[2]) {
  const state = createGameState(47), bus = createBus(), helpers = {};
  const ctx = { state, bus, helpers };
  Object.create(core).init(ctx);
  const sys = Object.assign(Object.create(world), ctx);
  const sector = SECTORS.find(s => s.id === site.sectorId);
  state.mode = 'flight';
  state.world.currentSectorId = sector.id;
  state.world.sectors = { [sector.id]: sector };
  const active = state.world.activeSector = sys._emptySectorBag();
  const at = (x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), sector.id);
  const ship = helpers.spawnEntity(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, pos: at(0, PASSAGE_ENTRY), rot: site.rot + Math.PI / 2,
  }));
  state.playerId = ship.id;
  materializePassage(sys, sector, active);
  Object.assign(state.settings.gameplay, { steeringView: 'overhead', steeringViewChosen: true });
  const place = (x, z, y) => Object.assign(ship.pos, at(x, z), { y });
  // The same choice flightV3 makes, with a bare integrator in place of Rapier.
  const fly = (pitch = 0, move = false) => {
    if (isChaseFlight(state)) stepChaseFlight(ship, state, { turn: 0 }, pitch, dt, 1);
    else levelChaseFlight(ship, dt, state);
    ship.pos.y += ship.vel.y * dt;
    if (move) { ship.pos.x += ship.vel.x * dt; ship.pos.z += ship.vel.z * dt; }
  };
  return { state, bus, ship, place, fly, site };
}

for (const y of [-52, 92]) test('an overhead request at Y ' + y + ' stays in controlled chase until the wreck is clear', () => {
  const { state, ship, place, fly } = rig();
  place(0, 0, y);
  ship._chaseFlight = true;
  const settings = JSON.stringify(state.settings), zoom = state.camera?.zoomView;
  for (let i = 0; i < 60; i++) fly();
  assert.equal(ship.pos.y, y);
  assert.equal(requestedSteeringView(state), 'overhead', 'the request itself is untouched');
  assert.equal(resolveSteeringView(state), 'racing');
  assert.equal(resolveSteeringView(state, { death: false }), 'racing', 'the camera draws what is flown');
  assert.equal(resolveSteeringView(state, { death: true }), 'overhead');
  assert.equal(resolveSteeringView(state, { photo: true }), 'overhead');
  assert.ok(isChaseFlight(state) && usesSpatialGunAim(state));
  for (let i = 0; i < 6; i++) fly(-Math.sign(y));
  assert.ok(ship.vel.y * y < 0, 'the pilot still has the pitch axis');
  assert.equal(JSON.stringify(state.settings), settings);
  assert.equal(state.camera?.zoomView, zoom);

  place(0, PASSAGE_EXIT + 60, y);
  Object.assign(ship.vel, { x: 70, y: 0, z: -40 });
  const rot = ship.rot;
  assert.equal(resolveSteeringView(state), 'overhead');
  assert.equal(isChaseFlight(state), false);
  assert.ok(usesSpatialGunAim(state), 'guns stay spatial during the return');
  let last = Math.abs(ship.pos.y);
  for (let i = 0; i < 180; i++) {
    fly();
    const now = Math.abs(ship.pos.y);
    assert.ok(now <= last && ship.pos.y * y >= 0, 'one smooth approach with no overshoot');
    assert.ok(last - now < 2, 'no teleport');
    last = now;
  }
  assert.ok(last < 0.025);
  assert.equal(ship._chaseFlight, false);
  assert.equal(ship.vel.x, 70);
  assert.equal(ship.vel.z, -40);
  assert.equal(ship.rot, rot);
  assert.equal(usesSpatialGunAim(state), false);
});

test('coasting out from under the spans surfaces without another key press', () => {
  const { state, ship, place, fly, site } = rig();
  place(0, 0, -52);
  ship._chaseFlight = true;
  const heading = site.rot + Math.PI / 2;
  Object.assign(ship.vel, { x: Math.cos(heading) * 120, y: 0, z: Math.sin(heading) * 120 });
  let changes = 0, view = resolveSteeringView(state);
  assert.equal(view, 'racing');
  for (let i = 0; i < 360; i++) {
    fly(0, true);
    const next = resolveSteeringView(state);
    if (next !== view) changes++;
    view = next;
  }
  assert.equal(changes, 1, 'the picture changes over once');
  assert.equal(view, 'overhead');
  assert.ok(Math.abs(ship.pos.y) < 0.025);
});

test('the page reaches the same answer from mirrored data as the flight worker', () => {
  const spots = [[0, 0, -52], [0, 0, 92], [0, 0, -10], [0, PASSAGE_EXIT + 60, -52], [600, 0, -52]];
  for (const site of FLIGHT_PASSAGES) {
    const { state, place } = rig(site);
    const vault = WRECK_VAULTS.find(v => v.sectorId === site.sectorId);
    const rows = vault ? [...spots, [vault.offset, 0, -49], [vault.offset, 0, 117]] : spots;
    const read = () => rows.map(row => { place(...row); return resolveSteeringView(state); });
    const worker = read();
    // A shallow climb from ten units down still crosses the central beam.
    // Beyond the exit the same hull is free to level out.
    assert.deepEqual(worker.slice(0, 4), ['racing', 'racing', 'racing', 'overhead'], site.name);
    state.world.activeSector = structuredClone(state.world.activeSector);
    assert.deepEqual(read(), worker, site.name);
    state.world.activeSector.dressing = [];
    assert.ok(read().every(v => v === 'overhead'), 'an unbuilt wreck has no roof');
  }
});

test('the view key reverses a held request and can ask again', () => {
  const { state, bus, ship, place, fly } = rig();
  place(0, 0, -52);
  assert.equal(toggleSteeringView(state, bus), true);
  assert.equal(requestedSteeringView(state), 'racing');
  place(0, PASSAGE_EXIT + 60, -52);
  for (let i = 0; i < 60; i++) fly();
  assert.equal(ship.pos.y, -52, 'back in chase the ship no longer surfaces outside');
  toggleSteeringView(state, bus);
  assert.equal(requestedSteeringView(state), 'overhead');
  fly();
  assert.ok(ship.vel.y > 0);
});

test('Swarm, races, docking and a dead hull never inherit the passage view', () => {
  const cases = {
    survival: s => { s.run = { ...s.run, kind: 'survival' }; },
    race: s => { s.missions.active = [{ type: 'race', status: 'active', params: {} }]; },
    docked: s => { s.ui.docked = true; },
    dead: (s, ship) => { ship.alive = false; },
  };
  for (const [name, apply] of Object.entries(cases)) {
    const { state, ship, place } = rig();
    place(0, 0, -52);
    assert.equal(resolveSteeringView(state), 'racing');
    apply(state, ship);
    assert.equal(resolveSteeringView(state), 'overhead', name);
    assert.equal(isChaseFlight(state), false, name);
  }
});

for (const y of [-52, 64, -18]) test('solid cover outside a passage delays return from Y ' + y, () => {
  const { state, ship, place, fly } = rig();
  place(0, PASSAGE_EXIT + 700, y);
  ship._chaseFlight = true;
  const roof = { id: 9021, type: 'asteroid', pos: { ...ship.pos, y: 0 },
    alive: true, collides: true, radius: 12 };
  state.entityList.push(roof);
  state.entities.set(roof.id, roof);
  assert.equal(resolveSteeringView(state), 'racing');
  fly();
  assert.equal(ship.pos.y, y);
  roof.pos.x += 60;
  state.tick++;
  assert.equal(resolveSteeringView(state), 'overhead');
  fly();
  assert.ok(ship.vel.y * y < 0);
  roof.pos.x -= 60;
  roof.collides = false;
  state.tick++;
  assert.equal(resolveSteeringView(state), 'overhead', 'a ghost rock cannot hold the pilot');
});

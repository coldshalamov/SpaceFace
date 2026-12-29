import assert from 'node:assert/strict';
import test from 'node:test';
import { KEPLER_DECK as deck, keplerDeckPresent } from '../src/data/keplerDeck.js';
import { KEPLER_SURPLUS_MOVE as job } from '../src/data/landmarkMissions.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';
import { fly, speed, distance } from './helpers/frontierLandmarkPilot.mjs';
import { createUiInput } from '../src/ui/input.js';
import { installDom } from './helpers/mini-dom.mjs';

function controls(t, f) {
  const env = installDom(), doc = env.document, oldWindow = globalThis.window;
  const keys = [];
  doc.addEventListener = (type, fn) => { if (type === 'keydown') keys.push(fn); };
  doc.removeEventListener = () => {};
  doc.activeElement = doc.body;
  globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1366, innerHeight: 768, devicePixelRatio: 1 };
  const manager = { isOpen: () => false, top: () => null };
  let ui;
  t.after(() => {
    ui?.dispose();
    env.restore();
    globalThis.window = oldWindow;
  });
  ui = createUiInput({ ...f.sim, screenManager: manager }, manager);
  const docked = [];
  f.sim.bus.on('dock:docked', e => docked.push(e.stationId));
  return () => {
    const e = { key: 'e', code: 'KeyE', target: doc.body, preventDefault() {}, stopPropagation() {} };
    for (const listener of keys) listener(e);
    for (let i = 0; !docked.length && i < 720; i++) {
      f.step();
      ui.tick(1 / 60);
    }
    return docked[0];
  };
}

function face(f, yaw) {
  const { pilot, hold, step } = f;
  hold('KeyX', true);
  for (let i = 0; i < 160; ++i) {
    const d = yaw - pilot.rot;
    const delta = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(delta) < .018) break;
    hold('KeyA', delta < 0);
    hold('KeyD', delta > 0);
    step();
    if (Math.abs(delta) < .25) {
      hold('KeyA', false);
      hold('KeyD', false);
      step(11);
    }
  }
  hold('KeyA', false);
  hold('KeyD', false);
  step(14);
}

const approach = offset => ({ x: deck.start.x + 320, z: deck.start.z + deck.offset + offset });

function recover(f) {
  const { pilot, hold, step } = f;
  hold('KeyW', true);
  for (let i = 0; i < 360 && pilot.pos.x > deck.start.x + 28; i++) step();
  const start = { ...pilot.pos }, v = speed(pilot);
  hold('KeyW', false);
  hold('KeyX', true);
  step(60);
  return { v, y: start.y || 0, stop: distance(start, pilot.pos) };
}

function launch(f) {
  f.hold('KeyX', false);
  f.hold('KeyW', true);
  f.step(45);
  return speed(f.pilot);
}

for (const view of ['overhead', 'racing']) test('Kepler · ' + view + ' · catch, launch, dock and return for Surplus Move', async t => {
  const dive = view === 'racing';
  let free, cruise;
  await t.test('same inputs in open space clear of all three wires', async c => {
    const f = await fly(c, deck.sectorId, view, approach(96), Math.PI);
    free = recover(f);
    cruise = launch(f);
    assert.equal(f.state.world.activeSector.keplerWire, undefined);
    assert.deepEqual(f.impacts, []);
  });

  const f = await fly(t, deck.sectorId, view, approach(0), Math.PI, 4242, [economy, missions]);
  const { sim, state, pilot, hold, step, snap, notes } = f;
  const bag = state.world.activeSector, info = state.world.discovery[deck.sectorId].pois[deck.poiId];
  const berth = controls(t, f);
  // The existing board is behind the positive Reach standing gate.
  state.factions.faction_reach = { ...state.factions.faction_reach, rep: 1 };
  const station = f.find(d => d.stationId === job.stationId);
  assert.ok(keplerDeckPresent(bag));
  assert.ok(!info.identified);
  const first = recover(f), wire = bag.keplerWire;
  assert.equal(wire?.phase, 'ready');
  assert.equal(wire.index, 1);
  assert.equal(wire.low, dive);
  assert.ok(speed(pilot) <= 12);
  assert.ok(info.identified && state.missions.boards[job.stationId].slots.some(e => e.id === job.id));
  assert.ok(notes.some(n => n.includes('Surplus Move at Scar Bazaar')));
  f.tap('KeyC');
  assert.equal(info.landmarkArtifact, undefined, 'scanning while uncontracted cannot file it');

  const kick = launch(f);
  t.diagnostic(JSON.stringify({ first, free, kick, cruise }));
  assert.ok(Math.abs(first.v - free.v) < 2 && first.stop < free.stop * .8);
  assert.ok(kick > cruise + 25);
  assert.equal(bag.keplerWire?.phase, 'launch');
  for (let i = 0; i < 150 && pilot.pos.x > station.pos.x + 175; i++) step();
  hold('KeyW', false);
  hold('KeyX', true);
  step(60);
  assert.equal(bag.keplerWire, undefined);
  hold('KeyX', false);
  step(4);
  const dock = berth();
  assert.equal(dock, job.stationId, JSON.stringify([snap(pilot), notes, f.impacts]));

  // Use the same intents as the station screen, leaving the ship exactly
  // where the E-key berth flight put it. No menu painting in this test.
  sim.bus.emit('ui:acceptMission', { missionId: job.id });
  sim.bus.flush();
  assert.ok(state.missions.active.some(m => m.sourceOfferId === job.id));
  sim.bus.emit('dock:undocked', { stationId: dock });
  sim.bus.flush();
  state.settings.controls = { bindings: { scanPulse: ['KeyK'] } };
  const apron = state.world.dressing.rows.find(e => e.data?.placeId === 'place_freight_platform'
    && distance(e.pos, station.pos) < 200);
  assert.ok(apron, 'seed 4242 has a freight platform across the direct return');
  if (!dive) {
    face(f, Math.PI / 2);
    hold('KeyX', false);
    hold('KeyW', true);
    for (let i = 0; i < 110 && pilot.pos.z < station.pos.z + 112; i++) step();
    hold('KeyW', false);
    hold('KeyX', true);
    step(60);
  }
  face(f, Math.atan2(deck.start.z + deck.offset - pilot.pos.z, deck.start.x - pilot.pos.x));
  hold('KeyX', false);
  hold('KeyW', true);
  let closest = Infinity, y;
  for (let i = 0; i < 380 && pilot.pos.x < deck.start.x - 32; i++) {
    step();
    const d = distance(apron.pos, pilot.pos);
    if (d < closest) { closest = d; y = pilot.pos.y || 0; }
  }
  hold('KeyW', false);
  hold('KeyX', true);
  step(60);
  t.diagnostic(JSON.stringify({ closest, y, stationReturn: snap(pilot), notes: notes.slice(-4) }));
  assert.ok(dive ? closest < apron.radius && y < -25 : closest > apron.radius + 30);
  assert.equal(bag.keplerWire?.phase, 'ready');
  assert.ok(notes.some(n => n.includes('north then west')));
  assert.ok(notes.some(n => n.includes('K file Surplus Move')));
  const wallet = state.player.credits;
  assert.equal(info.landmarkArtifact, undefined, 'a landing alone cannot earn the reward');
  f.tap('KeyK');
  step(18);
  assert.equal(info.landmarkArtifact?.id, job.artifact.id);
  assert.equal(info.landmarkArtifact?.signalId, 'signal:poi:' + deck.poiId);
  assert.equal(state.player.credits - wallet, job.rewardCr);
  assert.deepEqual(f.impacts, []);
  assert.equal(pilot.hull, pilot.hullMax);
});

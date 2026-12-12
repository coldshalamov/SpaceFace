// fh2-passage-berth: the first dock accepts an ordinary imperfect approach as a chain.
//
// The berth gate withholds the Dock prompt above the authored speed. Before this job a pilot who
// arrived hot got no reason and no correction — only a silent refusal (and the collar scrape).
// The live producer now publishes the exact gate it judges (the hull's own dock anchor and its
// speed/radius), and onboarding speaks ONE actionable line from that fact. The producer route is
// exercised here: dockingCorridor.update publishes, onboarding.update reacts.
//
// Run: node --test test/passage-berth.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { resolveDockRange } from '../src/core/dockRange.js';
import { resolveCollisionProxyManifest, resolveDockAnchor } from '../src/data/collisionProxyManifests.js';
import { dockingCorridor } from '../src/systems/dockingCorridor.js';
import { onboarding, BEATS } from '../src/systems/onboarding.js';

const SEED = 4242;
const HELIOS = 'station_helios';
const DOCK_INDEX = BEATS.findIndex((beat) => beat.key === 'dock');

function boot() {
  const sim = createSimulation({ seed: SEED, systems: [dockingCorridor, onboarding], updateOrder: [] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.simTime = 100;
  state.world.currentSectorId = 'sector_helios_prime';
  state.ui = { docked: false, dockedStationId: null };
  state.input = { moveX: 0, moveZ: 0, turnIntent: 0, brake: false };
  state.nav = {};

  const player = sim.spawn({ type: 'ship', team: 0, hull: 200, hullMax: 200, radius: 14 });
  state.playerId = player.id;
  state.player.targetId = null;
  state.player.hints = {};

  const station = sim.spawn({
    type: 'station', alive: true, pos: { x: 0, z: 0 }, rot: 0, radius: 42,
    data: {
      stationId: HELIOS, name: 'Helios Station', dockRadius: 90,
      collisionProxy: 'helios_trade_hub', corridorBearingDeg: 135,
    },
  });
  state.entityIndex = state.entityIndex || {};
  state.entityIndex.stations = [station];

  const corridor = sim.registry.get('dockingCorridor');
  const rail = sim.registry.get('onboarding');
  const lines = [];
  bus.on('tutorial:say', ({ text }) => lines.push(text));

  const manifest = resolveCollisionProxyManifest(station);
  const anchor = resolveDockAnchor(station, manifest, player);

  return {
    sim, state, bus, player, station, corridor, rail, lines, manifest, anchor,
    /** Put the hull `offset` wu from its own dock anchor, closing at `speed` wu/s. */
    place(offset, speed) {
      player.pos.x = anchor.x + offset;
      player.pos.z = anchor.z;
      player.vel.x = -speed;
      player.vel.z = 0;
    },
    /** One fixed tick through the two live systems, in registry order. */
    tick(seconds = 0.25) {
      state.simTime += seconds;
      corridor.update(1 / 60, state);
      rail.update(seconds, state);
    },
    corrections() {
      return lines.filter((text) => String(text).includes('berth'));
    },
    /** Run the rail from where a saved mid-rail save resumes: the dock beat, prior beats done. */
    resumeAtDockBeat() {
      bus.emit('game:started', {});
      const ob = state.onboarding;
      ob.active = true;
      ob.finished = false;
      ob.currentBeat = DOCK_INDEX;
      ob.beatDoneAt = ob.beatDoneAt || {};
      ob.beatDoneAt.rope = state.simTime;
      ob.beatDoneAt.raider = state.simTime;
      delete ob.beatDoneAt.dock;
      return ob;
    },
  };
}

test('the guide, the prompt and acceptance measure the same berth at the same speed', () => {
  const h = boot();
  try {
    h.place(10, 20); // inside the 20 wu gate, above the 12 wu/s gate
    h.corridor.update(1 / 60, h.state);
    const published = h.state.dockingCorridor;
    assert.ok(published && published.dock, 'the corridor publishes the approach gate');
    assert.equal(published.stationId, HELIOS);
    assert.equal(published.dock.x, h.anchor.x, 'same berth point the prompt resolves');
    assert.equal(published.dock.z, h.anchor.z);
    assert.ok(Math.abs(published.dock.dist - 10) < 1e-9);
    assert.equal(published.dock.radius, h.anchor.dockRadius);
    assert.equal(published.dock.gate, h.anchor.speedGate);
    assert.equal(published.dock.ready, false, 'a hot hull is not dock-ready');
    assert.equal(published.dock.overGate, true);
    assert.equal(resolveDockRange(h.state, {}).stationId, null,
      'the real prompt withholds the same approach for the same reason');

    h.place(10, 8); // braked
    h.corridor.update(1 / 60, h.state);
    assert.equal(h.state.dockingCorridor.dock.ready, true, 'under the gate the same berth is ready');
    assert.equal(h.state.dockingCorridor.dock.overGate, false);
    assert.equal(resolveDockRange(h.state, {}).stationId, HELIOS,
      'the real prompt accepts the valid approach at that berth');
  } finally { h.sim.dispose(); }
});

test('one rejected approach gives one correction, keeps the lock and credits nothing', () => {
  const h = boot();
  try {
    const ob = h.resumeAtDockBeat();
    h.player.targetId = h.station.id; // the pilot's lock

    h.place(10, 20);
    h.tick();
    const first = h.corrections();
    assert.equal(first.length, 1, 'the refusal speaks exactly one line');
    assert.match(first[0], /brake/i, 'the line names the fix');
    assert.equal(h.player.targetId, h.station.id, 'target lock survives the refusal');
    assert.ok(ob.beatDoneAt.dock == null, 'a rejected approach grants no dock credit');

    h.tick();
    h.tick();
    assert.equal(h.corrections().length, 1, 'the same rejected approach never nags again');

    // A valid approach says nothing extra and is stable at every tick.
    h.place(10, 8);
    h.tick();
    h.tick();
    h.tick();
    assert.equal(h.corrections().length, 1, 'no correction while the prompt is live');
    assert.equal(h.player.targetId, h.station.id);

    // Leave the pocket, then make a second hot approach: a fresh refusal earns its own line.
    h.place(40, 0);
    h.tick();
    h.place(10, 20);
    h.tick();
    assert.equal(h.corrections().length, 2, 'a second rejected approach gets one more correction');
    assert.ok(ob.beatDoneAt.dock == null);
  } finally { h.sim.dispose(); }
});

test('the berth accepts a matching drift but refuses a fast sideways pass', () => {
  const h = boot();
  try {
    h.place(10, 30);
    h.station.vel = { x: -30, z: 0 };
    h.tick();
    assert.equal(h.state.dockingCorridor.dock.ready, true);
    assert.equal(resolveDockRange(h.state, {}).stationId, HELIOS);
    h.player.vel.z = 35;
    h.tick();
    assert.equal(h.state.dockingCorridor.dock.overGate, true);
    assert.equal(resolveDockRange(h.state, {}).stationId, null);
  } finally { h.sim.dispose(); }
});

// The Adventure opening is five named beats; the ticket is offered at first dock.
// Run: node --test test/adventure-five-beats.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { createDockIntent } from '../src/core/dockIntent.js';
import { createSimulation } from '../src/core/sim.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { STARTER_TICKET_OFFERED } from '../src/data/starterJobs.js';
import { missions } from '../src/systems/missions.js';
import { onboarding, BEATS, BEAT_IDS } from '../src/systems/onboarding.js';
import { fittingsFromDefaultModules } from '../src/systems/ships.js';

const HELIOS = 'station_helios';
const COALITION = 'station_coalition';
const HOME = 'sector_helios_prime';

function harness(t) {
  const sim = createSimulation({ seed: 4242, systems: [missions, onboarding], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  const sys = sim.registry.get('onboarding');
  const boardOwner = sim.registry.get('missions');
  const starter = NEW_GAME_STARTERS.find((row) => row.id === 'starter_hitch');
  state.mode = 'flight';
  state.world.currentSectorId = HOME;
  state.simTime = 100;
  const player = sim.spawn({ type: 'ship', team: 0, hull: 200, hullMax: 200, radius: 8 });
  state.playerId = player.id;
  state.player.activeShipIndex = 0;
  state.player.ownedShips = [{
    defId: starter.shipId,
    fittings: fittingsFromDefaultModules(starter.shipId, starter.fittedModules),
  }];
  for (const station of SECTOR_BY_ID.get(HOME).stations) {
    sim.spawn({ type: 'station', pos: station.pos, data: { stationId: station.id, name: station.name } });
  }
  const lines = [];
  const finished = [];
  const accepted = [];
  bus.on('tutorial:say', ({ text }) => lines.push(text));
  bus.on('tutorial:finished', (event) => finished.push(event));
  bus.on('mission:accepted', (event) => accepted.push(event));
  return {
    state, bus, sys, lines, finished,
    get ob() { return state.onboarding; },
    beat() { return BEATS[state.onboarding.currentBeat]?.key; },
    tick(seconds = 5) {
      state.simTime += seconds;
      sys.update(0.25, state);
    },
    start() { bus.emit('game:started', {}); this.tick(); },
    dock(stationId) {
      bus.emit('dock:docked', createDockIntent(state, { stationId }));
      // On the game route the UI commits the berth after the gameplay listeners.
      state.ui.docked = true;
      state.ui.dockedStationId = stationId;
    },
    undock() {
      const stationId = state.ui.dockedStationId;
      state.ui.docked = false;
      state.ui.dockedStationId = null;
      bus.emit('dock:undocked', { committed: true, intent: 'explicit', stationId });
    },
    starterOffer(stationId = HELIOS) {
      return boardOwner.ensureBoard(stationId)?.slots.find((offer) => offer.source === 'starterJob');
    },
    takeTicket() {
      const offer = this.starterOffer();
      assert.ok(offer, 'the Helios board posts the hull ticket');
      bus.emit('ui:acceptMission', { missionId: offer.id });
      const id = accepted.find((event) => event.sourceOfferId === offer.id)?.missionId;
      const job = state.missions.active.find((mission) => mission.id === id && mission.status === 'active');
      assert.ok(job, 'the actual accept handler activated the ticket');
      return job;
    },
    latch(target) {
      assert.ok(target?.alive, 'the lesson target was staged');
      bus.emit('tether:latched', { sourceId: player.id, targetId: target.id, type: 'tether_standard' });
    },
    reachRaider() {
      assert.equal(this.beat(), 'rope');
      const rock = state.entities.get(this.ob.rescue.ids.rock);
      this.latch(rock);
      bus.emit('massline:throw', { payloadId: rock.id, payloadGeneration: rock.occupantGeneration });
      this.tick();
      assert.equal(this.beat(), 'raider');
      return state.entities.get(this.ob.raid.ids.raider);
    },
  };
}

test('one table: rope, raider, dock, ticket, free', () => {
  assert.deepEqual(BEATS.map((b) => b.key), ['rope', 'raider', 'dock', 'ticket', 'free']);
  assert.deepEqual([...BEAT_IDS], ['rope', 'raider', 'dock', 'ticket', 'free']);
});

test('the drill files and the ticket wait are deleted', () => {
  for (const f of ['flightDrill.js', 'firstHalfHourPace.js']) {
    assert.equal(fs.existsSync(new URL(`../src/onboarding/${f}`, import.meta.url)), false, f);
  }
  const src = fs.readFileSync(new URL('../src/systems/onboarding.js', import.meta.url), 'utf8');
  assert.equal(/flightDrill|firstHalfHourPace|_spawnTrainer|_enterClaimedBeat/.test(src.replace(/^\s*\/\/.*$/gm, '')), false);
});

test('a raider latch ends the beat with one instruction and the wing withdraws', (t) => {
  const h = harness(t);
  h.start();
  const raider = h.reachRaider();
  const before = h.lines.length;
  h.latch(raider);
  assert.equal(h.ob.beatDoneAt.raider, h.state.simTime);
  assert.equal(h.ob.raid.wingDone, true);
  assert.deepEqual(h.lines.slice(before), ["He's running. Let him."]);
  h.tick();
  assert.equal(h.beat(), 'dock');
});

test('only Helios completes the dock beat, and taking its ticket finishes once', (t) => {
  const h = harness(t);
  h.start();
  h.latch(h.reachRaider());
  h.tick();
  assert.equal(h.beat(), 'dock');

  h.dock(COALITION);
  assert.equal(h.beat(), 'dock');
  assert.equal(h.ob.beatDoneAt.dock, undefined);
  assert.equal(h.ob.starterStep, undefined);
  assert.equal(h.starterOffer(COALITION), undefined);
  h.undock();

  h.dock(HELIOS);
  assert.equal(h.ob.beatDoneAt.dock, h.state.simTime);
  assert.equal(h.ob.starterStep, STARTER_TICKET_OFFERED);
  assert.equal(h.beat(), 'ticket');
  const job = h.takeTicket();
  assert.equal(h.ob.beatDoneAt.ticket, h.state.simTime);
  assert.equal(h.beat(), 'free');
  assert.equal(h.ob.finished, true);
  assert.equal(h.state.ui.trackedMissionId, job.id);
  assert.equal(h.state.nav.waypoint?.missionId, job.id);
  assert.equal(h.finished.length, 1);
});

test('a ticket taken on an early Helios visit takes over once the raider lesson ends', (t) => {
  const h = harness(t);
  h.start();
  h.dock(COALITION);
  assert.equal(h.ob.beatDoneAt.dock, undefined, 'an early visit to HQ does not count either');
  h.undock();
  h.dock(HELIOS);
  assert.equal(h.ob.beatDoneAt.dock, h.state.simTime);
  const job = h.takeTicket();
  assert.equal(h.ob.deferredMissionId, job.id);
  assert.equal(h.finished.length, 0);
  assert.equal(h.starterOffer(), undefined, 'refresh does not repost the active starter ticket');
  h.undock();
  assert.equal(h.state.ui.trackedMissionId, job.id, 'the accepted job is tracked before the lesson');
  assert.equal(h.state.nav.waypoint?.kind, 'mission');
  assert.equal(h.state.nav.waypoint?.missionId, job.id, 'the mission guides on undock before the optional rock lesson');
  assert.equal(h.beat(), 'rope');
  assert.equal(h.ob.finished, false);
  assert.equal(h.ob.deferredMissionId, job.id);

  h.tick();
  assert.equal(h.state.ui.trackedMissionId, job.id);
  assert.equal(h.state.nav.waypoint?.kind, 'mission');
  assert.equal(h.state.nav.waypoint?.missionId, job.id, 'ordinary update keeps the mission waypoint while tutorial active');
  assert.equal(h.beat(), 'rope');
  assert.equal(h.ob.active, true);
  assert.equal(h.ob.finished, false);
  assert.equal(h.ob.deferredMissionId, job.id);

  h.latch(h.reachRaider());
  h.tick();
  assert.equal(h.beat(), 'free');
  assert.equal(h.ob.finished, true);
  assert.equal(h.state.ui.trackedMissionId, job.id);
  assert.equal(h.state.nav.waypoint?.missionId, job.id);
  assert.equal(job.status, 'active', 'the optional lesson does not finish the accepted job');
  assert.equal(h.finished.length, 1);
  assert.ok(!h.lines.includes('Take your ticket.'));
});

test('an untaken ticket from an early visit waits for the pilot back at Helios', (t) => {
  const h = harness(t);
  h.start();
  h.dock(HELIOS);
  assert.ok(h.starterOffer());
  h.undock();
  h.latch(h.reachRaider());
  h.tick();
  assert.equal(h.beat(), 'dock');
  assert.ok(!h.lines.includes('Take your ticket.'));
  h.dock(HELIOS);
  assert.equal(h.beat(), 'ticket');
});

test('the raider hands off to free when the early ticket is off the board', (t) => {
  const h = harness(t);
  h.start();
  h.dock(HELIOS);
  const job = h.takeTicket();
  h.bus.emit('ui:abandonMission', { missionId: job.id });
  assert.ok(!h.state.missions.active.some((mission) => mission.id === job.id));
  assert.ok(!h.state.missions.boards[HELIOS].slots.some((offer) => offer.id === job.sourceOfferId));
  h.undock();
  h.latch(h.reachRaider());
  h.tick();
  assert.equal(h.beat(), 'free');
  assert.equal(h.finished.length, 1);
  assert.ok(!h.lines.includes('Take your ticket.'));
});

for (const offered of [false, true]) {
  test(`Continue from the old burst lesson ${offered ? 'ends at free' : 'points to Helios'}`, (t) => {
    const h = harness(t);
    // Old saves predate the offered step stamp but can carry the real board row.
    if (offered) assert.ok(h.starterOffer());
    h.sys.deserialize({
      version: 2, mainRailActive: true, active: true, finished: false,
      currentBeatKey: 'burst',
      beatDoneAt: { tether: 1, raid: 2, berth: 3, dock: 4 },
      beatAction: 'Fire a short burst into the raider.',
    });
    h.bus.emit('save:loaded', {});
    h.tick();
    assert.ok(!h.lines.includes('Take your ticket.'));
    assert.ok(!h.lines.includes('Fire a short burst into the raider.'));
    if (offered) {
      assert.equal(h.beat(), 'free');
      assert.equal(h.ob.finished, true);
      assert.equal(h.finished.length, 1);
    } else {
      assert.equal(h.beat(), 'dock');
      assert.equal(h.ob.finished, false);
      assert.ok(h.lines.some((line) => line.startsWith('Dock at Helios Station.')));
      h.dock(HELIOS);
      assert.equal(h.beat(), 'ticket');
      assert.ok(h.starterOffer());
    }
  });
}

test('Continue from the current ticket beat ends the rail in flight', (t) => {
  const docked = harness(t);
  docked.start();
  docked.latch(docked.reachRaider());
  docked.tick();
  docked.dock(HELIOS);
  assert.equal(docked.beat(), 'ticket');

  const continued = harness(t);
  continued.sys.deserialize(docked.sys.serialize());
  continued.bus.emit('save:loaded', {});
  assert.equal(continued.beat(), 'free');
  assert.equal(continued.finished.length, 1);
  assert.ok(!continued.lines.includes('Take your ticket.'));
});

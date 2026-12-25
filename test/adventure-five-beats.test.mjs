// The Adventure opening is five named beats; Kessler's 47-A job is the one ticket at first dock.
// Run: node --test test/adventure-five-beats.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { createDockIntent } from '../src/core/dockIntent.js';
import { createSimulation } from '../src/core/sim.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { CONTRACT_47A_B0_TAG, CONTRACT_47A_REWARD_CR } from '../src/systems/missionShared.js';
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
  bus.on('tutorial:say', ({ text }) => lines.push(text));
  bus.on('tutorial:finished', (event) => finished.push(event));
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
    install47a() {
      boardOwner._installContract47aColdStart();
      const ticket = state.missions.active.find((job) => job && job.storyTag === CONTRACT_47A_B0_TAG);
      assert.ok(ticket, "Kessler's 47-A ticket is installed");
      return ticket;
    },
    starterOffer(stationId = HELIOS) {
      return boardOwner.ensureBoard(stationId)?.slots.find((offer) => offer.source === 'starterJob');
    },
    latch(target) {
      assert.ok(target?.alive, 'the lesson target was staged');
      bus.emit('tether:latched', { sourceId: player.id, targetId: target.id, type: 'tether_standard' });
    },
    reachRaider() {
      assert.equal(this.beat(), 'rope');
      const rock = state.entities.get(this.ob.openingCast.rock);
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

test('the dock step stops asking for the 47-A sample once the black ship takes it', (t) => {
  const h = harness(t);
  h.install47a();
  h.start();
  const sample = () => h.state.missions.active.find((job) => job.storyTag === CONTRACT_47A_B0_TAG).params;
  h.latch(h.reachRaider());
  sample().sampleRecovered = true;
  h.tick();
  assert.equal(h.beat(), 'dock');
  assert.equal(h.state.nav.waypoint.reason, 'Bring the 47-A sample to Helios Station.');
  const said = h.lines.length;

  Object.assign(sample(), { sampleRecovered: false, blackLineTug: { phase: 'lost' } });
  h.tick();
  assert.equal(h.ob.beatAction, 'Dock at Helios Station.');
  assert.equal(h.state.nav.waypoint.reason, 'Dock at Helios Station.');
  assert.equal(h.lines.length, said, 'the screen corrects itself without speaking again');
});

test('the first Helios dock holds Kessler\'s job and the hull ticket; turning Kessler\'s in pays, ends the rail and opens the board', (t) => {
  const h = harness(t);
  const ticket = h.install47a();
  assert.equal(ticket.reward_cr, CONTRACT_47A_REWARD_CR, 'the first ticket pays the story figure');
  assert.ok(CONTRACT_47A_REWARD_CR > 0);
  h.start();
  h.latch(h.reachRaider());
  h.tick();
  assert.equal(h.beat(), 'dock');

  h.dock(COALITION);
  assert.equal(h.beat(), 'dock');
  assert.equal(h.ob.beatDoneAt.dock, undefined);
  h.undock();

  h.dock(HELIOS);
  assert.equal(h.ob.beatDoneAt.dock, h.state.simTime);
  assert.equal(h.beat(), 'ticket');
  assert.ok(h.starterOffer(), 'the hull ticket hangs under Kessler\'s job');
  const board = h.state.missions.boards[HELIOS];
  assert.equal(board.openingGated, true, 'the Helios board rolls no work while the opening ticket is live');
  assert.deepEqual(board.slots.filter((offer) => offer && offer.source !== 'storyInstalled').map((offer) => offer.source), ['starterJob'],
    'nothing else is posted: ' + JSON.stringify(board.slots.map((o) => [o.id, o.source, o.type, o.title])));

  // The live completion notification carries the ticket's source (missions.js completedPayload).
  h.bus.emit('mission:completed', { missionId: ticket.id, source: 'storyInstalled', stationId: HELIOS });
  assert.equal(h.ob.beatDoneAt.ticket, h.state.simTime);
  assert.equal(h.ob.finished, true);
  assert.equal(h.finished.length, 1);
  // Story beat 0 advances on the same dock; the hull ticket is the second job.
  h.state.story.beatIndex = 1;
  assert.ok(h.starterOffer(), 'the hull ticket is still there after Kessler\'s job is turned in');
});

test('an early Helios visit during the rope lesson finds the hull ticket and keeps the rail on the rope', (t) => {
  const h = harness(t);
  h.install47a();
  h.start();
  h.dock(HELIOS);
  assert.ok(h.starterOffer());
  h.undock();
  assert.equal(h.beat(), 'rope');
  h.latch(h.reachRaider());
  h.tick();
  assert.ok(!h.lines.includes('Take your ticket.'));
});

for (const settled of [false, true]) {
  test(`Continue from the old burst lesson ${settled ? 'past Kessler\'s job ends at free' : 'points to Helios and Kessler\'s job'}`, (t) => {
    const h = harness(t);
    if (settled) {
      // A save from after the turn-in: the hull ticket is already on the board.
      h.state.story.beatIndex = 1;
      assert.ok(h.starterOffer());
    } else {
      h.install47a();
    }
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
    if (settled) {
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

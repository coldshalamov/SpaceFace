import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { onboarding, BEATS } from '../src/systems/onboarding.js';
import { missions } from '../src/systems/missions.js';
import { sectorGlobalOrigin } from '../src/data/sectorCoordinates.js';

function harness(beatKey) {
  const state = createGameState(103);
  state.playerId = 1;
  const player = makeEntity({ type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
  player.id = 1;
  state.entities.set(1, player);
  state.entityList.push(player);
  state.onboarding = { active: true, finished: false, currentBeat: BEATS.findIndex(b => b.key === beatKey),
    beatDoneAt: {}, firedFollowups: { 'rope:tether:latched': true }, tetherReeled: true };
  const owner = Object.create(onboarding);
  owner.state = state;
  owner._derelictId = 2;
  owner._miningRockId = 2;
  let seq = 10;
  owner.helpers = { spawnEntity(spec) {
    const entity = makeEntity(spec); entity.id = seq++;
    state.entities.set(entity.id, entity); state.entityList.push(entity); return entity;
  } };
  owner._sayTutorial = () => {};
  owner._setObjectiveWaypoint = () => {};
  return { state, owner };
}

test('selecting the lesson rock leaves the instruction alone until a real catch', () => {
  const { state, owner } = harness('rope');
  state.world.currentSectorId = 'sector_helios_prime';
  owner._spawnDerelict();
  const rock = owner._liveTrainingDerelict();
  assert.ok(rock);
  const spoken = [];
  owner._sayTutorial = line => spoken.push(line);
  owner._refreshBeatPanel = () => {};
  state.onboarding.beatAction = 'Rope the loose rock. [F]';
  state.onboarding.firedFollowups = {};
  state.player.targetId = rock.id;
  owner._resolveProximityDone();
  assert.equal(state.onboarding.beatAction, 'Rope the loose rock. [F]');
  assert.deepEqual(spoken, []);
  owner._onBeatEvent('tether:latched', { ownerId: state.playerId, targetId: rock.id, attachmentId: 37 });
  assert.equal(spoken.length, 1, 'the first real catch earns the swing lesson');
  assert.notEqual(spoken[0], 'Rope the loose rock. [F]');
});

test('the tether lesson restages a missing derelict and requires a fresh latch/winch/cut', () => {
  const { state, owner } = harness('rope');
  state.player.targetId = 2;
  owner._resolveProximityDone();
  assert.notEqual(owner._derelictId, 2);
  assert.equal(state.entities.get(owner._derelictId).data.kind, 'derelict');
  assert.equal(state.player.targetId, owner._derelictId);
  assert.equal(state.onboarding.tetherReeled, false);
  assert.equal(state.onboarding.firedFollowups['rope:tether:latched'], undefined);
});

test('a derelict respawn that reuses the old id still resets its physical lesson progress', () => {
  const { state, owner } = harness('rope');
  state.player.targetId = 2;
  owner.helpers.spawnEntity = spec => {
    const replacement = makeEntity(spec); replacement.id = 2;
    state.entities.set(2, replacement); return replacement;
  };
  owner._resolveProximityDone();
  assert.equal(owner._derelictId, 2);
  assert.equal(state.onboarding.tetherReeled, false);
  assert.equal(state.onboarding.firedFollowups['rope:tether:latched'], undefined);
  assert.equal(state.player.targetId, 2);
});

test('first-pull cue yields to tracked work and stays at its home sector across return', () => {
  const { state, owner } = harness('rope');
  owner._setObjectiveWaypoint = onboarding._setObjectiveWaypoint;
  owner._setRescueWaypoint = () => false;
  owner._refreshBeatPanel = () => {};
  state.world.currentSectorId = 'sector_helios_prime';
  owner._spawnDerelict();
  const target = owner._derelictId;
  owner._setObjectiveWaypoint(false);
  assert.equal(state.nav.waypoint.markerId, 'onboarding:tether');
  // The loose rock is the game's first instruction (2026-11-23): stated plainly, never "Optional:".
  assert.match(state.nav.waypoint.reason, /^Rope the loose rock/);
  assert.equal(state.onboarding.tetherSectorId, 'sector_helios_prime');

  state.ui.trackedMissionId = '47a';
  state.missions.active = [{ id: '47a', status: 'active' }];
  owner._setObjectiveWaypoint(false);
  assert.equal(state.nav.waypoint, null, 'tracked work receives the primary slot');
  const missionWaypoint = { kind: 'mission', missionId: '47a', pos: { x: 12, z: 34 } };
  state.nav.waypoint = missionWaypoint;
  state.world.currentSectorId = 'sector_ceres';
  owner._resolveProximityDone();
  owner._setObjectiveWaypoint(true);
  assert.equal(owner._derelictId, target, 'no second lesson body is restaged away');
  assert.equal(state.onboarding.tetherReeled, true, 'leaving does not complete or reset progress');
  assert.equal(state.nav.waypoint, missionWaypoint, 'the lesson cannot reclaim the mission route');

  state.world.currentSectorId = 'sector_helios_prime';
  state.ui.trackedMissionId = null;
  state.nav.waypoint = null;
  owner._setObjectiveWaypoint(false);
  assert.equal(state.nav.waypoint.markerId, 'onboarding:tether');
  assert.equal(owner._derelictId, target, 'the original live body resumes when available');
});

test('first-pull home survives a save and legacy ordinary saves return to Helios', () => {
  const { state, owner } = harness('rope');
  state.world.currentSectorId = 'sector_helios_prime';
  owner._spawnDerelict();
  const record = owner.serialize();
  assert.equal(record.tetherSectorId, 'sector_helios_prime');
  state.world.currentSectorId = 'sector_ceres';
  owner.deserialize(record);
  assert.equal(state.onboarding.tetherSectorId, 'sector_helios_prime');
  const before = state.entityList.length;
  owner._resolveProximityDone();
  assert.equal(state.entityList.length, before);
  delete record.tetherSectorId;
  owner.deserialize(record);
  assert.equal(state.onboarding.tetherSectorId, 'sector_helios_prime');
});

test('the same live first-pull body can be worked after crossing a corridor boundary', () => {
  const { state, owner } = harness('rope');
  owner._setObjectiveWaypoint = onboarding._setObjectiveWaypoint;
  owner._setRescueWaypoint = () => false;
  owner._refreshBeatPanel = () => {};
  state.world.currentSectorId = 'sector_helios_prime';
  owner._spawnDerelict();
  const body = state.entities.get(owner._derelictId);
  state.world.currentSectorId = 'sector_ceres_belt';
  owner._setObjectiveWaypoint(false);
  assert.equal(state.nav.waypoint, null, 'an old Helios body is not a local Ceres cue');

  const ceres = sectorGlobalOrigin('sector_ceres_belt');
  body.pos.x = ceres.x;
  body.pos.z = ceres.z;
  assert.equal(owner._liveTrainingDerelict(), body);
  owner._setObjectiveWaypoint(false);
  assert.equal(state.nav.waypoint.markerId, 'onboarding:tether');
  let event = null;
  owner._onBeatEvent = (name) => { event = name; };
  owner._onTetherReel({ targetId: body.id, after: 30 });
  assert.equal(event, 'tether:reel', 'actual lesson progress remains possible');

  state.entities.set(body.id, { ...body, pos: { ...body.pos } });
  assert.equal(owner._liveTrainingDerelict(), null, 'a recycled life does not inherit the lesson');
});

// The first flight objective is the verb, not a label: no "Optional:" in front of the line a
// stranger reads, and the beat still recognizes the tracker line as its own (2026-11-28).
test('the first flight objective reads as the verb, never "Optional:", and owns its own line', () => {
  const panelTitle = () => {
    const { state, owner } = harness('rope');
    const attributes = new Map();
    owner.bus = { emit() {} };
    owner._panel = {};
    owner._storyMode = false;
    owner._tetherCueContext = 'tracked';
    owner._titleEl = {
      textContent: '', style: {},
      setAttribute: (key, value) => attributes.set(key, value),
      getAttribute: (key) => attributes.get(key) ?? null,
      hasAttribute: (key) => attributes.has(key),
      removeAttribute: (key) => attributes.delete(key),
    };
    owner._refreshBeatPanel();
    return { state, owner, text: owner._titleEl.textContent };
  };

  // The panel title the tether lesson writes while the tracked objective owns the line.
  const panel = panelTitle();
  assert.equal(panel.text, 'Practice roping the wreck.');
  assert.doesNotMatch(panel.text, /Optional/i, 'the optional label is gone from the lesson line');

  // Entering the tether beat speaks the plain verb and yields its duplicate visual when the
  // tracker already paints the authored line (the seat's first-frame waypoint carries beat.line,
  // while the spoken beat line also names the taught key).
  const enterWith = (reason) => {
    const { state, owner } = harness('rope');
    state.onboarding.currentBeat = -1;
    state.world.currentSectorId = 'sector_helios_prime';
    state.nav.waypoint = { onboarding: true, reason, pos: { x: 1, z: 1 } };
    owner.bus = { emit() {} };
    owner._refreshBeatPanel = () => {};
    const said = [];
    owner._sayTutorial = (text, opts) => said.push({ text, opts });
    owner._tryAdvanceBeat({});
    return { said: said.at(-1), waypoint: state.nav.waypoint };
  };

  const own = enterWith('Rope the loose rock.');
  assert.equal(own.said.text, 'Rope the loose rock. [F]');
  assert.deepEqual(own.said.opts, { visual: false },
    'the beat recognizes its own tracker line without an "Optional: " prefix');

  const other = enterWith('Dock at Helios Station.');
  assert.equal(other.said.opts.visual, true,
    'a waypoint that is not this lesson keeps the transient line');

  assert.doesNotMatch(panel.owner._titleEl.textContent, /Optional/i,
    'no player-facing onboarding string carries the optional label');
});

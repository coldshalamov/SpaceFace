import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { onboarding, BEATS, taughtVerbLine } from '../src/systems/onboarding.js';
import { flightDestinationSurface, resolveFlightObjectiveCommand } from '../src/ui/hud.js';
import { resolveWaypointPresentationPosition } from '../src/ui/navigationWaypoint.js';

function host(beatKey, done = false) {
  const state = createGameState(113);
  const owner = Object.create(onboarding);
  owner.state = state;
  const currentBeat = BEATS.findIndex(beat => beat.key === beatKey);
  state.onboarding = { active: true, finished: false, currentBeat,
    beatDoneAt: done ? { [beatKey]: 80 } : {}, firedFollowups: {}, trainingOre: 2, oreCollected: 2,
    rescue: { completed: true } };
  owner.entered = [];
  owner.spoken = [];
  owner._enterBeat = beat => owner.entered.push(beat.key);
  owner._sayTutorial = text => owner.spoken.push(text);
  owner._refreshBeatPanel = () => {};
  return { state, owner };
}

test('Continue reuses the remapped Raid bodies and the exact saved Line', () => {
  const { state, owner } = host('raider');
  const raidRecord = owner.serialize();
  raidRecord.raid = { active: true, ids: { raider: null, wing: null, throwRock: null },
    lastWhipAt: 123, gunKills: 0, throwRockGeneration: 178 };
  owner.deserialize(raidRecord);
  state.mode = 'flight';
  state.world = { currentSectorId: 'sector_helios_prime' };
  state.playerId = 1;
  const playerShip = { id: 1, alive: true, occupantGeneration: 201, pos: { x: 0, z: 0 } };
  const looseRaider = { id: 676, type: 'ship', alive: true, occupantGeneration: 202,
    pos: { x: 30, z: 0 }, data: { onboarding: true, onboardingRaid: true, ai: { passive: true } } };
  const heldRaider = { ...looseRaider, id: 801, occupantGeneration: 203, pos: { x: 48, z: 0 } };
  const wing = { id: 802, type: 'ship', alive: true, occupantGeneration: 204,
    pos: { x: 94, z: 88 }, data: { onboarding: true, onboardingRaidWing: true } };
  for (const entity of [playerShip, looseRaider, heldRaider, wing]) {
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
  }
  // save:loaded runs after the real attachments are remapped and before the UI mirror is rebound.
  const line = { active: true, targetId: looseRaider.id, attachmentId: 'att_000106' };
  const attachment = { id: line.attachmentId, state: 'active', ownerId: playerShip.id,
    targetId: heldRaider.id, ownerGeneration: playerShip.occupantGeneration,
    targetGeneration: heldRaider.occupantGeneration };
  state.player.tether = line;
  state.combat.attachments = { byId: { [attachment.id]: attachment } };
  const staged = [];
  owner._spawnRaidCast = () => staged.push('raider');
  owner._restoreRaidThrowRock = (_raid, player, raider) => staged.push([player.id, raider.id]);
  assert.equal(owner._resumeSavedRail(), true);
  assert.equal(owner._raidActor('raider'), heldRaider);
  assert.equal(owner._raidActor('wing'), wing);
  assert.equal(state.player.tether, line);
  assert.equal(state.combat.attachments.byId[attachment.id], attachment);
  assert.deepEqual(staged, [], 'restoring the live cast does not spawn or remove a Raider');
  // First settled tick is after the normal tether mirror repair.
  line.targetId = heldRaider.id;
  owner._resolveRaidDone();
  assert.deepEqual(staged, [[playerShip.id, heldRaider.id]], 'only the missing rock is restored');
  assert.equal(state.onboarding.beatDoneAt.raider, undefined);
});

test('Continue never claims a captured or remote Raider and keeps the surviving local wing', () => {
  const { state, owner } = host('raider');
  const saved = owner.serialize();
  saved.raid = { active: true, ids: { raider: 54, wing: 55, throwRock: 56 } };
  owner.deserialize(saved);
  assert.deepEqual(state.onboarding.raid.ids, { raider: null, wing: null, throwRock: null });
  state.world = { currentSectorId: 'sector_helios_prime' };
  const candidate = { type: 'ship', alive: true, pos: { x: 1, z: 1 } };
  const raidData = { onboarding: true, onboardingRaid: true, ai: { passive: true } };
  const remote = { ...candidate, id: 54, homeSectorId: 'sector_other', data: raidData };
  const captured = { ...candidate, id: 55, data: { ...raidData, playerOwned: true } };
  const wing = { ...candidate, id: 99, data: { onboarding: true, onboardingRaidWing: true } };
  for (const entity of [remote, captured, wing]) {
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
  }
  let attempts = 0;
  owner._spawnRaidCast = options => {
    attempts++;
    assert.equal(options.wing, 'keep');
    assert.equal(owner._raidActor('wing'), wing);
  };
  assert.equal(owner._resumeSavedRail(), true);
  assert.equal(attempts, 1);
  assert.equal(owner._raidActor('raider'), null);
  assert.equal(state.entities.get(captured.id), captured);
  assert.equal(state.entities.get(remote.id), remote);
});

test('Continue resumes the claimed rail without building a page panel and re-speaks the live rescue verb', () => {
  const { state, owner } = host('claimed');
  const ob = state.onboarding;
  ob.claimed = { active: true, resolved: false, ids: { patrol: null, pickups: [] }, taken: false };
  owner._resumeMainTutorial = true;
  owner._spawnClaimedCast = () => {};
  assert.equal(owner._resumeSavedRail(), true);
  assert.equal(owner._injectStyle, undefined, 'the worker rail injects no page styles');
  assert.equal(owner._buildPanel, undefined, 'the worker rail builds no page panel or second card');
  assert.equal(ob.claimed.active, true);
  // No rescue verb is current, so the saved main beat's line re-speaks through the one voice.
  assert.equal(owner.spoken.at(-1), ob.beatAction);
});

test('an older save parked on the retired rescue shove resumes at the raider beat, reopened and staged', () => {
  const { state, owner } = host('rope');
  const record = owner.serialize();
  // The retired second rail's record, as an older build wrote it.
  record.rescue = { active: true, completed: false, current: 'shove', beats: { shove: { state: 'current' } } };
  owner.deserialize(record);
  const ob = state.onboarding;
  assert.equal(BEATS[ob.currentBeat].key, 'raider', 'the shove folded into the raider beat');
  assert.equal(ob.beatDoneAt.raider, undefined, 'the raider beat is reopened, never silently done');
  assert.equal(ob.castStaged, true, 'the raider beat stages its cast on resume');
  assert.equal(ob.rescue, undefined, 'the retired record is not carried forward');
  assert.equal(owner._buildPanel, undefined, 'no page panel is built on resume');
});

test('a raid beat with no live raider restages the lesson instead of waiting forever', () => {
  const { state, owner } = host('raider');
  const ob = state.onboarding;
  ob.raid = { active: true, ids: { raider: null, hauler: null, throwRock: null }, gunKills: 0 };
  let restaged = 0;
  owner._respawnRaidRaider = () => { restaged += 1; };
  owner._resolveRaidDone();
  assert.equal(restaged, 1, 'an empty raider slot restages (Continue wiped the ids)');
  // A dead occupant at the recorded id — a sweep that never emitted entity:killed — restages too.
  state.entities.set(20, { id: 20, alive: false });
  ob.raid.ids.raider = 20;
  owner._resolveRaidDone();
  assert.equal(restaged, 2, 'a dead occupant at the raider slot restages');
  // A resolved beat never restages, no matter the slot state.
  ob.beatDoneAt.raider = 50;
  ob.raid.ids.raider = null;
  owner._resolveRaidDone();
  assert.equal(restaged, 2);
});

test('contextual hints deferred under the rail voice replay after it releases', () => {
  const { state, owner } = host('seam');
  const emitted = [];
  owner.bus = { emit: (ev, p) => emitted.push([ev, p]) };
  owner._showHint('firstHub', 'Hubs are the working ports.');
  assert.equal(state.player.hints.firstHub == null, true, 'the rail owns the voice: nothing speaks');
  owner._drainHintQueue();
  assert.equal(state.player.hints.firstHub == null, true, 'still deferred while the rail is active');
  state.onboarding.active = false;
  owner._drainHintQueue();
  assert.equal(state.player.hints.firstHub, true, 'the owed hint lands after the rail releases');
  assert.deepEqual(emitted.map(([ev]) => ev), ['hud:firstUse']);
});

test('a trainer restage leaves the staged power situation standing', () => {
  const { state, owner } = host('marker');
  const removed = [];
  owner.helpers = { removeEntity: id => removed.push(id) };
  const prop = { id: 42, alive: true, data: { powerSituation: 'pull' } };
  state.entities.set(42, prop);
  owner._powerSitIds = [42];
  state.onboarding.powerSit = { next: 1, doneAt: {}, active: { power: 'pull', placedAtS: 0 }, nextAtS: 0 };
  owner._removeTrainingActors();
  assert.equal(prop.alive, true);
  assert.deepEqual(removed, [], 'power-situation props are not training actors');
  assert.deepEqual(owner._powerSitIds, [42], 'the situation record keeps its ids');
  assert.equal(state.onboarding.powerSit.active.power, 'pull');
});

test('a power situation whose props vanished requeues instead of blocking the ladder', () => {
  const { state, owner } = host('marker');
  const ob = state.onboarding;
  state.mode = 'flight'; // the ladder only runs in open flight
  state.entities.set(state.playerId, { id: state.playerId, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
  state.simTime = 90;
  ob.powerSit = { next: 1, doneAt: {}, active: { power: 'pull', placedAtS: 80 }, nextAtS: 0 };
  owner._powerSitIds = [42]; // id points at nothing: a Continue wiped the session-local props
  owner._tickPowerSituations(state);
  assert.equal(ob.powerSit.active, null);
  assert.equal(ob.powerSit.next, 0, 'the emptied setup requeues its power');
  assert.equal(ob.powerSit.nextAtS, 102, 'and waits the ordinary gap before re-placing');
});

test('a completed main beat waits for its successor rather than restaging its reward', () => {
  const { owner } = host('tether', true);
  const record = owner.serialize();
  assert.ok(record);
  const restored = host('thrust');
  restored.owner.deserialize(record);
  restored.state.onboarding.active = false;
  assert.equal(restored.owner._resumeSavedRail(), true);
  assert.deepEqual(restored.owner.entered, []);
  assert.deepEqual(restored.owner.spoken, []);
});

test('completed tutorials still hand Continue to the returning-pilot route', () => {
  const { state, owner } = host('choice', true);
  state.onboarding.finished = true;
  state.onboarding.active = false;
  assert.equal(owner.serialize(), null);
  assert.equal(owner._resumeSavedRail(), false);
});

test('Continue respects tutorial opt-out even when an unfinished rail was saved', () => {
  const record = host('seam').owner.serialize();
  const restored = host('thrust');
  restored.state.settings.gameplay.tutorialHints = false;
  restored.owner.deserialize(record);
  restored.state.onboarding.active = false;
  assert.equal(restored.owner._resumeSavedRail(), false);
  assert.deepEqual(restored.owner.entered, []);
});

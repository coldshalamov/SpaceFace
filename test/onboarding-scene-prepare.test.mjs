import assert from 'node:assert/strict';
import nodeTest from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { mulberry32 } from '../src/core/rng.js';
import { onboarding } from '../src/systems/onboarding.js';
import { CONTRACT_47A_B0_TAG } from '../src/systems/missionShared.js';
import { configureRacingCorridorSession } from '../src/world/racingCorridor.js';
import { stubElement } from './helpers/onboardingElement.mjs';

// The onboarding presenters reach for `document`; the stub lives only inside each test here so
// a shared-process run (--test-isolation=none) never inherits it in another file.
const DOCUMENT_STUB = {
  getElementById: () => null,
  querySelector: () => null,
  head: stubElement(),
  body: stubElement(),
  documentElement: null,
  createElement: () => stubElement(),
};

function test(name, fn) {
  return nodeTest(name, async (t) => {
    const had = Object.prototype.hasOwnProperty.call(globalThis, 'document');
    const prev = globalThis.document;
    globalThis.document = DOCUMENT_STUB;
    try {
      return await fn(t);
    } finally {
      if (had) globalThis.document = prev; else delete globalThis.document;
    }
  });
}

function boot(mode = 'loading') {
  const player = makeEntity({
    type: 'ship',
    team: 0,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    radius: 8,
    data: {},
  });
  player.id = 1;
  const rng = mulberry32(47);
  const rngStats = { draws: 0 };
  const state = {
    meta: { seed: 47 },
    simTime: 0,
    tick: 0,
    mode,
    settings: { gameplay: { tutorialHints: true } },
    playerId: 1,
    player: { hints: {}, targetId: null },
    entities: new Map([[1, player]]),
    entityList: [player],
    nextEntityId: 10,
    nav: {},
    combat: { attachments: { byId: {} } },
    world: { activeSector: { stations: [], gates: [] }, currentSectorId: 'sector_helios_prime' },
    story: { beatIndex: 0 },
    rng: () => {
      rngStats.draws += 1;
      return rng();
    },
  };
  const bus = createBus();
  const spawned = [];
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = state.nextEntityId++;
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (entity) entity.alive = false;
    },
    voice: {
      said: 0,
      say() { this.said += 1; return true; },
    },
  };
  const sys = Object.create(onboarding);
  const seen = { rescueStarted: 0, toast: 0, tutorialSay: 0 };
  bus.on('rescue:started', () => { seen.rescueStarted += 1; });
  bus.on('toast', () => { seen.toast += 1; });
  bus.on('tutorial:say', () => { seen.tutorialSay += 1; });
  sys.init({ state, bus, helpers, registry: null });
  return { bus, state, sys, helpers, spawned, seen, rngStats };
}

async function scenePrepared(h, payload = {}) {
  h.bus.emit('game:scenePrepared', payload);
  await Promise.resolve();
}

function rescueCast(h) {
  return h.state.entityList.filter((e) => e.data && e.data.rescue === true);
}

// FND-PLAY-ONE-OPENER (5c5db013b7): "The second (rescue) rail is folded into the five-beat
// rail and deleted" — the prepared cast is now the three-role opening cast (rock, derelict,
// asteroid) adopted as ob.openingCast; the six-role rescue funnel no longer exists.
test('scenePrepared while loading stages the three opening-cast roles quietly', async () => {
  const h = boot('loading');
  await scenePrepared(h);
  const cast = rescueCast(h);
  assert.equal(cast.length, 3);
  const roles = cast.map((e) => e.data.rescueRole).sort();
  assert.deepEqual(roles, ['asteroid', 'derelict', 'rock']);
  const byRole = Object.fromEntries(cast.map((e) => [e.data.rescueRole, e]));
  assert.equal(byRole.derelict.type, 'wreck');
  assert.equal(byRole.rock.type, 'asteroid');
  assert.equal(byRole.asteroid.type, 'asteroid');
  assert.equal(byRole.derelict._invulnUntil, Infinity);
  assert.equal(h.rngStats.draws, 1, 'the spec builder draws exactly its one roll');
  assert.equal(h.seen.rescueStarted, 0, 'no funnel event before real start');
  assert.equal(h.seen.toast, 0, 'no toast while loading');
  assert.equal(h.seen.tutorialSay, 0, 'no tutorial voice while loading');
  assert.equal(h.helpers.voice.said, 0, 'the voice helper is not spoken to');
  assert.equal(h.state.onboarding, undefined, 'preparation never installs onboarding UI state');
});

test('repeated scenePrepared joins the existing prepared cast without new draws', async () => {
  const h = boot('loading');
  await scenePrepared(h);
  const first = rescueCast(h).map((e) => e.id);
  await scenePrepared(h);
  await scenePrepared(h);
  const second = rescueCast(h).map((e) => e.id);
  assert.deepEqual(second, first, 'the same actor set is kept');
  assert.equal(h.rngStats.draws, 1, 'idempotent prepare never draws again');
  assert.equal(h.state.entityList.length, 4);
});

test('game:started adopts the prepared actors by exact reference', async () => {
  const h = boot('loading');
  await scenePrepared(h);
  const prepared = rescueCast(h);
  const preparedIds = prepared.map((e) => e.id).sort((a, b) => a - b);
  h.state.mode = 'flight';
  h.bus.emit('game:started', {});
  const openingCast = h.state.onboarding && h.state.onboarding.openingCast;
  assert.ok(openingCast, 'the opening cast is adopted');
  assert.equal(h.state.onboarding.active, true);
  assert.deepEqual(
    Object.values(openingCast).slice().sort((a, b) => a - b),
    preparedIds,
    'the adopted opening-cast ids are the prepared actors',
  );
  for (const [slot, id] of Object.entries(openingCast)) {
    const live = h.state.entities.get(id);
    assert.ok(live, `adopted actor still in the world: ${slot}`);
    assert.equal(prepared.includes(live), true, `same object reference adopted: ${slot}`);
  }
  assert.equal(h.rngStats.draws, 1, 'adoption never draws the cast roll again');
  assert.equal(h.state.onboarding.startedAt, h.state.simTime);
  assert.equal(h.state.onboarding.missingThree, undefined, 'the missing-three rail is gone');
  assert.ok(h.state.onboarding.storeSentence);
});

test('the opening latch guides the learner while Cold Start stays tracked', async () => {
  const h = boot('loading');
  const notices = [];
  h.helpers.voice.say = (notice) => { notices.push(notice); return true; };
  const sample = { pos: { x: 390, z: 0 } };
  const mission = { id: '47a', storyTag: CONTRACT_47A_B0_TAG, status: 'active', params: {} };
  h.state.missions = { active: [mission] };
  h.state.ui = { trackedMissionId: mission.id };
  h.sys.registry = { get: (name) => name === 'missions' ? { contract47aSampleSite: () => sample } : null };
  await scenePrepared(h);
  h.state.mode = 'flight';
  h.bus.emit('game:started', {});
  const tick = () => {
    h.state.simTime += 0.25;
    h.sys.update(0.25, h.state);
  };
  tick();
  const { rock } = h.state.onboarding.openingCast;
  const position = (id) => {
    const { x, z } = h.state.entities.get(id).pos;
    return { x, z };
  };
  assert.equal(h.state.nav.waypoint.label, 'Loose rock');
  assert.deepEqual(h.state.nav.waypoint.pos, position(rock));
  assert.equal(h.state.ui.trackedMissionId, mission.id);

  const course = { kind: 'nav', pos: sample.pos };
  h.state.nav.waypoint = course;
  tick();
  assert.equal(h.state.nav.waypoint, course);
  h.state.nav.waypoint = null;
  tick();
  assert.deepEqual(h.state.nav.waypoint.pos, position(rock));

  const attachments = h.state.combat.attachments.byId;
  attachments.line = { ownerId: h.state.playerId, targetId: rock, state: 'active' };
  h.bus.emit('tether:latched', { targetId: rock });
  tick();
  // ONE-OPENER rope beat: latching the rock turns the lesson line to the let-go cue,
  // spoken once, with the marker staying on the rock (no rescue swing funnel any more).
  assert.equal(h.state.nav.waypoint.markerId, 'onboarding:tether');
  assert.deepEqual(h.state.nav.waypoint.pos, position(rock));
  assert.equal(h.state.nav.waypoint.reason, '[F] again — let go.');

  delete attachments.line;
  h.bus.emit('tether:broke', { targetId: rock });
  tick();
  assert.deepEqual(h.state.nav.waypoint.pos, position(rock));
  assert.equal(h.state.ui.trackedMissionId, mission.id);
});

test('carve-outs: flight mode, scenario payload, hints off, and active runs skip prepare', async () => {
  const flying = boot('flight');
  await scenePrepared(flying);
  assert.equal(rescueCast(flying).length, 0, 'never prepares outside loading');

  const scenario = boot('loading');
  await scenePrepared(scenario, { scenario: '47a' });
  assert.equal(rescueCast(scenario).length, 0, 'scenario payloads keep their own cast');

  const hintless = boot('loading');
  hintless.state.settings.gameplay.tutorialHints = false;
  await scenePrepared(hintless);
  assert.equal(rescueCast(hintless).length, 0, 'tutorialHints:false stays silent');

  const survival = boot('loading');
  await scenePrepared(survival);
  assert.equal(rescueCast(survival).length, 3);
  const second = boot('loading');
  second.state.run = { kind: 'survival', phase: 'loadout' };
  await scenePrepared(second);
  assert.equal(rescueCast(second).length, 0, 'an active survival run owns its arena');

  const lab = boot('loading');
  lab.state.run = { kind: 'lab', phase: 'active' };
  await scenePrepared(lab);
  assert.equal(rescueCast(lab).length, 0, 'an active lab session owns its cast');

  const idleRun = boot('loading');
  idleRun.state.run = { kind: 'survival', phase: 'inactive' };
  await scenePrepared(idleRun);
  assert.equal(rescueCast(idleRun).length, 3, 'an inactive run envelope is an ordinary adventure boot');
});

test('temporary circuits never stage onboarding actors, objectives or first-use speech; Adventure still can', async () => {
  const h = boot('loading');
  h.state.world.sectors = { sector_helios_prime: { id: 'sector_helios_prime' } };
  configureRacingCorridorSession(h.state, true);
  let firstUses = 0;
  h.bus.on('hud:firstUse', () => { firstUses++; });
  await scenePrepared(h);
  assert.equal(h.spawned.length, 0, 'circuit admission does not warm or create the tutorial cast');
  assert.equal(h.rngStats.draws, 0);
  h.state.mode = 'flight';
  h.bus.emit('game:started', {});
  h.bus.emit('combat:damage', { isPlayer: true, brokeShield: true, attackerId: 99 });
  h.bus.emit('dock:range', { inRange: true });
  h.sys._sayTutorial('An opening line must not interrupt the grid.');
  h.sys.update(1, h.state);
  assert.equal(h.state.onboarding.active, false);
  assert.equal(h.spawned.length, 0);
  assert.equal(h.state.nav.waypoint?.onboarding, undefined);
  assert.deepEqual(h.state.player.hints, {}, 'circuit play does not spend Adventure hint receipts');
  assert.equal(firstUses, 0);
  assert.equal(h.seen.tutorialSay, 0);
  assert.equal(h.seen.toast, 0);
  assert.equal(h.helpers.voice.said, 0);
  assert.equal(h.seen.rescueStarted, 0);
  assert.equal(h.rngStats.draws, 0);
  assert.equal(h.state.settings.gameplay.tutorialHints, true, 'global tutorial preference stays enabled');

  configureRacingCorridorSession(h.state, false);
  h.state.mode = 'loading';
  await scenePrepared(h);
  assert.equal(rescueCast(h).length, 3, 'a subsequent ordinary Adventure still prepares its cast');
  h.state.mode = 'flight';
  h.bus.emit('game:started', {});
  assert.equal(h.state.onboarding.active, true);
  assert.ok(h.state.onboarding.openingCast, 'Adventure adopts the prepared opening cast');
});

test('a cancelled prepare never removes a reissued foreign same-id entity', async () => {
  const h = boot('loading');
  await scenePrepared(h);
  const cast = rescueCast(h);
  const rock = cast.find((e) => e.data.rescueRole === 'rock');
  const others = cast.filter((e) => e !== rock);
  rock.alive = false;
  const foreign = { id: rock.id, type: 'ship', alive: true, pos: { x: 5, z: 5 } };
  h.state.entities.set(rock.id, foreign);
  h.state.entityList.push(foreign);
  h.state.mode = 'flight';
  h.bus.emit('game:started', {});
  const openingCast = h.state.onboarding && h.state.onboarding.openingCast;
  assert.ok(openingCast, 'the opening cast still stages');
  assert.equal(h.state.entities.get(rock.id), foreign, 'the foreign same-id entity is never deleted');
  assert.equal(foreign.alive, true);
  for (const stale of others) {
    assert.equal(stale.alive, false, 'owned leftovers of the cancelled cast are removed');
  }
  assert.equal(h.state.entities.get(openingCast.rock).id, openingCast.rock);
});

test('teardown removes owned prepared actors; a stale descriptor cannot touch reissued ids', async () => {
  const h = boot('loading');
  await scenePrepared(h);
  const cast = rescueCast(h);
  h.sys._teardown();
  for (const actor of cast) {
    assert.equal(actor.alive, false, 'owned prepared actor removed');
  }
  assert.equal(h.sys._preparedCast, null);

  const second = boot('loading');
  await scenePrepared(second);
  const secondCast = rescueCast(second);
  const foreign = { id: secondCast[0].id, type: 'ship', alive: true };
  second.state.entities.set(secondCast[0].id, foreign);
  second.sys._teardown();
  assert.equal(foreign.alive, true, 'teardown never deletes a reissued foreign id');
});

test('a scenario game:started after a prepared scene discards the owned cast', async () => {
  const h = boot('loading');
  await scenePrepared(h);
  const cast = rescueCast(h);
  assert.equal(cast.length, 3);
  h.state.mode = 'flight';
  h.bus.emit('game:started', { scenario: '47a' });
  assert.equal(h.state.onboarding.openingCast, undefined, 'the harness keeps its own cast');
  for (const actor of cast) {
    assert.equal(actor.alive, false, 'the prepared cast does not leak into the harness world');
  }
  assert.equal(h.seen.rescueStarted, 0);
});

test('a second prepare after the world was rebuilt re-stages instead of trusting dead refs', async () => {
  const h = boot('loading');
  await scenePrepared(h);
  const first = rescueCast(h);
  h.state.entities.clear();
  h.state.entityList.length = 0;
  const player = makeEntity({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 8, data: {} });
  player.id = 1;
  h.state.entities.set(1, player);
  h.state.entityList.push(player);
  await scenePrepared(h);
  const second = rescueCast(h);
  assert.equal(second.length, 3, 'the new world gets its own cast');
  assert.equal(second.some((e) => first.includes(e)), false, 'no stale actor is revived');
  h.state.mode = 'flight';
  h.bus.emit('game:started', {});
  const openingCast = h.state.onboarding && h.state.onboarding.openingCast;
  assert.ok(openingCast && Object.values(openingCast).every((id) => id != null));
});

test('hints turned off after prepare releases the owned cast at start', async () => {
  const h = boot('loading');
  await scenePrepared(h);
  const cast = rescueCast(h);
  assert.equal(cast.length, 3);
  h.state.settings.gameplay.tutorialHints = false;
  h.state.mode = 'flight';
  h.bus.emit('game:started', {});
  for (const actor of cast) {
    assert.equal(actor.alive, false, 'an owned prepared actor is removed with its descriptor');
  }
  assert.equal(h.sys._preparedCast, null);
  assert.equal(h.state.onboarding.openingCast, undefined);
  assert.equal(h.seen.rescueStarted, 0);
});

test('a scene event whose run moved on before the deferred prepare stages nothing', async () => {
  const h = boot('loading');
  h.state.render = { admissionRunGeneration: 3 };
  h.bus.emit('game:scenePrepared', {});
  h.state.render.admissionRunGeneration = 4;
  await Promise.resolve();
  assert.equal(rescueCast(h).length, 0, 'a generation bump retires the queued prepare');

  const second = boot('loading');
  const firstPlayer = second.state.entities.get(1);
  second.bus.emit('game:scenePrepared', {});
  const replacement = makeEntity({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 8, data: {},
  });
  replacement.id = 1;
  second.state.entities.set(1, replacement);
  await Promise.resolve();
  assert.equal(rescueCast(second).length, 0, 'a player swap retires the queued prepare');
  assert.equal(second.state.entities.get(1) !== firstPlayer, true);
});

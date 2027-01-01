// Continue mid-lesson — a save written in the middle of ANY first-hour rail must
// resume with its actors restaged, its state restored, its voice re-armed, and a
// real completion path left standing. The worker rail owns no page panel/card; the
// HUD tracker + voice are the one visible route. Actor ids are session-local: the saved
// record deliberately carries empty id slots, so the restore (not the record)
// owns re-staging the world. A restore that returns "resumed" with no live
// lesson is the stranded-pilot bug this file pins.
// Run: node --test test/onboarding-continue-resume.test.mjs
import nodeTest from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { resolveDockRange } from '../src/core/dockRange.js';
import { makeEntity } from '../src/core/entity.js';
import { RESCUE_PROOF_SEED } from '../src/onboarding/rescueOpening.js';
import { BEATS, onboarding } from '../src/systems/onboarding.js';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';

function stubElement() {
  return {
    children: [],
    style: {},
    dataset: {},
    textContent: '',
    innerHTML: '',
    classList: { contains: () => false, add: () => {}, remove: () => {}, toggle: () => {} },
    appendChild() {},
    prepend() {},
    remove() {},
    setAttribute() {},
    getAttribute: () => null,
    hasAttribute: () => false,
    removeAttribute() {},
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    getBoundingClientRect: () => ({ width: 100, height: 20 }),
  };
}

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

function makeState() {
  const player = makeEntity({
    type: 'ship',
    team: 1,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    radius: 8,
    data: { weapons: [], combat: {}, ai: {} },
  });
  player.id = 1;
  return {
    meta: { seed: RESCUE_PROOF_SEED },
    simTime: 100,
    tick: 0,
    mode: 'flight',
    settings: { gameplay: { tutorialHints: true } },
    playerId: 1,
    player: { hints: {}, targetId: null },
    entities: new Map([[1, player]]),
    entityList: [player],
    nextEntityId: 10,
    nav: {},
    combat: { attachments: { byId: {} } },
    input: { boost: false, actions: {}, autoTargetPath: { active: false, drawing: false, points: [] } },
    world: { activeSector: { stations: [], gates: [] } },
    story: { beatIndex: 0 },
  };
}

function boot() {
  const bus = createBus();
  const state = makeState();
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
  };
  const sys = Object.create(onboarding);
  sys.init({ state, bus, helpers, registry: null });
  return { bus, state, sys, helpers, spawned };
}

function entityOf(h, id) {
  return id == null ? null : (h.state.entities.get(id) || null);
}
function alive(h, id) {
  const e = entityOf(h, id);
  return Boolean(e && e.alive !== false);
}
function tick(h, dt = 0.25) {
  h.sys.update(dt, h.state);
}
function advanceTime(h, s = 1) {
  h.state.simTime += s;
}
function tutorialLines(h) {
  return (h.state.onboarding.tutorialLog || []).map((entry) => entry.text);
}

// The minimum save slice shape: a live, unfinished rail with the fields
// serialize() reads. mutator() parks it mid-lesson before the round trip.
function saveMidRail(mutator) {
  const a = boot();
  a.state.onboarding = {
    active: true,
    finished: false,
    currentBeat: 0,
    beatDoneAt: {},
    firedFollowups: {},
    oreCollected: 0,
    trainingOre: 0,
    tetherReeled: false,
    tetherBreaks: 0,
    beatAction: '',
    startedAt: 0,
    raid: null,
    pace: null,
    powerSit: null,
  };
  mutator(a.state.onboarding, a);
  const record = a.sys.serialize();
  assert.ok(record, 'a mid-rail save must serialize a resume record');
  return JSON.parse(JSON.stringify(record));
}

function continueFrom(record) {
  const b = boot();
  b.sys.deserialize(JSON.parse(JSON.stringify(record)));
  b.bus.emit('save:loaded', {});
  return b;
}

// The record the retired rescue rail wrote: old saves still carry it.
function oldRescueRecord(current) {
  return { completed: false, current, beats: { [current]: { state: 'current' } }, ids: {} };
}

test('Continue restores the original version-1 first tether and restages its derelict', () => {
  const h = boot();
  h.state.world.currentSectorId = 'sector_helios_prime';
  h.sys.deserialize({
    version: 1, mainRailActive: true, active: true, currentBeat: 0,
    beatAction: 'Target the marked derelict.',
  });
  h.bus.emit('save:loaded', {});
  const ob = h.state.onboarding;
  assert.equal(BEATS[ob.currentBeat].key, 'rope');
  assert.ok(alive(h, h.sys._derelictId));
  assert.equal(ob.beatAction, 'Target the marked derelict.');
});

test('Continue resolves keyed beats and keeps the before-first-lesson sentinel', () => {
  const saved = saveMidRail((ob) => { ob.currentBeat = BEATS.findIndex((beat) => beat.key === 'raider'); });
  assert.equal(saved.version, 2);
  assert.equal(saved.currentBeatKey, 'raider');
  const h = continueFrom(saved);
  assert.equal(BEATS[h.state.onboarding.currentBeat].key, 'raider');
  const beforeFirst = saveMidRail((ob) => { ob.currentBeat = -1; });
  assert.equal(beforeFirst.currentBeatKey, null);
  for (const record of [beforeFirst, { version: 1, mainRailActive: true, active: true, currentBeat: -1 }]) {
    assert.equal(continueFrom(record).state.onboarding.currentBeat, -1);
  }
});

test('a save from the first moments comes back to the rock it left, not to a new wreck', async (t) => {
  // The pocket is staged while the game loads. Its first beat begins a few steps later.
  const h = await bootSimHost({ seed: 47, boot: { kind: 'adventure' } });
  t.after(() => h.dispose());
  await h.enterFlight();
  await h.step(4);
  const lesson = () => [...h.state.entities.values()]
    .filter((e) => e.data?.onboarding && e.alive !== false).map((e) => e.id).sort();
  const staged = lesson();
  const { rock } = h.state.onboarding.openingCast;
  assert.equal(h.state.onboarding.currentBeat, -1, 'the save is taken before the first beat');
  assert.equal((await h.reload()).ok, true);
  await h.step(60);
  assert.equal(BEATS[h.state.onboarding.currentBeat].key, 'rope');
  assert.equal(h.registry.get('onboarding')._derelictId, rock, 'the saved rock is still the one to rope');
  assert.deepEqual(lesson(), staged, 'no extra wreck beside it');
});

test('Continue away from first-pull home preserves the lesson until the player returns', () => {
  const record = saveMidRail((ob) => {
    ob.currentBeat = BEATS.findIndex((beat) => beat.key === 'rope');
    ob.tetherSectorId = 'sector_helios_prime';
    ob.tetherReeled = true;
  });
  const h = boot();
  h.state.world.currentSectorId = 'sector_ceres';
  h.sys.deserialize(record);
  h.bus.emit('save:loaded', {});
  assert.equal(h.state.onboarding.active, true);
  assert.equal(h.state.onboarding.tetherReeled, true);
  assert.equal(h.spawned.filter((entity) => entity.data?.kind === 'derelict').length, 0);
  assert.ok(!h.state.nav.waypoint?.onboarding);
  h.state.world.currentSectorId = 'sector_helios_prime';
  h.sys._resolveProximityDone();
  assert.ok(alive(h, h.sys._derelictId), 'the real lesson restages when home is reached');
  assert.equal(h.state.onboarding.tetherReeled, false, 'the fresh body requires a fresh reel');
});

test('Continue mid-raid restages the raid cast, then finishes the beat', () => {
  const raidBeat = BEATS.findIndex((b) => b.key === 'raider');
  const record = saveMidRail((ob) => {
    ob.currentBeat = raidBeat;
    ob.beatDoneAt = { rope: 50 };
    ob.beatAction = 'Rope the raider. Swing him into the rock.';
    ob.raid = {
      active: true,
      enteredAt: 60,
      ids: { raider: 31, hauler: 32, throwRock: 33, wing: 34 },
      lastWhipAt: null,
      gunKills: 0,
      strayKills: 0,
      wingDone: false,
    };
  });
  // The saved record must carry empty actor slots — ids are session-local.
  assert.equal(record.raid.ids.raider, null);

  const h = continueFrom(record);
  const ob = h.state.onboarding;
  assert.equal(ob.active, true, 'the rail re-arms on Continue');
  assert.equal(h.sys._panel, null, 'the worker rail builds no page panel or second card');
  assert.ok(ob.beatAction, 'the resumed instruction state is restored');
  assert.notEqual(h.sys._storyMode, true, 'story mode must not shadow a live rail');

  // The SAVED raid record survives — _enterBeat would have rebuilt it and
  // stamped enteredAt = simTime.
  assert.equal(ob.raid.active, true);
  assert.equal(ob.raid.enteredAt, 60, 'the saved raid record is preserved, not rebuilt');
  assert.ok(alive(h, ob.raid.ids.raider), 'a live raider is restaged');
  assert.ok(alive(h, ob.raid.ids.throwRock), 'the authored whip rock is restaged');
  assert.ok(alive(h, ob.raid.ids.hauler), 'the raid hauler is restaged');

  // An uncredited kill restages the raider and keeps the beat alive.
  const firstRaider = ob.raid.ids.raider;
  h.bus.emit('entity:killed', { id: firstRaider, killerId: 999, ownerId: 999 });
  assert.equal(ob.beatAction, 'The raider broke off.');
  assert.ok(ob.raid.ids.raider && ob.raid.ids.raider !== firstRaider, 'a fresh raider is staged');
  assert.ok(alive(h, ob.raid.ids.raider));

  // Whip-kill completion on the restaged cast still resolves the beat.
  const raider = entityOf(h, ob.raid.ids.raider);
  h.bus.emit('tether:latched', { targetId: raider.id });
  raider.vel.x = 200;
  raider.vel.z = 0;
  h.bus.emit('tether:released', { targetId: raider.id });
  assert.ok(ob.raid.lastWhipAt != null, 'the whip arm lands on the restaged raider');
  h.bus.emit('entity:killed', { id: raider.id, killerId: h.state.playerId });
  assert.ok(ob.beatDoneAt.raider != null, 'the resumed raid lesson can still complete');
});

test('an old save parked on a retired rescue verb resumes at the beat it folded into, reopened', () => {
  const landings = { swing: 'rope', shove: 'raider', grab: 'dock' };
  for (const [verb, key] of Object.entries(landings)) {
    const record = saveMidRail((ob) => {
      ob.currentBeat = 0;
      ob.beatDoneAt = { rope: 50 };
      ob.tetherReeled = true;
    });
    record.rescue = oldRescueRecord(verb);
    const h = continueFrom(record);
    const ob = h.state.onboarding;
    assert.equal(BEATS[ob.currentBeat].key, key, `${verb} resumes at ${key}`);
    assert.equal(ob.beatDoneAt[key], undefined, `${key} is asked again`);
    assert.equal(ob.rescue, undefined, 'the retired record is not carried forward');
    assert.equal(ob.active, true);
    assert.ok(ob.beatAction, `${key} has a line to follow`);
  }
});

test('Continue mid-tether rewinds a saved reel flag — the restaged derelict is a fresh body', () => {
  // OPENING-1: tether sits at index 2 in the Director's order (was 0 — the drill rail led).
  const record = saveMidRail((ob) => {
    ob.currentBeat = BEATS.findIndex((beat) => beat.key === 'rope');
    ob.beatDoneAt = { thrust: 10, brake: 20 };
    ob.tetherReeled = true; // saved progress on a wreck the restore cannot keep
  });

  const h = continueFrom(record);
  const ob = h.state.onboarding;
  assert.equal(ob.tetherReeled, false, 'a saved reel asks again on the fresh derelict');
  assert.ok(alive(h, h.sys._derelictId), 'the training derelict is restaged');
  assert.equal(h.sys._panel, null, 'the worker rail builds no page panel or second card');
  assert.equal(h.state.onboarding.active, true, 'the main rail resumes');
  assert.ok(alive(h, ob.openingCast.rock) && alive(h, ob.openingCast.derelict), 'the rock and its target are alongside');
  assert.equal(h.sys._derelictId, ob.openingCast.rock, 'the lesson points at the restaged rock');
});

test('an active power situation saved mid-setup re-queues instead of holding a phantom lesson', () => {
  // OPENING-1: the power ladder anchors to the dock beat's DONE, so an honest mid-setup save is
  // post-dock — a save at the ticket beat with the berth still live keeps the rail open while the
  // setup is requeued.
  const record = saveMidRail((ob) => {
    ob.currentBeat = BEATS.findIndex((b) => b.key === 'ticket');
    ob.beatDoneAt = { rope: 20, raider: 25, dock: 40 };
    ob.powerSit = { next: 1, doneAt: {}, active: { power: 'pull', placedAtS: 90 }, nextAtS: 0 };
  });
  assert.equal(record.powerSit.active.power, 'pull');

  const b = boot();
  b.state.ui = { docked: true };
  b.sys.deserialize(JSON.parse(JSON.stringify(record)));
  b.bus.emit('save:loaded', {});
  const h = b;
  const ob = h.state.onboarding;
  // Transient props never serialize: the restored situation owns no entities.
  assert.equal(h.sys._powerSitIds, null, 'the restore owns no phantom props');

  tick(h);
  const sit = ob.powerSit;
  assert.equal(sit.active, null, 'the unlanded situation is unwound, not silently held');
  assert.equal(sit.next, 0, 'the consumed index rewinds so the lesson is re-offered');
  assert.ok(sit.nextAtS > h.state.simTime - 1, 'the re-offer honours the placement gap');

  // After the gap (and outside the silence window) the lesson lands for real.
  advanceTime(h, 20);
  tick(h);
  assert.ok(Array.isArray(h.sys._powerSitIds) && h.sys._powerSitIds.length > 0,
    'the re-queued power situation actually stages props');
  assert.equal(sit.active.power, 'pull');
  const props = h.sys._powerSitIds.map((id) => entityOf(h, id));
  assert.ok(props.every((e) => e && e.data && e.data.powerSituation === 'pull'),
    'the staged props belong to the resumed pull lesson');
});

test('a lesson rock that vanishes is replaced, so the first throw is never owed to a ghost', () => {
  const h = continueFrom(saveMidRail((ob) => { ob.currentBeat = BEATS.findIndex((beat) => beat.key === 'rope'); }));
  const lost = h.sys._derelictId;
  assert.ok(alive(h, lost));
  entityOf(h, lost).alive = false;
  tick(h);
  assert.notEqual(h.sys._derelictId, lost);
  assert.ok(alive(h, h.sys._derelictId), 'a live rock takes its place');
  assert.equal(BEATS[h.state.onboarding.currentBeat].key, 'rope', 'the beat stays current');
});

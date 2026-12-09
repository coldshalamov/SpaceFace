// FB-114 — the first-hour rail and the pad tuning survive a save and a load.
//   1. A save written mid-rail resumes at the saved beat: the current step re-fires
//      its line, restages its props, and re-arms the waypoint — completed beats
//      never re-fire. The returning-pilot path (story mode + recap) is for rails
//      that had already finished.
//   2. controls.gamepad (override map, deadzone, invert) survives a settings
//      restore; the pad override map restores atomically like controls.bindings —
//      a slot that never rebound pad buttons does not inherit the live map.
// Run: node --test test/fb-onboarding-pad-save.test.mjs
import nodeTest from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { RESCUE_PROOF_SEED } from '../src/onboarding/rescueOpening.js';
import { freshRescueState } from '../src/onboarding/rescueOpening.js';
import { freshStoreSentenceState } from '../src/onboarding/storeSentence.js';
import { onboarding } from '../src/systems/onboarding.js';
import { save } from '../src/save/saveSystem.js';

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
    input: { boost: false, autoTargetPath: { active: false, drawing: false, points: [] } },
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
  const seen = { firsthour: [] };
  bus.on('firsthour:started', (p) => seen.firsthour.push({ event: 'firsthour:started', ...p }));
  sys.init({ state, bus, helpers, registry: null });
  return { bus, state, sys, helpers, spawned, seen };
}

// A mid-rail record: the rescue opening complete and the claimed gate stamped.
function midRailState() {
  const rescue = freshRescueState();
  rescue.completed = true;
  rescue.completedAt = 35;
  for (const key of Object.keys(rescue.beats)) {
    rescue.beats[key].state = 'done';
    rescue.beats[key].doneAt = 30;
  }
  return {
    active: true,
    finished: false,
    currentBeat: 6,
    beatDoneAt: { claimed: 60, raid: 55 },
    firedFollowups: {},
    oreCollected: 0,
    trainingOre: 0,
    tetherReeled: false,
    tetherBreaks: 0,
    beatAction: '',
    rescue,
    storeSentence: { ...freshStoreSentenceState(), shown: true, shownAt: 12 },
  };
}

function loadWith(h, record) {
  h.sys.deserialize(record == null ? record : JSON.parse(JSON.stringify(record)));
  h.bus.emit('save:loaded', {});
  return h.state.onboarding;
}

test('a mid-rail save resumes the main rail and carries no missing-three record', () => {
  const a = boot();
  a.state.onboarding = midRailState();
  const record = a.sys.serialize();
  assert.ok(record, 'a mid-rail save serializes');
  assert.equal(record.missingThree, undefined, 'the deleted rail writes nothing');

  const b = boot();
  const ob = loadWith(b, record);
  assert.equal(ob.missingThree, undefined);
  assert.equal(ob.active, true);
  assert.equal(b.spawned.some((e) => e.data && e.data.missingThree), false, 'no drill props are staged');
  assert.equal(b.seen.firsthour.length, 0);
  assert.notEqual(b.sys._storyMode, true);
});

test('a finished rail serializes nothing — the returning-pilot path owns the load', () => {
  const a = boot();
  a.state.onboarding = midRailState();
  a.state.onboarding.finished = true;
  a.state.onboarding.active = false;
  assert.equal(a.sys.serialize(), null);

  const b = boot();
  b.state.onboarding = { active: false, finished: true };
  const ob = loadWith(b, null);
  assert.equal(ob.active, false, 'an absent slice resets to the pre-begin baseline');
  assert.equal(ob.finished, false);
  assert.ok(ob.missingThree == null && ob.rescue == null,
    'a live rail cannot bleed into the load');
  assert.equal(b.sys._storyMode, true, 'the returning-pilot story tracker mounts');
});

test('pad overrides and deadzone survive a settings restore — bindings map restores atomically', () => {
  const src = Object.create(save);
  src.state = {
    simTime: 5,
    settings: {
      gameplay: {},
      controls: {
        bindings: { forward: ['KeyW'] },
        gamepad: {
          enabled: false,
          deadzone: 0.3,
          invertY: true,
          curve: 'expo',
          scheme: 'twinstick',
          bindings: { boost: ['pad5'] },
        },
      },
    },
  };
  const packed = src._serializeSettings();
  const roundTripped = JSON.parse(JSON.stringify(packed));

  const dst = Object.create(save);
  dst.state = {
    simTime: 0,
    settings: {
      gameplay: {},
      controls: {
        bindings: { forward: ['ArrowUp'] },
        gamepad: {
          enabled: true,
          deadzone: 0.12,
          invertY: false,
          scheme: 'drive',
          bindings: { aim: ['pad9'] }, // stale map the save must not union into
        },
      },
    },
  };
  dst._restoreSettings(roundTripped);
  const gp = dst.state.settings.controls.gamepad;
  assert.equal(gp.deadzone, 0.3, 'deadzone survives load');
  assert.equal(gp.invertY, true, 'invert survives load');
  assert.equal(gp.enabled, false, 'enabled flag survives load');
  assert.equal(gp.scheme, 'twinstick', 'scheme survives load');
  assert.deepEqual(gp.bindings, { boost: ['pad5'] },
    'the pad override map restores atomically — a stale chord never unions in');
});

test('an old save parked on a missing-three verb drops the record, its line and its Range pointer', () => {
  const a = boot();
  a.state.onboarding = midRailState();
  const record = a.sys.serialize();
  record.missingThree = { active: true, completed: false, current: 'well',
    beats: { well: { state: 'current', fails: 0, doneAt: null } } };
  record.beatAction = 'Drop a well. Pull the scrap.';
  const b = boot();
  b.state.onboarding = { ...(b.state.onboarding || {}), rangePromptActive: true, pointedAtRange: true,
    rangePrompt: 'old pointer', rangePromptRungId: 'well_pulls_light' };
  // Deserialize alone (no save:loaded re-fire) so the restore itself is what is judged.
  b.sys.deserialize(JSON.parse(JSON.stringify(record)));
  const ob = b.state.onboarding;
  assert.equal(ob.missingThree, undefined, 'the deleted rail is not carried forward');
  assert.equal(ob.beatAction, '', 'the old verb line is not shown');
  assert.equal(ob.rangePromptActive, false);
  assert.equal(ob.pointedAtRange, false);
  assert.equal(ob.rangePrompt, null);
  assert.equal(ob.rangePromptRungId, null, 'no Range pointer to the deleted rung');
});

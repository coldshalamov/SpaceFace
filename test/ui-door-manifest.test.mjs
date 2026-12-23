// FND-STRUCT-DOOR-UI: every interface mount declares its door, and the wrong door never
// mounts it. The manifest is the contract; syncUiDoorMounts is the production sync that
// enforces it at run boundaries; the named producers (comms gate, berth offer, ceres
// offer, pro-experiences frame, window title) read the same inSwarmRun predicate.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { inSwarmRun } from '../src/ui/swarmGlass.js';
import {
  UI_MOUNT_MANIFEST,
  resolveUiMountDoor,
  syncUiDoorMounts,
  uiDoorForState,
  uiMountIdsForState,
} from '../src/ui/uiRoot.js';
import { composeWindowTitle } from '../src/ui/windowTitle.js';
import { arenaGatesComms } from '../src/ui/comms.js';
import { resolveBerthOffer } from '../src/ui/flightHelm.js';
import { createCeresWinchingPrompt } from '../src/ui/ceresWinchingPrompt.js';
import { presentProExperiencesFrame } from '../src/features/proExperiencesBrowser.js';
import { fakeDom } from './helpers/fake-dom.mjs';
import { createWingmanRadial } from '../src/ui/wingmanRadial.js';

const ADVENTURE_IDS = [
  'proExperiences', 'nemesisComms', 'encounterChoicePrompt', 'aftermathChoicePrompt',
  'longBerthPrompt', 'crewPrompt', 'lawfulInspectionPrompt', 'wingmanRadial',
  'physicalJobsPrompt', 'blackFlagPrompt', 'logbookRecap', 'marketNews',
  'sectorLawPresenter', 'contactHailPrompt', 'flightHelmBerth', 'cargoBar',
  'cargoBag', 'cloakPill', 'ridePill', 'fieldBuild',
];

const swarmState = (overrides = {}) => ({
  mode: 'flight',
  run: { kind: 'survival', phase: 'active', ruleset: 'swarm', wave: 7, ...overrides },
});
const adventureState = () => ({ mode: 'flight', run: { kind: 'adventure', phase: 'inactive', ruleset: null } });

test('every manifest row declares a valid door, and the Adventure surface is adventure-only', () => {
  const byId = new Map(UI_MOUNT_MANIFEST.map((row) => [row.id, row]));
  for (const row of UI_MOUNT_MANIFEST) {
    assert.ok(['adventure', 'swarm', 'both'].includes(row.door), `${row.id} declares door ${row.door}`);
  }
  for (const id of ADVENTURE_IDS) {
    assert.equal(byId.get(id)?.door, 'adventure', `${id} is declared adventure`);
  }
  assert.equal(byId.get('swarmRunHud')?.door, 'swarm', 'the Swarm panel is swarm-only');
  assert.equal(byId.get('hud')?.door, 'both');
  assert.equal(byId.get('promptDeck')?.door, 'both');
});

test('a Swarm run mount list contains no Adventure id; an Adventure list contains no Swarm panel', () => {
  const swarmIds = uiMountIdsForState(swarmState());
  for (const id of ADVENTURE_IDS) {
    assert.equal(swarmIds.includes(id), false, `Swarm must not mount ${id}`);
  }
  assert.ok(swarmIds.includes('swarmRunHud'), 'Swarm mounts its run plate');
  assert.ok(swarmIds.includes('hud') && swarmIds.includes('promptDeck') && swarmIds.includes('comms'),
    'shared glass mounts in both doors');

  const adventureIds = uiMountIdsForState(adventureState());
  for (const id of ADVENTURE_IDS) {
    assert.ok(adventureIds.includes(id), `Adventure mounts ${id}`);
  }
  assert.equal(adventureIds.includes('swarmRunHud'), false, 'Adventure must not mount the Swarm panel');
});

test('a new module with no declared door defaults to Adventure only', () => {
  assert.equal(resolveUiMountDoor({ id: 'brandNewSurface' }), 'adventure');
  assert.equal(resolveUiMountDoor({ id: 'x', door: 'nonsense' }), 'adventure');
  assert.equal(uiDoorForState(swarmState()), 'swarm');
  assert.equal(uiDoorForState(adventureState()), 'adventure');
  assert.equal(uiDoorForState({}), 'adventure');
  const rows = [{ id: 'brandNewSurface' }, { id: 'sharedThing', door: 'both' }];
  assert.deepEqual(uiMountIdsForState(swarmState(), rows), ['sharedThing']);
  assert.deepEqual(uiMountIdsForState(adventureState(), rows), ['brandNewSurface', 'sharedThing']);
});

test('inSwarmRun is the one live-survival predicate, whatever the ruleset', () => {
  assert.equal(inSwarmRun(swarmState()), true);
  assert.equal(inSwarmRun(swarmState({ ruleset: 'scored' })), true, 'Gauntlet is still the Swarm door');
  assert.equal(inSwarmRun(swarmState({ ruleset: 'block' })), true);
  assert.equal(inSwarmRun(swarmState({ ruleset: null })), true);
  assert.equal(inSwarmRun(swarmState({ phase: 'ended' })), true, 'results still belong to the Swarm door');
  assert.equal(inSwarmRun(swarmState({ phase: 'inactive' })), false);
  assert.equal(inSwarmRun(adventureState()), false);
  assert.equal(inSwarmRun({}), false);
  assert.equal(inSwarmRun(null), false);
});

test('the production door sync mounts and tears down rows at the boundary, idempotently', () => {
  const calls = [];
  const host = {};
  const rows = {};
  for (const row of UI_MOUNT_MANIFEST) {
    if (row.door === 'both') continue;
    const id = row.id;
    rows[id] = {
      prop: id,
      door: row.door,
      mount: () => { calls.push(`mount:${id}`); host[id] = {}; },
      unmount: () => { calls.push(`unmount:${id}`); host[id] = null; },
    };
  }
  // As the old always-mount init left the glass: every row live at the menu.
  for (const id of [...ADVENTURE_IDS, 'swarmRunHud']) host[id] = {};

  const door = syncUiDoorMounts(host, rows, swarmState());
  assert.equal(door, 'swarm');
  for (const id of ADVENTURE_IDS) {
    assert.equal(host[id], null, `${id} torn down for Swarm`);
    assert.ok(calls.includes(`unmount:${id}`), `${id} unmount ran`);
  }
  assert.ok(host.swarmRunHud != null, 'Swarm panel mounted');

  calls.length = 0;
  syncUiDoorMounts(host, rows, swarmState());
  assert.deepEqual(calls, [], 'a second sync at the same door is a no-op');

  syncUiDoorMounts(host, rows, adventureState());
  assert.equal(host.swarmRunHud, null, 'Swarm panel torn down for Adventure');
  for (const id of ADVENTURE_IDS) assert.ok(host[id] != null, `${id} remounted for Adventure`);
});

test('the comms arena gate and the berth offer read the same door', () => {
  assert.equal(arenaGatesComms(swarmState(), {}), true);
  assert.equal(arenaGatesComms(swarmState({ ruleset: 'scored' }), {}), true);
  assert.equal(arenaGatesComms(adventureState(), {}), false);
  assert.equal(arenaGatesComms(swarmState({ phase: 'inactive' }), {}), false);

  const pick = { station: { id: 9 }, chosen: true };
  assert.equal(resolveBerthOffer(swarmState(), { pick }), null, 'no berth button in Swarm');
  const adv = { ...adventureState(), ui: {}, player: { targetId: 9 }, nav: null };
  assert.notEqual(resolveBerthOffer(adv, { pick }), null, 'the berth offer still lives in Adventure');
});

test('the window title names the round in a survival run and the sector in Adventure', () => {
  assert.equal(
    composeWindowTitle({ mode: 'flight', runKind: 'survival', ruleset: 'swarm', sectorName: 'Helios Prime', round: 7 }),
    'SpaceFace — Swarm · Round 7');
  assert.equal(
    composeWindowTitle({ mode: 'flight', runKind: 'survival', ruleset: 'scored', sectorName: 'Helios Prime', round: 3 }),
    'SpaceFace — Gauntlet · Round 3');
  assert.equal(
    composeWindowTitle({ mode: 'flight', runKind: 'survival', ruleset: 'swarm', sectorName: 'Helios Prime' }),
    'SpaceFace — Swarm', 'no round known yet: game and label, never the sector');
  assert.equal(
    composeWindowTitle({ mode: 'flight', runKind: 'adventure', sectorName: 'Helios Prime', round: 7 }),
    'Adventure — Helios Prime');
});

test('an Adventure offer frame in a Swarm run neither throws nor reaches the deck', () => {
  const bus = createBus();
  const state = {
    ...swarmState(),
    ui: {},
    playerId: 1,
    entities: new Map(),
    ceresWinchingOffer: { id: 'offer-1', headline: 'Hob', detail: 'Winch?', choices: [], playerLife: 1 },
  };
  const prompt = createCeresWinchingPrompt({ state, bus });
  try {
    assert.doesNotThrow(() => prompt.frame(), 'empty-choices Adventure offer in Swarm');
    state.ceresWinchingOffer = { id: 'offer-2', headline: 'Hob', detail: 'Winch?', choices: [{ id: 'close' }], playerLife: 1 };
    assert.doesNotThrow(() => prompt.frame(), 'choosable Adventure offer in Swarm');
  } finally {
    prompt.destroy();
  }
  // Adventure door keeps the same empty-offer discipline (no throw there either).
  const advBus = createBus();
  const advPrompt = createCeresWinchingPrompt({ state: { ...adventureState(), ui: {}, ceresWinchingOffer: state.ceresWinchingOffer }, bus: advBus });
  try {
    assert.doesNotThrow(() => advPrompt.frame());
  } finally {
    advPrompt.destroy();
  }
});

test('the wingman radial destroy unmounts it: no DOM, no toggle, no receipt paint', () => {
  // Same fake-DOM shape as fb-wing-order-refusal, plus a remove() and a bus whose
  // on() returns a real unsubscribe — the production door teardown depends on both.
  const doc = fakeDom();
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};
  doc.activeElement = null;
  const make = doc._make;
  const wrapped = (tag) => {
    const node = make(tag);
    node._qsCache = {};
    node.querySelector = (sel) => node._qsCache[sel] || (node._qsCache[sel] = make('span'));
    node.querySelectorAll = () => [];
    node.insertAdjacentHTML = () => {};
    node.removeEventListener = () => {};
    node.isConnected = true;
    node.remove = () => {
      const parent = node.parentNode;
      if (parent) { const i = parent.children.indexOf(node); if (i >= 0) parent.children.splice(i, 1); node.parentNode = null; }
    };
    return node;
  };
  doc.createElement = wrapped;
  const uiRoot = wrapped('div');
  uiRoot.id = 'ui-root';
  doc.head.appendChild(uiRoot);

  const handlers = new Map();
  const bus = {
    on(evt, fn) {
      const set = handlers.get(evt) || new Set();
      set.add(fn); handlers.set(evt, set);
      return () => set.delete(fn);
    },
    emit(evt, payload) { for (const fn of [...(handlers.get(evt) || [])]) fn(payload); },
  };
  const state = {
    mode: 'flight', ui: {}, player: { targetId: 'hostile-1' },
    automation: { fleet: [{ id: 'wing-a' }] },
  };
  const previousDocument = globalThis.document;
  globalThis.document = doc;
  try {
    const radial = createWingmanRadial({ bus, state });
    assert.equal(typeof radial.destroy, 'function', 'the radial can be torn down, not just closed');
    const overlay = doc.getElementById('sf-wingman-radial');
    assert.ok(overlay, 'dial DOM mounted for Adventure');

    radial.destroy();
    assert.equal(doc.getElementById('sf-wingman-radial'), null, 'dial DOM removed at teardown');
    assert.doesNotThrow(() => radial.destroy(), 'teardown is idempotent');

    bus.emit('ui:wingmanRadial');
    assert.equal(radial.isOpen, false, 'a torn-down radial cannot reopen in the Swarm door');
    bus.emit('wingOrder:blocked', { order: 'attack', reason: 'target_missing' });
    assert.equal(overlay.hidden, true, 'a torn-down radial cannot flash a receipt');
  } finally {
    globalThis.document = previousDocument;
  }
});

test('the pro-experiences frame refuses to present inside a Swarm run', () => {
  const bus = createBus();
  const state = { ...swarmState(), render: { scene: null, renderer: null } };
  assert.equal(presentProExperiencesFrame(state, bus, { bracket: { alpha: 0 } }), undefined);
  assert.doesNotThrow(() => presentProExperiencesFrame(state, bus, { bracket: { alpha: 0 } }));
});

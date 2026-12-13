// PLACES-1 — item 7 of INV-25 §4: arrival names the place, in the place's own voice.
// sectorArrivalPlate.js owns the sector's FIRST greeting bark (the shipped SECTOR_GREETING_BARKS
// table, picked through the same deterministic export the ambient hail reads) and its carve; the
// sector postcard is the ONE arrival card and prints that line under the name. This file pins:
//   • pure build — name + first bark for every authored sector, bare name for unknown ids;
//   • the carve — a real arrival speaks, a continuous handoff and the opening lessons do not;
//   • one card — the plate mounts nothing; the postcard prints the name once and the line once.
import assert from 'node:assert/strict';
import test from 'node:test';

import { SECTOR_GREETING_BARKS } from '../src/data/barks.js';
import { SECTORS } from '../src/data/sectors.js';
import {
  arrivalPlateFor,
  buildArrivalPlate,
  sectorArrivalPlate,
} from '../src/ui/sectorArrivalPlate.js';
import {
  getAuthoritativeInitOrder,
  getSystemCapability,
  isNodeSafeSystemId,
} from '../src/runtime/authoritativeSystemManifest.js';

// ── Pure builder ─────────────────────────────────────────────────────────────────────────────

test('PLACES-1.7: the plate is the sector\'s name plus its FIRST greeting bark', () => {
  const pallas = buildArrivalPlate('sector_pallas_drift');
  assert.equal(pallas.sectorId, 'sector_pallas_drift');
  assert.equal(pallas.name, 'Pallas Drift');
  assert.equal(pallas.line, 'The drift does not forgive a fat hull. Trim or tow.',
    'the first line of the shipped greeting barks, in the place\'s own voice');
  assert.equal(pallas.line, SECTOR_GREETING_BARKS.sector_pallas_drift[0]);

  // Every authored sector carries a name, and every sector with a bark table carries its
  // first line — all twenty-five shipped sectors are covered by the V-01 table.
  const sectorIds = new Set(SECTORS.map((s) => s.id));
  assert.equal(Object.keys(SECTOR_GREETING_BARKS).length, 25, 'the greeting table covers 25 sectors');
  for (const [sectorId, lines] of Object.entries(SECTOR_GREETING_BARKS)) {
    assert.ok(sectorIds.has(sectorId), `bark table names an authored sector ${sectorId}`);
    const plate = buildArrivalPlate(sectorId);
    assert.ok(plate.name && plate.name.length, `${sectorId} names itself`);
    assert.equal(plate.line, lines[0], `${sectorId} pins its first bark, deterministically`);
  }
});

test('PLACES-1.7: an unknown sector degrades to a bare name card, never throws', () => {
  const plate = buildArrivalPlate('sector_somewhere_far');
  assert.equal(plate.name, 'somewhere far');
  assert.equal(plate.line, null);
  assert.deepEqual(buildArrivalPlate(''), { sectorId: '', name: 'unknown sector', line: null });
});

// ── System behaviour: ONE arrival card ───────────────────────────────────────────────────────
// The plate used to mount its own name card while the sector postcard mounted another, so the
// sector's name printed twice, one card over the other (UI bench, flight-postcard). The postcard is
// now the one arrival surface: it prints the plate's greeting line under the sector name. The plate
// owns the line and its carve and records the arrival; it mounts nothing.

function makeHarness({ onboarding = null } = {}) {
  const listeners = new Map();
  const bus = {
    on: (name, fn) => { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(fn); },
    off: (name, fn) => { const all = listeners.get(name) || []; const at = all.indexOf(fn); if (at >= 0) all.splice(at, 1); },
    emit: (name, payload) => { for (const fn of [...(listeners.get(name) || [])]) fn(payload); },
  };
  const state = { simTime: 42, ui: {} };
  if (onboarding) state.onboarding = onboarding;
  const system = { ...sectorArrivalPlate };
  system.init({ bus, state });
  return { bus, state, system, emit: (payload) => bus.emit('sector:enter', payload) };
}

const flownPilot = { active: true, finished: false, beatDoneAt: { dock: 1, raider: 2 } };
const learningPilot = { active: true, finished: false, beatDoneAt: {} };

test('PLACES-1.7: a real arrival records the place and its own voice, and mounts no card of its own', () => {
  assert.equal(typeof globalThis.document, 'undefined');
  const { state, emit } = makeHarness({ onboarding: flownPilot });
  emit({ sectorId: 'sector_pallas_drift', sector: { id: 'sector_pallas_drift', name: 'Pallas Drift' } });
  const plate = state.ui.sectorArrival;
  assert.ok(plate, 'the arrival lands on additive UI state');
  assert.equal(plate.sectorId, 'sector_pallas_drift');
  assert.equal(plate.name, 'Pallas Drift');
  assert.equal(plate.line, SECTOR_GREETING_BARKS.sector_pallas_drift[0]);
  assert.equal(plate.t, 42, 'stamped with the enter sim time');
  assert.equal(typeof sectorArrivalPlate._render, 'undefined', 'the plate has no DOM card: the postcard is the one arrival card');
});

test('PLACES-1.7: a continuous handoff is cruise, not arrival; the opening lessons keep one voice', () => {
  const cruise = makeHarness({ onboarding: flownPilot });
  cruise.emit({ sectorId: 'sector_pallas_drift', continuous: true });
  assert.equal(cruise.state.ui.sectorArrival, undefined, 'continuous enters never write the arrival');
  assert.equal(arrivalPlateFor(cruise.state, { sectorId: 'sector_pallas_drift', continuous: true }), null);

  const lesson = makeHarness({ onboarding: learningPilot });
  lesson.emit({ sectorId: 'sector_pallas_drift' });
  assert.equal(lesson.state.ui.sectorArrival, undefined, 'the lessons keep the glass to one voice');
  assert.equal(arrivalPlateFor(lesson.state, { sectorId: 'sector_pallas_drift' }), null);
});

test('PLACES-1.7: destroy unpairs the sector:enter subscription', () => {
  const { state, emit, system } = makeHarness({ onboarding: flownPilot });
  system.destroy();
  emit({ sectorId: 'sector_pallas_drift' });
  assert.equal(state.ui.sectorArrival, undefined);
});

test('PLACES-1.7: the postcard is the one arrival card and prints the greeting line once, under the name', async () => {
  const { sectorPostcard } = await import('../src/ui/sectorPostcard.js');
  const made = [];
  const el = (tag) => {
    const node = { tagName: tag, children: [], className: '', textContent: '', attrs: {}, parentNode: null,
      setAttribute(k, v) { this.attrs[k] = String(v); },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; } };
    made.push(node);
    return node;
  };
  const hud = el('div');
  const prev = { document: globalThis.document, window: globalThis.window };
  globalThis.document = { createElement: el, getElementById: (id) => (id === 'hud' ? hud : null), body: hud,
    addEventListener() {}, removeEventListener() {} };
  globalThis.window = { setTimeout: () => 1, clearTimeout() {} };
  try {
    const listeners = new Map();
    const bus = { on: (n, fn) => { if (!listeners.has(n)) listeners.set(n, []); listeners.get(n).push(fn); },
      off() {}, emit: (n, p) => { for (const fn of listeners.get(n) || []) fn(p); } };
    const state = { simTime: 5, ui: {}, onboarding: flownPilot, world: {} };
    const postcard = { ...sectorPostcard };
    postcard.init({ bus, state });
    bus.emit('sector:enter', { sectorId: 'sector_pallas_drift' });
    const [card] = hud.children;
    assert.ok(card, 'the postcard mounts');
    assert.equal(hud.children.length, 1, 'one arrival card');
    const names = card.children.filter((c) => c.className === 'sf-postcard__name');
    assert.equal(names.length, 1, 'the sector name prints once');
    assert.equal(card.children[1].className, 'sf-postcard__voice', 'the greeting line sits under the name');
    assert.equal(card.children[1].textContent, `“${SECTOR_GREETING_BARKS.sector_pallas_drift[0]}”`);
    assert.equal(state.ui.sectorPostcard.voice, SECTOR_GREETING_BARKS.sector_pallas_drift[0]);

    bus.emit('sector:enter', { sectorId: 'sector_pallas_drift', continuous: true });
    assert.equal(hud.children.length, 0, 'a continuous handoff clears the old card and leaves the flight view free');
    assert.equal(state.ui.sectorPostcard.voice, null, 'the map record still follows the new sector');
    postcard.destroy();
  } finally {
    if (prev.document === undefined) delete globalThis.document; else globalThis.document = prev.document;
    if (prev.window === undefined) delete globalThis.window; else globalThis.window = prev.window;
  }
});

test('PLACES-1.7: the plate boots on the MAIN lane — a DOM card must never live in the worker lane', () => {
  // The worker lane is the production default (main.js). A DOM system that inits inside the
  // worker never mounts — workers have no document — so the lane posture is part of the
  // module's contract, not an implementation detail. The miningHud posture: nodeSafe and
  // domGuarded, which the presentation registry's own filter (presentationRegistry.js
  // isPresentation) selects for main-lane boot and the worker-lane list (nodeSafeOnly)
  // excludes.
  const cap = getSystemCapability('sectorArrivalPlate');
  assert.equal(cap.domGuarded, true, 'the plate is a main-lane DOM system');
  assert.equal(isNodeSafeSystemId('sectorArrivalPlate'), true);
  const workerLaneIds = getAuthoritativeInitOrder('production', { nodeSafeOnly: true });
  assert.ok(!workerLaneIds.includes('sectorArrivalPlate'),
    'the worker lane must not boot the plate — its DOM would be dead there');
  // And the presentation side: a domGuarded, nodeSafe system is exactly what the main-lane
  // presentation registry keeps (isPresentation: !nodeSafe || platform || domGuarded).
  assert.ok(!isNodeSafeSystemId('sectorArrivalPlate') || cap.phase === 'platform' || cap.domGuarded === true,
    'the presentation registry selects the plate for main-lane init');
});

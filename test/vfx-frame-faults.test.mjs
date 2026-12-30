// One broken effect costs only itself: the rest of the frame still runs (vfx/frameFaults.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import {
  createFrameFaults, FAULTS_BEFORE_REST, FIRST_REST_FRAMES, LONGEST_REST_FRAMES,
} from '../src/render/vfx/frameFaults.js';
import {
  BEFORE_CLOCK_STEPS, ISOLATED_STEPS, LIVE_STEPS, OPENING_HOLD_LIVE_STEPS, OPENING_HOLD_STEPS, runFrameSteps,
  WORLD_HELD_STEPS,
} from '../src/render/vfx/frameSteps.js';
import { buildVfxWakeTable, createVfxWakeRegistry } from '../src/render/vfx/vfxWakeRegistry.js';

const hush = (t) => ({
  errors: t.mock.method(console, 'error', () => {}).mock,
  warnings: t.mock.method(console, 'warn', () => {}).mock,
});

/** Drive either runner with first / broken / last and report which ran each frame. */
function rig(kind) {
  const host = { state: {}, _bad: { mesh: new THREE.Mesh() }, broken: true, ran: [] };
  const step = (id, extra) => ({ id, alwaysAwake: true, run: (h) => { h.ran.push(id); }, ...extra });
  const steps = [
    step('first'),
    step(`broken-${kind}`, { draws: ['_bad'], run: (h) => { h.ran.push('broken'); if (h.broken) throw new Error('bad body'); } }),
    step('last'),
  ];
  host._frameFaults = createFrameFaults();
  const registry = createVfxWakeRegistry({ updaters: steps, probes: {} }, host._frameFaults);
  host.frame = () => {
    host.ran = [];
    host._frameFaults.beginFrame();
    if (kind === 'steps') runFrameSteps(host, steps, {}); else registry.run(host, 1 / 60);
    return host.ran.join(' ');
  };
  return host;
}

for (const kind of ['steps', 'registry']) {
  test(`${kind}: a throwing step never stops the ones around it, and is rested, named and retried`, (t) => {
    const log = hush(t);
    const host = rig(kind);
    for (let i = 0; i < FAULTS_BEFORE_REST; i++) assert.equal(host.frame(), 'first broken last');
    assert.ok(log.errors.calls[0].arguments.join(' ').includes(`broken-${kind} failed`));
    assert.equal(log.warnings.callCount(), 1);
    assert.ok(log.warnings.calls[0].arguments.join(' ').includes(`broken-${kind} keeps failing`));
    assert.equal(host._bad.mesh.visible, false, 'its frozen picture is hidden');

    for (let i = 1; i < FIRST_REST_FRAMES; i++) assert.equal(host.frame(), 'first last');
    assert.equal(host.frame(), 'first broken last', 'tried again after the rest');
    assert.equal(host._bad.mesh.visible, false, 'still failing: hidden again at once');

    host.broken = false;
    for (let i = 1; i < FIRST_REST_FRAMES * 2; i++) assert.equal(host.frame(), 'first last', 'the second rest is longer');
    assert.equal(host.frame(), 'first broken last');
    assert.equal(host._bad.mesh.visible, true, 'recovered');
    assert.equal(host.frame(), 'first broken last');
  });

  test(`${kind}: a fault now and then never rests a step`, (t) => {
    const log = hush(t);
    const host = rig(kind);
    for (let i = 0; i < FAULTS_BEFORE_REST * 4; i++) {
      host.broken = i % 2 === 0;
      assert.equal(host.frame(), 'first broken last');
    }
    assert.equal(log.warnings.callCount(), 0);
    assert.equal(host._bad.mesh.visible, true);
  });
}

test('rests stop growing at the longest', (t) => {
  hush(t);
  const faults = createFrameFaults();
  for (let i = 0; i < FAULTS_BEFORE_REST + 10; i++) faults.failed('capped', new Error('x'), {});
  let rested = 0;
  do { faults.beginFrame(); rested++; } while (faults.resting('capped'));
  assert.equal(rested, LONGEST_REST_FRAMES);
});

test('an unreadable wake source keeps its updaters awake and spares the others', (t) => {
  hush(t);
  const ran = [];
  const registry = createVfxWakeRegistry({
    probes: { torn: { kind: 'while', read: () => { throw new Error('torn state'); } } },
    updaters: [
      { id: 'a', wakeWhile: ['torn'], run: () => ran.push('a'), idle: () => true },
      { id: 'b', alwaysAwake: true, run: () => ran.push('b') },
    ],
  });
  const host = { state: {} };
  registry.run(host, 1 / 60);
  registry.run(host, 1 / 60);
  assert.deepEqual(ran, ['a', 'b', 'a', 'b']);
});

test('a step id names one effect: the lists and the wake table share only the cable', () => {
  const lists = [ISOLATED_STEPS, OPENING_HOLD_STEPS, OPENING_HOLD_LIVE_STEPS, BEFORE_CLOCK_STEPS, WORLD_HELD_STEPS, LIVE_STEPS];
  const byId = new Map();
  for (const list of lists) {
    assert.equal(new Set(list.map((step) => step.id)).size, list.length);
    for (const step of list) {
      assert.equal(byId.get(step.id) ?? step, step, `${step.id} is one step`);
      byId.set(step.id, step);
    }
  }
  const shared = buildVfxWakeTable().updaters.map((updater) => updater.id).filter((id) => byId.has(id));
  assert.deepEqual(shared, ['tetherCable']);
});

test('in the real effects frame a broken early effect leaves beams, explosions and particles running', (t) => {
  const log = hush(t);
  const texture = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const flipbookTextures = {
    fire: texture(), smoke: texture(), ring: texture(), spark: texture(), rupture: texture(), motion: texture(),
  };
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6, hull: 100, hullMax: 100,
  };
  const state = {
    playerId: 1, tick: 1, simTime: 1, mode: 'flight', player: {},
    entities: new Map([[1, player]]), entityList: [player],
    settings: { video: {}, accessibility: {} }, render: { scene: new THREE.Scene() },
  };
  const system = Object.create(vfx);
  system.init({ state, bus: createBus(), helpers: { player: () => player },
    vfxTextures: { flipbookTextures, owns: () => true } });
  t.after(() => system.destroy());
  for (let i = 0; i < 3; i++) system.update(1 / 60);
  assert.equal(log.errors.callCount(), 0, 'a healthy frame has no faults');

  const calls = { beams: 0, explosions: 0, particles: 0 };
  const count = (owner, method, key) => {
    const real = owner[method];
    owner[method] = function counted(...args) { calls[key]++; return real.apply(this, args); };
  };
  count(system._combatBeams, 'applyCombatFrame', 'beams');
  count(system._explosions, 'update', 'explosions');
  count(system, '_updateTransientMatter', 'particles');
  system._weaponPresenter.update = () => { throw new Error('bad bolt'); };
  system._runOverlayQuartet = () => { throw new Error('bad overlay'); };
  const total = FAULTS_BEFORE_REST + 5;
  for (let i = 0; i < total; i++) system.update(1 / 60);
  assert.deepEqual(calls, { beams: total, explosions: total, particles: total });
  const reported = log.errors.calls.map((call) => call.arguments.join(' ')).join('\n');
  assert.match(reported, /weaponPresenter failed/);
  assert.match(reported, /overlayQuartet failed/);
  assert.ok(system._weaponPresenter.getOwnerRoots().every((root) => !root.visible), 'its frozen bolts are hidden');
});

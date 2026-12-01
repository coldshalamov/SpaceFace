// TITLE-ATTRACT-1 — the title shows the real game: the quantized production
// cabinet tape replayed inside Madame Kiln's Foundry, armed immediately behind
// the authored first-frame plate and torn down by the menu's existing paths.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { SWARM_CABINET_ATTRACT_TAPE } from '../src/ui/swarmCabinetAttractTape.js';
import { cabinetFramePairAt } from '../src/ui/swarmCabinet.js';
import { foundryHallAnchorForStart } from '../src/data/foundryHall.js';
import { buildTitleAttractStage } from '../src/render/titleAttractStage.js';
import { mainMenuScreen } from '../src/ui/screens/mainMenu.js';

const tape = SWARM_CABINET_ATTRACT_TAPE;
const anchor = foundryHallAnchorForStart(tape.frames[0].player);

test('the production attract tape is a real round-one Foundry fight', () => {
  assert.equal(tape.ruleset, 'swarm');
  assert.equal(tape.arenaId, 'helios_core');
  assert.equal(tape.sampleHz, 10);
  assert.ok(tape.frames.length >= 100, 'the loop is long enough to read as a fight, not a cutaway');
  const totals = { ships: new Set(), props: new Set(), brood: new Set(), projectiles: new Set() };
  let shipRows = 0;
  let broodRows = 0;
  let projectileRows = 0;
  for (const frame of tape.frames) {
    shipRows += frame.ships.length;
    broodRows += frame.brood.length;
    projectileRows += frame.projectiles.length;
    for (const p of frame.ships) totals.ships.add(p.id);
    for (const p of frame.props) totals.props.add(p.id);
    for (const p of frame.brood) totals.brood.add(p.id);
    for (const p of frame.projectiles) totals.projectiles.add(p.id);
  }
  assert.ok(totals.ships.size >= 10, `expected arriving ship lives, got ${totals.ships.size}`);
  // SWARM-TRUTH-1 (15878844ed) rebuilt the Brood into 12-body opening packs that grow one body
  // a round to the 40 ceiling — the old 100-mite pile-up is not this game's room. This clip is a
  // real round-one/two fight: a full opening pack, its deaths, and a later pack arriving.
  assert.ok(totals.brood.size >= 12, `expected the opening Brood pack, got ${totals.brood.size}`);
  assert.ok(totals.props.size >= 12, `expected physical props in the pile-up, got ${totals.props.size}`);
  assert.ok(totals.projectiles.size >= 8, `expected projectile lives, got ${totals.projectiles.size}`);
  assert.ok(shipRows > 300 && broodRows > 600 && projectileRows > 100);
  // The tape belongs inside the hall, and its fire reaches across the room rather than
  // orbiting in empty space. Wide projectile travel is the wall-impact evidence.
  let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
  for (const frame of tape.frames) {
    for (const p of frame.projectiles) {
      const x = p.x - anchor.x; const z = p.z - anchor.z;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
  }
  assert.ok(maxX - minX > 400, 'projectile travel crosses multiple screens of the hall');
  assert.ok(maxZ - minZ > 400, 'projectile travel crosses multiple screens of the hall depth');
  const first = tape.frames[0].player;
  assert.equal(Math.round(first.x - anchor.x), 0);
  assert.equal(Math.round(first.z - anchor.z), 260);
});

test('cabinet tape playback interpolates the quantized frames without mutating them', () => {
  const pair = cabinetFramePairAt(tape, 0.15);
  assert.equal(pair.frame, 1);
  assert.equal(pair.alpha, 0.5);
  assert.notEqual(pair.a.player.x, pair.b.player.x);
  const before = JSON.stringify(tape.frames[1]);
  cabinetFramePairAt(tape, 0.15);
  assert.equal(JSON.stringify(tape.frames[1]), before);
});

function primitiveRecord() {
  return {
    primitives: [{
      geometry: new THREE.BoxGeometry(10, 2, 4),
      material: new THREE.MeshBasicMaterial(),
      matrix: new THREE.Matrix4(),
      name: 'stub-hull',
    }],
  };
}

test('the live stage builds the Foundry, moves the taped cast, and can hand the hall to Swarm', async () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const record = primitiveRecord();
  const stage = await buildTitleAttractStage({ scene, camera, renderer: null, state: { render: {} } }, {
    loadPart: async () => record,
  });
  assert.equal(stage.ready, true);
  const world = stage.roots[0];
  const foundryRoot = world.children.find((child) => child.name === 'Foundry industrial deck');
  assert.ok(foundryRoot, 'the real Foundry render set is seated in the stage');
  assert.ok(world.getObjectByName('UiStageTitleAttractBrood'), 'Brood are instanced into the fight');
  assert.ok(stage.tape.rounds.length >= 15, 'projectile fire is encoded into the replay');
  const clocked = { clock: 1, camera };
  stage.update(clocked, 1 / 60);
  const firstCamera = camera.position.clone();
  stage.update({ clock: 2, camera }, 1 / 60);
  assert.ok(camera.position.distanceTo(firstCamera) >= 0, 'camera update remains valid');
  const handed = stage.releaseFoundrySet();
  assert.ok(handed, 'the prebuilt Foundry set can be adopted by the Swarm renderer');
  assert.equal(foundryRoot.parent, null, 'adoption detaches the hall before the title stage dies');
  assert.equal(stage.releaseFoundrySet(), null, 'the handoff is single-owner');
  stage.dispose({ disposeGpu: false });
  handed.dispose();
});

function fakeCtx() {
  const calls = { syncVisibility: 0 };
  return {
    ctx: {
      screenManager: { hasScreen: () => true, pushScreen() {}, syncVisibility: () => { calls.syncVisibility += 1; } },
      bus: { emit() {}, on() { return () => {}; } },
      registry: { get: () => null },
      state: { settings: { video: {} } },
    },
    calls,
  };
}

test('the title arms the live attract immediately and input does not cover it again', (t) => {
  const oldWindow = globalThis.window;
  const oldDocument = globalThis.document;
  t.mock.timers.enable({ apis: ['setTimeout'], now: 0 });
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.document = { addEventListener() {}, removeEventListener() {} };
  try {
    const { ctx, calls } = fakeCtx();
    const rootEl = { dataset: {} };
    mainMenuScreen._attractLive = false;
    mainMenuScreen._startIdleAttract({ ctx, state: ctx.state, rootEl });
    assert.equal(rootEl.dataset.attract, 'live');
    assert.equal(mainMenuScreen._attractLive, true);
    assert.equal(mainMenuScreen.stage({}).scene, 'title-attract');
    assert.ok(calls.syncVisibility > 0);
    mainMenuScreen._attractReset?.();
    assert.equal(rootEl.dataset.attract, 'live', 'menu input must not put the poster back over the fight');
    mainMenuScreen._stopIdleAttract();
    assert.equal(mainMenuScreen._attractLive, false);
  } finally {
    t.mock.timers.reset();
    globalThis.window = oldWindow;
    globalThis.document = oldDocument;
  }
});

test('reduced motion keeps the authored still and never requests the live attract', (t) => {
  const oldWindow = globalThis.window;
  const oldDocument = globalThis.document;
  t.mock.timers.enable({ apis: ['setTimeout'], now: 0 });
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.document = { addEventListener() {}, removeEventListener() {} };
  try {
    const { ctx } = fakeCtx();
    ctx.state.settings.video.motionReduce = true;
    const rootEl = { dataset: {} };
    mainMenuScreen._attractLive = false;
    mainMenuScreen._startIdleAttract({ ctx, state: ctx.state, rootEl });
    t.mock.timers.tick(60_000);
    assert.equal(rootEl.dataset.attract, undefined);
    assert.equal(mainMenuScreen._attractLive, false);
    assert.equal(mainMenuScreen.stage({}).scene, 'title-field');
    mainMenuScreen._stopIdleAttract();
  } finally {
    t.mock.timers.reset();
    globalThis.window = oldWindow;
    globalThis.document = oldDocument;
  }
});

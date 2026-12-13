// fh2-x-read-the-enemy: one camera zoom, readable hostiles, bolts smaller than the hulls that fire them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createGameState } from '../src/core/gameState.js';
import {
  composeChaseZoom,
  createChaseCamera,
  readableHullZoomCeiling,
  resolveDoorZoom,
  HOSTILE_HULL_MIN_SCREEN_FRACTION,
  SWARM_CHASE_ZOOM,
} from '../src/render/camera.js';
import { DEFAULT_ZOOM } from '../src/render/tabletopPolicy.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import {
  BOLT_MAX_LENGTH_WU,
  BOLT_MAX_WIDTH_WU,
  SMALLEST_FIGHTER_LENGTH_WU,
} from '../src/render/weapons/pixelFloor.js';

const viewport = { innerWidth: 1280, innerHeight: 720 };

function makeFlight(run) {
  const state = createGameState(4242);
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, prevPos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, rot: 0, radius: 10, data: {}, flags: {} };
  state.mode = 'flight';
  state.playerId = 1;
  state.entities.set(1, player);
  state.entityList.push(player);
  state.run = run;
  state.input = { moveX: 0, moveZ: 0, actions: {} };
  state.render = {};
  state.settings.video.fov = 50;
  const camera = createChaseCamera(state, viewport);
  const follow = () => camera.follow(1 / 60, 1, undefined, undefined, 1 / 60);
  return { state, camera, follow, player };
}

const swarmRun = () => ({ kind: 'survival', ruleset: 'swarm', wave: 2, phase: 'active', retireToken: 1 });

test('each door has one default: Swarm stands at 184 WU, Adventure keeps the 144 chase', () => {
  assert.equal(SWARM_CHASE_ZOOM, 184);
  assert.equal(resolveDoorZoom({ run: swarmRun() }), 184);
  assert.equal(resolveDoorZoom({ run: { kind: 'adventure', phase: 'active' } }), DEFAULT_ZOOM);
  assert.equal(resolveDoorZoom({}), DEFAULT_ZOOM);
});

test('the camera installs the Swarm distance on entry, the wheel choice sticks per door, Adventure comes back', () => {
  const { state, camera, follow } = makeFlight({ kind: 'adventure', phase: 'active' });
  follow();
  assert.equal(state.camera.zoom, DEFAULT_ZOOM, 'Adventure keeps its request');
  state.run = swarmRun();
  follow();
  assert.equal(state.camera.zoom, SWARM_CHASE_ZOOM, 'a live Swarm run opens at its own distance');
  camera.applyZoomCommand({ delta: 30 });
  follow();
  assert.equal(state.camera.zoom, SWARM_CHASE_ZOOM + 30, 'the wheel still works in the run');
  state.run = { kind: 'adventure', phase: 'active' };
  follow();
  assert.equal(state.camera.zoom, DEFAULT_ZOOM, 'leaving the run gives Adventure its own frame back');
  state.run = swarmRun();
  follow();
  assert.equal(state.camera.zoom, SWARM_CHASE_ZOOM + 30, "the pilot's Swarm choice sticks for the session");
});

test('wideners do not stack: the frame opens to the largest one that asks', () => {
  // A group fit at 2x and a speed opening at 1.4x used to multiply to 2.8x.
  assert.equal(composeChaseZoom(184, 368, 1.4, 1, 1), 368);
  assert.equal(composeChaseZoom(184, 184, 1.4, 1, 1), 184 * 1.4);
  assert.equal(composeChaseZoom(184, 184, 1.1, 2.35, 1), 184 * 2.35, 'the build view is one opening, not a product');
  // The idle tighten (fit below base) still scales with an opening, continuous at fit = 1.
  assert.equal(composeChaseZoom(144, 144 * 0.85, 1, 1, 1), 144 * 0.85);
  assert.ok(Math.abs(composeChaseZoom(144, 144 * 0.9999, 1.3) - composeChaseZoom(144, 144, 1.3)) < 0.05);
});

test('the one floor: automatic widening never takes the median hostile under 28 px at 720p', () => {
  const r = 12;
  const ceiling = readableHullZoomCeiling(r, 50);
  // Diameter over the screen height at that distance is exactly the 28 px share of 720.
  const share = (2 * r) / (2 * ceiling * Math.tan(25 * Math.PI / 180));
  assert.ok(Math.abs(share - HOSTILE_HULL_MIN_SCREEN_FRACTION) < 1e-9);
  assert.ok(Math.abs(share * 720 - 28) < 1e-6);
  assert.equal(composeChaseZoom(184, 900, 2.5, 1, 1, ceiling), ceiling, 'a Line fit past the floor is clamped');
  assert.equal(composeChaseZoom(184, 528, 2.5, 1, 1, ceiling), 528, 'a group fit and overspeed open to the larger, not the product');
  assert.equal(readableHullZoomCeiling(0, 50), Infinity, 'no hostile, no ceiling');
  // The pilot's own base always wins over the floor: the wheel is never overruled.
  assert.equal(composeChaseZoom(330, 330, 1, 1, 1, 200), 330);
});

test('the live chase camera clamps a stacked opening at the readable-hull ceiling', () => {
  const { state, follow } = makeFlight(swarmRun());
  // A ring of small hostiles locked on the player at the group-fit edge pulls the fit wide.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const id = 100 + i;
    const ent = { id, type: 'ship', alive: true, team: 1, hull: 50, radius: 5,
      pos: { x: Math.cos(a) * 420, z: Math.sin(a) * 420 }, prevPos: { x: Math.cos(a) * 420, z: Math.sin(a) * 420 },
      vel: { x: 0, z: 0 }, rot: 0, data: { combat: { targetId: 1 } }, flags: {} };
    state.entities.set(id, ent);
    state.entityList.push(ent);
  }
  for (let i = 0; i < 240; i++) follow();
  const ceiling = readableHullZoomCeiling(5, 50);
  assert.ok(state.camera.displayedZoom > SWARM_CHASE_ZOOM + 20, 'the pack really did ask for a wider frame');
  assert.ok(state.camera.displayedZoom <= ceiling + 1e-6,
    `displayed ${state.camera.displayedZoom.toFixed(1)} WU stays inside the ${ceiling.toFixed(1)} WU readable-hull ceiling`);
  // The pack dies at once: the ceiling lifts at the framing's zoom slew, never in one frame.
  for (let i = 0; i < 9; i++) state.entities.get(100 + i).alive = false;
  let last = state.camera.displayedZoom;
  let worst = 0;
  for (let i = 0; i < 120; i++) {
    follow();
    worst = Math.max(worst, Math.abs(state.camera.displayedZoom - last));
    last = state.camera.displayedZoom;
  }
  assert.ok(worst <= 330 / 60 + 1e-6, `no zoom pop when the hostiles go (worst step ${worst.toFixed(2)} WU)`);
});

test('a bolt is smaller than the smallest fighter that fires it', () => {
  const wasp = ENEMY_TYPES.find((def) => def.id === 'wasp_swarmer');
  assert.ok(SMALLEST_FIGHTER_LENGTH_WU <= wasp.collisionRadius * 2, 'sized from the drawn Wasp, inside its collision disc');
  assert.ok(BOLT_MAX_LENGTH_WU <= 0.6 * SMALLEST_FIGHTER_LENGTH_WU + 1e-9);
  assert.ok(BOLT_MAX_WIDTH_WU < BOLT_MAX_LENGTH_WU);
  // The cap lands after the pixel floors in the one bolt shader, so a bolt shrinks with the hulls.
  const shader = readFileSync(new URL('../src/render/weapons/energyBoltPool.js', import.meta.url), 'utf8');
  assert.match(shader, /float dash = min\(max\(max\(aBoltSize\.x, smear\), worldPerPx \* uMinLengthPixels\), uMaxLengthWorld\);/);
  assert.match(shader, /min\(max\(aBoltSize\.y \* ballisticWidth, worldPerPx \* minPixels\), uMaxWidthWorld\)/);
});

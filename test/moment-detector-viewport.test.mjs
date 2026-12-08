// The moment framing gate measures a viewport supplied by its helpers. The simulation runs in a
// worker with no DOM, so the gate must never read `window` itself; replays that pass no helpers
// keep the old "no framing guarantee" answer of false.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { momentDetector } from '../src/systems/momentDetector.js';

const TRICK = { metrics: { referenceCruise: 100 } };

// Screen mapping is intentionally world-as-pixels so each assertion reads the raw numbers.
function screenOf(pos) {
  return { x: pos.x, y: pos.z, onScreen: true };
}

// Baseline entities sit well inside the 8%/92% safe frame at every viewport in these tests.
// `edgePos` adds one entity at a chosen screen position; it is the only variable.
function makeHost({ viewport, edgePos, withViewport = true, withProjector = true } = {}) {
  const state = createGameState(10);
  state.mode = 'flight';
  state.playerId = 0;
  state.entities.set(0, { id: 0, pos: { x: 200, z: 100 }, vel: { x: 0, z: 0 }, radius: 6 });
  state.entities.set(1, { id: 1, pos: { x: 250, z: 100 }, vel: { x: 0, z: 0 }, radius: 6 });
  if (edgePos) state.entities.set(2, { id: 2, pos: { x: edgePos.x, z: edgePos.z }, vel: { x: 0, z: 0 }, radius: 6 });
  const system = Object.create(momentDetector);
  system.state = state;
  system.helpers = {};
  if (withProjector) system.helpers.worldToScreen = screenOf;
  if (withViewport) system.helpers.viewportSize = () => viewport;
  return system;
}

test('no viewportSize helper means no framing guarantee, exactly like the retired window guard', () => {
  assert.equal(makeHost({ withViewport: false })._framingSafe(TRICK), false);
  assert.equal(makeHost({ viewport: null })._framingSafe(TRICK), false);
  assert.equal(makeHost({ viewport: { width: Number.NaN, height: 200 } })._framingSafe(TRICK), false);
  assert.equal(makeHost({ viewport: { width: 390 } })._framingSafe(TRICK), false);
});

test('a missing worldToScreen helper still refuses before reading the viewport', () => {
  const system = makeHost({ viewport: { width: 1920, height: 1000 }, withProjector: false });
  assert.equal(system._framingSafe(TRICK), false);
});

test('the safe frame is measured in the supplied width and height', () => {
  // x 380 is outside 92% of 390 (358.8) but inside 92% of 1920 (1766.4): same projection,
  // different supplied width.
  assert.equal(makeHost({ viewport: { width: 390, height: 200 }, edgePos: { x: 380, z: 100 } })._framingSafe(TRICK), false);
  assert.equal(makeHost({ viewport: { width: 1920, height: 200 }, edgePos: { x: 380, z: 100 } })._framingSafe(TRICK), true);
  // y 190 is outside 92% of 200 (184) but inside the tall 1000-high glass: the height leg.
  assert.equal(makeHost({ viewport: { width: 1920, height: 200 }, edgePos: { x: 500, z: 190 } })._framingSafe(TRICK), false);
  assert.equal(makeHost({ viewport: { width: 1920, height: 1000 }, edgePos: { x: 500, z: 190 } })._framingSafe(TRICK), true);
});

test('the gate reads only its helpers: a normal viewport with everything on glass is safe', () => {
  assert.equal(makeHost({ viewport: { width: 1280, height: 720 } })._framingSafe(TRICK), true);
});

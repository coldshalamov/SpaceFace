// §22 F1 — the release ghost. While a throw is armed, the HUD draws a thin predicted arc of
// the payload's own post-release path, read straight off the same mirrored solution the
// intercept diamond reads: the field-aware `projectedPath` when the solution carries one,
// the straight payload -> predicted segment for the constant-velocity model. It is
// presentation only — it never steers, and a stale or degraded solution paints nothing.
import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveThrowCollateral, solveCadenceRelease } from '../src/combat/masslineReleaseGeometry.js';
import { masslineHud } from '../src/ui/masslineHud.js';

function fakeEl() {
  const classes = new Set();
  return {
    style: { setProperty() {} },
    attrs: {},
    classes,
    textContent: '',
    classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); } },
    setAttribute(name, value) { this.attrs[name] = value; },
  };
}

function fakeDom() {
  return {
    throwEl: fakeEl(),
    throwLabel: fakeEl(),
    selfEl: fakeEl(),
    selfLabel: fakeEl(),
    ghostSvg: fakeEl(),
    ghostPath: fakeEl(),
    ghostD: null,
  };
}

// World -> screen: an affine projection so a real polyline produces real path data.
const w2s = (q) => ({ x: q.x + 720, y: q.z + 450, onScreen: true });

const CONFIDENT = Object.freeze({
  valid: true, onSolution: true, errorRad: 0, tolRad: 0.1, interceptAngle: 0,
  predicted: Object.freeze({ x: 200, z: 0 }),
});

function stateWith() {
  const entities = new Map();
  entities.set(5, {
    id: 5, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 6,
  });
  return { entities, playerId: 1 };
}

function armedThrow(solution) {
  return {
    armed: true,
    payloadId: 5,
    aimTargetId: null,
    releaseTarget: { kind: 'point', pos: { x: 200, z: 0 } },
    solution,
  };
}

test('a field-aware solution paints its own projected path as the ghost', () => {
  const dom = fakeDom();
  const state = stateWith();
  const path = [
    { x: 0, z: 0 }, { x: 60, z: 10 }, { x: 120, z: 30 }, { x: 200, z: 0 },
  ];
  const solution = { ...CONFIDENT, fieldAware: true, projectedPath: path };
  masslineHud._updateThrowMark(dom, armedThrow(solution), state, w2s);
  assert.equal(dom.ghostSvg.style.display, 'block', 'armed throw shows the ghost');
  const d = dom.ghostPath.attrs.d;
  assert.match(d, /^M720 450L780 460L840 480L920 450$/,
    'the ghost decimates nothing here: every projected vertex paints, in order');
  assert.ok(dom.ghostSvg.classes.has('ml2-hot'), 'an on-solution ghost warms with the diamond');
});

test('the saved Easy Wasp throw paints first contact and keeps the full sampled path', () => {
  const payload = {
    pos: { x: -2208.705322265625, z: -2460.1318359375 },
    vel: { x: 117.39572143554688, z: -5.855076789855957 },
    radius: 12,
  };
  const aim = {
    pos: { x: -2163.30712890625, z: -2418.519775390625 },
    vel: { x: 84.00202178955078, z: -35.237918853759766 },
    radius: 12,
  };
  const solution = solveCadenceRelease(payload, aim, { fieldSampler: () => ({ ax: 0, az: 0 }) });
  const first = solveCadenceRelease(payload, aim);
  assert.equal(solution.onSolution, true);
  assert.ok(Math.abs(solution.timeOfFlight - 0.8454022716205095) < 1e-10);
  assert.ok(Math.abs(solution.predicted.x - first.predicted.x) < 1e-8);
  assert.ok(Math.abs(solution.predicted.z - first.predicted.z) < 1e-8);
  assert.equal(solution.projectedPath.length, 91);
  assert.equal(solution.predictionHorizon, 1.5);

  const dom = fakeDom();
  const localProjection = ({ x, z }) => ({ x: x + 2300, y: z + 2500, onScreen: true });
  masslineHud._updateThrowMark(dom, armedThrow(solution), stateWith(), localProjection);
  assert.match(dom.ghostPath.attrs.d, /L190\.5 34\.9$/);
  assert.ok(solution.projectedPath.at(-1).x > solution.predicted.x + 75);
});

test('first contact at a field sample draws the tip once, and initial overlap draws no path', () => {
  const payload = { pos: { x: 0, z: 0 }, vel: { x: 60, z: 0 }, radius: 1 };
  const aim = { pos: { x: 3, z: 0 }, radius: 1 };
  const options = { fieldSampler: () => ({ ax: 0, az: 0 }) };
  const dom = fakeDom();
  masslineHud._updateThrowMark(dom, armedThrow(solveCadenceRelease(payload, aim, options)), stateWith(), w2s);
  assert.equal(dom.ghostPath.attrs.d, 'M720 450L721 450');

  aim.pos.x = 1;
  masslineHud._updateThrowMark(dom, armedThrow(solveCadenceRelease(payload, aim, options)), stateWith(), w2s);
  assert.equal(dom.ghostSvg.style.display, 'none');
});

test('collateral follows the full physical path without drawing a chord back to contact', () => {
  const start = { x: 0, z: 0 };
  const solution = {
    ...CONFIDENT,
    predicted: { x: 40, z: 0 },
    projectedPath: [start, { x: 40, z: 0 }, { x: 40, z: 60 }, { x: 100, z: 60 }],
  };
  assert.equal(resolveThrowCollateral(solution, start, 1, [{ x: 70, z: 30, r: 1 }]), null);
  const afterContact = { x: 100, z: 60, r: 1, label: 'Protected hull' };
  assert.equal(resolveThrowCollateral(solution, start, 1, [afterContact])?.label, afterContact.label);
});

test('the constant-velocity model falls back to the straight payload -> predicted segment', () => {
  const dom = fakeDom();
  const state = stateWith();
  masslineHud._updateThrowMark(dom, armedThrow(CONFIDENT), state, w2s);
  assert.equal(dom.ghostSvg.style.display, 'block');
  assert.equal(dom.ghostPath.attrs.d, 'M720 450L920 450',
    'two world points, one straight segment');
});

test('a long projected path decimates but always lands its final point', () => {
  const dom = fakeDom();
  const state = stateWith();
  const path = [];
  for (let i = 0; i <= 200; i += 1) path.push({ x: i, z: i * 0.5 });
  const solution = { ...CONFIDENT, fieldAware: true, projectedPath: path };
  masslineHud._updateThrowMark(dom, armedThrow(solution), state, w2s);
  const d = dom.ghostPath.attrs.d;
  assert.ok(d, 'ghost paints');
  const segments = d.split('L').length;
  assert.ok(segments <= 48, `bounded decimation; got ${segments} vertices`);
  assert.ok(d.endsWith('L920 550'), 'the final predicted point is never decimated away');
});

test('an off-solution ghost stays cool', () => {
  const dom = fakeDom();
  const state = stateWith();
  const solution = { ...CONFIDENT, onSolution: false };
  masslineHud._updateThrowMark(dom, armedThrow(solution), state, w2s);
  assert.equal(dom.ghostSvg.style.display, 'block', 'a missable throw still shows its path');
  assert.equal(dom.ghostSvg.classes.has('ml2-hot'), false, 'no amber without a window');
});

test('an off-solution field ghost still draws through the final sample', () => {
  const payload = { pos: { x: 0, z: 0 }, vel: { x: 60, z: 0 }, radius: 1 };
  const aim = { pos: { x: 3, z: 10 }, radius: 1 };
  const solution = solveCadenceRelease(payload, aim, { fieldSampler: () => ({ ax: 0, az: 0 }) });
  const dom = fakeDom();
  masslineHud._updateThrowMark(dom, armedThrow(solution), stateWith(), w2s);
  assert.equal(solution.onSolution, false);
  assert.match(dom.ghostPath.attrs.d, /L810 450$/);
  assert.equal(dom.ghostSvg.classes.has('ml2-hot'), false);
});

test('stale or degraded solutions paint no path — a promise the prediction cannot keep', () => {
  const state = stateWith();
  for (const flag of ['degraded', 'decisionStale']) {
    const dom = fakeDom();
    const solution = {
      ...CONFIDENT, [flag]: true,
      fieldAware: true,
      projectedPath: [{ x: 0, z: 0 }, { x: 200, z: 0 }],
    };
    masslineHud._updateThrowMark(dom, armedThrow(solution), state, w2s);
    assert.equal(dom.ghostSvg.style.display, 'none', `${flag} hides the ghost`);
  }
});

test('nothing armed, nothing valid, nothing drawn', () => {
  const state = stateWith();
  const disarmed = fakeDom();
  masslineHud._updateThrowMark(disarmed, { armed: false, solution: CONFIDENT }, state, w2s);
  assert.equal(disarmed.ghostSvg.style.display, 'none', 'a disarmed throw hides the ghost');

  const invalid = fakeDom();
  masslineHud._updateThrowMark(invalid, armedThrow({ valid: false }), state, w2s);
  assert.equal(invalid.ghostSvg.style.display, 'none', 'an invalid solution hides the ghost');
});

test('a self-sling paints the same ghost from the player, not the anchor', () => {
  const dom = fakeDom();
  const entities = new Map();
  entities.set(1, {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 6, mass: 40,
  });
  entities.set(7, {
    id: 7, type: 'asteroid', alive: true, pos: { x: 40, z: 0 }, vel: { x: 0, z: 0 }, radius: 20, mass: 400,
  });
  const state = { entities, playerId: 1 };
  const throwState = {
    armed: true,
    payloadId: 7, // the heavy anchor — the player is the body that will move
    aimTargetId: null,
    selfSolution: {
      valid: true, onSolution: true, errorRad: 0, tolRad: 0.1, interceptAngle: 0,
      targetKind: 'point', targetPos: { x: 200, z: 0 }, predicted: { x: 150, z: 0 },
      degraded: false,
    },
  };
  masslineHud._updateSelfMark(dom, throwState, state, w2s);
  assert.equal(dom.selfEl.style.display, 'block', 'precondition: the self mark paints');
  assert.equal(dom.ghostSvg.style.display, 'block', 'the self-sling shows its future too');
  assert.equal(dom.ghostPath.attrs.d, 'M720 450L870 450',
    'the arc starts at the player, not the anchor — and lands on the predicted point');
});

test('a self-domain miss hides the ghost the throw mark does not own', () => {
  const dom = fakeDom();
  const entities = new Map();
  entities.set(1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, radius: 6, mass: 40 });
  const state = { entities, playerId: 1 };
  // No selfSolution: the self mark hides and the ghost goes with it.
  masslineHud._updateSelfMark(dom, { armed: false, payloadId: 1, selfSolution: null }, state, w2s);
  assert.equal(dom.ghostSvg.style.display, 'none');
});

test('the ghost is read-only: it never mutates the mirrored solution or the sim state', () => {
  const dom = fakeDom();
  const state = stateWith();
  const solution = {
    ...CONFIDENT, fieldAware: true,
    projectedPath: [{ x: 0, z: 0 }, { x: 100, z: 20 }, { x: 200, z: 0 }],
  };
  const throwState = armedThrow(solution);
  const before = JSON.stringify({ solution, throwState: { ...throwState, solution: undefined }, entities: [...state.entities.values()] });
  masslineHud._updateThrowMark(dom, throwState, state, w2s);
  const after = JSON.stringify({ solution, throwState: { ...throwState, solution: undefined }, entities: [...state.entities.values()] });
  assert.equal(after, before, 'presentation leaves every mirrored field untouched');
});

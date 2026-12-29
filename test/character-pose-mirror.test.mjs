import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenderVitalEvents, collectEntityVitals, entityInfoBlock } from '../src/runtime/laneSimulationService.js';
import { applyEntityVitals, applySpawnInfos, createReadModel } from '../src/sim/runtime/simReadModel.js';
import { morrowEntitySpec } from '../src/systems/morrow.js';
import { bracketEntitySpec } from '../src/systems/bracket.js';
import { vesperEntitySpec } from '../src/systems/vesper.js';
import { ravelEntitySpec } from '../src/systems/ravel.js';
import { ruudEntitySpec } from '../src/systems/ruud.js';
import { rubricEntitySpec } from '../src/systems/rubric.js';
import { solsticeEntitySpec } from '../src/systems/solstice.js';
import { ruckusEntitySpec } from '../src/systems/ruckus.js';
import { buildRuckusVisual, warmRuckusModel, disposeRuckusVisual } from '../src/render/characters/ruckusModel.js';
import { buildMorrowVisual } from '../src/render/characters/morrowModel.js';
import { shutterBlink } from '../src/render/characters/gesture.js';

function fixture(spec) {
  const body = { ...spec, id: 14, occupantGeneration: 6, alive: true };
  const state = { entityList: [body], entities: new Map([[14, body]]), world: {} };
  const tableVitals = createRenderVitalEvents();
  const model = createReadModel();
  applySpawnInfos(model, structuredClone([entityInfoBlock(state, 14, { tableVitals })]));
  const row = model.entities.get(14);
  function sample() {
    tableVitals.visit(state, body);
    return structuredClone(tableVitals.drain(state));
  }
  return { body, state, row, sample, model };
}

for (const [name, make, update] of [
  ['morrow', morrowEntitySpec, { awake: true, phase: 'windup', charge: .8, gaze: .35 }],
  ['bracket', () => bracketEntitySpec('keeper'), { phase: 'play', tell: .73, results: [1, 0] }],
  ['vesper', vesperEntitySpec, { met: true, phase: 'bloom', bloomAt: 21, bellAlive: [true, false, true] }],
  ['ravel', ravelEntitySpec, { phase: 'windup', angle: 2, points: [{ x: 3, z: 1, live: true }] }],
  ['ruud', () => ruudEntitySpec(undefined, 'suit'), { linkLen: 17, linkX: .8, plateOpen: 1 }],
  ['rubric', rubricEntitySpec, { mode: 'work', aim: { x: 11, z: 3, live: true }, progress: .22 }],
  ['solstice', solsticeEntitySpec, { beamActive: true, beamAngle: .8, prismResonance: [false, true, false] }],
]) {
  test(name + ' receives matching worker poses without resending its clock or retaining a mutable source', () => {
    const { body, state, row, sample, model } = fixture(make());
    const key = name + 'Pose';
    const pose = body.data[key];
    const shadow = new Map();
    collectEntityVitals(state, shadow);
    pose.simTime = 21;
    assert.deepEqual(sample(), []);
    assert.deepEqual(collectEntityVitals(state, shadow), []);
    Object.assign(pose, structuredClone(update));
    const delta = sample();
    assert.equal(delta.length, 1);
    assert.deepEqual(delta[0][1].characterControls, collectEntityVitals(state, shadow)[0][1].characterControls);
    assert.deepEqual(sample(), []);
    applyEntityVitals(model, delta);
    assert.equal(row.characterClock, true);
    assert.equal(row.characterControls, undefined);
    assert.equal(row.data[key].simTime, undefined);
    for (const [k, v] of Object.entries(update)) assert.deepEqual(row.data[key][k], v, k);
    if (pose.aim) pose.aim.z++;
    else if (pose.points) pose.points[0].z++;
    else if (pose.results) pose.results.push(1);
    else if (pose.bellAlive) pose.bellAlive[0] = false;
    else if (pose.prismResonance) pose.prismResonance[0] = true;
    else if (name === 'ruud') pose.linkLen++;
    else pose.charge = 0;
    const stale = sample();
    assert.equal(stale.length, 1, 'in-place control changes are observed');
    row.occupantGeneration++;
    applyEntityVitals(model, stale);
    for (const [k, v] of Object.entries(update)) assert.deepEqual(row.data[key][k], v, k + ' stale');
  });
}

test('Morrow opens and starts charging on the transported edge, freezes halfway and settles', () => {
  const { body, row, sample, model } = fixture(morrowEntitySpec());
  const visual = buildMorrowVisual(row);
  const { arms, field } = visual.userData.morrowParts;
  const step = t => visual.userData.updateAuthoredMotion(row, t, {});
  step(200);
  const asleep = arms[0].rotation.y;
  Object.assign(body.data.morrowPose, { phase: 'windup', charge: .8, awake: true });
  applyEntityVitals(model, sample());
  step(200.016);
  assert.ok(field.visible);
  const partial = arms[0].rotation.y;
  step(200.016);
  assert.equal(arms[0].rotation.y, partial);
  step(200.3);
  const engaged = arms[0].rotation.y;
  assert.ok(Math.abs(partial - asleep) > 0 && Math.abs(partial - asleep) < Math.abs(engaged - asleep) * .4);
  visual.userData.disposeMorrow();
});

test('shutters close quickly, pause, and take longer to reopen', () => {
  assert.equal(shutterBlink(2, 0), 0);
  assert.equal(shutterBlink(2.18, 0), 1);
  assert.ok(shutterBlink(2.25, 0) > .5);
  assert.equal(shutterBlink(2.34, 0), 0);
});

test('RU-7 keeps a smooth drum at late session time and opposing pairs of paws move diagonally on every authored level', async () => {
  await warmRuckusModel();
  const body = ruckusEntitySpec();
  const root = buildRuckusVisual(body);
  try {
    const pose = body.data.ruckusPose;
    Object.assign(pose, { phase: 'chase', simTime: 6000, speed: 25 });
    const frame = () => root.userData.updateAuthoredMotion(body, 0, {});
    frame();
    const drum = root.getObjectByName('RU7_Drum');
    const old = drum.quaternion.clone();
    pose.speed = 90; pose.simTime += 1/60;
    frame();
    assert.ok(old.angleTo(drum.quaternion) > .004 && old.angleTo(drum.quaternion) < .025);
    const levels = root.children[0].children[0].levels;
    for (const {object} of levels) {
      const paw = name => object.getObjectByName('RU7_Paw_' + name)?.rotation.z;
      if (paw('4_1') === undefined) continue;
      assert.ok(Math.abs(paw('4_1')) > .0001);
      assert.ok(Math.abs(paw('4_1') - paw('-10_-1')) < 1e-5);
      assert.ok(Math.abs(paw('4_1') + paw('4_-1')) < 1e-5);
    }
  } finally { disposeRuckusVisual(root); }
});

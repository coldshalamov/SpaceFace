import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { LINE_TRIALS, LINE_TRIAL_PIN_RADIUS_WU } from '../src/data/lineTrials.js';
import { raceGateGlobals, racingOfferFor } from '../src/data/raceLevels.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { createRacingCourseView } from '../src/render/racingCourseView.js';
import { gateApproach } from '../src/systems/racingGeometry.js';
import { mountRacingHud } from '../src/ui/racingHud.js';
import { fakeDom } from './helpers/fake-dom.mjs';

function setup(trial) {
  const race = racingOfferFor(trial.contractId);
  race.status = 'active';
  const p = race.params;
  p.raceMode = 'time-trial';
  p.raceStartSimS = 0;
  const player = { id: 1, alive: true, pos: raceGateGlobals(p)[0], vel: { x: 0, z: 0 }, rot: 0 };
  const state = { mode: 'flight', simTime: 2, ui: {}, render: {}, settings: { gameplay: { steeringView: 'racing' } },
    world: { currentSectorId: trial.sectorId, frameOrigin: { x: 123, z: -451 } },
    playerId: 1, player: {}, entities: new Map([[1, player]]), missions: { active: [race] } };
  return { state, p };
}

for (const trial of LINE_TRIALS) test(trial.name + ' draws one open target for the upcoming Pin across frame rebases', t => {
  const { state, p } = setup(trial);
  const scene = new THREE.Scene(), view = createRacingCourseView(scene, state);
  t.after(() => view.dispose());
  const markers = view.root.getObjectByName('Massline anchors and crossing refuges');
  const matrix = new THREE.Matrix4();
  function count() {
    view.frame();
    scene.updateMatrixWorld(true);
    return markers.count;
  }
  assert.equal(count(), 0);
  for (const pin of trial.anchors) {
    p.nextGate = pin.gateIndex;
    const pos = sectorLocalToGlobalForSector(pin, trial.sectorId);
    const incoming = gateApproach(p.gates, pin.gateIndex);
    for (const mode of ['racing', 'overhead']) {
      state.settings.gameplay.steeringView = mode;
      const origin = state.world.frameOrigin;
      origin.x += 845;
      origin.z -= 290;
      assert.equal(count(), 2);
      const radii = [];
      for (let i = 0; i < markers.count; i++) {
        markers.getMatrixAt(i, matrix);
        radii.push(new THREE.Vector3().setFromMatrixScale(matrix).x);
        const centre = new THREE.Vector3().setFromMatrixPosition(matrix).applyMatrix4(markers.matrixWorld);
        assert.ok(centre.distanceTo(new THREE.Vector3(pos.x - origin.x, 0, pos.z - origin.z)) < 0.001);
        const normal = new THREE.Vector3(0, 0, 1).transformDirection(matrix);
        assert.ok(normal.y > 0.5, 'opening visible overhead');
        assert.ok(normal.x * incoming.nx + normal.z * incoming.nz < -0.3, 'opening visible on approach');
      }
      assert.ok(Math.abs(radii[0] - LINE_TRIAL_PIN_RADIUS_WU) < 0.001 && radii[1] > radii[0]);
    }
  }
  const previous = { ...p };
  for (const change of [{ nextGate: 1 }, { phase: 'finished' }, { raceMode: 'cup' },
    { racingContractId: 'other' }, { adventureSpeedId: 'delivery' }]) {
    Object.assign(p, change);
    assert.equal(count(), 0);
    for (const key of Object.keys(change)) p[key] = previous[key];
    assert.equal(count(), 2);
  }
  const anchor = raceGateGlobals(p)[1];
  p.raceSetPieces = [{ kind: 'anchor', phase: 'ready', pos: anchor }];
  assert.equal(count(), 3, 'the solid anchor stays distinct from the empty target');
  p.nextGate = 1;
  assert.equal(count(), 1);
  markers.getMatrixAt(0, matrix);
  assert.ok(new THREE.Vector3().setFromMatrixPosition(matrix).distanceTo(
    new THREE.Vector3(p.gates[1].x, 4, p.gates[1].z)) < 0.001);
});

test('the race instrument teaches the Pin on its own leg and yields to nearby hazard warnings', t => {
  const previous = globalThis.document, doc = fakeDom();
  doc.createElement = tag => Object.assign(doc._make(tag), { remove() {}, removeEventListener() {} });
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.querySelector = () => null;
  globalThis.document = doc;
  t.after(() => { globalThis.document = previous; });
  const trial = LINE_TRIALS[0], { state, p } = setup(trial);
  const root = doc.createElement('div');
  const hud = mountRacingHud({ root, bus: createBus(), state, screens: { isOpen: () => false } });
  t.after(() => hud.dispose());
  // The real instrument samples at 10 Hz and skips consecutive presentation frames.
  function read() {
    state.simTime += 0.2;
    hud.frame();
    hud.frame();
    return root.textContent;
  }
  assert.doesNotMatch(read(), /double ring/);
  p.nextGate = trial.anchors[0].gateIndex;
  const hazard = { kind: 'sectorHazard', gateIndex: 1, name: 'Ice Drill', phase: 'warning', countdownS: 4 };
  p.raceSetPieces = [hazard];
  assert.match(read(), /Plant a Pin in the double ring/);
  hazard.gateIndex = p.nextGate;
  assert.match(read(), /ICE DRILL/);
  assert.doesNotMatch(read(), /double ring/);
  state.settings.gameplay.steeringView = 'overhead';
  hazard.phase = 'clear';
  assert.match(read(), /double ring/);
  p.nextGate = 1;
  assert.doesNotMatch(read(), /double ring/);
});

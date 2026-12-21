import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { getLoadSession } from '../src/core/loadSession.js';
import { prepareOpeningDrawBatches } from '../src/render/flightCook.js';

import {
  createOpeningAdmissionCohort,
  openingResourceRosterFor,
  openingSliceWithinBudget,
  openingSubjectIdentity,
  shouldAdmitOpeningSubject,
} from '../src/render/openingAdmission.js';

function finish(steps) {
  let step;
  do { step = steps.next(); } while (!step.done);
  return step.value;
}

test('cancelling a sliced recheck leaves the changed mount pending for its next reader', () => {
  const state = { render: {} };
  const scene = new THREE.Scene();
  const ship = new THREE.Group();
  scene.add(ship);
  for (let i = 0; i < 520; ++i) ship.add(new THREE.Group());
  const roster = openingResourceRosterFor({ state }, state, scene);
  finish(roster.refreshSteps());
  const gun = new THREE.Mesh();
  ship.children.at(-1).add(gun);
  const check = roster.refreshSteps();
  assert.equal(check.next().done, false, 'the changed socket lies past the first slice');
  check.return();
  assert.ok(finish(roster.refreshSteps()).drawables.includes(gun));
  getLoadSession(state).abort();
});

test('sector preparation binds and prepares only changed owners after an asynchronous graft', async () => {
  const state = { render: {} };
  const scene = new THREE.Scene();
  scene.environment = new THREE.Texture();
  const hull = new THREE.Mesh();
  const place = new THREE.Mesh();
  const gun = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  gun.castShadow = true;
  const effect = new THREE.Mesh();
  scene.add(hull, place);
  const roster = openingResourceRosterFor({ state }, state, scene);
  const frame = finish(roster.refreshSteps());
  const batches = [];
  await prepareOpeningDrawBatches(frame, frame.drawables, frame.drawables, {
    active: () => true, pace: async () => {}, environment: () => scene.environment,
    async prepare(draws, uploads, initial) {
      batches.push(draws.map(draw => draw.id));
      if (initial) {
        await Promise.resolve();
        hull.add(gun);
        scene.add(effect);
      } else {
        assert.ok(uploads.includes(gun) && uploads.includes(effect));
        assert.ok(gun.material.envMap === scene.environment);
      }
      return {};
    },
  });
  assert.equal(batches.length, 2);
  assert.deepEqual(batches[1].sort(), [hull.id, gun.id, effect.id].sort());
  getLoadSession(state).abort();
});

test('a cancelled opening releases mount observers and cannot publish a partial attachment', () => {
  const state = { render: {} };
  const owner = { state };
  const scene = new THREE.Scene();
  const small = new THREE.Mesh();
  const large = new THREE.Group();
  scene.add(small, large);
  for (let i = 0; i < 520; ++i) large.add(new THREE.Group());
  const roster = openingResourceRosterFor(owner, state, scene);
  const steps = roster.refreshSteps();
  assert.equal(steps.next().done, false);
  assert.ok(small._listeners?.childadded?.length && large._listeners?.childadded?.length);
  getLoadSession(state).abort('superseded');
  steps.return();
  assert.equal(roster.current(), false);
  for (const node of [small, large, ...large.children]) {
    assert.equal(node._listeners?.childadded?.length || 0, 0);
    assert.equal(node._listeners?.childremoved?.length || 0, 0);
  }
});

test('frozen opening cohort rejects late identities without growing the watermark', () => {
  const cohort = createOpeningAdmissionCohort({ nowMs: 10 });
  const captured = cohort.capture(['player:kestrel', 'station:helios']);
  assert.equal(captured.frozen, true);
  assert.equal(captured.size, 2);
  assert.equal(cohort.admits('player:kestrel'), true);
  assert.equal(cohort.admits('traffic:late-hauler'), false);
  assert.equal(cohort.extendBlocked('traffic:late-hauler'), false);
  assert.equal(cohort.size, 2);
  assert.deepEqual(cohort.snapshot().identities, ['player:kestrel', 'station:helios']);
});

test('frozen cohort gates late compile subjects through admits()', () => {
  const cohort = createOpeningAdmissionCohort();
  const player = { uuid: 'player-root', userData: { entityId: 1 } };
  const late = { uuid: 'late-root', userData: { entityId: 99 } };
  cohort.capture([openingSubjectIdentity(player)]);
  assert.equal(shouldAdmitOpeningSubject(cohort, player), true);
  assert.equal(shouldAdmitOpeningSubject(cohort, late), false);
  assert.equal(cohort.admits(openingSubjectIdentity(late)), false);
});

test('opening slice budget uses the live helper, not a hardcoded pass', () => {
  assert.equal(openingSliceWithinBudget(7, { targetMs: 8, hardMs: 12 }).targetMet, true);
  assert.equal(openingSliceWithinBudget(10, { targetMs: 8, hardMs: 12 }).targetMet, false);
  assert.equal(openingSliceWithinBudget(10, { targetMs: 8, hardMs: 12 }).hardMet, true);
  assert.equal(openingSliceWithinBudget(13, { targetMs: 8, hardMs: 12 }).ok, false);
});

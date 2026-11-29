import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import { syncResolvingMarker } from '../src/render/renderer.js';

function boundaryFor(entity) {
  const factory = { build() { return new THREE.Group(); } };
  installVisualOverrides(factory, { releaseMode: true, directAuthoredMount: true, admissionStandInRecord: () => null });
  return factory.build(entity);
}
const substrateOf = (b) => b.children.find((c) => c.userData && c.userData.authoredAdmissionSubstrate === true);
const hostile = (id, extra = {}) => ({ id, type: 'ship', isPlayer: false, team: 2, alive: true, radius: 10, data: { defId: 'ship_wasp' }, ...extra });
const swarm = { run: { kind: 'survival' }, missions: { active: [] }, render: { scene: {} } };

test('a live Swarm hostile draws its resolving silhouette on the first pending frame', () => {
  const entity = hostile(701);
  const boundary = boundaryFor(entity);
  boundary.userData.authoredAssetState = 'loading';
  syncResolvingMarker(boundary, swarm);
  assert.equal(substrateOf(boundary).userData.resolvingMarker.visible, true);
  assert.equal(entity.presentationFallbackVisible, false, 'the abstract marker cannot impersonate a lockable hull');
});

test('the player, friendlies, mission targets and non-Swarm runs keep the stand-in', () => {
  const plain = { run: { kind: 'survival' }, missions: { active: [] }, render: { scene: {} } };
  const mk = (e) => { const b = boundaryFor(e); b.userData.authoredAssetState = 'loading'; return b; };
  for (const [label, entity, state] of [
    ['player', hostile(703, { isPlayer: true }), plain],
    ['friendly', hostile(704, { team: 0 }), plain],
    ['mission target', hostile(705, { data: { defId: 'ship_wasp', missionTag: 'warrant' } }), plain],
    ['adventure run', hostile(706), { ...plain, run: { kind: 'adventure' } }],
  ]) {
    const boundary = mk(entity);
    syncResolvingMarker(boundary, state);
    assert.equal(substrateOf(boundary).userData.resolvingMarker.visible, true, `${label} still draws its stand-in`);
  }
});

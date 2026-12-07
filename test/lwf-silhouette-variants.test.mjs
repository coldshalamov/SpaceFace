// LW-06: specialist recovery art. This unwrapped factory exercises procedural fallback dispatch;
// production's ordinary authored admission selects the existing packaged whole ships instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { createVisualFactory } from '../src/render/visualFactory.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';

// Procedural ship materials paint canvas textures (hull panel maps, grime). The factory needs a
// 2D context; this is the same stub shape arcade-core-kill-economy uses for headless ship builds.
function stubCanvas() {
  const context = {
    createImageData(width, height) {
      return { data: new Uint8ClampedArray(width * height * 4), width, height };
    },
    putImageData() {}, fillRect() {}, strokeRect() {}, clearRect() {}, drawImage() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {}, fill() {}, stroke() {},
    quadraticCurveTo() {}, bezierCurveTo() {}, fillText() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  };
  return { width: 256, height: 256, getContext: () => context };
}

globalThis.document ||= { createElement: () => stubCanvas() };

const TARGETS = [
  { enemyId: 'warden_escort', silhouette: 'warden_screen', minSignatureMeshes: 6 },
  { enemyId: 'field_anchor_controller', silhouette: 'anchor_dish', minSignatureMeshes: 4 },
  { enemyId: 'mine_layer_jackal', silhouette: 'jackal_rack', minSignatureMeshes: 8 },
  { enemyId: 'customs_cutter', silhouette: 'customs_prow', minSignatureMeshes: 4 },
];

function enemyRow(id) {
  const row = ENEMY_TYPES.find((e) => e.id === id);
  assert.ok(row, `ENEMY_TYPES contains ${id}`);
  return row;
}

// Mimic the live spawn shape: enemySpawnSpec puts defId/silhouette/visualTier/lootTableId on
// data and factionId/team/radius on the entity.
function fakeEnemyEntity(row) {
  return {
    type: 'ship',
    team: 1,
    factionId: row.factionId,
    radius: row.collisionRadius || 18,
    data: { defId: row.shipId, silhouette: row.silhouette, visualTier: 5, lootTableId: row.id },
  };
}

function fingerprint(root) {
  let meshes = 0, tris = 0;
  const box = new THREE.Box3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    meshes++;
    const g = o.geometry;
    tris += Math.round((g.index ? g.index.count : g.getAttribute('position').count) / 3);
    if (g.boundingSphere == null) g.computeBoundingSphere();
    const c = g.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
    const r = g.boundingSphere.radius * Math.max(o.matrixWorld.elements[0], 0.0001);
    box.expandByPoint(new THREE.Vector3(c.x - r, c.y - r, c.z - r));
    box.expandByPoint(new THREE.Vector3(c.x + r, c.y + r, c.z + r));
  });
  const size = new THREE.Vector3(); box.getSize(size);
  return { meshes, tris, size };
}

function signatureNode(root, key) {
  let found = null;
  root.traverse((o) => {
    if (o.userData && o.userData.roleVariant === key) found = o;
  });
  return found;
}

function countMeshes(node) {
  let n = 0;
  node.traverse((o) => { if (o.isMesh) n++; });
  return n;
}

test('enemy rows carry the new role-variant silhouette keys', () => {
  for (const t of TARGETS) {
    assert.equal(enemyRow(t.enemyId).silhouette, t.silhouette, `${t.enemyId} silhouette`);
  }
  // The roles that keep the bruiser read are unchanged.
  for (const id of ['bruiser_brawler', 'pd_screen_escort', 'mirrorjaw_foreman', 'forge_regent']) {
    assert.equal(enemyRow(id).silhouette, 'bruiser_armor', `${id} keeps bruiser_armor`);
  }
});

test('every variant key resolves a registered builder through procedural fallback dispatch', () => {
  globalThis.__SF_VISUAL_FACTORY_THROW__ = true;
  try {
    const vf = createVisualFactory();
    for (const t of TARGETS) {
      const root = vf.build(fakeEnemyEntity(enemyRow(t.enemyId)));
      assert.ok(root, `${t.enemyId} produced a visual root`);
      assert.notEqual(root.userData.visualBuildFailed, true, `${t.enemyId} build must not fail closed`);
      // The signature group is tagged before batching and survives optimizeStaticBatches —
      // its presence proves data.silhouette resolved the variant builder, not the def-family builder.
      const sig = signatureNode(root, t.silhouette);
      assert.ok(sig, `${t.enemyId} resolved builder for silhouette '${t.silhouette}' (tagged signature group missing)`);
      assert.ok(countMeshes(sig) >= 2, `${t.silhouette} signature group kept renderable parts after batching`);
      assert.ok(fingerprint(root).meshes > 0, `${t.enemyId} produced renderable meshes`);
    }
  } finally {
    delete globalThis.__SF_VISUAL_FACTORY_THROW__;
  }
});

test('the one fallback body is deterministic and distinct from the def-family hull', () => {
  globalThis.__SF_VISUAL_FACTORY_THROW__ = true;
  try {
    const vf = createVisualFactory();
    const prints = {};
    for (const t of TARGETS) {
      const row = enemyRow(t.enemyId);
      prints[t.silhouette] = fingerprint(vf.build(fakeEnemyEntity(row)));
      // Same hull def under the old shared read.
      const baseline = fingerprint(vf.build({
        type: 'ship', team: 1, factionId: row.factionId, radius: row.collisionRadius || 18,
        data: { defId: row.shipId, silhouette: 'bruiser_armor', visualTier: 5, lootTableId: row.id },
      }));
      assert.notEqual(prints[t.silhouette].tris, baseline.tris,
        `${t.silhouette} must not collapse to the bruiser_armor geometry on ${row.shipId}`);
      const again = fingerprint(vf.build(fakeEnemyEntity(row)));
      assert.deepEqual(again, prints[t.silhouette], `${t.silhouette} fallback is deterministic`);
    }
  } finally {
    delete globalThis.__SF_VISUAL_FACTORY_THROW__;
  }
});

test('an unknown silhouette still falls back to the ship-def family unchanged', () => {
  globalThis.__SF_VISUAL_FACTORY_THROW__ = true;
  try {
    const vf = createVisualFactory();
    const base = { type: 'ship', team: 1, factionId: 'faction_reach', radius: 20, data: { defId: 'ship_bastion', visualTier: 5 } };
    const plain = fingerprint(vf.build(base));
    const unknown = fingerprint(vf.build({
      ...base, data: { ...base.data, silhouette: 'no_such_silhouette_lw06' },
    }));
    assert.equal(unknown.meshes, plain.meshes, 'unknown silhouette takes the def-family path');
    assert.equal(unknown.tris, plain.tris, 'unknown silhouette draws the identical def-family hull');
    assert.equal(signatureNode(vf.build({
      ...base, data: { ...base.data, silhouette: 'no_such_silhouette_lw06' },
    }), 'no_such_silhouette_lw06'), null);
  } finally {
    delete globalThis.__SF_VISUAL_FACTORY_THROW__;
  }
});

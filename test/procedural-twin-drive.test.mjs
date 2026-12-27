import assert from 'node:assert/strict';
import test from 'node:test';
import { buildConcordPatrol } from '../src/render/ships/concordPatrol.js';
import { buildMeridianTrader } from '../src/render/ships/meridianTrader.js';
import { freezeStaticChildMatrices } from '../src/render/staticChildMatrices.js';
import { stubCanvas } from './helpers/canvasStub.mjs';

for (const [name, build] of [['Concord', buildConcordPatrol], ['Meridian', buildMeridianTrader]]) {
  test(`${name} twin drives follow one spool even with the port fan hidden`, t => {
    const original = globalThis.document;
    globalThis.document = { createElement: stubCanvas };
    t.after(() => {
      if (original === undefined) delete globalThis.document;
      else globalThis.document = original;
    });
    const entity = { id: 2, radius: 11, vel: { x: 200, z: 0 }, data: {} };
    const root = build(entity);
    const part = (side, suffix) => root.getObjectByName(`${name}_Drive_${side}_${suffix}`);
    const pairs = ['Fan', 'Core_Mesh', 'Plume_Mesh'].map(suffix =>
      [part('Port', suffix), part('Starboard', suffix)]);
    freezeStaticChildMatrices(root);
    // Meridian batches the housing with other static hull parts.
    const fixed = part('Starboard', 'Housing') || root.userData.hull.children.find(o => o.name.includes('_Static_'));
    assert.equal(fixed.matrixAutoUpdate, false);
    root.updateMatrixWorld(true);
    const rest = pairs.map(([, right]) => right.matrixWorld.clone());
    const opacity = pairs[2][1].material.opacity;
    pairs[0][0].visible = false;
    root.userData.updateDriveState(entity, 1);
    root.userData.updateDriveState(entity, 1.1);
    root.updateMatrixWorld(true);
    for (const [i, [left, right]] of pairs.entries()) {
      assert.ok(!right.matrixWorld.equals(rest[i]), right.name);
      assert.equal(right.matrixWorld.elements[14], rest[i].elements[14], 'retain nacelle spacing');
      assert.ok(right.scale.equals(left.scale));
      assert.equal(right.rotation.x, left.rotation.x);
    }
    assert.equal(pairs[2][1].material.opacity, opacity);
    assert.ok(pairs[2][1].scale.x > 1);
    entity.vel.x = 0;
    for (let i = 0; i < 60; i++) root.userData.updateDriveState(entity, 1.2 + i / 10);
    assert.ok(pairs[2][1].scale.x < 1);
    assert.ok(pairs[2][1].scale.equals(pairs[2][0].scale));
  });
}

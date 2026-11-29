import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { createPictureMassline } from '../src/render/worker/pictureMassline.js';
import { COMBAT_DRAW_ATTACHMENT as A } from '../src/runtime/combatDrawPacket.js';
import { createCommittedLineView, fillCommittedLine } from '../src/runtime/combatLineFrames.js';

test('worker picture draws a committed Line at its packet anchors and hides it at release or life change', () => {
  const source = { id: 1, alive: true, occupantGeneration: 2, pos: { x: 15, z: 3 }, rot: Math.PI / 2 };
  const target = { id: 4, alive: true, occupantGeneration: 5, pos: { x: 44, z: 5 }, rot: 0 };
  const attachment = {
    id: 'att_000007', state: 'active', ownerId: source.id, targetId: target.id,
    ownerGeneration: source.occupantGeneration, targetGeneration: target.occupantGeneration,
    sourceAnchorLocal: { x: 4, z: 0 }, targetAnchorLocal: { x: -3, z: 0 },
  };
  const tether = { active: true, targetId: target.id, attachmentId: attachment.id, phase: 'loaded', load: 0.5, restLength: 31 };
  const state = {
    playerId: source.id, player: { tether }, entities: new Map([[source.id, source], [target.id, target]]),
    combat: { attachments: { byId: { [attachment.id]: attachment } } },
  };
  const columns = { attachmentCapacity: 1, attachments: new Float64Array(A.STRIDE) };
  const scene = new Scene();
  const frameOrigin = { x: 0, z: 0 };
  const cable = createPictureMassline(scene, { frameOrigin });
  const line = createCommittedLineView();
  const actors = { byId: new Map([[target.id, { ...target, worldEpoch: 3 }]]) };
  const snapshot = { actors, line, observation: { epoch: 3, coverageTick: 20 } };
  const commit = () => line.apply({
    ...columns, epoch: 3, attachmentCount: fillCommittedLine(state, columns, 0),
  });
  const centerAt = (mesh, station) => {
    const pos = mesh.geometry.getAttribute('position');
    return [(pos.getX(station) + pos.getX(station + 1)) / 2, (pos.getZ(station) + pos.getZ(station + 1)) / 2];
  };
  try {
    commit();
    assert.equal(cable.apply(snapshot), true);
    assert.ok(cable.meshes.every(mesh => mesh.visible && mesh.geometry.drawRange.count > 0));
    const [core, sheath] = cable.meshes;
    for (const mesh of [core, sheath]) {
      const lastStation = (mesh.geometry.drawRange.count / 6) * 2;
      for (const [vertex, anchor] of [[0, [15, 7]], [lastStation, [41, 5]]]) {
        const [x, z] = centerAt(mesh, vertex);
        assert.ok(Math.hypot(x - anchor[0], z - anchor[1]) < 1e-5);
      }
    }
    assert.equal(core.material.uniforms.uTension.value, 0.5);
    frameOrigin.x = 10;
    frameOrigin.z = -20;
    assert.equal(cable.apply(snapshot), true);
    for (const mesh of [core, sheath]) {
      const lastStation = (mesh.geometry.drawRange.count / 6) * 2;
      for (const [vertex, [expectedX, expectedZ]] of [[0, [5, 27]], [lastStation, [31, 25]]]) {
        const [x, z] = centerAt(mesh, vertex);
        assert.ok(Math.hypot(x - expectedX, z - expectedZ) < 1e-5);
      }
    }
    actors.byId.get(target.id).occupantGeneration++;
    assert.equal(cable.apply(snapshot), null);
    assert.ok(cable.meshes.every(mesh => !mesh.visible));
    tether.active = false;
    commit();
    assert.equal(cable.apply(snapshot), false);
    assert.ok(cable.meshes.every(mesh => !mesh.visible));
  } finally {
    cable.dispose();
  }
  assert.equal(scene.children.length, 0);
});

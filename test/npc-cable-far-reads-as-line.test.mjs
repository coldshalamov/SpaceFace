import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { createBus } from '../src/core/eventBus.js';
import { NpcCableFx } from '../src/render/combat/npcCableFx.js';
import { noteBodyDrawn, shouldSubmitEntityMesh } from '../src/render/entityMeshVisibility.js';
import { resolveMasslineCableProfile } from '../src/render/masslinePresentation.js';
import { resolveMasslineAccessibilityPolicy } from '../src/render/vfx.js';

function tow(t) {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);
  const viewport = { width: 1920, height: 1080 };
  const ship = (id, x, z) => ({ id, type: 'ship', team: 2, alive: true, pos: { x, z },
    vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 20, hull: 100, hullMax: 100, flags: {}, data: {} });
  const owner = ship(2, -60, -15), target = ship(3, 60, 15);
  const entityList = [ship(1, 0, 150), owner, target];
  const state = { mode: 'flight', tick: 60, simTime: 1, playerId: 1, entityList,
    entities: new Map(entityList.map(e => [e.id, e])), settings: { video: {}, accessibility: {} },
    render: { camera, viewport, interpolationAlpha: 1 } };
  ensureCombatState(state);
  const telemetry = { tension: 0, impulse: 0, yank: 0, distance: 0, restLength: 0 };
  const physics = {
    createAttachment: spec => ({ id: spec.attachmentId, attachmentId: spec.attachmentId }),
    getAttachmentTelemetry: () => telemetry, cutAttachment: () => true, setAttachmentReel: () => true,
  };
  const service = createAttachmentService({ state, catalog: createCombatCatalog(),
    helpers: { combatPhysics: physics }, bus: createBus() });
  const made = service.create({ defId: 'tether_standard', controlMode: 'npc_tow',
    ownerId: owner.id, targetId: target.id, sourceWorld: owner.pos, targetWorld: target.pos });
  assert.ok(made.ok, made.reason);
  const link = made.attachment;
  telemetry.restLength = link.restLength;
  // Let the two bodies drift together after the catch, leaving real slack on the winch.
  owner.pos.x += 20;
  target.pos.x -= 20;
  telemetry.distance = Math.hypot(target.pos.x - owner.pos.x, target.pos.z - owner.pos.z);
  const fx = new NpcCableFx(new THREE.Scene(), (x, z, out) => { out.x = x; out.z = z; },
    resolveMasslineAccessibilityPolicy);
  function submit(a, b) {
    noteBodyDrawn(owner.id, shouldSubmitEntityMesh({ onLiveGlass: a }));
    noteBodyDrawn(target.id, shouldSubmitEntityMesh({ onLiveGlass: b }));
  }
  submit(true, true);
  t.after(() => { submit(false, false); fx.dispose(); });
  state.tick += link.tetherPolicy.break.graceTicks || 0;
  function draw(distance, load = 0) {
    // Keep the camera rig fixed relative to its target and the tow centred at the origin.
    camera.position.set(0, 18, distance + 45);
    camera.lookAt(0, 0, distance);
    camera.updateMatrixWorld();
    telemetry.tension = link.tetherPolicy.break.maxTension * load;
    state.tick++;
    service.updateTelemetryAndBreak();
    fx.update(state);
    return fx.cables[0];
  }
  function pixel(position, index) {
    const p = new THREE.Vector3().fromBufferAttribute(position, index).project(camera);
    return new THREE.Vector2(p.x * viewport.width / 2, p.y * viewport.height / 2);
  }
  return { draw, submit, pixel, camera, link };
}

test('a real NPC tow keeps its near hardware and becomes one load-coloured hairline at 700 m and 2 km', t => {
  const { draw, pixel, camera, link } = tow(t);
  const cable = draw(150);
  const [core, sheath, rings] = cable.group.children;
  const position = core.geometry.attributes.position;
  const profile = resolveMasslineCableProfile({ chord: Math.hypot(80, 30), load: 0 });
  const nearWidth = new THREE.Vector3().fromBufferAttribute(position, 0)
    .distanceTo(new THREE.Vector3().fromBufferAttribute(position, 1));
  assert.ok(Math.abs(nearWidth - 2 * profile.coreHalfWidth) < 1e-5);
  assert.ok(cable.group.visible && sheath.visible && rings.visible && rings.geometry.drawRange.count > 0);
  assert.equal(core.material.uniforms.uSheath.value, 0);
  const nearOpacity = rings.material.uniforms.uOpacity.value;
  const nearLength = cable.centerline.length;
  draw(300);
  assert.ok(rings.material.uniforms.uOpacity.value > 0 && rings.material.uniforms.uOpacity.value < nearOpacity);
  assert.ok(cable.centerline.length < nearLength && cable.centerline.length > Math.hypot(80, 30));

  for (const distance of [700, 2000]) {
    for (const [load, color] of [[0, 0x39d0ff], [0.55, 0xffb35c], [1, 0xff5c5c]]) {
      draw(distance, load);
      assert.ok(cable.group.visible);
      assert.equal(cable.group.userData.attachmentId, link.id);
      assert.deepEqual(cable.group.children.filter(mesh => mesh.visible), [core]);
      assert.equal(core.geometry.attributes.position, position);
      assert.equal(core.geometry.drawRange.count, 6, 'just two triangles, with no interior joints');
      for (const i of [0, 2]) {
        const width = pixel(position, i).distanceTo(pixel(position, i + 1));
        assert.ok(width >= 1 && width <= 2, `${distance} m, end ${i / 2}: ${width} px`);
      }
      const u = core.material.uniforms;
      assert.equal(u.uColor.value.getHex(), color);
      assert.equal(u.uSheath.value, 1, 'the filament no longer whitens the load colour');
      assert.equal(u.uOverload.value, 0, 'no orange override on the hot red line');
    }
  }
  camera.zoom = 0.35;
  camera.updateProjectionMatrix();
  draw(150);
  assert.ok(!sheath.visible && !rings.visible, 'zooming out simplifies the same tow without moving it');
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  draw(150);
  assert.ok(sheath.visible && rings.visible);
  assert.equal(rings.material.uniforms.uOpacity.value, nearOpacity);
});

test('a tow disappears and returns with the renderer submission of either endpoint', t => {
  const { draw, submit } = tow(t);
  for (const [a, b] of [[true, false], [false, false], [false, true]]) {
    submit(a, b);
    assert.equal(draw(700).group.visible, a || b);
  }
});

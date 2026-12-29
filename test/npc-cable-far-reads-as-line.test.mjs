import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { createBus } from '../src/core/eventBus.js';
import { NpcCableFx } from '../src/render/combat/npcCableFx.js';
import { noteBodyDrawn, shouldSubmitEntityMesh } from '../src/render/entityMeshVisibility.js';
import { ROPE_OF } from '../src/systems/scannerReadModel.js';
import { resolveMasslineAccessibilityPolicy } from '../src/render/vfx/handlers/shared.js';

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
    return fx;
  }
  function pixel(position, index) {
    const p = new THREE.Vector3().fromBufferAttribute(position, index).project(camera);
    return new THREE.Vector2(p.x * viewport.width / 2, p.y * viewport.height / 2);
  }
  return { draw, submit, pixel, link, state, owner };
}

test('a real NPC tow is one thin rope of the same width at every distance', t => {
  const { draw, pixel, link } = tow(t);
  const widths = [];
  for (const distance of [150, 300, 700, 2000]) {
    const fx = draw(distance, 0.55);
    assert.equal(fx.mesh.visible, true);
    assert.equal(fx.lines[0], link);
    const { position, aAlong } = fx.surface.geometry.attributes;
    let mid = 0;
    while (aAlong.getX(mid) < 0.49) mid += 2;
    widths.push(pixel(position, mid).distanceTo(pixel(position, mid + 1)));
  }
  for (const width of widths) assert.ok(width > 2.5 && width < 6.5, `strip widths ${widths}`);
  assert.ok(Math.max(...widths) < Math.min(...widths) * 1.25, `one line at any distance: ${widths}`);
});

test('NPC tow follows displayed hull heights without changing its planar slack', t => {
  const { draw, state, owner, link } = tow(t);
  const target = state.entities.get(link.targetId);
  const fx = draw(150);
  link.masslineTelemetry = { slack: 8, tensionFraction: 0 };
  fx.update(state);
  const bow = fx.curve.slackBow;
  assert.ok(bow > 0);
  state.render.frameRecord = { frame: 1, fallbackAlpha: .5 };
  owner.prevPos = { ...owner.pos, y: -10 };
  owner.pos.y = 10;
  target.prevPos = { ...target.pos, y: 10 };
  target.pos.y = 40;
  fx.update(state);
  assert.equal(fx.count, 1);
  assert.equal(fx.curve.slackBow, bow);
  const y = i => (fx.surface.positions[i * 6 + 1] + fx.surface.positions[i * 6 + 4]) / 2;
  assert.ok(Math.abs(y(0) - 1.5) < 1e-5);
  assert.ok(Math.abs(y(fx.centerline.segments) - 26.5) < 1e-5);
  assert.ok(fx.mesh.material.uniforms.uRopeSpan.value[0] > fx.centerline.length);
});

test('a vertical NPC line stays in the elevated Chase view and retires at zero span', t => {
  const { draw, state, owner, link } = tow(t);
  const target = state.entities.get(link.targetId);
  const fx = draw(150);
  const { camera } = state.render;
  camera.position.set(0, 40, 30);
  camera.lookAt(0, 40, 0);
  camera.updateMatrixWorld();
  owner.pos = { x: 0, y: 30, z: 0 };
  target.pos = { x: 0, y: 50, z: 0 };
  fx.update(state);
  assert.equal(fx.count, 1);
  assert.equal(fx.mesh.material.uniforms.uRopeSpan.value[0], 20);
  assert.ok(fx.surface.positions.subarray(0, fx.surface.vertexCount * 3).every(Number.isFinite));
  assert.notEqual(fx.surface.positions[0], fx.surface.positions[3], 'the strip faces the camera');
  target.pos.y = owner.pos.y;
  fx.update(state);
  assert.equal(fx.mesh.visible, false);
});

test('whose line it is shows in its shape: only an enemy has thorns', t => {
  const { draw, state, owner } = tow(t);
  const look = () => {
    const fx = draw(150, 0.3), { uRopeOf, uRopeColor } = fx.mesh.material.uniforms;
    const thorns = [...fx.surface.along.subarray(0, fx.surface.vertexCount)].filter(a => a >= 8).length;
    return { of: uRopeOf.value[0], color: uRopeColor.value[0].getHex(), thorns };
  };
  state.entities.get(state.playerId).team = 0;
  const worker = look();
  owner.team = 0;
  const friend = look();
  owner.team = 1;
  owner.data.ai = { forcePlayerTarget: true };
  const enemy = look();
  assert.deepEqual([worker.of, friend.of, enemy.of], [ROPE_OF.WORKER, ROPE_OF.FRIEND, ROPE_OF.ENEMY]);
  assert.equal(new Set([worker.color, friend.color, enemy.color]).size, 3);
  assert.equal(worker.thorns + friend.thorns, 0);
  assert.ok(enemy.thorns > 0);
});

test('a tow disappears and returns with the renderer submission of either endpoint', t => {
  const { draw, submit } = tow(t);
  for (const [a, b] of [[true, false], [false, false], [false, true]]) {
    submit(a, b);
    assert.equal(draw(700).mesh.visible, a || b);
  }
});

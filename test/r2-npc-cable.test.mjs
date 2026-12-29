import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { vfx } from '../src/render/vfx.js';
import { resolveMasslineAccessibilityPolicy } from '../src/render/vfx/handlers/shared.js';
import { presentedAnchorXZ } from '../src/render/presentedAnchor.js';
import { beginFrameRecord } from '../src/render/presentedFrameRecord.js';
import { displayFixture } from './helpers/displaySample.mjs';
import { NpcCableFx } from '../src/render/combat/npcCableFx.js';
import { ROPE_LINES } from '../src/render/masslineRope.js';
import { noteBodyDrawn } from '../src/render/entityMeshVisibility.js';

async function fixture(t) {
  const stepHook = { fn: null };
  const worker = createSimHost({ onStep: step => stepHook.fn?.(step) });
  let leanH = null;
  const scenarioContract = JSON.parse(readFileSync(
    new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8',
  ));
  let lane, deliver, resolveTick, rejectTick, requestedSteps = 1;
  const state = createGameState(4242);
  lane = createSimLaneRuntime({ state, registry: {}, bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false },
    channelFactory: () => ({
      post(message) {
        if (message.kind === 'shutdown') return worker.shutdown();
        const isInit = message.kind === 'init';
        if (isInit) { leanH = createLeanWorkerHarness({ init: message, host: worker.host }); stepHook.fn = leanH.onStep; }
        const operation = isInit
          ? worker.init({ ...message, scenarioContract })
          : worker.tick({ ...message, kind: 'tick', steps: requestedSteps });
        Promise.resolve(operation).then(reply => {
          // Match the worker boundary: no shared attachment objects can leak into the renderer.
          if (isInit) { deliver(structuredClone({ kind: 'ready', seq: message.seq, ...reply, leanTransport: leanH.ready })); return; }
          // The lean worker answers a clock command with ring records plus one durable message.
          reply.commandSequence = Number.isSafeInteger(message.commandSequence) ? message.commandSequence : 0;
          leanH.publish(reply, { deliver: m => deliver(structuredClone(m)) });
          pumpLane(lane);
          resolveTick(reply);
        }, error => {
          deliver({ kind: 'error', seq: message.seq, message: error.message });
          rejectTick?.(error);
        });
      },
      onMessage(callback) { deliver = callback; },
      terminate() { worker.shutdown(); },
    }),
  });
  t.after(() => { lane.close(); worker.shutdown(); });
  await lane.readyPromise;
  const physics = worker.host.runtime.getSystem('physics');
  assert.equal(await physics.prepareBackend(worker.host.state), true);
  worker.host.state.mode = 'flight';
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);
  camera.position.set(0, 300, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  state.render = { scene, camera, interpolationAlpha: 1 };
  state.settings.video.particleQuality = 'low';
  state.settings.video.engineTrails = false;
  const system = Object.create(vfx);
  system.init({ state, bus: createBus(), helpers: { player: () => state.entities.get(state.playerId) } });
  t.after(() => system.destroy());
  const tick = (steps = 0) => new Promise((resolve, reject) => {
    // Zero-step replies exercise the real transport with a fixed physical load sample;
    // one-step replies below exercise the native body's live pose publication.
    requestedSteps = steps;
    resolveTick = resolve; rejectTick = reject;
    lane.runner.stepOnce();
  });
  const kernel = worker.host.runtime.getSystem('combat').kernel;
  const ship = (x, z = 0) => worker.host.runtime.spawn({
    type: 'ship', team: 0, radius: 6, mass: 80, hull: 100, hullMax: 100,
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0,
    data: { ai: { passive: true }, intent: { fire: false, thrust: 0, turn: 0 } },
  });
  worker.host.state.playerId = ship(0, 100).id;
  const line = (owner, target, controlMode, controller = null) => {
    physics._sg02.syncFromEntities(worker.host.state.entityList);
    const result = kernel.attachments.create({ defId: 'tether_standard',
      ownerId: owner.id, targetId: target.id, controlMode,
      ...(controller ? { controllerId: controller.id } : {}),
      sourceWorld: { x: owner.pos.x + 5, z: owner.pos.z },
      targetWorld: { x: target.pos.x - 5, z: target.pos.z },
    });
    assert.equal(result.ok, true, result.reason);
    // This worker harness runs VFX without the renderer's body submission sweep.
    noteBodyDrawn(owner.id, true);
    t.after(() => noteBodyDrawn(owner.id, false));
    return result.attachment;
  };
  const draw = () => system.update(1 / 60);
  const visible = () => {
    const fx = system._npcCableFx;
    return fx.mesh.visible ? fx.lines.slice(0, fx.count).map(link => link.id) : [];
  };
  return { worker, state, scene, camera, system, kernel, physics, ship, line, tick, draw, visible };
}

/** Where the first drawn rope starts and ends, and how wide it is, off the vertices themselves. */
function drawnRope(fx) {
  const { positions, along } = fx.surface;
  let end = 0;
  while (along[end] !== 1) end += 2;
  const mid = v => new THREE.Vector3().fromArray(positions, v * 3)
    .lerp(new THREE.Vector3().fromArray(positions, v * 3 + 3), .5);
  const width = Math.hypot(positions[3] - positions[0], positions[4] - positions[1], positions[5] - positions[2]);
  return { from: mid(0), to: mid(end), width };
}

function assertAnchors(fx, source, target) {
  const { from, to } = drawnRope(fx);
  assert.ok(Math.hypot(from.x - (source.x + 5), from.z - source.z) < 1e-3);
  assert.ok(Math.hypot(to.x - (target.x - 5), to.z - target.z) < 1e-3);
}

test('NPC tow sockets turn with the hull, retain explicit zero and rebase once', t => {
  const state = createGameState(4242);
  state.playerId = 1;
  state.render = { interpolationAlpha: 1 };
  const owner = { id: 2, alive: true, pos: { x: 110, y: 20, z: 35 }, rot: .6,
    _chaseFlight: true, bank: -.5, pitch: .32 };
  const target = { id: 3, alive: true, pos: { x: 200, y: -12, z: 0 }, rot: 0 };
  state.entities.set(2, owner);
  state.entities.set(3, target);
  const line = { id: 'line', ownerId: 2, targetId: 3, state: 'active', defId: 'tether_standard',
    sourceAnchorLocal: { x: 5, y: 2, z: 3 }, targetAnchorLocal: { x: 0, y: 0, z: -3 } };
  state.combat = { attachments: { byId: { line } } };
  const fx = new NpcCableFx(null, (x, z, out) => {
    out.x = x - 100; out.y = 0; out.z = z + 10;
  }, resolveMasslineAccessibilityPolicy);
  t.after(() => fx.dispose());
  const buffer = fx.surface.positions;
  for (const bank of [-.5, .3]) {
    owner.bank = bank;
    fx.update(state);
    assert.equal(fx.count, 1);
    const { from, to } = drawnRope(fx);
    const socket = new THREE.Vector3(5, 2, 3).applyEuler(new THREE.Euler(bank, 0, .32, 'ZYX'))
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), -.6).add(new THREE.Vector3(10, 20, 45));
    assert.ok(from.distanceTo(socket) < 1e-4);
    assert.ok(to.distanceTo(new THREE.Vector3(100, -12, 7)) < 1e-4);
    assert.equal(fx.surface.positions, buffer);
  }
});

for (const controlMode of ['bounty_contest', 'wingman_brace', 'npc_tow']) {
  test(`${controlMode}: real worker attachment draws one persistent rope and retires on break`, async t => {
    const f = await fixture(t);
    const owner = f.ship(-50), target = f.ship(50);
    const link = f.line(owner, target, controlMode);
    link.lastTension = link.tetherPolicy.break.maxTension * 0.6;
    const reply = await f.tick();
    const shipped = f.state.combat.attachments.byId[link.id];
    assert.ok(reply.domainUpdates.some(u => u.segs.join('.') === `combat.attachments.byId.${link.id}`));
    for (const key of ['id', 'ownerId', 'targetId', 'state', 'lastTension', 'controlMode']) {
      assert.equal(shipped[key], link[key], `real transport preserves ${key}`);
    }
    assert.notEqual(shipped, link, 'rendering uses a transported record, not the simulation object');
    f.draw();
    const fx = f.system._npcCableFx, { uRopePull } = fx.mesh.material.uniforms;
    assert.deepEqual(f.visible(), [link.id], 'an active NPC attachment must draw exactly one rope');
    assertAnchors(fx, owner.pos, target.pos);
    assert.equal(uRopePull.value[0], 0.6);
    assert.ok(drawnRope(fx).width > 0);
    const buffer = fx.surface.positions;
    assert.equal(f.physics._sg02.applyImpulse({ entityId: owner.id, impulse: { x: 0, z: 1600 } }), true);
    f.physics._sg02.applyImpulse({ entityId: target.id, impulse: { x: 0, z: 1600 } });
    await f.tick(1);
    await f.tick(1);
    link.lastTension = link.tetherPolicy.break.maxTension * 0.9;
    await f.tick(); f.draw();
    assert.equal(fx.surface.positions, buffer, 'the buffer is resident across moving worker replies');
    // The renderer draws from the pose table the worker writes, not from the entity facade.
    const { display, publish } = displayFixture(), now = f.worker.host.state.simTime;
    t.after(() => display.dispose());
    publish([owner, target], now);
    beginFrameRecord(f.state, display.sample(now), display);
    const drawn = body => presentedAnchorXZ(f.state.entities.get(body.id), 1, { x: 0, z: 0 }, -1, f.state);
    const drawnOwner = drawn(owner), drawnTarget = drawn(target);
    f.draw();
    assert.ok(drawnOwner.z > 0, 'a real native-body step publishes a moved endpoint');
    assertAnchors(fx, drawnOwner, drawnTarget);
    assert.equal(uRopePull.value[0], 0.9);
    f.draw();
    assert.equal(f.visible().length, 1, 'no event refresh is required for the persistent cable');
    assert.equal(f.kernel.attachments.breakAttachment(link.id, 'manual_cut', owner.id).ok, true);
    await f.tick(); f.draw();
    assert.equal(f.state.combat.attachments.byId[link.id].state, 'broken');
    assert.equal(f.visible().length, 0, 'a transported cut removes the rope on the next reply');
  });
}

test('real worker batch: a full table in one draw, nearest first, cull both offscreen, preserve player cable', async t => {
  const f = await fixture(t);
  const links = [];
  for (let i = ROPE_LINES + 1; i >= 0; i--) {
    const owner = f.ship(-50, i * 6), target = f.ship(50, i * 6);
    links.push(f.line(owner, target, i % 2 ? 'wingman_brace' : 'bounty_contest'));
  }
  const offscreen = f.line(f.ship(10000), f.ship(10100), 'npc_tow');
  const player = f.worker.host.state.entities.get(f.worker.host.state.playerId);
  const target = f.ship(100);
  const playerLine = f.line(player, target, 'player');
  const playerTether = { active: true, attachmentId: playerLine.id,
    targetId: target.id, restLength: playerLine.restLength, strain: 0, load: 0.55, phase: 'loaded' };
  const onYou = f.line(f.ship(70), player, 'bounty_contest');
  const remote = f.line(f.ship(-40), f.ship(40), 'remote', player);
  await f.tick();
  f.state.player.tether = playerTether;
  f.draw();
  // A line somebody has put on the pilot is never the one left out.
  const expected = [onYou.id, ...links.slice(-(ROPE_LINES - 1)).reverse().map(link => link.id)];
  assert.deepEqual(f.visible(), expected);
  assert.ok(![offscreen.id, playerLine.id, remote.id].some(id => f.visible().includes(id)));
  assert.equal(f.system._tetherCable.mesh.visible, true, 'the original player renderer keeps its cable');
  const fx = f.system._npcCableFx;
  const playerBytes = f.system._tetherCable.core.positions.slice();
  fx.update(f.state);
  assert.deepEqual(f.system._tetherCable.core.positions, playerBytes,
    'NPC presentation leaves the existing player cable buffer byte-identical');
  assert.equal(fx.mesh.children.length, 0, 'the whole table is one draw');
  assert.ok(fx.surface.vertexCount * 3 <= fx.surface.positions.length);
  const buffer = fx.surface.positions;

  f.camera.position.x = 10050; f.camera.lookAt(10050, 0, 0); f.camera.updateMatrixWorld();
  f.draw();
  assert.deepEqual(f.visible(), [offscreen.id]);
  f.camera.position.x = 0; f.camera.lookAt(0, 0, 0); f.camera.updateMatrixWorld();
  f.state.settings.video.motionReduce = true;
  f.state.settings.accessibility.flashReduce = true;
  f.draw();
  assert.equal(f.visible().length, ROPE_LINES, 'accessibility preserves the load-bearing cables');
  assert.equal(fx.surface.positions, buffer, 'the buffer never grows');
  for (const link of [...links, onYou]) f.kernel.attachments.breakAttachment(link.id, 'manual_cut', link.ownerId);
  await f.tick(); f.draw();
  assert.equal(f.visible().length, 0, 'large attachment tables also retire on the next worker reply');
  assert.equal(f.system._tetherCable.mesh.visible, true);
  assert.ok(f.system._vfxOwnerRoots().includes(fx.mesh), 'renderer lifetime tracking owns the ropes');
  f.system.destroy();
  assert.equal(fx.mesh.parent, null, 'teardown removes the mesh');
});

for (const [label, x, bodySubmitted, expected] of [
  ['crosses the view but neither endpoint draws', 0, false, 0],
  ['crosses the view with one submitted body', 0, true, 1],
  ['stays entirely outside the view', 10000, true, 0],
]) {
  test(`NPC cable frustum: a 300-WU line ${label}`, t => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);
    camera.position.set(0, 300, 0);
    camera.up.set(0, 0, -1);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const state = createGameState(4242);
    state.playerId = 1;
    state.render = { scene, camera, interpolationAlpha: 1 };
    state.entities.set(2, { id: 2, alive: true, pos: { x, z: -150 } });
    state.entities.set(3, { id: 3, alive: true, pos: { x, z: 150 } });
    state.combat = { attachments: { byId: {
      line: { id: 'line', defId: 'tether_standard', state: 'active',
        ownerId: 2, targetId: 3, restLength: 300, load: 0.6 },
    } } };
    const fx = new NpcCableFx(scene, (worldX, worldZ, out) => {
      out.x = worldX; out.z = worldZ;
    }, resolveMasslineAccessibilityPolicy);
    t.after(() => fx.dispose());
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    assert.equal(frustum.containsPoint(new THREE.Vector3(x, 1.5, -150)), false);
    assert.equal(frustum.containsPoint(new THREE.Vector3(x, 1.5, 150)), false);
    assert.equal(frustum.containsPoint(new THREE.Vector3(x, 1.5, 0)), x === 0);
    noteBodyDrawn(2, bodySubmitted);
    t.after(() => noteBodyDrawn(2, false));
    fx.update(state);
    assert.equal(fx.mesh.visible ? fx.count : 0, expected,
      'the span must intersect the view and at least one end body must draw');
  });
}

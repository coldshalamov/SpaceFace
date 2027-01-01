import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  ironMawFeedFlare, ironMawFeedJawHold, ironMawFirePulse, updateIronMawFirebox,
} from '../src/render/ironMawFirebox.js';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';

const DEG24 = (24 * Math.PI) / 180;

/** A live Swarm Iron Maw fight with the sim clock the feed stamp is measured against. */
function mawState() {
  return {
    mode: 'flight',
    simTime: 100,
    swarm: {},
    run: { kind: 'survival', phase: 'active', wave: 5 },
    capitalBossEncounters: {
      fights: {
        'swarm:w3': {
          fightId: 'swarm:w3', mode: 'swarm', wave: 3, encounterId: 'capital_boss_hulk', bossId: 1, phase: 'recovery', suspended: false,
          clock: 10, recovery: { beatId: 'port_battery', startedAt: 0, durationTicks: 300 },
        },
      },
    },
    entities: new Map([[1, {
      id: 1, alive: true, radius: 28, pos: { x: 100, z: 200 }, rot: 0,
      data: { capitalBodyId: 'iron_maw', lootTableId: 'dreadnought_boss' },
    }]]),
  };
}

/** A Maw body as the package carries it: a throat mesh with its own material, two mandible pivots, a socket. */
function mawBody() {
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(50, 10, 40), new THREE.MeshStandardMaterial({ name: 'Material_Hull' })));
  const material = new THREE.MeshStandardMaterial({ color: 0x2a1208 });
  material.name = 'Material_Emissive_Throat';
  const meshes = [];
  for (const lod of ['LOD0', 'LOD1']) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 1, 10), material);
    mesh.name = `${lod}_MAW_THROAT`;
    meshes.push(mesh);
    root.add(mesh);
  }
  const pivots = {};
  for (const name of ['MOTION_MANDIBLE_L', 'MOTION_MANDIBLE_R']) {
    const pivot = new THREE.Object3D();
    pivot.name = name;
    pivot.position.set(9.5, 0, name.endsWith('L') ? -17 : 17);
    root.add(pivot);
    pivots[name] = pivot;
  }
  const sock = new THREE.Object3D();
  sock.name = 'SOCKET_Maw_Throat';
  sock.position.set(18, -3.4, 0);
  root.add(sock);
  root.updateMatrixWorld(true);
  return { root, material, meshes, pivots, socket: sock };
}

function makeOwner() {
  const state = mawState();
  const scene = new THREE.Scene();
  bindNocturneScene(scene, {
    createLight(id, type, opts) {
      return { name: id, position: new THREE.Vector3(), intensity: 0, distance: opts.range, dispose() {} };
    },
  });
  const body = mawBody();
  const owner = { scene, state, _meshes: new Map([[1, body.root]]) };
  return { owner, state, scene, ...body };
}

/** Present frames on the sim clock: each frame advances simTime by dt, as the live loop does. */
const run = (owner, frames, dt = 1 / 60) => {
  for (let i = 0; i < frames; i++) { owner.state.simTime += dt; updateIronMawFirebox(owner, dt); }
};

/** The stamp capitalBossEncounters writes when a thrown body enters the mouth. */
const stampFeed = (state) => { state.swarm.mawFedAt = state.simTime; };

test('the feed envelope is a pure function of simTime - mawFedAt', () => {
  assert.equal(ironMawFeedFlare(10, 10), 1, 'full flare at the feed');
  assert.ok(Math.abs(ironMawFeedFlare(10.2, 10) - 0.5) < 1e-9, 'half decayed at 0.2 s');
  assert.ok(ironMawFeedFlare(10.4, 10) < 1e-9, 'gone by 0.4 s');
  assert.equal(ironMawFeedFlare(100, 10), 0, 'an old feed never flares');
  assert.equal(ironMawFeedFlare(9.9, 10), 0, 'a stamp in the future (clock reset) never flares');
  assert.equal(ironMawFeedFlare(undefined, 10), 0);
  assert.equal(ironMawFeedFlare(10, undefined), 0, 'unfed: no flare');
  assert.equal(ironMawFeedFlare(NaN, 10), 0);

  assert.equal(ironMawFeedJawHold(10, 10), true, 'the jaw hold starts at the feed');
  assert.equal(ironMawFeedJawHold(10.49, 10), true, 'still holding at 0.49 s');
  assert.equal(ironMawFeedJawHold(10.5, 10), false, 'released at 0.5 s');
  assert.equal(ironMawFeedJawHold(9.9, 10), false);
  assert.equal(ironMawFeedJawHold(undefined, 10), false, 'unfed: no hold');
});

test('feeding the Maw flares the throat emissive 3 to 6 and the light 8 to 14 for 0.4 s', () => {
  const { owner, state, meshes } = makeOwner();
  run(owner, 40);
  const fx = owner._ironMawFirebox;
  assert.equal(fx.alpha, 1);
  const pulse = () => ironMawFirePulse(fx.time);
  assert.ok(Math.abs(meshes[0].material.emissiveIntensity / pulse() - 3.0) < 1e-9, 'open throat at base emissive before the feed');
  assert.ok(Math.abs(fx.light.intensity / pulse() - 8) < 1e-9, 'throat light at base before the feed');

  stampFeed(state);
  run(owner, 1); // one presented tick after the swallow: envelope 1 - (1/60)/0.4
  const flare = 1 - (1 / 60) / 0.4;
  const fxPulse = pulse();
  assert.ok(Math.abs(meshes[0].material.emissiveIntensity - (3.0 + 3.0 * flare) * fxPulse) < 1e-6,
    `flare emissive ${meshes[0].material.emissiveIntensity} vs ${(3.0 + 3.0 * flare) * fxPulse}`);
  assert.ok(meshes[0].material.emissiveIntensity > 4.5, 'the throat blazes white-orange');
  assert.ok(Math.abs(fx.light.intensity - (8 + 6 * flare) * fxPulse) < 1e-6,
    `flare light ${fx.light.intensity} vs ${(8 + 6 * flare) * fxPulse}`);

  run(owner, 23); // age 0.4 s: the flare is spent
  assert.ok(Math.abs(meshes[0].material.emissiveIntensity / pulse() - 3.0) < 1e-6, 'emissive back to base after 0.4 s');
  assert.ok(Math.abs(fx.light.intensity / pulse() - 8) < 1e-6, 'light back to base after 0.4 s');
});

test('returned ammunition leaves the metal hot without extending the light flash', () => {
  const { owner, state, meshes } = makeOwner();
  const fight = state.capitalBossEncounters.fights['swarm:w3'];
  fight.recovery.mawFed = true;
  stampFeed(state);
  run(owner, 40);
  const fx = owner._ironMawFirebox;
  const pulse = () => ironMawFirePulse(fx.time);
  assert.ok(Math.abs(meshes[0].material.emissiveIntensity / pulse() - 4.5) < 1e-6);
  assert.ok(Math.abs(fx.light.intensity / pulse() - 8) < 1e-6);
  fight.recovery = { beatId: 'starboard_battery', startedAt: fight.clock, durationTicks: 300 };
  run(owner, 1);
  assert.ok(Math.abs(meshes[0].material.emissiveIntensity / pulse() - 3) < 1e-6);
});

test('a feed holds the jaw open 0.5 s past the mouth closing, then it shuts', () => {
  const { owner, state, pivots } = makeOwner();
  run(owner, 40);
  const fx = owner._ironMawFirebox;
  assert.equal(fx.jaw, 1, 'jaw fully open on the live mouth');

  stampFeed(state);
  state.capitalBossEncounters.fights['swarm:w3'].phase = 'attack'; // the mouth's own close
  run(owner, 12); // age 0.2 s, mouth shut
  assert.equal(fx.jaw, 1, 'the feed holds the jaw open past the close');
  assert.ok(fx.light.intensity > 0, 'the throat light stays on through the hold');
  const rest = new THREE.Quaternion();
  assert.ok(Math.abs(pivots.MOTION_MANDIBLE_L.quaternion.angleTo(rest) - DEG24) < 1e-9, 'mandibles still at full 24 degrees');

  run(owner, 17); // age 0.48 s
  assert.equal(fx.jaw, 1, 'still held just inside 0.5 s');
  run(owner, 4); // age 0.55 s: hold released, closing under way
  assert.ok(fx.jaw < 1, 'the jaw starts closing once the hold ends');
  run(owner, 40); // age past hold + the 0.5 s close
  assert.equal(fx.jaw, 0, 'shut again');
  assert.equal(fx.alpha, 0, 'throat dark again');
  assert.equal(fx.light.intensity, 0, 'light out');
});

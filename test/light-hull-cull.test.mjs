// A hull that cannot reach the picture is not submitted; what it shows around itself still is. These hold the
// first half to the vertices: whatever the pose, a hull with any vertex in view is in its batch.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLightSwarm } from '../src/render/lightSwarm.js';
import { ensureLightHullBytes } from '../src/render/lightHulls.js';
import { RENDER_LIGHT_STRIDE as S, RENDER_LIGHT_CAPACITY } from '../src/core/renderTable.js';
import { LIGHT_SKIN, LIGHT_SKIN_NAMES } from '../src/data/lightSkins.js';
import { OVERHEAD_TILT_DEG } from '../src/data/cameraFraming.js';
import { CHASE_ZOOM_CLOSE, SWARM_ZOOM } from '../src/render/tabletopPolicy.js';
import { RACING_RIG_DEFAULT } from '../src/systems/racingSteer.js';

const bytes = await ensureLightHullBytes();
const HULLS = LIGHT_SKIN_NAMES.map((name, skin) => ({ name, skin })).filter(({ name }) => name && !name.startsWith('brood:'));
const TUMBLING = 1024, ENEMY = 1, LATCHED = 4, ORIGIN = { x: 0, z: 0 };

function lens(eye, look) {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  camera.position.set(...eye);
  camera.lookAt(...look);
  camera.updateMatrixWorld();
  return camera;
}
const overhead = (distance) => {
  const tilt = OVERHEAD_TILT_DEG * Math.PI / 180;
  return lens([0, distance * Math.sin(tilt), -distance * Math.cos(tilt)], [0, 0, 0]);
};
// The stern view from behind a pilot heading along +Z.
const stern = () => lens([0, RACING_RIG_DEFAULT.height, -RACING_RIG_DEFAULT.distance], [0, 0, RACING_RIG_DEFAULT.lookAhead]);
const CAMERAS = [['near', overhead(CHASE_ZOOM_CLOSE)], ['usual', overhead(SWARM_ZOOM.rest)],
  ['fight', overhead(SWARM_ZOOM.near)],  ['open', overhead(SWARM_ZOOM.open)], ['stern', stern()]];

function random(seed) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

/** Where the border of the picture meets the flying height, a ring of points round it. */
function border(camera) {
  const points = [], ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.6);
  for (let n = 0; n < 10; n++) {
    const t = -1 + (2 * n) / 9;
    for (const [nx, ny] of [[t, -1], [t, 1], [-1, t], [1, t]]) {
      ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
      const hit = ray.ray.intersectPlane(floor, new THREE.Vector3());
      // Above the horizon, or so far off that a hull is nothing: the stern view looks a long way.
      if (hit && hit.length() < 3000) points.push(hit);
    }
  }
  return points;
}

/** Bodies straddling the border, in every pose the draw has. */
function bodies(camera, seed) {
  const r = random(seed), rows = [];
  const middle = new THREE.Vector3();
  const edge = border(camera);
  for (const p of edge) middle.add(p);
  middle.divideScalar(edge.length);
  for (const point of edge) {
    const out = point.clone().sub(middle).setY(0).normalize();
    for (const step of [-2, -1, -0.5, 0, 0.5, 0.9, 1.2, 1.6, 2.2, 3.5]) {
      const radius = 6 + r() * 16, at = point.clone().addScaledVector(out, step * radius);
      const slot = rows.length, heading = r() * Math.PI * 2;
      const kind = slot % 3; // flying, tumbling, latched high on a host
      rows.push({ slot, skin: HULLS[slot % HULLS.length].skin, radius, x: at.x, z: at.z, heading,
        turn: (r() - 0.5) * 0.3, step: [(r() - 0.5) * 6, (r() - 0.5) * 6], spin: r(), kind });
    }
  }
  assert.ok(rows.length <= RENDER_LIGHT_CAPACITY);
  return rows;
}

function tick(list, simTime, k, hostY) {
  const light = new Float32Array(list.length * S);
  list.forEach((b, n) => {
    const row = new Array(S).fill(0);
    const heading = b.heading + b.turn * k;
    row[0] = b.slot; row[2] = b.x + b.step[0] * k; row[3] = b.z + b.step[1] * k;
    row[4] = Math.cos(heading); row[5] = Math.sin(heading); row[6] = b.skin;
    row[7] = ENEMY + (b.kind === 2 ? 8 * LATCHED : 0) + (b.kind === 1 ? TUMBLING : 0);
    row[8] = 1; row[13] = (b.spin + 0.13 * k) % 1; row[15] = b.radius; row[16] = 1; row[19] = 1;
    light.set(row, n * S);
  });
  return { simTime, epoch: 1, lifecycleGeneration: 1, lightOriginX: 0, lightOriginZ: 0, lightCount: list.length,
    lightShotCount: 0, lightHostY: hostY, light, lightShots: new Float32Array(0) };
}

/** Three ticks, so a lean has built and a tumble has turned, then a frame between the last two. */
function play(swarm, list, camera, alpha, swarmRun) {
  for (let k = 1; k <= 3; k++) {
    swarm.update({ slotA: tick(list, 1 + (k - 1) / 60, k - 1, 14), slotB: tick(list, 1 + k / 60, k, 14), alpha: k < 3 ? 1 : alpha },
      ORIGIN, swarmRun, false, camera);
  }
}

const drawn = (swarm) => HULLS.flatMap(({ skin }) => {
  const batch = swarm.batches.bodies[skin];
  return Array.from({ length: batch.count }, (_, i) => ({ batch, m: batch.matrices.slice(i * 16, i * 16 + 16) }));
});
const keyOf = ({ batch, m }) => `${batch.mesh.name} ${Array.from(m).join(',')}`;

function anyVertexInView({ batch, m }, clip) {
  const p = batch.mesh.geometry.getAttribute('position').array, c = clip.elements;
  for (let at = 0; at < p.length; at += 3) {
    const x = m[0] * p[at] + m[4] * p[at + 1] + m[8] * p[at + 2] + m[12];
    const y = m[1] * p[at] + m[5] * p[at + 1] + m[9] * p[at + 2] + m[13];
    const z = m[2] * p[at] + m[6] * p[at + 1] + m[10] * p[at + 2] + m[14];
    const w = c[3] * x + c[7] * y + c[11] * z + c[15];
    if (Math.abs(c[0] * x + c[4] * y + c[8] * z + c[12]) <= w && Math.abs(c[1] * x + c[5] * y + c[9] * z + c[13]) <= w
      && Math.abs(c[2] * x + c[6] * y + c[10] * z + c[14]) <= w) return true;
  }
  return false;
}

test('round the edge of the near, usual, fight, open and stern cameras no hull with a vertex in view is dropped', () => {
  for (const [name, camera] of CAMERAS) {
    const clip = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    let inView = 0, dropped = 0, poses = 0;
    for (const [seed, alpha, swarmRun] of [[3, 0.02, true], [11, 0.4, true], [29, 0.77, false], [71, 1, true]]) {
      const list = bodies(camera, seed);
      const all = createLightSwarm(new THREE.Scene(), { hullBytes: bytes });
      const cut = createLightSwarm(new THREE.Scene(), { hullBytes: bytes });
      play(all, list, null, alpha, swarmRun);
      play(cut, list, camera, alpha, swarmRun);
      const kept = new Set(drawn(cut).map(keyOf));
      const every = drawn(all);
      assert.equal(every.length, list.length);
      for (const body of every) {
        if (!anyVertexInView(body, clip)) continue;
        inView++;
        assert.ok(kept.has(keyOf(body)), `${name}: in view and dropped, ${keyOf(body)}`);
      }
      poses += every.length;
      dropped += every.length - kept.size;
      all.dispose(); cut.dispose();
    }
    assert.ok(inView > poses * 0.2 && dropped > poses * 0.1, `${name}: the grid straddles the edge (${inView} in, ${dropped} dropped of ${poses})`);
  }
});

test('a camera moved since its matrices were last refreshed is read where it is now', () => {
  const camera = overhead(SWARM_ZOOM.rest);
  const swarm = createLightSwarm(new THREE.Scene(), { hullBytes: bytes });
  const list = [{ slot: 0, skin: 1, radius: 10, x: 900, z: 0, heading: 0, turn: 0, step: [0, 0], spin: 0, kind: 0 }];
  camera.position.x += 900; // no updateMatrixWorld: the chase camera's follow leaves it so
  play(swarm, list, camera, 1, true);
  assert.equal(swarm.batches.bodies[1].count, 1);
  swarm.dispose();
});

test('a hull just off the picture is left out while its plume and link light stay; the Brood stay on the wide test', () => {
  const camera = overhead(SWARM_ZOOM.rest);
  const right = border(camera).reduce((a, b) => (Math.abs(b.z) < Math.abs(a.z) || Math.abs(a.x) < 50 ? b : a));
  const off = Math.sign(right.x) * (Math.abs(right.x) + 30);
  const swarm = createLightSwarm(new THREE.Scene(), { hullBytes: bytes });
  const base = { radius: 8, x: off, z: right.z, heading: 0, turn: 0, step: [0, 0], spin: 0, kind: 0 };
  const list = [{ ...base, slot: 0, skin: 1 }, { ...base, slot: 1, skin: LIGHT_SKIN['brood:mite'] }];
  play(swarm, list, camera, 1, true);
  assert.deepEqual([swarm.stats.hidden, swarm.stats.unseen, swarm.stats.bodies], [1, 0, 1]);
  assert.equal(swarm.batches.bodies[1].count, 0);
  assert.equal(swarm.batches.bodies[LIGHT_SKIN['brood:mite']].count, 1, 'its list lays the floor shadow');
  assert.ok(swarm.stats.glows >= 2, 'both plumes');
  swarm.dispose();
});

test('count: 500 bodies, wide test against tight', () => {
  const r = random(5);
  const spreads = [['crowd within 150 wu of the pilot', 150, 150], ['within 340 wu (the debris fight ring)', 340, 340],
    ['within 760 wu (the view-keep ring)', 760, 760], ['the whole Foundry room, 5200 x 4000', 2600, 2000]];
  for (const [label, halfX, halfZ] of spreads) {
    const list = Array.from({ length: 500 }, (_, slot) => {
      const reach = Math.sqrt(r()), angle = r() * Math.PI * 2;
      // Sizes as the light kinds have them; no draw scale beyond the hull's own.
      return { slot, skin: 1 + (slot % 9), radius: [12, 16, 14, 10, 20, 18][slot % 6], x: Math.cos(angle) * reach * halfX,
        z: Math.sin(angle) * reach * halfZ, heading: r() * Math.PI * 2, turn: 0, step: [0, 0], spin: 0, kind: 0 };
    });
    for (const [name, camera] of CAMERAS) {
      const swarm = createLightSwarm(new THREE.Scene(), { hullBytes: bytes });
      play(swarm, list, camera, 1, true);
      const { bodies: tight, hidden, unseen } = swarm.stats;
      assert.equal(tight + hidden + unseen, 500);
      console.log(`# ${label} | ${name}: wide submits ${tight + hidden}, tight ${tight}, saves ${hidden}`);
      swarm.dispose();
    }
  }
});

test('Brood caster with visible Foundry shadow stays unculled', () => {
  const s = createLightSwarm(new THREE.Scene(), { hullBytes: bytes });
  play(s, [{ slot: 0, skin: LIGHT_SKIN['brood:mite'], radius: 2.4, x: -160, z: 0, heading: 0, turn: 0, step: [0,0], spin: 0, kind: 0 }], overhead(SWARM_ZOOM.rest), 1, true);
  assert.deepEqual([s.batches.bodies[LIGHT_SKIN['brood:mite']].count, s.stats.unseen], [1, 0]);
  s.dispose();
});

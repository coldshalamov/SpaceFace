// perf:vfx-diet-2 — the effects update does no per-frame work for effect instances that are idle or
// off screen, without changing what is drawn on screen. Driven through the real vfx owner's
// update(), on a calm Adventure state (player, a station, a beacon, a boss hull, distant traffic).
//
// 1. Status residue is drawn for hulls inside the table draw range only; a far victim is re-checked
//    on a quarter-second world cadence and is admitted once it closes into range.
// 2. Beacon lamps find their beacons on a membership change, yet a beacon that dies with no
//    membership change still loses its lamp on the next frame.
// 3. Station window lamps walk a settled station model ever more rarely, and at once on a graft.
// 4. The smoke guard keeps a boss hull protected from its membership cache and drops it when it dies.
// 5. An off-screen force field is culled before its nearby-body query.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { tableVfxDrawWuFromState } from '../src/render/tabletopPolicy.js';
import { STATUS_ATTACHED_BURN_ID } from '../src/render/statusAttachedVfx.js';
import { FieldForcePresentation } from '../src/render/forceLanguage/fieldForcePresentation.js';

function calmOwner() {
  const tex = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const flipbookTextures = { fire: tex(), smoke: tex(), ring: tex(), spark: tex(), rupture: tex(), motion: tex() };
  const scene = new THREE.Scene();
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 6, maxSpeed: 200, hull: 100, hullMax: 100, flags: {}, data: {},
  };
  const index = {
    __spacefaceEntityIndexV1: true, ready: true, version: 1, classifiableVersion: 1, laneEpoch: 0,
    laneVersions: Object.create(null),
    stations: [], wrecks: [], asteroids: [], ships: [player], shipLike: [player], radarContacts: [player],
    pickups: [], payloads: [], projectiles: [], charges: [],
  };
  const state = {
    playerId: 1,
    tick: 1,
    entities: new Map([[1, player]]),
    entityList: [player],
    entityIndex: index,
    mode: 'flight',
    simTime: 3.2,
    player: {},
    combat: { statusNextPendingSeq: 0, entities: {} },
    npcJobs: { revision: 0, byId: {} },
    world: { currentSectorId: 'sector_helios_prime', activeSector: { hazards: [] } },
    settings: { video: { particleQuality: 'high', motionReduce: false, engineTrails: true }, accessibility: {} },
    render: { scene, sectorPalette: { dust: 0x8a7a66, windDir: 0.3, windSpeed: 4 } },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: { player: () => player }, vfxTextures: { flipbookTextures, owns: () => true } });
  const add = (e, lanes = []) => {
    state.entities.set(e.id, e); state.entityList.push(e);
    for (const lane of lanes) index[lane].push(e);
    index.version++; index.classifiableVersion++;
  };
  const frame = (n = 1, dt = 1 / 60) => {
    for (let i = 0; i < n; i++) {
      state.simTime += dt;
      state.tick += 1;
      system.update(dt);
    }
  };
  return { system, state, player, index, scene, add, frame };
}

test('status residue is drawn inside the table draw range only; a far victim is admitted as it closes', () => {
  const o = calmOwner();
  try {
    const drawWu = tableVfxDrawWuFromState(o.state);
    const hauler = { id: 40, type: 'ship', alive: true, pos: { x: drawWu * 3, z: 0 }, vel: { x: 0, z: 0 },
      radius: 10, hull: 80, hullMax: 100, flags: {}, data: {} };
    o.add(hauler, ['ships', 'shipLike', 'radarContacts']);
    o.state.combat.entities[40] = { statuses: { [STATUS_ATTACHED_BURN_ID]: { expiresTick: 100000, stacks: 2 } } };
    o.state.combat.statusNextPendingSeq++;
    o.frame(12);
    const liveFor = (id) => {
      const matter = o.system._statusMatterVfx;
      return !!matter && matter.slots.some((s) => s.alive && s.id === id);
    };
    assert.equal(liveFor(40), false, 'a burning hull far off screen holds no residue slot');
    assert.ok(o.system._statusAttachedFarSeq === o.state.combat.statusNextPendingSeq,
      'the far latch holds: the victims are not re-collected every frame');
    hauler.pos.x = 60; // the hauler closes into range with no new status landing
    o.frame(45); // 0.75 s of world time: the quarter-second re-check, then the emit cadence
    assert.equal(liveFor(40), true, 'the burning hull wears its residue once it is inside the draw range');
  } finally {
    o.system.destroy?.();
  }
});

test('beacon lamps follow membership, and a beacon that dies loses its lamp on the next frame', () => {
  const o = calmOwner();
  try {
    const root = new THREE.Group();
    const beacon = { id: 60, type: 'beacon', alive: true, pos: { x: -60, z: 30 }, radius: 4, view: { root }, data: {}, flags: {} };
    o.add(beacon, ['radarContacts']);
    o.frame(3);
    const bead = () => root.children.find((c) => c.name === 'sf-beacon-lamp-60');
    assert.ok(bead(), 'the beacon wears its lamp');
    beacon.alive = false; // dies in the mirror; membership has not moved yet
    o.frame(1);
    assert.equal(bead(), undefined, 'the dead beacon lets go of its lamp on the next frame');
  } finally {
    o.system.destroy?.();
  }
});

test('a settled station model is walked ever more rarely, and at once when a model grafts under it', () => {
  const o = calmOwner();
  try {
    const root = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ emissive: 0xffaa44, emissiveIntensity: 1 });
    const windows = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    windows.name = 'Hub_Lights_Warm';
    root.add(windows);
    let walks = 0;
    const traverse = root.traverse.bind(root);
    root.traverse = (fn) => { walks++; return traverse(fn); };
    const station = { id: 50, type: 'station', alive: true, pos: { x: 120, z: 40 }, radius: 40, view: { root }, flags: {} };
    o.add(station, ['stations', 'radarContacts']);
    o.frame(1);
    assert.notEqual(windows.material, material, 'the window surface is lit on its first frame');
    o.frame(40 * 10, 0.1); // forty settled seconds
    assert.ok(walks <= 7, `a settled station is walked ${walks} times in 40 s (1 s, 2 s, 4 s ... 16 s apart)`);
    const graft = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    graft.name = 'Ring_Lights_Warm';
    root.add(graft);
    o.frame(12, 0.1);
    assert.notEqual(graft.material, material, 'a grafted window surface is lit within the next second');
    assert.equal(windows.material.emissiveIntensity > material.emissiveIntensity, true);
  } finally {
    o.system.destroy?.();
  }
});

test('the smoke guard keeps a boss protected from its membership cache and drops it when it dies', () => {
  const o = calmOwner();
  try {
    const boss = { id: 70, type: 'ship', alive: true, pos: { x: 90, z: 0 }, radius: 30, flags: {}, data: { boss: { kind: 'sector' } } };
    o.add(boss, ['ships', 'shipLike', 'radarContacts']);
    o.frame(1);
    const census = () => { o.system._smokeProtectedFrame = false; return o.system._smokeProtectedHulls().map((e) => e.id); };
    assert.deepEqual(census(), [1, 70], 'the player and the boss are protected');
    // Membership is unchanged: the census must not walk the entity list again.
    const list = o.state.entityList;
    o.state.entityList = new Proxy(list, { get(t, k) { if (k === Symbol.iterator || k === 'length') throw new Error('walked'); return t[k]; } });
    assert.deepEqual(census(), [1, 70], 'the cached boss is still protected without a walk');
    boss.alive = false;
    assert.deepEqual(census(), [1], 'a boss that dies drops out on the next census');
    o.state.entityList = list;
  } finally {
    o.system.destroy?.();
  }
});

test('an off-screen force field is culled before its nearby-body query', () => {
  const scene = new THREE.Scene();
  const fields = new FieldForcePresentation(scene, { toLocal: (x, z, out) => { out.x = x; out.z = z; return out; } });
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 5000);
  camera.position.set(0, 400, 200);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const rock = { id: 9, type: 'asteroid', alive: true, pos: { x: 6020, z: 0 }, vel: { x: 0, z: 0 }, radius: 12 };
  const state = {
    simTime: 1, tick: 60, playerId: 1, entities: new Map([[9, rock]]), entityList: [rock],
    fields: { active: [{ id: 'f1', kind: 'well', ownerId: 2, center: { x: 6000, z: 0 }, radius: 80, engaged: false }] },
    render: { camera },
    settings: {},
  };
  let queries = 0;
  for (const slot of fields.slots) {
    const update = slot.environment.update.bind(slot.environment);
    slot.environment.update = (...args) => { queries++; return update(...args); };
  }
  for (let i = 0; i < 6; i++) {
    state.simTime += 1 / 60;
    fields.update(1 / 60, state);
  }
  assert.equal(fields.stats.active, 1, 'the field is live');
  assert.ok(fields.stats.culled > 0, 'the far field is culled');
  assert.equal(queries, 0, 'a culled field never searches for nearby bodies');
  state.fields.active[0].center.x = 0; // the field comes on screen
  state.simTime += 1 / 60;
  fields.update(1 / 60, state);
  assert.ok(queries > 0, 'an on-screen field reads the bodies around it');
  fields.dispose?.();
});

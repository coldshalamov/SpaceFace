// fh2-u-nest-baffle — the Reach Nest cargo-module wreck's removable bay
// baffle: one procedural part (partsLibrary) with an adopted census skin,
// carried by the carrier's two real 400t door bodies on the ordinary Nest
// visit. Drives the real producer chain: 705 runtime fire -> real
// encounterDirector.spawnProp -> tether tear -> semantic snapshot -> restore.
import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';

import * as N from '../src/data/encounters/705-the-nest.js';
import { NEST_BAFFLE_COLLIDER_ID, NEST_BAFFLE_PLACE_ID } from '../src/data/nestVisit.js';
import { modelTruthProxyManifest, modelTruthRow } from '../src/data/modelTruth.js';
import { buildAuthoredPlaceProp, resolvePlaceFileForEntity } from '../src/render/partsLibrary.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { solidDressingPlanFor } from '../src/world/solidDressing.js';

function makeHarness(snapshot) {
  let seq = 0;
  const state = { entities: new Map(), simTime: 0, playerId: 'player', story: { flags: {} } };
  const player = { id: 'player', alive: true, pos: { x: 0, z: 650 }, vel: { x: 0, z: 0 }, rot: 0, type: 'ship', data: {} };
  state.entities.set(player.id, player);
  const events = [];
  const live = {
    id: 'nest-test', shapeId: 'the_nest', sectorId: 'charon', squadId: 'nest-test', ids: [], roles: {},
    plan: { zoneCenter: { x: 0, z: 0 } }, shape: N.default,
    data: snapshot ? { nestSnapshot: snapshot } : {}, phase: 'pending',
  };
  const addEntity = (spec) => {
    let id;
    do { id = `npc:${++seq}`; } while (state.entities.has(id));
    const e = {
      id, type: spec.type || 'ship', alive: true,
      pos: { ...spec.pos }, vel: { ...(spec.vel || { x: 0, z: 0 }) },
      rot: spec.rot || 0, angVel: spec.angVel || 0,
      radius: spec.radius || 12, mass: spec.mass || 16,
      hull: spec.hull ?? 55, hullMax: spec.hullMax ?? spec.hull ?? 55,
      shield: 0, shieldMax: 0,
      data: { ai: {}, ...(spec.data || {}) },
    };
    if (spec.data && spec.data.ai) e.data.ai = spec.data.ai;
    state.entities.set(id, e);
    return e;
  };
  const d = {
    state,
    adoptNestActor: (lv, e, role) => { if (!lv.ids.includes(e.id)) lv.ids.push(e.id); lv.roles[e.id] = role; return true; },
    releaseNestActor: (lv, e) => { lv.ids = lv.ids.filter(id => id !== e.id); delete lv.roles[e.id]; },
    helpers: { removeEntity: id => state.entities.delete(id), spawnEntity: addEntity },
    now: () => state.simTime,
    player: () => player,
    spawnShips: (lv, specs) => specs.map(s => {
      const carrier = s.role === 'squad';
      const recipe = {
        pos: s.pos, radius: carrier ? 30 : 12, mass: carrier ? 520 : 16,
        hull: carrier ? 460 : 55, hullMax: carrier ? 460 : 55, shieldMax: 0, armorMax: 0, capMax: 0,
      };
      N.applyNestBroodSpawnSpec(recipe, lv, s.nestActorSlot);
      N.applyNestSavedSpawnSpec(recipe, s.nestSavedActor);
      const e = addEntity({ ...recipe, type: 'ship', data: { spawnArchetype: s.archetype } });
      e.hullMax = recipe.hullMax;
      lv.ids.push(e.id); lv.roles[e.id] = s.role;
      return e.id;
    }),
    // The REAL director spawnProp stamps the door spec (placeId, nest slot).
    spawnProp: (lv, o) => encounterDirector.spawnProp.call(
      { helpers: { spawnEntity: addEntity } }, lv, o),
    say: (...args) => events.push({ name: 'say', args }),
    emit: (name, payload) => events.push({ name, payload }),
    resolve: (lv, outcome) => { lv.outcome = outcome; lv.phase = 'done'; },
    abort: (lv, reason) => { lv.outcome = `aborted:${reason}`; lv.phase = 'done'; },
  };
  const h = { state, player, events, live, d, addEntity };
  h.fire = () => N.runtime.fire(d, live, state);
  h.tick = (dt = 0.1) => { state.simTime += dt; N.runtime.tick(d, live, state, state.simTime); };
  h.carrier = () => state.entities.get(live.data.nest.carrierId);
  h.door = i => state.entities.get(live.data.nest.doorIds[i]);
  h.mark = e => N.runtime.event(d, live, state, 'tetherAttached', { actorId: 'player', targetId: e.id });
  h.doorEntities = () => [...state.entities.values()]
    .filter(e => e.data?.nestSlot === 'door:0' || e.data?.nestSlot === 'door:1');
  return h;
}

test('the baffle part builds large and lit through the real place path, with its census skin', () => {
  const entity = {
    type: 'beacon', pos: { x: 0, z: 0 }, radius: 12, mass: 400,
    data: { placeId: NEST_BAFFLE_PLACE_ID, storyPropKind: 'nest_door' },
  };
  // Procedural-only: no GLB ever resolves for it.
  assert.equal(resolvePlaceFileForEntity(entity), null);
  const root = buildAuthoredPlaceProp(entity);
  assert.ok(root, 'baffle must build through buildAuthoredPlaceProp');
  assert.equal(root.userData.nestBaffle, NEST_BAFFLE_PLACE_ID);
  assert.equal(root.userData.colliderId, NEST_BAFFLE_COLLIDER_ID);
  let meshes = 0;
  let glow = 0;
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    meshes += 1;
    assert.equal(obj.geometry.attributes.position.count > 0, true, 'empty baffle geometry');
    if (obj.material && obj.material.emissiveIntensity > 1) glow += 1;
  });
  assert.ok(meshes >= 20, `baffle built only ${meshes} meshes`);
  assert.ok(glow >= 10, `baffle has no lit gear-tick edges (${glow})`);
  root.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  // Slab spans ~2.95x the door radius wide so it reads at play zoom.
  assert.ok(size.x >= 2.6 * 12, `baffle span ${size.x.toFixed(1)} too small at radius 12`);
  assert.ok(size.z >= 0.9 * 12, `baffle depth ${size.z.toFixed(1)} too thin`);
  assert.ok(size.y >= 0.4 * 12, `baffle height ${size.y.toFixed(1)} too flat`);
  // Rebuild is deterministic: same mesh names.
  const names = [];
  buildAuthoredPlaceProp(entity).traverse((obj) => { if (obj.isMesh) names.push(obj.name); });
  const namesAgain = [];
  root.traverse((obj) => { if (obj.isMesh) namesAgain.push(obj.name); });
  assert.deepEqual(namesAgain, names);

  // The census skin makes it a real solid body, not a collider-id string.
  const row = modelTruthRow(NEST_BAFFLE_PLACE_ID);
  assert.ok(row && row.proposedSkin?.adopted === true && row.solid === true, 'adopted census skin row');
  const plan = solidDressingPlanFor(NEST_BAFFLE_PLACE_ID, { radius: 12 });
  assert.equal(plan?.collisionProxy, NEST_BAFFLE_COLLIDER_ID);
  assert.ok(plan.silhouetteWu >= 4, 'solid silhouette floor');
  const manifest = modelTruthProxyManifest(entity);
  assert.equal(manifest?.id, NEST_BAFFLE_COLLIDER_ID);
  assert.equal(manifest.primitives.length, 1);
  assert.equal(manifest.primitives[0].kind, 'capsule');
});

test('the live Nest fire spawns both doors as baffle bodies and the renderer factory draws the part', () => {
  const h = makeHarness();
  h.fire();
  assert.equal(h.live.data.nest.contactEstablished, true);
  const doors = [h.door(0), h.door(1)];
  assert.equal(doors.filter(Boolean).length, 2);
  for (const [i, door] of doors.entries()) {
    assert.equal(door.type, 'beacon', `door ${i} stays the encounter body`);
    assert.equal(door.radius, 12);
    assert.equal(door.mass, 400);
    assert.equal(door.data.placeId, NEST_BAFFLE_PLACE_ID);
    assert.equal(door.data.packagedPropFile, undefined, 'wreck stand-in must be gone');
    assert.equal(door.data.nestSlot, `door:${i}`);
    // Seated at its bay socket beside the carrier.
    assert.equal(door.pos.x, h.carrier().pos.x);
    assert.equal(door.pos.z, h.carrier().pos.z + (i === 0 ? -24 : 24));
  }
  // The real renderer factory routes the beacon through the place builder.
  const factory = { build: () => new THREE.Group() };
  installVisualOverrides(factory, {});
  const visual = factory.build(doors[0]);
  assert.equal(visual?.userData?.nestBaffle, NEST_BAFFLE_PLACE_ID);
});

test('pulling a baffle free tears only that door; carrier and the other baffle stay intact', () => {
  const h = makeHarness();
  h.fire();
  const carrier = h.carrier();
  const carrierHull = carrier.hull;
  const seated = { ...h.door(1).pos };
  h.mark(h.door(0));
  h.door(0).pos.x += 130; // the tether pull, past the 120 WU tear distance
  h.tick();
  assert.equal(h.live.data.nest.tornDoors, 1);
  assert.equal(h.door(0).data.torn, true);
  assert.equal(h.door(0).data.scanLabel, 'TORN BLAST BAFFLE — FLANK EXPOSED');
  // The freed baffle remains a real body in the world.
  assert.equal(h.state.entities.get(h.door(0).id), h.door(0));
  assert.equal(h.door(0).alive, true);
  // Wreck otherwise intact: carrier unhurt, second baffle still seated.
  assert.equal(carrier.alive, true);
  assert.equal(carrier.hull, carrierHull);
  assert.deepEqual(h.door(1).pos, seated);
  assert.notEqual(h.door(1).data.torn, true);
  assert.equal(h.doorEntities().length, 2);
});

test('save/load keeps the torn state once: no duplicate or orphan baffle after return', () => {
  const h = makeHarness();
  h.fire();
  h.mark(h.door(0));
  h.door(0).pos.x += 130;
  h.tick();
  const tornPos = { ...h.door(0).pos };
  const saved = N.captureNestRuntime(h.state, h.live, h.state.simTime);
  assert.ok(saved);
  assert.equal(saved.doors[0].torn, true);
  assert.equal(saved.doors.length, 2);
  assert.equal(JSON.stringify(saved).includes('npc:'), false, 'no numeric entity ids in the save');

  // Leave and return through the semantic snapshot (the Continue route).
  const g = makeHarness(saved);
  g.fire();
  assert.equal(g.live.phase, 'conflict');
  assert.equal(g.live.data.nest.tornDoors, 1);
  assert.equal(g.doorEntities().length, 2, 'exactly the two baffle bodies, no orphans');
  assert.equal(g.doorEntities().filter(e => e.data.nestSlot === 'door:0').length, 1);
  assert.equal(g.door(0).data.torn, true, 'torn state kept once');
  assert.deepEqual(g.door(0).pos, tornPos);
  assert.equal(g.door(0).data.placeId, NEST_BAFFLE_PLACE_ID);
  assert.equal(g.door(0).data.packagedPropFile, undefined);
  assert.equal(g.door(1).data.torn, undefined);
  // A second capture/restore round keeps the same single torn baffle.
  const saved2 = N.captureNestRuntime(g.state, g.live, g.state.simTime);
  assert.equal(saved2.doors.filter(d => d.torn).length, 1);
  const k = makeHarness(saved2);
  k.fire();
  assert.equal(k.doorEntities().length, 2);
  assert.equal(k.live.data.nest.tornDoors, 1);
});

test('a doorway restored from an older save loses its wreck stand-in fields on adoption', () => {
  const h = makeHarness();
  h.fire();
  const saved = N.captureNestRuntime(h.state, h.live, h.state.simTime);

  // Rebuild the pre-baffle world: bodies carrying the old wreck GLB fields.
  const g = makeHarness(saved);
  const oldCarrier = g.addEntity({
    type: 'ship', pos: { ...saved.carrier.pos }, radius: 30, mass: 520, hull: 460, hullMax: 460,
    data: { nestEncounterId: 'nest-test', nestSlot: 'carrier', spawnArchetype: 'nest_carrier' },
  });
  const oldDoors = saved.doors.map(row => g.addEntity({
    type: 'beacon', pos: { ...row.pos }, radius: 12, mass: 400, hull: 1, hullMax: 1,
    data: {
      nestEncounterId: 'nest-test', nestSlot: row.slot,
      packagedPropFile: 'places/place_aftermath_aft_cargo_module.glb', packagedPropRadius: 12,
    },
  }));
  g.fire();
  assert.equal(g.live.phase, 'conflict');
  assert.equal(g.carrier(), oldCarrier, 'carrier adopted, not respawned');
  for (const door of oldDoors) {
    assert.equal(door.data.placeId, NEST_BAFFLE_PLACE_ID);
    assert.equal(door.data.packagedPropFile, undefined, 'stand-in retired on adoption');
    assert.equal(door.data.packagedPropRadius, undefined);
  }
  assert.equal(g.doorEntities().length, 2, 'adoption spawns no second baffle');
});

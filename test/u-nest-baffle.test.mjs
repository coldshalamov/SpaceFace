// fh2-u-nest-baffle — the Reach Nest cargo-module wreck's removable bay
// baffle: one procedural part (partsLibrary) whose census skin is the door's
// real collider, carried by the carrier's two real 400t door bodies on the
// ordinary Nest visit. Drives the real producer chain: 705 runtime fire ->
// real encounterDirector.spawnProp -> real core spawn + SG-02 body ->
// real tether attachment authority + Rapier pull -> tear -> semantic
// snapshot -> restore.
import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';

import * as N from '../src/data/encounters/705-the-nest.js';
import { NEST_BAFFLE_COLLIDER_ID, NEST_BAFFLE_PLACE_ID } from '../src/data/nestVisit.js';
import { modelTruthRow } from '../src/data/modelTruth.js';
import { measuredSkinAllowedFor, proxyScaleFor, resolveCollisionProxyManifest } from '../src/data/collisionProxyManifests.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { core } from '../src/core/coreSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createSg02CombatPhysicsPort, createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { buildAuthoredPlaceProp, resolvePlaceFileForEntity } from '../src/render/partsLibrary.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { solidDressingPlanFor } from '../src/world/solidDressing.js';

const DT = 1 / 60;

function makeHarness(snapshot) {
  const state = createGameState(4242);
  state.story = state.story || { flags: {} };
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers });
  const spawn = helpers.spawnEntity;
  // The pilot holds south of the carrier's south bay so a real pull drags the
  // door straight away from its socket instead of across the carrier.
  const player = spawn({ type: 'ship', isPlayer: true, pos: { x: 0, z: -650 },
    radius: 14, mass: 40, hull: 100, hullMax: 100, vel: { x: 0, z: 0 }, rot: 0, collides: true, data: {} });
  state.playerId = player.id;
  const events = [];
  const live = {
    id: 'nest-test', shapeId: 'the_nest', sectorId: 'charon', squadId: 'nest-test', ids: [], roles: {},
    plan: { zoneCenter: { x: 0, z: 0 } }, shape: N.default,
    data: snapshot ? { nestSnapshot: snapshot } : {}, phase: 'pending',
  };
  const addEntity = (spec) => spawn(spec);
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
        // The encounter holds its carrier on station (ai.holdPosition); the
        // fixture scripts that pose so the door bodies are the physics subject.
        ...(carrier ? { physicsBody: false } : {}),
      };
      N.applyNestBroodSpawnSpec(recipe, lv, s.nestActorSlot);
      N.applyNestSavedSpawnSpec(recipe, s.nestSavedActor);
      const e = addEntity({ ...recipe, type: 'ship', data: { spawnArchetype: s.archetype } });
      e.hullMax = recipe.hullMax;
      lv.ids.push(e.id); lv.roles[e.id] = s.role;
      return e.id;
    }),
    // The REAL director spawnProp stamps the door spec (placeId, nest slot,
    // measured-skin opt-in and tether-anchor profile).
    spawnProp: (lv, o) => encounterDirector.spawnProp.call(
      { helpers: { spawnEntity: addEntity } }, lv, o),
    say: (...args) => events.push({ name: 'say', args }),
    emit: (name, payload) => events.push({ name, payload }),
    resolve: (lv, outcome) => { lv.outcome = outcome; lv.phase = 'done'; },
    abort: (lv, reason) => { lv.outcome = `aborted:${reason}`; lv.phase = 'done'; },
  };
  const h = { state, bus, player, events, live, d, addEntity,
    destroy: () => { core.destroy(); bus.clear(); } };
  h.fire = () => N.runtime.fire(d, live, state);
  h.tick = (dt = DT) => { state.simTime += dt; N.runtime.tick(d, live, state, state.simTime); };
  h.carrier = () => state.entities.get(live.data.nest.carrierId);
  h.door = i => state.entities.get(live.data.nest.doorIds[i]);
  // Accepts an entity (the old harness shape) or a real tether:attached payload.
  h.mark = e => N.runtime.event(d, live, state, 'tetherAttached',
    e.id != null ? { actorId: player.id, targetId: e.id } : e);
  h.doorEntities = () => [...state.entities.values()]
    .filter(e => e.data?.nestSlot === 'door:0' || e.data?.nestSlot === 'door:1');
  return h;
}

function insideAny(colliders, x, z) {
  return colliders.some(collider => collider.projectPoint({ x, y: 0, z }, true).isInside === true);
}

test('the part builds large and lit, and the REAL spawned door takes the census slab collider', async () => {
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
  const lit = new Set();
  let triangles = 0;
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    meshes += 1;
    assert.equal(obj.geometry.attributes.position.count > 0, true, 'empty baffle geometry');
    const g = obj.geometry;
    triangles += (g.index || g.attributes.position).count / 3;
    if (obj.material?.emissiveIntensity > 1) {
      for (const part of g.userData.parts) {
        assert.ok(part.count > 0 && part.start + part.count <= g.index.count, part.name);
        lit.add(part.name);
      }
    }
  });
  assert.ok(meshes <= 5 && triangles <= 888, `baffle uses ${meshes} meshes, ${triangles} triangles`);
  for (const edge of ['amber', 'cyan']) for (let i = 0; i < 9; i++) {
    assert.ok(lit.has(`nb_ticks_${edge}_${i}`));
  }
  assert.ok(lit.has('nb_hubcap'));
  assert.equal([...lit].filter(name => name.startsWith('nb_bolt_')).length, 4);
  root.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  // Full drawn span includes the corner grab lugs, which sit outside the solid.
  assert.ok(size.x >= 2.6 * 12, `baffle span ${size.x.toFixed(1)} too small at radius 12`);
  assert.ok(size.z >= 0.9 * 12, `baffle depth ${size.z.toFixed(1)} too thin`);
  assert.ok(size.y >= 0.4 * 12, `baffle height ${size.y.toFixed(1)} too flat`);

  // Pull affordance: one private amber edge material pulses slowly until the
  // first real latch, then holds steady. No shared landmark material mutates.
  let amber = null;
  root.traverse((obj) => { if (obj.isMesh && obj.name.startsWith('nb_ticks_amber')) amber = obj.material; });
  assert.ok(amber, 'amber tick material exists');
  assert.equal(typeof root.userData.updateAuthoredMotion, 'function', 'baffle drives its own pulse');
  root.userData.updateAuthoredMotion({ data: {} }, 0, {});
  const pulseA = amber.emissiveIntensity;
  root.userData.updateAuthoredMotion({ data: {} }, 0.55, {});
  const pulseB = amber.emissiveIntensity;
  assert.notEqual(pulseA, pulseB, 'amber edge pulses before the first latch');
  root.userData.updateAuthoredMotion({ data: { latchedBy: 'player' } }, 1.1, {});
  const heldA = amber.emissiveIntensity;
  root.userData.updateAuthoredMotion({ data: { latchedBy: 'player' } }, 2.6, {});
  assert.equal(amber.emissiveIntensity, heldA, 'pulse stops after the first latch');

  // Rebuild is deterministic: same mesh names.
  const names = [];
  const other = buildAuthoredPlaceProp(entity);
  other.traverse((obj) => {
    if (!obj.isMesh) return;
    names.push(obj.name);
    assert.equal(obj.geometry, root.getObjectByName(obj.name).geometry);
  });
  assert.notEqual(other.getObjectByName('nb_ticks_amber').material, amber);
  other.userData.updateAuthoredMotion({ data: {} }, .75, { reducedMotion: true });
  assert.equal(other.getObjectByName('nb_ticks_amber').material.emissiveIntensity, heldA);
  const namesAgain = [];
  root.traverse((obj) => { if (obj.isMesh) namesAgain.push(obj.name); });
  assert.deepEqual(namesAgain, names);

  // The census row is a real adopted slab skin (capsule), not a manifest the
  // spawn path discards.
  const row = modelTruthRow(NEST_BAFFLE_PLACE_ID);
  assert.ok(row && row.proposedSkin?.adopted === true && row.solid === true, 'adopted census skin row');
  const plan = solidDressingPlanFor(NEST_BAFFLE_PLACE_ID, { radius: 12 });
  assert.equal(plan?.collisionProxy, NEST_BAFFLE_COLLIDER_ID);
  assert.ok(plan.silhouetteWu >= 4, 'solid silhouette floor');

  // Drive the real producer: 705 fire -> real director spawnProp -> real core
  // spawn. The beacon opts in explicitly (a beacon is not an eligible dynamic
  // skin type), so the SG-02 body builds the census hull as the door's body.
  const h = makeHarness();
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  try {
    h.fire();
    const door = h.door(0);
    assert.equal(door.type, 'beacon');
    assert.equal(door.data.compoundSkin, true, 'door opts into the measured dynamic skin');
    assert.equal(door.data.combatProfileId, 'combat_profile_tether_anchor', 'Line socket profile');
    assert.equal(measuredSkinAllowedFor(door), true);
    assert.equal(door.data.collisionProxy, NEST_BAFFLE_COLLIDER_ID);
    const manifest = resolveCollisionProxyManifest(door);
    assert.ok(manifest && manifest.id.startsWith(NEST_BAFFLE_COLLIDER_ID), 'real measured manifest');
    assert.equal(manifest.primitives.length, 1);
    assert.equal(manifest.primitives[0].kind, 'capsule');
    const hull = manifest.compactHull;
    assert.ok(Array.isArray(hull) && hull.length >= 4, 'capsule compacts to one real hull');
    const scale = proxyScaleFor(door, manifest);
    let hullMaxX = 0;
    let hullMaxZ = 0;
    for (const point of hull) {
      hullMaxX = Math.max(hullMaxX, Math.abs(point.x) * scale);
      hullMaxZ = Math.max(hullMaxZ, Math.abs(point.z) * scale);
    }
    // The drawn slab spine is 2.8 x radius wide and 1.05 x radius deep; the
    // collider covers it within 1 WU on each axis (corner lugs are dressing).
    const slab = root.getObjectByName('nb_slab');
    assert.ok(slab, 'slab mesh exists');
    const slabSize = new THREE.Box3().setFromObject(slab).getSize(new THREE.Vector3());
    assert.ok(Math.abs(hullMaxX - slabSize.x / 2) <= 1, `collider half-width ${hullMaxX.toFixed(2)} vs slab ${(slabSize.x / 2).toFixed(2)}`);
    assert.ok(Math.abs(hullMaxZ - slabSize.z / 2) <= 1, `collider half-depth ${hullMaxZ.toFixed(2)} vs slab ${(slabSize.z / 2).toFixed(2)}`);

    owner.syncFromEntities(h.state.entityList);
    const rec = owner.records.get(door.id);
    assert.ok(rec, 'SG-02 built the real door body');
    assert.ok(rec.proxyId.startsWith(NEST_BAFFLE_COLLIDER_ID), `proxy ${rec.proxyId}`);
    assert.equal(rec.colliders.length, 1, 'one solid collider');
    // Inside the drawn slab's far end, which the generic radius-12 ball missed.
    const insideDoor = (x, z) => insideAny(rec.colliders, door.pos.x + x, door.pos.z + z);
    assert.equal(insideDoor(15.2, 0), true, 'x end is solid');
    assert.equal(insideDoor(17.0, 0), false, 'x end is not wider than the slab');
    assert.equal(insideDoor(0, 5.4), true, 'z face is solid');
    assert.equal(insideDoor(0, 6.5), false, 'z face is not deeper than the slab');
  } finally {
    owner.dispose();
    h.destroy();
  }
});

test('the live Nest fire spawns both doors as baffle bodies and the renderer factory draws the part', () => {
  const h = makeHarness();
  try {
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
      assert.equal(door.data.compoundSkin, true);
      assert.equal(door.data.combatProfileId, 'combat_profile_tether_anchor');
      assert.equal(door.data.masslineTetherable, true);
      // Seated at its bay socket beside the carrier.
      assert.equal(door.pos.x, h.carrier().pos.x);
      assert.equal(door.pos.z, h.carrier().pos.z + (i === 0 ? -24 : 24));
    }
    // The real renderer factory routes the beacon through the place builder.
    const factory = { build: () => new THREE.Group() };
    installVisualOverrides(factory, {});
    const visual = factory.build(doors[0]);
    assert.equal(visual?.userData?.nestBaffle, NEST_BAFFLE_PLACE_ID);
  } finally {
    h.destroy();
  }
});

test('a real Line latch and player pull move the baffle through Rapier; the 120 WU tear fires on real motion', async (t) => {
  const h = makeHarness();
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  const port = createSg02CombatPhysicsPort(owner);
  const attachments = createAttachmentService({
    state: h.state, catalog: createCombatCatalog(), helpers: { combatPhysics: port }, bus: h.bus,
  });
  try {
    h.fire();
    const carrier = h.carrier();
    const carrierHull = carrier.hull;
    const door = h.door(0);
    const other = h.door(1);
    const seatedDoor = { x: door.pos.x, z: door.pos.z };
    const seatedOther = { x: other.pos.x, z: other.pos.z };
    const socket = { x: carrier.pos.x, z: carrier.pos.z - 24 };

    owner.syncFromEntities(h.state.entityList);
    owner.step(DT, 0);

    // The real attachment authority creates the Line and emits the real
    // bus event the encounter director consumes.
    const attached = [];
    h.bus.on('tether:attached', (payload) => { attached.push(payload); h.mark(payload); });
    const line = attachments.create({
      defId: 'tether_standard', ownerId: h.player.id, targetId: door.id,
      sourceWorld: { x: h.player.pos.x, z: h.player.pos.z },
      targetWorld: { x: door.pos.x, z: door.pos.z },
    });
    assert.equal(line.ok, true, line.reason);
    assert.equal(attached.length, 1, 'one real tether:attached');
    assert.equal(attached[0].targetId, door.id);
    assert.equal(door.data.latchedBy, 'player');
    assert.equal(door.data.nestTearEligible, true);
    // One first-latch pull hint through the encounter voice, and only one.
    const hints = () => h.events.filter(e => e.name === 'say'
      && typeof e.args[2] === 'string' && e.args[2].includes('pull it clear'));
    assert.equal(hints().length, 1, 'first latch teaches the pull');
    h.mark(door);
    assert.equal(hints().length, 1, 'the hint never repeats');

    // Pilot pulls away: real impulses into the pilot body, real Rapier spring
    // into the 400t door. No pos is written by hand.
    let tick = h.state.tick;
    let tornByMotion = false;
    for (let i = 0; i < 420 && !tornByMotion; i++) {
      owner.applyImpulse({ entityId: h.player.id, impulse: { x: 0, z: (-180 - h.player.vel.z) * h.player.mass * 0.08 } });
      tick += 1;
      h.state.tick = tick;
      h.state.simTime = tick * DT;
      owner.syncFromEntities(h.state.entityList);
      owner.step(DT, tick);
      h.tick(DT);
      if (door.data.torn === true) tornByMotion = true;
    }

    assert.equal(tornByMotion, true, 'the pull tears the baffle through real motion');
    assert.equal(door.data.torn, true);
    assert.equal(door.data.scanLabel, 'TORN BLAST BAFFLE — FLANK EXPOSED');
    assert.equal(h.live.data.nest.tornDoors, 1);
    assert.ok(Math.hypot(door.pos.x - socket.x, door.pos.z - socket.z) >= 120, 'past the 120 WU tear rule');
    assert.ok(Math.hypot(door.pos.x - seatedDoor.x, door.pos.z - seatedDoor.z) > 100, 'the door really moved');
    // The freed baffle remains a real body in the world.
    assert.equal(h.state.entities.get(door.id), door);
    assert.equal(door.alive, true);
    assert.equal(attachments.get(line.attachment.id)?.state, 'active');
    // Wreck otherwise intact: carrier unhurt, second baffle still seated.
    assert.equal(carrier.alive, true);
    assert.equal(carrier.hull, carrierHull);
    assert.deepEqual({ x: other.pos.x, z: other.pos.z }, seatedOther);
    assert.notEqual(other.data.torn, true);
    assert.equal(h.doorEntities().length, 2);
  } finally {
    owner.dispose();
    h.destroy();
  }
});

test('save/load keeps the torn state once: no duplicate or orphan baffle after return', () => {
  const h = makeHarness();
  try {
    h.fire();
    h.mark(h.door(0));
    h.door(0).pos.z -= 130; // fixture pose: this case proves save shape, not the pull (above)
    h.tick();
    assert.equal(h.door(0).data.torn, true);
    const tornPos = { x: h.door(0).pos.x, z: h.door(0).pos.z };
    const saved = N.captureNestRuntime(h.state, h.live, h.state.simTime);
    assert.ok(saved);
    assert.equal(saved.doors[0].torn, true);
    assert.equal(saved.doors.length, 2);
    assert.equal(JSON.stringify(saved).includes('npc:'), false, 'no numeric entity ids in the save');

    // Leave and return through the semantic snapshot (the Continue route).
    const g = makeHarness(saved);
    try {
      g.fire();
      assert.equal(g.live.phase, 'conflict');
      assert.equal(g.live.data.nest.tornDoors, 1);
      assert.equal(g.doorEntities().length, 2, 'exactly the two baffle bodies, no orphans');
      assert.equal(g.doorEntities().filter(e => e.data.nestSlot === 'door:0').length, 1);
      assert.equal(g.door(0).data.torn, true, 'torn state kept once');
      assert.deepEqual({ x: g.door(0).pos.x, z: g.door(0).pos.z }, tornPos);
      assert.equal(g.door(0).data.placeId, NEST_BAFFLE_PLACE_ID);
      assert.equal(g.door(0).data.packagedPropFile, undefined);
      assert.equal(g.door(0).data.compoundSkin, true, 'restored door keeps its real collider opt-in');
      assert.equal(g.door(0).data.combatProfileId, 'combat_profile_tether_anchor');
      assert.equal(g.door(1).data.torn, undefined);
      // A second capture/restore round keeps the same single torn baffle.
      const saved2 = N.captureNestRuntime(g.state, g.live, g.state.simTime);
      assert.equal(saved2.doors.filter(d => d.torn).length, 1);
      const k = makeHarness(saved2);
      try {
        k.fire();
        assert.equal(k.doorEntities().length, 2);
        assert.equal(k.live.data.nest.tornDoors, 1);
      } finally {
        k.destroy();
      }
    } finally {
      g.destroy();
    }
  } finally {
    h.destroy();
  }
});

test('a doorway restored from an older save loses its wreck stand-in fields on adoption', () => {
  const h = makeHarness();
  try {
    h.fire();
    const saved = N.captureNestRuntime(h.state, h.live, h.state.simTime);

    // Rebuild the pre-baffle world: bodies carrying the old wreck GLB fields.
    const g = makeHarness(saved);
    try {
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
        assert.equal(door.data.compoundSkin, true, 'adopted door takes the census collider');
        assert.equal(door.data.combatProfileId, 'combat_profile_tether_anchor', 'adopted door can be latched');
      }
      assert.equal(g.doorEntities().length, 2, 'adoption spawns no second baffle');
    } finally {
      g.destroy();
    }
  } finally {
    h.destroy();
  }
});

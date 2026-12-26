import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createDamageRouter, scalarHitToDamagePacket } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { DENSITY_VOLUME_PAYLOAD_READY } from '../src/render/combat/densityVolumeData.js';
import { FLIPBOOK_SHEETS } from '../src/render/combat/flipbookSprites.js';
import { GAS_VOLUME_PAYLOAD_READY } from '../src/render/combat/gas/gasVolumeData.js';
import { collectFirstFlightEffectRoots } from '../src/render/residencyManager.js';
import { openingAdmissionSubjects } from '../src/render/runtime/openingAdmissionPlanning.js';
import { createActionPrimitivePrecompileMesh } from '../src/render/vfx/actionPrimitives.js';
import { buildVfxPrecompileSalvoSliced, vfx } from '../src/render/vfx.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

function drawable(mesh) {
  return mesh.visible && mesh.material?.visible && mesh.geometry?.drawRange.count > 0
    && (mesh.count ?? mesh.geometry.instanceCount ?? 1) > 0;
}

function shaderInputs(mesh) {
  const { material } = mesh;
  return [material.type, material.vertexShader, material.fragmentShader, material.defines,
    material.customProgramCacheKey(), material.transparent, material.side, material.forceSinglePass,
    material.toneMapped, material.vertexColors, mesh.geometry.getAttribute('color')?.itemSize,
    mesh.isInstancedMesh === true];
}

test('first hit, Line and explosion use drawable variants in the loading salvo', async (t) => {
  await Promise.all([DENSITY_VOLUME_PAYLOAD_READY, GAS_VOLUME_PAYLOAD_READY]);
  const state = createGameState(42);
  state.mode = 'flight';
  const scene = state.render.scene = new THREE.Scene();
  state.render.camera = new THREE.PerspectiveCamera();
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, radius: 8, mass: 18,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, hull: 80, hullMax: 80, data: {} };
  const target = { ...player, id: 2, team: 1, radius: 10, mass: 12,
    pos: { x: 65, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const rock = { id: 3, type: 'asteroid', alive: true, radius: 4, mass: 40,
    pos: { x: 50, z: 0 }, vel: { x: 35, z: 0 }, rot: 0, data: {} };
  state.playerId = player.id;
  for (const body of [player, target, rock]) {
    state.entities.set(body.id, body);
    state.entityList.push(body);
  }

  const flipbookTextures = Object.fromEntries(Object.keys(FLIPBOOK_SHEETS)
    .map(family => [family, new THREE.Texture()]));
  const vfxTextures = { flipbookTextures, owns: texture => Object.values(flipbookTextures).includes(texture) };
  const effects = Object.create(vfx);
  effects.init({ state, bus, helpers: { player: () => player }, vfxTextures });
  t.after(() => {
    const marks = effects._causeMarks?.mesh;
    effects.destroy();
    assert.equal(effects._causeMarks, null);
    assert.equal(marks?.parent, null, 'the next run cannot inherit the previous scar buffer');
    for (const texture of Object.values(flipbookTextures)) texture.dispose();
  });

  const advance = () => {
    state.tick++;
    state.simTime += 1 / 60;
    effects.update(1 / 60);
  };
  advance();
  const effectRoots = collectFirstFlightEffectRoots(scene);
  const layerDrawables = [];
  const seenLayerDrawables = new Set();
  const owned = state.render.collectVfxGpuResidencyRoots();
  const scar = effects._causeMarks.mesh;
  assert.ok(owned.includes(scar) && !scar.visible, 'a dry scar layer belongs to the VFX producer');
  assert.ok(scar.userData.openingSubmissionPackage.contentHashVerified);
  assert.ok(owned.includes(effects._salvageLamp.mesh));
  for (const root of [...effectRoots, ...owned]) {
    root.traverse((object) => {
      if (seenLayerDrawables.has(object) || !object.geometry) return;
      if (!(object.isMesh === true || object.isSkinnedMesh === true || object.isInstancedMesh === true
        || object.isPoints === true || object.isLine === true || object.isSprite === true)) return;
      seenLayerDrawables.add(object);
      layerDrawables.push(object);
    });
  }
  const openingDrawables = openingAdmissionSubjects([], layerDrawables, scene);

  const variants = new Map();
  const listVariants = () => scene.traverseVisible(mesh => {
    const kind = mesh.userData.spriteBucket || mesh.userData.spacefaceGpuParticleFamily;
    if (kind && drawable(mesh)) variants.set(kind, mesh);
  });
  const routeDamage = createDamageRouter({ state, bus, catalog: createCombatCatalog(), helpers: {} });
  const hit = routeDamage({ attackerId: player.id, targetId: target.id,
    origin: { kind: 'weapon', weaponId: 'wpn_pulse_laser_s' },
    packet: scalarHitToDamagePacket({ damage: 12, damageType: 'energy', pos: { x: 55, z: 0 },
      approach: { x: 1, z: 0 }, normal: { x: -1, z: 0 } }),
  });
  assert.ok(hit.hullDamage > 0);
  advance();
  listVariants();
  assert.ok(variants.has('shard'), 'an ion bolt sheds charged needles');
  assert.ok(!variants.has('flipFire') && !variants.has('puff'), 'a clean ion cut is smokeless');
  const shell = routeDamage({ attackerId: player.id, targetId: target.id,
    origin: { kind: 'weapon', weaponId: 'wpn_autocannon_s' },
    packet: scalarHitToDamagePacket({ damage: 12, damageType: 'kinetic', pos: { x: 55, z: 0 },
      approach: { x: 1, z: 0 }, normal: { x: -1, z: 0 } }),
  });
  assert.ok(shell.hullDamage > 0);
  advance();
  listVariants();
  assert.ok(variants.has('flipFire') && variants.has('puff'), 'a shell breach publishes fire and GPU smoke');

  const line = Object.assign(Object.create(tetherGameplay), { bus, helpers: {} });
  line._mirror(state, rock.id, 0, 42, 'loaded');
  advance();
  listVariants();
  assert.ok(!variants.has('flipWisp'), 'a working Line has no separate straight sprite');
  const rope = effects._tetherCable.mesh;
  assert.ok(drawable(rope), 'the Line publishes its one draw');
  assert.ok(effectRoots.includes(rope), 'the fallback cook finds it');

  bus.emit('tether:released', { targetId: rock.id });
  line._mirror(state, null, 0);
  bus.emit('combat:collisionConsequence', {
    targetId: target.id, otherId: rock.id, tick: state.tick, targetType: 'ship', otherType: 'asteroid',
    targetMass: target.mass, targetHostile: true, surface: 'hull', control: 'tumble',
    impactDamage: 30, exchangedMomentum: 2500, deltaV: 25, feelDeltaV: 25,
    pos: { x: 55, z: 0 }, normal: { x: -1, z: 0 }, throwDir: { x: 1, z: 0 },
    provenance: { kind: 'throw', actorId: player.id },
  });
  advance();
  const contact = effects._combatContactVfx.mesh;
  assert.ok(drawable(contact), 'a thrown rock publishes contact matter');

  bus.emit('entity:killed', {
    id: target.id, killerId: player.id, type: 'ship', pos: target.pos, victimClass: 'ship',
    targetHostileToPlayer: true,
    presentation: { cause: 'generic', position: target.pos, direction: { x: 1, z: 0 }, targetVelocity: target.vel },
  });
  const rupture = effects._explosionRupture.mesh;
  let drewRupture = false;
  for (let frame = 0; frame < 60; frame++) {
    advance();
    listVariants();
    drewRupture ||= drawable(rupture);
  }
  assert.ok(drewRupture, 'the kill advances into a drawable rupture');
  for (const kind of ['flipFire', 'flipSpark', 'puff']) {
    assert.ok(variants.has(kind), `the fight drew ${kind}`);
  }

  const salvo = await buildVfxPrecompileSalvoSliced({ vfxTextures }, async () => {});
  // The global pipeline adds this specimen beside the salvo for action and contact matter.
  salvo.add(createActionPrimitivePrecompileMesh());
  const warmMeshes = [];
  const warmVariants = new Map();
  salvo.traverseVisible(mesh => {
    if (!drawable(mesh)) return;
    warmMeshes.push(mesh);
    const kind = mesh.userData.spriteBucket || mesh.userData.spacefaceGpuParticleFamily;
    if (kind) warmVariants.set(kind, mesh);
  });
  t.diagnostic(`Fight particle variants ${[...variants.keys()].sort().join(', ')}`);
  t.diagnostic(`Warm particle variants ${[...warmVariants.keys()].sort().join(', ')}`);
  for (const mesh of [...variants.values(), rope, rupture]) {
    assert.ok(openingDrawables.includes(mesh), `immediate Play admits ${mesh.name || mesh.material.name}`);
  }
  for (const kind of ['metal', 'stone', 'ice', 'crystal', 'cargo', 'casing', 'ember', 'spark']) {
    assert.ok(warmVariants.has(kind), 'loading has a drawable ' + kind + ' sample');
  }
  for (const [kind, mesh] of variants) {
    // Coarse carriers share the material and attribute layout of the full-resolution bucket.
    const warm = warmVariants.get(kind.replace(/Lo$/, ''));
    assert.ok(warm, `loading has a drawable ${kind} sample`);
    assert.deepEqual(shaderInputs(warm), shaderInputs(mesh), `${kind} uses the live shader inputs`);
  }
  for (const mesh of [rope, contact, rupture]) {
    const inputs = JSON.stringify(shaderInputs(mesh));
    assert.ok(warmMeshes.some(sample => JSON.stringify(shaderInputs(sample)) === inputs),
      `loading has a drawable sample for ${mesh.material.name}`);
  }
});

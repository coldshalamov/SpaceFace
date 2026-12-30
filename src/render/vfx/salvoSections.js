// Warm-up salvo sections, moved out of vfx.js (STRUCT-SPLIT-VFX-BUILDERS).
// Verbatim; vfx.js imports VFX_SALVO_SECTIONS back for its precompile drivers.

import { ArcadeStructuralFx } from '../combat/arcadeStructuralFx.js';
import { ExplosionRupture } from '../combat/explosionRupture.js';
import { createGasSystem } from '../combat/gas/gasVolumeField.js';
import { gasFilmAvailable } from '../combat/gas/gasVolumeData.js';
import { commitInstancedSpriteBuckets, createInstancedSpriteBuckets, flipbookSheetTexture, resetInstancedSpriteBuckets, writeInstancedSprite } from '../combat/instancedSpritePool.js';
import { createPersistentBeamPrecompileMeshes } from '../combat/persistentBeams.js';
import { TetherWebFx } from '../combat/tetherWebFx.js';
import { createPrecompileTrailSurfaces } from '../engineTrailSurfaces.js';
import { EmergentPayloadPresentation } from '../forceLanguage/emergentPayloadPresentation.js';
import { createEmergentPrimitivePools } from '../forceLanguage/emergentPrimitivePools.js';
import { createForceSurfacePrecompileMesh } from '../forceLanguage/sweptSurfaceBatch.js';
import { createMasslineCenterline, writeMasslineCenterline } from '../masslineCableSurface.js';
import { createMasslineRopeMaterial, createMasslineRopeSurface, writeMasslineRope } from '../masslineRope.js';
import { createTargetReticlePrecompile } from '../targetReticle.js';
import { listThrusterRecipePacks } from '../thruster/recipes/registry.js';
import { ContinuousPlumeSystem } from '../thruster/systems/continuousPlume.js';
import { DistortionField, HullScorchPool, IMPACT_KIND, WeaponDischargePool, WeaponRibbonPool, createEnergyBoltPrecompileMesh } from '../weapons/index.js';
import { createGpuParticlePool } from './gpuParticlePool.js';
import { loadKestrelThrusterTextures } from './handlers/shared.js';
import { createPowerFxPrecompileGroup } from './kit/powerFx.js';
import { mineralSeamGeometry } from './mineralSeams.js';
import * as THREE from 'three';

export const VFX_SALVO_SECTIONS = [
  {
    label: 'force-power',
    build(group, ctx) {
      group.add(createForceSurfacePrecompileMesh());
      group.add(createPowerFxPrecompileGroup());
    },
  },
  {
    label: 'trails-streaks',
    build(group, ctx) {
      const precompileTrail = createPrecompileTrailSurfaces();
      precompileTrail.ribbon.position.set(-8, 1, -4);
      group.add(precompileTrail.ribbon);
      // Batched fleet-ribbon program (per-vertex tint/shade attributes — a distinct program key
      // from the solo ribbon). Without a staged exemplar the first live NPC cohort mint links
      // inside the bloom pass.
      if (precompileTrail.ribbonBatch) {
        precompileTrail.ribbonBatch.position.set(16, 1, -4);
        group.add(precompileTrail.ribbonBatch);
      }
    },
  },
  {
    label: 'seam-sprites',
    build(group, ctx) {
      // Seam markers are instanced, vertex-coloured, additive, double-sided faults. None of the
      // generic sprite or trail probes has that exact program key, so an inactive seam pool can leave
      // its shader unlinked until a nearby asteroid wakes it during a measured flight window.
      const seamMarkers = createSeamMarkerPipelineMesh({ visibleInstances: 1 });
      seamMarkers.mesh.name = 'SF_Precompile_SeamMarkers';
      seamMarkers.mesh.position.set(0, 0.1, -7);
      group.add(seamMarkers.mesh);

      const spriteBatches = ctx.spriteBatches = createInstancedSpriteBuckets(
        group, 6, undefined, undefined, undefined, undefined, ctx.vfxTextures?.flipbookTextures,
      );
      resetInstancedSpriteBuckets(spriteBatches);
      // The factory also creates the authored fire, smoke, ring and spark.
      // Give each a drawable instance; a zero-count bucket keeps its material invisible.
      const kinds = [false, true, 'smoke', 'combustion'];
      for (const bucket of Object.values(spriteBatches.flip || {})) kinds.push(bucket.id);
      const sample = { x: -6, y: 1.5, z: -8, scale: 4, opacity: 0.7, roll: 0, r: 1, g: 0.8, b: 0.55, phase: 0.25 };
      for (const kind of kinds) {
        writeInstancedSprite(spriteBatches, kind, sample);
        sample.x += 1.5;
      }
      commitInstancedSpriteBuckets(spriteBatches);
    },
  },
  {
    label: 'lean-gpu-particles',
    build(group, ctx) {
      // Warm the actual GPU programs, with the same vertex layouts as live draws.
      const smokeSheet = flipbookSheetTexture(ctx.spriteBatches, 'smoke');
      const leanWarm = createGpuParticlePool(group, {
        shardCapacity: 4, streakCapacity: 2, puffCapacity: smokeSheet ? 2 : 0, smokeSheet,
        smokeFlow: ctx.spriteBatches.flip?.smoke.mesh.material.uniforms.uFlow.value,
        fragments: true, fragmentCapacity: 1,
      });
      leanWarm.fragments.stageSamples();
      leanWarm.spawnEmber(0, 1, -12, 1, 1, 0, 17);
      leanWarm.spawnSpark(0, 1, -12, 1, 1, 0, 29);
      leanWarm.spawnShard(-4, 1.2, -12, 6, 0, 2, 1, 2.5, 0.6, 1, 0.8, 0.3, 0.6, 0.2, 0.1,
        1.4, 0.3, 4, 0.37, 0);
      leanWarm.spawnStreak(0, 1, -12, 0, 0, 1, 1.2, 4, 0.5, 1, 0.9, 0.6, 0.7, 0);
      if (leanWarm.hasPuffFamily()) {
        leanWarm.spawnPuff(4, 1, -12, 0, 0, 1, 3, 6, 0.4, 0, 0.3, 0.3, 0.32, 0.2, 0.61, 1, 0);
      }
      leanWarm.advance(0.25);
      leanWarm.commit();
      for (const mesh of leanWarm.meshes()) mesh.name = `SF_Precompile_${mesh.name}`;
    },
  },
  {
    label: 'gas',
    build(group, ctx) {
      // A GL program links on first DRAW, and the gas pool is empty until something explodes - so
      // without a staged draw here the first burst in flight would link a raymarch program mid-frame.
      // One body per family, because the family index selects different uniform-array branches.
      // The gas textures are refcounted and shared, so this warm-up costs no extra GPU memory.
      if (!gasFilmAvailable()) return;
      const gasWarm = createGasSystem(group);
      gasWarm.emitCombustion({ x: -6, y: 1.2, z: -11, scale: 3, severity: 1, heading: 0.2 });
      gasWarm.emitFractureDust({ x: -2, y: 1.2, z: -11, scale: 2.4, severity: 0.8, heading: 1.0 });
      gasWarm.emitVent({
        x: 2, y: 1.2, z: -11, scale: 2, severity: 0.7, heading: 2.0,
        occluderX: 1, occluderY: 1.2, occluderZ: -11, occluderRadius: 1.2,
      });
      gasWarm.emitAmbient({ x: 6, y: 1.2, z: -11, scale: 5, severity: 1 });
      gasWarm.update(0, null);
      gasWarm.update(0.016, null);
    },
  },
  {
    label: 'rupture',
    build(group, ctx) {
      // Admit the same program key during startup, so the first real rupture does not compile it
      // inside a combat frame. All four material constructions share this single instanced shader —
      // family is attribute-encoded (aShape.x), so one emit already links the program — but the
      // combat variant matrix is enumerated anyway: it proves each family's admission path in the
      // warm and stays correct if a family ever splits into its own material or define.
      const ruptureWarm = new ExplosionRupture(group, { capacity: 32 });
      const ruptureFamilyEntries = [
        { materialId: 'ice' },                                        // ice
        { sourceType: 'asteroid' },                                   // mineral
        { sourceType: 'ship', cause: 'ship_collision' },              // armor
        { sourceType: 'ship', cause: 'generic' },                     // reactor
      ];
      for (const probe of ruptureFamilyEntries) {
        ruptureWarm.emitPhase('rupture', {
          serial: 7, classId: 'ordinary', x: 0, z: -8, radius: 3, dirX: 1, dirZ: 0,
          ...probe,
        });
      }
      ruptureWarm.update(0.16);
    },
  },
  {
    label: 'tether-cables-beams',
    build(group, ctx) {
      // The snarl uses a lit instanced mesh, and every Rope shares one shader. Stage a real span of each.
      const tetherWarm = new TetherWebFx(group, (x, z, out) => { out.x = x; out.z = z; return out; });
      tetherWarm.mesh.setMatrixAt(0, new THREE.Matrix4());
      tetherWarm.mesh.count = 1;
      tetherWarm.mesh.instanceMatrix.needsUpdate = true;
      tetherWarm.mesh.visible = true;
      const centerline = createMasslineCenterline(1);
      writeMasslineCenterline(centerline, { ax: -4, az: -8, dx: 8, dz: 0, px: 0, pz: 1, segments: 1 });
      const line = createMasslineRopeSurface();
      writeMasslineRope(line, centerline, { halfWidth: 0.5, load: 0, fray: 0, drift: 0, travel: 0 });
      const rope = new THREE.Mesh(line.geometry, createMasslineRopeMaterial());
      rope.frustumCulled = false;
      group.add(rope);
      group.add(createPersistentBeamPrecompileMeshes(THREE));
    },
  },
  {
    label: 'weapon-surfaces',
    build(group, ctx) {
      const weaponBolts = createEnergyBoltPrecompileMesh();
      weaponBolts.name = 'SF_Precompile_WeaponEnergyBolts';
      weaponBolts.position.set(0, 2, -8);
      group.add(weaponBolts);
      const weaponSurfaces = new WeaponDischargePool(group, { capacity: 2 });
      const warmPose = { x: 2, y: 1.2, z: -8, ax: 1, ay: 0, az: 0, targetId: null, attached: false, slant: 0 };
      const warmFlash = { life: 1, size0: 2, size1: 2.4, opacity0: 1, r: 0.2, g: 0.8, b: 1 };
      weaponSurfaces.spawn({ variant: 'pulse-bolt' }, warmPose, 'warmup', warmFlash);
      warmPose.ax = 0; warmPose.az = 1;
      weaponSurfaces.spawnImpact(warmPose, IMPACT_KIND.SHIELD, 'pulse-bolt', warmFlash);
      weaponSurfaces.update(0);
      const weaponRibbons = new WeaponRibbonPool(group, { capacity: 1, segments: 8 });
      weaponRibbons.spawn({
        entityId: 1, x: -2, y: 1.2, z: -8, width: 0.5,
        colorHead: '#34cfff', colorTail: '#5f80ff', linger: 0.1,
      });
      weaponRibbons.pushHead(1, 0, 1.2, -8);
      weaponRibbons.update(0);
      const weaponDistortion = new DistortionField({ capacity: 1 });
      weaponDistortion.spawn({ x: 4, y: 1.2, z: -8, radius: 4, strength: 1, life: 1 });
      weaponDistortion.update(0);
      group.add(weaponDistortion.mesh);
      const weaponScorch = new HullScorchPool(group, { capacity: 1 });
      weaponScorch.spawn({
        localX: -4, localY: 0.2, localZ: -8, nx: 0, ny: 1, nz: 0, life: 1,
      });
      weaponScorch.update(0);
    },
  },
  {
    label: 'thruster-plumes',
    build(group, ctx) {
      // Warm the exact production thruster shader/material path during startup for every live
      // engine family (VP-220). Without this staging draw the player ship suppresses its legacy
      // trail immediately, then compiles plume layers on the first real burn — and a late compile
      // can leave the pilot with no propulsion feedback. Recipe-driven so startup and live draw
      // cannot silently drift apart.
      const thrusterTextures = loadKestrelThrusterTextures();
      const packs = listThrusterRecipePacks();
      for (let i = 0; i < packs.length; i++) {
        const pack = packs[i];
        const plume = new ContinuousPlumeSystem(THREE, pack.main, {
          textures: thrusterTextures,
          maxSockets: 1,
          distortionEnabled: false,
        });
        plume.update(1 / 60, 1, [{ x: -18 + i * 2.5, y: 1, z: -12, ax: 1, ay: 0, az: 0 }], {
          boost: i === 0 ? 0.65 : 0.2,
          a11y: { reducedMotion: false, reducedFlash: false, lowQuality: false, qualityTier: 'high' },
        });
        plume.group.name = i === 0
          ? 'SF_Precompile_Hitch_Main_Plume'
          : `SF_Precompile_Family_${pack.profileId}`;
        plume.group.userData.precompileStaging = true;
        plume.group.userData.engineProfileId = pack.profileId;
        group.add(plume.group);
      }
    },
  },
  {
    label: 'emergent-arcade',
    build(group, ctx) {
      // Emergent combat structures (energy arcs, pressure rings, deposits, splinters) live in a
      // lazily-created pool — the first real event used to link 4 bespoke programs plus the
      // force-particle transport inside a presented combat frame. One packet per family drives
      // every instanced mesh visible here so the link lands inside the salvo.
      const emergentWarm = createEmergentPrimitivePools();
      group.add(emergentWarm.group);
      emergentWarm.update({
        simTime: 0.016,
        emergent: {
          presentation: [
            { kind: 'arc', x: -12, z: -14, x2: -9, z2: -14, scale: 1, yaw: 0 },
            { kind: 'ring', x: -4, z: -14, x2: -4, z2: -14, scale: 3, yaw: 0 },
            { kind: 'gel', x: 4, z: -14, x2: 4, z2: -14, scale: 8, yaw: 0 },
            { kind: 'prism', x: 12, z: -14, x2: 12, z2: -14, scale: 2, yaw: 0.6 },
          ],
          presentationCount: 4,
          flashes: [
            { kind: 'arc', x: -12, z: -14, x2: -9, z2: -14, scale: 1, yaw: 0, ttl: 0.1 },
            { kind: 'ring', x: -4, z: -14, x2: -4, z2: -14, scale: 3, yaw: 0, ttl: 0.15 },
          ],
          fields: [{ x: 4, z: -14, radius: 8, life: 1.5 }],
          prisms: [{ x: 12, z: -14, radius: 2, yaw: 0.6, life: 2 }],
        },
      }, null);

      // Retained payloads use lit instanced RGBA. Stage the same material and instance
      // attributes so a player's first sticky dart does not introduce a new combat-frame program.
      const payloadWarm = new EmergentPayloadPresentation(group, {
        toLocal: (x, z, out) => { out.x = x; out.z = z; return out; },
      });
      for (const mesh of payloadWarm.meshes.values()) {
        mesh.count = 1;
        mesh.visible = true;
        mesh.geometry.getAttribute('color').setXYZW(0, 1, 1, 1, 1);
      }

      // Arcade structural pools (blades, broken arcs, physical shards, plates) are created lazily on
      // the first structural impact — 2 additive surface programs + 2 lit standard variants used to
      // link inside the same combat frame the wreck announced. A spawn plus one update flips each
      // pool's instanced mesh visible here so the link lands in the salvo instead.
      const arcadeWarm = new ArcadeStructuralFx(group);
      arcadeWarm.spawnBlade({ life: 0.4, x: -14, z: -14, length0: 3, width0: 1.2, color: 0xffb060 });
      arcadeWarm.spawnArc({ life: 0.4, x: -10, z: -14, length0: 2, width0: 1, color: 0xffd090 });
      arcadeWarm.spawnShard({ life: 0.4, x: 14, z: -14, length0: 1.5, width0: 1 });
      arcadeWarm.spawnPlate({ life: 0.4, x: 18, z: -14, length0: 2.5, width0: 1.6 });
      arcadeWarm.update(0.016);
    },
  },
  {
    label: 'fracture-vein',
    build(group, ctx) {
      // Fracture-vein strips (asteroidMotionPresentation ensureVeinRig) mount nested under an
      // already-presented asteroid root the first time a rock cracks past 2% — outside the scene
      // mount watch — with a program key nothing else pins: mapless MeshBasicMaterial, additive,
      // double-sided, forceSinglePass, toneMapped:false. One strip with the byte-matched recipe
      // stages the link at startup instead of inside a mining frame.
      const veinSpecimenGeo = new THREE.BufferGeometry();
      veinSpecimenGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
        -0.5, 0, -14, 0.5, 0, -14, 0, 0.5, -14,
      ]), 3));
      const veinSpecimen = new THREE.Mesh(veinSpecimenGeo, new THREE.MeshBasicMaterial({
        color: 0xff9a3c, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true,
        side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
      }));
      veinSpecimen.name = 'SF_Precompile_FractureVein';
      group.add(veinSpecimen);
    },
  },
  {
    // The pointer and the selection circle mount mid-flight on the first Tab; their programs link
    // here, never inside the frame that draws the lock (the draw guard hides an unlinked drawable).
    label: 'target-reticle',
    build(group) {
      group.add(createTargetReticlePrecompile());
    },
  },
];

export const VFX_SALVO_SECTION_LABELS = Object.freeze(VFX_SALVO_SECTIONS.map((s) => s.label));

export function createSeamMarkerPipelineMesh({ visibleInstances = 0 } = {}) {
  const capacity = 96;
  const geometry = mineralSeamGeometry();
  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.9,
    depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = 'Mining_FractureSeams';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  mesh.count = Math.max(0, Math.min(capacity, Math.floor(Number(visibleInstances) || 0)));
  if (mesh.count > 0) {
    mesh.setMatrixAt(0, new THREE.Matrix4());
    mesh.instanceColor.setXYZ(0, 1, 0.7, 0.36);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  }
  return { mesh, capacity };
}

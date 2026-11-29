import * as THREE from 'three';
import { createFoundrySet } from '../../src/render/arenaSets/foundrySet.js';
import { disposeAuthoredAssetRuntime } from '../../src/render/assetLoader.js';
import { BEAM_COOLING_S, PersistentCombatBeamPool } from '../../src/render/combat/persistentBeams.js';
import {
  bindAuthoredPartsRuntime,
  cancelAuthoredUpgradeQueue,
  disposeDetachedObject,
  pumpAuthoredUpgradeQueue,
  wrapShipWithAuthoredParts,
} from '../../src/render/partsLibrary.js';
import { preloadRockSurfaceLibrary } from '../../src/render/rockSurfaceLibrary.js';
import { prepareStartupGeometryResidency } from '../../src/render/startupGpuResidency.js';
import { geometryGpuResident } from '../../src/render/residencyManager.js';
import { createVisualFactory } from '../../src/render/visualFactory.js';
import { resolveMuzzleProfile } from '../../src/render/vfxProfiles.js';
import { loadPictureImageTexture } from '../../src/render/worker/pictureImageTexture.js';
import { createPictureMassline } from '../../src/render/worker/pictureMassline.js';
import {
  makeSwarmStockVisualSpec,
  representativeCombatActorRecipe,
} from '../../src/runtime/representativeCombatActors.js';

const CORSAIR_HULL = '/wholeships/ashline_rig_corsair_blade.glb';
const BEAM_WEAPON = 'wpn_beam_laser_m';

function packetNote(stage, details) {
  globalThis.postMessage?.({ type: 'native-picture-fixture', stage, details });
}

function isCorsairHull(url) {
  return typeof url === 'string' && url.endsWith(CORSAIR_HULL);
}

function preparePacketActor(selection, type, admitRecipe) {
  const { id, occupantGeneration, visualRecipeKey, epoch, birthTick, appearanceRevision } = selection;
  const recipe = representativeCombatActorRecipe(visualRecipeKey);
  if (recipe?.type !== type || !admitRecipe(recipe)
      || ![id, occupantGeneration, visualRecipeKey, epoch].every(value => Number.isSafeInteger(value) && value > 0)
      || ![birthTick, appearanceRevision].every(value => Number.isSafeInteger(value) && value >= 0)) {
    throw new Error(`Picture packet ${type} requires a canonical recipe and an exact committed life`);
  }
  return {
    entity: {
      ...recipe, id, occupantGeneration, birthTick, worldEpoch: epoch, appearanceRevision,
      visualRecipe: recipe, alive: true, data: { ...recipe.data },
    },
    select(actors) {
      const committed = actors?.byId?.get(id);
      if (committed?.id !== id || committed.alive !== true || committed.visualRecipe?.key !== visualRecipeKey
          || committed.worldEpoch !== epoch || committed.occupantGeneration !== occupantGeneration
          || committed.birthTick !== birthTick || committed.appearanceRevision !== appearanceRevision
          || committed.radius !== recipe.radius || (type === 'ship' && committed.team !== recipe.team)) {
        packetNote('actor-refused', {
          expected: { ...selection, radius: recipe.radius, team: recipe.team },
          received: committed && { id: committed.id, alive: committed.alive, epoch: committed.worldEpoch,
            occupantGeneration: committed.occupantGeneration, birthTick: committed.birthTick,
            appearanceRevision: committed.appearanceRevision, visualRecipeKey: committed.visualRecipe?.key,
            radius: committed.radius, team: committed.team },
        });
        return null;
      }
      return committed;
    },
  };
}

export async function preparePictureScene({ renderer, graph, data, signal }) {
  const packetActor = data.packetActor == null ? null : preparePacketActor(data.packetActor, 'ship', () => true);
  const packetTarget = data.packetLineTarget == null ? null
    : preparePacketActor(data.packetLineTarget, 'asteroid', recipe =>
      recipe.data.typeId === 'ast_rescue_rock' && recipe.data.rescueRole === 'rock');
  if (packetTarget && (!packetActor || data.packetLine !== true)) {
    throw new Error('Picture packet Line target requires a packet actor and committed Line');
  }
  const worldAnchor = packetActor ? data.worldAnchor : null;
  if (worldAnchor != null && (!Number.isFinite(worldAnchor.x) || !Number.isFinite(worldAnchor.z))) {
    throw new Error('Picture packet world anchor requires finite x and z');
  }
  const { x: anchorX, z: anchorZ } = worldAnchor ?? { x: 0, z: 0 };
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x141d31);
  const foundry = createFoundrySet(scene, {
    renderer, requireAuthoredProps: true, signal,
    shadows: false,
    loadDeckTexture: path => data.windowLoader
      ? new THREE.TextureLoader().loadAsync('/' + path)
      : loadPictureImageTexture('/' + path, signal),
  });
  const camera = new THREE.OrthographicCamera(-340, 340, 255, -255, 1, 1100);
  camera.position.set(anchorX, 620, anchorZ + 220);
  camera.lookAt(anchorX, 0, anchorZ);
  camera.updateMatrixWorld();
  scene.add(new THREE.AmbientLight(0xffffff, 0.8));
  const light = new THREE.DirectionalLight(0xe4f0ff, 2.1);
  light.position.set(4, 4, 3);
  scene.add(light);
  let acceptedSequence = 0;
  let observedSequence = 0;
  let disposed = false;
  let actor;
  let committedPose = null;
  let lineTarget;
  let lineTargetPose = null;
  let observedLineTarget = false;
  let beamPool;
  let beamTarget = null;
  let beamReleaseTime = -Infinity;
  let expectBeamDraw = false;
  let observedBeamLayers = 0;
  let massline;
  let expectLineDraw = false;
  let observedLineLayers = 0;
  const restoreDrawCallbacks = [];
  const entity = packetActor?.entity ?? {
    ...makeSwarmStockVisualSpec('corsair_raider'), id: 'picture-corsair-raider', alive: true,
  };
  const state = { entities: new Map([[entity.id, entity]]), render: { renderer, scene, camera } };
  const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);

  function observeColorDraw(mesh, observe) {
    const previous = mesh.onAfterRender;
    mesh.onAfterRender = function (...args) {
      previous.apply(this, args);
      if (args[1] === scene && args[2] === camera && renderer.getRenderTarget() === graph.sceneTarget) observe();
    };
    restoreDrawCallbacks.push(() => { mesh.onAfterRender = previous; });
  }

  function matchesCommittedPose(mesh, { latestPos, latestRot }) {
    const translation = mesh.matrixWorld.elements;
    return translation[12] === latestPos.x && translation[13] === latestPos.y
      && translation[14] === latestPos.z && mesh.rotation.y === latestRot;
  }

  function placeCommittedActor(mesh, { latestPos, latestRot }) {
    mesh.position.set(latestPos.x, latestPos.y, latestPos.z);
    mesh.rotation.y = latestRot;
    mesh.updateMatrix();
    mesh.visible = true;
  }

  function drewBeamAtTarget(mesh) {
    if (!beamTarget) return false;
    const position = mesh.geometry.getAttribute('position');
    const x = (position.getX(2) + position.getX(3)) / 2;
    const z = (position.getZ(2) + position.getZ(3)) / 2;
    return Math.abs(x - beamTarget.x) < 0.001 && Math.abs(z - beamTarget.z) < 0.001;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    signal.removeEventListener('abort', dispose);
    for (const restore of restoreDrawCallbacks) restore();
    restoreDrawCallbacks.length = 0;
    cancelAuthoredUpgradeQueue(scene, 'picture-scene-disposed');
    if (actor) {
      actor.removeFromParent();
      disposeDetachedObject(actor, state);
    }
    beamPool?.dispose();
    massline?.dispose();
    lineTarget?.removeFromParent();
    unbind();
    foundry.dispose();
    disposeAuthoredAssetRuntime(renderer);
  }

  signal.addEventListener('abort', dispose, { once: true });
  try {
    signal.throwIfAborted();
    await foundry.ready;
    signal.throwIfAborted();
    foundry.center.x = anchorX;
    foundry.center.z = anchorZ;
    foundry.frame(0);
    // The authored boundary retains the game's visual construction and palette.
    // Pin the same full-quality body on both surfaces for the comparison.
    const factory = createVisualFactory();
    actor = wrapShipWithAuthoredParts(entity, factory.build(entity), {
      releaseMode: true, requiredWholeShip: true,
    });
    actor.userData.presentationEntityId = entity.id;
    entity.mesh = actor;
    scene.add(actor);
    const admission = actor.userData.requestAuthoredUpgrade(renderer, scene, {
      signal, lodLevel: 'lod0', admissionVisible: true,
    });
    // Preparation owns this initial admission before a transferred canvas has
    // any display callbacks to drive the ordinary flight queue.
    pumpAuthoredUpgradeQueue(scene);
    const result = await admission;
    signal.throwIfAborted();
    const hullUrls = actor.userData.authoredSlots?.hull ?? [];
    const isAdmittedHull = packetActor
      ? url => typeof url === 'string' && url.length > 0 && hullUrls.includes(url)
      : isCorsairHull;
    if (actor.userData.authoredAssetState !== 'authored' || !hullUrls.some(isAdmittedHull)) {
      throw new Error(`Picture ${entity.data.defId} did not admit its release hull (${result?.status || actor.userData.authoredAssetState})`);
    }
    let hullDrawables = 0;
    actor.traverseVisible(mesh => {
      if (!mesh.isMesh) return;
      const { spacefacePartUrl, spacefacePartUrls } = mesh.userData;
      if (!isAdmittedHull(spacefacePartUrl) && !spacefacePartUrls?.some(isAdmittedHull)) return;
      hullDrawables++;
      observeColorDraw(mesh, () => {
        if (packetActor && !matchesCommittedPose(actor, committedPose)) return;
        observedSequence = acceptedSequence;
      });
    });
    if (hullDrawables === 0) throw new Error(`Picture ${entity.data.defId} hull has no visible authored drawables`);
    if (packetActor) {
      // Keep the prepared owner mounted until retirement. The first accepted packet
      // controls visibility without releasing the authored hull's residency lease.
      actor.visible = false;
      if (data.packetLine === true) {
        massline = createPictureMassline(scene);
        for (const [index, mesh] of massline.meshes.entries()) {
          observeColorDraw(mesh, () => { observedLineLayers |= 1 << index; });
        }
      }
      if (packetTarget) {
        const maps = await preloadRockSurfaceLibrary(renderer, {
          ktx2: false,
          loadTexture: url => data.windowLoader
            ? new THREE.TextureLoader().loadAsync(url)
            : loadPictureImageTexture(url, signal),
        });
        signal.throwIfAborted();
        lineTarget = factory.build(packetTarget.entity);
        const body = lineTarget.userData.asteroidBody;
        const sameSkin = material => material?.map === maps.baseColor && material.normalMap === maps.normal
          && material.aoMap === maps.orm && material.roughnessMap === maps.orm && material.metalnessMap === maps.orm;
        if (!body?.isMesh || body.userData.asteroidInstanceTypeId !== 'ast_common_rock' || !sameSkin(body.material)) {
          throw new Error('Picture packet Line target did not admit the common-rock PBR skin');
        }
        const residency = await prepareStartupGeometryResidency(renderer, [lineTarget], {
          isActive: () => !signal.aborted,
        });
        signal.throwIfAborted();
        if (residency.skipped || !geometryGpuResident(body.geometry)) {
          throw new Error('Picture packet Line target geometry did not become resident');
        }
        lineTarget.userData.presentationEntityId = packetTarget.entity.id;
        lineTarget.visible = false;
        scene.add(lineTarget);
        observeColorDraw(body, () => {
          observedLineTarget = matchesCommittedPose(lineTarget, lineTargetPose) && sameSkin(body.material);
        });
      }
    } else {
      beamPool = new PersistentCombatBeamPool(THREE, { scene });
      scene.add(beamPool.group);
      for (const [index, mesh] of [beamPool.core, beamPool.halo].entries()) {
        observeColorDraw(mesh, () => {
          observedBeamLayers |= drewBeamAtTarget(mesh) ? 1 << index : 4;
        });
      }
    }
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    scene, camera,
    applySnapshot(snapshot, sequence) {
      // The authored Foundry set previews the selected actor and optional committed cable.
      if (packetActor) {
        observedSequence = 0;
        observedLineLayers = 0;
        observedLineTarget = false;
        committedPose = packetActor.select(snapshot?.actors);
        if (!committedPose) {
          actor.visible = false;
          return null;
        }
        if (packetTarget) {
          lineTarget.visible = false;
          lineTargetPose = packetTarget.select(snapshot.actors);
          if (!lineTargetPose) return null;
          const line = snapshot.line?.tether;
          if (line && (line.targetId !== lineTargetPose.id
              || line.targetGeneration !== lineTargetPose.occupantGeneration
              || line.worldEpoch !== lineTargetPose.worldEpoch)) {
            packetNote('line-target-refused', { sequence, targetId: line.targetId, targetGeneration: line.targetGeneration });
            return null;
          }
        }
        if (massline) {
          const lineDraw = massline.apply(snapshot);
          if (lineDraw === null) {
            packetNote('line-refused', { sequence, managed: snapshot?.line?.managed });
            return null;
          }
          expectLineDraw = lineDraw;
        }
        acceptedSequence = sequence;
        placeCommittedActor(actor, committedPose);
        if (packetTarget) placeCommittedActor(lineTarget, lineTargetPose);
        return { time: 0 };
      }
      if (!Number.isFinite(snapshot?.x)) return null;
      const target = snapshot.beam;
      if (target != null && (!Number.isFinite(target.x) || !Number.isFinite(target.z))) return null;
      acceptedSequence = sequence;
      observedSequence = 0;
      observedBeamLayers = 0;
      actor.position.x = snapshot.x * 55;
      actor.rotation.y = snapshot.x * 0.12;
      const effectTime = sequence / 60;
      const beams = [];
      if (target) {
        beamTarget = target;
        beamReleaseTime = Infinity;
        beams.push({
          beamKey: entity.id, ownerId: entity.id, weaponId: BEAM_WEAPON,
          from: { x: actor.position.x, y: 5, z: 0 }, to: target,
        });
      } else if (beamReleaseTime === Infinity) {
        beamReleaseTime = effectTime;
      }
      expectBeamDraw = effectTime - beamReleaseTime < BEAM_COOLING_S;
      beamPool.applyCombatFrame({ active: true, epoch: 1, sequence, tick: sequence, beams }, effectTime,
        beam => resolveMuzzleProfile(beam.weaponId));
      // Keep the shader's production screen-space floor on this orthographic fixture.
      const width = 8 * (camera.right - camera.left) / renderer.domElement.width;
      beamPool.update(effectTime, null, null, width);
      return { time: 0 };
    },
    confirmSubmission(sequence) {
      if (packetActor && observedSequence !== sequence) {
        packetNote('hull-draw-missing', {
          sequence, pos: committedPose?.latestPos, yaw: committedPose?.latestRot,
          placed: actor.position, placedYaw: actor.rotation.y, visible: actor.visible,
        });
      }
      const lineSubmitted = !massline || observedLineLayers === (expectLineDraw ? 7 : 0);
      if (!lineSubmitted) packetNote('line-draw-missing', { sequence, expectLineDraw, observedLineLayers });
      if (packetTarget && !observedLineTarget) packetNote('line-target-draw-missing', { sequence });
      return !disposed && renderer.getContext().isContextLost() === false && observedSequence === sequence
        && lineSubmitted && (!packetTarget || observedLineTarget)
        && (packetActor !== null || (beamPool.activeCount === Number(expectBeamDraw)
          && observedBeamLayers === (expectBeamDraw ? 3 : 0)));
    },
    dispose,
  };
}

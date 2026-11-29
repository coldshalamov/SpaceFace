import * as THREE from 'three';
import { FACTION_PALETTES } from '../../data/palettes.js';
import { ACTIVE_COMBAT_BEAM_CAPACITY } from '../../runtime/combatBeamFrames.js';
import { beamViewDistance, PersistentCombatBeamPool } from '../combat/persistentBeams.js';
import { projectileOnReadableFrame, tableVfxDrawWuFromState } from '../tabletopPolicy.js';
import { resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';
import { partIdFromSlotUrls, resolveMuzzleProfile } from '../vfxProfiles.js';
import { worldSizeForPixels } from '../weapons/pixelFloor.js';
import { createWeaponVfxPresenter } from '../weapons/presenter.js';
import { FLIGHT_MODE, recipeUsesRibbonWake } from '../weapons/recipes.js';

const validPoint = (pose) => Number.isFinite(pose?.x) && Number.isFinite(pose?.y) && Number.isFinite(pose?.z);
const positiveInteger = (value) => Number.isSafeInteger(value) && value > 0;

/** Draw active packet weapons through their ordinary presentation pools. */
export function createPictureWeapons(scene, { settings, toLocalXZ, actorRootFor, renderer, graph } = {}) {
  const state = { settings, camera: {}, world: {}, weaponVfxProjectiles: [], simTime: 0 };
  const weapons = createWeaponVfxPresenter({ scene, state, toLocalXZ });
  const beams = new PersistentCombatBeamPool(THREE, { maxBeams: ACTIVE_COMBAT_BEAM_CAPACITY, scene });
  scene.add(beams.group);
  let epoch = 0;
  let sequence = 0;
  let lifecycle = 0;
  let beamActors;
  const view = { active: true };
  const projectileIds = new Set();
  const visibleProjectiles = [];
  const beamKeys = new Set();
  const look = { x: 0, z: 0 };
  const source = { x: 0, z: 0 };
  let colorCamera = null;
  let colorTarget = null;
  let expectedLayers = 0;
  let drawnLayers = 0;
  let awaitingColorDraw = false;
  const callsBefore = new Float64Array(4);
  const failure = { reason: null, expectedLayers: 0, drawnLayers: 0 };

  function resetColorDraw() {
    colorCamera = null;
    colorTarget = null;
    expectedLayers = drawnLayers = 0;
    awaitingColorDraw = false;
    callsBefore.fill(NaN);
  }

  const drawRoots = [weapons.bolts.mesh, weapons.ribbons.mesh, beams.core, beams.halo];
  const stopObserving = drawRoots.map((mesh, index) => {
    const bit = 1 << index;
    const { material: authoredMaterial, geometry: authoredGeometry } = mesh;
    const { onBeforeRender, onAfterRender } = mesh;
    function isColorDraw(drawingRenderer, drawnScene, camera, geometry, material) {
      return awaitingColorDraw && (expectedLayers & bit) !== 0 && colorTarget != null
        && drawingRenderer === renderer && drawnScene === scene && camera === colorCamera
        && renderer.getRenderTarget() === colorTarget && graph.sceneTarget === colorTarget
        && geometry === authoredGeometry && material === authoredMaterial && material.colorWrite
        && mesh.visible && (mesh.parent === scene || (mesh.parent === beams.group && beams.group.visible));
    }
    mesh.onBeforeRender = function (drawingRenderer, drawnScene, camera, geometry, material, group) {
      onBeforeRender.call(this, drawingRenderer, drawnScene, camera, geometry, material, group);
      callsBefore[index] = isColorDraw(drawingRenderer, drawnScene, camera, geometry, material)
        ? renderer.info.render.calls : NaN;
    };
    mesh.onAfterRender = function (drawingRenderer, drawnScene, camera, geometry, material, group) {
      onAfterRender.call(this, drawingRenderer, drawnScene, camera, geometry, material, group);
      if (isColorDraw(drawingRenderer, drawnScene, camera, geometry, material)
          && renderer.info.render.calls > callsBefore[index]) drawnLayers |= bit;
      callsBefore[index] = NaN;
    };
    return () => {
      mesh.onBeforeRender = onBeforeRender;
      mesh.onAfterRender = onAfterRender;
    };
  });

  function beamProfile(beam) {
    const candidate = beamActors?.get(beam.ownerId);
    const owner = candidate?.alive && candidate.worldEpoch === epoch
      && candidate.occupantGeneration === beam.ownerGeneration ? candidate : null;
    const authored = owner && actorRootFor?.(owner)?.userData;
    const contract = authored?.authoredRenderContract || authored?.renderContract;
    const slots = authored?.presentationOccupantGeneration === beam.ownerGeneration
      ? authored.authoredSlots || contract?.authoredSlots : null;
    const profile = resolveMuzzleProfile(beam.weaponId, partIdFromSlotUrls(slots, 'weapon', beam.hardpointIdx));
    if (owner && profile.lane === 'energy') {
      const palette = FACTION_PALETTES[owner.factionId || owner.data?.factionId];
      profile.accentColor = palette?.accent || palette?.emissive || '#66ccff';
    }
    return profile;
  }

  function clear() {
    weapons.resetTransientMatter();
    beams.clear();
    state.weaponVfxProjectiles = [];
    state.entities = null;
    epoch = sequence = lifecycle = 0;
    beamActors = null;
  }

  function reject(reason) {
    failure.reason = reason;
    clear();
    return null;
  }

  return {
    drawRoots,
    roots: [...weapons.getOwnerRoots().filter(Boolean), beams.group],
    get lastFailure() { return failure.reason == null ? null : failure; },
    apply(snapshot, { camera, viewportHeight = 1000, focus, frameOrigin, liveZoom, cameraTilt } = {}) {
      resetColorDraw();
      failure.reason = null;
      failure.expectedLayers = failure.drawnLayers = 0;
      const observation = snapshot?.observation;
      const shots = snapshot?.projectiles?.entities;
      const activeBeams = snapshot?.beams;
      if (!positiveInteger(observation?.epoch) || !positiveInteger(observation.sequence)
          || !Number.isSafeInteger(observation.coverageTick) || observation.coverageTick < 0
          || !Array.isArray(shots) || !Array.isArray(activeBeams?.beams)
          || activeBeams.epoch !== observation.epoch || activeBeams.sequence !== observation.sequence
          || activeBeams.tick !== observation.coverageTick || activeBeams.beams.length > ACTIVE_COMBAT_BEAM_CAPACITY) {
        return reject('weapon-packet-coverage');
      }
      beamActors = snapshot.actors?.byId;
      state.entities = beamActors;
      state.playerId = observation.playerId;
      Object.assign(state.camera, { focus, liveZoom, tilt: cameraTilt, aspect: camera?.aspect, fov: camera?.fov });
      state.world.frameOrigin = frameOrigin;
      const player = beamActors?.get(state.playerId);
      const drawWu = tableVfxDrawWuFromState(state);
      projectileIds.clear();
      visibleProjectiles.length = 0;
      for (const shot of shots) {
        if (!shot?.alive || shot.worldEpoch !== observation.epoch || !positiveInteger(shot.id)
            || !positiveInteger(shot.occupantGeneration) || !validPoint(shot.pos)
            || !validPoint(shot.prevPos) || !validPoint(shot.vel) || !shot.visualRecipe?.flight
            || projectileIds.has(shot.id)) return reject('projectile-row');
        projectileIds.add(shot.id);
        if (!projectileOnReadableFrame(state, shot.pos, player?.pos, drawWu, look)) continue;
        // Non-card recipes can depend on a missile hull or on an event-owned visual.
        if (shot.visualRecipe.flight.mode !== FLIGHT_MODE.ENERGY_CARD) return reject('projectile-recipe');
        visibleProjectiles.push(shot);
      }
      if (visibleProjectiles.length > weapons.bolts.capacity) return reject('projectile-capacity');
      beamKeys.clear();
      for (const beam of activeBeams.beams) {
        const actor = beamActors?.get(beam?.ownerId);
        if (!beam?.continuous || !positiveInteger(beam.ownerId) || !positiveInteger(beam.ownerGeneration)
            || !positiveInteger(beam.beamBurst) || beam.sequence !== observation.sequence
            || beam.tick !== observation.coverageTick || typeof beam.weaponId !== 'string'
            || typeof beam.beamKey !== 'string' || beamKeys.has(beam.beamKey)
            || !validPoint(beam.from) || !validPoint(beam.to)
            || (beam.from.x === beam.to.x && beam.from.z === beam.to.z)
            || (actor && (!actor.alive || actor.worldEpoch !== observation.epoch
              || actor.occupantGeneration !== beam.ownerGeneration))) return reject('beam-row');
        beamKeys.add(beam.beamKey);
      }
      const sameWorld = epoch === observation.epoch && lifecycle === observation.lifecycleGeneration;
      if (sameWorld && observation.sequence < sequence) return reject('weapon-packet-sequence');
      if (!sameWorld) {
        weapons.resetTransientMatter();
        beams.clear();
      }
      epoch = observation.epoch;
      sequence = observation.sequence;
      lifecycle = observation.lifecycleGeneration;
      const now = observation.coverageTick / 60;
      const dt = sameWorld ? Math.max(0, now - state.simTime) : 0;
      state.simTime = now;
      state.weaponVfxProjectiles = shots;
      weapons.update(dt, { camera, viewportHeight, interpolationAlpha: 1 });
      if (weapons.bolts.mesh.count !== visibleProjectiles.length) return reject('projectile-pool-count');
      for (const shot of visibleProjectiles) {
        const slot = weapons.bolts.byEntity.get(shot.id);
        if (weapons.bolts.occupantGenerations[slot] !== shot.occupantGeneration) return reject('projectile-pool-life');
        if (recipeUsesRibbonWake(shot.visualRecipe)) {
          const wake = weapons.ribbons.byEntity.get(shot.id);
          if (!(weapons.ribbons.drawSlots[wake] >= 0)) return reject('projectile-wake-slot');
        }
      }

      view.epoch = epoch;
      view.sequence = sequence;
      view.tick = observation.coverageTick;
      view.beams = activeBeams.beams;
      // The packet's origin is from the firing life. Keep both authoritative endpoints.
      beams.applyCombatFrame(view, now, beamProfile);
      const local = player?.pos && (toLocalXZ
        ? toLocalXZ(player.pos.x, player.pos.z, source) : player.pos);
      const distance = beamViewDistance(camera, local, liveZoom);
      const pixelFloor = worldSizeForPixels(distance, 8, camera?.fov, viewportHeight);
      beams.update(now, toLocalXZ, resolveVfxAccessibilityProfile(settings), pixelFloor);
      if (!activeBeams.beams.every(beam => beams.containsCommittedBeam(beam))) return reject('beam-pool-life');
      colorCamera = camera;
      colorTarget = graph?.sceneTarget;
      expectedLayers = (visibleProjectiles.length > 0 ? 1 : 0)
        | (weapons.ribbons.live > 0 ? 2 : 0) | (beams.activeCount > 0 ? 12 : 0);
      awaitingColorDraw = colorTarget != null && colorCamera != null && renderer != null;
      return true;
    },
    hasVisibleProjectile(id, generation) {
      return visibleProjectiles.some(shot => shot.id === id && shot.occupantGeneration === generation);
    },
    retryColorDraw() {
      drawnLayers = 0;
      callsBefore.fill(NaN);
      if (failure.reason === 'weapon-color-draw' || failure.reason === 'weapon-packet-sequence') {
        failure.reason = null;
        failure.expectedLayers = failure.drawnLayers = 0;
      }
    },
    confirmColorDraw({ retainForRetry = false, observationSequence = sequence } = {}) {
      const currentPacket = observationSequence === sequence;
      const complete = currentPacket && awaitingColorDraw && graph.sceneTarget === colorTarget && drawnLayers === expectedLayers;
      if (!complete && failure.reason == null) {
        failure.reason = currentPacket ? 'weapon-color-draw' : 'weapon-packet-sequence';
        failure.expectedLayers = expectedLayers;
        failure.drawnLayers = drawnLayers;
      }
      if (!retainForRetry) resetColorDraw();
      return complete;
    },
    dispose() {
      resetColorDraw();
      for (const stop of stopObserving) stop();
      beams.dispose();
      weapons.dispose();
    },
  };
}

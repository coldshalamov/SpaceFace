import * as THREE from 'three';
import {
  createMasslineCenterline, createMasslineCollarSurface, createMasslineRibbonSurface,
  disposeMasslineSurface, writeMasslineCenterline, writeMasslineCollarSurface, writeMasslineRibbonSurface,
} from '../masslineCableSurface.js';
import {
  resolveMasslineCableProfile, resolveMasslineCableRadiance, resolveMasslineWhipGlow,
} from '../masslinePresentation.js';
import { createMasslineRibbonMaterial, updateEnergyMaterial } from '../energy/energyMaterials.js';

function validEndpoint(anchor, endpoint, id, generation, epoch, actors) {
  if (!endpoint?.alive || endpoint.id !== id || endpoint.occupantGeneration !== generation
      || endpoint.worldEpoch !== epoch || !anchor
      || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y) || !Number.isFinite(anchor.z)) return false;
  // The attachment row already carries exact-life anchors for endpoints outside the actor subset.
  const actor = actors?.byId?.get(id);
  return !actor || (actor.alive === true && actor.id === id
    && actor.occupantGeneration === generation && actor.worldEpoch === epoch);
}

const ZERO_ORIGIN = Object.freeze({ x: 0, z: 0 });

/** Resident cable draws for the committed worker picture. Release and snap effects are event-owned. */
export function createPictureMassline(scene, { frameOrigin = ZERO_ORIGIN } = {}) {
  const centerline = createMasslineCenterline();
  const surfaces = [createMasslineRibbonSurface(), createMasslineRibbonSurface(), createMasslineCollarSurface()];
  const meshes = surfaces.map((surface, index) => {
    const material = createMasslineRibbonMaterial({
      name: ['sf-tether-core', 'sf-tether-halo', 'sf-tether-ferrules'][index],
      color: 0x39d0ff,
      sheath: [0, 1, 0.6][index],
    });
    const mesh = new THREE.Mesh(surface.geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = [10, 9, 11][index];
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  });
  const cool = new THREE.Color(0x39d0ff);
  const warm = new THREE.Color(0xffb35c);
  const hot = new THREE.Color(0xff5c5c);
  const color = new THREE.Color();
  const profile = {};
  const radiance = {};

  return {
    meshes,
    apply(snapshot) {
      for (const mesh of meshes) mesh.visible = false;
      if (!snapshot?.line?.managed) return null;
      const { tether } = snapshot.line;
      if (!tether) return false;
      const { actors, observation } = snapshot;
      const { source, target, sourceId, targetId, sourceGeneration, targetGeneration,
        sourceAnchor, targetAnchor, worldEpoch, phase } = tether;
      if (tether.active !== true || !Number.isSafeInteger(worldEpoch) || worldEpoch <= 0
          || worldEpoch !== observation?.epoch || !Number.isFinite(observation.coverageTick)
          || !Number.isSafeInteger(sourceId) || sourceId <= 0
          || !Number.isSafeInteger(targetId) || targetId <= 0 || sourceId === targetId
          || !Number.isSafeInteger(sourceGeneration) || sourceGeneration <= 0
          || !Number.isSafeInteger(targetGeneration) || targetGeneration <= 0
          || !validEndpoint(sourceAnchor, source, sourceId, sourceGeneration, worldEpoch, actors)
          || !validEndpoint(targetAnchor, target, targetId, targetGeneration, worldEpoch, actors)) return null;
      const dx = targetAnchor.x - sourceAnchor.x;
      const dz = targetAnchor.z - sourceAnchor.z;
      const chord = Math.hypot(dx, dz);
      if (!(chord > 1e-6 && Number.isFinite(chord))) return null;
      const px = -dz / chord;
      const pz = dx / chord;
      const load = THREE.MathUtils.clamp(Math.max(tether.load ?? 0, tether.strain), 0, 1);
      const reel = tether.reeling ? THREE.MathUtils.clamp(tether.reelStrength, 0, 1) : 0;
      const taut = phase === 'loaded' || phase === 'overload' || load > 0.5;
      const tangential = source.vel.x * px + source.vel.z * pz;
      const slackBow = Math.min(Math.max(0, tether.restLength - chord) * 0.42, 24)
        * Math.max(0.15, 1 - load) * (tangential > 4 ? -1 : 1);
      const shiverAmplitude = load * load * 0.52 * Math.min(1, chord / 40);
      const time = observation.coverageTick / 60;
      resolveMasslineCableProfile({
        chord, load, reel, taut, bowMagnitude: Math.abs(slackBow),
        shiverAmplitude, shiverCycles: 47.3 / (2 * Math.PI),
      }, profile);
      writeMasslineCenterline(centerline, {
        ax: sourceAnchor.x - frameOrigin.x, az: sourceAnchor.z - frameOrigin.z,
        dx, dz, px, pz, segments: profile.segments,
        slackBow, shiverAmplitude, shiverPhase: time * 41, shiverPhaseFast: time * 97,
      });
      writeMasslineRibbonSurface(surfaces[0], centerline, profile.coreHalfWidth, 1.5);
      writeMasslineRibbonSurface(surfaces[1], centerline, profile.sheathHalfWidth, 1.4);
      writeMasslineCollarSurface(surfaces[2], centerline, profile, 1.55);
      if (load < 0.55) color.lerpColors(cool, warm, load / 0.55);
      else color.lerpColors(warm, hot, (load - 0.55) / 0.45);
      resolveMasslineCableRadiance({ load, reel, taut }, radiance);
      const frame = {
        time, color, tension: load, reel, glow: resolveMasslineWhipGlow(tether),
        strain: Math.max(0, (load - 0.35) / 0.65), overload: phase === 'overload' || load > 0.88,
        pulseSpeed: 2.8 + load * 1.4 + reel * 4.8,
      };
      updateEnergyMaterial(meshes[0].material, { ...frame, intensity: radiance.core, opacity: taut ? 0.74 : 0.62 });
      updateEnergyMaterial(meshes[1].material, { ...frame, intensity: radiance.sheath, opacity: 0.24 + 0.20 * load + 0.20 * reel });
      updateEnergyMaterial(meshes[2].material, {
        ...frame, intensity: 1.1 + load * 1.2 + reel * 0.9,
        opacity: Math.min(0.9, 0.2 + 0.42 * load + 0.22 * reel + (phase === 'capture' ? 0.08 : 0)),
      });
      for (const mesh of meshes) mesh.visible = true;
      return true;
    },
    dispose() {
      for (const [index, mesh] of meshes.entries()) {
        mesh.removeFromParent();
        mesh.material.dispose();
        disposeMasslineSurface(surfaces[index]);
      }
    },
  };
}

// Shared stage-set shell for the two zero-g Swarm levels.
//
// No deck, no sub-deck foundation, no bay plates: the room IS the level's authored geometry. The
// shell owns the root/center contract the renderer already expects from `arenaStageSet.js`, then
// hands the opening positions to `spaceArenaKit.js` and the authored GLB placements to
// `stageDeckUtils.loadArenaAuthoredProps`.
//
// Presentation only: no collisions, no sim writes, no runtime THREE.PointLight mutations.

import * as THREE from 'three';
import {
  loadArenaAuthoredProps,
  PROP_ROOT,
  RELEASE_PROP_ROOT,
  releaseArenaPropResidency,
} from './stageDeckUtils.js';
import { setpiecePropJob } from '../../data/spaceSetpieceCatalog.js';
import { rockBodyIdsFor } from '../../data/swarmArenaLadder.js';
import { loadAuthoredPart } from '../assetLoader.js';
import { isReleaseAssetMode } from '../releaseMode.js';
import {
  mountBelowPlanePlanet,
  mountPerimeterGatesAndBuoys,
  mountThermalPlume,
} from './spaceArenaKit.js';
import { mountCryoIce } from './cryoIce.js';
import { mountLagrangeWell } from './lagrangeWell.js';

/** What Lagrange's light turns to as its star fills. */
const FED_STAR = new THREE.Color(0xff6a52);

export function preloadThemedRocks({ arenaId, renderer, isActive, signal, loadPart = loadAuthoredPart, owner = `arena-stage-set:${arenaId}` }) {
  if (!renderer) return Promise.resolve();
  const root = isReleaseAssetMode() ? RELEASE_PROP_ROOT : PROP_ROOT;
  return Promise.all(rockBodyIdsFor(arenaId).map((id) => Promise.resolve(loadPart(`${root}place_${id}.glb`, {
    renderer, slot: 'place', optional: true, signal,
    residencyOwner: owner, isResidencyOwnerActive: isActive,
  })).catch(() => null))).then(() => undefined);
}

export function createSpaceStageSet(scene, arenaId, level, opts = {}) {
  const root = new THREE.Group();
  root.name = `arena-stage-${arenaId || 'space'}`;
  const center = { x: 0, z: 0 };
  const local = { x: 0, z: 0 };
  const resources = new Set();
  const own = (value) => { if (value) resources.add(value); return value; };
  const frameHandlers = [];
  const lights = [];
  const lightDefs = level?.lights || [];
  const renderer = opts.renderer || null;
  const nocturne = opts.nocturne || null;
  const cheapMat = opts.gpu?.tier === 'integrated' || opts.gpu?.tier === 'software';
  let disposed = false;
  const isActive = () => !disposed && !opts.signal?.aborted;

  const loadAuthored = (file, placements, name) => {
    if (!file || !placements || placements.length === 0) return Promise.resolve();
    return loadArenaAuthoredProps({
      parent: root,
      jobs: [[file, placements, name || file]],
      renderer,
      arenaId,
      own,
      isActive,
      loadPart: opts.loadPart,
      cheapMat,
      signal: opts.signal,
    });
  };

  const ctx = {
    root,
    own,
    isActive,
    cheapMat,
    addFrame(fn) { if (typeof fn === 'function') frameHandlers.push(fn); },
    loadAuthored,
  };

  const readyTasks = [];
  // The room's themed pebbles, boulders and monoliths are resident before the round opens, so no
  // rock shows up as a grey lump first. Residency belongs to this stage set and leaves with it.
  readyTasks.push(preloadThemedRocks({ arenaId, renderer, isActive, signal: opts.signal,
    loadPart: opts.loadPart }));
  let planet = null;
  let ice = null;
  let vortex = null;
  let plume = null;
  let perimeter = null;
  if (level) {
    if (level.planet) {
      planet = mountBelowPlanePlanet(ctx, level.planet);
      readyTasks.push(planet.ready);
    }
    if (level.vortex) {
      vortex = mountLagrangeWell(ctx, level.vortex);
    }
    if (level.plume) {
      plume = mountThermalPlume(ctx, {
        from: level.plume.from,
        to: level.plume.to,
        width: level.plume.width,
        y: -24, // keep the exhaust below the pilot and the Rope
        accentHex: level.plume.accentHex ?? 0xff7b38,
      });
    }
    if (arenaId === 'cryo_drift') ice = mountCryoIce(ctx, level, center);
    perimeter = mountPerimeterGatesAndBuoys(ctx, {
      gates: level.gates || [],
      halfX: level.halfX,
      halfZ: level.halfZ,
      accentHex: level.gates?.[0]?.accentHex ?? (arenaId === 'cryo_drift' ? 0xff9e42 : 0x6ad4ff),
      markedCorridor: arenaId === 'cryo_drift' ? level.corridors?.find(row => row.id === 'cathedral-corridor') : null,
      approachChevrons: opts.approachChevrons,
      // Cryo's shelter arrows stand beside the start: keep their amber under the pilot.
      pipGlow: arenaId === 'cryo_drift' ? 0.26 : undefined,
    });
    for (const load of perimeter.loads || []) readyTasks.push(load);
    if (level.setpieces && level.setpieces.length > 0) {
      const jobs = setpiecePropJob(level.setpieces);
      for (const job of jobs) readyTasks.push(loadAuthored(job[0], job[1], 'space-arena-setpieces'));
    }
  }

  // Practical local pools ride Nocturne's fixed GPU slots, never raw THREE.PointLights.
  if (nocturne && typeof nocturne.createLight === 'function') {
    for (let i = 0; i < lightDefs.length; i++) {
      const def = lightDefs[i];
      try {
        const light = nocturne.createLight(`arena-stage:${arenaId}:${i}`, 'point', {
          color: def.color,
          intensity: def.intensity,
          range: def.range,
          priority: def.priority ?? 2,
          stationary: true,
        });
        lights.push({ light, def });
      } catch { /* registry full or headless mock: emissives still read */ }
    }
  }

  if (scene && typeof scene.add === 'function') scene.add(root);

  const tick = { motionReduce: false, flashReduce: false, clock: 0, center };
  const stageSet = {
    root,
    center,
    arenaId,
    spec: opts.spec || null,
    omitDeck: true,
    spaceLevel: true,
    ready: Promise.all(readyTasks).then(() => undefined),
    /** A hull went down the throat: `x`,`z` its place in the world, `scale` its half-length. It is already gone. */
    swallow(info) {
      if (!vortex || !info) return false;
      const cx = level.vortex.x;
      const cz = level.vortex.z;
      return vortex.swallow({ x: info.x - center.x - cx, z: info.z - center.z - cz, scale: info.scale });
    },
    /** The core has hold of this live body; `ride` is the event that said so. */
    ride(body, ride) { vortex?.ride(body, ride, center); },
    slung() { vortex?.slung(); },
    burst() { vortex?.burst(); },
    ice,
    frame(dt, frameOpts = {}) {
      const membrane = frameOpts && typeof frameOpts.toLocal === 'function'
        ? frameOpts
        : (frameOpts?.membrane && typeof frameOpts.membrane.toLocal === 'function'
          ? frameOpts.membrane : null);
      const motionReduce = frameOpts?.motionReduce === true;
      const flashReduce = frameOpts?.flashReduce === true;
      const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
      tick.motionReduce = motionReduce;
      tick.flashReduce = flashReduce;
      tick.clock += safeDt;
      tick.starFill = frameOpts?.starFill ?? 0;
      tick.starSwell = frameOpts?.starSwell ?? -1;
      ice?.frame(safeDt, frameOpts);
      for (let i = 0; i < frameHandlers.length; i++) frameHandlers[i](safeDt, tick);
      if (membrane) membrane.toLocal(center, local);
      else { local.x = center.x; local.z = center.z; }
      root.position.set(local.x, 0, local.z);
      for (let i = 0; i < lights.length; i++) {
        const { light, def } = lights[i];
        light.position.set((def.x || 0) + local.x, def.y || 40, (def.z || 0) + local.z);
        if (vortex && def.id === 'core') {
          const glow = vortex.glow();
          light.intensity = def.intensity * (1 + 1.5 * glow);
          light.color.setHex(def.color).lerp(FED_STAR, Math.min(1, glow));
        }
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (root.parent && typeof root.parent.remove === 'function') root.parent.remove(root);
      else if (scene && typeof scene.remove === 'function') scene.remove(root);
      for (let i = 0; i < lights.length; i++) {
        try { lights[i].light.dispose?.(); } catch { /* already unregistered */ }
      }
      lights.length = 0;
      for (const resource of resources) {
        try { resource.dispose?.(); } catch { /* already disposed */ }
      }
      resources.clear();
      frameHandlers.length = 0;
      releaseArenaPropResidency(renderer, arenaId);
    },
    // Test/inspection surface: the mounted authored pieces, without exposing Three internals.
    diagnostics() {
      return {
        arenaId,
        omitDeck: true,
        planet: !!planet,
        vortex: !!vortex,
        plume: !!plume,
        gates: perimeter ? perimeter.gates.length : 0,
        buoys: perimeter ? perimeter.buoyPoints.length : 0,
        setpieces: level?.setpieces?.length || 0,
        lights: lights.length,
      };
    },
  };
  return stageSet;
}

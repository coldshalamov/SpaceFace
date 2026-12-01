// The live title attract: the arcade cabinet's quantized production tape, played
// inside Madame Kiln's Foundry on the main renderer. This module is presentation
// only — it reads recorded poses and moves meshes; it never steps a simulation and
// never writes game state. The tape is the same production round the cabinet plays
// (src/ui/swarmCabinetAttractTape.js), translated into the kill-cam film shape so
// hulls, rounds, wrecks and weapon fire reuse the mature replay machinery instead
// of growing a second playback stack.

import * as THREE from 'three';
import { buildKillcamStage } from './killcamStage.js';
import { createFoundrySetSliced } from './arenaSets/foundrySet.js';
import { SWARM_CABINET_ATTRACT_TAPE } from '../ui/swarmCabinetAttractTape.js';
import { FOUNDRY_HALL_START } from '../data/foundryHall.js';
import { COMBAT_LAB_ARENAS } from '../data/combatLabSetups.js';
import { dedupWarn } from '../core/warnDedup.js';

/** Sim wu -> stage units. Must match killcamStage's root scale. */
const SCALE = 0.35;
const SHIP_VISUAL_BOOST = 1.35;
const MAX_BROOD = 128;
const TITLE_TAPE = SWARM_CABINET_ATTRACT_TAPE;

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _eul = new THREE.Euler();
const _scale = new THREE.Vector3(1, 1, 1);
const _mat = new THREE.Matrix4();
const ZERO_SCALE = new THREE.Matrix4().makeScale(0, 0, 0);

const wrapPi = (a) => {
  let v = a % (Math.PI * 2);
  if (v > Math.PI) v -= Math.PI * 2;
  else if (v < -Math.PI) v += Math.PI * 2;
  return v;
};

const yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve, 0));

function foundryTapeCentre() {
  const arena = COMBAT_LAB_ARENAS.find((row) => row.id === TITLE_TAPE.arenaId)
    || COMBAT_LAB_ARENAS.find((row) => row.id === 'helios_core');
  const spawn = arena && arena.spawnPos || { x: -1900, z: -2200 };
  return {
    x: spawn.x - FOUNDRY_HALL_START.x,
    z: spawn.z - FOUNDRY_HALL_START.z,
  };
}

export const TITLE_ATTRACT_HALL_CENTER = foundryTapeCentre();

function localPoint(point, centre = TITLE_ATTRACT_HALL_CENTER) {
  return { x: (Number(point?.x) || 0) - centre.x, z: (Number(point?.z) || 0) - centre.z };
}

function collectTracks(frames, key, centre, metaFor) {
  const tracks = [];
  const open = new Map();
  for (let i = 0; i < frames.length; i++) {
    const rows = frames[i][key] || [];
    const seen = new Set();
    for (const row of rows) {
      if (!row || row.id == null) continue;
      seen.add(row.id);
      let track = open.get(row.id);
      if (!track) {
        track = { id: row.id, b: i, last: -1, x: [], z: [], r: [], meta: metaFor(row, i) };
        open.set(row.id, track);
        tracks.push(track);
      }
      const at = localPoint(row, centre);
      track.x.push(at.x);
      track.z.push(at.z);
      track.r.push(Number(row.yaw) || 0);
      track.last = i;
    }
    // A missing row closes that life. Entity ids are reused in the live game, so a later
    // row with the same id is a new life, not a teleporting resurrection.
    for (const [id, track] of open) {
      if (!seen.has(id) && track.last < i) open.delete(id);
    }
  }
  return tracks;
}

function typedTrack(track, sampleHz) {
  const n = track.x.length;
  const x = new Float32Array(n);
  const z = new Float32Array(n);
  const r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = track.x[i];
    z[i] = track.z[i];
    r[i] = track.r[i];
  }
  let vx = 0, vz = 0, wz = 0;
  if (n > 1) {
    vx = (x[n - 1] - x[n - 2]) * sampleHz;
    vz = (z[n - 1] - z[n - 2]) * sampleHz;
    wz = wrapPi(r[n - 1] - r[n - 2]) * sampleHz;
  }
  return { ...track, n, x, z, r, vx, vz, wz };
}

function shipMeta(row) {
  return {
    type: 'ship',
    team: 1,
    visual: 'wasp_swarmer',
    silhouette: 'drone_swarm',
    factionId: 'faction_reach',
    radius: 12,
  };
}

function propMeta(row) {
  // The cabinet tape deliberately stays small: it carries poses, not visual ids. Round-one
  // Foundry throwables are the same authored rock/debris family the live arena fields; the
  // central loose plates are large and the later impact fragments small. The ids are stable
  // in the committed tape, so the size split is deterministic and belongs to playback, not
  // to a generated restyle of the arena.
  const initialLoosePlate = row.id >= 20 && row.id <= 23;
  const impactFragment = row.id >= 24;
  const radius = initialLoosePlate ? 30 : impactFragment ? 8 : 22;
  const variant = Math.abs(row.id | 0) % 3;
  return {
    type: 'asteroid',
    team: 0,
    visual: 'asteroid',
    silhouette: null,
    factionId: null,
    radius,
    visualData: {
      placeId: ['place_asteroid_rock_a', 'place_asteroid_rock_b', 'place_asteroid_rock_c'][variant],
    },
  };
}

/**
 * Translate the cabinet's quantized production recording into the kill-cam tape shape.
 * Exported because the title's contract tests can then prove the fight is real without
 * opening a GL context.
 */
export function cabinetTapeToKillcamTape(tape = TITLE_TAPE, centre = TITLE_ATTRACT_HALL_CENTER) {
  const frames = Array.isArray(tape?.frames) ? tape.frames : [];
  if (!frames.length) return null;
  const sampleHz = Number.isFinite(tape.sampleHz) && tape.sampleHz > 0 ? tape.sampleHz : 10;
  const ships = [];
  const rounds = [];
  const flashes = [];

  const playerRows = [];
  for (let i = 0; i < frames.length; i++) {
    const at = localPoint(frames[i].player, centre);
    playerRows.push({ x: at.x, z: at.z, r: Number(frames[i].player?.yaw) || 0 });
  }
  const playerTrack = typedTrack({ id: 1, b: 0, last: frames.length - 1, x: playerRows.map((p) => p.x), z: playerRows.map((p) => p.z), r: playerRows.map((p) => p.r) }, sampleHz);
  ships.push({
    ...playerTrack,
    type: 'ship', team: 0, player: true,
    visual: 'ship_hornet', silhouette: null, factionId: null, radius: 16,
    d: -1,
  });

  for (const raw of collectTracks(frames, 'ships', centre, shipMeta)) {
    if (raw.x.length < 2) continue;
    const track = typedTrack(raw, sampleHz);
    const diedBeforeEnd = track.last < frames.length - 1;
    ships.push({
      ...track,
      ...raw.meta,
      player: false,
      d: diedBeforeEnd ? track.last : -1,
    });
    if (diedBeforeEnd) {
      flashes.push({
        s: track.last,
        x: track.x[track.n - 1],
        z: track.z[track.n - 1],
        size: Math.max(2.5, (raw.meta.radius || 0) * 2.6),
      });
    }
  }

  for (const raw of collectTracks(frames, 'props', centre, propMeta)) {
    if (raw.x.length < 2) continue;
    const track = typedTrack(raw, sampleHz);
    ships.push({
      ...track,
      ...raw.meta,
      player: false,
      d: -1,
      // Props are debris, not exploding hulls: leave the tape when the recording drops them.
      end: track.last + 1,
    });
  }

  for (const raw of collectTracks(frames, 'projectiles', centre, () => null)) {
    if (raw.x.length < 2) continue;
    const track = typedTrack(raw, sampleHz);
    rounds.push({
      team: 0,
      weaponId: 'wpn_concussion_cannon_m',
      b: track.b,
      n: track.n,
      x: track.x,
      z: track.z,
    });
  }

  return {
    schema: 'spaceface.killcamTape.v1',
    seed: tape.seed >>> 0,
    tickRate: 60,
    sampleRate: sampleHz,
    windowS: frames.length / sampleHz,
    endSample: frames.length - 1,
    samples: frames.length,
    baseTick: 0,
    ships,
    rounds,
    forces: [],
    flashes: flashes.sort((a, b) => a.s - b.s),
  };
}

function collectBroodTracks(tape, centre) {
  const frames = tape.frames || [];
  const tracks = collectTracks(frames, 'brood', centre, (row) => ({
    family: row.family | 0,
    phase: row.phase | 0,
  }));
  return tracks.map((track) => typedTrack(track, tape.sampleHz || 10));
}

function createBroodPlayback(tape, centre) {
  const tracks = collectBroodTracks(tape, centre);
  if (!tracks.length) return null;
  // A small armoured dart, instanced: the brood is a hundred-body swarm and individual GLB
  // clones would be exactly the wrong architecture on the title. The shape reads as a moving
  // hostile mass at attract distance while the named hulls carry the hero detail.
  const geometry = new THREE.ConeGeometry(3.4, 10, 3, 1, false);
  geometry.rotateZ(-Math.PI / 2);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    color: 0x3a1511,
    roughness: 0.58,
    metalness: 0.38,
    emissive: 0xff351d,
    emissiveIntensity: 0.16,
    flatShading: true,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_BROOD);
  mesh.name = 'UiStageTitleAttractBrood';
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.userData.uiStageOwned = true;

  function pose(track, t) {
    const f = Math.max(0, Math.min(track.n - 1, t - track.b));
    const i0 = Math.floor(f);
    const i1 = Math.min(track.n - 1, i0 + 1);
    const a = f - i0;
    return {
      x: track.x[i0] + (track.x[i1] - track.x[i0]) * a,
      z: track.z[i0] + (track.z[i1] - track.z[i0]) * a,
      rot: track.r[i0] + wrapPi(track.r[i1] - track.r[i0]) * a,
    };
  }

  return {
    root: mesh,
    update(seconds) {
      const t = seconds * (tape.sampleHz || 10);
      let count = 0;
      for (let i = 0; i < tracks.length && count < MAX_BROOD; i++) {
        const track = tracks[i];
        if (t < track.b || t > track.b + track.n - 1) continue;
        const p = pose(track, t);
        const large = track.meta && track.meta.phase ? 1.25 : 1;
        _pos.set(p.x, 0, p.z);
        _eul.set(0, -p.rot, 0);
        _quat.setFromEuler(_eul);
        _scale.setScalar(large);
        _mat.compose(_pos, _quat, _scale);
        mesh.setMatrixAt(count++, _mat);
      }
      for (let i = count; i < mesh.count; i++) mesh.setMatrixAt(i, ZERO_SCALE);
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose({ disposeGpu = true } = {}) {
      if (disposeGpu) {
        geometry.dispose();
        material.dispose();
      }
    },
  };
}

function titleCameraLease(tape) {
  const seconds = tape.samples / tape.sampleRate;
  return {
    frameAt(tick) {
      const t = Math.max(0, tick / 60);
      const loopT = seconds > 0 ? (t % seconds) : t;
      // The menu owns the leading third of the frame, so the camera target sits slightly
      // left of the brawl and the fight reads in the open right two-thirds. The orbit is a
      // slow survey of the hall, never an action-camera swing.
      return {
        recorded: true,
        focus: {
          x: 15 + Math.sin(loopT * 0.11) * 32,
          z: 300 + Math.cos(loopT * 0.083) * 42,
        },
        zoom: 470 + Math.sin(loopT * 0.07) * 28,
        pitch: 1.02,
        yaw: -0.55 + t * 0.032,
      };
    },
  };
}

/** Build the title attract content for a uiStage scene. */
export async function buildTitleAttractStage(built, io) {
  const disposeGpuForBuilt = () => built.contextLostRetirement !== true;
  const tape = cabinetTapeToKillcamTape(TITLE_TAPE);
  if (!tape) return { ready: false, roots: [], update() {}, controlsCamera: true, dispose() {} };

  // Keep the plate up through the coarse assembly steps. These yields are the title's
  // time-slicing boundary: GLB fetch/decode and program compilation already run through
  // async admission; the synchronous tape conversion and hall construction never cluster
  // in the same browser task.
  await yieldToBrowser();
  if (built.disposed) return { ready: false, roots: [], update() {}, controlsCamera: true, dispose() {} };

  const control = { elapsed: 0, cameraLease: titleCameraLease(tape) };
  const killcam = await buildKillcamStage(built, io, { tape, control });
  if (!killcam || killcam.ready !== true || !Array.isArray(killcam.roots) || !killcam.roots[0]) {
    try { killcam?.dispose?.({ disposeGpu: disposeGpuForBuilt() }); } catch (_) { /* best-effort */ }
    return { ready: false, roots: [], update() {}, controlsCamera: true, dispose() {} };
  }
  const playbackRoot = killcam.roots[0];
  await yieldToBrowser();
  if (built.disposed) {
    try { killcam.dispose({ disposeGpu: disposeGpuForBuilt() }); } catch (_) { /* best-effort */ }
    return { ready: false, roots: [], update() {}, controlsCamera: true, dispose() {} };
  }

  let foundry = null;
  let brood = null;
  let foundryTransferred = false;
  const scaledFoundryLights = [];
  try {
    foundry = await createFoundrySetSliced(built.scene, {
      renderer: built.renderer,
      gpu: built.gpu || null,
      shadows: built.videoShadows !== false,
      loadPart: async (url, options = {}) => {
        // uiStage's loader owns release/source fallback and the stage residency owner. The
        // Foundry builder passes full asset urls, so strip the root down to the part-library
        // relative file shape it expects.
        const file = String(url).replace(/^assets\/ships\/(?:release\/)?parts\//, '');
        return io.loadPart(file, options.slot || 'place', options);
      },
    }, { yieldToMain: yieldToBrowser });
    if (foundry?.root) {
      // createFoundrySet mounts at scene scope for the live game. Here it must inherit the
      // replay root's sim-wu -> stage-unit scale and its origin centering.
      if (foundry.root.parent) foundry.root.parent.remove(foundry.root);
      playbackRoot.add(foundry.root);
      foundry.root.traverse((node) => {
        if (node.isPointLight) {
          scaledFoundryLights.push({ light: node, distance: node.distance, intensity: node.intensity });
          node.distance *= SCALE;
          node.intensity *= SCALE * SCALE;
        }
      });
      await foundry.ready;
    }
    brood = createBroodPlayback(TITLE_TAPE, TITLE_ATTRACT_HALL_CENTER);
    if (brood?.root) playbackRoot.add(brood.root);
  } catch (error) {
    dedupWarn('title-attract.foundry', '[title-attract] Foundry hall failed; the plate stays', error);
    try { foundry?.dispose?.(); } catch (_) { /* best-effort */ }
    try { killcam.dispose({ disposeGpu: disposeGpuForBuilt() }); } catch (_) { /* best-effort */ }
    return { ready: false, roots: [], update() {}, controlsCamera: true, dispose() {} };
  }

  if (built.disposed) {
    try { foundry?.dispose?.(); } catch (_) { /* best-effort */ }
    try { brood?.dispose?.({ disposeGpu: disposeGpuForBuilt() }); } catch (_) { /* best-effort */ }
    try { killcam.dispose({ disposeGpu: disposeGpuForBuilt() }); } catch (_) { /* best-effort */ }
    return { ready: false, roots: [], update() {}, controlsCamera: true, dispose() {} };
  }

  const duration = tape.samples / tape.sampleRate;
  const roots = [playbackRoot];
  return {
    ready: true,
    roots,
    tape,
    controlsCamera: true,
    update(built2, dt, state) {
      // Loop the production round as a continuous attract. The kill-cam player owns the
      // backward-seek reset at the wrap; it never allocates or restarts asset admission.
      control.elapsed = duration > 0 ? (built2.clock % duration) : 0;
      killcam.update(built2, dt, state);
      if (foundry) foundry.frame(dt, null);
      brood?.update(control.elapsed);
    },
    releaseFoundrySet() {
      if (foundryTransferred || !foundry) return null;
      foundryTransferred = true;
      for (const row of scaledFoundryLights) {
        row.light.distance = row.distance;
        row.light.intensity = row.intensity;
      }
      foundry.root.removeFromParent();
      return foundry;
    },
    /** Read-only handle for the menu's flight-lighting warm; ownership never moves. */
    foundrySetForWarm() {
      return foundryTransferred ? null : foundry;
    },
    dispose({ disposeGpu = true } = {}) {
      if (!foundryTransferred) {
        try { foundry?.dispose?.(); } catch (error) { dedupWarn('title-attract.dispose-foundry', '[title-attract] Foundry dispose failed', error); }
      }
      try { brood?.dispose?.({ disposeGpu }); } catch (error) { dedupWarn('title-attract.dispose-brood', '[title-attract] brood dispose failed', error); }
      try { killcam.dispose({ disposeGpu }); } catch (error) { dedupWarn('title-attract.dispose-killcam', '[title-attract] replay dispose failed', error); }
    },
  };
}

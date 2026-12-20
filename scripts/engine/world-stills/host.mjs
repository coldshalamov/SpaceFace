// Browser host for world stills. One page = one replay: boot the same headless run the behaviour lock boots
// (same seed, same driver, same loop order), with the real renderer attached to the same state, and photograph the
// frame at fixed ticks. No title, no menus, no loading screen: render.init + a presentation journal + frames.
import { createSimCommandRing, pushLaneCommand } from '/src/sim/runtime/simCommandChannel.js';
import { createSimHost } from '/src/runtime/laneSimulationService.js';
import { newGameDoor } from '/src/core/newGameBoot.js';

import { compilePhysicsModules } from '/src/runtime/simWorkerChannel.js';
import { initializePhysicsModules } from '/src/core/initializePhysicsModules.js';
import { loadModelTruthCensus } from '/src/data/modelTruth.js';
import { resolveBerthWorld, resolveCollisionProxyManifest, resolveCorridorAxisWorld } from '/src/data/collisionProxyManifests.js';
import { createPresentationJournal } from '/src/core/presentationJournal.js';
import { entityIsJournaled } from '/src/world/presentationSources.js';
import { snapshotSimState, canonicalStringify } from '/src/core/simSnapshot.js';
import { swarmLaunchConfig, BotInputBridge, takeDirectRuntime } from '/src/testing/bots/harness.js';
import { createPilotBot, createBotWorldSnapshot } from '/src/testing/bots/pilotBot.js';
import { createTimeEffects } from '/src/core/timeEffects.js';
import * as THREE from 'three';
import { render } from '/src/render/renderer.js';
import { ensurePerfRuntime } from '/src/core/perfRuntime.js';
import { applyQualityPreset } from '/src/core/videoSettingsDefaults.js';
import { opaqueSortStats, resetOpaqueSortStats } from '/src/render/opaqueStateSort.js';
import { visualFactoryFallbackCount } from '/src/render/visualFactory.js';
import { describeAuthoredUpgradeQueue, authoredCriticalVisualReadiness } from '/src/render/partsLibrary.js';
import { resetWorldFrame, getWorldFrame } from '/src/render/worldFrame.js';
import { vfx } from '/src/render/vfx.js';
import { applyStage } from './stages.mjs';
import { SLOW_TIME_POST_UNIFORMS, SLOW_TIME_GREY } from '/src/render/telekinesisVfx.js';
import { TELEKINESIS_SCALE, TELEKINESIS_TIME_SOURCE } from '/src/data/telekinesis.js';
import { liveSwarmIronMaw, readIronMawMouth } from '/src/combat/capitalBossGeometry.js';
import { IRON_MAW } from '/src/data/encounters/capital-boss/iron-maw.js';
import { updateIronMawFirebox } from '/src/render/ironMawFirebox.js';

const DT = 1 / 60;
const PENDING_STATES = new Set(['loading', 'queued', 'compiling-pipelines', 'pending', 'requested', 'decoding', 'staging', 'awaiting-authored-admission', 'authored-prepared']);
const frustum = new THREE.Frustum(), frustumM = new THREE.Matrix4(), box = new THREE.Box3();
const clock = window.__vclock;

async function sha16(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}


let S = null; // the live replay

/** Hand-built sandbox launch for a space-level arena start (Lagrange/Cryo -- no behaviour-lock replay exists).
 *  Same shape swarmLaunchConfig builds, with the arena asked for instead of its hardcoded helios_core:
 *  validateCombatLabSetup/applySandboxSetup read survivalSetup.arenaId (src/ui/sandbox/sandboxSetup.js) and
 *  place the pilot at that arena's COMBAT_LAB spawn, where round planning anchors the level so the pilot's
 *  launch position IS the authored start pocket (swarmSpaceLevelRuntime). */
export function buildArenaStartScene(arenaId, seed = 73311, hullId = 'ship_hornet') {
  return {
    seed,
    survivalRuleset: 'swarm',
    openArmoryBeforeRound1: false,
    zeroScrapOpening: true,
    survivalSetup: {
      schema: 'spaceface.combatLabSetup.v1',
      hullId,
      loadout: [{ slotIndex: 0, defId: 'wpn_autocannon_m' }],
      enemyPackageId: 'physics_swarm',
      arenaId,
      seed,
      wave: 1,
    },
  };
}

// Fit the frozen tableau in one draw, preserving the chase camera's pitch and lens.
function frameSlowTime(camera, pilot, panel) {
  const margin = Math.max(16, pilot.radius || 0);
  const x0 = Math.min(panel.x0, pilot.pos.x) - margin;
  const x1 = Math.max(panel.x1, pilot.pos.x) + margin;
  const z0 = Math.min(panel.z0, pilot.pos.z) - margin;
  const z1 = Math.max(panel.z1, pilot.pos.z) + margin;
  const focus = vfx._toLocalXZ((x0 + x1) / 2, (z0 + z1) / 2, {});
  const view = camera.quaternion.clone().invert();
  const corner = new THREE.Vector3();
  const halfFov = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2) * 0.9;
  let distance = 0;
  for (const x of [x0, x1]) {
    for (const z of [z0, z1]) {
      corner.set(x - (x0 + x1) / 2, 0, z - (z0 + z1) / 2).applyQuaternion(view);
      distance = Math.max(distance, corner.z + Math.max(Math.abs(corner.x) / camera.aspect, Math.abs(corner.y)) / halfFov);
    }
  }
  camera.getWorldDirection(corner);
  camera.position.set(focus.x, 0, focus.z).addScaledVector(corner, -distance);
}

/** Camera follow flags (look-dev only; per-still `look.follow` in world-stills.mjs): after the gameplay camera
 *  has posed for the player, slide it over so a named target is the frame centre. Same height and pitch; the
 *  gameplay camera is not touched. 'boss' = the live capital boss's mouth point; 'station' = the nearest
 *  station entity; 'scene:<name>' = the named scene object (e.g. 'Foundry wall tag', "Kiln's tally board"). */
/** Seat the camera on an absolute stage focus at play zoom (rock-stream stages): capture
 *  the snapped follow offset once, then place the camera at focusLocal + offset aimed at
 *  the focus. Must run between prepareFrame and the VFX update as well as at draw: the
 *  chase camera re-poses (position + aim at the player) every prepare, and the field
 *  presentation frustum-culls during prep's vfx.update — a draw-only shift leaves a far
 *  focus (~3.5k WU from the landing pilot in place stills) off-axis and culled. */
function seatStageCamera() {
  if (!S || !S.stageFocus || !S.stageFocusAbsolute) return;
  const st = S.rt.state, r = st.render, pl = st.entities.get(st.playerId);
  if (!r || !r.camera || !pl) return;
  const focusLocal = vfx._toLocalXZ(S.stageFocus.x, S.stageFocus.z, {});
  const playerLocal = vfx._toLocalXZ(pl.pos.x, pl.pos.z, {});
  if (!S._stageCamOffset) S._stageCamOffset = { x: r.camera.position.x - playerLocal.x, y: r.camera.position.y - (pl.pos.y || 0), z: r.camera.position.z - playerLocal.z };
  const o = S._stageCamOffset;
  // camFit (look-dev stages framing a whole place, e.g. tethys-switchyard): seat at play
  // zoom first so the chase pitch/yaw is the camera's own, then dolly straight back
  // along that ray until the stage's world box fits the lens (frameSlowTime's corner
  // law) — the yard reads whole with empty space around it instead of one body's wall.
  if (S.stageCamFit) {
    // A fit stage frames a flat place (the switchyard loops): the chase azimuth at
    // flight pitch collapses it into a foreshortened scatter, so seat the camera on
    // a fixed steep diagonal in local space — above, off one corner — and let the
    // corner-fit distance below pull it back until the stage box fills the lens.
    // A stage may name its own steep diagonal (sector landmarks: the default
    // diagonal looks through a neighbour's rocks/truss/deck for some subjects).
    const dir = (Array.isArray(S.stageCamDir) && S.stageCamDir.length === 3
      && S.stageCamDir.every((n) => Number.isFinite(n))
      && Math.hypot(S.stageCamDir[0], S.stageCamDir[1], S.stageCamDir[2]) > 0.01)
      ? new THREE.Vector3(S.stageCamDir[0], S.stageCamDir[1], S.stageCamDir[2]).normalize()
      : new THREE.Vector3(-0.35, 0.95, 0.85).normalize();
    const playDist = Math.hypot(o.x, o.y, o.z) || 200;
    r.camera.position.set(focusLocal.x + dir.x * playDist, dir.y * playDist, focusLocal.z + dir.z * playDist);
    r.camera.lookAt(focusLocal.x, 0, focusLocal.z);
    r.camera.updateMatrixWorld(true);
    const fit = S.stageCamFit;
    const cLocal = vfx._toLocalXZ((fit.x0 + fit.x1) / 2, (fit.z0 + fit.z1) / 2, {});
    const view = r.camera.quaternion.clone().invert();
    const halfFov = Math.tan(THREE.MathUtils.degToRad(r.camera.getEffectiveFOV()) / 2) * 0.95;
    const corner = new THREE.Vector3();
    let distance = playDist;
    for (const x of [fit.x0, fit.x1]) {
      for (const z of [fit.z0, fit.z1]) {
        const l = vfx._toLocalXZ(x, z, {});
        corner.set(l.x - cLocal.x, 0, l.z - cLocal.z).applyQuaternion(view);
        distance = Math.max(distance, corner.z + Math.max(Math.abs(corner.x) / r.camera.aspect, Math.abs(corner.y)) / halfFov);
      }
    }
    // The corner law overshoots at this box scale (the yard landed at a third of
    // the frame width in practice), so pull the fit in: pad in the stage box plus
    // the 0.95 FOV factor keep the loop corners inside, the stars give up the rest.
    distance *= 0.62;
    r.camera.getWorldDirection(corner);
    r.camera.position.set(cLocal.x, 0, cLocal.z).addScaledVector(corner, -distance);
    r.camera.lookAt(focusLocal.x, pl.pos.y || 0, focusLocal.z);
    r.camera.updateMatrixWorld(true);
    return;
  }
  // camPush (look-dev stages, e.g. station-fuel-tank): dolly the seated offset toward the focus
  // so the subject fills the frame at better than play zoom. Absent = play zoom, as before.
  const push = Number.isFinite(S.stageCamPush) && S.stageCamPush > 0 ? S.stageCamPush : 1;
  r.camera.position.set(focusLocal.x + o.x * push, (pl.pos.y || 0) + o.y * push, focusLocal.z + o.z * push);
  r.camera.lookAt(focusLocal.x, pl.pos.y || 0, focusLocal.z);
  r.camera.updateMatrixWorld(true);
}
function followShift() {
  if (S && S.stageFocus) { // a verb stage names the body the still is about: centre the frame on it
    const st = S.rt.state, r = st.render, pl = st.entities.get(st.playerId);
    if (r && r.camera && pl) {
      const panel = S.stageName === 'slowtime' && st.player.telekinesis?.boxes[0];
      if (panel) frameSlowTime(r.camera, pl, panel);
      else if (S.stageFocusAbsolute) seatStageCamera();
      else {
        r.camera.position.x += S.stageFocus.x - pl.pos.x;
        r.camera.position.z += S.stageFocus.z - pl.pos.z;
      }
      r.camera.updateMatrixWorld(true);
    }
    return;
  }
  const follow = window.__wsFlags && window.__wsFlags.follow;
  if (!follow) return;
  const st = S.rt.state, r = st.render, pl = st.entities.get(st.playerId);
  if (!r || !r.camera || !pl) return;
  const toy = typeof follow === 'string' && follow.startsWith('toy:') ? follow.slice(4) : null;
  if (follow === 'station' || toy) {
    let best = null, bestD = Infinity;
    for (const e of st.entityList) {
      if (e.alive === false || (toy ? e.data?.roomToyId !== toy : e.type !== 'station')) continue;
      const d = Math.hypot(e.pos.x - pl.pos.x, e.pos.z - pl.pos.z);
      if (d < bestD) { bestD = d; best = e; }
    }
    if (!best && toy) throw new Error('No live room piece named ' + toy);
    if (!best) return;
    r.camera.position.x += best.pos.x - pl.pos.x;
    r.camera.position.z += best.pos.z - pl.pos.z;
    r.camera.updateMatrixWorld(true);
    return;
  }
  if (typeof follow === 'string' && follow.startsWith('scene:')) {
    const name = follow.slice('scene:'.length);
    let target = null;
    r.scene.traverse((o) => { if (!target && o.name === name) target = o; });
    if (!target) return;
    // Baked setpieces (the wall tag) sit at the scene origin with hall-local geometry, so their mesh
    // position is not the feature's place: the world bounding-box centre is.
    const v = new THREE.Vector3();
    new THREE.Box3().setFromObject(target).getCenter(v);
    r.camera.position.x += v.x - pl.pos.x;
    r.camera.position.z += v.z - pl.pos.z;
    // Scene targets can stand off the flight plane (a wall tag, the gatehouse-roof board): lift the camera
    // by the same height so the target lands centre-frame instead of cropped at the top edge.
    r.camera.position.y += v.y - (pl.pos.y || 0);
    r.camera.updateMatrixWorld(true);
    return;
  }
  if (follow !== 'boss') return;
  const fights = st.capitalBossEncounters && st.capitalBossEncounters.fights;
  if (!fights) return;
  for (const id in fights) {
    const rec = fights[id], boss = rec && !rec.terminal && st.entities.get(rec.bossId);
    if (!boss || boss.alive === false) continue;
    const ahead = IRON_MAW.swarmMouth.centerAhead;
    r.camera.position.x += boss.pos.x + Math.cos(boss.rot || 0) * ahead - pl.pos.x;
    r.camera.position.z += boss.pos.z + Math.sin(boss.rot || 0) * ahead - pl.pos.z;
    r.camera.updateMatrixWorld(true);
    return;
  }
}
/** --maw=open (look-dev only): hold a live Swarm Iron Maw's jaw open through the game's own stunned-open rule
 *  (readIronMawMouth), so a still can show the open jaw. It edits the posed state only; never used by record/check. */
function poseMaw() {
  if (!window.__wsFlags || window.__wsFlags.maw !== 'open') return;
  const fights = S.rt.state.capitalBossEncounters && S.rt.state.capitalBossEncounters.fights;
  if (!fights) return;
  for (const id in fights) {
    const rec = fights[id];
    if (rec && !rec.terminal && rec.encounterId === IRON_MAW.id && String(rec.fightId || id).startsWith('swarm:')) {
      rec.mawStunUntil = (Number(rec.clock) || 0) + 1e6;
    }
  }
  // A posed still advances no game time, so the fades would never run: show the jaw fully open and the throat at full glow.
  if (render._ironMawFirebox) { render._ironMawFirebox.alpha = 1; render._ironMawFirebox.jaw = 1; }
}
/** --press=warning|fire (look-dev only, like --maw=open): seat the Foundry start press's machine clock so the drawn frame
 *  lands three quarters into its warning (the bed heating) or on its stroke (ram down, bed white-hot). The set's own
 *  stroke code draws it from the installed toy's cycle; this only picks the moment. Never used by record/check. */
function posePress() {
  const pose = window.__wsFlags?.press;
  const set = render._foundrySet;
  const toy = render._foundryArenaToyInstall?.toySpecs?.find((row) => row?.id === 'foundry_start_press_ram');
  if ((pose !== 'warning' && pose !== 'fire') || !set || !toy?.cycle) return;
  const warnAt = toy.firstWarningDelayS || 0;
  const elapsed = pose === 'warning' ? warnAt + 0.75 * toy.cycle.warningS : warnAt + toy.cycle.warningS + 0.4 * toy.cycle.surgeS;
  set.startMachines(S.rt.state.simTime - elapsed);
}
/** One presentation step. Staged stills also run the VFX system, as the main loop does after prepareFrame; the unstaged stills stay exactly as recorded. */
function prep() {
  posePress();
  seatStageCamera(); // before prepareFrame: the prepared frame snapshots this camera for the raster
  render.prepareFrame(1, DT);
  seatStageCamera(); // before vfx.update: field-geometry culling reads this camera (see seatStageCamera)
  if (!S || !S.vfxOn) return;
  // The presented sim moment is frozen in a still, so the world frame reports dt 0 and the VFX pools
  // would never age: step them by the presented frame step instead, as the live loop does at 60 Hz.
  const dt = getWorldFrame().dt > 0 ? getWorldFrame().dt : DT;
  try { vfx.update(dt, S.rt.state); } catch (e) { if (!S.vfxErr) { S.vfxErr = String(e); console.log('[ws] vfx update failed ' + S.vfxErr.slice(0, 200)); } }
}
const drawFollowed = () => {
  poseMaw();
  if (S.apronVfx?._scene) {
    S.apronVfx._syncFrameMembrane();
    S.apronVfx._updateApronFlood();
  }
  followShift();
  render.drawPreparedFrame();
};

/** Where the live Swarm Iron Maw and its jaw are (WS_VERBOSE diag): fight, boss row, visual root, mouth, and the driver's
 *  state: fire and jaw openings, the throat material's glow, the pool light, the two mandible angles (degrees off their
 *  rest pose) and the throat socket's projected screen position (NDC, -1..1; |x|,|y| > 1 is off-frame, z > 1 behind). */
function mawDiag(r) {
  const st = S.rt.state, fight = liveSwarmIronMaw(st);
  const boss = fight ? st.entities.get(fight.bossId) : null;
  const root = boss && render._meshes && typeof render._meshes.get === 'function' ? render._meshes.get(boss.id) : null;
  const fx = render._ironMawFirebox || null;
  const rig = fx && fx.rig && fx.rig.ready ? fx.rig : null;
  const r1 = (n) => +Number(n).toFixed(2);
  const deg = (node, rest) => r1(node.quaternion.angleTo(rest) * 180 / Math.PI);
  let ndc = null;
  if (rig && r.camera) {
    const v = new THREE.Vector3(); rig.socket.getWorldPosition(v); const w = v.toArray().map(r1);
    v.project(r.camera); ndc = { x: r1(v.x), y: r1(v.y), z: r1(v.z), world: w };
  }
  return {
    fight: !!fight, mouthOpen: !!readIronMawMouth(st, {}),
    boss: boss ? { alive: boss.alive, x: r1(boss.pos.x), z: r1(boss.pos.z), radius: boss.radius } : null,
    root: root ? { visible: root.visible, children: root.children.length, scale: r1(root.scale.x), state: root.userData && root.userData.authoredAssetState, kinds: (() => { const k = {}; root.traverse((o) => { const t = o.isInstancedMesh ? 'instanced' : o.isSkinnedMesh ? 'skinned' : o.isMesh ? (o.material && [].concat(o.material).some((m) => m && m.transparent) ? 'meshTransparent' : 'mesh') : o.isLOD ? 'lod' : o.type; k[t] = (k[t] || 0) + 1; }); return k; })() } : null,
    fx: fx ? { rigReady: !!rig, alpha: r1(fx.alpha), jaw: r1(fx.jaw), light: r1(fx.light.intensity),
      throatGlow: rig && rig.clones[0] ? r1(rig.clones[0].emissiveIntensity) : null, throatMeshes: rig ? rig.throatMeshes.length : 0,
      mandibleDeg: rig ? { L: deg(rig.mandL, rig.restL), R: deg(rig.mandR, rig.restR) } : null } : null,
    ndc,
    direct: (() => { try { const ok = updateIronMawFirebox(render, 1 / 60); const f = render._ironMawFirebox; return { ok, rigReady: !!(f && f.rig && f.rig.ready), light: f && r1(f.light.intensity), sameOwner: render._foundrySet ? 'set' : 'noSet', sameState: render.state === st, mode: render.state.mode }; } catch (e) { return { err: String(e && e.stack || e).slice(0, 400) }; } })(),
  };
}

function gpuPercentiles(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (p) => +sorted[Math.ceil(p * sorted.length) - 1].toFixed(3);
  return { p50: percentile(0.50), p95: percentile(0.95), samples: sorted.length };
}

function suppressGpuGroup(group) {
  if (group === 'particles') {
    const isolation = S.rt.state.render.perfVfxIsolation;
    return { hidden: isolation.hideAll().hidden, restore: () => isolation.restore() };
  }
  if (group === 'atmosphere') {
    const atmosphere = render._nocturne?.atmosphere;
    const enabled = atmosphere?.getDiagnostics().enabled;
    atmosphere?.setEnabled(false);
    return { hidden: enabled ? 1 : 0, restore: () => atmosphere?.setEnabled(enabled) };
  }
  const layers = new Map();
  const hide = (object) => {
    if (layers.has(object)) return;
    layers.set(object, object.layers.mask);
    object.layers.disableAll();
  };
  if (group === 'actors') {
    for (const [id, root] of render._meshes) {
      const type = S.rt.state.entities.get(id)?.type;
      if (type === 'ship' || type === 'drone' || type === 'creature') root.traverse(hide);
    }
    render.scene.traverse((object) => {
      if (object.name.startsWith('SF_RigidOpaqueBatch_')) hide(object);
    });
  }
  if (group === 'deck') {
    const deckNames = ['Foundry deck foundation', 'Foundry steel plating', 'Foundry floor paint', 'Foundry stencils'];
    render._foundrySet?.root.traverse((object) => {
      if (deckNames.includes(object.name)) hide(object);
    });
    render._floorMarks?.root.traverse(hide);
  }
  return {
    hidden: layers.size,
    restore: () => { for (const [object, mask] of layers) object.layers.mask = mask; },
  };
}

export const api = {
  /** Boot `spec` (a behaviour-lock manifest entry) with the renderer attached before the run is built. */
  async start(spec, { seed }) {
    await Promise.all([
      loadModelTruthCensus('/src/data/modelTruthCensus.json'),
      compilePhysicsModules().then(initializePhysicsModules),
    ]);
    const b = spec.boot;
    const arenaStart = b.kind === 'arena-start';
    const place = b.kind === 'adventure-place';
    const swarm = b.kind === 'swarm' || arenaStart;
    const launch = arenaStart ? buildArenaStartScene(b.arenaId, b.seed, b.hullId || 'ship_hornet')
      : swarm ? swarmLaunchConfig({ seed: b.seed, hullId: b.hullId || 'ship_hornet', loadout: b.loadout || null, wave: b.wave || 1 })
      : place ? { sectorId: b.sectorId } : null;
    const launchOpts = { seed: b.seed };
    if (swarm) { launchOpts.crucibleLaunch = true; launchOpts.crucibleSetup = launch; }
    if (place) { launchOpts.sandboxSetup = launch; }
    // Public launch route (the same lane boot the sim test host drives): the
    // production lane boots in-process here, then the New Game launch options
    // ride the boot RPC — the lane prepares a Crucible setup, and applies a
    // sandbox retarget before the scene is prepared. The scenario contract
    // ships on the init directive in this browser realm.
    const lane = createSimHost();
    const scenarioContract = await (await fetch('/src/data/scenarios/47a.scenario.json')).json();
    const ready = await lane.init({ profile: 'production', seed: b.seed, door: newGameDoor(launchOpts), scenarioContract });
    const runtime = lane.host.runtime;
    const rt = {
      state: lane.host.state, bus: lane.host.bus, runtime,
      getSystem: (n) => runtime.getSystem(n),
      getHelpers: () => runtime.getHelpers(),
      step: (dt) => runtime.step(dt),
      dispose: () => lane.shutdown(),
    };
    // The renderer is attached after the replay reaches its tick (attach()). Attached earlier it takes part in the run:
    // the Foundry round-start hold waits on its asset stock, so the round phase would then depend on load timing.
    // The few presentation-only events the renderer needs from the run are captured here and replayed at attach.
    const replay = new Map();
    const rendererArrivalEvents = new Set();
    if (window.__wsFlags?.stationOffset) rendererArrivalEvents.add('sector:enter');
    if (arenaStart) rendererArrivalEvents.add('swarm:arenaEntered');
    if (swarm) {
      // A Swarm room's machines run on its install and the hall's machine clock: the renderer takes both at attach, as
      // it does live, so a Foundry still shows the presses and the Escapement on the clock the run is on.
      rendererArrivalEvents.add('survivalArena:installed');
      rendererArrivalEvents.add('foundry:machineClock');
    }
    const emit0 = rt.bus.emit;
    rt.bus.emit = function capture(event, payload) {
      // The station needs its sector sky, and open-space stages need their entry look and anchor.
      if (rendererArrivalEvents.has(event) || event === 'survivalArena:hallBuilt'
          || event === 'run:wavePlanned' || event === 'run:waveProgress') {
        // A start-press trap receipt restarts the stroke on top of the hall's epoch receipt: keep both, epoch first.
        const trap = event === 'foundry:machineClock' && Number.isFinite(payload?.trapTellS);
        replay.set(trap ? event + '#trap' : event, payload);
      }
      return emit0.apply(this, arguments);
    };
    const ring = createSimCommandRing();
    let ackJournalEnd = ready.initRebuild?.end ?? 0;
    let directiveTick = 0;
    const send = async (parts, ...commands) => {
      for (const command of commands) pushLaneCommand(ring, command);
      const reply = await lane.tick({ tick: ++directiveTick, steps: parts, ackJournalEnd, commands: ring.drain() });
      if (Number.isSafeInteger(reply.journalEnd)) ackJournalEnd = reply.journalEnd;
      return reply;
    };
    const bootId = 'world-stills-boot';
    const bootReply = await send(0,
      { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: bootId, op: 'newGameBoot', args: { opts: launchOpts } });
    const ack = bootReply.rpcAcks?.find((row) => row.id === bootId);
    if (!ack?.result?.ok) throw new Error(`boot failed ${JSON.stringify(ack)}`);
    await send(0, { kind: 'mode', mode: 'flight' });
    takeDirectRuntime(lane);
    rt.bus.emit('game:started', { headlessBot: true });
    // The simulation runs on a frozen clock: any wall-time budget in it (spawn pacing, slice budgets) never trips, so a loaded
    // machine cannot change what the replay builds. The lock's node run is fast enough that its budgets never trip either.
    clock.t = performance.now(); clock.frozen = true; clock.on = true;
    const bridge = new BotInputBridge(rt);
    const bot = createPilotBot({ persona: spec.driver.persona || 'gunner:ordinary', seed: b.seed });
    let route = null;
    if (spec.driver.kind === 'route') route = (await import('/src/testing/bots/adventureRoute.js')).createAdventureFirstHour(rt);
    let tape = null;
    if (spec.driver.kind === 'tape') {
      const doc = await (await fetch('/' + spec.driver.tape)).json();
      tape = new Map();
      for (const c of doc.commands) { if (!tape.has(c.tick)) tape.set(c.tick, []); tape.get(c.tick).push(c.command); }
    }
    S = { spec, rt, replay, rendererArrivalEvents, bridge, bot, route, tape, step: 0, input: rt.getSystem('input') };
    window.__S = S;
    return { entities: rt.state.entityList.length };
  },

  /** Run the lock's loop until `tick` steps have been taken. */
  stepTo(tick) {
    const { spec, rt, bridge, bot, route, tape, input } = S;
    const state = rt.state;
    while (S.step < tick) {
      const i = S.step;
      let intent = null;
      if (spec.driver.kind === 'tape') {
        for (const cmd of tape.get(i) || []) if (cmd.kind === 'domEvent') input.ingestLaneDomEvent(cmd.d);
      } else if (spec.driver.kind !== 'idle') {
        const snap = createBotWorldSnapshot(state);
        intent = (route ? route.controls(snap) : null) ?? bot.decide(snap);
        if (intent && intent.verbPress) bridge.pressOneShot(intent.verbPress, 2);
      }
      if (spec.driver.kind !== 'tape') bridge.apply(intent || { keys: new Set(), fire: false });
      else bridge.frame++;
      rt.step(DT);
      bridge.drainActionReceipts();
      S.step++;
    }
    return S.step;
  },

  /** A still's verb stage (stages.mjs): runs after the digests, before attach. It only prepares; capture() emits the held events after settle. */
  stage(name) {
    const { rt } = S;
    const out = applyStage(name, {
      state: rt.state,
      spawn: (spec) => rt.getHelpers().spawnEntity(spec),
      timeEffects: createTimeEffects(rt.state),
      consts: { scale: TELEKINESIS_SCALE, timeSource: TELEKINESIS_TIME_SOURCE, weaponId: 'wpn_autocannon_m' },
    });
    S.stageName = name;
    S.stageEvents = out.events || [];
    S.stageHoldFrames = out.holdFrames ?? 0;
    S.vfxOn = true;
    S.stageFocus = out.focus || null;
    S.stageFocusAbsolute = out.focusAbsolute === true;
    S.stageCamPush = Number.isFinite(out.camPush) && out.camPush > 0 ? out.camPush : null;
    S.stageCamFit = out.camFit || null;
    S.stageCamDir = Array.isArray(out.camDir) ? out.camDir : null;
    S._stageCamOffset = null;
    // A stage may ask for real sim steps before attach (rock-stream: the machinery must
    // register its sheet and spawn its rocks before settle()'s journal rebuild, or the
    // photographed frame never contains them). Digests were already taken by the caller.
    const preSteps = Math.max(0, out.preCaptureSteps | 0);
    for (let k = 0; k < preSteps; k++) api.stepTo(S.step + 1);
    if (name === 'slowtime') SLOW_TIME_POST_UNIFORMS.uSlowTime.value = SLOW_TIME_GREY;
    const { events, focus, ...facts } = out;
    return { ...facts, focus: focus || null, held: S.stageEvents.length };
  },

  /** Attach the real renderer to the run's state as it stands now. */
  async attach() {
    const { rt, replay, rendererArrivalEvents } = S;
    const journal = createPresentationJournal(undefined, { isEntityJournaled: entityIsJournaled });
    S.journal = journal;
    rt.getSystem('core').presentationJournal = journal;
    clock.on = false; // the renderer initialises on the real clock
    // WS_RESOLUTION=720|1080|native picks the player's Render resolution setting for this still.
    const wsResolution = window.__wsFlags && window.__wsFlags.resolution;
    if (wsResolution && rt.state.settings && rt.state.settings.video) rt.state.settings.video.resolution = wsResolution === 'native' ? 'native' : Number(wsResolution);
    // The frame bench (world-stills `time`) pins the player's Balanced preset before init,
    // so the numbers describe the shipped default picture, not whatever a profile carried.
    const wsPreset = window.__wsFlags && window.__wsFlags.preset;
    if (wsPreset && rt.state.settings) applyQualityPreset(rt.state.settings, String(wsPreset));
    if (window.__wsFlags && window.__wsFlags.graph && rt.state.settings && rt.state.settings.video) rt.state.settings.video.renderGraph = true; // WS_GRAPH=1: the High preset's render graph route
    // WS_DECAL=concord|frontier|industrial|borrowed_time paints the player's hull with that decal, as history wear would.
    const wsDecal = window.__wsFlags && window.__wsFlags.decal;
    const wsPlayer = wsDecal && rt.state.entities.get(rt.state.playerId);
    if (wsPlayer && wsPlayer.data) wsPlayer.data.appearance = { ...(wsPlayer.data.appearance || {}), decalId: wsDecal };
    const stationOffset = window.__wsFlags?.stationOffset;
    if (stationOffset) {
      // Give the sky room beside the station while the ordinary chase camera frames the pilot.
      const pilot = rt.state.entities.get(rt.state.playerId);
      const station = rt.state.entityList.find((e) => e.alive !== false && e.data?.stationId === stationOffset.id);
      if (!pilot || !station) throw new Error(`Missing still pose station: ${stationOffset.id}`);
      pilot.pos.x = station.pos.x + stationOffset.x;
      pilot.pos.z = station.pos.z + stationOffset.z;
      if (pilot.prevPos) Object.assign(pilot.prevPos, pilot.pos);
    }
    const apronStationId = window.__wsFlags?.apronStationId;
    if (apronStationId) {
      // Pose the frozen capture at the named dock, inside the live berth-light range.
      const pilot = rt.state.entities.get(rt.state.playerId);
      const station = rt.state.entityList.find((e) => e.alive !== false && e.data?.stationId === apronStationId);
      const manifest = station && resolveCollisionProxyManifest(station);
      if (!pilot || !manifest?.docking) throw new Error(`Missing apron stage dock: ${apronStationId}`);
      const berth = resolveBerthWorld(station, manifest);
      const axis = resolveCorridorAxisWorld(station, manifest);
      pilot.pos.x = berth.x + axis.x * 84;
      pilot.pos.z = berth.z + axis.z * 84;
      if (pilot.prevPos) Object.assign(pilot.prevPos, pilot.pos);
      S.apronVfx = (await import('/src/render/vfx.js')).vfx;
    }
    const pilotAt = window.__wsFlags?.pilotAt;
    if (pilotAt) {
      // Pose the frozen capture at a named world point (rock-stream stills: the pilot
      // stands on the lane at the front's band centre, so the real chase camera frames
      // the sheet and rocks at play zoom instead of a focus shift fighting the prepared
      // camera). Same seam as the apron pose above: attach-time only, never sim logic.
      const pilot = rt.state.entities.get(rt.state.playerId);
      if (!pilot) throw new Error('Missing still pose pilot');
      if (pilotAt.poiId) {
        // Pose at a live POI entity's own place (sector-landmark stills): the row
        // names the landmark by poiId and the host resolves its world pos here, so
        // pilotAt == the stage focus by construction — the condition the seated
        // camera needs. Optional dx/dz offset the pilot within the subject's bounds.
        const target = rt.state.entityList.find((e) => e.alive !== false && e.pos && e.data?.poiId === pilotAt.poiId);
        if (!target) throw new Error(`Missing still pose target poi ${pilotAt.poiId}`);
        pilot.pos.x = target.pos.x + (Number(pilotAt.dx) || 0);
        pilot.pos.z = target.pos.z + (Number(pilotAt.dz) || 0);
      } else if (pilotAt.hall) {
        // Pose in the Foundry hall's own frame (hall-local x, z), on the anchor the run announced when it built the hall.
        const at = replay.get('survivalArena:hallBuilt')?.at;
        if (!at) throw new Error('Missing still pose hall');
        pilot.pos.x = at.x + pilotAt.hall.x;
        pilot.pos.z = at.z + pilotAt.hall.z;
      } else {
        pilot.pos.x = pilotAt.x;
        pilot.pos.z = pilotAt.z;
      }
      if (pilot.prevPos) Object.assign(pilot.prevPos, pilot.pos);
    }
    const arrivalListeners = new Map();
    const renderBus = rendererArrivalEvents.size > 0 ? {
      ...rt.bus,
      on(event, listener, options) {
        if (rendererArrivalEvents.has(event)) {
          let listeners = arrivalListeners.get(event);
          if (!listeners) arrivalListeners.set(event, listeners = []);
          listeners.push(listener);
        }
        return rt.bus.on(event, listener, options);
      },
    } : rt.bus;
    const ctx = { state: rt.state, bus: renderBus, helpers: rt.getHelpers(), presentationJournal: journal,
      registry: { get: (name) => name === 'vfx' ? vfx : rt.getSystem(name) } };
    if (window.__wsFlags?.census) {
      // Rebuild from actual requests, never from the previous precache.
      const expandPluginChunks = code => code.replace(/^[ \t]*#include +<((?:tile|soft)_\w+)>/gm,
        (_, chunk) => THREE.ShaderChunk[chunk]);
      const seen = new Set();
      window.__recipes = [];
      const bake = window.__wsFlags.recipes;
      Object.defineProperty(THREE.WebGLRenderer.prototype, 'spacefaceProgramFactory', {
        configurable: true,
        set(factory) {
          Object.defineProperty(this, 'spacefaceProgramFactory', { configurable: true, writable: true, value: {
            ...factory,
            declaredPrograms: bake ? () => [] : factory.declaredPrograms,
            onBinding: window.__onProgramBinding,
            bind(p, existing, sourceKey) {
              if (bake && !existing) {
                const { vertexShader, fragmentShader, defines, shaderID, shaderType } = p;
                const k = JSON.stringify([vertexShader, fragmentShader, defines]);
                if (!seen.has(k)) {
                  seen.add(k);
                  window.__recipes.push({ vertexShader, fragmentShader, defines, shaderID, shaderType,
                    uniforms: Object.keys(p.uniforms) });
                }
              }
              factory.bind(p, existing, sourceKey);
            },
            sourceParameters(p) {
              const recipe = factory.sourceParameters(p);
              if (!bake) return recipe;
              const descriptor = {};
              for (const [key, value] of Object.entries(recipe)) {
                if (key === 'defines' || key === 'flatShading' || (value !== false && value != null && typeof value !== 'object'
                    && !/^(custom|shaderName|vertexShader|fragmentShader|rendererExtension)/.test(key))) {
                  descriptor[key] = value;
                }
              }
              if (p.flightEffect) descriptor.effect = p.flightEffect.name;
              else if (p.flightSurface) descriptor.surface = p.flightSurface;
              else {
                descriptor.vertexShader = expandPluginChunks(recipe.vertexShader);
                descriptor.fragmentShader = expandPluginChunks(recipe.fragmentShader);
              }
              window.__nextRecipe = descriptor;
              return recipe;
            },
          } });
        },
      });
    }
    render.init(ctx);
    S.apronVfx?.init(ctx);
    // No raycast on the staged VFX helpers: the canvas has no HUD frame insets to clip against, and the
    // clip raycast resolves against the live frame membrane this host never seated, which culled the
    // whole telekinesis panel out of the still.
    if (S.vfxOn && !S.apronVfx) await vfx.init({ state: rt.state, bus: rt.bus, helpers: { ...rt.getHelpers(), raycastToPlane: undefined } });
    for (const [key, payload] of replay) {
      const event = key.split('#')[0];
      // Deliver the captured arrival to the newly attached renderer. The replayed simulation
      // has already processed it.
      if (rendererArrivalEvents.has(event)) {
        const mode = rt.state.mode;
        const loadingEntry = event === 'swarm:arenaEntered';
        // The arena entry normally runs under the launch veil. Replaying it as live flight
        // starts a sector handoff whose residency clock cannot elapse in a frozen still.
        if (loadingEntry) rt.state.mode = 'loading';
        try {
          for (const listener of arrivalListeners.get(event) || []) listener(payload);
        } finally {
          if (loadingEntry) rt.state.mode = mode;
        }
      } else {
        rt.bus.emit(event, payload);
      }
    }
    clock.frozen = false; clock.t = performance.now(); clock.on = true;
    return true;
  },

  async simDigest() {
    return sha16(canonicalStringify(snapshotSimState(S.rt.state)));
  },

  async popDigest() {
    const counts = {};
    for (const e of S.rt.state.entityList) { if (e.alive === false) continue; const k = `${e.type}:${e.team | 0}`; counts[k] = (counts[k] || 0) + 1; }
    const sorted = {}; for (const k of Object.keys(counts).sort()) sorted[k] = counts[k];
    return { digest: await sha16(JSON.stringify(sorted)), n: S.rt.state.entityList.length };
  },

  facts() {
    const st = S.rt.state;
    const fam = {};
    for (const e of st.entityList) if (e.alive !== false) fam[e.type] = (fam[e.type] || 0) + 1;
    const pl = st.entities.get(st.playerId); let near = null;
    if (pl) for (const e of st.entityList) if (e.alive !== false && e.type === 'station') { const d = Math.hypot(e.pos.x - pl.pos.x, e.pos.z - pl.pos.z); if (!near || d < near.d) near = { d: Math.round(d), id: e.data?.stationId || e.id }; }
    let te = null; try { te = createTimeEffects(st).snapshot().requests; } catch (_) { /* none */ }
    let near600 = 0, near1500 = 0; if (pl) for (const e of st.entityList) if (e.alive !== false && e.id !== pl.id && (e.type === 'ship' || e.type === 'drone')) { const d = Math.hypot(e.pos.x - pl.pos.x, e.pos.z - pl.pos.z); if (d < 600) near600++; if (d < 1500) near1500++; }
    // The Iron Maw's jaw: 'open' while the mouth is live, 'closed' while the fight lives with a shut jaw, else null.
    let mawJaw = null, bossDist = null;
    if (liveSwarmIronMaw(st)) {
      const mouth = readIronMawMouth(st, {});
      mawJaw = mouth ? 'open' : 'closed';
      const bossRec = liveSwarmIronMaw(st), boss = st.entities.get(bossRec.bossId);
      if (pl && boss) bossDist = Math.round(Math.hypot(boss.pos.x - pl.pos.x, boss.pos.z - pl.pos.z));
    }
    return { mawJaw, bossDist, near600, near1500, timeRequests: te, playerAlive: pl ? pl.alive !== false : null, plPose: pl ? [pl.pos.x, pl.pos.z, pl.rot ?? pl.heading ?? pl.yaw, pl.vel?.x, pl.vel?.z].map((v) => (typeof v === 'number' ? +v.toFixed(5) : v)) : null, hull: pl?.hull, timeScale: st.timeScale, ctxLost: render._contextLost === true, tick: st.tick, mode: st.mode, docked: !!st.ui?.docked, nearStation: near, sector: st.world?.currentSectorId ?? null, arena: st.run?.arenaId ?? null,
      wave: st.run?.wave ?? null, phase: st.run?.phase ?? null, families: fam, fallbacks: visualFactoryFallbackCount.count };
  },

  /** Pump presentation frames on the stepped clock until the picture stops changing, then take N fixed frames. */
  async settle({ fixedFrames = 3, quietMs = 6000, capMs = 60000, drain = false } = {}) {
    clock.on = false; // load on the real clock, exactly as the game does; the stepped clock takes over for the photographed frames
    const r = S.rt.state.render;
    if (window.__wsFlags?.gpu || window.__wsFlags?.census) {
      const { rt } = S;
      S.gpuVfx = (await import('/src/render/vfx.js')).vfx;
      S.gpuVfx.init({ state: rt.state, bus: rt.bus, helpers: rt.getHelpers() });
    }
    const cam = r.cameraCtrl;
    try { cam?.snapToPlayer?.(); } catch (_) { /* camera snaps on its own */ }
    S.journal.requestRebuild('world-stills');
    // Image-based lighting arrives by its own fetch and is baked at a "seam" in the game; whether the frame sees it is a race.
    // Wait for the HDRI, then bake it now, so every run is lit by the steady-state environment the player ends up with.
    try {
      if (render._foundryIblPromise) await render._foundryIblPromise.catch(() => {});
      render.loadSession.picture.envFrozen = false;
      render._bakeEnv({ force: true });
      render._foundryEnvPending = false;
    } catch (e) { console.log('[world-stills] env bake failed', String(e).slice(0, 200)); }
    // What is in the scene, what is built, what the upgrade queue still owes. Network arrival is real time, so the
    // wait is on these signals, never on a frame count.
    const sig = () => {
      let objects = 0, meshes = 0, tris = 0, authored = 0, viewPending = 0;
      const cam = r.camera; cam.updateMatrixWorld(); frustumM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); frustum.setFromProjectionMatrix(frustumM);
      r.scene.traverse((o) => {
        objects++;
        const st = o.userData && o.userData.authoredAssetState;
        if (st === 'authored') authored++;
        // A body in view whose authored model is still on its way is a stand-in photographed too early.
        else if (st && PENDING_STATES.has(st)) { box.setFromObject(o); if (!box.isEmpty() && frustum.intersectsBox(box)) viewPending++; }
        if (o.isMesh && o.visible && o.geometry) {
          meshes++;
          const g = o.geometry;
          const n = g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0);
          tris += Math.floor(n / 3) * (o.isInstancedMesh ? o.count : 1);
        }
      });
      const q = describeAuthoredUpgradeQueue(r.scene);
      const i = r.renderer.info;
      return { viewPending, text: [objects, viewPending, meshes, tris, authored, q.pending, q.inFlight, q.compiling, i.programs?.length, i.memory.geometries, i.memory.textures].join(','),
        owed: (q.pending | 0) + (q.inFlight | 0) + (q.compiling | 0), meshes, tris, authored, objects };
    };
    const frame = () => { if (clock.on) clock.t += 1000 / 60; if (window.__verbose && frames < 3) console.log('[frame] start'); prep(); if (window.__verbose && frames < 3) console.log('[frame] prepared'); drawFollowed(); if (window.__verbose && frames < 3) console.log('[frame] drawn'); };
    // The hall's scenery admits asynchronously (set.ready); photographing before it lands gives a half-built room.
    const owed = [render._foundrySet?.ready, render._arenaStageSet?.ready].filter((p) => p && typeof p.then === 'function');
    for (let k = 0; k < 6 && !owed.length; k++) { // the set is made by the first frames: pump until it exists or the run has none
      if (!(r.scene && S.rt.state.run?.arenaId)) break;
      clock.on = false; prep(); drawFollowed();
      await new Promise((res) => setTimeout(res, 20));
      owed.push(...[render._foundrySet?.ready, render._arenaStageSet?.ready].filter((p) => p && typeof p.then === 'function'));
    }
    const hallWait = clock.real();
    let hallDone = false;
    Promise.all(owed).then(() => { hallDone = true; }, () => { hallDone = true; });
    // Rock surface libraries (PBR rock textures) and the authored part library arrive on their own; until they do, rocks and hulls are stand-ins.
    const libs = ['authoredPartLibraryReady', 'rockSurfaceLibraryReady', 'rockTriplanarLibraryReady', 'rockFamilyLibraryReady', 'creatureSkinLibraryReady'].map((k) => r[k]);
    const libThen = libs.filter((v) => v && typeof v.then === 'function');
    let libsDone = libThen.length === 0;
    if (!libsDone) Promise.all(libThen).then(() => { libsDone = true; }, () => { libsDone = true; });
    const libsReady = () => libsDone && libs.every((v) => v === undefined || v === null || typeof v.then === 'function' || v === true || (typeof v === 'object'));
    const submitted = () => r.worldSubmittedFrames | 0;
    let subLast = submitted(), subOk = false;
    const t0 = clock.real();
    let last = '', frames = 0, s = sig(), changedAt = t0;
    while (clock.real() - t0 < capMs && (clock.real() - changedAt < quietMs || !subOk || s.viewPending > 0 || (owed.length && !hallDone) || !libsReady() || (drain && s.owed > 0))) {
      frame(); frames++;
      subOk = submitted() > subLast; subLast = submitted();
      if (window.__verbose && frames < 4) console.log('[settle] awaiting');
      await new Promise((res) => setTimeout(res, 0));
      if (window.__verbose && frames < 4) console.log('[settle] sig');
      s = sig();
      if (s.text !== last) { changedAt = clock.real(); last = s.text; }
      if (window.__verbose && (frames % 20 === 0 || frames < 40)) console.log(`[settle] f${frames} ${Math.round(clock.real() - t0)}ms ${s.text}`);
    }
    const settled = clock.real() - changedAt >= quietMs && subOk && s.viewPending === 0;
    clock.t = 1e7; // one fixed presentation time so animated materials and idle motion phase never depend on how long loading took
    clock.on = true;
    S.journal.requestRebuild('world-stills-final'); // presentation motion restarts from the simulation pose, so the count of load frames cannot leak into the picture
    // The camera is a spring: it settles over a few seconds of presented time, never over a fixed count of load frames.
    // Re-seat it on the player and run 4 s of stepped frames so every run photographs the same settled framing.
    try { cam?.snapToPlayer?.(); } catch (_) { /* camera snaps on its own */ }
    resetWorldFrame();
    for (let k = 0; k < 240; k++) {
      clock.t += 1000 / 60;
      prep();
      S.gpuVfx?.update(DT);
      if (k % 20 === 19) drawFollowed();
    }
    for (let k = 0; k < fixedFrames; k++) frame();
    S.final = { text: last, meshes: s.meshes, tris: s.tris, authored: s.authored };
    return { settled, hall: owed.length ? hallDone : null, frames, ms: Math.round(clock.real() - t0), scene: S.final };
  },

  /** Diagnostics: tally of authored-asset states and material kinds across the scene. */
  diag() {
    const r = S.rt.state.render; const t = {}; const m = new Set(); let emis = 0;
    r.scene.traverse((o) => { const st = o.userData && o.userData.authoredAssetState; if (st) t[st] = (t[st] || 0) + 1;
      if (o.isMesh && o.visible && o.material) for (const mm of [].concat(o.material)) { if (!m.has(mm.uuid)) { m.add(mm.uuid); emis += mm.emissiveIntensity || 0; } } });
    const st = S.rt.state, pl = st.entities.get(st.playerId), tk = st.player && st.player.telekinesis;
    const tkDbg = vfx._telekinesisVfx && vfx._telekinesisVfx._debug;
    const stage = S.stageName ? {
      name: S.stageName, focus: S.stageFocus, heldEvents: (S.stageEvents || []).length, holdFrames: S.stageHoldFrames,
      cam: r.camera ? [+r.camera.position.x.toFixed(1), +r.camera.position.y.toFixed(1), +r.camera.position.z.toFixed(1)] : null,
      pl: pl ? [+pl.pos.x.toFixed(1), +pl.pos.z.toFixed(1)] : null,
      tkPhase: tk ? tk.phase : null, boxes: tk ? tk.boxes : null, targetId: st.player ? st.player.targetId : null,
      uSlowTime: SLOW_TIME_POST_UNIFORMS.uSlowTime.value,
      tkBodies: tkDbg ? tkDbg.bodies.n : null, tkBoxesDrawn: tkDbg ? tkDbg.boxes.length : null,
      tkGroupVisible: vfx._telekinesisVfx ? vfx._telekinesisVfx.group.visible : null,
      tkMeshVisible: vfx._telekinesisVfx ? vfx._telekinesisVfx.group.children.map((c) => c.visible) : null,
      tkEntryAge: tkDbg ? +tkDbg.entryAge[0].toFixed(3) : null,
      vfxLive: vfx._leanEffects?.liveCount('shard') ?? null, vfxSprites: vfx._liveSpriteCount ?? null,
      streamRocks: st.entityList.filter((e) => e.alive !== false && e.data?.rockStreamKey).length,
      fieldsActive: (st.fields?.active || []).map((f) => `${f.id}:${f.kind}:${f.strength}`),
      fieldGeom: vfx._fieldGeom ? vfx._fieldGeom.inspect().stats : null,
      contactLive: vfx._combatContactVfx ? vfx._combatContactVfx.live : null,
      worldDt: getWorldFrame().dt, worldT: +getWorldFrame().t.toFixed(3),
      vfxErr: S.vfxErr || null,
    } : null;
    return { envSource: r.renderer ? render._envMapSource : null, states: t, materials: m.size, emis: +emis.toFixed(2), maw: mawDiag(r), qd: describeAuthoredUpgradeQueue(r.scene), stage };
  },

  /** Read the canvas in the same task as the last draw, plus the draw list. */
  capture() {
    const r = S.rt.state.render;
    const info = r.renderer.info;
    const wasAuto = info.autoReset;
    if (S && S.stageName) {
      // The staged events fire here, after settle: step exactly holdFrames present frames, draw once.
      const held = S.stageEvents || [];
      S.stageEvents = [];
      // hero:beat fires on the photographed frame, not with the consequence: its hit-stop would freeze
      // the presented moment for the first ticks of the hold and starve the seat of age. The beat still
      // lands in the frame; the burst gets its full hold to reach its peak around it.
      const deferred = held.filter(([event]) => event === 'hero:beat');
      for (const [event, payload] of held) {
        if (event === 'hero:beat') continue;
        try { S.rt.bus.emit(event, payload); } catch (e) { console.log('[ws] staged event ' + event + ' failed ' + String(e).slice(0, 200)); }
      }
      const hold = Math.max(1, S.stageHoldFrames | 0);
      const before = r.worldSubmittedFrames | 0;
      for (let k = 0; k < hold; k++) {
        // Step the sim with the frame, as the live loop does: the presented moment only advances when
        // new packs land, and every pool keyed on it (contact seats, structural bursts, sprite ages)
        // would otherwise stay frozen at age zero in the photograph.
        api.stepTo(S.step + 1);
        clock.t += 1000 / 60;
        prep();
        if (k === hold - 1) {
          if (S.stageName === 'slowtime') SLOW_TIME_POST_UNIFORMS.uSlowTime.value = SLOW_TIME_GREY;
          for (const [event, payload] of deferred) {
            try { S.rt.bus.emit(event, payload); } catch (e) { console.log('[ws] staged event ' + event + ' failed ' + String(e).slice(0, 200)); }
          }
          render._shadowMapDirty = true; // the depth map must come from the finished scene, not whatever it last cached while loading
          info.autoReset = false; info.reset();
          drawFollowed();
        }
      }
      const submittedFrame = (r.worldSubmittedFrames | 0) > before;
      const png = r.renderer.domElement.toDataURL('image/png');
      info.autoReset = wasAuto;
      const lights = [];
      r.scene.traverse((o) => { if (o.isLight && o.visible) lights.push(o.type); });
      const prog = (info.programs || []).map((p) => p.name || p.cacheKey?.slice(0, 20)).length;
      return {
        submittedFrame, postPath: render._lastWorldRasterPath, png,
        staged: { name: S.stageName, held: held.length, holdFrames: hold },
        draw: { calls: info.render.calls, triangles: info.render.triangles, points: info.render.points, lines: info.render.lines,
          programs: info.programs ? info.programs.length : prog, geometries: info.memory.geometries, textures: info.memory.textures,
          lights: lights.length, lightKinds: lights.sort().join(',') },
        fallbacks: visualFactoryFallbackCount.count,
      };
    }
    let submittedFrame = false;
    for (let k = 0; k < 60 && !submittedFrame; k++) {
      const before = r.worldSubmittedFrames | 0;
      info.autoReset = false; info.reset();
      clock.t += 1000 / 60;
      prep();
      drawFollowed();
      submittedFrame = (r.worldSubmittedFrames | 0) > before;
    }
    // A fixed count of extra frames, so presentation motion is always the same number of steps from the same pose.
    for (let k = 0; k < 3; k++) {
      render._shadowMapDirty = true; // the depth map must come from the finished scene, not whatever it last cached while loading
      for (let f = 0; f < 10; f++) { clock.t += 1000 / 60; prep(); drawFollowed(); }
    }
    // One last frame with fresh counters so the draw list describes a single frame.
    render._shadowMapDirty = true;
    const before = r.worldSubmittedFrames | 0;
    info.reset(); clock.t += 1000 / 60; prep(); drawFollowed();
    submittedFrame = (r.worldSubmittedFrames | 0) > before;
    const png = r.renderer.domElement.toDataURL('image/png');
    info.autoReset = wasAuto;
    const lights = [];
    r.scene.traverse((o) => { if (o.isLight && o.visible) lights.push(o.type); });
    const prog = (info.programs || []).map((p) => p.name || p.cacheKey?.slice(0, 20)).length;
    return {
      submittedFrame,
      postPath: render._lastWorldRasterPath,
      png,
      draw: { calls: info.render.calls, triangles: info.render.triangles, points: info.render.points, lines: info.render.lines,
        programs: info.programs ? info.programs.length : prog, geometries: info.memory.geometries, textures: info.memory.textures,
        lights: lights.length, lightKinds: lights.sort().join(',') },
      fallbacks: visualFactoryFallbackCount.count,
    };
  },

  /** Measure the real draw route from the same prepared scene, one query frame per browser turn. */
  async benchGpu(hide) {
    const frames = 240;
    const warmup = { minFrames: 30, quietMs: 2000, capMs: 12000 };
    const r = S.rt.state.render;
    const native = r.renderer;
    const info = native.info;
    const gl = native.getContext();
    const adapterInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const adapter = gl.getParameter(adapterInfo?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    const gpu = r.gpuTimers;
    const capability = gpu?.getCapability();
    const bufferSize = native.getDrawingBufferSize(new THREE.Vector2());
    const buffer = { width: bufferSize.x, height: bufferSize.y };
    const postPath = render._lastWorldRasterPath;
    const graphTarget = postPath === 'renderGraph' ? render._renderGraph?.sceneTarget : null;
    const content = graphTarget ? { width: graphTarget.width, height: graphTarget.height }
      : render.bloom?.readContentSize() ?? buffer;
    const preset = S.rt.state.settings.video.qualityPreset;
    const report = { adapter, preset, postPath, content, buffer, frames, warmup, samples: [] };
    if (window.__wsFlags?.graph && !graphTarget) {
      report.samples.push({ hide: null, error: `Requested graph, but renderer presented via ${postPath}` });
      return report;
    }
    if (!capability?.available) {
      report.samples.push({ hide: null, error: capability?.reason || 'GPU timer unavailable' });
      return report;
    }

    const perf = ensurePerfRuntime(S.rt.state);
    const nextFrame = () => new Promise(requestAnimationFrame);
    const autoReset = info.autoReset;
    const clockOn = clock.on;
    const timersWereEnabled = gpu.enabled;
    info.autoReset = false;
    async function draw() {
      const timestamp = await nextFrame();
      perf.beginFrame(DT, clock.real(), timestamp);
      info.reset();
      if (render.drawPreparedFrame() === false) throw new Error('renderer refused a GPU bench frame');
    }

    try {
      // The measurement window starts after the warmup and owns its own query counts.
      gpu.setEnabled(false);
      for (const group of hide ? [null, hide] : [null]) {
        const suppression = suppressGpuGroup(group);
        try {
          // Fixed staging can start shader links and VFX texture admissions after settle().
          // Let that work finish before sampling a stable submitted draw list.
          const deadline = clock.real() + warmup.capMs;
          let warmupFrames = 0;
          let stableSince = clock.real();
          let lastDraws = -1;
          let programCount = -1;
          do {
            await draw();
            warmupFrames++;
            const programs = info.programs ?? [];
            if (lastDraws !== info.render.calls || programCount !== programs.length
                || programs.some((program) => program.isReady?.() === false)) {
              stableSince = clock.real();
            }
            lastDraws = info.render.calls;
            programCount = programs.length;
          } while (clock.real() < deadline
            && (warmupFrames < warmup.minFrames || clock.real() - stableSince < warmup.quietMs));
          if (clock.real() - stableSince < warmup.quietMs || warmupFrames < warmup.minFrames) {
            report.samples.push({ hide: group, error: 'draw list did not stabilize in the GPU warmup', warmupFrames });
            continue;
          }
          gpu.reset();
          if (!gpu.setEnabled(true)) throw new Error('could not enable GPU timer');
          const terminals = new Map();
          const drawCalls = [];
          const collect = (snapshot) => {
            for (const entry of snapshot.terminals) terminals.set(entry.queryId, entry);
          };
          for (let k = 0; k < frames; k++) {
            await draw();
            drawCalls.push(info.render.calls);
            // Copy out the bounded terminal ring as it advances. The production timer still owns
            // query polling and disjoint checks.
            if (k % 8 === 7) collect(gpu.getReport());
          }
          gl.flush();
          clock.on = false;
          const drain = await gpu.drainPending();
          clock.on = clockOn;
          const snapshot = gpu.getReport();
          collect(snapshot);
          const byFrame = new Map();
          const byPass = new Map();
          for (const entry of terminals.values()) {
            if (entry.state !== 'completed') continue;
            if (!byPass.has(entry.label)) byPass.set(entry.label, []);
            byPass.get(entry.label).push(entry.elapsedMs);
            byFrame.set(entry.renderFrameId, (byFrame.get(entry.renderFrameId) ?? 0) + entry.elapsedMs);
          }
          if (!drain.drained || !snapshot.captureValid || terminals.size !== snapshot.queryCounts.completed
              || byFrame.size !== frames) {
            report.samples.push({ hide: group, error: `incomplete GPU capture (${snapshot.status}, ${byFrame.size}/${frames} frames)`,
              queries: snapshot.queryCounts });
            continue;
          }
          const totals = [...byFrame.values()];
          const windows = [];
          for (let start = 0; start < frames; start += 80) {
            const calls = drawCalls.slice(start, start + 80);
            windows.push({
              drawCalls: { min: Math.min(...calls), max: Math.max(...calls) },
              total: gpuPercentiles(totals.slice(start, start + 80)),
            });
          }
          report.samples.push({
            hide: group, hidden: suppression.hidden, warmupFrames, queries: snapshot.queryCounts,
            drawCalls: { min: Math.min(...drawCalls), max: Math.max(...drawCalls) },
            passes: Object.fromEntries([...byPass].map(([pass, values]) => [pass, gpuPercentiles(values)])),
            total: gpuPercentiles(totals), windows,
          });
        } finally {
          gpu.setEnabled(false);
          suppression.restore();
          clock.on = clockOn;
        }
      }
      return report;
    } finally {
      gpu.setEnabled(timersWereEnabled);
      info.autoReset = autoReset;
    }
  },

  /**
   * The frame bench (fh2-perf-frame-bench): time `frames` frozen presented frames on the
   * settled still — prepareFrame and drawPreparedFrame separately, wall-clocked with the
   * real clock (the stepped clock owns performance.now while it is on). Counters are the
   * ones a render job can move: GL draw calls in the frame, opaque program switches
   * (counted inside opaqueStateSort, read as a per-frame delta), matrixWorld recomputes
   * (Object3D.updateMatrixWorld entries that had work: needsUpdate or force), scene object
   * count, and JS heap growth per frame across the measured loop (gc'd at both ends when
   * the page was launched with --expose-gc). Warmup frames run untimed first so first-use
   * program links and uploads are not charged to the steady frame. Call after settle().
   */
  benchTime({ frames = 240, warmup = 30 } = {}) {
    const r = S.rt.state.render;
    const info = r.renderer.info;
    const pct = (values, p) => {
      if (!values.length) return null;
      const sorted = [...values].sort((a, b) => a - b);
      return +sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))].toFixed(3);
    };
    const summary = (values) => ({
      p50: pct(values, 50), p95: pct(values, 95),
      mean: values.length ? +(values.reduce((a, b) => a + b, 0) / values.length).toFixed(3) : null,
    });
    let sceneObjects = 0;
    r.scene.traverse(() => { sceneObjects++; });
    const bufferSize = r.renderer.getDrawingBufferSize(new THREE.Vector2());
    const heapNow = () => (typeof performance !== 'undefined' && performance.memory ? performance.memory.usedJSHeapSize : null);
    const heapCollect = () => { try { if (typeof globalThis.gc === 'function') globalThis.gc(); } catch (_) { /* advisory */ } };
    const heapGc = typeof globalThis.gc === 'function';
    // Count matrixWorld recomputes for the bench only; restored before returning.
    const proto = THREE.Object3D.prototype;
    const originalUpdateMatrixWorld = proto.updateMatrixWorld;
    let matrixRecomputes = 0;
    proto.updateMatrixWorld = function countRecompute(force) {
      if (this.matrixWorldNeedsUpdate || force) matrixRecomputes++;
      return originalUpdateMatrixWorld.call(this, force);
    };
    const wasAutoReset = info.autoReset;
    const prepareMs = [], drawMs = [], drawCalls = [], programSwitches = [], matrixUpdates = [], opaquePerFrame = [];
    info.autoReset = false;
    // Cumulative counters (opaque sorts, heap) snapshot at the warmup boundary below, so the
    // artifact describes exactly the measured frames — warmup draws divided by `frames`
    // inflated the old mean by warmup/frames (12.5% at 30/240). Per-frame deltas were
    // always measured-window only.
    let heapBefore = null;
    try {
      for (let k = 0; k < warmup + frames; k++) {
        if (k === warmup) {
          resetOpaqueSortStats();
          heapCollect();
          heapBefore = heapNow();
        }
        clock.t = 1e7 + k * (1000 / 60); // frozen presentation step, as settle() leaves it
        const switchesBefore = opaqueSortStats.switches;
        const drawsBefore = opaqueSortStats.draws;
        const matrixBefore = matrixRecomputes;
        const t0 = clock.real();
        render.prepareFrame(1, DT);
        poseMaw(); followShift();
        const t1 = clock.real();
        info.reset();
        render.drawPreparedFrame();
        const t2 = clock.real();
        if (k >= warmup) {
          prepareMs.push(t1 - t0);
          drawMs.push(t2 - t1);
          drawCalls.push(info.render.calls);
          programSwitches.push(opaqueSortStats.switches - switchesBefore);
          opaquePerFrame.push(opaqueSortStats.draws - drawsBefore);
          matrixUpdates.push(matrixRecomputes - matrixBefore);
        }
      }
    } finally {
      proto.updateMatrixWorld = originalUpdateMatrixWorld;
      info.autoReset = wasAutoReset;
    }
    heapCollect();
    const heapAfter = heapNow();
    return {
      frames, warmup,
      preset: (S.rt.state.settings && S.rt.state.settings.video && S.rt.state.settings.video.qualityPreset) || null,
      buffer: { width: bufferSize.x, height: bufferSize.y },
      prepareFrameMs: summary(prepareMs),
      drawPreparedFrameMs: summary(drawMs),
      drawCalls: summary(drawCalls),
      programSwitchesPerFrame: summary(programSwitches),
      opaqueDrawsPerFrame: summary(opaquePerFrame),
      opaqueDrawsTotal: opaqueSortStats.draws,
      matrixWorldUpdatesPerFrame: summary(matrixUpdates),
      sceneObjects,
      programs: info.programs ? info.programs.length : null,
      heap: {
        beforeBytes: heapBefore, afterBytes: heapAfter, gcAvailable: heapGc,
        growthPerFrameBytes: heapBefore != null && heapAfter != null ? Math.round((heapAfter - heapBefore) / Math.max(1, frames)) : null,
      },
    };
  },
};

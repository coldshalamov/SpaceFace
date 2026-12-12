// scripts/bench-ship-triad.mjs — SHIP-TRIAD-1 measurement harness.
//
// Two measurements, both on production seams:
//   --flight  real-path flight dynamics through bootRealPath/flightV3/rapier-dynamic
//   --fight   headless Swarm rounds through createSimHost + crucibleHullSetupFor
//
// This script measures; it does not tune. The receipt prints its JSON.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SIM_DT } from '../src/core/sim.js';
import { CRUCIBLE_ARENA_ID, crucibleHullSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SHIPS } from '../src/data/ships.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { createSimHost } from './lib/simWorkerHost.mjs';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { createBus } from '../src/core/eventBus.js';
import { buildSlotList, fittingsFromDefaultModules, getDerivedStats } from '../src/systems/ships.js';
import {
  muscleRawFor,
  shipStatSheet,
  toughnessRawFor,
} from '../src/ui/ship/shipStats.js';
import { bootRealPath, OPEN_SPACE_BOUNDS, writeRealPathInput } from './lib/bench/realPath.mjs';

const DEFAULT_HULLS = Object.freeze(['ship_kestrel', 'ship_wasp', 'ship_mule']);
const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
const CRUCIBLE_OPENING_GUN = 'wpn_pulse_laser_s';
const FULL_TURN = Math.PI;
const SNAP_TURN = Math.PI / 2;
// Swarm fight measurement batches the fixed-step lane. One lane call per tick made the rounds
// bench wall-clock-bound on command transport rather than on the game; thirty ticks is still half
// a second of ship control while combat damage itself is counted exactly from the event bus.
const FIGHT_STEP_BATCH = 30;

function parseArgs(argv) {
  const out = {
    mode: 'flight',
    hulls: DEFAULT_HULLS.slice(),
    seed: 4242,
    out: null,
    rounds: 3,
    arena: 'helios_core',
    steps: 15000,
    mortal: false,
  };
  for (const arg of argv) {
    if (arg === '--flight') out.mode = 'flight';
    else if (arg === '--fight') out.mode = 'fight';
    else if (arg === '--mortal') out.mortal = true;
    else if (arg.startsWith('--hulls=')) out.hulls = arg.slice('--hulls='.length).split(',').filter(Boolean);
    else if (arg.startsWith('--out=')) out.out = arg.slice('--out='.length);
    else if (arg.startsWith('--seed=')) out.seed = Number(arg.slice('--seed='.length));
    else if (arg.startsWith('--rounds=')) out.rounds = Number(arg.slice('--rounds='.length));
    else if (arg.startsWith('--arena=')) out.arena = arg.slice('--arena='.length);
    else if (arg.startsWith('--steps=')) out.steps = Number(arg.slice('--steps='.length));
    else throw new Error(`unknown argument ${arg}`);
  }
  return out;
}

function wrapAngle(angle) {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function round(value, digits = 3) {
  if (!Number.isFinite(value)) return null;
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function planarSpeed(entity) {
  return Math.hypot((entity?.vel?.x) || 0, (entity?.vel?.z) || 0);
}

function starterForHull(hullId) {
  return NEW_GAME_STARTERS.find((starter) => starter.shipId === hullId) || null;
}

function profilePlan(hullId) {
  const starter = starterForHull(hullId);
  const adventureFittings = starter
    ? fittingsFromDefaultModules(hullId, starter.fittedModules || [])
    : [];
  // Swarm starts as the hull plus the same free opening gun the door offers. Fitting shape is
  // deliberately minimal: the profile's power belongs to the mode table, not an Adventure fit.
  const swarmFittings = fittingsFromDefaultModules(hullId, [CRUCIBLE_OPENING_GUN]);
  return [
    {
      key: 'adventure',
      label: 'Adventure starter fit',
      combatProfile: null,
      fittings: adventureFittings,
      sheetFittings: adventureFittings,
    },
    {
      key: 'swarm',
      label: 'Swarm opening fit',
      combatProfile: 'crucible',
      fittings: swarmFittings,
      sheetFittings: swarmFittings,
    },
  ];
}

function staticMeasurement(hullId, plan) {
  const playerLike = { isPlayer: true, combatProfile: plan.combatProfile || undefined };
  const derived = getDerivedStats(hullId, plan.fittings, playerLike);
  const sheet = shipStatSheet({ shipId: hullId, fittings: plan.sheetFittings, player: playerLike });
  const bars = {};
  for (const stat of sheet.stats) bars[stat.id] = stat.value;
  const shipDef = SHIPS.find((ship) => ship.id === hullId) || null;
  return {
    hullId,
    profile: plan.key,
    label: plan.label,
    hullMass: round(shipDef?.mass, 3),
    mass: round(derived.operationalMass ?? derived.mass, 3),
    effectiveHp: round(toughnessRawFor(derived), 3),
    muscleRaw: round(muscleRawFor(derived), 3),
    dashImpulse: round(derived.boost?.dashImpulse, 3),
    dashCooldownS: round(derived.boost?.dashCooldown, 3),
    hullMax: round(derived.hullMax, 3),
    shieldMax: round(derived.shieldMax, 3),
    governedCombatSpeed: round(derived.propulsion?.combatSpeed, 3),
    governedYawRate: round(derived.propulsion?.maxYawRate, 4),
    bars,
  };
}

async function measureStraightLine(host) {
  const ticks = 15 * 60;
  const samples = [];
  host.step(ticks, {
    before: ({ state }) => { writeRealPathInput(state, { moveZ: 1 }); },
    after: ({ state, host: h }) => {
      samples.push({ t: state.simTime, speed: planarSpeed(h.player) });
    },
  });
  const topSpeed = samples.length ? samples[samples.length - 1].speed : 0;
  const threshold = topSpeed * 0.9;
  const first = samples.find((sample) => sample.speed >= threshold);
  const startT = samples[0]?.t ?? 0;
  return {
    topSpeed: round(topSpeed, 3),
    timeTo90TopSpeedS: first ? round(first.t - startT, 3) : null,
  };
}

async function measureTurnSweep(host, targetAngle) {
  const player = host.player;
  const startRot = player.rot || 0;
  let travelled = 0;
  let lastRot = startRot;
  let releaseSimTime = null;
  let releaseIndex = null;
  let maxOvershoot = 0;
  let settleS = null;
  let quietTicks = 0;
  const maxTicks = Math.ceil((targetAngle === FULL_TURN ? 5 : 4) / SIM_DT);
  const tapeStartSimTime = host.state.simTime;

  host.step(maxTicks, {
    before: ({ state }) => {
      writeRealPathInput(state, { turnIntent: releaseSimTime == null ? 1 : 0 });
    },
    after: ({ index, state, host: h }) => {
      const p = h.player;
      const rot = p.rot || 0;
      travelled += wrapAngle(rot - lastRot);
      lastRot = rot;
      const delta = travelled;
      if (releaseSimTime == null && delta >= targetAngle) {
        releaseSimTime = state.simTime;
        releaseIndex = index;
      } else if (releaseSimTime != null) {
        maxOvershoot = Math.max(maxOvershoot, delta - targetAngle);
        if (Math.abs(p.angVel || 0) < 0.05) quietTicks += 1;
        else quietTicks = 0;
        if (settleS == null && quietTicks >= 3) settleS = state.simTime - releaseSimTime;
      }
      if (releaseSimTime != null && index - releaseIndex > 180) return false;
      return true;
    },
  });

  const turnTimeS = releaseSimTime == null ? null : releaseSimTime - tapeStartSimTime;
  return {
    turnTimeS: round(turnTimeS, 3),
    overshootDeg: round(maxOvershoot * 180 / Math.PI, 3),
    settleAfterReleaseS: round(settleS, 3),
    finalTravelledDeg: round(travelled * 180 / Math.PI, 2),
  };
}

async function measureFlightCell(hullId, plan, seed) {
  const host = await bootRealPath({
    seed,
    systems: ['actions', 'flightV3', 'physics'],
    hulls: [{
      hullId,
      pos: { x: 0, z: 0 },
      rot: 0,
      isPlayer: true,
      factionId: 'faction_free',
      fittings: plan.fittings,
    }],
    prepareState: ({ state }) => {
      if (plan.combatProfile) state.player.combatProfile = plan.combatProfile;
    },
    profileId: 'production',
    bounds: OPEN_SPACE_BOUNDS,
  });
  try {
    host.step(18, { before: ({ state }) => writeRealPathInput(state, {}) });
    const player = host.player;
    const derived = player?.data?.derived || getDerivedStats(hullId, plan.fittings, {
      isPlayer: true,
      combatProfile: plan.combatProfile || undefined,
    });
    const straight = await measureStraightLine(host);

    // Reset to a quiet, straight start before each yaw tape. Position does not matter in the open
    // envelope; velocity and heading do. We restore through the authoritative input path by braking
    // rather than writing state directly.
    host.step(240, { before: ({ state }) => writeRealPathInput(state, { brake: true }) });
    const snap = await measureTurnSweep(host, SNAP_TURN);

    host.step(120, { before: ({ state }) => writeRealPathInput(state, {}) });
    const reversal = await measureTurnSweep(host, FULL_TURN);

    return {
      ...staticMeasurement(hullId, plan),
      live: {
        topSpeed: straight.topSpeed,
        timeTo90TopSpeedS: straight.timeTo90TopSpeedS,
        turn180S: reversal.turnTimeS,
        snap90: {
          releaseAtS: snap.turnTimeS,
          overshootDeg: snap.overshootDeg,
          settleAfterReleaseS: snap.settleAfterReleaseS,
          finalTravelledDeg: snap.finalTravelledDeg,
        },
      },
      derivedMotion: {
        maxYawRate: round(derived?.propulsion?.maxYawRate, 4),
        yawAccel: round(derived?.propulsion?.yawAccel, 4),
        yawBrake: round(derived?.propulsion?.yawBrake, 4),
        mainAccel: round(derived?.propulsion?.mainAccel, 3),
      },
      realPathProof: host.proof(),
    };
  } finally {
    host.dispose();
  }
}

async function runFlight(options) {
  const rows = [];
  for (const hullId of options.hulls) {
    for (const plan of profilePlan(hullId)) {
      rows.push(await measureFlightCell(hullId, plan, options.seed));
    }
  }
  return {
    bench: 'ship-triad-flight',
    seed: options.seed,
    dt: SIM_DT,
    hulls: options.hulls,
    rows,
  };
}

function hostState(lane) {
  return lane.state || lane.runtime?.state || null;
}

function playerEntity(state) {
  return state?.entities?.get(state.playerId) || null;
}

function waveOf(state) {
  return Number(state?.run?.wave ?? state?.swarm?.wave ?? 0) || 0;
}

function activeHostiles(state) {
  let count = 0;
  for (const entity of state.entities.values()) {
    if (!entity || entity.alive === false || entity.type !== 'ship') continue;
    if (entity.id === state.playerId) continue;
    if ((entity.team ?? 1) === 0) continue;
    count += 1;
  }
  return count;
}

function nearestHostile(state) {
  const player = playerEntity(state);
  if (!player) return null;
  let best = null;
  let bestD = Infinity;
  for (const entity of state.entities.values()) {
    if (!entity || entity.alive === false || entity.type !== 'ship') continue;
    if (entity.id === state.playerId || (entity.team ?? 1) === 0) continue;
    const d = Math.hypot(entity.pos.x - player.pos.x, entity.pos.z - player.pos.z);
    if (d < bestD) { bestD = d; best = entity; }
  }
  return best;
}

function writeFightInput(state) {
  const input = state.input;
  const player = playerEntity(state);
  const target = nearestHostile(state);
  input.moveX = 0;
  input.moveZ = 1;
  input.turnIntent = 0;
  input.boost = false;
  input.brake = false;
  input.fire = !!target;
  if (!input.actions) input.actions = {};
  input.actions.brake = false;
  input.actions.autopursuit = false;
  if (player && target) {
    const aim = Math.atan2(target.pos.x - player.pos.x, target.pos.z - player.pos.z);
    const err = wrapAngle(aim - (player.rot || 0));
    input.turnIntent = Math.max(-1, Math.min(1, err / 0.28));
  }
}

async function runFightCell(hullId, options) {
  const lane = createSimHost();
  const out = { hullId, profile: 'swarm', roundsWanted: options.rounds, damageTaken: 0, clearTimesS: {}, endWave: 0, endReason: 'step cap', death: false };
  try {
    const ready = await lane.init({ profile: 'production', seed: options.seed, scenarioContract });
    out.dashes = 0;
    out.damageDealt = 0;
    out.damageDealtBy = {};
    out.inputDebug = {
      shiftKeydowns: 0,
      shiftKeyups: 0,
      wantDashSamples: 0,
      inputBoostSamples: 0,
      flagBoostSamples: 0,
      closestWantDash: null,
      firstWantDash: null,
      nearestApproach: null,
      controlScheme: null,
    };
    lane.host.bus?.on('ship:dash', (payload) => {
      const live = lane.host.state;
      if (live && payload?.shipId === live.playerId) out.dashes += 1;
    });
    lane.host.bus?.on('combat:damage', (payload) => {
      const live = lane.host.state;
      if (!live) return;
      const amount = (Number(payload.shieldDamage) || 0) + (Number(payload.armorDamage) || 0) + (Number(payload.hullDamage) || 0);
      if (payload?.targetId === live.playerId) {
        out.damageTaken += amount;
        return;
      }
      if (!(amount > 0)) return;
      const causedByPlayer = payload?.attackerId === live.playerId || payload?.impactorId === live.playerId;
      if (!causedByPlayer) return;
      out.damageDealt += amount;
      const key = payload.weaponId || (typeof payload.origin === 'string' ? payload.origin : null) || payload.type || 'unknown';
      out.damageDealtBy[key] = round((out.damageDealtBy[key] || 0) + amount, 3);
    });
    const ring = createSimCommandRing();
    let ackEnd = ready?.initRebuild?.end || 0;
    let tick = 0;
    const send = async (n, ...commands) => {
      for (const command of commands) pushLaneCommand(ring, command);
      const reply = await lane.tick({ tick: ++tick, steps: n, ackEnd, commands: ring.drain() });
      ackEnd = (reply?.journal?.end) ?? (reply?.rebuild?.end) ?? ackEnd;
      return reply;
    };
    const bootBus = createBus();
    let opts = null;
    bootBus.on('game:new', (payload) => { opts = structuredClone(payload); });
    const shipDef = SHIPS.find((ship) => ship.id === hullId);
    const slots = buildSlotList(shipDef);
    const weaponSlot = slots.findIndex((slot) => slot.type === 'weapon');
    const setup = crucibleHullSetupFor({ hullId, seed: options.seed, arenaId: options.arena || CRUCIBLE_ARENA_ID, ruleset: SWARM_RULESET,
      loadout: weaponSlot >= 0 ? [{ slotIndex: weaponSlot, defId: CRUCIBLE_OPENING_GUN }] : [] });
    if (!setup.ok || !requestCrucibleRun(bootBus, setup, SWARM_RULESET)) throw new Error('swarm setup refused');
    const boot = await send(0, { kind: 'mode', mode: 'loading' }, { kind: 'rpc', id: 'triad-boot', op: 'newGameBoot', args: { opts } });
    const ack = boot?.rpcAcks?.find((row) => row.id === 'triad-boot');
    if (!ack?.result?.ok) throw new Error('boot refused: ' + JSON.stringify(ack).slice(0, 300));
    const state = lane.host.state;
    if (state.settings?.gameplay) state.settings.gameplay.controlScheme = 'pilot';
    out.inputDebug.controlScheme = state.settings?.gameplay?.controlScheme || null;
    await send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
    await send(1, { kind: 'mode', mode: 'flight' });
    for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await send(1); }
    for (let i = 0; i < 240 && state.run && state.run.phase !== 'active'; i++) await send(4);

    const key = (type, code) => ({
      kind: 'domEvent',
      d: {
        type,
        code,
        key: code.replace(/^Key|^Digit/, '').toLowerCase(),
        pressed: type === 'keydown',
        repeat: false,
      },
    });
    const player = () => state.entities.get(state.playerId);
    const aim = () => {
      const p0 = player(); let best = null; let bestD = Infinity;
      for (const e of state.entityList || state.entities.values()) {
        if (!e || e.alive === false || e.type !== 'ship' || e.id === state.playerId || !e.pos || !p0?.pos || e.team === p0.team) continue;
        const d = (e.pos.x - p0.pos.x) ** 2 + (e.pos.z - p0.pos.z) ** 2;
        if (d < bestD) { bestD = d; best = e; }
      }
      const p = best ? best.pos : p0?.pos || { x: 0, z: 0 };
      return { kind: 'domEvent', d: { type: 'cursorProjection', x: p.x, z: p.z } };
    };
    await send(0, key('keydown', 'KeyW'), { kind: 'domEvent', d: { type: 'mousedown', button: 0 } });
    let lastWave = 0; let startSim = state.simTime; let heldTurn = null; let dashHeld = false;
    for (let i = 0; i < options.steps; i += FIGHT_STEP_BATCH) {
      const commands = [aim()];
      if (state.run?.phase === 'draft') {
        commands.push({ kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
      }
      const p = player();
      if (!p) break;
      const target = nearestHostile(state);
      let turn = null;
      let wantDash = false;
      if (target && p.pos && target.pos) {
        // A simple competent pilot: hold throttle and orbit the nearest hostile while the cursor
        // aims the gun. The Mule instead points its bow at close prey and spends its long-cooldown
        // dash as a ram — that is the juggernaut verb this power comparison is supposed to measure.
        const dx = target.pos.x - p.pos.x;
        const dz = target.pos.z - p.pos.z;
        const dist = Math.hypot(dx, dz);
        const bearing = Math.atan2(dz, dx);
        const noseErr = wrapAngle(bearing - (p.rot || 0));
        const rammingHull = hullId === 'ship_mule';
        if (rammingHull && (!out.inputDebug.nearestApproach || dist < out.inputDebug.nearestApproach.dist)) {
          out.inputDebug.nearestApproach = {
            simTime: round(state.simTime, 3),
            dist: round(dist, 2),
            noseErrDeg: round(noseErr * 180 / Math.PI, 2),
            targetId: target.id,
            playerRotDeg: round((p.rot || 0) * 180 / Math.PI, 2),
            inputBoost: state.input?.boost === true,
          };
        }
        const dashReady = !(p.boost?.dashCdT > 0)
          && (p.boost?.energy || 0) >= (p.boost?.dashCost || 0);
        const steerBearing = rammingHull && dashReady && dist < 260 ? bearing : bearing + Math.PI / 2;
        const err = wrapAngle(steerBearing - (p.rot || 0));
        if (Math.abs(err) > 0.12) turn = err > 0 ? 'KeyD' : 'KeyA';
        wantDash = rammingHull
          && dist < 170
          && Math.abs(noseErr) < 0.32
          && dashReady;
        if (rammingHull && dist < 190) {
          const nearest = {
            simTime: round(state.simTime, 3),
            dist: round(dist, 2),
            noseErrDeg: round(noseErr * 180 / Math.PI, 2),
            energy: round(p.boost?.energy, 2),
            dashCost: round(p.boost?.dashCost, 2),
            dashCdT: round(p.boost?.dashCdT, 3),
            inputBoost: state.input?.boost === true,
            flagBoost: p.flags?.boosting === true,
            wantDash,
          };
          if (!out.inputDebug.closestWantDash || nearest.dist < out.inputDebug.closestWantDash.dist) {
            out.inputDebug.closestWantDash = nearest;
          }
          if (wantDash) {
            out.inputDebug.wantDashSamples += 1;
            if (!out.inputDebug.firstWantDash) out.inputDebug.firstWantDash = nearest;
          }
        }
      }
      if (state.input?.boost === true) out.inputDebug.inputBoostSamples += 1;
      if (p.flags?.boosting === true) out.inputDebug.flagBoostSamples += 1;
      if (wantDash && !dashHeld) {
        commands.push(key('keydown', 'ShiftLeft'));
        out.inputDebug.shiftKeydowns += 1;
        dashHeld = true;
      } else if (dashHeld && ((p.boost?.dashCdT || 0) > 0 || !wantDash)) {
        commands.push(key('keyup', 'ShiftLeft'));
        out.inputDebug.shiftKeyups += 1;
        dashHeld = false;
      }
      if (turn !== heldTurn) {
        if (heldTurn) commands.push(key('keyup', heldTurn));
        if (turn) commands.push(key('keydown', turn));
        heldTurn = turn;
      }
      if (!options.mortal) {
        const derived = p.data?.derived;
        if (derived) {
          if ((p.hull || 0) < derived.hullMax * 0.35) p.hull = derived.hullMax;
          if ((p.shield || 0) < derived.shieldMax * 0.15) p.shield = derived.shieldMax;
        }
      }
      if (p.alive === false) { out.death = true; out.endReason = `died in round ${lastWave}`; break; }
      await send(Math.min(FIGHT_STEP_BATCH, options.steps - i), ...commands);
      const wave = waveOf(state);
      if (wave !== lastWave) {
        if (lastWave >= 1) out.clearTimesS[String(lastWave)] = round(state.simTime - startSim, 3);
        lastWave = wave;
        if (wave > options.rounds) { out.endReason = `round ${options.rounds} cleared`; break; }
      }
    }
    out.endWave = lastWave;
    out.damageTaken = round(out.damageTaken, 3);
    out.damageDealt = round(out.damageDealt, 3);
    out.simSeconds = round(state.simTime - startSim, 3);
    const finalPlayer = player();
    out.finalBoost = finalPlayer?.boost ? {
      energy: round(finalPlayer.boost.energy, 3),
      max: round(finalPlayer.boost.max, 3),
      dashCost: round(finalPlayer.boost.dashCost, 3),
      dashCd: round(finalPlayer.boost.dashCd, 3),
      dashCdT: round(finalPlayer.boost.dashCdT, 3),
    } : null;
    out.finalInputBoost = state.input?.boost === true;
    return out;
  } finally {
    if (typeof lane.shutdown === 'function') lane.shutdown();
    else if (typeof lane.dispose === 'function') lane.dispose();
  }
}

async function runFight(options) {
  const rows = [];
  for (const hullId of options.hulls) rows.push(await runFightCell(hullId, options));
  return {
    bench: 'ship-triad-swarm-fight',
    seed: options.seed,
    arena: options.arena,
    rounds: options.rounds,
    mortal: options.mortal,
    rows,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = options.mode === 'fight' ? await runFight(options) : await runFlight(options);
  const json = JSON.stringify(result, null, 2);
  if (options.out) {
    mkdirSync(dirname(options.out), { recursive: true });
    writeFileSync(options.out, json + '\n');
  }
  console.log(json);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error && error.stack || error);
    process.exit(1);
  });
}

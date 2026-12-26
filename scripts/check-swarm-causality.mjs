#!/usr/bin/env node
// SWARM-TRUTH-1 — headless production Rapier causality check on Foundry (helios_core).
// Runs three deterministic scenarios on the real authoritative runtime:
//   1. passive           — no player input
//   2. cruise_nofire     — steady ~141 WU/s non-boost cruise, zero shots, zero powers
//   3. spark_then_cruise — player starts one deliberate chain, then cruises with no input
//
// CLI: node scripts/check-swarm-causality.mjs [--waves=1,2,3,4,5,6] [--seconds=25] [--json]
import { pathToFileURL } from 'node:url';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { getNodeSystemFactoryTable } from '../src/runtime/nodeSystemFactoryTable.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { stuntGrammar } from '../src/systems/stuntGrammar.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import {
  SURVIVAL_ARENA_INTRO_TICKS,
  SURVIVAL_WAVE_INTRO_TICKS,
} from '../src/systems/survivalRun.js';
import { isPlayerCreditedKill } from '../src/combat/impulseKernel.js';

const DT = 1 / 60;
export const DEFAULT_SEED = 4242;
export const DEFAULT_ARENA = 'helios_core';
export const DEFAULT_HULL = 'ship_hornet';

function freshInputActions() {
  return {
    brake: false,
    boost: false,
    fire: false,
    secondary: false,
    autopursuit: false,
    tetherFire: false,
    tetherCut: false,
    tetherReel: false,
    chargeThrow: false,
    chargeDetonate: false,
    deployWell: false,
    deployRepulsor: false,
    toggleClearingCone: false,
  };
}

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

async function bootSwarmRuntime({ seed = DEFAULT_SEED, arenaId = DEFAULT_ARENA, hullId = DEFAULT_HULL, startWave = 1 } = {}) {
  const table = getNodeSystemFactoryTable({ tacticalAI: true });
  if (!table.get('stuntGrammar')) table.set('stuntGrammar', stuntGrammar);
  const runtime = createAuthoritativeRuntime({
    profileId: 'production',
    nodeSafeOnly: true,
    seed,
    systemLookup: table,
    slots: {
      aiSlot: table.get('aiSlot'),
      flightSlot: table.get('flightSlot'),
      aiBackend: 'sg06-tactical',
    },
  });
  const state = runtime.state;
  const bus = runtime.bus;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.aiBackend = 'sg06-tactical';

  // Keep synthetic controls authoritative in Node (input system reads DOM/keyboard otherwise).
  const inputSys = runtime.getSystem('input');
  if (inputSys && typeof inputSys.update === 'function') {
    inputSys.update = () => {};
  }
  state.input.actions = freshInputActions();
  state.input.axes = { moveX: 0, moveY: 0, strafe: 0, thrust: 0, turn: 0 };
  state.input.moveX = 0;
  state.input.moveZ = 0;
  state.input.turnIntent = 0;
  state.input.turnIntentFromAim = true;
  state.input.fire = false;
  state.input.boost = false;
  state.input.brake = false;
  state.input.aimAngle = 0;
  state.input.aimWorld = { x: 200, z: 0 };

  const player = runtime.spawn(makeShipEntitySpec(hullId, {
    isPlayer: true,
    player: state.player,
    pos: { x: 0, z: 0 },
    fittings: ['wpn_concussion_cannon_m', 'wpn_pulse_laser_s'],
    factionId: 'faction_free',
  }));
  state.playerId = player.id;
  // Seed a couple of impulse charges in cargo so spark_then_cruise can deploy one legitimately.
  if (state.player && state.player.cargo) {
    state.player.cargo.items = state.player.cargo.items || {};
    state.player.cargo.items.cmdty_impulse_charge = 4;
  }

  const physics = runtime.getSystem('physics');
  const ready = await physics.prepareBackend(state, { reset: true });
  if (ready !== true) throw new Error('Rapier backend failed to initialize');

  // Begin Swarm run on Foundry and advance through arena/wave intro to active flight.
  bus.emit('run:beginRequested', {
    kind: 'survival',
    ruleset: SWARM_RULESET,
    seed,
    arenaId,
    startWave,
  });
  bus.emit('run:loadoutReady', {});
  const introTicks = SURVIVAL_ARENA_INTRO_TICKS + SURVIVAL_WAVE_INTRO_TICKS + 15;
  for (let i = 0; i < introTicks; i++) {
    if (state.run && state.run.phase === 'draft') {
      bus.emit('run:draftResolved', {});
    }
    if (state.run && state.run.phase === 'wave_intro') {
      bus.emit('run:waveIntroComplete', {});
    }
    runtime.step(DT);
    if (state.run && state.run.phase === 'active') break;
  }
  if (!state.run || state.run.phase !== 'active') {
    throw new Error(`Swarm run failed to reach active phase (phase=${state.run && state.run.phase})`);
  }
  return { runtime, state, bus, player };
}

function nearestCohortEnemy(state, player) {
  let best = null;
  let bestD2 = Infinity;
  for (const e of state.entityList || []) {
    if (!e || e.alive === false || e.id === player.id || !e.pos) continue;
    if (e.type !== 'ship' && e.type !== 'drone') continue;
    if (e.data?.runCohort !== 'survival') continue;
    const dx = e.pos.x - player.pos.x;
    const dz = e.pos.z - player.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) { bestD2 = d2; best = e; }
  }
  return best;
}

function steerTowardWorldDir(state, player, wx, wz, throttle = 1) {
  const mag = Math.hypot(wx, wz);
  const dx = mag > 1e-4 ? wx / mag : Math.cos(player.rot || 0);
  const dz = mag > 1e-4 ? wz / mag : Math.sin(player.rot || 0);
  const desiredAng = Math.atan2(dz, dx);
  const rot = Number(player.rot) || 0;
  const cf = Math.cos(rot);
  const sf = Math.sin(rot);
  const localForward = dx * cf + dz * sf;
  const localStrafe = dx * -sf + dz * cf;
  state.input.moveZ = Math.max(-1, Math.min(1, localForward * throttle));
  state.input.moveX = Math.max(-1, Math.min(1, localStrafe * throttle));
  state.input.turnIntent = Math.max(-1, Math.min(1, wrapAngle(desiredAng - rot) / 0.35));
  state.input.turnIntentFromAim = true;
  state.input.aimAngle = desiredAng;
  state.input.aimWorld = {
    x: (Number(player.pos?.x) || 0) + dx * 200,
    z: (Number(player.pos?.z) || 0) + dz * 200,
  };
}

function driveCruiseInput(state, player, _elapsedS, orbitRadius = 210) {
  // Steady non-boost circular cruise around the Foundry room (radius ~210 WU)
  // at natural W-held cruise speed (~141 WU/s on Hornet), zero shots, zero powers.
  const px = Number(player.pos?.x) || 0;
  const pz = Number(player.pos?.z) || 0;
  const r = Math.hypot(px, pz);
  let dirX;
  let dirZ;
  if (r < 40) {
    dirX = 1;
    dirZ = 0;
  } else {
    // Tangent CCW + gentle radial pull toward orbitRadius.
    const rx = px / r;
    const rz = pz / r;
    const tx = -rz;
    const tz = rx;
    const radialErr = Math.max(-1, Math.min(1, (orbitRadius - r) / 140));
    dirX = tx + rx * radialErr * 0.65;
    dirZ = tz + rz * radialErr * 0.65;
  }
  // The room has solid structures on the circle. Lean away from any that are close, as a pilot
  // would, or the ship sits pinned against one and the soak measures a parked ship.
  for (const e of state.entityList || []) {
    if (!e || e.type !== 'station' || !e.collides || !e.pos) continue;
    const ax = px - e.pos.x;
    const az = pz - e.pos.z;
    const d = Math.hypot(ax, az) || 1;
    const near = 1 - (d - (e.radius || 0)) / 90;
    if (near <= 0) continue;
    dirX += (ax / d) * near * 2.5;
    dirZ += (az / d) * near * 2.5;
  }
  steerTowardWorldDir(state, player, dirX, dirZ, 1);
  if (player.flags) player.flags.boosting = false;
  state.input.boost = false;
  state.input.brake = false;
  state.input.fire = false;
  state.input.actions.boost = false;
  state.input.actions.fire = false;
  state.input.actions.secondary = false;
  state.input.actions.deployWell = false;
  state.input.actions.deployRepulsor = false;
}

function clearPlayerInput(state, player) {
  state.input.moveX = 0;
  state.input.moveZ = 0;
  state.input.turnIntent = 0;
  state.input.fire = false;
  state.input.boost = false;
  state.input.brake = false;
  if (state.input.axes) {
    state.input.axes.moveX = 0;
    state.input.axes.moveY = 0;
    state.input.axes.thrust = 0;
  }
  if (player.flags) player.flags.boosting = false;
  for (const key of Object.keys(state.input.actions)) state.input.actions[key] = false;
}

export async function runSwarmCausalityScenario(scenario, opts = {}) {
  const seed = Number.isInteger(opts.seed) ? opts.seed : DEFAULT_SEED;
  const arenaId = opts.arenaId || DEFAULT_ARENA;
  const hullId = opts.hullId || DEFAULT_HULL;
  const startWave = Number.isInteger(opts.startWave) ? opts.startWave : 1;
  const durationS = Number.isFinite(opts.durationS) ? opts.durationS : 25;
  const totalTicks = Math.round(durationS / DT);

  const { runtime, state, bus, player } = await bootSwarmRuntime({
    seed, arenaId, hullId, startWave,
  });

  const metrics = {
    scenario,
    seed,
    arenaId,
    startWave,
    durationS,
    shipDeaths: 0,
    creditedShipDeaths: 0,
    unattributedShipDeaths: 0,
    payingUnattributedShipDeaths: 0,
    broodRemoved: 0,
    broodCreditedKills: 0,
    blasts: { total: 0, light_cookoff: 0, detonator_dart: 0, sympathetic: 0, player_charge: 0, other: 0 },
    chipsDropped: 0,
    dropPickups: 0,
    awards: [],
    earnedXp: 0,
    earnedScrap: 0,
    startLevel: state.run.level || 1,
    finalLevel: state.run.level || 1,
    levelUps: 0,
    chainPeak: 0,
    waveCleared: false,
    waveClearedAtS: null,
    peakSpeedWuS: 0,
    meanCruiseSpeedWuS: 0,
    minBroodSpawnDistWu: Infinity,
    broodPeakAlive: 0,
    broodOverlappingPairs: 0,
    sparkFired: false,
  };

  let lastKillWasAttributed = true;
  const unattributedKillIds = new Set();

  bus.on('entity:killed', (p) => {
    if (!p || p.id === player.id) return;
    const ent = state.entities.get(p.id);
    if (!ent || ent.data?.runCohort !== 'survival') return;
    metrics.shipDeaths += 1;
    const credited = isPlayerCreditedKill(state, p, ent);
    lastKillWasAttributed = credited;
    if (credited) {
      metrics.creditedShipDeaths += 1;
    } else {
      metrics.unattributedShipDeaths += 1;
      unattributedKillIds.add(p.id);
    }
  });

  bus.on('swarm:broodKills', (p) => {
    if (!p) return;
    metrics.broodRemoved += Number(p.removedCount) || 0;
    metrics.broodCreditedKills += Number(p.count) || 0;
  });

  bus.on('charge:detonated', (p) => {
    metrics.blasts.total += 1;
    const trig = p && p.trigger;
    if (trig === 'light_cookoff') metrics.blasts.light_cookoff += 1;
    else if (trig === 'detonator_dart') metrics.blasts.detonator_dart += 1;
    else if (trig === 'sympathetic') metrics.blasts.sympathetic += 1;
    else if (trig === 'manual' || trig === 'slam' || trig === 'proximity' || trig === 'pilot_combo') metrics.blasts.player_charge += 1;
    else metrics.blasts.other += 1;
  });

  bus.on('loot:drop', (p) => {
    if (!p || !Array.isArray(p.items)) return;
    for (const item of p.items) {
      if (item && item.wallet === 'run') {
        metrics.chipsDropped += 1;
        if (!lastKillWasAttributed) metrics.payingUnattributedShipDeaths += 1;
      }
    }
  });

  bus.on('swarm:dropDropped', () => {
    metrics.dropPickups += 1;
  });

  bus.on('run:awardRequested', (p) => {
    if (!p) return;
    const xp = Math.max(0, Number(p.xp) || 0);
    const credits = Math.max(0, Number(p.credits) || 0);
    metrics.awards.push({ reason: p.reason || 'unknown', xp, credits, wave: p.wave });
    if (p.reason === 'kill' && !lastKillWasAttributed && (xp > 0 || credits > 0)) {
      metrics.payingUnattributedShipDeaths += 1;
    }
  });

  bus.on('run:awarded', (p) => {
    if (!p) return;
    metrics.earnedXp += Math.max(0, Number(p.xp) || 0);
    metrics.earnedScrap += Math.max(0, Number(p.credits) || 0);
  });

  bus.on('swarm:chain', (p) => {
    if (p && Number(p.chain) > metrics.chainPeak) metrics.chainPeak = Number(p.chain);
  });

  bus.on('run:waveCleared', (p) => {
    if (p && p.wave === startWave && !metrics.waveCleared) {
      metrics.waveCleared = true;
      metrics.waveClearedAtS = Number((state.simTime - t0).toFixed(2));
    }
  });

  const t0 = state.simTime;
  let speedSum = 0;
  let speedSamples = 0;
  let sparkStage = 0;
  let sparkStartTick = -1;
  let sparkTargetId = null;
  let sparkWellTick = -1;

  try {
    for (let tick = 0; tick < totalTicks; tick++) {
      const elapsedS = tick * DT;
      // Keep the test pilot alive through soak windows without interfering with enemies.
      if (player.alive !== false && player.hull < player.hullMax * 0.5) {
        player.hull = player.hullMax;
        player.shield = player.shieldMax;
      }

      if (scenario === 'passive') {
        clearPlayerInput(state, player);
      } else if (scenario === 'cruise_nofire') {
        driveCruiseInput(state, player, elapsedS, 210);
      } else if (scenario === 'spark_then_cruise') {
        // Wait until enemies approach, then aim and fire starter guns + deploy a Pull well
        // onto the pack to trigger a real player-rooted chain; once the chain scores kills
        // (and after a short follow-through beat), stop firing and cruise with zero shots.
        if (sparkStage === 0 && elapsedS >= 1.5) {
          const target = nearestCohortEnemy(state, player);
          if (target) {
            sparkTargetId = target.id;
            sparkStartTick = tick;
            sparkStage = 1;
          }
        }
        if (sparkStage === 1) {
          let target = state.entities.get(sparkTargetId);
          if (!target || target.alive === false) {
            target = nearestCohortEnemy(state, player);
            sparkTargetId = target ? target.id : null;
          }
          if (target && target.alive !== false) {
            const dx = target.pos.x - player.pos.x;
            const dz = target.pos.z - player.pos.z;
            const dist = Math.hypot(dx, dz) || 1;
            const throttle = dist > 140 ? 0.85 : (dist < 70 ? -0.35 : 0.15);
            steerTowardWorldDir(state, player, dx, dz, throttle);
            state.input.aimAngle = Math.atan2(dz, dx);
            state.input.aimWorld = { x: target.pos.x, z: target.pos.z };
            state.input.fire = dist <= 420;
            state.input.actions.fire = state.input.fire;
            // The Pull well goes down once, when the pack is close enough for it to catch.
            if (sparkWellTick < 0 && dist <= 260) {
              sparkWellTick = tick;
              state.input.actions.deployWell = true;
            } else {
              state.input.actions.deployWell = false;
            }
            metrics.sparkFired = true;
          }
          // Stop firing once player scored >= 2 credited kills (or >= 1 kill with 1.5s elapsed, or a
          // 15 s timeout). FOUNDRY-HALL-1: round one's pack comes in through the level's blast doors
          // 1.2-1.5 km from the start pocket, so closing to gun range takes most of the old 7 s.
          const sparkElapsed = tick - sparkStartTick;
          if (metrics.creditedShipDeaths >= 2 || (metrics.creditedShipDeaths >= 1 && sparkElapsed >= 90) || sparkElapsed >= 900) {
            clearPlayerInput(state, player);
            sparkStage = 2;
          }
        } else if (sparkStage === 2) {
          driveCruiseInput(state, player, elapsedS, 210);
        } else {
          clearPlayerInput(state, player);
        }
      }

      runtime.step(DT);

      const spd = Math.hypot(Number(player.vel && player.vel.x) || 0, Number(player.vel && player.vel.z) || 0);
      if (spd > metrics.peakSpeedWuS) metrics.peakSpeedWuS = spd;
      if (scenario === 'cruise_nofire' && elapsedS >= 2) {
        speedSum += spd;
        speedSamples += 1;
      }

      // Inspect brood spacing on live ticks.
      const brood = state.swarmBrood;
      if (brood && brood.aliveCount > 0) {
        if (brood.aliveCount > metrics.broodPeakAlive) metrics.broodPeakAlive = brood.aliveCount;
        // Sample spawn-tick distance & overlaps right after spawn ticks.
        if (tick % 30 === 0 && brood.px && brood.pz && brood.alive) {
          const liveIdx = [];
          for (let i = 0; i < brood.capacity; i++) {
            if (!brood.alive[i]) continue;
            liveIdx.push(i);
            if (tick <= 5) {
              const d = Math.hypot(brood.px[i] - player.pos.x, brood.pz[i] - player.pos.z);
              if (d < metrics.minBroodSpawnDistWu) metrics.minBroodSpawnDistWu = d;
            }
          }
          if (tick <= 5) {
            let overlaps = 0;
            for (let a = 0; a < liveIdx.length; a++) {
              const ia = liveIdx[a];
              for (let b = a + 1; b < liveIdx.length; b++) {
                const ib = liveIdx[b];
                const d = Math.hypot(brood.px[ia] - brood.px[ib], brood.pz[ia] - brood.pz[ib]);
                if (d < 4) overlaps += 1;
              }
            }
            if (overlaps > metrics.broodOverlappingPairs) metrics.broodOverlappingPairs = overlaps;
          }
        }
      }
    }

    metrics.finalLevel = state.run.level || 1;
    metrics.levelUps = Math.max(0, metrics.finalLevel - metrics.startLevel);
    metrics.meanCruiseSpeedWuS = speedSamples > 0 ? Number((speedSum / speedSamples).toFixed(1)) : 0;
    metrics.peakSpeedWuS = Number(metrics.peakSpeedWuS.toFixed(1));
    if (!Number.isFinite(metrics.minBroodSpawnDistWu)) metrics.minBroodSpawnDistWu = null;
    else metrics.minBroodSpawnDistWu = Number(metrics.minBroodSpawnDistWu.toFixed(1));
  } finally {
    runtime.dispose?.();
  }

  return metrics;
}

export async function runAllSwarmCausalityScenarios(opts = {}) {
  const waves = Array.isArray(opts.waves) && opts.waves.length ? opts.waves : [1];
  const durationS = Number.isFinite(opts.durationS) ? opts.durationS : 25;
  const results = {
    seed: opts.seed || DEFAULT_SEED,
    arenaId: opts.arenaId || DEFAULT_ARENA,
    waves,
    passive: [],
    cruise_nofire: [],
    spark_then_cruise: null,
  };
  for (const w of waves) {
    results.passive.push(await runSwarmCausalityScenario('passive', { ...opts, startWave: w, durationS }));
    results.cruise_nofire.push(await runSwarmCausalityScenario('cruise_nofire', { ...opts, startWave: w, durationS }));
  }
  results.spark_then_cruise = await runSwarmCausalityScenario('spark_then_cruise', {
    ...opts, startWave: 1, durationS: Math.min(durationS, 30),
  });
  return results;
}

function summarizeReport(results) {
  const rows = [];
  for (const r of results.passive) {
    rows.push({
      scenario: `passive:R${r.startWave}`,
      shipDeaths: r.shipDeaths,
      payingUnattr: r.payingUnattributedShipDeaths,
      broodCred: r.broodCreditedKills,
      broodRem: r.broodRemoved,
      blasts: r.blasts.total,
      xp: r.earnedXp,
      scrap: r.earnedScrap,
      lvl: `${r.startLevel}->${r.finalLevel}`,
      cleared: r.waveCleared,
      broodPeak: r.broodPeakAlive,
    });
  }
  for (const r of results.cruise_nofire) {
    rows.push({
      scenario: `cruise_nofire:R${r.startWave}`,
      shipDeaths: r.shipDeaths,
      payingUnattr: r.payingUnattributedShipDeaths,
      broodCred: r.broodCreditedKills,
      broodRem: r.broodRemoved,
      blasts: r.blasts.total,
      xp: r.earnedXp,
      scrap: r.earnedScrap,
      lvl: `${r.startLevel}->${r.finalLevel}`,
      cleared: r.waveCleared,
      broodPeak: r.broodPeakAlive,
      meanSpd: r.meanCruiseSpeedWuS,
    });
  }
  const s = results.spark_then_cruise;
  if (s) {
    rows.push({
      scenario: `spark_then_cruise:R${s.startWave}`,
      shipDeaths: s.shipDeaths,
      credited: s.creditedShipDeaths,
      payingUnattr: s.payingUnattributedShipDeaths,
      broodCred: s.broodCreditedKills,
      blasts: s.blasts.total,
      xp: s.earnedXp,
      scrap: s.earnedScrap,
      chips: s.chipsDropped,
      chainPeak: s.chainPeak,
      lvl: `${s.startLevel}->${s.finalLevel}`,
      cleared: s.waveCleared,
    });
  }
  return rows;
}

function checkContracts(results) {
  const failures = [];
  for (const group of ['passive', 'cruise_nofire']) {
    for (const r of results[group]) {
      const tag = `${group}:R${r.startWave}`;
      if (r.payingUnattributedShipDeaths !== 0) failures.push(`${tag}: payingUnattributedShipDeaths=${r.payingUnattributedShipDeaths}`);
      if (r.earnedXp !== 0) failures.push(`${tag}: earnedXp=${r.earnedXp}`);
      if (r.earnedScrap !== 0) failures.push(`${tag}: earnedScrap=${r.earnedScrap}`);
      if (r.levelUps !== 0) failures.push(`${tag}: levelUps=${r.levelUps}`);
      if (r.startWave === 1 && r.waveCleared) failures.push(`${tag}: R1 self-cleared at ${r.waveClearedAtS}s`);
      if (r.broodCreditedKills !== 0) failures.push(`${tag}: broodCreditedKills=${r.broodCreditedKills}`);
    }
  }
  const s = results.spark_then_cruise;
  if (s) {
    if (s.creditedShipDeaths < 1) failures.push(`spark_then_cruise: creditedShipDeaths=${s.creditedShipDeaths} (expected >= 1)`);
    if (s.earnedXp <= 0) failures.push(`spark_then_cruise: earnedXp=${s.earnedXp} (expected > 0)`);
    if (s.chipsDropped <= 0 && s.earnedScrap <= 0) failures.push(`spark_then_cruise: no Scrap/chips paid`);
  }
  return failures;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const jsonMode = args.includes('--json');
  const wavesArg = args.find((a) => a.startsWith('--waves='));
  const secArg = args.find((a) => a.startsWith('--seconds='));
  const waves = wavesArg
    ? wavesArg.slice('--waves='.length).split(',').map((s) => Number(s)).filter((n) => Number.isInteger(n) && n >= 1)
    : [1, 2, 3, 4, 5, 6];
  const durationS = secArg ? Math.max(5, Number(secArg.slice('--seconds='.length)) || 25) : 20;

  const results = await runAllSwarmCausalityScenarios({ waves, durationS });
  const failures = checkContracts(results);
  if (jsonMode) {
    console.log(JSON.stringify({ results, failures }, null, 2));
  } else {
    console.table(summarizeReport(results));
    if (failures.length) {
      console.error('CAUSALITY FAILURES:\n - ' + failures.join('\n - '));
    } else {
      console.log(`ALL SWARM CAUSALITY CONTRACTS PASSED (waves=${waves.join(',')}, duration=${durationS}s, seed=${results.seed})`);
    }
  }
  process.exit(failures.length ? 1 : 0);
}

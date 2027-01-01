// What a Swarm round's Brood is made of and where it arrives: the families, strains, reserve, debut, Bank and Hive
// share. It plans and places; the bodies are rows in the battle table, which flies, hurts and buries them.
import { mulberry32 } from '../core/rng.js';
import { finite } from '../core/math.js';
import { indexedShipLikeScan, indexedTypeScan } from '../world/livingWorldViews.js';
import { gateBearing } from './waveMaterialization.js';
import { findSwarmArrival, findSwarmDebutArrival, fortifiedArrivalCentre } from './swarmSafety.js';
import { SWARM_COURSE } from '../data/swarmCourse.js';
import { SWARM_MIN_ARRIVAL_WU } from '../data/swarmMode.js';
import { runBossFor } from './survivalCircuit.js';
import { pilotReach } from './foundryHallRuntime.js';
import { planSwarmBank, swarmBankEligible } from './swarmBank.js';
import { BROOD_AGGRESSION, BROOD_FAMILIES } from '../data/broodKinds.js';
import {
  BROOD_COMPOSED_MAX_WAVE, BROOD_DRAG_PER_S, BROOD_PACK_CADENCE_S, BROOD_PACK_SIZE, BROOD_SPAWN_JITTER_WU, BROOD_SPAWN_RING_WU,
  BROOD_SPAWN_ROCK_CLEARANCE, BROOD_SPECIALIST_PACK_MAX, BROOD_CHARGER_RANGE, BROOD_SPITTER_LOB_RANGE,
  BROOD_QUEEN_LOOT_ID, SWARM_BROOD_MAX, SWARM_BROOD_QUEEN_ID, SWARM_BROOD_TENDRIL_ID, TENDRIL_HEAD_LOOT_ID, TENDRIL_SEG_PER_WORM, TENDRIL_SEG_SPACING, swarmBroodDebutFor, swarmBroodPlan,
  swarmBroodSacReserve,
} from '../data/swarmBrood.js';
import { SWARM_BROOD_RESERVE_DELAY_S, foldBroodLatePlan, swarmBroodLateReserve, swarmBroodStrainFor } from '../data/swarmBroodLate.js';
import { foldMachinePlan, swarmMachineReserveCount } from '../data/swarmMachine.js';
import { RECOVER as P_RECOVER, STRIKE as P_STRIKE, WINDUP as P_WINDUP_PHASE, IDLE as P_IDLE } from '../core/battle/battleLayout.js';

/** The saucer flight keeps this many on the glass. */
const SAUCER_POPULATION = SWARM_BROOD_MAX;
const DISC_AHEAD_WU = 280; // the pack's centre, just past the edge of the glass
const DISC_LOST_WU = 430;
const DISC_DIVE_WU_S = 128; // 105 for the disc, and the 23 the flock's own dive came to under the same drag
const DISC_WALL_WU_S = 900;
const SQUAD_MAX = 12;
const BANK_FLANK_WU = 38;
const DT = 1 / 60;
const GATE_RING = Object.freeze(['front', 'ne', 'diagonal_b', 'se', 'rear', 'sw', 'diagonal_a', 'nw']);
const FAMILY = new Map(BROOD_FAMILIES.map((def) => [def.id, def]));
const familyDef = (id) => FAMILY.get(id) || null;

/** Deterministic per-wave stream. Same run seed + wave => same cohort and same flock. */
export function broodStreamSeed(seed, wave) {
  const label = `swarm-brood-v1|w${Math.max(1, Math.trunc(Number(wave) || 1))}`;
  let h = (Number(seed) >>> 0) ^ 0x85ebca6b;
  for (let i = 0; i < label.length; i++) h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
  return (h >>> 0) || 1;
}

/** Nearest rock within `reach` of a point, or null. Never one that a wall shuts off from the pilot. */
function nearestRock(state, at, reach = Infinity) {
  const joined = pilotReach(state);
  let best = null, bestD = reach * reach;
  for (const rock of indexedTypeScan(state, 'asteroids')) {
    if (rock?.type !== 'asteroid' || rock.alive === false || rock.collides === false || !rock.pos) continue;
    const d = (at.x - rock.pos.x) ** 2 + (at.z - rock.pos.z) ** 2;
    if (d < bestD && (!joined || joined(rock.pos))) { best = rock; bestD = d; }
  }
  return best;
}

/** A burrower waits inside the nearest rock. */
function inRock(state, at) {
  const rock = nearestRock(state, at);
  return rock ? { x: rock.pos.x, z: rock.pos.z } : at;
}

/** A turret or sentry plants itself against a rock that is close, never on the far side of a shut wall. */
function besideRock(state, at, radius) {
  const rock = nearestRock(state, at, 120);
  if (!rock) return at;
  const d = Math.hypot(at.x - rock.pos.x, at.z - rock.pos.z) || 1;
  const out = (rock.radius || 10) * 1.05 + radius + 2;
  const seat = { x: rock.pos.x + (at.x - rock.pos.x) / d * out, z: rock.pos.z + (at.z - rock.pos.z) / d * out };
  const joined = pilotReach(state);
  return !joined || joined(seat) ? seat : at;
}

/**
 * @param {object} io
 * @param {Function} io.spawn    (kindId, x, z, member) => ticket; the body is a row from the next battle step
 * @param {Function} io.aim      (ticket, dx, dz) move where its warned attack will land
 * @param {Function} io.steady   (ticket) drop any panic, grief or rush it has picked up
 * @param {Function} io.phase    (ticket) => its phase, P_IDLE while unborn, or -1 once dead
 * @param {Function} io.holdFire (ticket) keep it from starting an attack this step
 * @param {Function} io.pos      (ticket) => {x, z} or null
 * @param {Function} io.chain    (ticket, lead, tie) lead is a ticket or the point {x, z}; tie false only moves it
 * @param {Function} io.kill     (ticket) the body dies now, on the pilot's account
 * @param {Function} io.anger    (x, z)
 * @param {Function} io.live     () => [{alive, pos, radius, vel}] of brood bodies alive or queued
 * @param {Function} io.clear    () drop every brood body, pool and remain with no story told
 * @param {Function} io.cull     (x, z, beyond) drop bodies farther than that, unpaid
 * @param {Function} [io.fortify] () => the fortify guards' arrival points, or null
 * @param {Function} io.state    () => GameState
 * @param {Function} io.emit     (name, payload)
 */
export function createBroodWaves(io) {
  let rng = mulberry32(1);
  let pendingPlan = null, spawnRequested = false, nextSpawnAttemptAt = 0, gateRingCursor = 0;
  let formationSpawns = 0, squads = 0, discWall = 0;
  let discGate = 0, liveWave = 0, hiveMode = false, sacBudget = 0, immediateQuota = Infinity;
  let splitterReserve = 0, motherReserve = 0, machineReserve = 0;
  let reserveFamily = null, reserveBudget = 0, reserveReleaseAt = Infinity, reserveTold = false;
  let strainDef = null, strainLeft = 0, debutPlan = null, debut = null;
  let worm = null, wormDone = false;
  let bank = null, bankPlayed = false, spawnRequestedBankAttempted = false, tendrilMode = false;

  function clear(reason = 'clear') {
    if (reason === 'new_game' || reason === 'run_ended') bankPlayed = false;
    bank = null;
    spawnRequestedBankAttempted = false;
    pendingPlan = debutPlan = debut = strainDef = reserveFamily = null;
    spawnRequested = tendrilMode = hiveMode = reserveTold = false;
    nextSpawnAttemptAt = gateRingCursor = strainLeft = sacBudget = 0;
    splitterReserve = motherReserve = machineReserve = reserveBudget = 0;
    reserveReleaseAt = immediateQuota = Infinity;
    worm = null;
    wormDone = false;
    formationSpawns = squads = discWall = 0;
    io.clear(reason);
  }

  function birth(id, x, z) {
    // Heading and bob draws: the rows roll their own, but the spawn positions after these must not move.
    rng(); rng();
    let kindId = id;
    if (strainLeft > 0 && strainDef?.familyId === id) { kindId = `${id}:${strainDef.id}`; strainLeft -= 1; }
    const def = familyDef(id);
    let member = null;
    if (def?.formation) {
      // A new squad drew its seed and first peel.
      const squad = Math.min(SQUAD_MAX - 1, Math.floor(formationSpawns / Math.max(3, Math.trunc(def.squadSize) || 6)));
      if (squad >= squads) { squads = squad + 1; rng(); rng(); }
      member = formationSpawns++;
    }
    return io.spawn(kindId, x, z, member);
  }

  /** Plan the wave's cohort. Called at run:wavePlanned; spawning happens at wave start. */
  function prepareWave(run, wave) {
    const seed = finite(run && run.seed, 1);
    const w = Math.max(1, Math.trunc(Number(wave) || 1));
    clear('wave_planned');
    rng = mulberry32(broodStreamSeed(seed, w));
    // Late families replace mites. They do not add a second population on top of the plan.
    // The Machine folds last — the second faction spends out of what the late fold left.
    discGate = 0;
    const bossId = runBossFor(run, w)?.id ?? null;
    pendingPlan = run?.telemetry?.saucerFlight
      ? [{ id: 'mite', count: SAUCER_POPULATION }]
      : foldMachinePlan(foldBroodLatePlan(swarmBroodPlan(w, rng, bossId), w, bossId), w, bossId);
    tendrilMode = bossId === SWARM_BROOD_TENDRIL_ID;
    // B4 — the Hive holds a share of its own cohort in the sacs. The reserve is part of
    // the SAME plan total: spawnWave delivers the rest at the wave's open.
    let planned = 0;
    for (const part of pendingPlan) planned += Number.isInteger(part.count) ? part.count : 0;
    sacBudget = swarmBroodSacReserve(planned, run && run.arenaId);
    hiveMode = sacBudget > 0;
    // A fresh tide is deliverable from install: its sacs' first births are due one period out.
    immediateQuota = planned - sacBudget;
    // Plan only the immediate share here. Deferred geometry never consumes the Hive reserve.
    let immediateLeft = immediateQuota;
    pendingPlan = pendingPlan.map(part => {
      const count = Math.min(part.count, immediateLeft);
      immediateLeft -= count;
      return { ...part, count };
    }).filter(part => part.count > 0);
    // A splits-carrying body's death becomes three mites. Two of those bodies are held
    // back from the mite share now, so the split spends the wave's own budget and the
    // total never grows. The hold-back keys on the `splits` flag, not the family id:
    // every splits family the wave fields funds its children the same way.
    splitterReserve = 0;
    for (const part of pendingPlan) {
      const splitDef = familyDef(part.id);
      if (!splitDef || !splitDef.splits || part.count <= 0) continue;
      const miteRow = pendingPlan.find((row) => row.id === 'mite');
      const room = miteRow ? Math.max(0, miteRow.count - 1) : 0;
      const take = Math.min(part.count * 2, room);
      if (miteRow && take > 0) miteRow.count -= take;
      splitterReserve += take;
    }
    pendingPlan = pendingPlan.filter((part) => part.count > 0);
    // The mother's mite tide is the same kind of reserve: bodies held back from the plan,
    // released on her cadence, and dropped when she dies. It is not a Hive sac. The
    // hold-back keys on the `births` flag, not the family id — each births family in the
    // plan funds its tide out of the mite share, per its own authored `birthBudget`.
    motherReserve = 0;
    for (const part of pendingPlan) {
      const birthDef = familyDef(part.id);
      if (!birthDef || !birthDef.births || part.count <= 0) continue;
      const miteRow = pendingPlan.find((row) => row.id === 'mite');
      const room = miteRow ? Math.max(0, miteRow.count - 1) : 0;
      const per = birthDef.birthBudget > 0 ? Math.trunc(birthDef.birthBudget) : 12;
      const take = Math.min(part.count * per, room);
      if (miteRow && take > 0) miteRow.count -= take;
      motherReserve += take;
    }
    pendingPlan = pendingPlan.filter((part) => part.count > 0);
    // The Machine's rebuild budget is the same kind of reserve: bodies held back from the
    // mite share now, minted by repair/assemble channels later, stranded if the builders
    // die first. The hold-back keys on the flags, not the family ids — every repairs or
    // assembles body the wave fields funds its work out of the same law the splitters
    // and mothers keep.
    {
      const want = swarmMachineReserveCount(pendingPlan);
      const miteRow = pendingPlan.find((row) => row.id === 'mite');
      const room = miteRow ? Math.max(0, miteRow.count - 1) : 0;
      machineReserve = Math.min(want, room);
      if (miteRow && machineReserve > 0) {
        miteRow.count -= machineReserve;
        pendingPlan = pendingPlan.filter((part) => part.count > 0);
      }
    }
    // B5 — a late non-Hive wave holds back one small specialist group for a mid-wave
    // drop. The Hive keeps its own sac tide instead (hiveMode), and champion waves are
    // exempt inside the picker — so this never touches the Hive's or a boss's plan.
    // The spend is the same law foldBroodLatePlan uses: out of the mite share, at
    // least one mite left standing, the plan total unchanged.
    reserveFamily = null;
    reserveBudget = 0;
    reserveReleaseAt = Infinity;
    reserveTold = false;
    if (!hiveMode) {
      const pick = swarmBroodLateReserve(w, rng);
      if (pick) {
        const miteRow = pendingPlan.find((part) => part.id === 'mite');
        const room = miteRow ? Math.max(0, miteRow.count - 1) : 0;
        const take = Math.min(pick.count, room);
        if (miteRow && take > 0) {
          miteRow.count -= take;
          pendingPlan = pendingPlan.filter((part) => part.count > 0);
          reserveFamily = pick.familyId;
          reserveBudget = take;
        }
      }
    }
    // B6 — the strain marks a seeded share of the wave's mite row, AFTER every
    // hold-back has spent out of it, so the share counts the fodder that actually
    // fields. The marks ride budgeted bodies: population law untouched.
    {
      const miteRow = pendingPlan.find((part) => part.id === 'mite');
      const pick = swarmBroodStrainFor(w, miteRow ? miteRow.count : 0, rng);
      if (pick) {
        strainDef = pick.strain;
        strainLeft = pick.count;
      }
    }
    // PRI-11b — a course wave whose specialist family first fields owes its debut: ONE
    // member staged alone at spawnWave beside the piece of the room that beats it, the
    // family's remaining share held by this same plan until the member falls or the
    // recipe's ceiling lands. Held bodies are still the plan's own; no family row is
    // touched until the seat is actually proven. The Brood's own set-piece waves keep
    // their authored read, and a mutator or circuit room owns its own — those get the
    // ordinary arrival instead.
    debutPlan = null;
    if (!hiveMode && bossId !== SWARM_BROOD_QUEEN_ID && !tendrilMode
      && !(run && run.arenaMutators && run.arenaMutators.length)
      && !(run && run.telemetry && run.telemetry.circuit)) {
      const recipe = swarmBroodDebutFor(w);
      if (recipe && pendingPlan.some((part) => part.id === recipe.familyId && part.count > 0)) {
        debutPlan = recipe;
      }
    }
    liveWave = w;
  }

  function spawnWave(state) {
    if (!pendingPlan || pendingPlan.length === 0) return 0;
    const now = finite(state?.simTime);
    if (spawnRequested && now < nextSpawnAttemptAt) return 0;
    spawnRequested = true; // the arena owns the initial lesson release; retries cannot bypass it
    const player = state?.entities?.get?.(state.playerId);
    const ax = finite(player?.pos?.x), az = finite(player?.pos?.z);
    const reserved = io.live();
    const minArrivalFloor = (pos) => Math.hypot(pos.x - ax, pos.z - az) >= SWARM_MIN_ARRIVAL_WU;
    const deferred = [];
    let spawned = 0;
    // A paid field is met, not walked past: while the thirty-round course runs, packs arrive on
    // the far side of a standing defence (placement only; the draw order below is unchanged).
    const fortify = io.fortify && liveWave >= 1 && liveWave <= SWARM_COURSE.length ? io.fortify() : null;
    // Admit the whole vignette atomically before the usual gate arrivals. It spends the
    // existing plan and never moves the chosen rock or an already-live brood body.
    if (!bankPlayed && !spawnRequestedBankAttempted) {
      spawnRequestedBankAttempted = true;
      const layout = planSwarmBank(state, state?.run, liveWave, pendingPlan);
      if (layout) {
        const seat = (id, at) => {
          reserved.push({ alive: true, pos: { x: at.x, z: at.z }, radius: familyDef(id).radius, vel: { x: 0, z: 0 } });
          return birth(id, at.x, at.z);
        };
        bank = { first: seat('charger', layout.first), spit: seat('spitter', layout.spitter),
          second: seat('charger', layout.second), phase: 'first', until: now + 8, rockId: layout.rockId,
          flankX: layout.flankX, flankZ: layout.flankZ };
        pendingPlan.find(part => part.id === 'charger').count -= 2;
        pendingPlan.find(part => part.id === 'spitter').count -= 1;
        bankPlayed = true;
        spawned += 3;
      }
    }
    if (debutPlan) {
      const recipe = debutPlan;
      debutPlan = null;
      const def = familyDef(recipe.familyId);
      const row = pendingPlan.find((part) => part.id === recipe.familyId);
      if (def && row && row.count > 0) {
        const seat = findSwarmDebutArrival(state, recipe.needs, def.radius);
        if (seat) {
          const body = birth(recipe.familyId, seat.x, seat.z);
          reserved.push({ alive: true, pos: { x: seat.x, z: seat.z }, radius: def.radius, vel: { x: 0, z: 0 } });
          debut = { familyId: recipe.familyId, body, held: row.count - 1,
            until: now + Math.max(1, finite(recipe.ceilingS, 8)) };
          spawned += 1;
          pendingPlan = pendingPlan.filter((part) => part.id !== recipe.familyId);
        }
      }
    }
    const disc = state.run?.telemetry?.saucerFlight;
    const stagedPacks = !disc && liveWave <= BROOD_COMPOSED_MAX_WAVE && sacBudget <= 0;
    for (const part of pendingPlan) {
      const def = familyDef(part.id);
      if (!def) continue;
      if (!(part.count > 0)) continue;
      let batch = part.count;
      if (stagedPacks) {
        if (part.id === 'mite') {
          batch = Math.min(part.count, BROOD_PACK_SIZE);
        } else {
          batch = Math.min(part.count, BROOD_SPECIALIST_PACK_MAX);
        }
      }
      let owed = part.count - batch;
      const rad = def.radius;
      const gateChunk = disc || stagedPacks ? batch : Math.max(1, Math.ceil(batch / GATE_RING.length));
      const jitter = disc ? 55 : stagedPacks ? BROOD_SPAWN_JITTER_WU : 22;
      let cx = ax, cz = az, useMeet = false, gate = null;
      for (let i = 0; i < batch; i++) {
        if (i % gateChunk === 0) {
          gate = GATE_RING[(disc ? discGate : gateRingCursor) % GATE_RING.length];
          const bearing = gateBearing(gate);
          const meet = fortify ? fortifiedArrivalCentre(fortify, gateRingCursor) : null;
          gateRingCursor++;
          useMeet = !!meet;
          cx = meet ? meet.x : ax + bearing.x * BROOD_SPAWN_RING_WU;
          cz = meet ? meet.z : az + bearing.z * BROOD_SPAWN_RING_WU;
          if (disc) {
            const dvx = finite(player?.vel?.x), dvz = finite(player?.vel?.z), dv = Math.hypot(dvx, dvz);
            cx = ax + (dv > 1 ? dvx / dv : bearing.x) * DISC_AHEAD_WU;
            cz = az + (dv > 1 ? dvz / dv : bearing.z) * DISC_AHEAD_WU;
          }
        }
        // `ingress`: in the Foundry's closed hall the brood comes in through the blast doors too.
        const arrivalOpts = useMeet
          ? { clearance: BROOD_SPAWN_ROCK_CLEARANCE, reserved, ingress: true, gate }
          : { clearance: BROOD_SPAWN_ROCK_CLEARANCE, reserved, require: minArrivalFloor, ingress: !disc, gate };
        const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * jitter;
        const open = findSwarmArrival(state, { x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r },
          rad, arrivalOpts);
        if (!open) { owed++; continue; }
        const at = def.burrows ? inRock(state, open) : def.rooted ? besideRock(state, open, rad) : open;
        birth(part.id, at.x, at.z);
        reserved.push({ alive: true, pos: { x: open.x, z: open.z }, radius: rad, vel: { x: 0, z: 0 } });
        spawned++;
      }
      if (owed > 0) deferred.push({ ...part, count: owed });
    }
    pendingPlan = deferred.length ? deferred : null;
    nextSpawnAttemptAt = now + (stagedPacks && spawned > 0 ? BROOD_PACK_CADENCE_S : 0.5);
    // B5 — the reserve drops on the wave's own clock: the first landed body starts the
    // timer, so a held-back group always lands mid-wave rather than at the open. A
    // fully blocked attempt defers the plan without starting it; the deferred retry
    // that lands the first body starts it then.
    if (spawned > 0 && reserveBudget > 0 && !Number.isFinite(reserveReleaseAt)) {
      reserveReleaseAt = now + SWARM_BROOD_RESERVE_DELAY_S;
    }
    return spawned;
  }

  /**
   * PRI-11b — the debut's release: the member fell or its ceiling landed, so the family's
   * held share rejoins the pending plan and is owed to the SAME wave's ordinary arrival —
   * population law untouched. The retry gate in step admits it on this same tick.
   */

  function endDebut(state) {
    const owed = debut;
    debut = null;
    if (owed && owed.held > 0) {
      const row = { id: owed.familyId, count: owed.held };
      pendingPlan = Array.isArray(pendingPlan) ? pendingPlan.concat(row) : [row];
      nextSpawnAttemptAt = Math.min(nextSpawnAttemptAt, finite(state && state.simTime));
    }
  }

  /** The late reserve: one gate clump mid-wave, paid for out of the mite share. */
  function releaseReserve(state) {
    const def = familyDef(reserveFamily);
    if (reserveBudget <= 0 || !def) return;
    const player = state?.entities?.get?.(state.playerId);
    const ax = finite(player?.pos?.x), az = finite(player?.pos?.z);
    const gate = GATE_RING[Math.floor(rng() * GATE_RING.length)];
    const bearing = gateBearing(gate);
    const cx = ax + bearing.x * BROOD_SPAWN_RING_WU, cz = az + bearing.z * BROOD_SPAWN_RING_WU;
    const reserved = io.live();
    const arrivalOpts = { clearance: BROOD_SPAWN_ROCK_CLEARANCE, reserved, ingress: true, gate,
      require: (pos) => Math.hypot(pos.x - ax, pos.z - az) >= SWARM_MIN_ARRIVAL_WU };
    let born = 0, first = null;
    while (reserveBudget > 0) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * BROOD_SPAWN_JITTER_WU;
      const open = findSwarmArrival(state, { x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r }, def.radius, arrivalOpts);
      if (!open) break;
      const at = def.burrows ? inRock(state, open) : open;
      birth(reserveFamily, at.x, at.z);
      reserved.push({ alive: true, pos: { x: open.x, z: open.z }, radius: def.radius, vel: { x: 0, z: 0 } });
      first ||= { x: at.x, z: at.z };
      reserveBudget -= 1;
      born += 1;
    }
    if (!born) return;
    if (!reserveTold) {
      reserveTold = true;
      io.emit('swarm:broodTelegraph', { familyId: def.id, bark: def.telegraph?.bark, line: def.telegraph?.line, cue: def.telegraph?.cue, pos: first });
    }
    io.emit('swarm:broodReserve', { familyId: reserveFamily, count: born, wave: liveWave, pos: first });
  }

  /** The Bank: charger, then spitter, then charger, so the pilot learns the shot off the stone. */
  function stepBank(state) {
    if (!bank) return;
    if (finite(state.simTime) >= bank.until) { bank = null; return; }
    const attacking = (p) => p === P_STRIKE || p === P_RECOVER;
    let first = io.phase(bank.first), spit = io.phase(bank.spit), second = io.phase(bank.second);
    if (bank.phase === 'first' && (first < 0 || attacking(first))) bank.phase = 'spit';
    if (bank.phase === 'spit' && (spit < 0 || spit === P_WINDUP_PHASE)) {
      // The staged lob lands beside the pilot, leaving the stone's side open.
      io.aim(bank.spit, bank.flankX * BANK_FLANK_WU, bank.flankZ * BANK_FLANK_WU);
      bank.phase = 'second';
    }
    if (bank.phase === 'second' && (second < 0 || second === P_WINDUP_PHASE)) { bank = null; return; }
    const next = bank.phase === 'first' ? bank.first : bank.phase === 'spit' ? bank.spit : bank.second;
    const player = state.entities?.get?.(state.playerId);
    const reach = (bank.phase === 'spit' ? BROOD_SPITTER_LOB_RANGE : BROOD_CHARGER_RANGE) + 40;
    const at = io.pos(next);
    if (at && player?.pos && io.phase(next) === P_IDLE && Math.hypot(at.x - player.pos.x, at.z - player.pos.z) > reach) { bank = null; return; }
    for (const body of [bank.first, bank.spit, bank.second]) {
      io.steady(body);
      const turn = body === next && (bank.phase !== 'second' || first !== P_WINDUP_PHASE);
      if (!turn && io.phase(body) === P_IDLE) io.holdFire(body);
    }
  }

  /** The Tendril: a chain of links behind the champion's hull, gone when the head is. */
  function stepWorm(state) {
    if (!tendrilMode || wormDone) return;
    let head = null;
    for (const e of indexedShipLikeScan(state)) {
      if (e?.alive !== false && e?.data?.lootTableId === TENDRIL_HEAD_LOOT_ID) { head = e; break; }
    }
    if (!head) {
      if (!worm) return;
      for (const link of worm.links) io.kill(link);
      wormDone = true;
      return;
    }
    const player = state.entities?.get?.(state.playerId);
    let dx = head.vel?.x || 0, dz = head.vel?.z || 0;
    if (Math.hypot(dx, dz) <= 1) { dx = (player?.pos?.x || 0) - head.pos.x; dz = (player?.pos?.z || 0) - head.pos.z; }
    const d = Math.hypot(dx, dz) || 1;
    if (!worm) {
      worm = { links: [], tied: false };
      for (let i = 1; i <= TENDRIL_SEG_PER_WORM; i++) {
        worm.links.push(io.spawn('tendril', head.pos.x - dx / d * TENDRIL_SEG_SPACING * i, head.pos.z - dz / d * TENDRIL_SEG_SPACING * i));
      }
      return;
    }
    // Links can be tied only once born; after that only the first still needs telling where the head is.
    if (!worm.tied) {
      if (!worm.links.every((link) => io.pos(link))) return;
      for (let i = 1; i < worm.links.length; i++) io.chain(worm.links[i], worm.links[i - 1]);
    }
    io.chain(worm.links[0], { x: head.pos.x, z: head.pos.z }, !worm.tied);
    worm.tied = true;
  }

  /** One fixed step of the room: who is still owed, and when they come. */
  function step(state) {
    const now = finite(state.simTime);
    if (debut && (io.phase(debut.body) < 0 || now >= debut.until)) endDebut(state);
    const player = state.entities?.get?.(state.playerId);
    const disc = state.run?.telemetry?.saucerFlight === true;
    const leaving = disc && state.run.telemetry.discharge === true;
    if (disc && player?.pos) {
      // What the disc leaves behind is gone, and a pack cut in half brings the next one in. On departure the
      // field goes out as a wall and every body it crosses bursts.
      if (leaving) discWall += DISC_WALL_WU_S * DT;
      const alive = io.disc(player.pos.x, player.pos.z, DISC_DIVE_WU_S, BROOD_DRAG_PER_S * DT,
        leaving ? discWall : 0, !leaving && spawnRequested ? DISC_LOST_WU : 0);
      if (!leaving && spawnRequested && !pendingPlan && alive < SAUCER_POPULATION / 2) {
        pendingPlan = [{ id: 'mite', count: SAUCER_POPULATION - alive }];
        discGate += 3;
      }
    }
    if (!leaving && spawnRequested && pendingPlan?.length && now >= nextSpawnAttemptAt) spawnWave(state);
    stepBank(state);
    stepWorm(state);
    if (reserveBudget > 0 && now >= reserveReleaseAt) releaseReserve(state);
  }

  return {
    prepareWave,
    spawnWave,
    step,
    clear,
    /** The Queen or the Tendril's head was struck: the flock in reach turns on whoever did it, and the hit receipts (row 24). */
    relayHit({ relayLootId, x, z } = {}) {
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      io.anger(x, z);
      if (relayLootId !== BROOD_QUEEN_LOOT_ID && relayLootId !== TENDRIL_HEAD_LOOT_ID) return;
      const members = io.live().filter((b) => Math.hypot(b.pos.x - x, b.pos.z - z) <= BROOD_AGGRESSION.radius).length;
      if (members) io.emit('swarm:broodAggression', { wave: liveWave, relayLootId, members,
        window: BROOD_AGGRESSION.seconds, pos: { x, z } });
    },
    canPrepareBank: (state) => !bankPlayed && !spawnRequestedBankAttempted && !!pendingPlan
      && swarmBankEligible(state?.run, liveWave, pendingPlan),
    planBank: (state, candidate) => (pendingPlan ? planSwarmBank(state, state?.run, liveWave, pendingPlan, candidate) : null),
    /** What is still to come, for tests and receipts. The held debut share is still owed (row 136). */
    owed: () => ({ pending: debut?.held > 0 ? [...(pendingPlan || []), { id: debut.familyId, count: debut.held }] : pendingPlan,
      reserveBudget, reserveFamily, splitterReserve, motherReserve, machineReserve,
      sacBudget, immediateQuota, tendrilMode, hiveMode, wave: liveWave, spawnRequested }),
  };
}

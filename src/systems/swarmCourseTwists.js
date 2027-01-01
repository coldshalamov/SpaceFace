// C01-05 — the room does the twist: the course round's own mechanic, run through the
// canonical owners rather than dealt as an event card.
//
// G08-02's `swarmTwistFor` answers the twist a wave's course row names. This system arms
// that twist on `run:wavePlanned`, activates it on `run:waveStarted`, ticks it on the
// table clock, and tears it down on wave clear / run end / save load. Each mechanic is a
// small module below; none of them owns another system's state:
//
//   - freight rides, warnings and reversals go through the freightLane owner (its events
//     and its `freight:reverseRequested` request seam);
//   - floor prices go through swarmFloor's `swarm:floorSaleRequested` sale seam;
//   - the purse moves only through `run:spendRequested` / `swarm:bonusChip` receipts;
//   - tethers are created and cut through the combat attachments service;
//   - doctrines steer bodies through setEntityDoctrine — never velocity writes;
//   - arena light is a presentation request on the bus (`swarm:arenaLights`), consumed by
//     render/sectorDimmer — the sim never reaches into the renderer.
//
// Lifecycle mirrors the wave owner: planned (arm, resolve the twist) → started (activate)
// → cleared/ended/loaded (teardown; nothing survives a boundary or a save round-trip).

import { finite } from '../core/math.js';
import { setEntityDoctrine } from '../ai/doctrine.js';
import {
  swarmTwistFor,
  SWARM_RIDER_STILL_TICKS,
  SWARM_RIDER_CARRY_EXIT_SCALE,
  SWARM_LIGHTS_OUT_INTENSITY,
  SWARM_LIGHTS_OUT_RAMP_S,
  SWARM_THEFT_FRACTION,
  SWARM_YARDMASTER_REVERSALS,
  SWARM_EMG_SECONDS,
  SWARM_EMG_PRICE_FACTOR,
  SWARM_RUSH_PERIOD_S,
  SWARM_RUSH_FIRST_S,
  SWARM_QUIET_HOLD_TICKS,
} from '../data/swarmTwists.js';
import { isSwarmRuleset } from './survivalSwarm.js';
import { isRunCombatant } from '../combat/rewardEligibility.js';
import { getCombatKernel } from '../combat/kernel.js';
import { occupantGenerationOf } from '../core/entity.js';
import { SWARM_DROP_DEFS } from '../data/swarmDrops.js';
import { FREIGHT_SPACING_WU, FREIGHT_SPEED_WU_S, FREIGHT_STRING_COUNT } from './freightLane.js';
import { FOUNDRY_FREIGHT_HALF_LENGTH, FOUNDRY_PORTAL_HALF_WIDTH } from '../data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { carriedCryoLock } from '../combat/cryoLock.js';
import { CRYO_ARENA_ID, cryoScoutCrossing, cryoZoneAt } from './cryoDriftArena.js';
import { readCryoWake } from './cryoWeatherRead.js';
import { engageEntityCloak, cloakHidesEntityFrom } from './cloak.js';
import { admitFoundryLateShips } from './foundryLateShips.js';
import { createRoundLedger } from './swarmRoundLedger.js';
import { swarmCourseFor, swarmCourseWords, swarmRoundSheet } from '../data/swarmCourse.js';
import { swarmRoundBudget } from '../data/swarmCourseCast.js';
import { claimLightKills } from '../combat/rewardEligibility.js';
import { isSwarmIronMawFight } from '../combat/capitalBossGeometry.js';
import { swarmKillClass, swarmLightKillClass } from './survivalRewards.js';

function simTimeOf(state) {
  return Number.isFinite(state && state.simTime)
    ? state.simTime
    : Math.max(0, Number(state && state.tick) || 0) / 60;
}

function liveSwarmRun(state) {
  const run = state && state.run;
  return run && run.kind === 'survival' && isSwarmRuleset(run.ruleset) ? run : null;
}

function entityAt(state, id) {
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  const e = state.entities.get(id) || null;
  return e && e.alive !== false ? e : null;
}

/** A rider is never held longer than its timetable plus this. */
const RIDE_OVERDUE_S = 5;

/**
 * Round 12 — Delivery. Three Reavers ride the freight string seated on its containers:
 * the wave owner spawns them at member positions on `freight:departed` and receipts
 * `swarm:freightRiders`, and this module pins each stamped rider to its box while the
 * `swarmFreightRider` ride stamp holds (the module is the single writer of a riding
 * body's seat). At the lane midpoint each rider steps off and fights. Cut a container
 * loose before the midpoint and it carries its rider away ballistically — the rider
 * only hops off to fight if the box stalls mid-room, and is routed if it sails out.
 *
 * Round 27 — Tailgate uses the same seat law with `keepRiding`: the heavy stays on its
 * box for the whole pass and only steps off when the string ends (or the box stalls), so
 * it can only be hit from the lane.
 */
function createDeliveryModule(host, { keepRiding = false } = {}) {
  const riders = new Map(); // Wave-local seat records retain both occupants, even when IDs are reused.
  let carried = 0;
  let lane = null; // { x0, z0, x1, z1, dir }
  const arena = !keepRiding && host.state.run?.arenaId === CRYO_ARENA_ID
    ? host.ctx.registry?.get?.('survivalArena') : null;
  // References stay in this wave's twist. A released box is not a portable
  // weather source, and a recycled id must never inherit a delivery.
  const freight = new Map();
  const chilled = new Map();

  function release(riderId, rec, reason) {
    if (!rec || rec.released) return;
    rec.released = true;
    const state = host.state;
    const rider = entityAt(state, riderId);
    if (rider !== rec.rider || occupantGenerationOf(rider) !== rec.riderLife) return;
    rider.data.swarmFreightRider = null;
    rider.data.transitCritical = false;
    if (reason === 'carried') {
      if (rec.pilotCut) host.fact('ridersCarried', ++carried);
      // Cut loose and hauled out of the room — the wave counts the rider as routed:
      // it flees rather than holding the round open from outside the fight.
      rider.data.ai = rider.data.ai || {};
      rider.data.ai.forceFlee = true;
      rider.data.ai.swarmPanicked = true;
      setEntityDoctrine(rider, { activity: { kind: 'flee', reason: 'swarm_delivery_carried' } });
    } else {
      setEntityDoctrine(rider, {
        activity: { kind: 'attack_run', reason: 'survival_pursuit',
          targetId: state && state.playerId != null ? state.playerId : null, anchor: null },
        roe: 'weapons_free',
      });
    }
  }

  return {
    onFreightDeparted(payload) {
      if (payload?.wave !== host.wave || keepRiding) return;
      if (payload.members?.length) host.turn();
      if (!arena) return;
      for (const seat of payload.members || []) {
        const member = entityAt(host.state, seat.id);
        if (member?.data?.freightString === payload.stringId) freight.set(member.id, member);
      }
    },
    onFreightClear() {
      freight.clear();
    },
    onFreightReleased(payload) {
      // The release earns nothing until this very rider sails out on this box.
      if (!keepRiding && payload?.actorId != null && payload.actorId === host.state.playerId
          && payload.reason === 'line_tension') {
        for (const rec of riders.values()) {
          if (!rec.released && rec.memberId === payload.entityId && rec.stringId === payload.stringId
              && rec.member === entityAt(host.state, rec.memberId) && occupantGenerationOf(rec.member) === rec.memberLife
              && rec.member.data.freightReleased) {
            rec.pilotCut = true;
          }
        }
      }
      const member = freight.get(payload?.entityId);
      if (!member) return;
      freight.delete(member.id);
      if (entityAt(host.state, member.id) !== member || !member.data.freightReleased) return;
      const room = arena.cryoRoomForWave(host.wave);
      if (!room || cryoZoneAt(room, member.pos) !== 'cold') return;
      chilled.set(member.id, { member, lock: carriedCryoLock(host.state.tick) });
      host.bus.emit('swarm:announce', { kind: 'cryo', text: 'Cold cargo · hit a burning ship', count: 1 });
    },
    onPhysicsImpact(impact) {
      if (!chilled.size || !impact || impact.tick !== host.state.tick) return;
      const a = chilled.has(impact.aId);
      const parcel = chilled.get(a ? impact.aId : impact.bId);
      if (!parcel) return;
      const { member, lock } = parcel;
      const target = entityAt(host.state, a ? impact.bId : impact.aId);
      if (!target || entityAt(host.state, member.id) !== member
        || occupantGenerationOf(member) !== (a ? impact.aGeneration : impact.bGeneration)
        || occupantGenerationOf(target) !== (a ? impact.bGeneration : impact.aGeneration)) return;
      if (arena.deliverCryoParcel(target, member, lock)) chilled.delete(member.id);
    },
    onSwarmFreightRiders(payload) {
      if (!payload || payload.wave !== host.wave) return;
      lane = payload.lane && typeof payload.lane === 'object' ? { ...payload.lane } : null;
      const list = Array.isArray(payload.riders) ? payload.riders : [];
      // The longest any seat lasts: the timetable to the step-off, and a little over. A box that
      // is late, jammed or dragged about on a Rope still gives its rider up.
      const run = Math.abs(finite(lane && lane.x1, 400) - finite(lane && lane.x0, -400)) * (keepRiding ? 1 : 0.5);
      const offTick = finite(host.state.tick) + Math.ceil(60
        * ((run + FREIGHT_STRING_COUNT * FREIGHT_SPACING_WU) / FREIGHT_SPEED_WU_S + RIDE_OVERDUE_S));
      for (const pair of list) {
        const rider = entityAt(host.state, pair && pair.id);
        const member = entityAt(host.state, pair && pair.memberId);
        if (!rider || !member) continue;
        rider.data.swarmFreightRider = { memberId: member.id, wave: host.wave };
        // Awake with its box, however far off the pilot is.
        rider.data.transitCritical = true;
        // The ride is the tell — a seated rider holds fire until it steps off the box.
        setEntityDoctrine(rider, { activity: { kind: 'hail_hold', reason: 'swarm_delivery' } });
        riders.set(rider.id, { rider, member, memberId: member.id, stringId: payload.stringId,
          riderLife: occupantGenerationOf(rider), memberLife: occupantGenerationOf(member),
          pilotCut: false, released: false, stillTicks: 0, offTick });
        if (keepRiding) host.turn();
      }
    },
    update() {
      if (chilled.size) {
        for (const [id, parcel] of chilled) {
          if (parcel.lock.expiresTick <= host.state.tick || entityAt(host.state, id) !== parcel.member) chilled.delete(id);
        }
      }
      if (!lane) return;
      const dir = lane.dir === -1 ? -1 : 1;
      const midX = (finite(lane.x0) + finite(lane.x1)) / 2;
      const half = Math.abs(finite(lane.x1, 400) - finite(lane.x0, -400)) / 2;
      // The hall has end caps. Use the train's own retirement line inside
      // the tunnel, with time for a loose box to cross the second half.
      const tunnel = !keepRiding && host.state.run?.arenaId === FOUNDRY_ARENA_ID
        && half === FOUNDRY_FREIGHT_HALF_LENGTH;
      const extraTicks = tunnel ? Math.ceil(60 * half / FREIGHT_SPEED_WU_S) : 0;
      for (const [riderId, rec] of riders) {
        if (rec.released) continue;
        const rider = entityAt(host.state, riderId);
        if (rider !== rec.rider || occupantGenerationOf(rider) !== rec.riderLife) { rec.released = true; continue; }
        const member = entityAt(host.state, rec.memberId);
        if (member !== rec.member || occupantGenerationOf(member) !== rec.memberLife) { release(riderId, rec, 'member_lost'); continue; }
        const onString = member.data && member.data.freightString != null;
        if (finite(host.state.tick) >= rec.offTick + (onString ? 0 : extraTicks)) {
          release(riderId, rec, 'overdue');
          continue;
        }
        // The seat: the rider is wherever its box is, sharing its motion.
        rider.pos.x = finite(member.pos && member.pos.x);
        rider.pos.z = finite(member.pos && member.pos.z);
        if (rider.vel) {
          rider.vel.x = finite(member.vel && member.vel.x);
          rider.vel.z = finite(member.vel && member.vel.z);
        }
        if (onString) {
          // Still riding the string — step off at the midpoint along the travel direction.
          // Tailgate's heavy keeps its seat for the whole pass instead.
          if (!keepRiding && (member.pos.x - midX) * dir >= 0) release(riderId, rec, 'midpoint');
          continue;
        }
        // Cut loose before the midpoint: the box carries its rider away ballistically.
        // The ride only ends where the box does — stalled in the room or past the exit.
        const speed = Math.hypot(finite(member.vel && member.vel.x), finite(member.vel && member.vel.z));
        rec.stillTicks = speed < 25 ? rec.stillTicks + 1 : 0;
        if (rec.stillTicks >= SWARM_RIDER_STILL_TICKS) {
          release(riderId, rec, 'stalled');
        } else if (tunnel
          ? Math.abs(member.pos.x - midX) >= half && (member.pos.x - midX) * member.vel.x > 0
            && Math.abs(member.pos.z - lane.z0) <= FOUNDRY_PORTAL_HALF_WIDTH
          : Math.abs(member.pos.x - midX) > half * SWARM_RIDER_CARRY_EXIT_SCALE) {
          release(riderId, rec, 'carried');
        }
      }
    },
    onEntityKilled(payload) {
      const id = payload && payload.id;
      if (id == null) return;
      // The victim is already dead when this arrives. Check both seat occupants
      // before dropping the record, including reuse of either pooled body.
      const seat = keepRiding && riders.get(id);
      if (seat && !seat.released && seat.rider === host.state.entities.get(id)
          && occupantGenerationOf(seat.rider) === seat.riderLife
          && seat.rider.data.swarmFreightRider?.memberId === seat.memberId
          && seat.member === entityAt(host.state, seat.memberId)
          && occupantGenerationOf(seat.member) === seat.memberLife
          && seat.rider.data.lootTableId === 'bruiser_brawler' && isRunCombatant(seat.rider)
          && !seat.rider.data.letGo && payload.targetHostileToPlayer
          && swarmKillClass(payload, seat.rider, host.state) !== 'unowned') {
        host.fact('riderKilledSeated', true);
      }
      riders.delete(id);
      for (const [riderId, rec] of riders) {
        if (rec.memberId === id && !rec.released) release(riderId, rec, 'member_lost');
      }
    },
    teardown() {
      for (const [riderId, rec] of riders) {
        if (!rec.released) release(riderId, rec, 'wave_end');
      }
      riders.clear();
      freight.clear();
      chilled.clear();
      lane = null;
    },
  };
}

/**
 * Round 13 — Lights Out. The room falls to a quarter light over two seconds and
 * holds there until the round resolves. The request rides `swarm:arenaLights` and
 * the render phase's sectorDimmer answers by scaling only the four-light sector
 * rig — lamps, engine glows and lane lights live outside that rig and stay lit,
 * which is the whole tell ("your own lamps and the lane lights are all you have").
 */
function createLightsOutModule(host) {
  const arena = host.state.run?.arenaId === CRYO_ARENA_ID ? host.ctx.registry?.get?.('survivalArena') : null;
  const scouts = new Map();
  let lastWake = -Infinity;
  function resume(e, rec) {
    if (e.data?.ai?.activity?.reason === 'cryo_wreck_pass') {
      setEntityDoctrine(e, { activity: rec.activity, roe: rec.roe });
    }
  }
  return {
    activate() {
      host._arenaLights(SWARM_LIGHTS_OUT_INTENSITY, SWARM_LIGHTS_OUT_RAMP_S, 'swarm_lights_out');
    },
    onEntitySpawned(payload) {
      if (!arena) return;
      const e = payload?.entity;
      if (e?.data?.runCohort !== 'survival' || e.data.lootTableId !== 'quiet_ghost' || !e.pos) return;
      if (scouts.get(e.id)?.e === e) return;
      const room = arena.cryoRoomForWave(host.wave);
      const anchor = cryoScoutCrossing(room, e.pos);
      if (!anchor) return;
      const ai = e.data.ai;
      const ownCloak = !e.data.cloak?.active;
      const cloak = ownCloak ? engageEntityCloak(e, 240, simTimeOf(host.state)) : e.data.cloak;
      scouts.set(e.id, {
        ownCloak, crossing: true,
        e, cloak, zone: cryoZoneAt(room, e.pos), until: host.state.tick + 9 * 60,
        activity: ai?.activity ?? { kind: 'attack_run', reason: 'survival_pursuit', targetId: host.state.playerId },
        roe: ai?.roe ?? 'weapons_free',
      });
      setEntityDoctrine(e, {
        activity: { kind: 'transit', anchor, reason: 'cryo_wreck_pass', preferredRange: 24 },
        roe: 'hold_fire',
      });
    },
    update() {
      if (!scouts.size) return;
      const room = arena.cryoRoomForWave(host.wave);
      const player = entityAt(host.state, host.state.playerId);
      for (const [id, rec] of scouts) {
        const e = entityAt(host.state, id);
        if (e !== rec.e) { scouts.delete(id); continue; }
        if (e.data.cloak !== rec.cloak || !rec.cloak.active) {
          if (rec.crossing) resume(e, rec);
          scouts.delete(id);
          continue;
        }
        if (!rec.crossing) continue;
        if (room && host.state.tick < rec.until) {
          const zone = cryoZoneAt(room, e.pos);
          const wake = readCryoWake(rec.zone, zone, player?.pos, e.pos);
          rec.zone = zone;
          if (!wake) continue;
          // Wingmates can cross together. The tell is one fading compass
          // call, never a target id, exact fix or reveal timer.
          if (host.state.tick - lastWake >= 45 && cloakHidesEntityFrom(host.state, player, e)) {
            host.bus.emit('swarm:announce', { kind: 'cryo', text: wake, count: 1 });
            lastWake = host.state.tick;
          }
        }
        resume(e, rec);
        rec.crossing = false;
      }
    },
    teardown() {
      for (const [id, rec] of scouts) {
        if (entityAt(host.state, id) !== rec.e) continue;
        if (rec.crossing) resume(rec.e, rec);
        if (rec.ownCloak && rec.e.data.cloak === rec.cloak) rec.cloak.active = false;
      }
      scouts.clear();
      host._arenaLights(1, SWARM_LIGHTS_OUT_RAMP_S, 'swarm_lights_restore');
    },
  };
}

/**
 * Round 16 — Rush Hour. The freight owner's lane runs at twice the cadence and each
 * string enters from the other mouth, so the room reads as two-way rush-hour traffic
 * instead of the ordinary 40 s one-way pour. The module only asks through
 * `freight:rushRequested`; the lane owns its own schedule, warnings and bodies.
 */
function createRushHourModule(host) {
  let strings = 0;
  return {
    onFreightDeparted(p) {
      if (p?.wave !== host.wave || !(p.count > 0)) return;
      host.fact('strings', ++strings);
      host.turn();
    },
    activate() {
      if (host.bus && typeof host.bus.emit === 'function') {
        host.bus.emit('freight:rushRequested', {
          wave: host.wave,
          periodS: SWARM_RUSH_PERIOD_S,
          firstDepartS: SWARM_RUSH_FIRST_S,
          alternateDir: true,
          requestedBy: 'swarm:rush_hour',
        });
      }
    },
    teardown() {},
  };
}

/**
 * Round 23 — The Choir. One zealot in the pack is the singer: it runs the Warden's
 * finite guard link on its nearest packmate (damage routes through the singer), and the
 * teal link is the tell a player follows back to it. Kill the singer and every halo
 * drops for the rest of the round — no re-election, because the song is broken.
 */
function createChoirModule(host) {
  let singerId = null;
  let elected = false;

  function eligible(e) {
    return !!(e && e.alive !== false && e.type === 'ship'
      && e.data && e.data.runCohort === 'survival'
      && e.data.lootTableId === 'choir_zealot'
      && e.data.swarmChoirSinger !== true);
  }

  function elect() {
    if (elected) return;
    const list = host.state && host.state.entityList;
    if (!Array.isArray(list)) return;
    let pick = null;
    for (const e of list) {
      if (!eligible(e)) continue;
      // Lowest id is the deterministic first arrival; the ring lands in gate order.
      if (!pick || e.id < pick.id) pick = e;
    }
    if (!pick) return;
    elected = true;
    singerId = pick.id;
    pick.data.swarmChoirSinger = true;
  }

  return {
    activate() { elect(); },
    update() { if (!elected) elect(); },
    onEntitySpawned(payload) {
      if (elected) return;
      const e = (payload && payload.entity) || entityAt(host.state, payload && payload.id);
      if (eligible(e)) {
        elected = true;
        singerId = e.id;
        e.data.swarmChoirSinger = true;
      }
    },
    onEntityKilled(payload) {
      if (singerId == null || payload?.id !== singerId) return;
      singerId = null;
      host.turn();
    },
    onEntityRetired(payload) {
      if (payload && payload.id === singerId) singerId = null;
    },
    teardown() {
      const list = host.state && host.state.entityList;
      if (Array.isArray(list)) {
        for (const e of list) {
          if (e && e.data && e.data.swarmChoirSinger === true) e.data.swarmChoirSinger = false;
        }
      }
      singerId = null;
      elected = false;
    },
  };
}

/**
 * Round 18 — Highway Robbery. Every Reaver the wave seats carries the thief stamp;
 * the first one that touches the pilot lifts 15% of the run purse through the purse
 * owner's debit seam (`run:spendRequested`, reason `swarm:theft` — the wallet's
 * negative award) and runs the authored forceFlee egress for the nearest gate.
 * Killed before it exits, the thief returns exactly what it took to the run wallet.
 */
function createHighwayRobberyModule(host) {
  const thieves = new Set(); // thief ids stamped this round
  let taken = 0, returned = 0;
  let busy = false;          // one robbery at a time — first toucher is the thief

  // The wave owner's wave-started handler seats the tick-0 package before this
  // module's runs — spawn events for it precede the module entirely. Stamping is
  // therefore lazy: the update sweep and the touch path both stamp on sight.
  function stampIfThief(e) {
    if (!e || !e.data || e.data.swarmThief) return e;
    if (e.data.runCohort !== 'survival' || e.data.lootTableId !== 'reaver_pirate') return e;
    e.data.swarmThief = { stolen: 0, done: false };
    thieves.add(e.id);
    return e;
  }

  function thief(id) {
    const e = entityAt(host.state, id);
    return e && e.data && e.data.swarmThief ? e : null;
  }

  function rob(thiefEntity) {
    const t = thiefEntity.data.swarmThief;
    if (!t || t.done) return;
    t.done = true;
    const run = liveSwarmRun(host.state);
    const purse = run && Number.isFinite(run.credits) ? Math.max(0, Math.floor(run.credits)) : 0;
    const stolen = Math.floor(purse * SWARM_THEFT_FRACTION);
    if (stolen > 0 && host.bus && typeof host.bus.emit === 'function') {
      host.bus.emit('run:spendRequested', {
        credits: stolen, reason: 'swarm:theft', wave: host.wave,
        pos: { x: finite(thiefEntity.pos && thiefEntity.pos.x), z: finite(thiefEntity.pos && thiefEntity.pos.z) },
      });
      // Only a committed debit can be recovered.
      const after = liveSwarmRun(host.state);
      if (after) t.stolen = Math.max(0, Math.min(stolen, purse - after.credits));
      if (t.stolen > 0) {
        taken += t.stolen;
        host.fact('scrapStolen', taken);
        host.turn();
      }
    }
    // Out through the nearest gate — the authored egress resolves the body as 'fled',
    // so a successful robber leaves the fight and still lets the round clear.
    thiefEntity.data.ai = thiefEntity.data.ai || {};
    thiefEntity.data.ai.forceFlee = true;
    setEntityDoctrine(thiefEntity, { activity: { kind: 'flee', reason: 'swarm_robbery' } });
  }

  return {
    update() {
      const list = host.state && host.state.entityList;
      if (!Array.isArray(list)) return;
      for (const e of list) stampIfThief(e);
    },
    onEntitySpawned(payload) {
      stampIfThief((payload && payload.entity) || entityAt(host.state, payload && payload.id));
    },
    onPhysicsImpact(payload) {
      if (busy || !payload) return;
      const playerId = host.state && host.state.playerId;
      if (playerId == null) return;
      const a = thief(stampIfThief(entityAt(host.state, payload.aId)) && payload.aId);
      const b = thief(stampIfThief(entityAt(host.state, payload.bId)) && payload.bId);
      // A theft requires the pilot at one end of the contact — two Reavers clipping
      // each other is just a collision, not a robbery.
      const culprit = payload.aId === playerId ? b : payload.bId === playerId ? a : null;
      if (!culprit) return;
      busy = true;
      try { rob(culprit); } finally { busy = false; }
    },
    onEntityKilled(payload) {
      const id = payload && payload.id;
      if (id == null || !thieves.has(id)) return;
      // The corpse still carries its stamp and its position — read the raw record,
      // not entityAt's alive filter.
      const body = host.state && host.state.entities && typeof host.state.entities.get === 'function'
        ? host.state.entities.get(id) : null;
      const t = body && body.data && body.data.swarmThief;
      if (t && t.stolen > 0 && !t.dropped && body.pos) {
        t.dropped = true;
        // Claim before emitting. Kill multipliers cannot increase the returned purse.
        if (host.bus && typeof host.bus.emit === 'function') {
          const before = liveSwarmRun(host.state)?.credits;
          host.bus.emit('swarm:bonusChip', {
            victimId: id, credits: t.stolen, pos: { x: finite(body.pos.x), z: finite(body.pos.z) },
            reason: 'swarm:theft', wave: host.wave,
          });
          // A paid kill and a recovered purse are separate wallet entries.
          // Count only the synchronous refund, never a thief still out at the bell.
          if (liveSwarmRun(host.state)?.credits === before + t.stolen) {
            returned += t.stolen;
            host.fact('scrapReturned', returned);
          }
        }
      }
      thieves.delete(id);
    },
    onEntityRetired(payload) {
      // A thief that reaches a gate keeps its take — 'fled' is the robbery landing.
      thieves.delete(payload && payload.id);
    },
    teardown() { thieves.clear(); busy = false; },
  };
}

/**
 * Round 19 — The Law. Lawmen and Cutters stop for the amber lane lights: the
 * freight owner's `freight:warning` holds every cohort law hull at an anchor just
 * outside the corridor (a lawman caught in the band steps out first), weapons
 * still free — The Law waits for traffic, it does not go harmless. `freight:clear`
 * releases them back onto the pilot. The wave owner seats the opening package
 * before this module exists, so holds sweep live entities rather than a spawn ledger.
 */
const THE_LAW_IDS = new Set(['patrol_lawman', 'customs_cutter']);
const THE_LAW_LANE_MARGIN = 70; // z clearance out of the freight corridor

// A car stamps every body it pushes aside. Only the lane's own lethal
// collision has that same string as its origin. A later gunshot cannot claim it.
function lethalFreight(p, body) {
  const string = body.data.freightCrushedBy;
  return string != null && p.provenance?.kind === 'collision' && p.provenance.id === string;
}

function createTheLawModule(host) {
  const held = new Set(); // law ids currently holding for a string
  let activeLane = null;  // the lane amber owes the room — held until the string clears

  function cohortLaw(e) {
    return e && e.data && e.data.runCohort === 'survival' && THE_LAW_IDS.has(e.data.lootTableId);
  }

  function holdOne(e, zLane) {
    if (!cohortLaw(e) || held.has(e.id)) return;
    held.add(e.id);
    // Step out of the corridor before holding — the stop happens OUTSIDE the lane.
    const ex = finite(e.pos && e.pos.x);
    const ez = finite(e.pos && e.pos.z);
    const side = ez === zLane ? (e.id % 2 === 0 ? -1 : 1) : Math.sign(ez - zLane);
    const holdZ = Math.abs(ez - zLane) < THE_LAW_LANE_MARGIN ? zLane + side * THE_LAW_LANE_MARGIN : ez;
    setEntityDoctrine(e, {
      activity: { kind: 'hail_hold', reason: 'swarm_the_law', anchor: { x: ex, z: holdZ } },
      roe: 'weapons_free',
    });
  }

  function holdAll(lane) {
    const list = host.state && host.state.entityList;
    if (!Array.isArray(list)) return;
    const zLane = finite(lane && lane.z0, 0);
    for (const e of list) holdOne(e, zLane);
  }

  function releaseAll() {
    for (const id of held) {
      const e = entityAt(host.state, id);
      if (!e) continue;
      setEntityDoctrine(e, {
        activity: { kind: 'attack_run', reason: 'survival_pursuit',
          targetId: host.state && host.state.playerId != null ? host.state.playerId : null, anchor: null },
        roe: 'weapons_free',
      });
    }
    held.clear();
  }

  return {
    onFreightWarning(payload) {
      if (payload && payload.wave === host.wave) {
        activeLane = payload;
        holdAll(payload);
      }
    },
    onEntitySpawned(payload) {
      // A reinforcement that materializes under amber observes the same lights.
      if (!activeLane) return;
      const e = (payload && payload.entity) || entityAt(host.state, payload && payload.id);
      if (e) holdOne(e, finite(activeLane.z0, 0));
    },
    onFreightClear(payload) {
      if (payload) { activeLane = null; releaseAll(); }
    },
    onEntityKilled(p) {
      held.delete(p?.id);
      if (!p?.targetHostileToPlayer || p.killerId !== host.state.playerId) return;
      const victim = host.state.entities.get(p.id);
      if (cohortLaw(victim) && lethalFreight(p, victim)) host.fact('lawUnderFreight', true);
    },
    onEntityRetired(payload) { held.delete(payload && payload.id); },
    teardown() { activeLane = null; releaseAll(); },
  };
}

/**
 * Round 20 — The Yardmaster. Twice during the boss fight the module asks the
 * freight owner to throw the lane: `freight:reverseRequested` flips the armed
 * direction, the owner re-paints the amber immediately, and the next string to
 * depart runs the new way. The module never touches a container — the lane is
 * the single writer of its own direction, so a mid-fight string keeps its heading.
 */
function createYardmasterModule(host) {
  let index = 0;
  let startTick = null; // the round's own opening tick — the authored throws count from HERE
  let staggerUntil = 0, offStagger;
  return {
    activate() {
      startTick = host.state && Number.isInteger(host.state.tick) ? host.state.tick : null;
      // Ordinary battery recovery can open the same weak spot. Only the
      // crane's own container stagger starts the bonus window.
      offStagger = host.bus.on('swarmBoss:stagger', p => {
        if (p?.wave === host.wave && p.bossId === 'yardmaster' && p.cause === 'container') staggerUntil = p.untilSim;
      });
    },
    onFreightWarning(p) {
      if (p?.wave === host.wave && p.reversal === true) host.turn();
    },
    onEntityKilled(p) {
      if (!p?.targetHostileToPlayer || p.killerId !== host.state.playerId) return;
      const victim = host.state.entities.get(p.id);
      const data = victim?.data;
      if (data?.runCohort !== 'survival' || data.lootTableId !== 'yardmaster'
          || data.boss?.kind !== 'swarm' || data.boss.wave !== host.wave) return;
      if (lethalFreight(p, victim) || (simTimeOf(host.state) < staggerUntil
          && data.swarmWeakSpotUntil === staggerUntil)) host.fact('deliveredYardmaster', true);
    },
    update() {
      if (index >= SWARM_YARDMASTER_REVERSALS.length) return;
      const tick = host.state && Number.isInteger(host.state.tick) ? host.state.tick : null;
      if (tick == null) return;
      if (startTick == null) startTick = tick;
      if (tick - startTick < SWARM_YARDMASTER_REVERSALS[index]) return;
      index += 1;
      if (host.bus && typeof host.bus.emit === 'function') {
        host.bus.emit('freight:reverseRequested', {
          wave: host.wave, reversal: index, tick, requestedBy: 'swarm:yardmaster',
        });
      }
    },
    teardown() { offStagger?.(); index = 0; startTick = null; },
  };
}

/**
 * Round 22 — Chain Gang. Every cohort hull flies shackled to a partner through the
 * real attachments service (`attachment_snarl`, tether socket to tether socket),
 * so a Line latch on one member drags the other by the snarl spring — the physics
 * authority owns the pull; the module only owns who is chained to whom. New
 * arrivals queue in spawn order and pair off as partners become available; the
 * last odd man of a spawn-quiet window chains onto the previous link's tail so
 * the gang never runs a free member.
 */
const SWARM_GANG_ODD_GRACE_TICKS = 30;

function createChainGangModule(host) {
  const queue = [];        // member ids awaiting a partner, in arrival order
  const queuedAt = new Map(); // id → { tick, gen } — the gen proves the queue row's occupant
  let lastTail = null;     // { id, gen } ref of the most recent link — the odd man's anchor

  function service() {
    try {
      const kernel = host.ctx && getCombatKernel(host.ctx);
      return kernel && kernel.attachments;
    } catch (_) { return null; }
  }

  function living(id, gen) {
    const st = host.state;
    const e = st && st.entities && typeof st.entities.get === 'function' ? st.entities.get(id) : null;
    if (!e || e.alive === false) return null;
    // Ids recycle while destroyed receipts queue: a bare id can name a fresh hull.
    // Only the recorded occupant (generation match) that is still a chain candidate
    // may take the bind — never a recycled foreign body.
    const recorded = gen !== undefined ? gen : (queuedAt.get(id) || {}).gen;
    if (recorded != null && occupantGenerationOf(e) !== recorded) return null;
    return gangCandidate(e) ? e : null;
  }

  // Still a valid chain link: cohort ship. swarmGangMember is excluded here — queued
  // members carry it already and must stay resolvable; gangEligible layers it on for
  // first-time stamping only.
  function gangCandidate(e) {
    return !!(e && e.data && e.data.runCohort === 'survival' && e.type === 'ship');
  }

  function gangEligible(e) {
    return !!(gangCandidate(e) && e.data.swarmGangMember !== true);
  }

  function stamp(e) {
    if (!gangEligible(e)) return;
    // An id already in the queue belongs to an unreaped member — the recycled
    // occupant waits until the stale row drains, or pairing could self-bind.
    if (queuedAt.has(e.id)) return;
    e.data.swarmGangMember = true;
    queue.push(e.id);
    queuedAt.set(e.id, {
      tick: host.state && Number.isInteger(host.state.tick) ? host.state.tick : 0,
      gen: occupantGenerationOf(e),
    });
  }

  function bind(owner, target) {
    const svc = service();
    if (!svc || !owner || !target || owner === target) return false;
    const res = svc.create({ defId: 'attachment_snarl', ownerId: owner.id, targetId: target.id });
    if (!res || res.ok !== true || !res.attachment) return false;
    owner.data.swarmGangPartnerGeneration = occupantGenerationOf(target);
    target.data.swarmGangPartnerGeneration = occupantGenerationOf(owner);
    owner.data.swarmGangPartner = target.id;
    target.data.swarmGangPartner = owner.id;
    owner.data.swarmGangAttachment = res.attachment.id;
    lastTail = { id: target.id, gen: occupantGenerationOf(target) };
    return true;
  }

  function dequeue(id) {
    const at = queue.indexOf(id);
    if (at >= 0) queue.splice(at, 1);
    queuedAt.delete(id);
  }

  function drain() {
    while (queue.length >= 2) {
      const a = living(queue[0]);
      const b = living(queue[1]);
      if (!a) { dequeue(queue[0]); continue; }
      if (!b) { dequeue(queue[1]); continue; }
      // A refused bind keeps the pair queued — the service declines while its
      // physics port is down, and the next tick's drain asks again.
      if (!bind(a, b)) break;
      dequeue(a.id); dequeue(b.id);
    }
    // Odd man out: if no partner has arrived within the grace window, the gang
    // grows a chain link — the odd member shackles to the previous link's tail.
    if (queue.length === 1) {
      const odd = living(queue[0]);
      const tail = lastTail ? living(lastTail.id, lastTail.gen) : null;
      const queued = queuedAt.get(odd && odd.id);
      const waited = odd && tail && queued
        && Number.isInteger(host.state && host.state.tick)
        && host.state.tick - (queued.tick || 0) >= SWARM_GANG_ODD_GRACE_TICKS;
      // Same refusal contract as the paired branch: a declined bind keeps the
      // odd hull queued — the next tick's drain asks again. The odd hull is then the
      // free end: the old tail's hull socket is full and would refuse every later odd man.
      if (waited && bind(odd, tail)) { lastTail = { id: odd.id, gen: occupantGenerationOf(odd) }; dequeue(odd.id); }
    }
  }

  function sweep() {
    const st = host.state;
    for (const e of (st && st.entityList) || []) {
      if (gangEligible(e)) stamp(e);
    }
  }

  // A destroyed/retired receipt flushes after ids recycle — only the corpse's own
  // generation may free its queue row; a stale receipt must not evict a new occupant's.
  function releaseIfCorpse(p) {
    if (!p || p.id == null) return;
    const stamped = queuedAt.get(p.id);
    if (p.entity && stamped && stamped.gen != null
      && occupantGenerationOf(p.entity) !== stamped.gen) return;
    dequeue(p.id);
  }

  return {
    activate() { sweep(); drain(); },
    onEntitySpawned(p) {
      const e = p && (p.entity || living(p.id));
      if (e) stamp(e);
      drain();
    },
    onEntityDestroyed(p) { releaseIfCorpse(p); },
    onEntityRetired(p) { releaseIfCorpse(p); },
    update() { sweep(); drain(); },
    teardown() { queue.length = 0; queuedAt.clear(); lastTail = null; },
  };
}

/**
 * Round 24 — Everything Must Go. For the round's authored ninety seconds every
 * floor price halves — the module asks the floor owner through
 * `swarm:floorSaleRequested` and the director re-writes its own tills (wall guns,
 * Crate, Forge, Taps, labels included). The countdown chip is a presentation
 * flag on `state.render` — the HUD reads it, never counts for it. The doubled
 * spawn is the planner's own authored-plan edit, not this module's doing.
 */
function createEverythingMustGoModule(host) {
  let endsAt = null;
  let discounted = false;
  const stops = new Set();

  function chip(write) {
    const st = host.state;
    if (!st) return;
    const render = st.render || (st.render = {});
    render.swarmTwistChip = write;
  }

  function saleRequest(factor) {
    if (host.bus && typeof host.bus.emit === 'function') {
      host.bus.emit('swarm:floorSaleRequested', {
        factor, wave: host.wave, requestedBy: 'swarm:everything_must_go',
      });
    }
  }

  return {
    activate() {
      const t = simTimeOf(host.state);
      endsAt = t + SWARM_EMG_SECONDS;
      saleRequest(SWARM_EMG_PRICE_FACTOR);
      chip({
        kind: 'sale', label: 'EVERYTHING MUST GO',
        endsAtSimTime: endsAt, totalS: SWARM_EMG_SECONDS, wave: host.wave,
      });
    },
    onRepriced(p) { discounted = p?.factor === SWARM_EMG_PRICE_FACTOR; },
    onPurchase(p) {
      if (!discounted || endsAt == null || simTimeOf(host.state) >= endsAt || !(p?.price > 0) || p.padId == null) return;
      stops.add(p.padId);
      host.fact('saleStops', stops.size);
    },
    update() {
      if (endsAt == null) return;
      if (simTimeOf(host.state) < endsAt) return;
      endsAt = null;
      host.turn();
      saleRequest(1);
      chip(null);
    },
    suspend() { chip(null); },
    teardown() {
      if (endsAt != null) saleRequest(1);
      endsAt = null;
      chip(null);
    },
  };
}

/**
 * Round 28 — Black Friday. One of each of the eight house drops lands on a ring
 * around the player at the round's open — the module names each id and its spot,
 * the drop owner owns the spawn, the ledger and the despawn. The crowd itself is
 * the cast's authored roster: every enemy type fields inside the room's own
 * opening-burst cap, no module law needed.
 */
const SWARM_BLACK_FRIDAY_RING_WU = 110;

function createBlackFridayModule(host) {
  return {
    activate() {
      const st = host.state;
      const player = st && st.entities && typeof st.entities.get === 'function'
        ? st.entities.get(st.playerId) : null;
      const cx = finite(player && player.pos && player.pos.x);
      const cz = finite(player && player.pos && player.pos.z);
      const n = SWARM_DROP_DEFS.length;
      for (let i = 0; i < n; i++) {
        const def = SWARM_DROP_DEFS[i];
        const angle = (i / n) * Math.PI * 2;
        if (host.bus && typeof host.bus.emit === 'function') {
          host.bus.emit('swarm:dropRequested', {
            dropId: def.id,
            pos: { x: cx + Math.cos(angle) * SWARM_BLACK_FRIDAY_RING_WU, z: cz + Math.sin(angle) * SWARM_BLACK_FRIDAY_RING_WU },
            wave: host.wave,
            reason: 'swarm:black_friday',
          });
        }
      }
    },
    teardown() {},
  };
}

/**
 * Round 29 — Quiet. The planner already slid the whole authored schedule to the
 * far side of the forty-second hold — every gate owed at tick 0 opens together
 * at tick 2400 — so the module's only job is the silence itself: a countdown
 * chip on the same `state.render` seam the sale uses, named for the round and
 * cleared the moment the room stops holding its breath.
 */
const SWARM_QUIET_HOLD_S = SWARM_QUIET_HOLD_TICKS / 60;

function createQuietModule(host) {
  let endsAt = null;

  function chip(write) {
    const st = host.state;
    if (!st) return;
    const render = st.render || (st.render = {});
    render.swarmTwistChip = write;
  }

  return {
    activate() {
      endsAt = simTimeOf(host.state) + SWARM_QUIET_HOLD_S;
      // In the big swarm the crowd does not hold (survivalWave._dispatchLight), so no quiet is counted
      // down on screen. The turn still comes at the same second.
      const st = host.state;
      const course = swarmCourseFor(host.wave, st?.run?.arenaId);
      if (swarmCourseWords(course, st?.settings, st?.run) !== course) return;
      chip({
        kind: 'quiet', label: 'QUIET',
        endsAtSimTime: endsAt, totalS: SWARM_QUIET_HOLD_S, wave: host.wave,
      });
    },
    update() {
      if (endsAt == null) return;
      if (simTimeOf(host.state) < endsAt) return;
      endsAt = null;
      host.turn();
      chip(null);
    },
    suspend() { chip(null); },
    teardown() { endsAt = null; chip(null); },
  };
}

const MODULES = {
  delivery: createDeliveryModule,
  tailgate: (host) => createDeliveryModule(host, { keepRiding: true }),
  lights_out: createLightsOutModule,
  rush_hour: createRushHourModule,
  choir: createChoirModule,
  highway_robbery: createHighwayRobberyModule,
  the_law: createTheLawModule,
  the_yardmaster: createYardmasterModule,
  chain_gang: createChainGangModule,
  everything_must_go: createEverythingMustGoModule,
  black_friday: createBlackFridayModule,
  quiet: createQuietModule,
};

export const swarmCourseTwists = {
  name: 'swarmCourseTwists',
  init(ctx) {
    this.ctx = ctx;
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this.wave = 0;
    this._twist = null;
    this._mod = null;
    this._ledger = null;
    this._ledgerTurned = false;
    const on = (event, fn) => { this._unsubs.push(this.bus.on(event, fn)); };
    on('run:wavePlanned', (p) => this._onWavePlanned(p));
    on('run:waveStarted', (p) => this._onWaveStarted(p));
    on('run:waveProgress', (p) => {
      // The opening census includes actual light replacements and carry.
      // A clock and a Circuit can use the same event for other objectives.
      const ledger = this._ledger;
      if (!ledger || p?.wave !== ledger.wave || p.completionKind !== 'cohort' || p.circuit
          || !Number.isInteger(p.total) || p.total <= 0 || p.total === ledger.facts.budget) return;
      ledger.facts.budget = p.total;
      this._afterKillTurnCheck();
    });
    on('run:waveCleared', (p) => { this._publishRoundFacts(p); this._teardown(); });
    on('run:ended', () => this._teardown());
    // Victory hands the next run over via run:started without run:ended — tear down the
    // armed twist on both edges.
    on('run:started', () => this._teardown());
    on('save:loaded', () => this._teardown());
    on('run:transitioned', (p) => {
      if (p && p.phase && p.phase !== 'active') this._suspend();
    });
    on('swarm:freightRiders', (p) => this._dispatch('onSwarmFreightRiders', p));
    on('freight:warning', (p) => this._dispatch('onFreightWarning', p));
    on('freight:departed', (p) => this._dispatch('onFreightDeparted', p));
    on('freight:released', (p) => this._dispatch('onFreightReleased', p));
    on('freight:clear', (p) => this._dispatch('onFreightClear', p));
    on('entity:killed', (p) => { this._ledgerOnKilled(p); this._dispatch('onEntityKilled', p); });
    on('light:killed', (p) => {
      const ledger = this._ledger;
      if (!ledger || p?.wave !== ledger.wave || !claimLightKills(this.state, p, 'swarmRound')) return;
      ledger.onLightBatch(p.rows, swarmLightKillClass, ledger.elapsedS(this.state));
      this._afterKillTurnCheck();
    });
    on('entity:retired', (p) => this._dispatch('onEntityRetired', p));
    on('entity:spawned', (p) => this._dispatch('onEntitySpawned', p));
    on('entity:destroyed', (p) => this._dispatch('onEntityDestroyed', p));
    on('physics:impact', (p) => this._dispatch('onPhysicsImpact', p));
    // SIM-ROUND-LEDGER feeds: bookkeeping only, read synchronously inside the
    // emit (combat:damage hands a reused record). The ledger exists whether or
    // not the round has a twist module.
    on('combat:damage', (p) => { if (this._ledger) this._ledger.onDamage(p, this.state); });
    on('combat:fire', (p) => {
      if (this._ledger && p?.ownerId === this.state.playerId && !p.detonation) this._ledger.facts.pilotFired = true;
    });
    on('freight:contact', (p) => { if (this._ledger) this._ledger.onFreightContact(p); });
    on('swarm:floorRepriced', p => this._dispatch('onRepriced', p));
    on('swarm:floorPadBought', p => {
      if (this._ledger) this._ledger.onPadBought();
      this._dispatch('onPurchase', p);
    });
    on('swarmBoss:anvilHit', p => {
      const ledger = activeLedger();
      if (ledger?.wave === 25 && p?.wave === 25 && p.bossId === 'the_anvil'
          && p.playerThrown && p.seam && p.applied > 0) ledger.fact('anvilSeam', true);
    });
    on('swarm:returnToSender', (p) => { if (this._ledger) this._ledger.onReturnToSender(p); });
    const activeLedger = () => this.state.run?.phase === 'active' && this.state.run.wave === this._ledger?.wave
      ? this._ledger : null;
    on('seeker:turned', p => activeLedger()?.onSeekerAnswered(p, 'seekersTurned'));
    on('seeker:intercepted', p => activeLedger()?.onSeekerAnswered(p, 'seekersIntercepted'));
    on('foundry:lateArrived', p => activeLedger()?.onLateArrivals(p));
    on('charge:detonated', (p) => {
      if (!this._ledger) return;
      const tick = Number.isFinite(this.state && this.state.tick) ? this.state.tick
        : (Number.isFinite(p && p.tick) ? p.tick : 0);
      this._ledger.onChargeDetonated(p, tick, this.state);
    });
    on('mines:struck', p => {
      const ledger = activeLedger();
      if (ledger?.wave === 8) ledger.onMineStruck(p);
    });
    on('combat:crushed', (p) => { if (this._ledger) this._ledger.onCrushed(p); });
    on('lagrange:swallowed', (p) => { if (this._ledger) this._ledger.onSwallowed(p); });
    on('swarm:bossHp', (p) => this._onBossHpForTurn(p));
    on('capitalBoss:mawSwallowed', (p) => {
      // Intake settles damage before reporting the bite. The winning hit
      // may have finished the boss, so match its record even at zero hull.
      const ledger = this._ledger, run = liveSwarmRun(this.state);
      if (!ledger || ledger.wave !== 5 || ledger.arenaId !== FOUNDRY_ARENA_ID
          || run?.wave !== ledger.wave || run.phase !== 'active' || run.arenaId !== ledger.arenaId
          || p?.credit !== 'full' || !(p.damage > 0) || p.bossId == null) return;
      const fight = this.state.capitalBossEncounters?.fights?.[p.fightId];
      if (isSwarmIronMawFight(fight) && fight.wave === ledger.wave && fight.bossId === p.bossId) {
        ledger.fact('mawFed', true);
      }
    });
    on('foundry:lateShips', (p) => admitFoundryLateShips(this.ctx, p));
  },
  _onWavePlanned(payload) {
    const run = liveSwarmRun(this.state);
    this._teardown();
    if (!run) return;
    const wave = payload && Number.isInteger(payload.wave) ? payload.wave : run.wave;
    // The round ledger stands on its own: every course round (1..30) keeps its
    // fact sheet whether or not a twist module arms, because Kiln, the music
    // and the flourish stamp answer from the facts on every round.
    if (Number.isInteger(wave) && wave >= 1 && wave <= 30) {
      this._ledger = createRoundLedger({
        wave, arenaId: run.arenaId ?? null,
        budget: payload?.plan?.swarm?.killTarget || swarmRoundBudget(wave),
        turnOn: swarmRoundSheet(run, payload, this.state.settings)?.turnOn ?? null,
      });
      this._ledgerTurned = false;
    }
    const twist = swarmTwistFor(wave, run.arenaId);
    if (!twist) return;
    this.wave = wave;
    this._twist = twist;
  },
  _onWaveStarted(payload) {
    const run = liveSwarmRun(this.state);
    if (!run) return;
    const wave = payload && Number.isInteger(payload.wave) ? payload.wave : run.wave;
    if (this._ledger && this._ledger.wave === wave) this._ledger.setStartS(simTimeOf(this.state));
    if (!this._twist) return;
    if (wave !== this.wave) return;
    const factory = MODULES[this._twist.id];
    if (typeof factory !== 'function') return;
    this._mod = factory(this);
    if (typeof this._mod.activate === 'function') this._mod.activate(payload);
  },
  _suspend() {
    if (this._mod && typeof this._mod.suspend === 'function') this._mod.suspend();
  },
  _teardown() {
    if (this._mod && typeof this._mod.teardown === 'function') {
      try { this._mod.teardown(); } catch { /* teardown is best-effort at a boundary */ }
    }
    this._mod = null;
    this._twist = null;
    this.wave = 0;
    // The ledger is never saved and never survives a boundary: wave clear
    // publishes it first (see the run:waveCleared subscription), every other
    // boundary — run end/start, save load — simply drops it.
    this._ledger = null;
    this._ledgerTurned = false;
  },
  _ledgerOnKilled(payload) {
    const ledger = this._ledger;
    if (!ledger || !payload) return;
    const victim = payload.id != null && this.state && this.state.entities
      && typeof this.state.entities.get === 'function' ? this.state.entities.get(payload.id) : null;
    if (!isRunCombatant(victim) || !payload.targetHostileToPlayer) return;
    const cls = swarmKillClass(payload, victim, this.state);
    if (ledger.onKilled(payload, victim, cls, this.state)) this._afterKillTurnCheck();
  },
  _afterKillTurnCheck() {
    const ledger = this._ledger;
    if (!ledger || this._ledgerTurned) return;
    if (ledger.turnOn === 'half' && ledger.facts.kills >= Math.ceil(ledger.facts.budget / 2)) {
      this._emitTurn();
    } else if (ledger.turnOn === 'lastFive' && ledger.facts.budget - ledger.facts.kills <= 5) {
      this._emitTurn();
    }
  },
  _onBossHpForTurn(payload) {
    const ledger = this._ledger;
    if (!ledger || this._ledgerTurned || ledger.turnOn !== 'bossHalf') return;
    if (!payload || payload.wave !== ledger.wave || !Number.isFinite(payload.frac)
      || payload.frac <= 0 || payload.frac > 0.5 || payload.alive === 0) return;
    this._emitTurn();
  },
  _emitTurn() {
    const ledger = this._ledger;
    if (!ledger || this._ledgerTurned || !ledger.turnOn) return;
    const atS = ledger.elapsedS(this.state);
    ledger.facts.turnAtS = atS;
    this._ledgerTurned = true;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('swarm:roundTurn', { wave: ledger.wave, arenaId: ledger.arenaId, turnOn: ledger.turnOn, atS });
    }
  },
  /** Host seam for twist modules: this round's twist moment has arrived. */
  turn() {
    if (this._ledger && this._ledger.turnOn === 'twist') this._emitTurn();
  },
  /** Host seam for twist modules: one module fact on this round's fact sheet. */
  fact(name, value) {
    if (this._ledger) this._ledger.fact(name, value);
  },
  _publishRoundFacts(payload) {
    const ledger = this._ledger;
    if (!ledger) return;
    const wave = payload && Number.isInteger(payload.wave) ? payload.wave : null;
    if (wave === null || wave !== ledger.wave) return;
    ledger.facts.timeS = ledger.elapsedS(this.state);
    // Credits cover both the full ships and the light fighters in Big swarm.
    const pay = this.state.stunts?.rewards;
    ledger.facts.creditedKills = pay?.wave === wave ? pay.waveCreditedKills
      : ledger.facts.roomKills + ledger.facts.gunKills;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('swarm:roundFacts', {
        wave: ledger.wave, arenaId: ledger.arenaId, facts: Object.freeze({ ...ledger.facts }),
      });
    }
  },
  _dispatch(method, payload) {
    const mod = this._mod;
    if (mod && typeof mod[method] === 'function') mod[method](payload);
  },
  /** Presentation request on the frame bus — render/sectorDimmer owns the answer. */
  _arenaLights(level, fadeS, reason) {
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('swarm:arenaLights', { level, fadeS, reason, wave: this.wave });
    }
  },
  update(dt) {
    if (this._mod && typeof this._mod.update === 'function') this._mod.update(dt);
  },
  destroy() {
    this._teardown();
    for (const off of this._unsubs || []) { try { off(); } catch { /* unsub best-effort */ } }
    this._unsubs = [];
  },
};

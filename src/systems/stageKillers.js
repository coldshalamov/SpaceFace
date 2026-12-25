// OVH-14 (03_COMBAT.md §10 / 05_ADVENTURE.md §6) — the three sector-scale Adventure stage
// killers as live rooms. The sinkhole pulls and spins, the planet's limb drags and burns,
// the corona cooks on a 14 s flare cadence. A hostile the player threw, energised or last
// hit dies to the room for 2.5x bounty and one dry line; an unattributed body just dies.
//
// Pure simulation: no Three.js, no DOM, no Math.random, no wall clock — every phase is a
// function of state.simTime. Forces go through the one physics-authority seam
// (queuePhysicsImpulse); kills route through helpers.routeCombatDamage with a lethal packet
// (or a lethal hull collapse when no kernel is bound). Adventure-only, sector-matched and
// radius-gated: the 47-A replay never enters Orcus/Pallas/Vesta, so check:sim is untouched
// by construction. Wired from environmentalMachinery beside updateAdventureArenaSites —
// zero registry edits.

import { STAGE_KILLERS, STAGE_KILLER_BASE_BOUNTY_CR } from '../data/stageKillers.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';

function worldBag(state) {
  const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
  const bag = world.stageKillers;
  if (bag && typeof bag === 'object' && bag.discovered && bag.kills) return bag;
  const fresh = { discovered: {}, kills: {} };
  world.stageKillers = fresh;
  return fresh;
}

function dist2(a, b) {
  const dx = (a.x || 0) - (b.x || 0);
  const dz = (a.z || 0) - (b.z || 0);
  return dx * dx + dz * dz;
}

function shove(entity, ix, iz, source) {
  if (typeof queuePhysicsImpulse === 'function') {
    queuePhysicsImpulse(entity, { x: ix, z: iz }, { source });
  } else if (entity.vel && Number.isFinite(entity.vel.x)) {
    entity.vel.x += ix / Math.max(1, entity.mass || 1);
    entity.vel.z += iz / Math.max(1, entity.mass || 1);
  }
}

function dynamicBodiesNear(state, center, radius) {
  const out = [];
  const entities = state.entities;
  if (!entities || typeof entities.forEach !== 'function') return out;
  const r2 = radius * radius;
  entities.forEach((entity) => {
    if (!entity || entity.alive === false || !entity.pos) return;
    if (entity.physicsBody && entity.physicsBody.dynamic === false) return;
    if (entity.docked === true || (entity.data && entity.data.docked === true)) return;
    if (dist2(entity.pos, center) > r2) return;
    out.push(entity);
  });
  return out;
}

function isPlayerEntity(state, entity) {
  return entity && state.playerId != null && String(entity.id) === String(state.playerId);
}

function isHostile(entity) {
  if (!entity) return false;
  if (entity.team === 2) return true;
  const data = entity.data || {};
  return data.hostile === true && data.nonHostile !== true;
}

/** The canonical player-attribution stamps, any one of which credits the room kill. */
function playerAttributed(state, entity, now) {
  const data = entity.data || {};
  const pid = state.playerId;
  if (pid == null) return false;
  if (Number(data.thrownByPlayerUntil) >= now) return true;
  if (data.lastThrowerId != null && String(data.lastThrowerId) === String(pid)) return true;
  if (Number(data.energisedUntil) >= now && String(data.energisedBy) === String(pid)) return true;
  if (data.thrownBy === pid || data.thrownBy === 'player') return true;
  if (data.lastAttackerId != null && String(data.lastAttackerId) === String(pid)) return true;
  return false;
}

function lethalCollapse(entity) {
  entity.hull = 0;
  entity.alive = false;
}

function killWithRoom(state, bus, helpers, killer, entity, credited, now) {
  const data = (entity.data = entity.data || {});
  if (data.stageKillerConsumed === true || entity.alive === false) return false;
  data.stageKillerConsumed = true;
  const damage = Math.max(9999, (Number(entity.hullMax) || Number(entity.hull) || 60) * 4);
  let routed = false;
  if (helpers && typeof helpers.routeCombatDamage === 'function') {
    const packet = scalarHitToDamagePacket({
      damage,
      damageType: killer.damageType,
      pos: entity.pos,
      source: { kind: 'stage_killer', hazardId: killer.id },
    });
    packet.flags = { ignoreFriendlyFire: true, allowAnyTarget: true };
    routed = helpers.routeCombatDamage({
      attackerId: credited ? state.playerId : null,
      targetId: entity.id,
      packet,
      origin: { kind: 'stage_killer', id: killer.id },
    }) !== false;
  }
  if (!routed && entity.alive !== false) lethalCollapse(entity);

  const baseBounty = Number(data.bountyCr != null ? data.bountyCr : data.bounty) || 0;
  const bountyCr = credited
    ? (baseBounty > 0 ? Math.round(baseBounty * killer.bountyMult) : STAGE_KILLER_BASE_BOUNTY_CR)
    : 0;
  if (bus && typeof bus.emit === 'function') {
    bus.emit('stageKiller:kill', {
      killerId: killer.id, entityId: entity.id, line: killer.dryKillLine,
      bountyCr, playerCredited: credited, t: now,
    });
    bus.emit('audio:sfx', { id: killer.damageType === 'crush' ? 'crush_collapse' : 'burnout', pos: { x: entity.pos.x, z: entity.pos.z } });
    if (credited) {
      bus.emit('economy:grantCredits', { amount: bountyCr, reason: `stageKiller:${killer.id}`, label: 'ROOM KILL' });
      bus.emit('toast', { text: killer.dryKillLine, kind: 'info', ttl: 3.2 });
    }
  }
  const bag = worldBag(state);
  bag.kills[killer.id] = (bag.kills[killer.id] || 0) + 1;
  return true;
}

function burnPlayer(state, bus, helpers, killer, player, dps, dt, now) {
  if (!player || player.alive === false) return;
  const damage = dps * dt;
  if (!(damage > 0)) return;
  if (helpers && typeof helpers.routeCombatDamage === 'function') {
    const packet = scalarHitToDamagePacket({
      damage,
      damageType: killer.damageType,
      pos: player.pos,
      source: { kind: 'stage_killer', hazardId: killer.id },
    });
    packet.flags = { ignoreFriendlyFire: true, allowAnyTarget: true };
    helpers.routeCombatDamage({
      attackerId: null, targetId: player.id, packet,
      origin: { kind: 'stage_killer', id: killer.id },
    });
  } else if (Number.isFinite(player.hull)) {
    player.hull = Math.max(0, player.hull - damage);
  }
  const bag = worldBag(state);
  const warnKey = `_warned_${killer.id}`;
  if (!bag.discovered[warnKey] && bus && typeof bus.emit === 'function') {
    bag.discovered[warnKey] = true;
    bus.emit('toast', { text: `${killer.name} — the room is killing you. Pull out.`, kind: 'warn', ttl: 3.0 });
  }
}

// —— sinkhole: exponential inward pull plus tangential swirl. Inside the kill radius the
// hole consumes ships outright; the player takes heavy crush and a warning instead.
function tickSinkhole(state, bus, helpers, killer, bodies, dt, now) {
  for (const body of bodies) {
    if (!body.vel || !Number.isFinite(body.vel.x)) continue;
    const dx = killer.center.x - body.pos.x;
    const dz = killer.center.z - body.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const falloff = Math.exp((killer.outerRadius - d) / killer.outerRadius);
    const mass = Math.max(1, body.mass || 1);
    const nx = dx / d;
    const nz = dz / d;
    // Tangential spin: perpendicular to the inward pull, one consistent handedness.
    const tx = -nz;
    const tz = nx;
    shove(body, (nx * killer.pullAccel + tx * killer.spinAccel) * falloff * dt * mass,
      (nz * killer.pullAccel + tz * killer.spinAccel) * falloff * dt * mass, 'stageKiller:sinkhole');
    if (d <= killer.killRadius) {
      if (isPlayerEntity(state, body)) {
        burnPlayer(state, bus, helpers, killer, body, killer.playerCrushDps, dt, now);
      } else if (body.type === 'ship' || isHostile(body)) {
        killWithRoom(state, bus, helpers, killer, body, playerAttributed(state, body, now), now);
      }
    }
  }
}

// —— planet_limb: atmospheric drag and rising re-entry heat. Bodies inside the burn band at
// speed, or anything in the kill radius, ignite in a streak and burn up.
function tickPlanetLimb(state, bus, helpers, killer, bodies, dt, now) {
  for (const body of bodies) {
    if (!body.vel || !Number.isFinite(body.vel.x)) continue;
    const data = (body.data = body.data || {});
    const d = Math.hypot(killer.center.x - body.pos.x, killer.center.z - body.pos.z) || 1;
    const drag = Math.max(0, 1 - killer.dragPerS * dt);
    body.vel.x *= drag;
    body.vel.z *= drag;
    data.reentryHeat = (Number(data.reentryHeat) || 0) + killer.heatPerS * dt;
    if (data.reentryHeat >= killer.heatStreakAt && data.reentryStreaked !== true) {
      data.reentryStreaked = true;
      if (bus && typeof bus.emit === 'function') {
        bus.emit('presentation:vfxCue', { id: 'thermal.mark', kind: 'thermalMark', targetId: body.id,
          pos: { x: body.pos.x, z: body.pos.z }, radius: (body.radius || 8) * 2, life: 0.9, color: '#ff8a30' });
      }
    }
    const speed = Math.hypot(body.vel.x, body.vel.z);
    const burnBand = killer.killRadius * killer.burnBandMult;
    const burning = d <= killer.killRadius || (d <= burnBand && speed >= killer.burnSpeedWuS);
    if (!burning) continue;
    if (isPlayerEntity(state, body)) {
      burnPlayer(state, bus, helpers, killer, body, killer.playerHeatDps, dt, now);
    } else if (body.type === 'ship' || isHostile(body)) {
      killWithRoom(state, bus, helpers, killer, body, playerAttributed(state, body, now), now);
    }
  }
}

// —— star_corona: cook heat accumulates inside the outer band; every 14 s the flare pushes
// outward and surges heat. Bodies inside the kill radius or cooked past threshold cook out.
function tickStarCorona(state, bus, helpers, killer, bodies, dt, now) {
  const flareBeat = Math.floor(now / killer.flarePeriodS);
  const bag = worldBag(state);
  const flareKey = `_flare_${killer.id}`;
  const freshFlare = bag.discovered[flareKey] !== flareBeat;
  if (freshFlare) bag.discovered[flareKey] = flareBeat;
  for (const body of bodies) {
    if (!body.vel || !Number.isFinite(body.vel.x)) continue;
    const data = (body.data = body.data || {});
    const dx = body.pos.x - killer.center.x;
    const dz = body.pos.z - killer.center.z;
    const d = Math.hypot(dx, dz) || 1;
    let heat = (Number(data.coronaHeat) || 0) + killer.heatPerS * dt;
    if (freshFlare) {
      heat += killer.flareHeatSurge;
      const mass = Math.max(1, body.mass || 1);
      shove(body, (dx / d) * killer.flarePushAccel * mass * 0.5, (dz / d) * killer.flarePushAccel * mass * 0.5, 'stageKiller:coronaFlare');
      if (isPlayerEntity(state, body) && bus && typeof bus.emit === 'function') {
        bus.emit('presentation:vfxCue', { id: 'thermal.mark', kind: 'thermalMark', targetId: body.id,
          pos: { x: body.pos.x, z: body.pos.z }, radius: (body.radius || 8) * 3, life: 0.8, color: '#ffb03a' });
      }
    }
    data.coronaHeat = heat;
    const cooked = d <= killer.killRadius || heat >= killer.cookThreshold;
    if (!cooked) continue;
    if (isPlayerEntity(state, body)) {
      burnPlayer(state, bus, helpers, killer, body, killer.playerHeatDps, dt, now);
    } else if (body.type === 'ship' || isHostile(body)) {
      killWithRoom(state, bus, helpers, killer, body, playerAttributed(state, body, now), now);
    }
  }
}

const TICK_BY_ID = Object.freeze({
  sinkhole: tickSinkhole,
  planet_limb: tickPlanetLimb,
  star_corona: tickStarCorona,
});

/**
 * Fixed-step entry, wired from environmentalMachinery.update right beside the arena sites.
 * Adventure only; silent in Swarm, silent outside the killer's sector, docked-safe.
 */
export function updateStageKillers(state, bus, dt, helpers) {
  if (!state || state.mode !== 'flight') return;
  const run = state.run;
  if (run && run.kind === 'survival') return;
  const sectorId = state.world && state.world.currentSectorId;
  if (!sectorId) return;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (!player || !player.pos) return;
  const docked = !!(state.ui && (state.ui.docked === true || state.ui.dockedStationId != null));
  if (docked) return;

  const now = Number(state.simTime) || 0;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 1 / 60;
  const bag = worldBag(state);
  for (const killer of STAGE_KILLERS) {
    if (killer.sectorId !== sectorId) continue;
    const bodies = dynamicBodiesNear(state, killer.center, killer.outerRadius);
    if (!bodies.length) continue;
    if (bag.discovered[killer.id] !== true) {
      bag.discovered[killer.id] = true;
      if (bus && typeof bus.emit === 'function') {
        bus.emit('stageKiller:discovered', { killerId: killer.id, name: killer.name, t: now });
      }
    }
    const tick = TICK_BY_ID[killer.id];
    if (tick) tick(state, bus, helpers, killer, bodies, step, now);
  }
}

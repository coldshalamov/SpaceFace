import { COMMODITY_BY_ID } from '../data/commodities.js';
import { ENEMY_BY_ID } from '../data/enemies.js';
import { deepFreeze } from '../data/encounters/catalog.js';
import { isPlayerWanted } from './heat.js';

// In ascending worth order. The first ship in each roster is the identity anchor.
export const YARD_RAID_ROUNDS = deepFreeze([
  {
    id: 'yard_knock_knock',
    shapeId: 'yard_knock_knock',
    minWorth: 1500,
    wantedWorth: null,
    crew: 'Claim Jumpers',
    crewWord: 'Jumpers',
    arrivalLine: 'JUMPER: Nice rock. Somebody should mind it.',
    ships: [['reaver_pirate', 1], ['wasp_swarmer', 3]],
  },
]);

export const YARD_RAID_RULES = Object.freeze({
  telegraphS: 3,
  retreatR: 2400,
  retreatHoldS: 12,
  deadlineS: 240,
  spawnRingWu: 700,
  machineWorthCr: 400,
  cooldownS: 600,
});

export function pickYardRound(worth, { wanted = false } = {}) {
  for (let i = YARD_RAID_ROUNDS.length - 1; i >= 0; i--) {
    const round = YARD_RAID_ROUNDS[i];
    const threshold = wanted && round.wantedWorth != null ? round.wantedWorth : round.minWorth;
    if (worth >= threshold) return round;
  }
  return null;
}

function storeWorth(store) {
  let total = 0;
  for (const [id, qty] of Object.entries(store || {})) {
    total += qty * (COMMODITY_BY_ID.get(id)?.basePrice ?? 0);
  }
  return total;
}

export function yardWorth(site) {
  let worth = (site.machines?.length ?? 0) * YARD_RAID_RULES.machineWorthCr;
  for (const lane of site.laneStores || []) worth += storeWorth(lane.store);
  return worth + storeWorth(site.exportBuffer);
}

function rockPosition(state, site) {
  return state.entities.get(site.asteroidId)?.pos ?? site.anchor;
}

function crewSize(round) {
  return round.ships.reduce((total, [, count]) => total + count, 0);
}

export function startYardRaid({ state, director }, siteId, { roundId = null } = {}) {
  const site = state.sites?.byId?.[siteId];
  if (!site) return { ok: false, reason: 'no_site' };
  if (Number.isFinite(site.lastRaidAt) && state.simTime - site.lastRaidAt < YARD_RAID_RULES.cooldownS) {
    return { ok: false, reason: 'cooldown' };
  }
  const round = roundId
    ? YARD_RAID_ROUNDS.find(r => r.id === roundId)
    : pickYardRound(yardWorth(site), { wanted: isPlayerWanted(state) });
  if (!round) return { ok: false, reason: 'too_small' };
  const anchor = rockPosition(state, site);
  if (!anchor) return { ok: false, reason: 'no_site' };
  // The director normally admits a squad with just one free slot. Wait for the whole crew.
  if (director.helpers?.spawnBudget?.available?.() < crewSize(round)) {
    return { ok: false, reason: 'spawn_cap' };
  }
  const result = director.requestAuthoredEncounter({
    shapeId: round.shapeId,
    encounterId: `yard-raid:${siteId}:${Math.floor(state.simTime)}`,
    sectorId: site.sectorId,
    anchor,
    data: { siteId, roundId: round.id },
    force: true,
  });
  if (result.ok && !result.reused) site.lastRaidAt = state.simTime;
  return result;
}

export const yardRaid = {
  fire(d, live, state) {
    const site = state.sites?.byId?.[live.data.siteId];
    if (!site || site.sectorId !== live.sectorId) return d.abort(live, 'no_site');
    const rock = rockPosition(state, site);
    if (!rock) return d.abort(live, 'no_site');
    const round = YARD_RAID_ROUNDS.find(r => r.shapeId === live.shapeId);
    if (!round) return d.abort(live, 'no_round');
    live.anchor = { x: rock.x, z: rock.z };
    const offset = d.stream(live, 'yard')() * 2 * Math.PI;
    const step = 2 * Math.PI / crewSize(round);
    const ships = [];
    for (const [archetype, count] of round.ships) {
      for (let i = 0; i < count; i++) {
        const angle = offset + ships.length * step;
        ships.push({
          ...live.plan.ships[0],
          archetype,
          combatDoctrineId: ENEMY_BY_ID.get(archetype)?.combatDoctrineId || null,
          compositionRole: ships.length === 0 ? 'identity_anchor' : 'light',
          passive: true,
          pos: {
            x: rock.x + YARD_RAID_RULES.spawnRingWu * Math.cos(angle),
            z: rock.z + YARD_RAID_RULES.spawnRingWu * Math.sin(angle),
          },
        });
      }
    }
    const ids = d.spawnShips(live, ships);
    if (ids.length !== ships.length) return d.abort(live, 'no_budget');
    live.phase = 'staging';
    live.data.initialCount = ids.length;
    live.data.telegraphEndsAt = d.now() + YARD_RAID_RULES.telegraphS;
    live.data.awaySince = null;
    live.deadlineAt = d.now() + YARD_RAID_RULES.deadlineS;
    d.say(live, 'alert', round.arrivalLine, null, { primary: true, literal: true });
  },
  tick(d, live, state, now) {
    return tickClaimDefense(d, live, now, YARD_RAID_RULES.retreatR, YARD_RAID_RULES.retreatHoldS);
  },
};

// Both claim threats and yard raids ask the pilot to hold the ground around the anchor.
export function tickClaimDefense(d, live, now, retreatR, retreatHoldS) {
  const p = d.player();
  if (!p) {
    if (live.data.missingPlayerSince == null) live.data.missingPlayerSince = now;
    if (now - live.data.missingPlayerSince >= 10) return d.abort(live, 'no_player');
    return;
  }
  live.data.missingPlayerSince = null;
  if (p.alive === false) return d.resolve(live, 'destroyed');
  if (live.phase === 'staging') {
    if (now < live.data.telegraphEndsAt) return;
    d.setPassive(live, false);
    live.phase = 'conflict';
    return;
  }
  const alive = d.aliveCount(live);
  if (alive === 0) return d.resolve(live, 'defended');
  const dx = p.pos.x - live.anchor.x;
  const dz = p.pos.z - live.anchor.z;
  if (dx * dx + dz * dz > retreatR * retreatR) {
    if (live.data.awaySince == null) live.data.awaySince = now;
    if (now - live.data.awaySince >= retreatHoldS) {
      d.despawnAll(live, 12);
      return d.resolve(live, 'retreated');
    }
  } else {
    live.data.awaySince = null;
  }
  if (now >= live.deadlineAt) {
    d.despawnAll(live, 12);
    return d.resolve(live, alive < (live.data.initialCount || live.ids.length) ? 'partial' : 'timeout');
  }
}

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
  const rock = state.entities.get(site.asteroidId);
  // Continue can recycle the old entity id before the anchor repair pass.
  if (site.yardRaid && rock?.data?.siteId !== site.id) return site.anchor;
  return rock?.pos ?? site.anchor;
}

function crewSize(round) {
  return round.ships.reduce((total, [, count]) => total + count, 0);
}

export function startYardRaid({ state, director }, siteId, { roundId = null } = {}) {
  const site = state.sites?.byId?.[siteId];
  if (!site) return { ok: false, reason: 'no_site' };
  if (site.yardRaid) return { ok: false, reason: 'in_progress' };
  if (Number.isFinite(site.lastRaidAt) && state.simTime - site.lastRaidAt < YARD_RAID_RULES.cooldownS) {
    return { ok: false, reason: 'cooldown' };
  }
  const round = roundId
    ? YARD_RAID_ROUNDS.find(r => r.id === roundId)
    : pickYardRound(yardWorth(site), { wanted: isPlayerWanted(state) });
  if (!round) return { ok: false, reason: 'too_small' };
  return requestRaid(director, state, site, round, `yard-raid:${siteId}:${Math.floor(state.simTime)}`);
}

function requestRaid(director, state, site, round, encounterId) {
  const anchor = rockPosition(state, site);
  if (!anchor) return { ok: false, reason: 'no_site' };
  // The director normally admits a squad with just one free slot. Wait for the whole crew.
  const needed = crewSize(round) - (site.yardRaid?.defeated.length ?? 0);
  if (director.helpers?.spawnBudget?.available?.() < needed) {
    return { ok: false, reason: 'spawn_cap' };
  }
  return director.requestAuthoredEncounter({
    shapeId: round.shapeId,
    encounterId,
    sectorId: site.sectorId,
    anchor,
    data: { siteId: site.id, roundId: round.id },
    force: true,
  });
}

// Validate once on Continue. Only roster slots, never live ship ids, survive a load.
export function restoredYardRaids(state) {
  const pending = new Map();
  for (const id of state.sites?.order || []) {
    const site = state.sites.byId[id];
    const raid = site?.yardRaid;
    if (!raid) continue;
    const round = YARD_RAID_ROUNDS.find(r => r.id === raid?.roundId);
    const count = round && crewSize(round);
    if (!round || !Number.isFinite(raid.startedAt) || raid.startedAt < 0 || raid.startedAt > state.simTime
        || raid.encounterId !== `yard-raid:${id}:${Math.floor(raid.startedAt)}`
        || !Array.isArray(raid.defeated) || raid.defeated.length > count
        || raid.defeated.some(slot => !Number.isInteger(slot) || slot < 0 || slot >= count)
        || new Set(raid.defeated).size !== raid.defeated.length) {
      delete site.yardRaid;
      continue;
    }
    pending.set(id, round);
  }
  return pending;
}

// Re-admit the original round even if the stock that qualified it has since moved.
export function resumeYardRaids(state, director, pending) {
  if (!director || state.mode !== 'flight' || state.player?.flags?.docked || state.ui?.docked
      || !director.player()?.alive) return;
  for (const [id, round] of pending) {
    const site = state.sites?.byId?.[id];
    if (!site?.yardRaid) {
      pending.delete(id);
      continue;
    }
    if (state.world?.currentSectorId !== site.sectorId) continue;
    const result = requestRaid(director, state, site, round, site.yardRaid.encounterId);
    if (result.ok || !site.yardRaid) pending.delete(id);
  }
}

// One route per director, looking up the current live set rather than retaining
// a pre-Continue encounter. Recovery can revive the player before the next tick.
const deathRoutes = new WeakSet();

function routePlayerDeath(director) {
  if (deathRoutes.has(director)) return;
  deathRoutes.add(director);
  director.bus.on('player:death', () => {
    for (const live of Object.values(director.state.encounterDirector?.live || {})) {
      if (live.script === 'yardRaid') director.resolve(live, 'destroyed');
    }
  });
}

export const yardRaid = {
  fire(d, live, state) {
    const site = state.sites?.byId?.[live.data.siteId];
    if (!site || site.sectorId !== live.sectorId) return d.abort(live, 'no_site');
    const rock = rockPosition(state, site);
    if (!rock) return d.abort(live, 'no_site');
    const round = YARD_RAID_ROUNDS.find(r => r.shapeId === live.shapeId);
    if (!round) return d.abort(live, 'no_round');
    const raid = site.yardRaid ?? {
      encounterId: live.id, roundId: round.id, startedAt: d.now(), defeated: [], awaySince: null,
    };
    if (raid.encounterId !== live.id) return d.abort(live, 'in_progress');
    live.anchor = { x: rock.x, z: rock.z };
    const offset = d.stream(live, 'yard')() * 2 * Math.PI;
    const step = 2 * Math.PI / crewSize(round);
    const staging = d.now() < raid.startedAt + YARD_RAID_RULES.telegraphS;
    const ships = [];
    const slots = [];
    let slot = 0;
    for (const [archetype, count] of round.ships) {
      for (let i = 0; i < count; i++, slot++) {
        if (raid.defeated.includes(slot)) continue;
        slots.push(slot);
        const angle = offset + slot * step;
        ships.push({
          ...live.plan.ships[0],
          archetype,
          combatDoctrineId: ENEMY_BY_ID.get(archetype)?.combatDoctrineId || null,
          compositionRole: slot === 0 ? 'identity_anchor' : 'light',
          passive: staging,
          pos: {
            x: rock.x + YARD_RAID_RULES.spawnRingWu * Math.cos(angle),
            z: rock.z + YARD_RAID_RULES.spawnRingWu * Math.sin(angle),
          },
        });
      }
    }
    const ids = d.spawnShips(live, ships);
    if (ids.length !== ships.length) return d.abort(live, 'no_budget');
    live.phase = staging ? 'staging' : 'conflict';
    live.data.initialCount = crewSize(round);
    live.data.slotById = Object.fromEntries(ids.map((id, i) => [id, slots[i]]));
    live.data.telegraphEndsAt = raid.startedAt + YARD_RAID_RULES.telegraphS;
    live.data.awaySince = Number.isFinite(raid.awaySince) ? raid.awaySince : null;
    live.deadlineAt = raid.startedAt + YARD_RAID_RULES.deadlineS;
    routePlayerDeath(d);
    if (!site.yardRaid) {
      site.yardRaid = raid;
      d.say(live, 'alert', round.arrivalLine, null, { primary: true, literal: true });
    }
  },
  event(d, live, state, name, payload) {
    if (name !== 'squadKill') return;
    const raid = state.sites.byId[live.data.siteId]?.yardRaid;
    const slot = live.data.slotById[payload.id];
    if (raid?.encounterId === live.id && slot != null && !raid.defeated.includes(slot)) raid.defeated.push(slot);
  },
  retire(d, live, state, reason) {
    const site = state.sites?.byId?.[live.data.siteId];
    if (reason !== 'terminal' || !live.data.initialCount || site?.yardRaid?.encounterId !== live.id) return;
    delete site.yardRaid;
    site.lastRaidAt = d.now();
  },
  tick(d, live, state, now) {
    tickClaimDefense(d, live, now, YARD_RAID_RULES.retreatR, YARD_RAID_RULES.retreatHoldS);
    const raid = state.sites.byId[live.data.siteId]?.yardRaid;
    if (raid?.encounterId === live.id) raid.awaySince = live.data.awaySince;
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

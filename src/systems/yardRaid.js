import { COMMODITY_BY_ID } from '../data/commodities.js';
import { ENEMY_BY_ID } from '../data/enemies.js';
import { deepFreeze } from '../data/encounters/catalog.js';
import { RAID_RULES, SITE_MACHINE_BY_ID } from '../data/sites.js';
import { isPlayerWanted } from './heat.js';
import { builderRaidWearScale } from '../data/pilotWork.js';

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

// A lost round switches the best machine off for this long (sim seconds). The
// stock share is RAID_RULES.lootShare x builderRaidWearScale(state) — one fifth
// of every stocked good, a tenth for a pilot with the builder skill.
export const YARD_RAID_DOWN_S = 600;

/**
 * What a lost raid costs, applied by the site owner: asteroidSites listens for
 * 'yard:raidLost' and calls this; PLAY-YARD-ALARM's absent rule emits the same
 * event. The raid script never writes site state itself. A fifth of every good
 * in the lane stores and the export buffer goes, and the highest-rung installed
 * machine (never the Spike — its ladder is null) is switched off for
 * YARD_RAID_DOWN_S of sim time. Nothing is deleted: a store key reaching 0 is
 * the only removal, and the machine record rides on with raidDownUntil.
 * Returns the applied loss, or null when the round or site is unknown.
 */
export function applyYardRaidLoss(host, state, { siteId, roundId } = {}) {
  const round = YARD_RAID_ROUNDS.find((r) => r.id === roundId);
  const site = state?.sites?.byId?.[siteId];
  if (!round || !site) return null;
  const share = RAID_RULES.lootShare * builderRaidWearScale(state);
  const takenByGood = new Map();
  const takeFrom = (store) => {
    if (!store || typeof store !== 'object') return;
    for (const goodId of Object.keys(store).sort()) {
      const qty = Number(store[goodId]);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const loot = Math.floor(qty * share);
      if (loot <= 0) continue;
      const left = qty - loot;
      if (left <= 0) delete store[goodId]; else store[goodId] = left;
      takenByGood.set(goodId, (takenByGood.get(goodId) || 0) + loot);
    }
  };
  for (const lane of site.laneStores || []) takeFrom(lane?.store);
  takeFrom(site.exportBuffer);

  let machine = null;
  let machineDef = null;
  for (const m of site.machines || []) {
    const def = SITE_MACHINE_BY_ID.get(m.defId);
    if (!def || def.ladder == null) continue;
    if (!machine || def.ladder > machineDef.ladder
      || (def.ladder === machineDef.ladder && m.id < machine.id)) {
      machine = m;
      machineDef = def;
    }
  }
  if (machine) machine.raidDownUntil = (Number(state.simTime) || 0) + YARD_RAID_DOWN_S;

  let topGood = null;
  for (const [goodId, n] of takenByGood) {
    if (!topGood || n > topGood.n) topGood = { goodId, n };
  }
  let line = null;
  if (topGood) {
    const goodName = COMMODITY_BY_ID.get(topGood.goodId)?.name || topGood.goodId;
    line = machine
      ? `${round.crewWord} took ${topGood.n} ${goodName}. ${machineDef.name} is off for now.`
      : `${round.crewWord} took ${topGood.n} ${goodName}.`;
  } else if (machine) {
    line = `${round.crewWord} hit the ${machineDef.name}. It is off for now.`;
  }
  if (line && typeof host?._ledger === 'function') {
    if (!Array.isArray(site.ledger)) site.ledger = [];
    host._ledger(site, 'bad', line);
  }
  return {
    siteId: site.id,
    roundId: round.id,
    taken: Object.fromEntries(takenByGood),
    machineId: machine?.id || null,
    line,
  };
}

// Announce a lost round once, before the resolve it belongs to. Guarded to
// yard raids (tickClaimDefense is shared with claim threats) and to this live
// encounter, so a death that settles twice can never charge the yard twice.
function emitRaidLost(d, live) {
  if (live?.script !== 'yardRaid' || live.data?.raidLostEmitted) return;
  // Pre-fire there is nothing to lose: fire() stamps initialCount only once
  // the crew is actually spawned, and retire() already gates its cleanup on
  // the same stamp — a sector jump or death before then cannot charge.
  if (!live.data?.initialCount) return;
  const { siteId, roundId } = live.data || {};
  if (!siteId || !roundId) return;
  live.data.raidLostEmitted = true;
  d.emit?.('yard:raidLost', { siteId, roundId });
}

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

export function crewSize(round) {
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
      if (live.script === 'yardRaid') {
        emitRaidLost(director, live);
        director.resolve(live, 'destroyed');
      }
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
  depart(d, live) {
    // Jumping sector mid-raid loses the round just like retreating in-sector:
    // charge once through the same guard, then the director's abort retires it.
    emitRaidLost(d, live);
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
  if (p.alive === false) {
    emitRaidLost(d, live);
    return d.resolve(live, 'destroyed');
  }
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
      emitRaidLost(d, live);
      return d.resolve(live, 'retreated');
    }
  } else {
    live.data.awaySince = null;
  }
  if (now >= live.deadlineAt) {
    d.despawnAll(live, 12);
    emitRaidLost(d, live);
    return d.resolve(live, alive < (live.data.initialCount || live.ids.length) ? 'partial' : 'timeout');
  }
}

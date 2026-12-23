// PLAY-YARD-ALARM: raiders coming for a claim are announced in time to answer
// them. asteroidSites owns every claim, so its update steps this once per
// second of sim time beside the winches. The alarm itself is host memory only
// (host._yardAlarm) — never saved. site.alarmUntil is the one saved trace, and
// the load path deletes it, so a load never resumes an alarm.
//
// Ending rules: arrive within 1,200 WU and the fight owns it (startYardRaid);
// a refused start drops the alarm in silence, never a loss. Docking, death or
// leaving the sector drops it in silence at no cost. Time out unanswered and
// the yard's own turrets may send the raiders home, or the loss lands through
// the same yard:raidLost event a lost fight emits. Nothing is raised or taken
// in a sector the pilot is not in.
import { SWARM_RULESET } from '../data/swarmRuleset.js';
import { isPlayerWanted } from './heat.js';
import { crewSize, pickYardRound, startYardRaid, yardWorth, YARD_RAID_ROUNDS } from './yardRaid.js';

export const YARD_ALARM_CHECK_S = 300;
export const YARD_ALARM_WINDOW_S = 45;
export const YARD_ALARM_ARRIVE_WU = 1200;
const STEP_S = 1;
const MIN_WORTH_CR = 1500;
const CLAIM_MIN_AGE_S = 900;
const RAID_COOLDOWN_S = 600;
const ALARM_COOLDOWN_S = 1800;
const EPS = 1e-9;

// The name a pilot reads: the number in the claim's id (site_7 -> Claim 7).
export function yardClaimNumber(siteId) {
  const match = /(\d+)\s*$/.exec(String(siteId ?? ''));
  return match ? Number(match[1]) : null;
}

function claimLabel(siteId) {
  const n = yardClaimNumber(siteId);
  return n != null ? `Claim ${n}` : 'your claim';
}

function playerEntity(state) {
  return state.entities?.get?.(state.playerId) || null;
}

function pilotDocked(state) {
  return !!(state.player?.flags?.docked || state.ui?.docked);
}

function rockPos(state, site) {
  return state.entities?.get?.(site.asteroidId)?.pos ?? site.anchor;
}

function ensureAlarmMem(host, state) {
  let mem = host._yardAlarm;
  if (!mem || typeof mem !== 'object' || !(mem.lastAlarmT instanceof Map)) {
    const simTime = Number(state.simTime) || 0;
    mem = {
      nextCheckT: simTime + YARD_ALARM_CHECK_S,
      nextStepT: 0,
      lastSimT: simTime,
      sectorId: state.world?.currentSectorId || null,
      sectorVisitUsed: false,
      live: null,
      // Per-claim last-alarm sim times. Survives sector visits and loads (it
      // lives on the host, not the save), so the 1,800 s rule holds across both.
      // A stamp not before the loaded clock is dropped: that alarm never happened.
      lastAlarmT: new Map(),
      sitesRef: state.sites || null,
    };
    host._yardAlarm = mem;
  }
  return mem;
}

// Every ending of an alarm: the saved trace goes and the strip clears. Silence
// (dock, death, jump, refused start) ends here too — it only means no charge.
function dropLive(host, state, mem) {
  if (!mem.live) return;
  const { siteId } = mem.live;
  mem.live = null;
  const site = state?.sites?.byId?.[siteId];
  if (site && site.alarmUntil != null) delete site.alarmUntil;
  host.bus?.emit?.('alert', { key: 'yard-alarm', action: 'clear' });
}

// Docking and dying end the alarm too. Their screens freeze the sim, so the
// once-a-second step never sees them: asteroidSites calls this from the events.
export function dropYardAlarm(host, state) {
  if (host?._yardAlarm) dropLive(host, state, host._yardAlarm);
}

// Nobody came. The claim's own turrets count two-for-one against the crew;
// short of that, the loss lands once through yard:raidLost.
function settleTimeout(host, state, mem, site, live, simTime) {
  const round = YARD_RAID_ROUNDS.find((r) => r.id === live.roundId);
  const turrets = (site.defenses || []).filter((d) => d?.kind === 'turret').length;
  if (round && turrets * 2 >= crewSize(round)) {
    if (typeof host._ledger === 'function') {
      host._ledger(site, 'good', 'Raiders came. The turrets sent them home.');
    }
    host.bus?.emit?.('alert', {
      key: 'yard-held',
      sev: 'info',
      text: 'Raiders came. The turrets sent them home.',
      ttl: 5,
    });
  } else {
    host.bus?.emit?.('yard:raidLost', { siteId: site.id, roundId: live.roundId });
    host.bus?.emit?.('alert', {
      key: 'yard-lost',
      sev: 'warn',
      text: `They got to ${claimLabel(site.id)}. Ledger has it.`,
      ttl: 5,
    });
  }
  site.lastRaidAt = simTime;
  dropLive(host, state, mem);
}

function stepLive(host, state, mem, simTime) {
  const live = mem.live;
  const site = state.sites?.byId?.[live.siteId];
  // The load path deleted alarmUntil (and a replaced sites tree loses the
  // claim): the alarm never resumes, and never charges.
  if (!site || site.alarmUntil !== live.endsT) {
    dropLive(host, state, mem);
    return;
  }
  const sectorId = state.world?.currentSectorId || null;
  if (!site.anchored || site.sectorId !== sectorId) {
    dropLive(host, state, mem);
    return;
  }
  const player = playerEntity(state);
  if (!player || player.alive === false || pilotDocked(state)) {
    dropLive(host, state, mem);
    return;
  }
  const rock = rockPos(state, site);
  if (rock && player.pos && Number.isFinite(player.pos.x) && Number.isFinite(player.pos.z)) {
    const dx = player.pos.x - rock.x;
    const dz = player.pos.z - rock.z;
    if (dx * dx + dz * dz <= YARD_ALARM_ARRIVE_WU * YARD_ALARM_ARRIVE_WU) {
      const director = host._registry?.get?.('encounterDirector') || null;
      if (director) {
        startYardRaid({ state, director }, live.siteId, { roundId: live.roundId });
      }
      // Started or refused (spawn budget, a fight already running): either
      // way the alarm is over. A refusal is silence, never a loss.
      dropLive(host, state, mem);
      return;
    }
  }
  if (simTime + EPS >= live.endsT) settleTimeout(host, state, mem, site, live, simTime);
}

function maybeRaise(host, state, mem, sectorId, simTime) {
  if (mem.sectorVisitUsed) return;
  if (state.mode !== 'flight') return;
  if (state.run?.ruleset === SWARM_RULESET) return;
  const player = playerEntity(state);
  if (!player || player.alive === false || pilotDocked(state)) return;
  const liveEncounters = state.encounterDirector?.live;
  if (liveEncounters && Object.keys(liveEncounters).length > 0) return;
  const sites = state.sites;
  if (!sites?.byId || !Array.isArray(sites.order)) return;

  let best = null;
  let bestWorth = -Infinity;
  for (const id of sites.order) {
    const site = sites.byId[id];
    if (!site?.anchored || site.sectorId !== sectorId) continue;
    const worth = yardWorth(site);
    if (worth > bestWorth) {
      best = site;
      bestWorth = worth;
    }
  }
  if (!best || bestWorth < MIN_WORTH_CR) return;
  if (simTime - (Number(best.createdT) || 0) < CLAIM_MIN_AGE_S) return;
  if (Number.isFinite(best.lastRaidAt) && simTime - best.lastRaidAt < RAID_COOLDOWN_S) return;
  const lastAlarm = mem.lastAlarmT.get(best.id);
  if (Number.isFinite(lastAlarm) && simTime - lastAlarm < ALARM_COOLDOWN_S) return;
  const round = pickYardRound(bestWorth, { wanted: isPlayerWanted(state) });
  if (!round) return;

  const endsT = simTime + YARD_ALARM_WINDOW_S;
  mem.live = { siteId: best.id, roundId: round.id, endsT };
  mem.sectorVisitUsed = true;
  mem.lastAlarmT.set(best.id, simTime);
  best.alarmUntil = endsT;
  host.bus?.emit?.('alert', {
    key: 'yard-alarm',
    sev: 'warn',
    text: `Raiders at ${claimLabel(best.id)}.`,
    ttl: Infinity,
    barS: YARD_ALARM_WINDOW_S,
  });
}

export function stepYardAlarm(host, state) {
  if (!host || !state || state.timeScale === 0) return;
  const simTime = Number(state.simTime) || 0;
  const mem = ensureAlarmMem(host, state);

  // A load or new game replaced the sites tree, or the clock ran backwards:
  // fresh visit, no resumed alarm. Looked for BEFORE the one-second gate, whose
  // next-step time belongs to the old run - behind it nothing would run until
  // the loaded clock caught up.
  if (state.sites !== mem.sitesRef || simTime < mem.lastSimT) {
    mem.sitesRef = state.sites || null;
    dropLive(host, state, mem);
    mem.sectorVisitUsed = false;
    mem.nextCheckT = simTime + YARD_ALARM_CHECK_S;
    mem.nextStepT = 0;
    for (const [siteId, raisedT] of mem.lastAlarmT) {
      if (raisedT >= simTime) mem.lastAlarmT.delete(siteId);
    }
  }
  mem.lastSimT = simTime;
  if (simTime + EPS < mem.nextStepT) return;
  mem.nextStepT = simTime + STEP_S;

  // Entering a sector (or leaving it) starts a fresh visit; a live alarm
  // raised in the old sector is dropped in silence.
  const sectorId = state.world?.currentSectorId || null;
  if (sectorId !== mem.sectorId) {
    dropLive(host, state, mem);
    mem.sectorId = sectorId;
    mem.sectorVisitUsed = false;
    mem.nextCheckT = simTime + YARD_ALARM_CHECK_S;
  }
  if (host._worldRestoreActive) return;

  if (mem.live) {
    stepLive(host, state, mem, simTime);
    return;
  }
  if (simTime + EPS < mem.nextCheckT) return;
  mem.nextCheckT = simTime + YARD_ALARM_CHECK_S;
  maybeRaise(host, state, mem, sectorId, simTime);
}

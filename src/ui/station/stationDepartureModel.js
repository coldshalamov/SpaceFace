// src/ui/station/stationDepartureModel.js — departure readiness + first-dock handoff projections.
// Pure state → chip/step records shared by the live "Orbital Command" shell (stationApp.js):
// the Undock tile's READY/CHECK/RISK summary, the Departure Check chips, and the 3-step
// Getting Started handoff. Live consumers import this module directly.
import { attackModifiersFromFit } from '../../combat/adventureAttackReaders.js';
import { effectivePilotRank } from '../../data/pilotAdventure.js';
import { SWARM_RANK_TRAITS } from '../../data/swarmRanks.js';
import { COMMODITY_BY_ID } from '../../data/commodities.js';
import { holdLots } from '../sim/custodyProjection.js';
import { isPlayerWanted } from '../../systems/heat.js';
import { WANTED_DOCKED_CLAUSE, wantedClearClause, wantedDockedHead, wantedKindText } from '../wantedReason.js';
import { prettyType } from './stationHubFormatters.js';
import { activeMissionCount, deskJobCount } from './stationMissionModel.js';
import { activeJobs, trackedJob } from '../trackedJob.js';
import { playerYardSummary } from './serviceQuotes.js';
import { firstDockHandoffVisible as showFirstDockHandoff } from '../../presentation/stationBerthStage.js';
import { openingTicketSettled } from '../../data/starterJobs.js';


function clamp01(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback == null ? 0 : fallback;
  return Math.max(0, Math.min(1, n));
}

function fmtPercent(frac) {
  return Math.round(clamp01(frac, 0) * 100) + '%';
}

function fmtDepartUnits(value) {
  if (!Number.isFinite(value)) return '0';
  return (Math.round(value * 10) / 10).toLocaleString('en-US');
}

function clipDepartureText(text) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  return raw.length > 42 ? raw.slice(0, 39) + '...' : raw;
}

function playerEntity(state) {
  return state && state.entities && state.entities.get && state.playerId != null
    ? state.entities.get(state.playerId)
    : null;
}


function departureTradeWaypointChip(state, waypoint) {
  if (!waypoint || waypoint.kind !== 'trade') return null;
  const commodityId = waypoint.commodityId;
  const commodity = commodityId ? COMMODITY_BY_ID.get(commodityId) : null;
  const commodityName = (commodity && commodity.name) ||
    String((waypoint.reason || '').replace(/^Sell\s+/i, '') || 'cargo');
  const rawLabel = waypoint.label || waypoint.stationName || waypoint.stationId || waypoint.sectorName || 'Trade destination';
  const destination = String(rawLabel).split(' · ')[0] || rawLabel;
  const cargo = state && state.player && state.player.cargo || {};
  const qty = commodityId ? Math.max(0, Math.floor(Number(cargo.items && cargo.items[commodityId]) || 0)) : 0;
  if (commodityId && qty <= 0) {
    return {
      kind: 'warn',
      label: 'Route',
      text: clipDepartureText(destination + ': no ' + commodityName + ' aboard'),
      targetTab: 'market',
      tradeMode: 'buy', commodityId, verb: 'Buy ' + commodityName,
    };
  }
  if (commodityId) {
    return {
      kind: 'ok',
      label: 'Route',
      text: clipDepartureText(destination + ': ' + fmtDepartUnits(qty) + 'u ' + commodityName),
      targetTab: 'market',
      actionLabel: 'Open Market to review route cargo',
    };
  }
  return {
    kind: 'info',
    label: 'Route',
    text: clipDepartureText(waypoint.reason || rawLabel),
    targetTab: 'market',
    actionLabel: 'Open Market to review route cargo',
  };
}

function departureMissionChip(state) {
  const jobs = activeJobs(state);
  const tracked = trackedJob(state);
  // A deliberately loaded trade route is the player's current intent — it outranks the
  // standing tracked-mission chip until the cargo is delivered.
  const tradeWaypoint = state && state.nav && state.nav.waypoint;
  if (tradeWaypoint && tradeWaypoint.kind === 'trade') {
    const tradeChip = departureTradeWaypointChip(state, tradeWaypoint);
    if (tradeChip) return tradeChip;
  }
  if (tracked) {
    return {
      kind: 'ok',
      label: 'Track',
      text: clipDepartureText(tracked.title || prettyType(tracked.type)),
      targetScreen: 'missionLog',
      actionLabel: 'Open Mission Log to review tracked job',
    };
  }
  if (jobs.length > 0) {
    const one = jobs.length === 1;
    return {
      kind: 'warn',
      label: 'Track',
      text: one ? '1 untracked job' : jobs.length + ' untracked jobs',
      targetScreen: 'missionLog',
      verb: 'Track a job',
    };
  }
  const waypoint = state && state.nav && state.nav.waypoint;
  if (waypoint) {
    const tradeChip = departureTradeWaypointChip(state, waypoint);
    if (tradeChip) return tradeChip;
    const label = waypoint.label || waypoint.reason || waypoint.stationName || waypoint.stationId || waypoint.sectorId || 'Nav guidance set';
    return {
      kind: 'info',
      label: 'Nav',
      text: clipDepartureText(label),
      targetScreen: 'missionLog',
      actionLabel: 'Open Mission Log to review objectives',
    };
  }
  return {
    kind: 'warn',
    label: 'Track',
    text: 'No tracked job',
    targetTab: 'missions',
    verb: 'Choose a job',
  };
}

function departureCargoChip(state) {
  const cargo = state && state.player && state.player.cargo || {};
  const cap = Number(cargo.capVolume);
  const used = Number(cargo.usedVolume);
  if (!(cap > 0)) return { kind: 'bad', label: 'Hold', text: 'No cargo data' };
  const safeUsed = Number.isFinite(used) ? Math.max(0, used) : 0;
  const free = Math.max(0, cap - safeUsed);
  const freeFrac = free / cap;
  const kind = free <= 0.1 ? 'bad' : (freeFrac < 0.18 ? 'warn' : 'ok');
  const lots = holdLots(state);
  const sealed = sealedHoldLine(state, lots);
  const prices = state.economy?.markets?.[state.ui?.dockedStationId];
  const lot = lots.find(row => row.sellableQty > 0 && COMMODITY_BY_ID.has(row.commodityId)
    && (!prices || Object.hasOwn(prices, row.commodityId)));
  const remedy = lot ? {
    targetTab: 'market', tradeMode: 'sell', commodityId: lot.commodityId,
    verb: 'Sell ' + COMMODITY_BY_ID.get(lot.commodityId).name,
  } : sealed ? { targetScreen: 'missionLog', verb: 'Review freight' } : {};
  // The hold is a slot bag (the head reads "Hold 3/12"): the check speaks slots too, not the
  // volume behind them ("240.4 units free" beside a 12-slot hold read as a different ship).
  const slotCount = Number(cargo.slotCount);
  if (Number.isFinite(slotCount) && slotCount > 0) {
    const usedSlots = Array.isArray(cargo.slots) ? cargo.slots.length : 0;
    const freeSlots = Math.max(0, slotCount - usedSlots);
    const slotKind = freeSlots <= 0 ? 'bad' : (freeSlots / slotCount < 0.18 ? 'warn' : 'ok');
    return {
      kind: slotKind,
      label: 'Hold',
      text: `${usedSlots} of ${slotCount} slots used` + (sealed ? ' · ' + sealed : ''),
      ...remedy,
    };
  }
  return {
    kind,
    label: 'Hold',
    text: fmtDepartUnits(free) + ' units free' + (sealed ? ' · ' + sealed : ''),
    ...remedy,
  };
}

/** Sealed contract freight, from the custody projection. Empty when the whole hold is yours. */
export function sealedHoldLine(state, lots = holdLots(state)) {
  const parts = [];
  for (const lot of lots) {
    if (!lot || lot.custody !== 'hold' || !(lot.qty > lot.sellableQty)) continue;
    const commodity = COMMODITY_BY_ID.get(lot.commodityId);
    const name = (commodity && commodity.name) || 'freight';
    // plain words: what is held for a job, not "0 of 8 Fuel Cells yours to sell"
    const heldForJob = lot.qty - lot.sellableQty;
    parts.push(`${heldForJob} ${name} held for a job`);
  }
  return parts.join('; ');
}

function departureFuelChip(state) {
  const fuel = state && state.fuel || {};
  const current = Number(fuel.current);
  const max = Number(fuel.max);
  if (!(max > 0)) return { kind: 'warn', label: 'Fuel', text: 'Unknown' };
  const frac = clamp01(current / max, 0);
  const kind = frac < 0.25 ? 'bad' : (frac < 0.45 ? 'warn' : 'ok');
  return {
    kind,
    label: 'Fuel',
    text: fmtPercent(frac) + ' · ' + fmtDepartUnits(current) + ' of ' + fmtDepartUnits(max),
    ...(kind === 'ok' ? {} : { targetTab: 'concourse', service: 'refuel', verb: 'Refuel' }),
  };
}

function departureHeatChip(state) {
  const heat = Number(state && state.player && state.player.heat);
  if (!isPlayerWanted({ player: { heat } })) return null;
  const clock = wantedClearClause(heat, { ...state, docked: true });
  // Docked while wanted: the heat row names the crime first in sentence case
  // ('Wanted for ramming <party> · hunters wait…'), read from the same
  // heatLastIncident record wantedKindText already prints; 'Wanted' alone with none.
  const text = clock === WANTED_DOCKED_CLAUSE
    ? wantedDockedHead(wantedKindText(null, state && state.player)) + clock
    : 'WANTED' + clock;
  return {
    kind: 'bad',
    label: 'Heat',
    text,
  };
}

function departureHullChip(state) {
  const ship = playerEntity(state);
  if (!ship || !(ship.hullMax > 0)) return { kind: 'warn', label: 'Hull', text: 'Unknown' };
  const frac = clamp01((ship.hull || 0) / ship.hullMax, 0);
  // The hull figure is read once, in the station's vitals. This chip only speaks when the hull is
  // unsafe to launch with, so a healthy ship shows no second Hull line.
  if (frac >= 0.7) return null;
  return {
    kind: frac < 0.35 ? 'bad' : 'warn',
    label: 'Hull',
    text: fmtPercent(frac) + ' · ' + fmtDepartUnits(ship.hull || 0) + ' of ' + fmtDepartUnits(ship.hullMax),
    targetTab: 'concourse',
    service: 'repair', verb: 'Repair hull',
  };
}

// A paid yard job is the one launch surface that actively loses value on undock: the station
// charged up front, and undocking aborts the job with no refund. The chip warns before the
// player commits; it never hard-blocks (warnings never do, here).
function departureYardChip(state) {
  const summary = playerYardSummary(state);
  if (!summary?.count || !summary.head) return null;
  const head = summary.head;
  const label = head.type === 'refuel' ? 'Refuel' : 'Repair';
  const started = head.status === 'active' && head.applied > 0;
  const pct = head.total > 0 ? Math.round(clamp01(head.applied / head.total, 0) * 100) : 0;
  const text = started
    ? `${label} ${pct}% — undock cancels the paid job`
    : `${label} paid, not started — undock cancels it`;
  return {
    kind: 'warn',
    label: 'Yard',
    text,
    targetTab: 'concourse',
    service: head.type === 'refuel' ? 'refuel' : 'repair', verb: 'Check yard',
  };
}

// Take one snapshot at the berth, compare only when the pilot asks to leave.
// A bought spare in the hold, a respec or an undone swap earns no interruption.
export function departureRig(state) {
  if (state?.ui?.dockedStationId !== 'station_helios') return null;
  const player = state.player;
  const pilot = player?.pilot;
  const ship = player?.ownedShips?.[player.activeShipIndex || 0];
  const traits = new Map(attackModifiersFromFit(ship));
  const rank = id => effectivePilotRank(pilot, id, traits.get(SWARM_RANK_TRAITS[id]) || 0);
  const has = id => pilot?.nodes?.includes(id) ? 1 : 0;
  return {
    punt: rank('bruiser_knockback') + has('bruiser_heavy_slugs'),
    bank: rank('gunner_bounce') + has('gunner_ricochet'),
    pierce: rank('gunner_pierce'),
    volley: rank('gunner_plus_shot') + rank('gunner_flame'),
    throw: rank('rigger_long_reel_rank') + rank('conjurer_strong_mind') + rank('conjurer_wide_mind_rank'),
  };
}

export function departureTrial(state, arrival) {
  if (!arrival) return null;
  const now = departureRig(state);
  return now && Object.keys(now).find(key => now[key] > arrival[key]) || null;
}

/** One chip per launch surface: tracked work, cargo hold, fuel, hull, yard job. */
export function departureReadinessChips(state) {
  return [
    departureMissionChip(state),
    departureCargoChip(state),
    departureFuelChip(state),
    departureHeatChip(state),
    departureHullChip(state),
    departureYardChip(state),
  ].filter(Boolean);
}

/** Undock-tile summary from the chips: worst chip wins; warnings never hard-block undock. */
export function departureReadinessSummary(chips) {
  const list = Array.isArray(chips) ? chips.filter(Boolean) : [];
  const issues = list.filter((chip) => chip.kind === 'bad' || chip.kind === 'warn');
  const hasBad = issues.some((chip) => chip.kind === 'bad');
  const hasWarn = issues.some((chip) => chip.kind === 'warn');
  const state = hasBad ? 'risk' : (hasWarn ? 'check' : 'ready');
  const status = hasBad ? 'RISK' : (hasWarn ? 'CHECK' : 'READY');
  const issueText = issues
    .map((chip) => (String(chip.label || 'Check') + ': ' + String(chip.text || '')).trim())
    .filter((text) => text.length > 2)
    .join('; ');
  const title = issueText
    ? 'Departure Check: ' + status + '. ' + issueText + '. Undock remains available.'
    : 'Departure Check: READY. Tracked work, cargo, fuel, and hull look serviceable.';
  return {
    state,
    status,
    label: '⏏ UNDOCK · ' + status,
    title,
    accessibleLabel: 'Undock. ' + title,
  };
}

/** Whether the opening docked route still owes the player the 3-step Getting Started strip. */
export function firstDockHandoffVisible(state, stationId) {
  return showFirstDockHandoff(state, stationId);
}

/** The sell → job → launch steps for the first-dock handoff strip. */
export function firstDockHandoffSteps(state = {}) {
  const ob = state.onboarding || {};
  const beatDoneAt = ob.beatDoneAt || {};
  const activeJobs = activeMissionCount(state);
  // The Jobs step asks for a job from the desk; the installed 47-A does not answer it.
  const missionDone = deskJobCount(state) > 0 || beatDoneAt.ticket != null || ob.finished === true;
  // FND-PLAY-ONE-OPENER: before Kessler's ticket is turned in it is the one
  // live job — the strip must not send the pilot to the board for an easy job.
  const openingPending = ob.active === true && ob.finished !== true
    && beatDoneAt.ticket == null && !openingTicketSettled(state);
  const departureChips = departureReadinessChips(state);
  const departure = departureReadinessSummary(departureChips);
  const hold = departureChips.find(c => c.label === 'Hold');
  const issue = departureChips.find(c => c.label === 'Yard')
    || departureChips.find(c => c.kind === 'bad') || departureChips.find(c => c.kind === 'warn');
  // FIRST HOUR (2026-11-21): the first dock is now the game's first objective, so "the dock beat
  // is done" no longer means anything was sold. The step reads the hold itself: something aboard
  // → sell it; nothing aboard → say so and open the prices (the click goes where the title says).
  const hasCargo = !!hold?.commodityId;
  const stats = state.player && state.player.stats;
  const sold = !!(stats && Number(stats.tradesCount) > 0);
  const marketDone = !hasCargo;
  const steps = [
    state.player?.cargo && {
      key: 'hold',
      label: 'Cargo',
      title: hasCargo ? hold.verb : (sold ? 'Cargo sold' : 'No cargo to sell here'),
      text: hasCargo
        ? 'Take it to the Market and sell it there.'
        : (sold
            ? 'Credits banked, hold clear for the next job.'
            : 'Your hold is empty. Open the Market to see what this port pays.'),
      kind: marketDone ? 'ok' : 'warn',
      done: marketDone,
      targetTab: 'market',
      tradeMode: hasCargo ? 'sell' : null, commodityId: hold?.commodityId, verb: hold?.verb,
    },
    Array.isArray(state.missions?.active) && {
      key: 'missions', verb: openingPending ? 'See the job' : 'Choose a job',
      label: 'Jobs',
      title: missionDone ? 'Job on the board' : openingPending ? "Kessler's job" : 'Take one easy job',
      text: missionDone
        ? (activeJobs === 1
            ? 'One job active and already on your nav.'
            : activeJobs + ' jobs active. Track the one you want next.')
        : openingPending
          ? 'Turn in the 47-A sample. Your next job posts after that.'
          : 'Accept a low-risk contract. Track puts it on your nav.',
      kind: missionDone ? 'ok' : 'warn',
      done: missionDone,
      targetTab: 'missions',
    },
    {
      key: 'departure', label: 'Launch',
      title: issue ? issue.label + ' · ' + issue.text : 'Ready to fly',
      text: issue?.service ? 'Check the quote on the service strip.' : issue ? 'Review before you leave.' : 'All checks clear.',
      kind: issue?.kind || 'ok',
      done: false,
      targetTab: issue?.targetTab || 'services',
      targetScreen: issue?.targetScreen,
      service: issue?.service, tradeMode: issue?.tradeMode, commodityId: issue?.commodityId,
      verb: issue?.verb || (issue ? 'Review launch' : 'Undock'),
    },
  ];
  return steps.filter(Boolean).map(step => ({ ...step, status: step.done ? 'Done' : 'Next' }));
}

// src/ui/station/stationDepartureModel.js — departure readiness + first-dock handoff projections.
// Pure state → chip/step records shared by the live "Orbital Command" shell (stationApp.js):
// the Undock tile's READY/CHECK/RISK summary, the Departure Check chips, and the 3-step
// Getting Started handoff. Live consumers import this module directly.
import { COMMODITIES } from '../../data/commodities.js';
import { projectCargoCustody } from '../sim/custodyProjection.js';
import { isPlayerWanted } from '../../systems/heat.js';
import { wantedClearClause } from '../wantedReason.js';
import { prettyType } from './stationHubFormatters.js';
import { stationTabLabel } from './stationHubModel.js';
import { activeMissionCount } from './stationMissionModel.js';
import { playerYardSummary } from './serviceQuotes.js';
import { sellableCargoQuantity } from '../../systems/cargoReservations.js';

const COMMODITY_BY_ID = new Map(COMMODITIES.map((c) => [c.id, c]));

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

function missionId(m) {
  return m && (m.id != null ? m.id : m.missionId);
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
      actionLabel: 'Open Market to load route cargo',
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
  const trackedId = state && state.ui && state.ui.trackedMissionId;
  const active = state && state.missions && Array.isArray(state.missions.active) ? state.missions.active : [];
  const activeJobs = active.filter((m) => m && (m.status == null || m.status === 'active'));
  const tracked = trackedId ? active.find((m) => missionId(m) === trackedId) : null;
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
  if (activeJobs.length > 0) {
    const one = activeJobs.length === 1;
    return {
      kind: 'warn',
      label: 'Track',
      text: one ? '1 untracked job' : activeJobs.length + ' untracked jobs',
      targetScreen: 'missionLog',
      actionLabel: one ? 'Open Mission Log to track the active job' : 'Open Mission Log to pick a tracked job',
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
    actionLabel: 'Open Missions to accept and track a job',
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
  const sealed = sealedHoldLine(state);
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
      targetTab: 'market',
      actionLabel: slotKind === 'ok' ? 'Open Market to review cargo' : 'Open Market to sell cargo',
    };
  }
  return {
    kind,
    label: 'Hold',
    text: fmtDepartUnits(free) + ' units free' + (sealed ? ' · ' + sealed : ''),
    targetTab: 'market',
    actionLabel: kind === 'ok' ? 'Open Market to review cargo' : 'Open Market to sell cargo',
  };
}

/** Sealed contract freight, from the custody projection. Empty when the whole hold is yours. */
export function sealedHoldLine(state) {
  const projection = projectCargoCustody(state);
  const parts = [];
  for (const lot of projection.lots) {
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
    targetTab: 'concourse',
    actionLabel: kind === 'ok' ? 'Open the Concourse to review launch supplies' : 'Open the Concourse to refuel',
  };
}

function departureHeatChip(state) {
  const heat = Number(state && state.player && state.player.heat);
  if (!isPlayerWanted({ player: { heat } })) return null;
  const clock = wantedClearClause(heat, { ...state, docked: true });
  return {
    kind: 'bad',
    label: 'Heat',
    text: 'WANTED' + clock,
    targetTab: 'concourse',
    actionLabel: 'Open the Concourse before you undock wanted',
  };
}

function departureHullChip(state) {
  const ship = playerEntity(state);
  if (!ship || !(ship.hullMax > 0)) return { kind: 'warn', label: 'Hull', text: 'Unknown' };
  const frac = clamp01((ship.hull || 0) / ship.hullMax, 0);
  const kind = frac < 0.35 ? 'bad' : (frac < 0.7 ? 'warn' : 'ok');
  return {
    kind,
    label: 'Hull',
    text: fmtPercent(frac) + ' · ' + fmtDepartUnits(ship.hull || 0) + ' of ' + fmtDepartUnits(ship.hullMax),
    targetTab: 'concourse',
    actionLabel: kind === 'ok' ? 'Open the Concourse to review ship readiness' : 'Open the Concourse to repair hull',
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
    actionLabel: 'Open the Concourse to watch the yard finish the job',
  };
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

function cargoUsedUnits(state) {
  const cargo = state && state.player && state.player.cargo || {};
  const used = Number(cargo.usedVolume);
  if (Number.isFinite(used) && used > 0) return used;
  const items = cargo.items || {};
  return Object.values(items).reduce((sum, qty) => sum + Math.max(0, Number(qty) || 0), 0);
}

/** Units aboard the pilot may actually sell here: sealed contract cargo (the 47-A sample a new
 *  pilot docks with) is not "what you hauled" and must not send them to sell it. */
function sellableCargoUnits(state) {
  const cargo = state && state.player && state.player.cargo || {};
  const ids = new Set(Object.keys(cargo.items || {}));
  for (const slot of (Array.isArray(cargo.slots) ? cargo.slots : [])) if (slot && slot.commodityId) ids.add(slot.commodityId);
  if (!ids.size) return cargoUsedUnits(state);
  let total = 0;
  for (const id of ids) {
    let qty = 0;
    try { qty = Number(sellableCargoQuantity(state, id)) || 0; } catch (_) { qty = Number(cargo.items && cargo.items[id]) || 0; }
    total += Math.max(0, qty);
  }
  return total;
}

function firstDockStoryIndex(state) {
  const story = state && state.story || {};
  const raw = story.beatIndex != null ? story.beatIndex :
    (story.currentBeatIndex != null ? story.currentBeatIndex : story.beat);
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** Whether the opening docked route still owes the player the 3-step Getting Started strip. */
export function firstDockHandoffVisible(state, stationId) {
  if (!state || !stationId) return false;
  const ob = state.onboarding || null;
  const beatDoneAt = ob && ob.beatDoneAt || {};
  const storyIndex = firstDockStoryIndex(state);
  const firstLoopOpen = !!ob && ob.active === true && ob.finished !== true;
  const earlyStory = storyIndex != null && storyIndex <= 1;
  if (ob && (ob.finished === true || beatDoneAt.choice != null)) return false;
  if (!firstLoopOpen && !earlyStory) return false;
  if (activeMissionCount(state) > 0 && beatDoneAt.dock != null) return false;
  return true;
}

// Launch readiness is about the SHIP, not about the job list: a "no tracked job" warning belongs to
// the Jobs step, so the launch sentence and its key must only ever speak for hull, fuel, heat or a
// paid yard job — otherwise the step sends the pilot to the board when the thing to fix is the hull.
const SHIP_ISSUE_LABELS = new Set(['Hull', 'Fuel', 'Heat', 'Yard']);

function shipIssueChip(chips) {
  const ship = (Array.isArray(chips) ? chips : []).filter((chip) => chip && SHIP_ISSUE_LABELS.has(chip.label));
  return ship.find((chip) => chip.kind === 'bad') || ship.find((chip) => chip.kind === 'warn') || null;
}

/** The ship problem in the check's own words: "Hull 41%", or the yard job's own sentence. */
function departureIssueClause(chips) {
  const issue = shipIssueChip(chips);
  if (!issue) return '';
  if (issue.label === 'Yard') return String(issue.text || '').trim();
  if (issue.label === 'Heat') return 'You are wanted at this berth';
  // "41% · 41 of 100" reads once, as "Hull 41%".
  const figure = String(issue.text || '').split(' · ')[0].trim();
  return figure ? `${issue.label} ${figure}` : '';
}

/** One sentence for a launch that is not ready: what is wrong, and that the fix is on this deck. */
function launchStepText(departure, chips) {
  const clause = departureIssueClause(chips);
  if (clause) {
    const wrong = departure.state === 'risk' ? 'Not safe to undock yet' : 'Check before you undock';
    return `${wrong}: ${clause}. Service the ship here, then undock.`;
  }
  // The ship reads fine, so the remaining warning is the job list, which the Jobs step owns.
  return 'The ship is ready. Take or track a job before you undock.';
}

function firstDockDepartureTarget(chips) {
  // A ship issue is fixed on this deck, where the service strip is; only a clean launch is a verb.
  if (shipIssueChip(chips)) return 'concourse';
  const issue = (Array.isArray(chips) ? chips : []).find((chip) => chip && (chip.kind === 'bad' || chip.kind === 'warn'));
  if (issue && issue.targetTab) return issue.targetTab;
  return 'services'; // no ship issue: the step's one verb is undock
}

/** The sell → job → launch steps for the first-dock handoff strip. */
export function firstDockHandoffSteps(state = {}) {
  const ob = state.onboarding || {};
  const beatDoneAt = ob.beatDoneAt || {};
  const activeJobs = activeMissionCount(state);
  const missionDone = activeJobs > 0 || beatDoneAt.choice != null || ob.finished === true;
  const departureChips = departureReadinessChips(state);
  const departure = departureReadinessSummary(departureChips);
  // FIRST HOUR (2026-11-21): the first dock is now the game's first objective, so "the dock beat
  // is done" no longer means anything was sold. The step reads the hold itself: something aboard
  // → sell it; nothing aboard → say so and open the prices (the click goes where the title says).
  const hasCargo = sellableCargoUnits(state) > 0;
  const stats = state.player && state.player.stats;
  const sold = !!(stats && Number(stats.tradesCount) > 0);
  const marketDone = !hasCargo;
  return [
    {
      // Sell path opens Market → Selling (trade desk), not the Hold manifest.
      key: 'hold',
      label: 'Cargo',
      title: hasCargo ? 'Sell what you hauled' : (sold ? 'Cargo sold — hold is clear' : 'Nothing to sell yet'),
      text: hasCargo
        ? 'Take it to the exchange and sell it there.'
        : (sold
            ? 'Credits banked, hold clear for the next run.'
            : 'Your hold is empty. Open the Market to see what this port pays.'),
      kind: marketDone ? 'ok' : 'warn',
      done: marketDone,
      targetTab: 'market',
      tradeMode: hasCargo ? 'sell' : null,
    },
    {
      key: 'missions',
      label: 'Jobs',
      title: missionDone ? 'Job on the board' : 'Take one easy job',
      text: missionDone
        ? (activeJobs === 1
            ? 'One job active and already on your nav.'
            : activeJobs + ' jobs active. Track the one you want next.')
        : 'Accept a nearby, low-risk contract. Track puts it on your nav.',
      kind: missionDone ? 'ok' : 'warn',
      done: missionDone,
      targetTab: 'missions',
    },
    {
      key: 'departure',
      label: 'Launch',
      title: departure.state === 'ready' ? 'Safe to undock' : 'Fix launch risks',
      // Say what is actually wrong, in the words the check itself uses ("Hull 41%", "Fuel 12%"):
      // the key beside this sentence services the ship, and the strip under it names the three
      // services, so the sentence does not have to repeat either.
      text: departure.state === 'ready'
        ? 'Fuel, hull and job all look good — undock when ready.'
        : launchStepText(departure, departureChips),
      kind: departure.state === 'risk' ? 'bad' : (departure.state === 'check' ? 'warn' : 'ok'),
      done: departure.state === 'ready' && missionDone,
      targetTab: firstDockDepartureTarget(departureChips),
    },
  ];
}

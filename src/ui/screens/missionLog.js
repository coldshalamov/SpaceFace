import { formatCredits } from '../../core/numberFormat.js';
import { authoredCinderRoute, cinderJournalAction, CINDER_TAG } from '../../missions/cinderRoute.js';
import { worksNextStep } from '../../data/worksContractWords.js';
import { patrolPaperworkAction, patrolContractBrief } from '../../missions/patrolPaperwork.js';
import { seedCharterOffer, SEED_CHARTER_STATION } from '../../systems/seedCharter.js';
import { cinderglassJobJournalReceipt } from '../../features/cinderglassJob/integration.js';
import { setLocalizedTextTemplate } from '../../localization/domBridge.js';
import { COUNTERWEIGHT_EVENTS } from '../../features/counterweightCircuit/definition.js';
// src/ui/screens/missionLog.js — In-flight mission log.
// Shows all active + recently completed missions with progress, timer, reward, and a Track word.
// READ-ONLY on state; emits ui:trackMission + ui:abandonMission (+ career origin/ladder intents)
// intents only (§5, §0.6). No career progression or owner writes from this surface.
//
// A TRACING BEAM (design/frontend/ORRERY.md §6 Meta): the hang is one beam — the current action at
// its head, every active contract a node on it with its progress lit down the beam below the node,
// the Hand on the chosen node, the career paths and the settled receipts further down. The chosen
// contract opens on the stage as a reading (its name, next step, payout, terms as a ledger of caps
// and values) beside a dial of its progress and its clock; its verbs are words, Track the one Lamp
// Key while the contract is not yet tracked, Abandon red only where the player reaches it. No style
// block here: the composition is src/ui/orrery/archiveLayouts.js, the dial archiveInstruments.js.
//
// Export: missionLogScreen  (id 'missionLog').

import {
  STATION_INFO, SECTOR_BY_ID, fmtTime, titleCaseWords, prettyType, cmdtyName,
  destStationName, contractSectorName, inSector, objectiveText, registryContactReadout, contract47aReadout,
} from '../sim/missionRecap.js';
export { objectiveText, continueRecap } from '../sim/missionRecap.js';
import { commodityDisplayName } from '../commodityNames.js';
import { starterRamSentence } from '../../data/starterJobs.js';
import { labelCase } from '../labelCase.js';
import { trackedJob } from '../trackedJob.js';
import { calendarDay } from '../../data/worldCalendar.js';
import { COMMODITY_BY_ID as CMDTY_BY_ID } from '../../data/commodities.js';
import { confirm } from '../confirm.js';
import { FACTION_BY_ID } from '../../data/factions.js';
import { STORY_BEATS } from '../../data/missions.js';
import { journeyActForBeat, journeyActLabel, journeyActStoryClosed } from '../../data/journeyActs.js';
import { localizeText } from '../../localization/sourceText.js';
import { CONTRACT_47A_B0_BODY } from '../../data/narrative.js';
import { postEndingReplayChain } from '../../data/postEndingReplayChains.js';
import { embodiedMissionAt } from '../../story/campaign47a/embodiedMissions.js';
import {
  evaluateEndingEligibility,
  snapshotEndingFacts,
} from '../../story/endings/eligibility.js';
import { ENDING_IDS, endingDef } from '../../story/endings/endingDefs.js';
import { escapeHtml } from '../comms.js';
import { isStorySpineContract, STORY_SPINE_KEEP_TEXT } from '../../data/storySpine.js';
import { unsatisfiedRequiredConditions } from '../../data/contractClauses.js';
import { failReasonWord } from '../../data/missionFailReasons.js';
import { missionNextActionRow, emptyLogNextStep, untrackedNextAction } from '../sim/missionNextAction.js';
import { BINDINGS } from '../bindings.js';
import { entitySpanHtml } from '../entityResolver.js';
import {
  missionClauseTerms,
  missionConsequenceSummary,
  missionTimePacing,
  missionUpfrontCost,
} from '../missionPreflight.js';
import { MAP_FOCUS, mapHandoffAction, openGalaxyMap } from '../mapAuthority.js';
import { book4ChoiceAction } from '../book4Choice.js';
import { isReportInRestitution } from '../../missions/restitutionReadout.js';
import { resolveContract47aRecoveryTarget, resolveWaypointPresentationPosition } from '../navigationWaypoint.js';
import { kesslerScalePending, kesslerScaleWaypoint } from '../../systems/kesslerScaleWorksite.js';
import {
  buildMissionLogCareerChip,
  buildMissionLogOriginChoiceModel,
} from '../careerLadderView.js';
import { el, rows, hero, settle, cue } from '../kit/index.js';
import { injectDeckplate } from '../deckplate/index.js';
import { injectArchiveLayouts } from '../orrery/archiveLayouts.js';
import { deferScreenCssReady } from '../orrery/cssSidecar.js';
import { injectMissionLogLayouts } from '../orrery/mission-logLayouts.js';
import { missionDialSvg, missionDialGhostSvg, createLadderHand, archiveZoom } from '../orrery/archiveInstruments.js';
import { hullPosterUrl } from '../hullPosters.js';
import { createSpring } from '../orrery/motion.js';
import { rollTo } from '../orrery/text.js';
import { jumpRoute } from '../orrery/routeOrrery.js';
import { dressLampKey } from '../orrery/lampKey.js';
import { syncScrollExtent } from '../orrery/scrollExtent.js';
import { requestUiFrame, cancelUiFrame } from '../uiFrameClock.js';
import STORAGE_KEYS from '../../save/storageKeys.json' with { type: 'json' };
import { readPageProfileItem, writePageProfileItem } from '../../save/store/saveFileStore.js';

/** A host that can draw SVG and measure (the reachability checks mount on a minimal fake DOM). */
function richDom() {
  return typeof document !== 'undefined' && typeof document.createElementNS === 'function';
}

/** Produced establishing art for a station. */
const STATION_ART_ROOT = 'assets/ui/generated/stations/';
function stationArtUrl(stationId) {
  return stationId && STATION_INFO.has(stationId) ? STATION_ART_ROOT + stationId + '.webp' : null;
}
/** The first station of a sector that has art (a sector's face on the band). */
function sectorArtUrl(sectorId) {
  const sec = sectorId ? SECTOR_BY_ID.get(sectorId) : null;
  for (const st of (sec && sec.stations) || []) { const url = stationArtUrl(st.id); if (url) return url; }
  return null;
}

/** The jump-ring still: what an endpoint stands when nothing nearer to it has art. */
const RELAY_STILL = 'assets/cinematics/C-INTRO-01.jpg';

/** The hull you fly as its plan-view render (for "your position": the nose turned along the lane). */
function flownHullTop(state) {
  const player = state && state.player;
  const owned = player && Array.isArray(player.ownedShips) ? player.ownedShips : [];
  const ship = owned[Number(player && player.activeShipIndex) || 0] || owned[0] || null;
  return ship && ship.defId ? hullPosterUrl(ship.defId, 'top') : null;
}

/** A contract's route: where it starts and ends, its jumps, how far it has come, whether it turns hostile. */
function routeFacts(state, m) {
  const originSector = (state && state.world && state.world.currentSectorId) || null;
  const origin = originSector ? SECTOR_BY_ID.get(originSector) : null;
  const destSector = missionDestSectorId(m);
  const route = originSector && destSector ? jumpRoute(originSector, destSector) : [];
  const risk = missionRiskTier(m);
  return {
    originSector,
    originName: origin ? origin.name : 'Your position',
    destSector,
    route,
    jumps: route.length ? route.length - 1 : null,
    frac: missionProgressFrac(m),
    risk,
    hostile: DANGEROUS_MISSION_TYPES.has(m && m.type) || risk >= 3,
  };
}

function jumpWordFor(jumps) {
  return jumps == null ? 'Route pending' : jumps === 0 ? 'This sector' : jumps + (jumps === 1 ? ' jump' : ' jumps');
}

const pctCss = (n) => (Math.round(n * 1000) / 10) + '%';

function faceHtml(url, cls) {
  return '<span class="ml-route__face ' + cls + '"><img src="' + escapeHtml(url) + '" alt="" decoding="async"></span>';
}
/** The start of a route: the sector's own art, else your hull from above, else the relay still. */
function fromFaceHtml(state, originSector) {
  const sector = sectorArtUrl(originSector);
  if (sector) return faceHtml(sector, 'ml-route__face--from');
  const hull = flownHullTop(state);
  return hull ? faceHtml(hull, 'ml-route__face--from is-hull') : faceHtml(RELAY_STILL, 'ml-route__face--from');
}
/** The end of a route: the station's art, else its sector's, else the relay still. */
function destArtUrl(m) {
  return stationArtUrl(m && m.destStationId) || sectorArtUrl(missionDestSectorId(m)) || RELAY_STILL;
}

/**
 * One lane of the band: a filled band with a lit core, the stretch you have come lit, a tick where
 * each jump lands (named for the sector it lands in), the hostile stretch in red, your chevron.
 */
function laneHtml(f, { ghost = false } = {}) {
  let html = '<span class="ml-lane' + (ghost ? ' ml-lane--ghost' : '') + '"><i class="ml-lane__band"></i>'
    + '<i class="ml-lane__lit" style="width:' + pctCss(f.frac) + '"></i>';
  if (!ghost) html += '<span class="ml-lane__run" style="left:' + pctCss(f.frac) + ';width:' + pctCss(1 - f.frac) + '"><i class="ml-route__pulse"></i></span>';
  const J = f.jumps || 0;
  for (let k = 1; k <= J; k += 1) {
    const at = k / (J + 1);
    const sec = SECTOR_BY_ID.get(f.route[k]);
    const near = f.frac > 0 && Math.abs(f.frac - at) < 0.2;
    html += '<span class="ml-lane__hop' + (near ? ' is-near' : '') + '" style="left:' + pctCss(at) + '"><i></i><b>'
      + escapeHtml(sec ? sec.name : prettyId(f.route[k], 'Sector')) + '</b></span>';
  }
  if (f.hostile) {
    // the work turns hostile where the route ends: past the last jump, in the destination's sector
    const start = Math.min(0.84, J > 0 ? J / (J + 1) + 0.06 : 0.3);
    html += '<span class="ml-lane__threat" style="left:' + pctCss(start) + ';width:' + pctCss(0.96 - start) + '"><b>Hostile · R' + f.risk + '</b></span>';
  }
  html += '<span class="ml-lane__ship" style="left:' + pctCss(f.frac) + '"><i></i></span>';
  if (!ghost && f.frac > 0) html += '<b class="ml-lane__pct" style="left:' + pctCss(f.frac) + '">' + Math.round(f.frac * 100) + '%</b>';
  return html + '</span>';
}

/**
 * The clock folded onto the lane: a ruled scale just under it, the contract's whole span from
 * accept to deadline, the ticks still ahead lit and a mark at now; a contract without a clock keeps
 * the same scale unlit and says so. The reading stands over the lane, under the jump count.
 */
function clockScaleHtml(m, simTime) {
  const share = m ? missionClockFrac(m, simTime) : null;
  if (share == null) {
    let ticks = '';
    for (let k = 0; k <= 40; k += 1) ticks += '<i' + (k % 5 === 0 ? ' class="is-major"' : '') + ' style="left:' + pctCss(k / 40) + '"></i>';
    return { scale: '<span class="ml-clock is-none">' + ticks + '</span>', read: '<span class="ml-clock__read">No clock</span>' };
  }
  const windowClock = tenderWindowClock(m, simTime);
  const remaining = windowClock ? windowClock.remainingS : Math.max(0, (Number(m.deadline_s) || 0) - simTime);
  // The tender's window never takes the threat tone — the close re-prices the run, it does not
  // expire it (missionNextAction's clockRow precedent).
  const urgent = !windowClock && remaining > 0 && remaining < 120;
  const total = share > 0 ? remaining / share : Math.max(1, remaining);
  const major = total > 1800 ? 600 : total > 600 ? 300 : 60;
  const minor = total / major > 16 ? major : major / 5;
  const now = share > 0 ? 1 - share : 1;
  let ticks = '';
  let k = 0;
  let last = 0;
  for (let t = 0; t <= total + 0.001; t += minor, k += 1) {
    const at = Math.min(1, t / total);
    last = at;
    const cls = [(minor === major || k % 5 === 0) ? 'is-major' : '', at >= now - 1e-6 ? 'is-left' : ''].filter(Boolean).join(' ');
    ticks += '<i' + (cls ? ' class="' + cls + '"' : '') + ' style="left:' + pctCss(at) + '"></i>';
  }
  if (last < 0.995) ticks += '<i class="is-major is-left" style="left:100%"></i>';
  return {
    scale: '<span class="ml-clock' + (urgent ? ' is-threat' : '') + '">' + ticks + '<span class="ml-clock__now" style="left:' + pctCss(now) + '"></span></span>',
    read: '<span class="ml-clock__read' + (urgent ? ' is-threat' : '') + '"><b>' + escapeHtml(fmtTime(remaining)) + '</b>' + (windowClock ? (windowClock.label || 'window left') : 'left') + '<span class="ml-clock__of"> of ' + escapeHtml(fmtTime(total)) + '</span></span>',
  };
}

/** The bend that carries a traced route off the start of the chosen one, onto the lane below it. */
const GHOST_ELBOW = '<svg class="ml-ghost__elbow" viewBox="0 0 72 100" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="M 36 72 L 36 86 L 50 100 L 72 100"/></svg>';

/** Once a pilot has traced the beam, the slot under the lane stops teaching it (persisted in the profile). */
const TRACED_KEY = STORAGE_KEYS.pageKeys.missionLogTraced;
function tracedBefore() {
  return readPageProfileItem(TRACED_KEY) === '1';
}
function rememberTraced() {
  try { writePageProfileItem(TRACED_KEY, '1'); } catch (_) { /* optional */ }
}

/** The slot under the lane at rest: where a traced contract will draw, and (until the first trace) how. */
function ghostRestHtml() {
  return tracedBefore() ? '' : GHOST_ELBOW + '<p class="ml-ghost__hint">Trace the beam to weigh another contract</p>';
}

/** A traced contract as a ghost lane under the chosen one: its own end, its jumps, its progress. */
function ghostLaneHtml(state, m) {
  const f = routeFacts(state, m);
  const stn = m && m.destStationId ? STATION_INFO.get(m.destStationId) : null;
  const sec = f.destSector ? SECTOR_BY_ID.get(f.destSector) : null;
  const to = stn ? stn.name : sec ? sec.name + ' sector' : ((m && m.destStationName) || '');
  return GHOST_ELBOW + laneHtml(f, { ghost: true }) + faceHtml(destArtUrl(m), 'ml-route__face--ghost')
    + '<span class="ml-ghost__end">' + escapeHtml((to ? to + ' · ' : '') + jumpWordFor(f.jumps)) + '</span>'
    + '<p class="ml-ghost__cap"><span class="ml-ghost__name"><b>Tracing</b> · ' + escapeHtml(missionTitle(m)) + '</span></p>';
}

/**
 * The chosen contract's route across the stage: where you are to where it ends, the clock ruled
 * under the lane, and (with more than one contract) the slot a traced contract draws into.
 */
function missionRouteBandHtml(state, m, { slot = false } = {}) {
  const simTime = Number(state && state.simTime) || 0;
  const f = routeFacts(state, m);
  const clock = clockScaleHtml(m, simTime);
  const toHtml = m && (m.destStationId || m.destSectorId) ? destinationHtml(m) : escapeHtml((m && m.destStationName) || 'Destination on the tracker');
  return '<div class="ml-route' + (f.hostile ? ' is-hostile' : '') + (slot ? ' has-slot' : '') + '" data-route-mid="' + escapeHtml((m && m.id) || '') + '">'
    + '<div class="ml-route__ends"><span class="ml-route__from"><small>From</small>' + escapeHtml(f.originName) + '</span>'
    + '<span class="ml-route__mid"><span class="ml-route__jumps">' + escapeHtml(jumpWordFor(f.jumps)) + '</span>' + clock.read + '</span>'
    + '<span class="ml-route__to"><small>To</small>' + toHtml + '</span></div>'
    + '<div class="ml-route__track">' + fromFaceHtml(state, f.originSector) + faceHtml(destArtUrl(m), 'ml-route__face--to')
    + '<span class="ml-route__run">' + laneHtml(f) + clock.scale + '</span>'
    + (slot ? '<span class="ml-route__ghost is-rest">' + ghostRestHtml() + '</span>' : '')
    + '</div></div>';
}

/** The band with nothing on it: where you are, a lane that fades out, the clock unlit. */
function emptyRouteBandHtml(state) {
  const originSector = (state && state.world && state.world.currentSectorId) || null;
  const origin = originSector ? SECTOR_BY_ID.get(originSector) : null;
  return '<div class="ml-route is-empty">'
    + '<div class="ml-route__ends"><span class="ml-route__from"><small>From</small>' + escapeHtml(origin ? origin.name : 'Your position') + '</span>'
    + '<span class="ml-route__mid"><span class="ml-route__jumps">Standing by</span>' + clockScaleHtml(null, 0).read + '</span>'
    + '<span class="ml-route__to"><small>To</small>A station board</span></div>'
    + '<div class="ml-route__track">' + fromFaceHtml(state, originSector)
    + '<span class="ml-route__run"><span class="ml-lane"><i class="ml-lane__band"></i></span>' + clockScaleHtml(null, 0).scale + '</span></div></div>';
}

/** The traced contract's reading under the dial, in ice: how far it has come, its clock. */
function traceReadHtml(state, m) {
  const simTime = Number(state && state.simTime) || 0;
  const windowClock = tenderWindowClock(m, simTime);
  const remaining = windowClock ? windowClock.remainingS : Math.max(0, (Number(m.deadline_s) || 0) - simTime);
  const clock = missionClockFrac(m, simTime);
  const urgent = !windowClock && remaining > 0 && remaining < 120;
  return 'Tracing<b>' + (m.objectiveTarget > 0 ? Math.round(missionProgressFrac(m) * 100) + '%' : missionProgressCount(m)) + '</b>'
    + (clock != null ? '· <b' + (urgent ? ' class="is-threat"' : '') + '>' + escapeHtml(fmtTime(remaining)) + '</b><span class="orr-mdial__trace-left">' + (windowClock ? (windowClock.label || 'window left') : 'left') + '</span>' : '· no clock');
}

/** The contract dial's markup: the arcs, the destination's art in its heart, the two readings, the ghost's place. */
function missionDialInnerHtml(state, m) {
  const simTime = Number(state && state.simTime) || 0;
  const windowClock = tenderWindowClock(m, simTime);
  const clock = missionClockFrac(m, simTime);
  const remaining = windowClock ? windowClock.remainingS : Math.max(0, (Number(m.deadline_s) || 0) - simTime);
  const urgent = !windowClock && remaining > 0 && remaining < 120;
  const frac = missionProgressFrac(m);
  const count = missionProgressCount(m);
  return '<span class="orr-mdial__face"><img src="' + escapeHtml(destArtUrl(m)) + '" alt="" decoding="async"></span>'
    + missionDialSvg({ progress: frac, time: clock, urgent })
    + '<div class="orr-mdial__ghost" aria-hidden="true"></div>'
    + '<div class="orr-mdial__read"><span class="orr-mdial__pct">'
    + (m.objectiveTarget > 0 ? Math.round(frac * 100) + '<small>%</small>' : count) + '</span>'
    + '<span class="orr-mdial__w">' + (m.objectiveTarget > 0 ? count : 'Done') + '</span></div>'
    + (clock != null
      ? '<div class="orr-mdial__clock-read' + (urgent ? ' is-threat' : '') + '"><b>' + escapeHtml(fmtTime(remaining)) + '</b>' + (windowClock ? (windowClock.label || 'window left') : 'left') + '</div>'
      : '<div class="orr-mdial__clock-read">No clock</div>')
    + '<div class="orr-mdial__trace-read" hidden></div>';
}

function missionProgressCount(m) {
  const progress = Math.max(0, Number(m?.objectiveProgress) || 0);
  const target = Number(m?.objectiveTarget);
  return target > 0 ? Math.min(progress, target) + ' of ' + target : String(progress);
}

/** An unknown total has no arc. Don't turn one delivery into an invented 100%. */
function missionProgressFrac(m) {
  return m?.objectiveTarget > 0 ? Math.min(1, Math.max(0, Number(m.objectiveProgress) || 0) / m.objectiveTarget) : 0;
}

/**
 * The authored tender's clock: the run carries no deadline_s — the desk's intake window
 * (params.tenderCloseAt_s, stamped at accept) is the clock, and the close re-prices the run
 * instead of expiring it. missionNextAction's clockRow precedent: same clock, non-urgent window
 * tone. Once the close has armed the sell-out grace (tender.windowClosedAt_s), the clock reads
 * graceUntilS — the clock the settle actually keeps — so a pilot past the close holding the lot
 * sees time left, never a clamp at 0. Null for every other contract.
 */
function tenderWindowClock(m, simTime) {
  const params = (m && m.params) || {};
  const deadline = Number(params.tenderCloseAt_s);
  if (!m || m.type !== 'tender_haul' || !Number.isFinite(deadline) || deadline <= 0) return null;
  const graceArmed = !!(m.tender && m.tender.windowClosedAt_s != null
    && Number.isFinite(Number(m.tender.graceUntilS)));
  const clockEndS = graceArmed ? Number(m.tender.graceUntilS) : deadline;
  const remainingS = Math.max(0, clockEndS - (Number(simTime) || 0));
  // The clock's span: the authored grace while it runs, else the authored intake window (or the
  // accept-to-close run it stamped).
  let total = graceArmed ? Math.max(1, Number(m.tender.graceS) || 0) : Number(params.windowS);
  if (!graceArmed && (!Number.isFinite(total) || total <= 0)) {
    const accepted = Number(m.acceptedAt_s);
    total = Number.isFinite(accepted) && deadline > accepted ? deadline - accepted : 0;
  }
  return {
    remainingS,
    label: graceArmed ? 'grace left' : 'window left',
    frac: total > 0 ? Math.max(0, Math.min(1, remainingS / total)) : null,
  };
}

/**
 * The Active row's timer and tone: the tender's intake window when the run has one (the card,
 * dial and trace read the same clock), otherwise the ordinary mission deadline. A tender window
 * never takes the threat tone — the close re-prices the run, it does not expire it.
 */
function rowClock(m, simTime) {
  const windowClock = tenderWindowClock(m, simTime);
  if (windowClock) return { remaining: windowClock.remainingS, isWindow: true };
  return { remaining: Math.max(0, (Number(m && m.deadline_s) || 0) - simTime), isWindow: false };
}

/** The share of a contract's clock still left (null when it has no clock). */
function missionClockFrac(m, simTime) {
  const windowClock = tenderWindowClock(m, simTime);
  if (windowClock && windowClock.frac != null) return windowClock.frac;
  const deadline = Number(m && m.deadline_s);
  if (!Number.isFinite(deadline) || deadline <= 0) return null;
  const remaining = Math.max(0, deadline - (Number(simTime) || 0));
  const accepted = Number(m && m.acceptedAt_s);
  const total = Number(m && m.duration_s) > 0 ? Number(m.duration_s)
    : (Number.isFinite(accepted) && deadline > accepted ? deadline - accepted : deadline);
  return total > 0 ? Math.max(0, Math.min(1, remaining / total)) : null;
}


// Station/sector lookups + objective wording live in ../sim/missionRecap.js (sim-safe home —
// the whole-sim worker lane imports them through systems/onboarding.js).

const FUEL_WARN_FRAC = 0.45;
const FUEL_CRITICAL_FRAC = 0.25;
const PROTECTION_WARN_FRAC = 0.70;
const PROTECTION_CRITICAL_FRAC = 0.35;
const DANGEROUS_MISSION_TYPES = new Set(['bounty_hunt', 'patrol_clear', 'escort', 'smuggling_run']);

// These identities belong only to this journal. They are never mission IDs or owner commands.
export function commissionEntries(state) {
  const entries = [];
  const cg = state?.cinderglassJobView;
  const journal = cg?.journal;
  if (journal?.objective && !journal.outcome) {
    const actions = [];
    for (const control of (cg.recoveryActions || []).slice(0, 4)) {
      if (!control.id || !control.action || control.disabled) continue;
      actions.push({ key: 'recovery:' + control.id, verb: control.id === 'tuneBeacon' ? (control.label?.startsWith('Request') ? 'Request fresh fix' : 'Tune beacon') : control.label,
        label: control.label, event: 'cinderglassJob:action', payload: { ...control.action, action: control.id } });
    }
    for (const marker of (cg.navigation || []).slice(0, 4)) {
      if (!marker.id || !marker.action) continue;
      actions.push({ key: 'track:' + marker.id, verb: 'Track', label: 'Track ' + marker.label,
        detail: marker.label, detailCopy: marker.labelCopy,
        event: 'cinderglassJob:action', payload: { ...marker.action, action: 'track', markerId: marker.id } });
    }
    const details = [];
    if (cg.legLabel) details.push(['Route', cg.legLabel]);
    if (cg.receiveQuote?.condition) details.push(['Condition', cg.receiveQuote.condition]);
    for (const fact of (journal.facts || []).slice(-6)) if (fact?.text) details.push(['Record', fact.text]);
    if (cg.refusal?.text) details.push(['Notice', cg.refusal.text]);
    entries.push({ key: 'cinder', life: String(cg.operationId || journal.id || 'cinder'), title: journal.title || 'The Cinderglass Job',
      objective: journal.objective, listDetail: 'Active commission', details, actions });
  }
  const circuit = state?.counterweightCircuitView;
  const attempt = circuit?.journal?.attempt;
  if (circuit?.eventId && attempt) {
    const leg = attempt.legs?.[attempt.legIndex];
    const details = [['Event', attempt.title || COUNTERWEIGHT_EVENTS.find((event) => event.id === circuit.eventId)?.title || circuit.eventId],
      ['Status', [attempt.practice ? 'Practice' : '', attempt.phase || circuit.phase].filter(Boolean).join(' · ')]];
    if (Number.isFinite(attempt.conditionFrac)) details.push(['Condition', Math.round(attempt.conditionFrac * 100) + '%']);
    for (const item of attempt.legs || []) {
      details.push(['Leg', [item.label, item.status, item.retries ? item.retries + (item.retries === 1 ? ' repeat' : ' repeats') : ''].filter(Boolean).join(' · ')]);
    }
    const record = circuit.records?.find((item) => item.id === circuit.eventId);
    if (record && (record.bestTimeS != null || record.bestMedal)) details.push(['Personal best', [record.bestMedal, Number.isFinite(record.bestTimeS) ? record.bestTimeS.toFixed(1) + 's' : ''].filter(Boolean).join(' · ')]);
    const result = circuit.journal?.lastResult;
    if (result) details.push(['Last result', [result.outcome, result.medal, Number.isFinite(result.timeS) ? result.timeS.toFixed(1) + 's' : '', result.reason?.replaceAll('_', ' ')].filter(Boolean).join(' · ')]);
    entries.push({ key: 'circuit', life: String(circuit.attemptId ?? circuit.eventId), title: 'Counterweight Circuit',
      objective: leg?.hint || leg?.label || attempt.title || 'Prepare the course.', listDetail: attempt.title || circuit.eventId, details, actions: [] });
  }
  const spur = state?.breakwaterSpurView;
  if (spur && spur.phase !== 'dark' && spur.phase !== 'failed' && spur.nextAction) {
    const details = [];
    if (spur.phase) details.push(['Status', String(spur.phase).replaceAll('_', ' ')]);
    if (spur.charter) details.push(['Charter', String(spur.charter).replaceAll('_', ' ')]);
    for (const cartridge of Object.values(spur.cartridges || {})) {
      if (cartridge) details.push([cartridge.label || cartridge.role || 'Cartridge', [cartridge.status, cartridge.damaged ? 'damaged' : ''].filter(Boolean).join(' · ')]);
    }
    for (const receipt of (spur.receipts || []).slice(-4)) if (receipt.text) details.push(['Receipt', receipt.text]);
    entries.push({ key: 'spur', life: 'breakwater', title: 'Breakwater Spur', objective: spur.nextAction,
      listDetail: 'Spur work', details, actions: [] });
  }
  return entries;
}

// The empty stage's return-to-chart line, shown when no live job projects a next step.
const EMPTY_TEXT = 'Open the chart and plot a route to a station with a job board.';

/**
 * Legacy labels arrive as tracked caps ("TRACK NAV", "START PATH"). The kit never uses all-caps as
 * decoration (sheet §3), so a purely upper-case label reads as a sentence; mixed-case text is kept.
 */
function wordText(label) {
  const text = String(label == null ? '' : label).trim();
  if (!text || /[a-z]/.test(text)) return text;
  return (text.charAt(0).toUpperCase() + text.slice(1).toLowerCase())
    // Route letters keep their case: "After 47-A", "Ending C".
    .replace(/-([a-z])(?![a-z0-9])/g, (whole, letter) => '-' + letter.toUpperCase())
    .replace(/\b(ending|route) ([a-e])(?![a-z0-9])/g, (whole, word, letter) => word + ' ' + letter.toUpperCase())
    // Roman numerals keep their case: "Act I", "Act IV".
    .replace(/\b(i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/g, (whole) => whole.toUpperCase());
}

function getManager(ctx) {
  if (ctx && ctx.screenManager) return ctx.screenManager;
  if (ctx && ctx.screens && ctx.screens.pushScreen) return ctx.screens;
  const ui = ctx && ctx.registry && ctx.registry.get && ctx.registry.get('ui');
  if (ui && ui.screenManager) return ui.screenManager;
  if (ui && ui.manager) return ui.manager;
  return null;
}

function prettyId(value, fallback = 'Target') {
  const text = String(value || '')
    .replace(/^__probe_/, 'probe_')
    .replace(/^station_/, '')
    .replace(/^sector_/, '')
    .replace(/_/g, ' ')
    .trim();
  return text ? titleCaseWords(text) : fallback;
}

export function storyBeatDisplayName(id) {
  return titleCaseWords(id || 'Story');
}

export function storyIntroducesDisplayName(value) {
  return String(value || '')
    .split('+')
    .map((part) => titleCaseWords(part.trim()))
    .filter(Boolean)
    .join(' + ');
}

function nextStepText(m, state) {
  const registry = registryContactReadout(m);
  if (registry) return `Next: ${registry.next}`;
  const p = m.params || {};
  const dest = m.destStationId ? destStationName(m.destStationId) : 'the tracked marker';
  const wreckName = p.wreckName || 'the marked wreck';
  const complicationKind = Array.isArray(p.complicationKinds) && p.complicationKinds[0]
    ? titleCaseWords(p.complicationKinds[0])
    : p.hasReactorComplication ? 'unstable reactor'
      : p.hasHazardComplication ? 'local hazard' : 'live complication';
  if (p.setPieceObjective === 'long_read_rumor_survey') {
    if (p.rumorAlreadyKnown) {
      return `Next: follow the known bearing ring and pulse scan until ${wreckName} fixes to a point.`;
    }
    return p.rumorPurchased
      ? `Next: follow the purchased bearing ring and pulse scan until ${wreckName} fixes to a point.`
      : `Next: purchase the brokered rumor, follow its bearing ring, and pulse scan until ${wreckName} fixes.`;
  }
  if (p.setPieceObjective === 'long_read_salvage') {
    if (p.salvageDecisionReady && !p.complicationObserved) {
      return `Next: survive or observe ${wreckName}'s ${complicationKind} before confirming recovery.`;
    }
    if (p.complicationObserved) {
      return `Next: recover ${wreckName} until its live disposition decision opens.`;
    }
    return `Next: reach ${wreckName}, survive or observe its ${complicationKind}, and recover the wreck to decision.`;
  }
  if (p.setPieceObjective === 'long_read_fence') {
    const choice = titleCaseWords(p.wreckChoiceId || 'wreck outcome');
    return `Next: confirm ${choice} for ${wreckName}; this is a disposition receipt, not a freight handoff.`;
  }
  // 47-A is a salvage-assay job, not freight: before the sample is recovered the work is at the
  // wreck, and after it the work is the hand-over. The generic carry lane ("load the rest before
  // Helios Station") reads as a purchase the contract never asked for.
  const paperwork = contract47aPaperwork(m);
  if (paperwork) {
    return paperwork.sampleRecovered
      ? `Next: tow the 47-A sample to ${dest}. Dock with the line attached.`
      : `Next: latch the marked 47-A sample and tow it to ${dest}.`;
  }
  // SF-246: the shared sim row knows the phase the static type-switch cannot see — a held
  // contract term, a wiped-out hunt, a hold short of the manifest, a berth a sector away.
  // Set-piece lanes above keep their authored lines; every other phase falls to the switch.
  const next = state ? missionNextActionRow(state, m) : null;
  if (next) {
    if (next.phase === 'blocked') {
      const clause = next.blockedClauses[0] || {};
      return `Next: ${clause.pendingText || clause.label || 'settle the held contract term'}`;
    }
    if (next.phase === 'target_lost') {
      return 'Next: no marked target remains — report the hunt to settle the contract.';
    }
    if (next.phase === 'acquire' && next.action) {
      const short = Math.max(0, Number(next.action.qty) || 0);
      const name = cmdtyName(next.action.commodityId);
      const partial = next.carry && next.carry.partialSettlement;
      return partial && partial.deliverQty > 0
        ? `Next: ${short} ${name} short — load the rest, or settle ${partial.deliverQty} at ${dest} for ${partial.payCr} cr.`
        : `Next: ${short} ${name} short — load the rest before ${dest}.`;
    }
    if (next.phase === 'travel' && next.destination && next.destination.sectorId) {
      const sector = SECTOR_BY_ID.get(next.destination.sectorId);
      const sectorName = sector && sector.name ? sector.name : 'the destination sector';
      return `Next: travel to ${sectorName} — ${dest} is another sector over.`;
    }
  }
  if (isReportInRestitution(m)) return `Next: dock at ${dest} to report in. No cargo is required.`;
  switch (m.type) {
    case 'cargo_delivery':
    case 'passenger_transport':
      return m.destStationId
        ? 'Next: follow tracked nav to ' + dest + ', dock, and hand over the cargo.'
        : 'Next: follow tracked nav, dock, and hand over the cargo.';
    case 'bulk_trade':
      return 'Next: buy or carry ' + cmdtyName(p.cmdtyId) + ', then sell at the destination market.';
    case 'mining_quota':
      return 'Next: mine ' + cmdtyName(p.cmdtyId) + ' in an asteroid field and keep cargo space free.';
    case 'works_contract':
      return worksNextStep(m);
    case 'salvage_retrieval':
      return 'Next: recover the marked cargo, keep enough hold space, and deliver it to ' + dest + '.';
    case 'bounty_hunt': {
      const ram = starterRamSentence(p);
      if (ram) return `Next: ${ram}.`;
      return 'Next: follow tracked nav and take down the target.';
    }
    case 'patrol_clear':
      return 'Next: follow tracked nav and clear hostiles until the progress bar fills.';
    case 'escort':
      return 'Next: stay near the convoy route and protect the objective until arrival.';
    case 'recon_scan':
      return p.originSurveySample && p.surveyComplete
        ? 'Next: mine the requested sample from the scanned field; only your extraction counts.'
        : 'Next: follow tracked nav and scan each marked site.';
    case 'smuggling_run':
      return 'Next: deliver quietly to ' + dest + '; avoid scans and keep an escape route.';
    default:
      return 'Next: track this mission, undock, and follow the objective marker.';
  }
}

function stripNextPrefix(text) {
  return String(text || '').replace(/^Next:\s*/i, '');
}

function missionPurposeText(m) {
  if (isReportInRestitution(m)) return 'Dock at ' + destStationName(m.destStationId) + ' to settle this separate report-in. No cargo is required; the original contract’s outcome stays on record.';
  if (registryContactReadout(m)) return 'Check the named vessel’s registry and choose how to resolve the writ.';
  if (!m) return 'Complete the contract and secure its payout.';
  // Paperwork deep-read: authorization / admin field / full contract body (B0 mass story).
  if (m.description && String(m.description).includes('REF 44-C')) {
    return String(m.description).trim();
  }
  if (m.authorization) {
    const base = m.summary || m.brief || m.instruction || '';
    return String(`${base}\n${m.authorization}`).trim();
  }
  if (m.adminField) {
    const base = m.summary || m.brief || m.instruction || m.title || '';
    return String(`${base}\nADMINISTRATOR: ${m.adminField}`).trim();
  }
  const authored = m.why || m.motive || m.brief || m.description || m.instruction || m.summary
    || (m.params && (m.params.why || m.params.reason || m.params.authorization));
  // A job's rules text (cause.details, e.g. the shortage-at-the-gate rules) sits under its body as plain text.
  if (authored) {
    const rules = m.cause && typeof m.cause.details === 'string' ? m.cause.details.trim() : '';
    return rules ? `${String(authored).trim()}
${rules}` : String(authored).trim();
  }
  switch (m.type) {
    case 'cargo_delivery': return 'Protect chain of custody and complete the contracted handoff.';
    case 'bulk_trade': return 'Fill destination demand before the route or price window closes.';
    case 'mining_quota': return 'Supply the requested ore quota and convert extraction time into a guaranteed payout.';
    case 'salvage_retrieval': return 'Recover marked property before another crew claims or strips it.';
    case 'bounty_hunt': return 'Remove the named threat and collect the posted bounty.';
    case 'patrol_clear': return 'Restore local transit safety by clearing the marked hostile presence.';
    case 'escort': return 'Keep the client alive and preserve the route through arrival.';
    case 'recon_scan': return 'Resolve the requested sensor evidence for the issuing contact.';
    case 'smuggling_run': return 'Move restricted cargo without surrendering it to customs.';
    case 'passenger_transport': return 'Deliver the passenger safely and on schedule.';
    default: return 'Complete the stated objective and close the contract cleanly.';
  }
}

function missionWaypoint(state, mission) {
  const wp = state && state.nav && state.nav.waypoint;
  if (!wp || !mission || wp.missionId !== mission.id) return null;
  return wp;
}

export function missionMapAction(state, mission, isTracked) {
  return isTracked ? chartActionForNextStep(state, mission) : null;
}

// Pinned and unpinned cards share the same destination owner. A recovery
// mission must never route to the eventual delivery berth before pickup.
export function chartActionForNextStep(state, mission) {
  if (!state || !mission) return null;
  const wp = missionWaypoint(state, mission);
  const currentSectorId = state.world && state.world.currentSectorId || null;
  const targetSectorId = (wp && wp.sectorId) || mission.destSectorId || null;
  const sameSector = targetSectorId && currentSectorId && targetSectorId === currentSectorId;
  const recovery = !!contract47aReadout(mission) && mission.params?.sampleRecovered === false;
  // The marked wreck spawns beside the original rock and can drift. Match
  // the chart's current body fix before trying the original asteroid slot.
  const body = mission.params?.sampleBodyPos;
  const source = recovery && sameSector && (Number.isFinite(body?.x) && Number.isFinite(body?.z)
    ? { pos: body } : resolveContract47aRecoveryTarget(state, mission));
  if (source) {
    return mapHandoffAction({ focus: MAP_FOCUS.LOCAL, missionId: mission.id, sectorId: targetSectorId,
      pos: source.pos, source: 'missionLog', selectionTarget: '47a-recovery-fix',
      title: 'Open the recovery site on Local Map' });
  }
  const savedFix = recovery && mission.params?.samplePos;
  const liveRecoveryWaypoint = wp && !wp.stationId && wp.pos
    && Number.isFinite(wp.pos.x) && Number.isFinite(wp.pos.z);
  if (recovery && sameSector && savedFix && Number.isFinite(savedFix.x) && Number.isFinite(savedFix.z)
    && !liveRecoveryWaypoint) {
    return mapHandoffAction({ focus: MAP_FOCUS.LOCAL, missionId: mission.id, sectorId: targetSectorId,
      pos: savedFix, source: 'missionLog', selectionTarget: '47a-recovery-fix',
      title: 'Open the recovery site on Local Map' });
  }
  const resolvedPos = wp ? resolveWaypointPresentationPosition(state, wp) : null;
  const hasLocalFix = !!(resolvedPos && Number.isFinite(resolvedPos.x) && Number.isFinite(resolvedPos.z));
  const targetBearing = !!(wp && wp.targetEntityId != null && hasLocalFix);
  const explicitStation = !!(wp && Object.prototype.hasOwnProperty.call(wp, 'stationId'));
  // A target/search fix is deliberately stationless; a return leg can name a different berth.
  // Preserve that current owner decision instead of reinstating the contract's old destination.
  const waypointOwnsDestination = targetBearing || explicitStation;
  const stationId = recovery ? null : waypointOwnsDestination
    ? (wp.stationId || null) : (mission.destStationId || null);
  const suppressMissionFallback = !recovery && waypointOwnsDestination && !stationId;
  const b0RecoveryFix = recovery && sameSector && hasLocalFix;
  const handoff = (focus, label, title, body, pos) => {
    const action = mapHandoffAction({
      focus, label, title, body,
      missionId: suppressMissionFallback ? null : mission.id,
      sectorId: targetSectorId, stationId, pos, source: 'missionLog',
      selectionTarget: b0RecoveryFix ? 'active-waypoint' : null,
    });
    // The map resolver also infers a receiving station from missionId. Suppress only that
    // selection fallback; the active mission, visible pin and navigation owner are untouched.
    if (suppressMissionFallback) action.suppressMissionId = true;
    return action;
  };
  if (hasLocalFix || sameSector || !targetSectorId) {
    return handoff(MAP_FOCUS.LOCAL, 'LOCAL MAP', 'Open Local Map',
      'Show the live objective marker and nearby contacts.',
      hasLocalFix ? { x: resolvedPos.x, z: resolvedPos.z } : null);
  }
  return handoff(MAP_FOCUS.GALAXY, 'STAR MAP', 'Open Star Map',
    'Plot or review the jump route to this objective.', null);
}

function tradeRouteWaypoint(state) {
  const waypoint = state && state.nav && state.nav.waypoint;
  return waypoint && waypoint.kind === 'trade' && waypoint.stationId ? waypoint : null;
}

function tradeRouteStationName(waypoint) {
  if (!waypoint) return 'Trade destination';
  const info = STATION_INFO.get(waypoint.stationId);
  if (info && info.name) return info.name;
  const label = String(waypoint.label || '').split('·')[0].trim();
  return label || prettyId(waypoint.stationId, 'Trade destination');
}

function tradeRouteSectorName(waypoint) {
  if (!waypoint) return '';
  const info = waypoint.stationId ? STATION_INFO.get(waypoint.stationId) : null;
  const sectorId = waypoint.sectorId || (info && info.sectorId) || null;
  const sec = sectorId ? SECTOR_BY_ID.get(sectorId) : null;
  return waypoint.sectorName || (sec && sec.name) || prettyId(sectorId, '');
}

function tradeRouteCommodityName(waypoint) {
  const commodityId = waypoint && waypoint.commodityId;
  const def = commodityId ? CMDTY_BY_ID.get(commodityId) : null;
  return def ? def.name : prettyId(commodityId, 'cargo');
}

function tradeRouteCargoUnits(state, commodityId) {
  const items = state && state.player && state.player.cargo && state.player.cargo.items;
  const raw = commodityId && items ? items[commodityId] : 0;
  const qty = Math.max(0, Number(raw) || 0);
  return Math.round(qty * 10) / 10;
}

function formatUnits(value) {
  return (Math.round((Number(value) || 0) * 10) / 10).toLocaleString('en-US');
}

export function tradeRouteMapAction(state, waypoint = tradeRouteWaypoint(state)) {
  if (!state || !waypoint) return null;
  const info = waypoint.stationId ? STATION_INFO.get(waypoint.stationId) : null;
  const targetSectorId = waypoint.sectorId || (info && info.sectorId) || null;
  const currentSectorId = state.world && state.world.currentSectorId || null;
  const sameSector = targetSectorId && currentSectorId && targetSectorId === currentSectorId;
  const hasLocalFix = !!waypoint.pos;
  if (hasLocalFix || sameSector || !targetSectorId) {
    return mapHandoffAction({
      focus: MAP_FOCUS.LOCAL,
      label: 'LOCAL MAP',
      title: 'Open Local Map',
      body: 'Show the trade destination marker and nearby station contacts.',
      sectorId: targetSectorId,
      stationId: waypoint.stationId || null,
      pos: waypoint.pos || null,
      source: 'missionLog-trade',
    });
  }
  return mapHandoffAction({
    focus: MAP_FOCUS.GALAXY,
    label: 'STAR MAP',
    title: 'Open Star Map',
    body: 'Plot or review the jump route to this trade destination.',
    sectorId: targetSectorId,
    stationId: waypoint.stationId || null,
    pos: null,
    source: 'missionLog-trade',
  });
}

function tradeRouteAction(state) {
  const waypoint = tradeRouteWaypoint(state);
  if (!waypoint) return null;
  const commodityName = tradeRouteCommodityName(waypoint);
  const stationName = tradeRouteStationName(waypoint);
  const sectorName = tradeRouteSectorName(waypoint);
  const owned = tradeRouteCargoUnits(state, waypoint.commodityId);
  const mapAction = tradeRouteMapAction(state, waypoint);
  const body = owned > 0
    ? `Sell ${formatUnits(owned)} units ${commodityName} at ${stationName}; use the map handoff if the route needs a jump.`
    : `Route set to ${stationName} for ${commodityName}. Load cargo from the Market, or review the destination before launch.`;
  const meta = [
    owned > 0 ? `${formatUnits(owned)} units aboard` : 'No cargo aboard',
    sectorName,
  ].filter(Boolean).join(' · ');
  return {
    tone: owned > 0 ? 'primary' : 'warn',
    label: 'TRADE ROUTE',
    title: stationName,
    titleRef: waypoint.stationId ? 'station:' + waypoint.stationId : null,
    body,
    meta,
    mapAction,
  };
}

function missionTitle(m) {
  return (m && (m.title || m.name)) || prettyType(m && m.type);
}

function missionProgressLabel(m) {
  return m?.objectiveTarget > 0 ? Math.round(missionProgressFrac(m) * 100) + '% complete' : missionProgressCount(m) + ' done';
}

function cargoLoad(state) {
  const cargo = state && state.player && state.player.cargo;
  const cap = Math.max(0, Number(cargo && cargo.capVolume) || 0);
  const used = Math.max(0, Number(cargo && cargo.usedVolume) || 0);
  return { cap, used, free: Math.max(0, cap - used), ratio: cap > 0 ? used / cap : 0 };
}

function clamp01(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function pct(frac) {
  return Math.round(clamp01(frac, 0) * 100) + '%';
}

function fuelFraction(state) {
  const fuel = state && state.fuel || {};
  const max = Number(fuel.max);
  if (!(max > 0)) return null;
  return clamp01((Number(fuel.current) || 0) / max, 0);
}

function playerShip(state) {
  return state && state.entities && state.entities.get && state.playerId != null
    ? state.entities.get(state.playerId)
    : null;
}

function protectionFraction(state) {
  const ship = playerShip(state);
  if (!ship) return null;
  const hullMax = Number(ship.hullMax);
  const armorMax = Number(ship.armorMax);
  const hull = hullMax > 0 ? clamp01((Number(ship.hull) || 0) / hullMax, 0) : 1;
  const armor = armorMax > 0 ? clamp01((Number(ship.armorHp) || 0) / armorMax, 0) : 1;
  return Math.min(hull, armor);
}

function missionRiskTier(m) {
  const raw = Number(m && (m.riskTier != null ? m.riskTier : m.risk));
  return Number.isFinite(raw) ? Math.max(0, Math.min(4, Math.round(raw))) : 0;
}

function missionDestSectorId(m) {
  if (!m) return null;
  if (m.destSectorId) return m.destSectorId;
  const stnInfo = m.destStationId ? STATION_INFO.get(m.destStationId) : null;
  if (stnInfo && stnInfo.sectorId) return stnInfo.sectorId;
  const raw = String(m.dest || '');
  return raw.startsWith('sector_') ? raw : null;
}

function missionLeavesSector(state, m) {
  const target = missionDestSectorId(m);
  const current = state && state.world && state.world.currentSectorId || null;
  return !!(target && current && target !== current);
}

function missionRouteTermText(state, m) {
  const target = missionDestSectorId(m);
  const current = state && state.world && state.world.currentSectorId || null;
  if (target && current && target !== current) return 'off-sector route';
  if (target && current && target === current) return 'local route';
  return 'route pending';
}

function isRiskWork(m) {
  return !!(m && (DANGEROUS_MISSION_TYPES.has(m.type) || missionRiskTier(m) >= 2));
}

/**
 * The B0 cold-start contract's authored paperwork, read off the live mission instance.
 *
 * 47-A pays nothing on acceptance ("STATUS: OPEN / PAYMENT: PENDING" in the contract body), so the
 * generic projection had only "close cleanly" to say about a contract the player is holding right
 * now. These are the contract's own numbers and identifiers, carried on `params` by the mission
 * installer (`_installContract47aColdStart`), with the authored body as the fallback — nothing here
 * is invented and no payout is implied.
 */
function contract47aPaperwork(m) {
  const p = (m && m.params) || {};
  if (p.contractId !== CONTRACT_47A_B0_BODY.contractId) return null;
  const mass = Number(p.massAcceptT);
  return {
    massAcceptT: Number.isFinite(mass) ? mass : CONTRACT_47A_B0_BODY.massAcceptT,
    massDeliverT: Number.isFinite(Number(p.massDeliverT))
      ? Number(p.massDeliverT)
      : CONTRACT_47A_B0_BODY.massDeliverT,
    authorization: p.authorization || (m && m.authorization) || CONTRACT_47A_B0_BODY.authorization,
    code: p.code || CONTRACT_47A_B0_BODY.code,
    sampleRecovered: p.sampleRecovered === true,
  };
}

export function activeMissionContractTerms(m, state) {
  if (!m) return [];
  const terms = [];
  const consequences = missionConsequenceSummary(m, state);
  terms.push(...consequences.chips.filter(chip => chip.label === 'Branch' || chip.label === 'Book 4'));
  const paperwork = contract47aPaperwork(m);
  const pays = [];
  if (consequences.reward > 0) pays.push('+' + formatCredits(consequences.reward));
  if (consequences.repReward > 0) pays.push('+' + consequences.repReward + ' rep');
  terms.push({
    kind: 'ok',
    label: 'Pays',
    text: pays.length
      ? pays.join(' / ')
      : (paperwork ? 'Payment pending — nothing released on acceptance' : 'close cleanly'),
  });

  const pacing = missionTimePacing(m, state);
  if (pacing && pacing.chip) {
    terms.push({
      kind: pacing.chip.kind || 'info',
      label: 'Clock',
      text: pacing.chip.text,
    });
  }

  const risk = missionRiskTier(m);
  terms.push({
    kind: risk >= 3 ? 'warn' : (risk >= 2 ? 'info' : 'ok'),
    label: 'Risk',
    text: 'R' + risk + ' / ' + missionRouteTermText(state, m),
  });

  // 47-A's own ledger lines: the accepted mass, who authorized the recovery, and the contract code
  // the player will be asked for. Pending payment is stated above, never dressed up as a payout.
  if (paperwork) {
    terms.push({
      kind: 'info',
      label: 'Mass',
      text: paperwork.massDeliverT > 0
        ? `${paperwork.massAcceptT}t on accept / ${paperwork.massDeliverT}t on delivery`
        : `${paperwork.massAcceptT}t on accept / reconciled to log on delivery`,
    });
    terms.push({ kind: 'info', label: 'Auth', text: paperwork.authorization });
    terms.push({ kind: 'info', label: 'Code', text: paperwork.code });
  }

  if (consequences.collateral > 0) {
    terms.push({
      kind: 'warn',
      label: 'Stake',
      text: formatCredits(consequences.collateral) + ' collateral',
    });
  }

  const upfrontCost = missionUpfrontCost(m);
  if (upfrontCost > 0) {
    terms.push({
      kind: 'info',
      label: 'Paid',
      text: formatCredits(upfrontCost) + ' non-refundable first-attempt service fee',
    });
  }

  for (const clause of missionClauseTerms(m)) {
    const bonus = clause.bonusPct > 0 ? ' / +' + clause.bonusPct + '% if kept' : '';
    terms.push({
      kind: 'warn',
      label: 'Clause',
      text: clause.label + ': ' + clause.prose + bonus,
    });
  }

  const miss = [];
  if (consequences.repPenalty < 0) miss.push(consequences.repPenalty + ' rep');
  if (consequences.collateral > 0) miss.push('stake forfeited');
  miss.push('no payout');
  terms.push({
    kind: (consequences.repPenalty < 0 || consequences.collateral > 0) ? 'warn' : 'info',
    label: 'Miss',
    text: miss.join(' / '),
  });

  if (m.type === 'smuggling_run') {
    terms.push({ kind: 'bad', label: 'Heat', text: 'customs scans escalate' });
  }

  return terms.slice(0, 8);
}

export function missionCommandBrief(m, state) {
  if (!m) return null;
  const terms = activeMissionContractTerms(m, state);
  const term = (label, fallback) => terms.find((item) => item.label === label)?.text || fallback;
  const stake = terms.find((item) => item.label === 'Stake');
  const registry = registryContactReadout(m);
  const firstSample = contract47aReadout(m);
  const field = cinderJournalAction(state);
  const cinder = field?.missionId === m.id ? field : null;
  const patrol = patrolContractBrief(state, m);
  return Object.freeze({
    what: objectiveText(m),
    where: registry?.where || firstSample?.where || destLabel(m),
    how: cinder?.body || patrol?.how || stripNextPrefix(nextStepText(m, state)),
    why: patrol?.why || missionPurposeText(m),
    reward: term('Pays', 'close cleanly'),
    risk: [term('Risk', 'R0 / route pending'), stake ? stake.text : 'no collateral'].join(' · '),
    completion: missionProgressLabel(m),
  });
}

// Term labels as the stage reads them; the presenter keeps its short keys (tests read those).
const TERM_LABELS = Object.freeze({
  Pays: 'Pays',
  Clock: 'Timer',
  Risk: 'Route and risk',
  Mass: 'Mass on accept',
  Auth: 'Authorization',
  Code: 'Contract code',
  Stake: 'Stake',
  Paid: 'Paid up front',
  Clause: 'Clause',
  Miss: 'On failure',
  Heat: 'Heat',
});
// Kind → inert hook class (checks read them); only `bad` changes the colour of the value text.
const TERM_KIND_CLASS = Object.freeze({
  ok: 'sf-mlog-term--ok',
  info: 'sf-mlog-term--info',
  warn: 'sf-mlog-term--warn',
  bad: 'sf-mlog-term--bad',
});

/** One static label/value row: the label at 62 %, the value live. */
function termRowHtml(label, valueHtml, extraClass = '') {
  return '<li class="k-row k-row--static' + (extraClass ? ' ' + extraClass : '') + '">' +
    '<span class="k-62">' + escapeHtml(label) + '</span>' +
    '<span class="k-row__name">' + valueHtml + '</span>' +
  '</li>';
}

function destinationHtml(m) {
  const destStn = m.destStationId ? STATION_INFO.get(m.destStationId) : null;
  const destSec = m.destSectorId ? SECTOR_BY_ID.get(m.destSectorId) : null;
  if (destStn) {
    return entitySpanHtml('station:' + m.destStationId, escapeHtml(destStn.name))
      + (destSec ? ' (' + entitySpanHtml('sector:' + m.destSectorId, escapeHtml(destSec.name)) + ')' : '');
  }
  if (destSec) return entitySpanHtml('sector:' + m.destSectorId, escapeHtml(destSec.name + ' sector'));
  return escapeHtml(destLabel(m));
}

/**
 * The focused mission's terms as static rows: Timer, Route and risk, Stake, On failure (the same
 * consequence math as the presenter), then the contract, client and destination as entity links.
 */
function contractTermsHtml(m, state) {
  const terms = activeMissionContractTerms(m, state).filter((term) => term.label !== 'Clock' && term.label !== 'Risk');
  const fac = m.factionId ? FACTION_BY_ID.get(m.factionId) : null;
  const termRows = terms.map((term) => {
    const kind = ['ok', 'info', 'warn', 'bad'].includes(term.kind) ? term.kind : 'info';
    const value = kind === 'bad'
      ? '<span class="k-bad">' + escapeHtml(term.text) + '</span>'
      : escapeHtml(term.text);
    return termRowHtml(TERM_LABELS[term.label] || term.label, value, 'sf-mlog-term ' + TERM_KIND_CLASS[kind]);
  }).join('');
  const linkRows =
    termRowHtml('Contract', m.id ? entitySpanHtml('contract:' + m.id, escapeHtml(prettyType(m.type))) : escapeHtml(prettyType(m.type))) +
    (fac ? termRowHtml('Client', entitySpanHtml('faction:' + m.factionId, escapeHtml(fac.short || fac.name))) : '');
  return '<ul class="k-rows sf-mlog-terms" aria-label="Contract terms" style="--k-row-cols: auto minmax(0, 1fr)">' +
    termRows + linkRows +
  '</ul>';
}

function serviceReadinessAction(state, activeMissions) {
  const active = activeMissions || [];
  const fuel = fuelFraction(state);
  const protection = protectionFraction(state);
  const routePressure = active.some((m) => missionLeavesSector(state, m));
  const riskPressure = active.some((m) => isRiskWork(m));

  if (fuel != null && (fuel < FUEL_CRITICAL_FRAC || (fuel < FUEL_WARN_FRAC && (active.length || routePressure)))) {
    const critical = fuel < FUEL_CRITICAL_FRAC;
    return {
      tone: critical ? 'bad' : 'warn',
      label: 'SERVICE',
      title: critical ? 'Refuel before committing' : 'Top off fuel',
      body: critical
        ? 'Fuel reserves are critical. Dock for Services before trusting a jump route or timed handoff.'
        : 'Fuel reserves are thin. Refuel at the next station before a contract sends you off-route.',
      meta: pct(fuel) + ' fuel',
    };
  }

  if (protection != null && (protection < PROTECTION_CRITICAL_FRAC || (protection < PROTECTION_WARN_FRAC && riskPressure))) {
    const critical = protection < PROTECTION_CRITICAL_FRAC;
    return {
      tone: critical ? 'bad' : 'warn',
      label: 'SERVICE',
      title: critical ? 'Repair before committing' : 'Patch hull before risk work',
      body: critical
        ? 'Hull or armor is critical. Dock for repairs before taking fire, debris, or hard docking bumps.'
        : 'This contract may turn hostile. Patch hull and armor before you turn the tracker into a fight.',
      meta: pct(protection) + ' protection',
    };
  }

  return null;
}

export function mapOpenIntentFromButton(btn) {
  if (!btn) return { focus: MAP_FOCUS.SYSTEM, source: 'missionLog' };
  const sectorId = btn.getAttribute('data-map-sector-id') || null;
  const stationId = btn.getAttribute('data-map-station-id') || null;
  const missionId = btn.getAttribute('data-mid') || null;
  const focus = btn.getAttribute('data-map-focus')
    || btn.getAttribute('data-screen-id')
    || MAP_FOCUS.SYSTEM;
  let pos = null;
  const rawX = btn.getAttribute('data-map-pos-x'), rawZ = btn.getAttribute('data-map-pos-z');
  const hasCoordinatePair = typeof rawX === 'string' && rawX.trim() !== ''
    && typeof rawZ === 'string' && rawZ.trim() !== '';
  const px = hasCoordinatePair ? Number(rawX) : NaN;
  const pz = hasCoordinatePair ? Number(rawZ) : NaN;
  if (Number.isFinite(px) && Number.isFinite(pz)) pos = { x: px, z: pz };
  return {
    focus,
    screenId: btn.getAttribute('data-screen-id') || 'galaxyMap',
    sectorId,
    stationId,
    missionId,
    pos,
    source: btn.getAttribute('data-map-source') || 'missionLog',
    selectionTarget: btn.getAttribute('data-map-selection-target') || null,
  };
}

function openMapScreen(ctx, screenIdOrIntent, maybeIntent) {
  const intent = (screenIdOrIntent && typeof screenIdOrIntent === 'object')
    ? screenIdOrIntent
    : { screenId: screenIdOrIntent, ...(maybeIntent || {}) };
  // Normal-player map authority: always open galaxyMap; preserve LOCAL/STAR focus + target intent.
  openGalaxyMap(ctx, {
    ...intent,
    source: (intent && intent.source) || 'missionLog',
  });
}

export function mapActionButtonAttrs(mapAction, missionId) {
  if (!mapAction) return '';
  const pos = mapAction.pos;
  return ' data-screen-id="' + escapeHtml(mapAction.screenId) + '"'
    + ' data-map-focus="' + escapeHtml(mapAction.focus || MAP_FOCUS.SYSTEM) + '"'
    + (mapAction.sectorId ? ' data-map-sector-id="' + escapeHtml(mapAction.sectorId) + '"' : '')
    + (mapAction.stationId ? ' data-map-station-id="' + escapeHtml(mapAction.stationId) + '"' : '')
    + (pos && Number.isFinite(pos.x) ? ' data-map-pos-x="' + escapeHtml(String(pos.x)) + '"' : '')
    + (pos && Number.isFinite(pos.z) ? ' data-map-pos-z="' + escapeHtml(String(pos.z)) + '"' : '')
    + (mapAction.source ? ' data-map-source="' + escapeHtml(mapAction.source) + '"' : '')
    + (mapAction.selectionTarget ? ' data-map-selection-target="' + escapeHtml(mapAction.selectionTarget) + '"' : '')
    + (mapAction.suppressMissionId ? ''
      : ' data-mid="' + escapeHtml(missionId || mapAction.missionId || '') + '"');
}

/**
 * The focused contract's last verb. Ordinary work gets the red Abandon word. A story-spine
 * contract (the opening 47-A recovery and every later campaign leg) is the story's own rail:
 * abandoning it left an empty log, so the same slot carries a short note instead — and
 * missions.abandonMission refuses the intent even if something else sends it.
 */
export function abandonSlotHtml(m, titleText) {
  if (isStorySpineContract(m)) {
    return '<li><div class="k-word-sub sf-mlog-story-note" data-story-spine="true">'
      + escapeHtml(STORY_SPINE_KEEP_TEXT) + '</div></li>';
  }
  const park = m.params?.towHome && m.params.latchedTargetId == null && m.params.towRetry?.phase !== 'retryable'
    ? '<li><button class="k-word k-word--emph" type="button" data-act="leaveTow" data-mid="' + escapeHtml(m.id)
      + '">Leave tow</button><div class="k-word-sub">Keep ticket · ' + (m.params.towRetry ? '−10% total' : 'first repeat free') + '</div></li>' : '';
  return park + '<li><button class="k-word k-word--emph k-word--danger sf-mlog-btn-abandon" type="button" data-act="abandon" data-mid="'
    + escapeHtml(m.id) + '" aria-label="' + escapeHtml('Abandon ' + titleText) + '">Abandon</button></li>';
}

/**
 * The words under a command (Current action or the campaign thread): Track nav, the endgame
 * continuations, and the chart handoff. Body-size words; `data-rec-act` is the click contract.
 */
function commandWordsHtml(action, mapMissionId) {
  const word = (cls, attrs, label, sub) => (
    '<li><button class="k-word k-word--body sf-mlog-rec-action' + (cls ? ' ' + cls : '') + '" type="button"' + attrs + '>'
      + escapeHtml(wordText(label)) + '</button>'
      + (sub ? '<div class="k-word-sub">' + escapeHtml(wordText(sub)) + '</div>' : '')
    + '</li>'
  );
  let out = '';
  if (action.action === 'track' && action.missionId) {
    out += word('', ' data-rec-act="track" data-mid="' + escapeHtml(action.missionId) + '"', action.actionLabel || 'TRACK NAV');
  }
  if (action.action === 'endgameSandbox' || action.action === 'endgameUnfiledJump') {
    out += word('', ' data-rec-act="' + escapeHtml(action.action) + '"', action.actionLabel || 'CONTINUE OPEN');
  }
  if (action.secondaryAction === 'endgameSandbox' && action.action !== 'endgameSandbox') {
    out += word('sf-mlog-rec-secondary', ' data-rec-act="endgameSandbox"', action.secondaryActionLabel || 'CONTINUE WITHOUT FILING');
  }
  if (action.mapAction) {
    out += word('sf-mlog-rec-map',
      ' data-rec-act="openMap"' + mapActionButtonAttrs(action.mapAction, mapMissionId)
        + ' data-why="' + escapeHtml(action.mapAction.body || action.mapAction.title || '') + '"'
        + ' aria-label="' + escapeHtml(action.mapAction.title || action.mapAction.label || 'Open map') + '"',
      'Open on the chart', action.mapAction.label);
  }
  return out ? '<ul class="k-words k-words--row sf-mlog-rec-actions" aria-label="Current action words">' + out + '</ul>' : '';
}

/** Resolve named contact + location for a career chip (read-only map + mission join). */
function careerContactLocation(chip, state) {
  if (!chip) return { contact: null, contactRef: null, location: null, locationParts: [] };
  const map = chip.mapAction || null;
  const stationId = map && map.stationId ? map.stationId : null;
  const stn = stationId ? STATION_INFO.get(stationId) : null;
  const sectorId = (map && map.sectorId) || (stn && stn.sectorId) || null;
  const sec = sectorId ? SECTOR_BY_ID.get(sectorId) : null;
  const locationParts = [];
  if (stn && stn.name) locationParts.push({ text: stn.name, ref: 'station:' + stationId });
  else if (stationId) locationParts.push({ text: prettyId(stationId, 'Station'), ref: 'station:' + stationId });
  if (sec && sec.name) locationParts.push({ text: sec.name, ref: 'sector:' + sectorId });
  else if (sectorId && !(stn && stn.sectorName)) locationParts.push({ text: prettyId(sectorId, 'Sector'), ref: 'sector:' + sectorId });
  else if (stn && stn.sectorName && !(sec && sec.name)) locationParts.push({ text: stn.sectorName, ref: sectorId ? 'sector:' + sectorId : null });
  const location = locationParts.length ? locationParts.map((p) => p.text).join(' · ') : null;

  // Contact: faction short (linked ladder mission) or professional path title — never portraits.
  let contact = chip.title || null;
  let contactRef = null;
  const linkedId = chip.linkedMissionId || null;
  if (linkedId && state && state.missions && Array.isArray(state.missions.active)) {
    const m = state.missions.active.find((x) => x && x.id === linkedId);
    if (m && m.factionId) {
      const fac = FACTION_BY_ID.get(m.factionId);
      if (fac && (fac.short || fac.name)) {
        contact = String(fac.short || fac.name);
        contactRef = 'faction:' + m.factionId;
      }
    }
  }
  return { contact, contactRef, location, locationParts };
}

/**
 * Compact consequence preview — linked mission stakes, choice seal, or recovery hint.
 * Labels only; no raw receipt dumps or owner-field math beyond missionConsequenceSummary.
 */
function careerConsequencePreview(chip, state) {
  if (!chip) return null;
  if (typeof chip.choiceSummary === 'string' && chip.choiceSummary.trim()) {
    return chip.choiceSummary.trim();
  }
  if (chip.canChoose && Array.isArray(chip.choices) && chip.choices.length) {
    const labels = chip.choices
      .filter((c) => c && c.id && c.enabled !== false)
      .map((c) => c.label || c.id)
      .filter(Boolean)
      .slice(0, 3);
    if (labels.length) return 'Seals: ' + labels.join(' · ');
  }
  const linkedId = chip.linkedMissionId || null;
  if (linkedId && state && state.missions && Array.isArray(state.missions.active)) {
    const m = state.missions.active.find((x) => x && x.id === linkedId);
    if (m) {
      const c = missionConsequenceSummary(m, state);
      const bits = [];
      if (c.reward > 0) bits.push('+' + formatCredits(c.reward));
      if (c.repReward > 0) bits.push('+' + c.repReward + ' rep');
      if (c.collateral > 0) bits.push(formatCredits(c.collateral) + ' stake');
      if (c.repPenalty < 0) bits.push(c.repPenalty + ' rep miss');
      if (bits.length) return bits.join(' · ');
    }
  }
  const recovery = chip.recovery;
  if (
    recovery
    && (chip.status === 'recovering' || chip.status === 'step_failed')
    && !chip.canRecover
    && Number.isFinite(recovery.secondsLeft)
    && recovery.secondsLeft > 0
  ) {
    return 'Try again in ' + Math.ceil(recovery.secondsLeft) + 's';
  }
  return null;
}

function careerStatusMod(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'active') return 'active';
  if (s === 'offered') return 'offered';
  if (s === 'step_failed' || s === 'failed') return 'failed';
  if (s === 'recovering') return 'recovering';
  if (s === 'completed' || s === 'complete') return 'complete';
  if (s === 'abandoned') return 'abandoned';
  return 'idle';
}

/** One career word: a `k-word--body` button carrying the legacy `sf-mlog-career-btn*` hooks. */
function careerWordHtml(kind, attrs, ariaLabel, label) {
  return '<li><button class="k-word k-word--body sf-mlog-career-btn sf-mlog-career-btn-' + kind + '" type="button"'
    + attrs
    + ' aria-label="' + escapeHtml(ariaLabel) + '">' + escapeHtml(wordText(label)) + '</button></li>';
}

/**
 * HTML for a mission-log career row (pure presenter → DOM). Career ladder chip on the kit: a static
 * row with the path name live, its step/place/objective lines beneath at 38 %, the progress at the
 * number slot, and the decisions and actions as body words. Emits intents; no owner writes.
 */
function careerChipHtml(chip, state) {
  if (!chip) return '';
  const careerId = chip.careerId || '';
  const title = chip.title || careerId || 'Career path';
  const stepTitle = chip.stepTitle || '';
  const statusLabel = chip.statusLabel || chip.status || '';
  const statusMod = careerStatusMod(chip.status || statusLabel);
  const progressLabel = chip.progressLabel
    || ((chip.stepsTotal > 0)
      ? ('Step ' + (chip.stepsDone || 0) + '/' + chip.stepsTotal)
      : '');
  const progressAria = (chip.stepsTotal > 0)
    ? ('Progress: step ' + Math.min(chip.stepsTotal, Math.max(1, (chip.stepsDone || 0) + (chip.status === 'completed' ? 0 : 1))) + ' of ' + chip.stepsTotal)
    : (progressLabel || 'Progress');
  const mapAction = chip.mapAction;
  const mapLabel = (mapAction && mapAction.label) || 'MAP';
  const mapTitle = (mapAction && (mapAction.title || mapAction.body)) || ('Open map for ' + (stepTitle || title));
  const choices = (chip.canChoose && Array.isArray(chip.choices)) ? chip.choices : [];
  const choiceAction = chip.choiceAction || 'choose';
  const linkedId = chip.linkedMissionId || null;
  const collapsed = !!chip.collapsed;
  const place = careerContactLocation(chip, state);
  const consequence = careerConsequencePreview(chip, state);
  // The contact slot repeats the professional path title on origin/ladder cards ("Hunter" under
  // "WARRANT ORIGIN" on the Hunter card) — say it once: drop the contact when it IS the title.
  const placeContact = (place.contact && place.contact !== title) ? place.contact : null;
  const placeLine = [placeContact, place.location].filter(Boolean).join(' · ');

  const idAttr = ' data-career-id="' + escapeHtml(careerId) + '"';
  let actions = '';
  if (chip.canAccept) {
    actions += careerWordHtml('choice', ' data-career-act="ladderAccept"' + idAttr, 'Start ' + title, 'START PATH');
  }
  if (chip.canDecline) {
    actions += careerWordHtml('abandon', ' data-career-act="ladderDecline"' + idAttr, 'Decline ' + title + ' for now', 'NOT NOW');
  }
  if (chip.canOriginAccept) {
    const acceptText = chip.originAcceptLabel || ('START ' + title.toUpperCase());
    actions += careerWordHtml('choice', ' data-career-act="originAccept"' + idAttr, acceptText + ' — ' + title, acceptText);
  }
  if (chip.canOriginDecline) {
    actions += careerWordHtml('abandon', ' data-career-act="originDecline"' + idAttr, 'Decline ' + title + ' for now', 'NOT NOW');
  }
  if (chip.canOriginRecover) {
    actions += careerWordHtml('recover', ' data-career-act="originRecover"' + idAttr, 'Reissue ' + title + ' origin contract', 'REISSUE');
  }
  if (mapAction) {
    actions += careerWordHtml('map',
      ' data-career-act="openMap"' + idAttr + mapActionButtonAttrs(mapAction, linkedId || mapAction.missionId || ''),
      mapTitle, mapLabel);
  }
  if (chip.canRecover) {
    actions += careerWordHtml('recover', ' data-career-act="recover"' + idAttr, 'Try again · ' + (stepTitle || title), 'Try again');
  }
  if (linkedId) {
    actions += careerWordHtml('track', ' data-career-act="track"' + idAttr + ' data-mid="' + escapeHtml(linkedId) + '"',
      'Track navigation for ' + title, 'TRACK NAV');
  }
  if (chip.canAbandon && !collapsed) {
    actions += careerWordHtml('abandon',
      ' data-career-act="abandon"' + idAttr + ' data-career-title="' + escapeHtml(title) + '"',
      'Abandon ' + title, 'ABANDON');
  }

  let choiceHtml = '';
  if (choices.length) {
    // Decisions are toggles: the chosen one carries aria-pressed (the kit draws its rule).
    choiceHtml = '<ul class="k-words k-words--row sf-mlog-career-choices" role="group" aria-label="Path decisions">'
      + choices.map((c) => {
        if (!c || !c.id) return '';
        const label = c.label || c.id;
        const blocked = c.enabled === false;
        const selected = c.selected === true;
        return careerWordHtml('choice',
          ' data-career-act="' + escapeHtml(choiceAction) + '"' + idAttr
          + ' data-choice-id="' + escapeHtml(c.id) + '"'
          + ' data-choice-selected="' + (selected ? 'true' : 'false') + '"'
          + ' aria-pressed="' + (selected ? 'true' : 'false') + '"'
          + (blocked ? ' disabled' : ''),
          label + ' for ' + (stepTitle || title), label);
      }).join('')
      + '</ul>';
  }

  const subLine = (cls, text, attrs = '') => (text
    ? '<div class="k-row__sub ' + cls + '"' + attrs + '>' + escapeHtml(text) + '</div>'
    : '');

  return '<div class="k-row k-row--static sf-mlog-career'
    + (collapsed ? ' sf-mlog-career--collapsed' : '')
    + ' sf-mlog-career--' + statusMod + '"'
    + ' data-testid="mission-log-career-chip"'
    + idAttr
    + ' data-career-status="' + escapeHtml(String(chip.status || statusLabel || '')) + '"'
    + ' role="region"'
    + ' aria-label="' + escapeHtml(title + (statusLabel ? (', ' + statusLabel) : '')) + '">'
    + '<div>'
    +   '<span class="k-row__name sf-mlog-career-title">' + escapeHtml(title) + '</span>'
    +   (statusLabel
      ? '<div class="k-row__sub sf-mlog-career-status" role="status">' + escapeHtml(String(statusLabel)) + '</div>'
      : '')
    +   subLine('sf-mlog-career-step', stepTitle)
    +   (placeLine
      ? '<div class="k-row__sub sf-mlog-career-place" aria-label="'
        + escapeHtml([placeContact ? ('Contact ' + placeContact) : '', place.location ? ('Location ' + place.location) : ''].filter(Boolean).join(', '))
        + '">'
        + (placeContact
          ? '<span class="sf-mlog-career-contact">' + (place.contactRef ? entitySpanHtml(place.contactRef, escapeHtml(placeContact)) : escapeHtml(placeContact)) + '</span>'
          : '')
        + (placeContact && place.location ? '<span class="sf-mlog-career-place-sep" aria-hidden="true"> · </span>' : '')
        + (place.location
          ? '<span class="sf-mlog-career-location">'
            + place.locationParts.map((p) => (p.ref ? entitySpanHtml(p.ref, escapeHtml(p.text)) : escapeHtml(p.text))).join(' · ')
            + '</span>'
          : '')
        + '</div>'
      : '')
    +   subLine('sf-mlog-career-objective', chip.objective)
    +   subLine('sf-mlog-career-next', chip.nextAction, ' aria-live="polite"')
    +   subLine('sf-mlog-career-consequence', consequence, ' aria-label="Consequence preview"')
    +   subLine('sf-mlog-career-fail', chip.failureLine, ' aria-live="polite"')
    +   subLine('sf-mlog-career-receipt', chip.receiptLine, ' aria-live="polite"')
    +   choiceHtml
    +   (actions ? '<ul class="k-words k-words--row sf-mlog-career-actions" role="group" aria-label="Career actions">' + actions + '</ul>' : '')
    + '</div>'
    + '<span class="k-row__num sf-mlog-career-progress"'
    +   (progressLabel ? ' aria-label="' + escapeHtml(progressAria) + '"' : '')
    +   '>' + escapeHtml(progressLabel) + '</span>'
    + '</div>';
}

const CURRENT_LADDER_STATUSES = new Set(['offered', 'active', 'recovering', 'step_failed']);

function ladderOwnsMissionLogCareer(chip) {
  if (!chip) return false;
  return !!(chip.canAccept || chip.canDecline)
    || CURRENT_LADDER_STATUSES.has(String(chip.status || ''));
}

function careerChipHasCurrentAction(chip) {
  if (!chip) return false;
  return ladderOwnsMissionLogCareer(chip)
    || !!(chip.canOriginAccept || chip.canOriginDecline || chip.canOriginRecover || chip.canChoose);
}

/**
 * Choose one live card per career while keeping independent origin and ladder ownership clear.
 * A ladder that is active, offered, or prereq-eligible owns that career's Mission Log card;
 * otherwise the in-flight origin card remains the player-facing choice. Completed ladder cards
 * remain useful as a fallback receipt, but do not crowd a list with a current action.
 */
export function mergeMissionLogCareerChips(originCards = [], ladderChips = []) {
  const origins = Array.isArray(originCards) ? originCards.filter(Boolean) : [];
  const ladders = Array.isArray(ladderChips) ? ladderChips.filter(Boolean) : [];
  const ladderByCareer = new Map();
  for (const chip of ladders) {
    const id = String(chip.careerId || '');
    if (id) ladderByCareer.set(id, chip);
  }

  const chosen = [];
  const used = new Set();
  for (const origin of origins) {
    const id = String(origin.careerId || '');
    const ladder = id ? ladderByCareer.get(id) : null;
    const card = ladderOwnsMissionLogCareer(ladder) ? ladder : origin;
    chosen.push(card);
    if (id) used.add(id);
  }
  for (const ladder of ladders) {
    const id = String(ladder.careerId || '');
    if (!id || used.has(id)) continue;
    chosen.push(ladder);
    used.add(id);
  }

  const hasCurrentAction = chosen.some(careerChipHasCurrentAction);
  if (!hasCurrentAction) return chosen;
  return chosen.filter((chip) => String(chip.status || '') !== 'completed');
}


function isMissionLogKey(ev) {
  const key = ev && ev.key;
  return key === BINDINGS.missionLog.key || key === BINDINGS.missionLog.label;
}

function stationRouteAction(stationId, title = 'Open Star Map') {
  const station = STATION_INFO.get(stationId);
  return mapHandoffAction({
    focus: MAP_FOCUS.GALAXY,
    label: 'STAR MAP',
    title,
    body: station
      ? `Plot a route to ${station.name} in ${station.sectorName}.`
      : 'Open the chart and review the next story destination.',
    stationId,
    sectorId: station && station.sectorId,
    source: 'missionLog-story',
  });
}

const FINAL_DISPOSITION_ROUTES = Object.freeze({
  A: Object.freeze({
    interfaceLabel: 'ASH CACHE MISSIONS',
    routeInstruction: 'Dock at Ash Cache, open Ash Cache Missions, and review the Concord commission row.',
  }),
  B: Object.freeze({
    interfaceLabel: 'ASH CACHE MISSIONS',
    routeInstruction: 'Dock at Ash Cache, open Ash Cache Missions, and review the Quiet routing row.',
  }),
  C: Object.freeze({
    interfaceLabel: 'ASHFALL · UNFILED DRIVE',
    routeInstruction: 'In Ashfall with a full hold and no active contract, charge the destinationless drive.',
  }),
  D: Object.freeze({
    interfaceLabel: 'ASHFALL · DEPARTURE PREFLIGHT',
    routeInstruction: 'Carry the Kurtz ledger, start a normal Ashfall departure, then choose STAY.',
  }),
  E: Object.freeze({
    interfaceLabel: 'ASH CACHE BAR · COURIER',
    routeInstruction: 'Dock at Ash Cache, open Bar, and review the Settlement Courier’s terms. Only currently available alternatives need to be declined.',
  }),
});
const FINAL_DISPOSITION_PRIORITY = Object.freeze(['E', 'C', 'D', 'A', 'B']);

/** Read-only truth for the five authored interfaces; never files or advances an ending. */
export function finalDispositionRoutes(state) {
  const declinedIds = new Set(Array.isArray(state?.story?.endgameDeclined)
    ? state.story.endgameDeclined : []);
  return ENDING_IDS.map((id) => {
    const def = endingDef(id);
    const eligibility = evaluateEndingEligibility(state, id);
    const declined = declinedIds.has(id);
    const ready = eligibility.eligible && !declined;
    const route = FINAL_DISPOSITION_ROUTES[id];
    return Object.freeze({
      id,
      title: def.title,
      interfaceLabel: route.interfaceLabel,
      routeInstruction: route.routeInstruction,
      status: declined ? 'declined' : ready ? 'ready' : 'locked',
      ready,
      declined,
      reason: declined
        ? 'Previously declined; another disposition may still be filed.'
        : ready ? 'Requirements met at this physical interface.'
          : (eligibility.unmet[0]?.text || 'Requirements not yet met.'),
      unmetCount: eligibility.unmet.length,
    });
  });
}

function dispositionRouteRowsHtml(routes) {
  if (!Array.isArray(routes) || !routes.length) return '';
  // Five static rows: the route letter and name live, its interface and reason beneath, its state
  // at the number slot.
  return '<ul class="k-rows sf-mlog-ending-routes" aria-label="Five final disposition routes">'
    + routes.map((route) => {
      const status = route.status === 'ready' || route.status === 'declined' ? route.status : 'locked';
      return '<li class="k-row k-row--static sf-mlog-ending-route sf-mlog-ending-route--' + status + '" data-ending-route="' + escapeHtml(route.id) + '">' +
        '<div>' +
          '<span class="k-row__name">' + escapeHtml(route.id) + ' · ' + escapeHtml(route.title) + '</span>' +
          '<div class="k-row__sub">' + escapeHtml(route.interfaceLabel) + ' · ' + escapeHtml(route.reason) + '</div>' +
        '</div>' +
        '<span class="k-row__num">' + escapeHtml(wordText(status.toUpperCase())) + '</span>' +
      '</li>';
    }).join('')
    + '</ul>';
}

export function setPieceContinuationAction(state) {
  const missions = state && state.missions || {};
  const boards = missions.boards && typeof missions.boards === 'object' ? missions.boards : {};
  const receipts = Array.isArray(missions.receipts) ? missions.receipts : [];
  const posted = [];
  for (const [boardStationId, board] of Object.entries(boards)) {
    for (const offer of board && Array.isArray(board.slots) ? board.slots : []) {
      const cause = offer && offer.cause;
      if (!offer || offer.source !== 'setPieceMission' || !cause || !cause.chainId) continue;
      if ((cause.stageIndex | 0) <= 0 && (cause.attempt | 0) <= 0) continue;
      posted.push({ offer, cause, stationId: offer.stationId || boardStationId });
    }
  }
  if (!posted.length) return null;

  const postedChains = new Set(posted.map((row) => row.cause.chainId));
  const stationIdsByChain = new Map();
  for (const row of posted) {
    const ids = stationIdsByChain.get(row.cause.chainId) || new Set();
    if (row.stationId) ids.add(row.stationId);
    stationIdsByChain.set(row.cause.chainId, ids);
  }
  const latestReceipt = receipts.find((receipt) => {
    if (!receipt || !postedChains.has(receipt.chainId)) return false;
    const expected = stationIdsByChain.get(receipt.chainId) || new Set();
    return Array.isArray(receipt.nextStationIds)
      && receipt.nextStationIds.some((stationId) => expected.has(stationId));
  }) || receipts.find((receipt) => receipt && postedChains.has(receipt.chainId)) || null;
  const selectedChainId = latestReceipt && latestReceipt.chainId || [...postedChains].sort()[0];
  const selected = posted.filter((row) => row.cause.chainId === selectedChainId);

  const maxStage = Math.max(...selected.map((row) => row.cause.stageIndex | 0));
  const atStage = selected.filter((row) => (row.cause.stageIndex | 0) === maxStage);
  const maxAttempt = Math.max(...atStage.map((row) => row.cause.attempt | 0));
  const current = atStage.filter((row) => (row.cause.attempt | 0) === maxAttempt)
    .sort((a, b) => String(a.offer.id).localeCompare(String(b.offer.id)));
  const stationIds = [...new Set(current.map((row) => row.stationId).filter(Boolean))];
  const stationNames = stationIds.map((stationId) => {
    const info = STATION_INFO.get(stationId);
    return info && info.name ? info.name : prettyId(stationId, 'the posted contract board');
  });
  const first = current[0];
  const receipt = latestReceipt && latestReceipt.chainId === first.cause.chainId ? latestReceipt : null;
  const retrying = maxAttempt > 0 || !!(receipt && receipt.outcome && receipt.outcome !== 'completed');
  const house = receipt && receipt.house || first.cause.house || 'Contract House';
  const voice = receipt && (receipt.recoveryText || receipt.houseText) || '';
  const destination = stationNames.length === 1
    ? stationNames[0]
    : stationNames.length > 1 ? stationNames.join(' or ') : 'the posted contract board';
  const title = current.length === 1
    ? (first.offer.title || 'Continue the authored contract')
    : 'Choose the next contract route';
  const routeBody = `${voice ? voice + ' ' : ''}Dock at ${destination} and open Missions.`;
  const oneStation = stationIds.length === 1 ? STATION_INFO.get(stationIds[0]) : null;

  return {
    tone: retrying ? 'warn' : 'primary',
    label: retrying ? 'RECOVERY POSTED' : 'NEXT CONTRACT',
    title,
    body: `${house}: ${routeBody}`,
    meta: `STAGE ${maxStage + 1} · ${destination}`,
    mapAction: mapHandoffAction({
      focus: MAP_FOCUS.GALAXY,
      label: 'STAR MAP',
      title: stationIds.length === 1 ? `Plot route to ${destination}` : 'Compare continuation boards',
      body: stationIds.length === 1
        ? `Plot the route to ${destination} for the next contract stage.`
        : 'Open the galaxy chart and compare the posted continuation boards.',
      stationId: stationIds.length === 1 ? stationIds[0] : null,
      sectorId: oneStation && oneStation.sectorId || null,
      source: 'missionLog-setPiece',
    }),
  };
}

function replayStage(state, chain, run) {
  if (!chain || !run) return null;
  if (run.stageIndex === 0) return { stage: chain.opening, branch: null };
  const branch = chain.branches.find((option) => option.id === run.branchId) || null;
  if (run.stageIndex === 1) return branch ? { stage: branch.mission, branch } : null;
  if (run.stageIndex === 2) return branch ? { stage: branch.finale, branch } : null;
  return null;
}

/** FND-CONTENT-STORY-PAYS: the ending the pilot chose, named for the Log — letter and title. */
function chosenEndingLabel(state) {
  const story = (state && state.story) || {};
  const id = story.endgameChoice || (story.postEnding && story.postEnding.choiceId) || null;
  if (!id) return null;
  const def = endingDef(id);
  return `ENDING ${id}${def && def.title ? ` · ${String(def.title).toUpperCase()}` : ''}`;
}

/** The incomplete post-ending objective, or null once continuity is missing or finished. */
export function postEndingContinuityObjective(state) {
  const story = state && state.story || {};
  if (!story.endgameResolved && !story.endgameChoice && !(story.flags && story.flags.sandboxContinued)) return null;
  const continuity = story.postEnding || null;
  if (!continuity || continuity.status === 'complete') return null;
  const progress = Math.max(0, Number(continuity.progress) || 0);
  const target = Math.max(1, Number(continuity.target) || 1);
  return {
    tone: 'primary',
    label: chosenEndingLabel(state) || 'OPEN FRONTIER',
    title: continuity.title || 'The work continues',
    body: continuity.objective || 'Continue career and world activity after the final disposition.',
    meta: `${progress}/${target} · WORLD CONTINUES`,
  };
}

function postEndingStoryAction(state) {
  const objective = postEndingContinuityObjective(state);
  if (objective) return objective;
  const story = state && state.story || {};
  if (!story.endgameResolved && !story.endgameChoice && !(story.flags && story.flags.sandboxContinued)) return null;
  const continuity = story.postEnding || null;

  const choiceId = continuity && continuity.choiceId;
  const chain = choiceId && postEndingReplayChain(choiceId);
  const run = state && state.missions && state.missions.postEndingReplay;
  if (!chain) {
    return {
      tone: 'info',
      label: 'SANDBOX',
      title: 'The frontier remains open',
      body: 'Career contracts, claims, trade, mining, combat, and exploration continue after 47-A.',
      meta: (chosenEndingLabel(state) ? `${chosenEndingLabel(state)} · ` : '') + 'NO CREDITS ROLL · KEEP FLYING',
    };
  }

  if (run && run.status === 'completed') {
    return {
      tone: 'info',
      label: 'SANDBOX',
      title: `${chain.title} changed the world`,
      body: 'Continue careers and regional work. This route returns after the next board refresh.',
      meta: (chosenEndingLabel(state) ? `${chosenEndingLabel(state)} · ` : '') + `CYCLE ${(Number(run.cycle) || 0) + 1} COMPLETE`,
    };
  }

  if (run && run.stageIndex === 1 && !run.branchId) {
    const options = chain.branches.map((option) => {
      const station = STATION_INFO.get(option.mission.boardStationId);
      return `${option.label} at ${station ? station.name : option.mission.boardStationId}`;
    });
    return {
      tone: 'primary',
      label: 'EPILOGUE',
      title: 'Choose the consequence you will carry',
      body: `${chain.choicePrompt} ${options.join(' · ')}. Dock at either board to commit.`,
      meta: 'TWO ROUTES · ONE PERSISTENT OUTCOME',
      mapAction: mapHandoffAction({
        focus: MAP_FOCUS.GALAXY,
        label: 'STAR MAP',
        title: 'Compare branch destinations',
        body: 'Open the galaxy chart and compare the two authored continuation routes.',
        source: 'missionLog-story-branch',
      }),
    };
  }

  const descriptor = replayStage(state, chain, run || { stageIndex: 0, branchId: null });
  if (descriptor && descriptor.stage) {
    const stationId = descriptor.stage.boardStationId;
    const station = STATION_INFO.get(stationId);
    const stateLabel = run && run.status === 'recovering'
      ? 'Recovery copy ready'
      : run && run.status === 'offered'
        ? 'Offer posted'
        : 'Next route';
    return {
      tone: run && run.status === 'recovering' ? 'warn' : 'primary',
      label: 'EPILOGUE',
      title: descriptor.stage.title || chain.title,
      body: `${descriptor.stage.instruction} ${stateLabel}: dock at ${station ? station.name : stationId} and open Missions.`,
      meta: `${chain.title.toUpperCase()} · ${(Number(run && run.stageIndex) || 0) + 1}/3`,
      mapAction: stationRouteAction(stationId, `Plot route to ${station ? station.name : 'the next board'}`),
    };
  }

  return {
    tone: 'info',
    label: 'SANDBOX',
    title: 'The frontier remains open',
    body: 'Continue career contracts, claims, trade, mining, combat, and exploration while the next route settles.',
    meta: (chosenEndingLabel(state) ? `${chosenEndingLabel(state)} · ` : '') + 'WORLD CONTINUES',
  };
}

function offeredEndingAction(state) {
  const story = state && state.story || {};
  if (!story.endgameOffered || story.endgameResolved || story.endgameChoice) return null;
  const routes = finalDispositionRoutes(state);
  const primary = FINAL_DISPOSITION_PRIORITY
    .map((id) => routes.find((route) => route.id === id))
    .find((route) => route?.ready) || null;
  const nearest = primary || routes
    .filter((route) => !route.declined)
    .sort((a, b) => a.unmetCount - b.unmetCount || a.id.localeCompare(b.id))[0] || routes[0];
  const station = STATION_INFO.get('station_ashcache');
  const readyCount = routes.filter((route) => route.ready).length;
  const declinedCount = routes.filter((route) => route.declined).length;
  let title = 'Prepare a final disposition';
  let body = nearest
    ? `${nearest.routeInstruction} First unmet condition: ${nearest.reason}`
    : 'Return to Ash Cache to review the final disposition routes.';
  let action;
  let actionLabel;
  let mapAction = stationRouteAction('station_ashcache', `Plot route to ${station ? station.name : 'Ash Cache'}`);

  if (primary?.id === 'A' || primary?.id === 'B') {
    title = 'File 47-A at Ash Cache';
    body = primary.routeInstruction;
  } else if (primary?.id === 'C') {
    title = 'Charge an unfiled jump from Ashfall';
    body = primary.routeInstruction;
    action = 'endgameUnfiledJump';
    actionLabel = 'CHARGE UNFILED JUMP';
    mapAction = null;
  } else if (primary?.id === 'D') {
    title = 'Choose whether the ledger leaves Ashfall';
    body = primary.routeInstruction;
    mapAction = mapHandoffAction({
      focus: MAP_FOCUS.GALAXY,
      label: 'STAR MAP',
      title: 'Choose a registered Ashfall departure',
      body: 'Plot a normal destination, then start the departure to reach the stay-or-leave preflight.',
      sectorId: 'sector_ashfall_reach',
      source: 'missionLog-ending-d',
    });
  } else if (primary?.id === 'E') {
    title = 'Meet the next Courier at Ash Cache';
    body = primary.routeInstruction;
  }

  return {
    tone: 'primary',
    label: 'FINAL DISPOSITION',
    title,
    body,
    meta: `${readyCount} READY · ${declinedCount} DECLINED · CONFIRMATION REQUIRED`,
    primaryEndingId: primary?.id || null,
    routeOptions: routes,
    action,
    actionLabel,
    secondaryAction: 'endgameSandbox',
    secondaryActionLabel: 'CONTINUE WITHOUT FILING',
    mapAction,
  };
}

/** W1 Journey: the act is its own line/chip on a story action, never a label prefix. */
function attachJourneyAct(action, state) {
  if (!action) return action;
  const story = state && state.story;
  if (!story || journeyActStoryClosed(story)) return action;
  const act = journeyActForBeat(story.beatIndex);
  if (!act) return action;
  const line = localizeText(journeyActLabel(act));
  action.actLine = line;
  action.meta = action.meta ? `${line} · ${action.meta}` : line;
  return action;
}

/** The persistent Journal campaign strip: the act survives a tracked job and a quiet board. */
export function journalJourneyActStrip(state) {
  const story = state && state.story;
  if (!story || journeyActStoryClosed(story)) return null;
  const act = journeyActForBeat(story.beatIndex);
  if (!act) return null;
  return {
    actNum: act.num,
    label: localizeText(journeyActLabel(act)),
    goal: story.beatIndex === 1 ? '' : localizeText(act.goal || ''),
    verb: localizeText(act.verb || ''),
  };
}

export function storyActionForBeat(beat, state) {
  const story = state && state.story || {};
  const postEnding = postEndingStoryAction(state);
  if (postEnding) return postEnding;
  const offered = offeredEndingAction(state);
  if (offered) return offered;
  const branch = story.branch || null;
  const chainProgress = story.chainProgress || 0;
  switch (beat && beat.beat) {
    case 0:
      return {
        tone: 'primary',
        label: 'STORY',
        title: 'Follow the anomaly',
        body: 'Mine the anomalous ore deposit, then dock at Helios Station.',
        meta: 'Mining',
      };
    case 1: {
      const scale = kesslerScaleWaypoint(state);
      if (scale) {
        const waypoint = state.nav?.waypoint;
        const localFix = state.world?.currentSectorId === scale.sectorId
          && waypoint?.sectorId === scale.sectorId && waypoint.kind === 'story'
          && waypoint.storyBeat === scale.storyBeat && waypoint.label === scale.label
          && waypoint.pos?.x === scale.pos.x && waypoint.pos?.z === scale.pos.z;
        return {
          tone: 'primary',
          label: 'STORY',
          title: `Check the manifest · ${scale.sectorName}`,
          body: scale.reason,
          meta: 'Scale 4',
          ...(localFix ? {
            markerLabel: scale.label,
            mapAction: mapHandoffAction({ focus: MAP_FOCUS.LOCAL, sectorId: scale.sectorId,
              pos: scale.pos, selectionTarget: 'active-waypoint', title: 'Open Scale 4 on the Chart' }),
          } : {}),
        };
      }
      const completed = story.campaign47a?.stepProgress?.['1']?.completed;
      if (Array.isArray(completed) && completed.includes('alloy_run')
          && completed.includes('scale_4') && !completed.includes('infested')) {
        const tag = 'campaign47a:b1:infested';
        const active = (state?.missions?.active || []).some((mission) =>
          mission?.status === 'active' && mission.storyTag === tag);
        const slots = state?.missions?.boards?.station_tethys?.slots;
        const offer = Array.isArray(slots) && slots.find((row) =>
          row?.storyTag === tag && row.stationId === 'station_tethys');
        if (!active && offer) {
          const station = STATION_INFO.get(offer.stationId);
          const waypoint = state.nav?.waypoint;
          const boardFix = station && waypoint?.kind === 'story' && waypoint.storyBeat === 1
            && waypoint.stationId === offer.stationId && waypoint.sectorId === station.sectorId
            && waypoint.label === offer.title;
          return {
            tone: 'primary',
            label: 'CONTRACT',
            title: 'Furnace Detail · the infested hauler',
            body: 'At Tethys Junction, take Furnace Detail from Missions. Read the brief and prepare for the Ceres refinery.',
            meta: 'Tethys board',
            ...(boardFix ? {
              markerLabel: waypoint.label,
              mapAction: mapHandoffAction({
                focus: state.world?.currentSectorId === station.sectorId ? MAP_FOCUS.LOCAL : MAP_FOCUS.GALAXY,
                sectorId: station.sectorId, stationId: offer.stationId, source: 'missionLog-story',
                title: `Open ${station.name} on the Chart`,
              }),
            } : {}),
          };
        }
        return null;
      }
      if (Array.isArray(completed) && completed.length) return null;
      if ((state?.missions?.active || []).some((mission) => mission?.status === 'active'
          && mission.storyTag === 'campaign47a:b1:alloy_run')) return null;
      return {
        tone: 'primary',
        label: 'CONTRACT',
        title: 'Weigh-In · sealed alloy delivery',
        body: 'At Helios, take Weigh-In from Missions. Deliver the preloaded alloys to Tethys and compare the manifest.',
        meta: 'Helios board',
      };
    }
    case 2: {
      // The tracker walks the live B2 step list; the Journal's "what next" must not keep saying
      // "arm for a bounty" after the Cinder Board is already cleared. Read the same sidecar the
      // tracker reads (campaign47a.stepProgress) and name the next ordered step.
      const completed = new Set(story.campaign47a?.stepProgress?.['2']?.completed || []);
      if (completed.has('cinder_board') && !completed.has('compost')) {
        return {
          tone: 'primary',
          label: 'COMPOST',
          title: 'Feed the Compost Run',
          body: 'The paid 240t run is optional; a garden growth on the books also opens the Nest.',
          meta: 'B2 · Compost Run',
        };
      }
      if (completed.has('compost') && !completed.has('nest')) {
        return {
          tone: 'primary',
          label: 'SOUTH LANE',
          title: 'Clear the Nest',
          body: 'Approach the Nest in the south radiation lane from the east; fight or withdraw alive.',
          meta: 'B2 · The Nest',
        };
      }
      if (completed.has('nest') && !completed.has('elroy')) {
        return {
          tone: 'primary',
          label: 'REGISTRY',
          title: 'Read the Registry Writ',
          body: 'Dock at Tethys Junction and take the registry writ; scan before choosing force or custody.',
          meta: 'B2 · Registry Writ',
        };
      }
      const cinder = cinderJournalAction(state);
      if (cinder) return cinder;
      const deskId = 'station_tethys';
      const desk = STATION_INFO.get(deskId);
      const slots = state?.missions?.boards?.[deskId]?.slots;
      const posted = desk && Array.isArray(slots) && slots.some(offer => authoredCinderRoute(offer)
        && offer.stationId === deskId && offer.type === 'patrol_clear');
      const signed = (state?.missions?.active || []).some(m => m?.storyTag === CINDER_TAG && m.status === 'active');
      const waypoint = state?.nav?.waypoint;
      const boardFix = posted && !signed && !completed.has('cinder_board')
        && waypoint?.kind === 'story' && waypoint.storyBeat === beat.beat
        && waypoint.stationId === deskId && waypoint.sectorId === desk.sectorId && waypoint.label;
      return {
        tone: 'primary',
        label: 'CINDER CONTRACT',
        title: 'Three clearances, one real hull',
        body: 'Read Rook’s Cinder posting at Tethys. In Charon, clear Cinder One, Two and Three and tow one actual marked hull to Rook’s 100-m ring at Expanse at 8 m/s or slower. Quiet Line payment is not Rook proof; losing every hull closes clearance for no contract pay.',
        meta: 'Tethys desk → Charon lane → Expanse ring',
        ...(boardFix ? {
          markerLabel: waypoint.label,
          mapAction: mapHandoffAction({
            focus: state.world?.currentSectorId === desk.sectorId ? MAP_FOCUS.LOCAL : MAP_FOCUS.GALAXY,
            sectorId: desk.sectorId, stationId: deskId, source: 'missionLog-story',
            title: `Open ${desk.name} on the Chart`,
          }),
        } : {}),
      };
    }
    case 3:
      return {
        tone: 'primary',
        label: 'SHIPYARD',
        title: 'Fund the next hull',
        body: 'Run short hauls, mining, or safe bounty work until a tier-2 hull is affordable.',
        meta: ((state && state.player && state.player.credits) || 0).toLocaleString() + ' cr',
      };
    case 4:
      return book4ChoiceAction(state);
    case 5: {
      const paperwork = patrolPaperworkAction(state);
      if (paperwork) return paperwork;
      return {
        tone: 'primary',
        label: 'CHAIN',
        title: branch ? 'Advance ' + storyBeatDisplayName(branch) + ' work' : 'Prove a path',
        body: 'Complete your faction chain and keep the next contract tracked between docks.',
        meta: chainProgress ? (chainProgress + ' done') : 'Faction',
      };
    }
    case 6: {
      const paper = patrolPaperworkAction(state);
      if (paper?.label === 'WRECK RECORD') return paper;
      const charter = seedCharterOffer(state);
      if (charter) {
        // Keep any observed wreck record — and its Weighing boundary — verbatim; only the
        // generic deploy-anything call to action is replaced by this charter's berth.
        const record = paper ? paper.body.replace(' Deploy a drone, trader, or outpost to start earning while you fly.', '') : '';
        return { tone: 'primary', label: 'FIRST RUN', title: 'Meet the crew at Belt Outpost',
          body: 'Belt Outpost in Ceres offers one fully crewed Hauler for ' + charter.costCr.toLocaleString()
            + ' cr, plus ' + charter.upkeepPerMin + ' cr per minute upkeep. Dock there and open Automation. Read the first paid receipt in Traders; buying the charter is not income. Deploy a drone through research if you prefer that route.'
            + (record ? ' ' + record : ''),
          meta: 'Crewed service · no research grant', mapAction: stationRouteAction(SEED_CHARTER_STATION, 'Plot route to Belt Outpost') };
      }
      if (paper) return paper;
      return {
        tone: 'primary',
        label: 'ASSET',
        title: 'Plant income',
        body: 'Deploy a drone, trader, or outpost so the sector starts earning while you fly.',
        meta: 'Passive',
      };
    }
    case 7:
      {
        // Pre-offer Deep Reach guidance. The live shared gate (story/endings/eligibility.js) is
        // the truth: a recorded history — the Deep Reach operation, or Kurtz ledger custody
        // backed by three kinds of recorded work — and the Ash Cache desk. Net worth and branch
        // standing are door-A commission facts, not a universal gate; this card must not teach
        // them as one (the endings packet retired that gate and left this card as a residual).
        const facts = snapshotEndingFacts(state);
        let history;
        if (facts.deepReachComplete) {
          history = 'The Deep Reach operation is on record.';
        } else if (facts.independentWitness) {
          history = 'Ledger custody and three kinds of recorded work stand on their own.';
        } else if (facts.hasLedger) {
          history = `You hold the Kurtz ledger; ${facts.careerEvidence.length} of 3 kinds of`
            + ' recorded work back it — trades, contracts, named kills, assets, archives, mercy.';
        } else {
          history = 'Fly the Deep Reach operation — or take the Kurtz ledger and back it'
            + ' with 3 kinds of recorded work.';
        }
        const desk = facts.deskVisited
          ? 'The Ash Cache desk has your file.'
          : 'Dock at Ash Cache in Ashfall Reach and open the desk.';
        return {
          tone: 'primary',
          label: 'ENDGAME',
          title: facts.readyByHistory ? 'Bring Ashfall your record' : 'Run the Ashfall operation',
          body: `${history} ${desk} A filed disposition reviews the record, not the purse.`,
          meta: `HISTORY ${facts.readyByHistory ? 'RECORDED' : 'OPEN'} · DESK ${facts.deskVisited ? 'VISITED' : 'PENDING'}`,
          mapAction: stationRouteAction('station_ashcache', 'Plot route to Ash Cache'),
        };
      }
    default:
      return beat ? {
        tone: 'primary',
        label: 'STORY',
        title: storyBeatDisplayName(beat.id),
        body: beat.objective || 'Follow the current story objective.',
        meta: 'Beat ' + beat.beat,
      } : null;
  }
}

const PERSISTENT_CAMPAIGN_LABELS = new Set([
  'FINAL DISPOSITION', 'OPEN FRONTIER', 'AFTER 47-A', 'SANDBOX',
]);

/**
 * Keep the final disposition / post-ending thread visible beside ordinary work whenever that
 * work owns CURRENT ACTION. Earlier story beats remain folded into the single-command policy.
 */
export function persistentCampaignAction(state, activeMissions = [], trackedMissionId = null, commissionSelected = false) {
  const beatIndex = state && state.story ? (state.story.beatIndex || 0) : 0;
  const action = attachJourneyAct(storyActionForBeat(STORY_BEATS[beatIndex], state), state);
  const label = String(action && action.label || '');
  const isEndingLabel = /^ENDING [A-E]$/.test(label);
  if (!action || (!PERSISTENT_CAMPAIGN_LABELS.has(label) && !isEndingLabel)) return null;
  const active = (activeMissions || []).filter((mission) => mission && mission.status === 'active');
  const tracked = trackedMissionId ? active.find((mission) => mission.id === trackedMissionId) : null;
  const ordinaryWorkOwnsCurrent = !!tracked || active.length > 0 || !!tradeRouteAction(state) || commissionSelected;
  return ordinaryWorkOwnsCurrent ? action : null;
}

/** True while the staged first-session tutorial owns the single opening command surface. */
export function stagedOpeningOwnsCommand(state) {
  const gameplay = state && state.settings && state.settings.gameplay;
  if (gameplay && gameplay.tutorialHints === false) return false;
  const ob = state && state.onboarding;
  return !!(ob && ob.active && !ob.finished);
}

function openingRecoveryMapAction(state, mission) {
  const waypoint = state?.nav?.waypoint;
  if (!waypoint || !stagedOpeningOwnsCommand(state) || state.story?.beatIndex !== 0
    || mission?.storyTag !== 'campaign47a:b0:recovery') return null;
  const seamMarker = waypoint.onboarding === true && waypoint.markerId === 'onboarding:seam';
  const trackedMarker = waypoint.kind === 'mission' && waypoint.missionId === mission.id;
  if ((!seamMarker && !trackedMarker) || waypoint.label !== '47-A sample') return null;
  const action = missionMapAction(state, mission, true);
  return action?.selectionTarget === '47a-recovery-fix' ? action : null;
}

export function recommendedActions(state, activeMissions, trackedMissionId) {
  const active = (activeMissions || []).filter((m) => m && m.status === 'active');
  const tracked = trackedMissionId ? active.find((m) => m.id === trackedMissionId) : null;
  const beatIndex = state && state.story ? (state.story.beatIndex || 0) : 0;
  const storyBeat = STORY_BEATS[beatIndex];
  const storyAction = attachJourneyAct(storyActionForBeat(storyBeat, state), state);
  const activeTradeRoute = tradeRouteAction(state);
  const setPieceContinuation = setPieceContinuationAction(state);
  const cargo = cargoLoad(state);
  const readiness = serviceReadinessAction(state, tracked ? [tracked] : active);
  const actions = [];
  // Staged tutorial owns one opening command (story first-route / "Follow the anomaly").
  // Cold-start 47-A stays tracked for later handoff and still appears in ACTIVE MISSIONS cards,
  // but must not promote a competing CURRENT ACTION or mission-kind waypoint during teaching.
  const openingOwns = stagedOpeningOwnsCommand(state);
  // A tracked job that settled failed/expired is no longer tracked: the head says so (and why,
  // from its receipt) and offers the nearest live contract as a manual Track choice — the
  // derivation never pins it. With nothing live, the return-to-chart line stands instead.
  const untracked = openingOwns ? null : untrackedNextAction(state);

  if (openingOwns && storyAction) {
    const recovery = active.find(m => m.storyTag === 'campaign47a:b0:recovery');
    if (openingRecoveryMapAction(state, recovery)) storyAction.markerLabel = state.nav.waypoint.label;
    // The opening asks one thing at a time and the tracker says it ("Latch the loose rock. (F)");
    // the log's current action says the same, not story beat 0's old "Follow the anomaly / mine
    // the anomalous ore" — the rope, the throw and the berth all come before the sample now.
    const live = state.onboarding && typeof state.onboarding.beatAction === 'string'
      ? state.onboarding.beatAction.trim() : '';
    if (live) {
      storyAction.title = live;
      storyAction.body = 'First flight, one step at a time. The 47-A sample comes after your first dock at Helios.';
      storyAction.meta = 'First flight';
    }
    actions.push(storyAction);
  } else if (untracked) {
    const why = failReasonWord(untracked.settled.reason)
      || (untracked.settled.outcome === 'expired' ? 'the window lapsed' : 'the contract ended');
    const explanation = untracked.settled.title + ' is no longer tracked — ' + why + '.';
    if (untracked.candidate) {
      actions.push({
        tone: 'warn',
        label: 'UNTRACKED',
        title: 'Track ' + missionTitle(untracked.candidate),
        body: explanation,
        meta: active.length === 1 ? '1 active' : active.length + ' active',
        action: 'track',
        actionLabel: 'TRACK NAV',
        missionId: untracked.candidate.id,
      });
    } else {
      actions.push({
        tone: 'warn',
        label: 'UNTRACKED',
        title: untracked.settled.title,
        body: explanation + ' ' + EMPTY_TEXT,
        meta: 'Nothing tracked',
        mapAction: mapHandoffAction({ focus: MAP_FOCUS.GALAXY, title: 'Open the chart',
          body: 'Plot a route to a station board and review the work posted there.',
          source: 'missionLog-untracked' }),
      });
    }
  } else if (tracked) {
    const mapAction = missionMapAction(state, tracked, true);
    const brief = missionCommandBrief(tracked, state);
    actions.push({
      tone: 'primary',
      label: 'TRACKED',
      title: missionTitle(tracked),
      body: stripNextPrefix(nextStepText(tracked, state)),
      meta: missionProgressLabel(tracked),
      brief,
      missionId: tracked.id,
      mapAction,
    });
  } else if (activeTradeRoute) {
    actions.push(activeTradeRoute);
  } else if (active.length) {
    const candidate = active.find((m) => (m.deadline_s || 0) > (state && state.simTime || 0)) || active[0];
    actions.push({
      tone: 'warn',
      label: 'UNTRACKED',
      title: 'Track ' + missionTitle(candidate),
      body: (storyAction?.label === 'CINDER FIELD REPORT' && storyAction.missionId === candidate.id
        ? storyAction.body + ' ' : '') + 'Set one active contract as your nav target before leaving the station lane.',
      meta: active.length === 1 ? '1 active' : active.length + ' active',
      action: 'track',
      actionLabel: 'TRACK NAV',
      missionId: candidate.id,
    });
  } else if (setPieceContinuation) {
    actions.push(setPieceContinuation);
  } else if (storyAction) {
    actions.push(storyAction);
  }

  if (readiness) actions.push(readiness);

  if (cargo.cap > 0 && cargo.ratio >= 0.9) {
    actions.push({
      tone: 'warn',
      label: 'HOLD',
      title: 'Unload cargo',
      body: 'The hold is nearly full. Sell goods or finish a delivery before taking another one-load contract.',
      meta: cargo.free.toFixed(cargo.free < 10 ? 1 : 0) + ' units free',
    });
  } else if (!active.length && cargo.cap > 0 && storyBeat && (storyBeat.beat === 0 || storyBeat.beat === 1)) {
    actions.push({
      tone: 'info',
      label: 'READINESS',
      title: 'Keep the hold open',
      body: 'Early mining and haul jobs pay fastest when you leave enough room for contract cargo.',
      meta: cargo.free.toFixed(cargo.free < 10 ? 1 : 0) + ' units free',
    });
  }

  if (storyAction && actions.every((a) => a.title !== storyAction.title) && actions.length < 3) {
    actions.push(storyAction);
  }

  if (!active.length && actions.length < 3) {
    actions.push({
      tone: 'info',
      label: 'BOARD',
      title: 'Favor low risk',
      body: 'Pick a nearby R0-R1 contract first; reliable payouts beat distant prestige early.',
      meta: 'Starter work',
    });
  }

  return actions.slice(0, 3);
}

function receiptDestinationLabel(receipt) {
  const stnInfo = receipt && receipt.destStationId ? STATION_INFO.get(receipt.destStationId) : null;
  if (stnInfo && stnInfo.name) return stnInfo.name;
  // SHIFT-47: the catalog entry is gone — the name stamped at settle is the last known place.
  if (receipt && typeof receipt.destStationName === 'string' && receipt.destStationName) {
    return receipt.destStationName;
  }
  const secInfo = receipt && receipt.destSectorId ? SECTOR_BY_ID.get(receipt.destSectorId) : null;
  if (secInfo && secInfo.name) return secInfo.name;
  return receipt && typeof receipt.destSectorName === 'string' ? receipt.destSectorName : '';
}

function receiptOutcomeLabel(outcome) {
  switch (outcome) {
    case 'completed': return 'Completed';
    case 'failed': return 'Failed';
    case 'expired': return 'Expired';
    default: return 'Settled';
  }
}

function receiptTone(outcome) {
  if (outcome === 'completed') return 'ok';
  if (outcome === 'failed') return 'bad';
  return 'warn';
}

// The corridor log's own clock (words-corridor-log-ages): a receipt stamped by the fight
// you just flew out of read "0 s ago", and one tick later "1 s ago" — a stopwatch, not
// words. A same-instant stamp says "just now"; real seconds count in words; past two
// minutes it counts minutes. Whole singular/plural sentences, never a bare "s".
export function encounterAgeLabel(ageS) {
  const s = Math.max(0, Math.round(Number(ageS) || 0));
  if (s <= 0) return 'just now';
  if (s < 120) return s === 1 ? '1 second ago' : `${s} seconds ago`;
  const m = Math.round(s / 60);
  return m === 1 ? '1 minute ago' : `${m} minutes ago`;
}

// The receipt says why in the same words the failure toast used (data/missionFailReasons.js).
// A reason with no known words prints nothing rather than a title-cased internal id.
function receiptReasonLabel(reason) {
  const word = failReasonWord(reason);
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : '';
}

export function missionReceiptRows(state, limit = 5) {
  const receipts = state && state.missions && Array.isArray(state.missions.receipts)
    ? state.missions.receipts
    : [];
  const max = Math.max(0, Math.floor(Number(limit) || 0));
  return receipts.filter(Boolean).slice(0, max).map((receipt) => {
    const outcome = receipt.outcome || 'settled';
    const completed = outcome === 'completed';
    const rewardCr = Math.max(0, Number(receipt.rewardCr) || 0);
    const refundCr = Math.max(0, Number(receipt.collateralRefundCr) || 0);
    const lostCr = Math.max(0, Number(receipt.collateralLostCr) || 0);
    const repDelta = Math.round(Number(receipt.repDelta) || 0);
    const researchPoints = Math.max(0, Math.round(Number(receipt.researchPoints) || 0));
    const parts = [];

    if (completed) {
      parts.push(rewardCr > 0 ? 'Paid +' + formatCredits(rewardCr) : 'Closed without payout');
      if (repDelta > 0) parts.push('+' + repDelta + ' contract standing');
      if (refundCr > 0) parts.push(formatCredits(refundCr) + ' stake returned');
      if (researchPoints > 0) parts.push('+' + researchPoints + ' research');
    } else {
      parts.push('No payout');
      if (repDelta < 0) parts.push(repDelta + ' contract standing');
      // A voided failure handed the deposit back (systems/missions.js `_failMission`).
      if (refundCr > 0) parts.push(formatCredits(refundCr) + ' stake returned');
      if (lostCr > 0) parts.push(formatCredits(lostCr) + ' stake forfeited');
    }

    const voice = [];
    if (receipt.houseText) {
      voice.push((receipt.house ? receipt.house + ': ' : '') + receipt.houseText);
    }
    if (receipt.recoveryText) voice.push(receipt.recoveryText);
    const nextStationIds = Array.isArray(receipt.nextStationIds)
      ? receipt.nextStationIds : receipt.nextStationId ? [receipt.nextStationId] : [];
    const nextStations = [...new Set(nextStationIds)].map((stationId) => {
      const info = STATION_INFO.get(stationId);
      return info && info.name ? info.name : prettyId(stationId, 'posted board');
    });

    const dest = receiptDestinationLabel(receipt);
    const why = receiptReasonLabel(receipt.reason);
    const meta = [
      prettyType(receipt.type),
      dest,
      why ? 'Reason: ' + why : '',
      nextStations.length ? 'Next: ' + nextStations.join(' or ') : '',
    ].filter(Boolean).join(' · ');

    return {
      tone: receiptTone(outcome),
      outcome: receiptOutcomeLabel(outcome),
      title: receipt.title || prettyType(receipt.type),
      body: [...voice, parts.join(' · ')].filter(Boolean).join(' · '),
      meta,
    };
  });
}

function destLabel(m) {
  const stnInfo = m.destStationId ? STATION_INFO.get(m.destStationId) : null;
  const secInfo = m.destSectorId ? SECTOR_BY_ID.get(m.destSectorId) : null;
  if (stnInfo) return stnInfo.name + (secInfo ? ' (' + secInfo.name + ')' : '');
  if (secInfo) return secInfo.name + ' sector';
  return '—';
}

/** A hang section header: a static row carrying one `k-caps` label (the kit's caps register). */
function sectionHeader(text, cls = '') {
  const header = el('div', 'k-row k-row--static' + (cls ? ' ' + cls : ''));
  header.appendChild(el('div', 'k-caps', text));
  return header;
}

/**
 * The Mission Log's abandon confirmation copy, as one testable object.
 *
 * The generic forfeit wording ("lose all progress", "no payout") is true for an ordinary contract,
 * but not for an unsettled Counterweight watch: the sim's own abandon path
 * (systems/missions.js `abandonMission`) settles the watch at once — the yard pays for the crates
 * the pad already logged and the rest of the watch is dropped (SF-143). Telling the player "no
 * payout will be issued" there would be a lie, so that case gets one honest sentence in place of
 * the progress and no-payout pair. Every other contract keeps the ordinary forfeit wording.
 */
export function abandonConfirmation(m, state) {
  const title = (m && (m.title || m.name)) || 'this mission';
  const consequences = m ? missionConsequenceSummary(m, state) : null;
  const loss = [];
  if (m && m.counterweight && !m.counterweight.settled) {
    loss.push('The yard settles now: logged crates are paid, the rest of the watch is dropped.');
  } else {
    loss.push('You will lose all progress on this contract.');
    if (consequences && consequences.collateral > 0) loss.push(formatCredits(consequences.collateral) + ' stake forfeited');
    if (consequences && consequences.repPenalty < 0) loss.push(consequences.repPenalty + ' contract standing');
    loss.push('No payout will be issued.');
  }
  return { title: 'Abandon ' + title + '?', body: loss.join(' '), confirmLabel: 'Abandon', danger: true };
}

export const missionLogScreen = {
  id: 'missionLog',
  _ctx: null,
  _rootEl: null,
  _listEl: null,
  _stageEl: null,
  _compListEl: null,
  _corrListEl: null,
  _corrToggle: null,
  _recommendEl: null,
  _focusedId: null,
  _subbed: false,
  _offs: [],

  mount(rootEl, ctx) {

    injectDeckplate();
    this._markCssReady = deferScreenCssReady(rootEl, injectArchiveLayouts());
    injectMissionLogLayouts();
    this._ctx = ctx;
    this._rootEl = rootEl;
    if (this._hand) { try { this._hand.dispose(); } catch (_) { /* detached */ } }
    this._hand = null;

    // The DOM is built from el + appendChild so the gamepad reachability check's minimal fake
    // document (appendChild only) can mount it; the kit builders (append) run only for content that
    // exists when a mission is active or focused.
    rootEl.innerHTML = '';
    rootEl.classList.add('k-screen', 'sf-mlog', 'orr-mlog');
    rootEl.dataset.kReady = '0';
    rootEl.setAttribute('aria-label', 'Mission Log');

    // Title. The campaign thread's headline, when one exists, is the one sentence under it.
    const head = el('header', 'k-title');
    head.appendChild(el('h1', 'k-display k-t-title', 'Missions'));
    const jump = el('button', 'k-word k-word--fine sf-mlog-jump', 'Return to tracked work');
    jump.type = 'button';
    jump.hidden = true;
    jump.addEventListener('click', () => {
      const job = trackedJob(this._ctx.state);
      if (!job || this._trackedRow?.dataset.id !== String(job.id)) { this._render(); return; }
      this._select(job.id);
      if (this._stageEl) this._stageEl.scrollTop = 0;
      this._trackedRow?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
      this._trackedRow?.focus?.({ preventScroll: true });
    });
    head.appendChild(jump);
    this._jump = jump;
    const storySub = el('p', 'k-t-emph k-62 sf-mlog-story-line');
    storySub.hidden = true;
    head.appendChild(storySub);
    rootEl.appendChild(head);
    this._headEl = head;
    this._storySub = storySub;

    // The hang: current action, active missions as rows, career rows, completed receipts.
    const body = el('div', 'k-hang sf-mlog-body');
    rootEl.appendChild(body);
    this._hangEl = body;
    // The Hand and the trace are measured from the laid-out rows: again once the faces load, and
    // whenever the hang reflows (a wrapped title moves every node under it).
    if (richDom()) {
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this._placeHand(true)).catch(() => {});
      if (typeof ResizeObserver === 'function') {
        try {
          const ro = new ResizeObserver(() => {
            if (this._hangFrame) return;
            this._hangFrame = requestUiFrame(() => { this._hangFrame = 0; this._placeHand(true); });
          });
          ro.observe(body);
          this._hangObserver = ro;
          this._observeHangRows = () => { for (const node of body.querySelectorAll('.k-rows, .sf-mlog-recommend, .sf-mlog-comp-list')) ro.observe(node); };
        } catch (_) { /* no observer */ }
      }
    }
    // Tracing the beam: the pointer runs a bead of light along it; the node it passes is marked.
    if (richDom() && typeof body.addEventListener === 'function') {
      let frame = 0;
      let pointerY = null;
      const later = globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
      const apply = () => { frame = 0; this._fadeOnRow(); this._traceTo(pointerY); };
      body.addEventListener('pointermove', (ev) => { pointerY = ev.clientY; if (!frame) frame = later(apply); });
      body.addEventListener('pointerleave', () => { pointerY = null; if (!frame) frame = later(apply); });
      body.addEventListener('scroll', () => { if (!frame) frame = later(apply); }, { passive: true });
    }

    // Campaign thread (final disposition / post-ending only): its body, routes and words. Earlier
    // story beats stay folded into Current action so the screen never shows competing commands.
    const storyEl = el('div', 'sf-mlog-story');
    storyEl.hidden = true;
    body.appendChild(storyEl);
    this._storyEl = storyEl;

    // One explicit command: the CURRENT ACTION rail that replaced the equal-weight RECOMMENDED NEXT
    // grid. Screen-local and on-demand; the HUD's goal line reads the same policy.
    const recH = sectionHeader('Current action', 'sf-mlog-section-rec');
    recH.id = 'sf-mlog-current-action-heading';
    body.appendChild(recH);
    const recEl = el('div', 'sf-mlog-recommend');
    recEl.setAttribute('role', 'region');
    recEl.setAttribute('aria-labelledby', recH.id);
    body.appendChild(recEl);
    this._recommendHeader = recH;
    this._recommendEl = recEl;

    // Active missions: one row each; picking a row opens that mission on the stage.
    const activeHeader = sectionHeader('Active', 'sf-mlog-section-active');
    body.appendChild(activeHeader);
    this._activeHeader = activeHeader;
    const list = el('div', 'sf-mlog-list');
    body.appendChild(list);
    this._listEl = list;

    const commissionHeader = sectionHeader('Commissions');
    commissionHeader.hidden = true;
    body.appendChild(commissionHeader);
    this._commissionHeader = commissionHeader;
    const commissions = el('div', 'sf-mlog-commissions sf-mlog-list');
    commissions.hidden = true;
    body.appendChild(commissions);
    this._commissionsEl = commissions;

    // Career ladder chip (CL-UI-03) rows: start/decline/choose/recover/abandon + map/track words
    // emit intents; owners transition state. Non-diegetic: no visor, no portrait.
    const careerH = sectionHeader('Career', 'sf-mlog-section-career');
    careerH.id = 'sf-mlog-career-heading';
    careerH.hidden = true;
    body.appendChild(careerH);
    const careerEl = el('div', 'sf-mlog-career-list');
    careerEl.setAttribute('role', 'region');
    careerEl.setAttribute('aria-labelledby', 'sf-mlog-career-heading');
    careerEl.hidden = true;
    body.appendChild(careerEl);
    this._careerHeader = careerH;
    this._careerEl = careerEl;

    // One disclosure owns history. A settled job stays readable even when older jobs fold.
    const compH = el('div', 'k-row k-row--static sf-mlog-section-comp');
    this._compTitle = el('div', 'k-caps', 'Settled');
    compH.appendChild(this._compTitle);
    const toggle = el('button', 'k-word k-word--fine sf-mlog-toggle', 'Show');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', 'sf-mlog-completed-list');
    compH.appendChild(toggle);
    body.appendChild(compH);
    this._compHeader = compH;

    const compList = el('div', 'sf-mlog-comp-list');
    compList.id = 'sf-mlog-completed-list';
    compList.hidden = true;
    body.appendChild(compList);
    this._compListEl = compList;
    this._compToggle = toggle;
    this._compVisible = false;
    toggle.addEventListener('click', () => {
      this._compVisible = !this._compVisible;
      cue('confirm');
      this._renderCompleted();
      this._placeHand(true);
    });

    // Corridor log (U9): the encounter receipts ring, finally readable. A beat's outcome
    // text used to live only as a transient toast; the saved ring now has a reader, folded
    // behind the same fine Show/Hide word as Completed.
    const corrH = el('div', 'k-row k-row--static sf-mlog-section-corr');
    corrH.appendChild(el('div', 'k-caps', 'Corridor log'));
    const corrToggle = el('button', 'k-word k-word--fine sf-mlog-toggle', 'Show');
    corrToggle.type = 'button';
    corrToggle.setAttribute('aria-expanded', 'false');
    corrToggle.setAttribute('aria-controls', 'sf-mlog-corridor-list');
    corrH.appendChild(corrToggle);
    body.appendChild(corrH);
    this._corrHeader = corrH;

    const corrList = el('div', 'sf-mlog-comp-list');
    corrList.id = 'sf-mlog-corridor-list';
    corrList.hidden = true;
    body.appendChild(corrList);
    this._corrListEl = corrList;
    this._corrToggle = corrToggle;
    this._corrVisible = false;

    corrToggle.addEventListener('click', () => {
      this._setCorridorLogOpen(!this._corrVisible);
      cue('confirm');
      if (this._corrVisible) this._renderCorridorLog();
      this._placeHand(true);
    });

    // The stage: the focused mission.
    const stage = el('div', 'k-stage k-stage--scroll sf-mlog-stage');
    rootEl.appendChild(stage);
    this._stageEl = stage;

    // Back word: the one mouse-reachable way out (Esc / the log key / gamepad B also pop).
    const foot = el('footer', 'k-foot');
    const back = el('button', 'k-word k-word--emph sf-mlog-close sf-back', 'Back');
    back.type = 'button';
    back.setAttribute('aria-label', 'Close Mission Log');
    back.addEventListener('click', () => {
      const mgr = getManager(ctx);
      if (mgr) mgr.popScreen();
    });
    foot.appendChild(back);
    rootEl.appendChild(foot);
    this._closeBtn = back;

    const handleCampaignAction = (ev) => {
      const btn = ev.target.closest('[data-rec-act]');
      if (!btn) return;
      const act = btn.getAttribute('data-rec-act');
      if (act === 'track') {
        ctx.bus.emit('ui:trackMission', { missionId: btn.getAttribute('data-mid') });
        ctx.bus.emit('audio:cue', { id: 'ui_click' });
        this._render();
      } else if (act === 'endgameSandbox') {
        ctx.bus.emit('ui:endgameSandbox', { source: 'missionLog' });
        ctx.bus.emit('audio:cue', { id: 'ui_click' });
        this._render();
      } else if (act === 'endgameUnfiledJump') {
        ctx.bus.emit('ui:endgameUnfiledJump', { source: 'missionLog' });
        ctx.bus.emit('audio:cue', { id: 'ui_click' });
        this._render();
      } else if (act === 'openMap') {
        openMapScreen(ctx, mapOpenIntentFromButton(btn));
        ctx.bus.emit('audio:cue', { id: 'ui_click' });
      }
    };
    recEl.addEventListener('click', handleCampaignAction);
    storyEl.addEventListener('click', handleCampaignAction);

    careerEl.addEventListener('click', async (ev) => {
      const btn = ev.target.closest('[data-career-act]');
      if (!btn || !careerEl.contains(btn) || btn.disabled) return;
      const act = btn.getAttribute('data-career-act');
      const careerId = btn.getAttribute('data-career-id');
      if (!act) return;

      if (act === 'ladderAccept' || act === 'ladderDecline') {
        if (!careerId) return;
        ctx.bus.emit(act === 'ladderAccept' ? 'career:ladder:accept' : 'career:ladder:decline', { careerId });
        ctx.bus.emit('audio:cue', { id: act === 'ladderAccept' ? 'ui_accept' : 'ui_click' });
        this._render();
        return;
      }

      if (act === 'originAccept') {
        if (!careerId) return;
        ctx.bus.emit('career:origin:accept', { careerId, source: 'missionLog' });
        ctx.bus.emit('audio:cue', { id: 'ui_accept' });
        this._render();
        return;
      }
      if (act === 'originDecline') {
        if (!careerId) return;
        ctx.bus.emit('career:origin:decline', { careerId, source: 'missionLog' });
        ctx.bus.emit('audio:cue', { id: 'ui_click' });
        this._render();
        return;
      }
      if (act === 'originRecover') {
        if (!careerId) return;
        ctx.bus.emit('career:origin:reoffer', { careerId, source: 'missionLog' });
        ctx.bus.emit('audio:cue', { id: 'ui_accept' });
        this._render();
        return;
      }
      if (act === 'originChoose') {
        const choiceId = btn.getAttribute('data-choice-id');
        if (!careerId || !choiceId) return;
        ctx.bus.emit('career:origin:choose', { careerId, choiceId, source: 'missionLog' });
        ctx.bus.emit('audio:cue', { id: 'ui_accept' });
        this._render();
        return;
      }

      if (act === 'openMap') {
        openMapScreen(ctx, mapOpenIntentFromButton(btn));
        ctx.bus.emit('audio:cue', { id: 'ui_click' });
        return;
      }
      if (act === 'track') {
        const missionId = btn.getAttribute('data-mid');
        if (missionId) {
          ctx.bus.emit('ui:trackMission', { missionId });
          ctx.bus.emit('audio:cue', { id: 'ui_click' });
          this._render();
        }
        return;
      }
      if (act === 'choose') {
        const choiceId = btn.getAttribute('data-choice-id');
        if (!careerId || !choiceId) return;
        ctx.bus.emit('career:ladder:choose', { careerId, choiceId });
        ctx.bus.emit('audio:cue', { id: 'ui_accept' });
        this._render();
        return;
      }
      if (act === 'recover') {
        if (!careerId) return;
        ctx.bus.emit('career:ladder:recover', { careerId });
        ctx.bus.emit('audio:cue', { id: 'ui_accept' });
        this._render();
        return;
      }
      if (act === 'abandon') {
        if (!careerId) return;
        const title = btn.getAttribute('data-career-title') || careerId;
        const ok = await confirm({
          title: 'Abandon path?',
          body: 'Close ' + title + '? Other professional paths stay open.',
          confirmLabel: 'Abandon',
          cancelLabel: 'Keep path',
          danger: true,
        });
        if (!ok) return;
        ctx.bus.emit('career:ladder:abandon', { careerId });
        ctx.bus.emit('audio:cue', { id: 'ui_click' });
        this._render();
      }
    });

    // Keyboard/controller-friendly roving among career CTAs (Arrow keys). Enter/Space are native.
    careerEl.addEventListener('keydown', (ev) => {
      const key = ev.key;
      if (key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'ArrowDown' && key !== 'ArrowUp') {
        return;
      }
      const buttons = Array.from(careerEl.querySelectorAll('button[data-career-act]:not([disabled])'));
      if (buttons.length < 2) return;
      const i = buttons.indexOf(document.activeElement);
      if (i < 0) return;
      ev.preventDefault();
      const dir = (key === 'ArrowRight' || key === 'ArrowDown') ? 1 : -1;
      const next = buttons[(i + dir + buttons.length) % buttons.length];
      if (next) next.focus();
    });

    // Delegated click handler for the focused mission's words on the stage.
    stage.addEventListener('click', async (ev) => {
      const btn = ev.target.closest('[data-act]');
      if (!btn) return;
      const missionId = btn.getAttribute('data-mid');
      const act = btn.getAttribute('data-act');
      if (act === 'track') {
        ctx.bus.emit('ui:trackMission', { missionId });
      } else if (act === 'openMap') {
        openMapScreen(ctx, mapOpenIntentFromButton(btn));
        ctx.bus.emit('audio:cue', { id: 'ui_click' });
        return;
      } else if (act === 'leaveTow') {
        ctx.bus.emit('ui:abandonMission', { missionId, keepTow: true });
      } else if (act === 'abandon') {
        // Abandoning a mission forfeits progress + any standing/reputation gain — confirm (UX-2).
        // The words come from `abandonConfirmation`: a Counterweight watch settles instead of
        // forfeiting, so the generic "no payout" pair would misstate what the sim does next.
        const active = (ctx.state.missions && ctx.state.missions.active) || [];
        const m = active.find((x) => x.id === missionId);
        const ok = await confirm(abandonConfirmation(m, ctx.state));
        if (!ok) return;
        ctx.bus.emit('ui:abandonMission', { missionId });
      }
      ctx.bus.emit('audio:cue', { id: 'ui_click' });
      this._render();
    });

    this._subscribe();
    this._render();
  },

  onShow(ctx) {
    if (ctx) this._ctx = ctx;
    // One fold rule for both ledger sections: Settled and the Corridor log arrive closed on every
    // visit, and each toggle/list pair says so before the first frame is drawn.
    this._compVisible = false;
    this._setCorridorLogOpen(false);
    this._render();
    this._arrive();
    cue('open');
    // Kit motion: the title and hang settle from the left, the stage from the right. The gamepad
    // check's fake document has no element styles; settle is best-effort there.
    try {
      settle(this._headEl, { from: 'left', state: 'missionLog:open' });
      settle(this._hangEl, { from: 'left', delay: 40, state: 'missionLog:open' });
      settle(this._stageEl, { from: 'right', delay: 80, state: 'missionLog:open' });
    } catch (_) { /* fake DOM */ }
    this._focusPrimaryControl();
    if (this._floorEl) this._floorEl.classList.add('is-settling');
    if (this._floorTimer) clearTimeout(this._floorTimer);
    this._floorTimer = setTimeout(() => {
      this._floorTimer = 0;
      this._placeFloor();
      if (this._floorEl) this._floorEl.classList.remove('is-settling');
    }, 520);
  },

  onHide() {
    cue('close');
    // park the measuring frame and let the trace rest on the chosen node
    if (this._hangFrame) cancelUiFrame(this._hangFrame);
    this._hangFrame = 0;
    if (this._floorTimer) clearTimeout(this._floorTimer);
    this._floorTimer = 0;
    this._tracePointer = null;
  },

  /**
   * Arrival (ORRERY §3.5): the nodes come down the beam one after another and the dial draws its
   * arcs. A class on the root for a moment, so a later repaint never replays it; reduced motion
   * (and a host without layout) simply shows the still.
   */
  _arrive() {
    const root = this._rootEl;
    if (!root || !root.classList || !richDom()) return;
    let i = 0;
    for (const node of this._hangEl ? this._hangEl.querySelectorAll('.sf-mlog-rec-item, .sf-mlog-list .k-row, .sf-mlog-career') : []) {
      if (node.style && typeof node.style.setProperty === 'function') node.style.setProperty('--orr-delay', (60 + 55 * i) + 'ms');
      i += 1;
    }
    root.classList.remove('ml-arrive');
    if (typeof root.getBoundingClientRect === 'function') root.getBoundingClientRect();
    root.classList.add('ml-arrive');
    if (this._arriveTimer) clearTimeout(this._arriveTimer);
    this._arriveTimer = setTimeout(() => { root.classList.remove('ml-arrive'); this._arriveTimer = 0; }, 1500);
  },

  /**
   * Event-driven refresh. Periodic low-cadence ticks from uiRoot must no-op:
   * a full repaint every 18 frames recreates aria-live nodes, detaches confirm
   * openers, and wipes focus. Real bus handlers call _render() directly.
   */
  refresh(ctx, options = {}) {
    if (ctx) this._ctx = ctx;
    if (options && options.periodic) {
      const state = this._ctx?.state;
      const signature = JSON.stringify([commissionEntries(state), state?.cinderglassJobView?.journal?.outcome,
        state?.counterweightCircuitView?.journal?.lastResult, state?.breakwaterSpurView?.receipts]);
      if (signature !== this._commissionJournalSignature) {
        this._commissionJournalSignature = signature;
        this._render();
      }
      return;
    }
    this._render();
  },

  onKey(ev) {
    if (isMissionLogKey(ev)) {
      const mgr = getManager(this._ctx);
      if (mgr) mgr.popScreen();
      return true; // consumed
    }
    return false;
  },

  /** Focus the current action first, then a career CTA, then the focused mission's row, else Back. */
  _focusPrimaryControl() {
    const career = this._careerEl;
    let target = this._recommendEl && this._recommendEl.querySelector(
      'button[data-rec-act="endgameUnfiledJump"]:not([disabled]),'
      + 'button[data-rec-act="endgameSandbox"]:not([disabled]),'
      + 'button[data-rec-act="track"]:not([disabled]),button[data-rec-act="openMap"]:not([disabled])',
    );
    if (career && !career.hidden) {
      target = target || career.querySelector(
        'button[data-career-act="openMap"]:not([disabled]),'
        + 'button[data-career-act="recover"]:not([disabled]),'
        + 'button[data-career-act="choose"]:not([disabled]),'
        + 'button[data-career-act]:not([disabled])',
      );
    }
    if (!target && this._hangEl) target = this._hangEl.querySelector('.k-row[aria-selected="true"]');
    if (!target) target = this._closeBtn || null;
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); } catch (_) {
        try { target.focus(); } catch (__) { /* ignore */ }
      }
    }
  },

  _subscribe() {
    if (this._subbed || !this._ctx) return;
    this._subbed = true;
    const bus = this._ctx.bus;
    const refresh = () => { if (this._visible()) this._render(); };
    this._offs.push(bus.on('counterweightCircuit:view', refresh));
    this._offs.push(bus.on('counterweightCircuit:close', refresh));
    this._offs.push(bus.on('breakwaterSpur:offer', refresh));
    this._offs.push(bus.on('breakwaterSpur:receipt', refresh));
    this._offs.push(bus.on('cinderglassJob:view', refresh));
    this._offs.push(bus.on('cinderglassJob:refused', refresh));
    this._offs.push(bus.on('mission:updated', refresh));
    this._offs.push(bus.on('mission:accepted', refresh));
    this._offs.push(bus.on('mission:completed', refresh));
    this._offs.push(bus.on('mission:failed', refresh));
    this._offs.push(bus.on('mission:expired', refresh));
    this._offs.push(bus.on('career:ladder:progress', refresh));
    this._offs.push(bus.on('career:ladder:stepActive', refresh));
    this._offs.push(bus.on('career:ladder:stepFailed', refresh));
    this._offs.push(bus.on('career:ladder:stepDone', refresh));
    this._offs.push(bus.on('career:ladder:stepRecovered', refresh));
    this._offs.push(bus.on('career:ladder:choiceResolved', refresh));
    this._offs.push(bus.on('career:ladder:completed', refresh));
    this._offs.push(bus.on('career:origins:offered', refresh));
    this._offs.push(bus.on('career:origins:accepted', refresh));
    this._offs.push(bus.on('career:origins:declined', refresh));
    this._offs.push(bus.on('career:origins:progress', refresh));
    this._offs.push(bus.on('endgame:eligibility', refresh));
    this._offs.push(bus.on('endgame:confirmRequired', refresh));
    this._offs.push(bus.on('endgame:chosen', refresh));
    this._offs.push(bus.on('endgame:sandboxContinued', refresh));
    this._offs.push(bus.on('story:postEndingProgress', refresh));
    this._offs.push(bus.on('story:postEndingContinuity', refresh));
    this._offs.push(bus.on('story:replayHookUnlocked', refresh));
    this._offs.push(bus.on('postEndingReplay:route', refresh));
    this._offs.push(bus.on('postEndingReplay:cycleCompleted', refresh));
  },

  dispose() {
    for (const off of this._offs || []) { try { off(); } catch (_) { /* gone */ } }
    this._offs = [];
    this._subbed = false;
  },

  _visible() {
    const ui = this._ctx && this._ctx.state && this._ctx.state.ui;
    if (!ui || !ui.screenStack) return false;
    return ui.screenStack[ui.screenStack.length - 1] === 'missionLog';
  },

  _render() {
    const ctx = this._ctx;
    if (!ctx || !this._listEl) return;
    const state = ctx.state;
    const active = (state.missions && state.missions.active) || [];
    const activeMissions = active.filter((m) => m && m.status === 'active');
    const tracked = state.ui && state.ui.trackedMissionId;
    const simTime = state.simTime || 0;
    const scaleWork = kesslerScalePending(state);

    const entries = commissionEntries(state);
    if (this._activeHeader) this._activeHeader.hidden = !activeMissions.length && (entries.length > 0 || scaleWork);
    if (this._commissionSelection && !entries.some((entry) => entry.key === this._commissionSelection.key && entry.life === this._commissionSelection.life)) {
      this._commissionSelection = null;
      this._focusedId = null;
      if (this._stageEl) this._stageEl.scrollTop = 0;
    }
    if (!this._commissionSelection && !activeMissions.some((m) => m.id === this._focusedId)) {
      this._focusedId = activeMissions.some((m) => m.id === tracked) ? tracked : (activeMissions[0]?.id || null);
      if (!this._focusedId && entries.length) this._commissionSelection = { key: entries[0].key, life: entries[0].life };
    }
    const selectedCommission = entries.find((entry) => entry.key === this._commissionSelection?.key && entry.life === this._commissionSelection?.life) || null;
    // Capture before rebuilding either list so a live mirror refresh retains focus.
    const focusToken = this._captureFocusToken();
    // Story is folded into CURRENT ACTION when no tracked/active contract owns the next verb.
    this._renderStory(state, !!selectedCommission && !activeMissions.length);
    this._renderRecommendations(state, activeMissions, tracked, selectedCommission);
    this._renderCareerChip(state);
    this._renderCommissions(state, entries);

    this._trackedRow = null;
    if (this._jump) this._jump.hidden = true;
    this._listEl.innerHTML = '';

    if (!activeMissions.length) {
      if (!entries.length && !scaleWork) {
        this._listEl.innerHTML = '<div class="sf-mlog-empty"><p class="k-sentence k-62">No active contracts. Visit a station board or bar to accept work.</p></div>';
      }
      this._renderChosen(state, null, tracked, entries);
      this._renderCompleted();
      if (this._corrVisible) this._renderCorridorLog();
      this._restoreFocusToken(focusToken);
      this._placeHand();
      if (this._markCssReady) this._markCssReady();
      return;
    }

    // The focused mission: the one picked in the hang, else the tracked one, else the first.
    if (!this._commissionSelection && !activeMissions.some((m) => m.id === this._focusedId)) {
      this._focusedId = activeMissions.some((m) => m.id === tracked) ? tracked : activeMissions[0].id;
    }

    // One row per active mission: its name, the objective and timer beneath, the payout at the number.
    const items = [];
    const urgentIds = new Set();
    for (const m of activeMissions) {
      const clock = rowClock(m, simTime);
      if (!clock.isWindow && clock.remaining > 0 && clock.remaining < 120) urgentIds.add(m.id);
      const reward = Math.max(0, Number(m.reward_cr) || 0);
      items.push({
        id: m.id,
        name: missionTitle(m),
        sub: [objectiveText(m), clock.remaining > 0 ? fmtTime(clock.remaining) : ''].filter(Boolean).join(' · '),
        num: reward > 0 ? '+' + reward.toLocaleString() : '',
        selected: !this._commissionSelection && m.id === this._focusedId,
      });
    }
    const list = rows(items, {
      ariaLabel: 'Active missions',
      onPick: (id) => this._select(id),
    });
    for (const row of list.querySelectorAll('.k-row')) {
      const m = activeMissions.find((x) => x.id === row.dataset.id);
      if (!m) continue;
      row.classList.add('sf-mlog-row');
      // The beam below the node is lit as far as the contract has come.
      const frac = missionProgressFrac(m);
      if (row.style && typeof row.style.setProperty === 'function') row.style.setProperty('--mlog-p', String(Math.round(frac * 1000) / 1000));
      if (m.id === tracked) {
        this._trackedRow = row;
        row.classList.add('tracked');
        row.setAttribute('aria-description', 'Tracked');
      }
      const sub = row.querySelector('.k-row__sub');
      if (sub) {
        if (urgentIds.has(m.id)) sub.classList.add('k-bad');
        // The row's summary is the objective plus a timer. The chosen mission's card beside the list says
        // the objective itself, so on the selected row only the objective part steps back (consoleStandard
        // hides `.sf-mlog-row-obj` when aria-selected) and the timer stays. Text content is unchanged.
        const remaining = rowClock(m, simTime).remaining;
        const clock = remaining > 0 ? fmtTime(remaining) : '';
        const objective = objectiveText(m);
        if (objective && sub.textContent === [objective, clock].filter(Boolean).join(' · ')) {
          sub.textContent = '';
          sub.appendChild(el('span', 'sf-mlog-row-obj', objective));
          if (clock) sub.appendChild(el('span', 'sf-mlog-row-clock', clock));
        }
      }
    }
    // Focus traces, it does not choose: the arrows and the stick run the trace to a contract (its
    // ghost lane and ring draw beside the chosen one); Enter, Space or the pad's A picks it. Every
    // contract is a stop of its own, since the pad's spatial focus passes over a roving -1.
    const everyStop = () => { for (const r of list.querySelectorAll('.k-row')) r.setAttribute('tabindex', '0'); };
    everyStop();
    list.addEventListener('focusin', () => { everyStop(); this._traceTo(this._tracePointer == null ? null : this._tracePointer); });
    list.addEventListener('focusout', (ev) => {
      if (ev.relatedTarget && list.contains(ev.relatedTarget)) return;
      this._traceTo(this._tracePointer == null ? null : this._tracePointer);
    });
    this._listEl.appendChild(list);

    this._renderChosen(state, activeMissions.find((m) => m.id === this._focusedId) || null, tracked, entries);
    this._renderCompleted();
    if (this._corrVisible) this._renderCorridorLog();
    this._restoreFocusToken(focusToken);
    if (this._observeHangRows) this._observeHangRows();
    this._placeHand();
    if (this._markCssReady) this._markCssReady();
  },

  /** The Hand swings to the chosen contract's node on the beam; the beam's light cursor follows the scroll. */
  _placeHand(instant = false) {
    if (!this._hangEl || !richDom()) return;
    // the Hand points at the node (13px below a row's top, 13px across), not the row's middle
    if (!this._hand) this._hand = createLadderHand(this._hangEl, { nodeY: 19.5 });
    const row = this._hangEl ? this._hangEl.querySelector('.k-row[aria-selected="true"]') : null;
    this._hand.moveTo(row, { instant });
    try { syncScrollExtent(this._hangEl); } catch (_) { /* layout-free host */ }
    this._fadeOnRow();
    this._placeFloor();
    this._traceTo(this._tracePointer == null ? null : this._tracePointer, { instant });
  },

  /**
   * The stage's floor: the destination's establishing art (the place the TO disc looks onto) stands
   * faded under the lane wherever the stage leaves its floor empty, and runs under the beam too when
   * the beam's last line ends above it. It folds away when the lane already reaches the foot.
   */
  _placeFloor() {
    const root = this._rootEl;
    const stage = this._stageEl;
    if (!root || !stage || !richDom() || typeof root.getBoundingClientRect !== 'function' || typeof stage.querySelectorAll !== 'function') return;
    let floor = this._floorEl;
    if (!floor || floor.parentNode !== root) {
      floor = el('div', 'ml-floor is-collapsed');
      floor.setAttribute('aria-hidden', 'true');
      for (const cls of ['ml-floor__art', 'ml-floor__ghost']) {
        const img = el('img', cls);
        img.alt = '';
        img.decoding = 'async';
        floor.appendChild(img);
      }
      root.insertBefore(floor, root.firstChild);
      this._floorEl = floor;
    }
    const art = this._floorArt;
    const rr = root.getBoundingClientRect();
    const z = archiveZoom(root, rr);
    const sr = stage.getBoundingClientRect();
    let foot = null;
    for (const node of stage.querySelectorAll('.sf-mlog-card > *')) {
      const r = node.getBoundingClientRect();
      if (r.height > 0) foot = foot == null ? r.bottom : Math.max(foot, r.bottom);
    }
    if (!art || foot == null || !(sr.height > 0)) { floor.classList.add('is-collapsed'); return; }
    const top = (foot - rr.top) / z + 24;
    const bottom = (sr.bottom - rr.top) / z - 44;
    let left = (sr.left - rr.left) / z;
    const right = (sr.right - rr.left) / z;
    const hang = this._hangEl;
    if (hang && typeof hang.getBoundingClientRect === 'function') {
      let last = null;
      for (const node of hang.querySelectorAll('.k-row')) {
        if (node.hidden || node.offsetParent === null) continue;
        const r = node.getBoundingClientRect();
        if (r.height > 0) last = last == null ? r.bottom : Math.max(last, r.bottom);
      }
      if (last != null && (last - rr.top) / z + 96 < top) left = (hang.getBoundingClientRect().left - rr.left) / z;
    }
    const height = bottom - top;
    if (height < 150) { floor.classList.add('is-collapsed'); return; }
    if (floor.style) {
      floor.style.left = left.toFixed(0) + 'px';
      floor.style.top = top.toFixed(0) + 'px';
      floor.style.width = Math.max(0, right - left).toFixed(0) + 'px';
      floor.style.height = height.toFixed(0) + 'px';
    }
    const base = floor.querySelector('.ml-floor__art');
    if (base && base.getAttribute('src') !== art) base.setAttribute('src', art);
    floor.classList.remove('is-collapsed');
  },

  /** While the beam is traced, the floor cross-fades to the traced contract's destination. */
  _floorTrace(url) {
    const floor = this._floorEl;
    if (!floor) return;
    const ghost = floor.querySelector('.ml-floor__ghost');
    if (url && ghost && ghost.getAttribute('src') !== url) ghost.setAttribute('src', url);
    floor.classList.toggle('is-tracing', !!url);
  },

  /**
   * When the hang runs on past its foot, the fade ends on a row boundary: the row the foot would
   * cut is hidden under the fold and the fade falls across the gap above it.
   */
  _fadeOnRow() {
    const hang = this._hangEl;
    if (!hang || !richDom() || !hang.style || typeof hang.style.setProperty !== 'function') return;
    const limit = Number(hang.clientHeight) || 0;
    const hr = hang.getBoundingClientRect();
    if (this._trackedRow && this._jump) {
      const r = this._trackedRow.getBoundingClientRect();
      this._jump.hidden = !limit || (r.top >= hr.top && r.bottom <= hr.bottom);
    }
    const more = (Number(hang.scrollHeight) || 0) - (Number(hang.scrollTop) || 0) - limit > 2;
    if (!more || !(limit > 0)) { hang.style.removeProperty('--ml-cut'); return; }
    const z = archiveZoom(hang, hr);
    let cut = 0;
    for (const node of hang.querySelectorAll('.k-row')) {
      if (node.hidden || node.offsetParent === null) continue;
      const r = node.getBoundingClientRect();
      const top = (r.top - hr.top) / z;
      const bottom = (r.bottom - hr.top) / z;
      if (top < limit && bottom > limit + 1) { cut = Math.max(0, limit - top); break; }
    }
    hang.style.setProperty('--ml-cut', Math.round(cut) + 'px');
  },

  /** A node's height on the beam, in the hang's own scrolled pixels (a zoomed screen scales them). */
  _beamY(node, offset) {
    const hang = this._hangEl;
    if (!hang || !node || typeof node.getBoundingClientRect !== 'function') return null;
    const hr = hang.getBoundingClientRect();
    const r = node.getBoundingClientRect();
    if (!(r.height > 0)) return null;
    const z = archiveZoom(hang, hr);
    return (r.top - hr.top) / z + (Number(hang.scrollTop) || 0) + offset;
  },

  /**
   * Trace the beam: light runs from the current action's head down to a bead. At rest the bead sits
   * on the chosen contract's node; under the pointer it follows the pointer along the beam and snaps
   * to the node it passes, which lights. A pulse of ice runs down the lit trace (data in motion).
   */
  _traceTo(clientY, { instant = false } = {}) {
    const hang = this._hangEl;
    if (!hang || !richDom() || typeof hang.getBoundingClientRect !== 'function') return;
    this._tracePointer = clientY;
    if (!this._trace || this._trace.line.parentNode !== hang) {
      const line = el('i', 'ml-trace');
      const bead = el('i', 'ml-trace__bead');
      line.setAttribute('aria-hidden', 'true');
      bead.setAttribute('aria-hidden', 'true');
      hang.appendChild(line);
      hang.appendChild(bead);
      const trace = { line, bead, head: 0, shown: false };
      trace.spring = createSpring({ value: 0, preset: 'swing', onUpdate: (y) => {
        const h = Math.max(0, y - trace.head);
        line.style.transform = 'translate3d(0, ' + trace.head.toFixed(1) + 'px, 0)';
        line.style.height = h.toFixed(1) + 'px';
        line.style.setProperty('--ml-trace-h', h.toFixed(0) + 'px');
        bead.style.transform = 'translate3d(0, ' + y.toFixed(1) + 'px, 0)';
      } });
      this._trace = trace;
    }
    const trace = this._trace;
    const rec = this._recommendEl && this._recommendEl.querySelector('.sf-mlog-rec-item');
    const rows = this._hangEl ? [...this._hangEl.querySelectorAll('.sf-mlog-list .k-row[data-id]')] : [];
    const nodes = rows.map((row) => ({ row, y: this._beamY(row, 19.5) })).filter((n) => n.y != null);
    const head = (rec && this._beamY(rec, 11)) ?? (nodes[0] ? nodes[0].y : null);
    // the beam runs from the first graduation to a little past the last thing hung on it
    if (!this._beam || this._beam.parentNode !== hang) {
      this._beam = el('i', 'ml-beam');
      this._beam.setAttribute('aria-hidden', 'true');
      hang.insertBefore(this._beam, hang.firstChild);
    }
    const hung = [...hang.querySelectorAll('.k-row:not([hidden])')].filter((node) => node.offsetParent !== null);
    const first = hung.length ? this._beamY(hung[0], 0) : null;
    const last = hung.length ? this._beamY(hung[hung.length - 1], 0) : null;
    const lastBox = hung.length ? hung[hung.length - 1].getBoundingClientRect() : null;
    if (first != null && last != null && lastBox) {
      const zb = archiveZoom(hang, hang.getBoundingClientRect());
      const bottom = last + Math.min(40, lastBox.height / zb) + 40;
      this._beam.style.transform = 'translate3d(0, ' + first.toFixed(1) + 'px, 0)';
      this._beam.style.height = Math.max(0, bottom - first).toFixed(1) + 'px';
      this._beam.hidden = false;
    } else this._beam.hidden = true;
    if (head == null || !nodes.length) {
      trace.line.hidden = true; trace.bead.hidden = true;
      for (const row of rows) row.classList.remove('is-traced');
      return;
    }
    trace.line.hidden = false; trace.bead.hidden = false;
    trace.head = head;
    const chosen = nodes.find((n) => n.row.getAttribute('aria-selected') === 'true') || nodes[0];
    let target = chosen.y;
    let traced = null;
    if (clientY != null) {
      const hr = hang.getBoundingClientRect();
      const z = archiveZoom(hang, hr);
      const y = (clientY - hr.top) / z + (Number(hang.scrollTop) || 0);
      const last = nodes[nodes.length - 1].y;
      target = Math.max(head, Math.min(last, y));
      let best = null;
      for (const n of nodes) if (!best || Math.abs(n.y - target) < Math.abs(best.y - target)) best = n;
      if (best && Math.abs(best.y - target) < 26) { target = best.y; traced = best.row; }
    } else if (typeof document !== 'undefined') {
      const act = document.activeElement;
      const focused = act && typeof act.closest === 'function' ? act.closest('.k-row[data-id]') : null;
      const n = focused ? nodes.find((x) => x.row === focused) : null;
      if (n) { target = n.y; traced = n.row; }
    }
    for (const n of nodes) n.row.classList.toggle('is-traced', n.row === traced);
    this._previewMission(traced ? traced.dataset.id : null);
    if (!trace.shown) {
      // arrival: the trace draws down the beam from the head
      trace.shown = true;
      trace.spring.set(head, { instant: true });
      trace.spring.set(target, { instant });
      return;
    }
    trace.spring.set(target, { instant });
  },

  /** Focus a mission from the hang: mark its row and open it on the stage. */
  _select(missionId, { quiet = false } = {}) {
    if (!missionId || (!this._commissionSelection && missionId === this._focusedId)) return;
    this._commissionSelection = null;
    this._focusedId = missionId;
    if (this._stageEl) this._stageEl.scrollTop = 0;
    if (this._listEl) {
      for (const row of this._listEl.querySelectorAll('.k-row[aria-selected]')) {
        row.setAttribute('aria-selected', String(row.dataset.id === missionId));
      }
    }
    const state = this._ctx && this._ctx.state;
    if (!state) return;
    this._render();
    if (!quiet) cue('move');
  },

  /** Where focus was before a repaint: a stage word, a row, or the current action's word. */
  _captureFocusToken() {
    if (typeof document === 'undefined' || !this._rootEl) return null;
    const active = document.activeElement;
    if (!active || !active.closest || !this._rootEl.contains(active)) return null;
    if (this._stageEl && this._stageEl.contains(active)) {
      const btn = active.closest('[data-act], [data-commission-action]');
      return btn ? { where: 'stage', act: btn.getAttribute('data-act'), commissionAction: btn.getAttribute('data-commission-action') } : { where: 'stage' };
    }
    if (this._commissionsEl && this._commissionsEl.contains(active)) {
      const row = active.closest('.k-row[data-id]');
      return { where: 'commission', id: row ? row.dataset.id : null };
    }
    if (this._listEl && this._listEl.contains(active)) {
      const row = active.closest('.k-row[data-id]');
      return { where: 'list', id: row ? row.dataset.id : null };
    }
    if (this._recommendEl && this._recommendEl.contains(active)) {
      const btn = active.closest('[data-rec-act]');
      return btn ? { where: 'rec', act: btn.getAttribute('data-rec-act') } : null;
    }
    return null;
  },

  _restoreFocusToken(token) {
    if (!token) return;
    let target = null;
    if (token.where === 'stage' && this._stageEl) {
      target = (token.commissionAction && Array.from(this._stageEl.querySelectorAll('button[data-commission-action]')).find((b) => b.getAttribute('data-commission-action') === token.commissionAction))
        || (token.act && this._stageEl.querySelector('button[data-act="' + token.act + '"]'))
        || this._stageEl.querySelector('button[data-act]');
    } else if (token.where === 'commission' && this._commissionsEl) {
      target = Array.from(this._commissionsEl.querySelectorAll('.k-row[data-id]')).find((r) => r.dataset.id === token.id) || null;
    } else if (token.where === 'list' && this._listEl) {
      target = (token.id && Array.from(this._listEl.querySelectorAll('.k-row[data-id]')).find((r) => r.dataset.id === token.id))
        || this._listEl.querySelector('.k-row[aria-selected="true"]');
    } else if (token.where === 'rec' && this._recommendEl) {
      target = this._recommendEl.querySelector('button[data-rec-act="' + token.act + '"]');
    }
    if (!target || typeof target.focus !== 'function') return;
    try { target.focus({ preventScroll: true }); } catch (_) {
      try { target.focus(); } catch (__) { /* ignore */ }
    }
  },

  /**
   * The stage: the focused mission's name at title size, its next step as one sentence, its payout
   * at hero, its terms as static rows, and its words. Current action already owns the tracked
   * mission's verb, so a tracked mission's sentence is its objective and progress instead; the
   * next-step prose repeats only for untracked contracts, where it explains why Track is next.
   */
  _renderStage(state, m, tracked) {
    const stage = this._stageEl;
    if (!stage) return;
    stage.innerHTML = '';
    this._dialEl = null;
    this._routeEl = null;
    this._previewId = null;
    this._floorArt = m ? destArtUrl(m) : (sectorArtUrl(state && state.world && state.world.currentSectorId) || RELAY_STILL);
    if (this._floorEl) this._floorEl.classList.remove('is-tracing');
    if (!m) {
      const empty = el('article', 'sf-mlog-card is-empty');
      if (kesslerScalePending(state)) {
        empty.appendChild(el('p', 'sf-mlog-kicker', 'Story'));
        empty.appendChild(el('h2', 'k-display k-t-title', storyBeatDisplayName(STORY_BEATS[1].id)));
        stage.appendChild(empty);
        return;
      }
      // No focused contract: the blank stage names the next step instead. emptyLogNextStep
      // projects the next live job (tracked, else first — an untracked installed 47-A counts)
      // through the shared next-action row; its sentence is nextStepText, the same owner the
      // focused card reads. When nothing projects, the return-to-chart line stands.
      const nextStep = emptyLogNextStep(state);
      empty.appendChild(el('p', 'sf-mlog-kicker', nextStep ? 'Next step' : 'No contract'));
      const side = el('div', 'sf-mlog-side');
      const dial = el('div', 'orr-mdial is-empty');
      dial.setAttribute('aria-hidden', 'true');
      dial.innerHTML = missionDialSvg({ progress: 0, time: null })
        + '<div class="orr-mdial__read"><span class="orr-mdial__pct">—</span><span class="orr-mdial__w">Standing by</span></div>';
      side.appendChild(dial);
      empty.appendChild(side);
      const sentence = nextStep
        ? stripNextPrefix(nextStepText(nextStep.mission, state))
        : EMPTY_TEXT;
      empty.appendChild(el('p', 'k-sentence k-sentence--emph sf-mlog-empty sf-mlog-empty-next', sentence));
      const chartAction = nextStep
        ? chartActionForNextStep(state, nextStep.mission)
        : mapHandoffAction({ focus: MAP_FOCUS.GALAXY, title: 'Open the chart',
            body: 'Plot a route to a station board and review the work posted there.',
            source: 'missionLog-empty' });
      if (chartAction) {
        const btns = el('div', 'sf-mlog-btns');
        btns.innerHTML =
          '<ul class="k-words k-words--row" aria-label="Mission actions">' +
            '<li><button class="k-word k-word--emph sf-mlog-btn-map" type="button" data-act="openMap"'
            + mapActionButtonAttrs(chartAction, nextStep ? nextStep.mission.id : '')
            + ' aria-label="' + escapeHtml(chartAction.title) + '">' + (nextStep ? 'Open on the chart' : 'Open the chart') + '</button>' +
            '<div class="k-word-sub">' + escapeHtml(wordText(chartAction.label)) + '</div></li>' +
          '</ul>';
        empty.appendChild(btns);
      }
      const route = el('div', 'ml-route-host');
      route.innerHTML = emptyRouteBandHtml(state);
      empty.appendChild(route);
      stage.appendChild(empty);
      return;
    }
    const isTracked = tracked === m.id;
    const titleText = missionTitle(m);
    const card = el('article', 'sf-mlog-card' + (isTracked ? ' tracked' : ''));
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', (isTracked ? 'Tracked mission: ' : 'Mission: ') + titleText);
    card.dataset.mid = m.id;

    // The kicker: what kind of contract it is.
    card.appendChild(el('p', 'sf-mlog-kicker', prettyType(m.type)));
    // The dial: the progress round the inner ring, the clock round the outer, the destination's art
    // in its heart, the readings over it.
    const simTime = Number(state && state.simTime) || 0;
    const clock = missionClockFrac(m, simTime);
    const remaining = Math.max(0, (Number(m.deadline_s) || 0) - simTime);
    const frac = missionProgressFrac(m);
    const dial = el('div', 'orr-mdial');
    dial.setAttribute('role', 'img');
    dial.setAttribute('aria-label', missionProgressLabel(m) + (m.objectiveTarget > 0 ? ', ' + missionProgressCount(m) : '') + (clock != null ? ', ' + fmtTime(remaining) + ' left' : ''));
    dial.innerHTML = missionDialInnerHtml(state, m);
    this._dialEl = dial;
    // The dial and the verbs under it (the DOM keeps the verbs after the terms, so keyboard order
    // reads the contract before acting on it).
    const side = el('div', 'sf-mlog-side');
    side.appendChild(dial);

    const pctEl = dial.querySelector('.orr-mdial__pct');
    if (pctEl && m.objectiveTarget > 0 && richDom() && (this._rolledFor !== m.id)) {
      const pctText = pctEl.querySelector('small');
      const digits = el('span', 'orr-mdial__num');
      pctEl.textContent = '';
      pctEl.appendChild(digits);
      if (pctText) pctEl.appendChild(pctText); else pctEl.appendChild(el('small', '', '%'));
      rollTo(digits, Math.round(frac * 100));
    }
    card.appendChild(el('h2', 'k-display k-t-title', titleText));
    if (!isTracked) card.appendChild(el('p', 'k-sentence k-sentence--emph sf-mlog-next', stripNextPrefix(nextStepText(m, state))));
    else card.appendChild(el('p', 'k-sentence k-sentence--emph sf-mlog-obj', objectiveText(m)));

    const reward = Math.max(0, Number(m.reward_cr) || 0);
    // The hero number is the payout; a contract that pays in a phrase ("close cleanly") has no
    // number to be about, and its Pays row below already says so — no "0" at hero size.
    if (reward > 0) {
      const payout = hero(reward.toLocaleString(), 'cr on delivery', { size: 'hero', signal: true });
      const figure = payout.querySelector && payout.querySelector('.k-hero__n');
      // the payout rolls to its figure the first time this contract is read
      if (figure && richDom() && this._rolledFor !== m.id) rollTo(figure, reward);
      card.appendChild(payout);
    }
    this._rolledFor = m.id;

    const terms = el('div');
    terms.innerHTML = contractTermsHtml(m, state);
    card.appendChild(terms);

    // Words: Track/Tracked (aria-pressed), the chart handoff, Abandon (confirm kept). Track is the
    // screen's one primary while the focused mission is not yet tracked.
    const openingMap = openingRecoveryMapAction(state, m);
    // An untracked contract keeps its chart verb: missionMapAction gates on tracking (its
    // waypoint route), so the fallback opens the route from the contract's own destination.
    const mapAction = openingMap || chartActionForNextStep(state, m);
    const retry = m.params?.towRetry?.phase === 'retryable';
    const btns = el('div', 'sf-mlog-btns');
    btns.innerHTML =
      '<ul class="k-words k-words--row" aria-label="Mission actions">' +
        (openingMap ? '' : '<li><button class="k-word k-word--emph' + (isTracked ? '' : ' k-word--primary') + ' sf-mlog-btn-track" type="button" data-act="track" data-mid="' + escapeHtml(m.id) + '" aria-pressed="' + (isTracked ? 'true' : 'false') + '" aria-label="' + escapeHtml(retry ? 'Try again · ' + titleText : isTracked ? 'Tracking ' + titleText : 'Track navigation for ' + titleText) + '">' +
          (retry ? 'Try again' : isTracked ? 'Tracked' : 'Track') +
        '</button></li>') +
        (mapAction
          ? '<li><button class="k-word k-word--emph' + (openingMap ? ' k-word--primary' : '') + ' sf-mlog-btn-map" type="button" data-act="openMap"' + mapActionButtonAttrs(mapAction, m.id) + ' aria-label="' + escapeHtml(mapAction.title) + '">Open on the chart</button>' +
            '<div class="k-word-sub">' + escapeHtml(wordText(mapAction.label)) + '</div></li>'
          : '') +
        abandonSlotHtml(m, titleText) +
      '</ul>';
    side.appendChild(btns);
    card.appendChild(side);

    // The route across the foot of the stage: here to the berth, the jumps, the clock, your bead.
    const route = el('div', 'ml-route-host');
    const contracts = ((state.missions && state.missions.active) || []).filter((x) => x && x.status === 'active').length;
    route.innerHTML = missionRouteBandHtml(state, m, { slot: contracts > 1 });
    this._routeEl = route;
    card.appendChild(route);

    stage.appendChild(card);
    // The one Lamp Key: Track, while this contract is not the tracked one.
    if (!isTracked && richDom()) {
      const track = btns.querySelector('.sf-mlog-btn-track');
      if (track) { try { dressLampKey(track); } catch (_) { /* the word stays a word */ } }
    }
  },

  /**
   * Tracing the beam weighs what it passes against the chosen contract: the traced one draws as a
   * ghost lane under the chosen lane and a ghost ring inside the dial, its clock in ice under it.
   * The stage (title, terms, the chosen lane and dial) stays on the chosen contract until the pick.
   */
  _previewMission(missionId) {
    if (!this._routeEl || !this._dialEl) return;
    const state = this._ctx && this._ctx.state;
    if (!state) return;
    const want = missionId && missionId !== this._focusedId ? missionId : null;
    if (want === this._previewId) return;
    const active = (state.missions && state.missions.active) || [];
    const m = want ? active.find((x) => x && x.id === want && x.status === 'active') || null : null;
    this._previewId = m ? want : null;
    if (m) rememberTraced();
    this._floorTrace(m ? destArtUrl(m) : null);
    const ghost = this._routeEl.querySelector('.ml-route__ghost');
    if (ghost) {
      ghost.innerHTML = m ? ghostLaneHtml(state, m) : ghostRestHtml();
      ghost.classList.toggle('is-rest', !m);
    }
    const band = this._routeEl.querySelector('.ml-route');
    if (band) band.classList.toggle('is-tracing', !!m);
    const ring = this._dialEl.querySelector('.orr-mdial__ghost');
    if (ring) ring.innerHTML = m ? missionDialGhostSvg({ progress: missionProgressFrac(m) }) : '';
    const read = this._dialEl.querySelector('.orr-mdial__trace-read');
    if (read) { read.hidden = !m; read.innerHTML = m ? traceReadHtml(state, m) : ''; }
    this._dialEl.classList.toggle('is-tracing', !!m);
    if (this._stageEl && this._stageEl.classList) this._stageEl.classList.toggle('is-previewing', !!m);
  },

  // Only final disposition / post-ending continuity persists beside normal work. Earlier story
  // beats remain folded into CURRENT ACTION so this screen never returns to competing commands.
  _renderStory(state, commissionSelected = false) {
    if (!this._storyEl) return;
    const active = (state.missions && state.missions.active) || [];
    const tracked = state.ui && state.ui.trackedMissionId;
    const action = persistentCampaignAction(state, active, tracked, commissionSelected);
    if (!action) {
      // W1 Journey: a tracked job or a deliberately quiet board must not erase the act. This
      // persistent strip is derived from state.story (not from a popup), so it survives a
      // save/load and stays visible while the book is live; it disappears once the book closes.
      const strip = journalJourneyActStrip(state);
      if (strip) {
        if (this._storySub) {
          this._storySub.textContent = labelCase(strip.label);
          this._storySub.hidden = false;
        }
        this._storyEl.hidden = false;
        this._storyEl.innerHTML =
          '<div class="k-row k-row--static sf-mlog-section-story" data-journey-act="true">' +
            '<div class="k-caps">' + escapeHtml(wordText(strip.label)) + '</div>' +
          '</div>' +
          '<div class="sf-mlog-story-tile" data-journey-act="true">' +
            (strip.goal ? '<p class="k-sentence k-62 sf-mlog-story-introduces">' + escapeHtml(strip.goal) + '</p>' : '') +
          '</div>';
        return;
      }
      this._storyEl.innerHTML = '';
      this._storyEl.hidden = true;
      if (this._storySub) {
        this._storySub.textContent = '';
        this._storySub.hidden = true;
      }
      return;
    }
    // The thread's headline is the one sentence under the title; its body, routes and words sit at
    // the top of the hang under "Campaign".
    if (this._storySub) {
      this._storySub.textContent = action.title || 'Campaign continues';
      this._storySub.hidden = false;
    }
    this._storyEl.hidden = false;
    this._storyEl.innerHTML =
      '<div class="k-row k-row--static sf-mlog-section-story"><div class="k-caps">' + escapeHtml(wordText(action.label || 'CAMPAIGN')) + '</div></div>' +
      '<div class="sf-mlog-story-tile" data-campaign-thread="true">' +
        (action.body ? '<p class="k-sentence k-62 sf-mlog-story-introduces">' + escapeHtml(action.body) + '</p>' : '') +
        dispositionRouteRowsHtml(action.routeOptions) +
        (action.meta ? '<p class="k-t-fine k-38 sf-mlog-rec-meta">' + escapeHtml(wordText(action.meta)) + '</p>' : '') +
        commandWordsHtml(action, action.mapAction ? (action.mapAction.missionId || '') : '') +
      '</div>';
  },

  _renderRecommendations(state, activeMissions, trackedMissionId, selectedCommission = null) {
    if (!this._recommendEl) return;
    // The policy may produce secondary readiness advice for other consumers, but this screen paints
    // exactly one command. Readiness and terms live on the focused mission's stage.
    const actions = recommendedActions(state, activeMissions, trackedMissionId).slice(0, 1);
    if (selectedCommission && !(activeMissions || []).some((m) => m && m.status === 'active')) {
      actions.splice(0, actions.length, { tone: 'primary', label: 'COMMISSION',
        title: selectedCommission.title, body: selectedCommission.objective, commission: true });
    }
    if (!actions.length) {
      this._recommendEl.innerHTML = '';
      return;
    }
    const a0 = actions[0];
    const a0Mission = a0.missionId || (a0.mapAction && a0.mapAction.missionId) || null;
    if (a0Mission && a0.action !== 'track' && (activeMissions || []).some((m) => m && m.id === a0Mission)) {
      this._recommendEl.innerHTML =
        '<div class="k-rows"><div class="k-row k-row--static sf-mlog-rec-item sf-mlog-rec-item--' + escapeHtml(a0.tone || 'info') + ' is-now" data-current-action="true" data-mid="' + escapeHtml(a0Mission) + '">' +
          '<div><span class="sf-mlog-rec-now">Now</span>' +
            '<span class="k-row__sub sf-mlog-rec-body">' + escapeHtml((a0.brief && a0.brief.how) || a0.body || a0.title || '') + '</span>' +
          '</div>' +
        '</div></div>';
      return;
    }
    this._recommendEl.innerHTML = actions.map((a) => (
      '<div class="k-rows"><div class="k-row k-row--static sf-mlog-rec-item sf-mlog-rec-item--' + escapeHtml(a.tone || 'info') + '" data-current-action="true">' +
        '<div>' +
          '<span class="k-row__name sf-mlog-rec-title">' + (a.titleRef ? entitySpanHtml(a.titleRef, escapeHtml(a.title || 'Next action')) : escapeHtml(a.title || 'Next action')) + '</span>' +
          '<div class="k-row__sub sf-mlog-rec-body">' + escapeHtml((a.brief && a.brief.how) || a.body || '') + '</div>' +
          (a.meta ? '<div class="k-row__sub sf-mlog-rec-meta">' + escapeHtml(wordText(a.meta)) + '</div>' : '') +
          (a.commission ? '' : '<div class="k-row__sub sf-mlog-rec-marker">' + escapeHtml(a.markerLabel
            ? '◆ ' + a.markerLabel
            : wordText(a.mapAction ? '◆ THE AMBER DIAMOND IS YOUR CURRENT GOAL'
              : (a.action === 'track' ? 'NO GOAL MARKER · TRACK NAV TO CREATE ONE' : 'NO GOAL MARKER YET'))) + '</div>') +
        '</div>' +
        '<span class="k-row__num sf-mlog-rec-label">' + escapeHtml(wordText(a.label || 'NEXT')) + '</span>' +
      '</div></div>' +
      dispositionRouteRowsHtml(a.routeOptions) +
      commandWordsHtml(a, a.missionId || (a.mapAction && a.mapAction.missionId) || '')
    )).join('');
  },

  /**
   * Capture focused career CTA semantics before chip repaint.
   * Null when focus is outside the career list (never steal).
   */
  _captureCareerFocusToken() {
    if (typeof document === 'undefined' || !this._careerEl) return null;
    const active = document.activeElement;
    if (!active || typeof this._careerEl.contains !== 'function') return null;
    if (!this._careerEl.contains(active)) return null;
    const btn = active.closest && active.closest('[data-career-act]');
    if (!btn || !this._careerEl.contains(btn)) return null;
    return {
      act: btn.getAttribute('data-career-act') || '',
      careerId: btn.getAttribute('data-career-id') || '',
      choiceId: btn.getAttribute('data-choice-id') || '',
      mid: btn.getAttribute('data-mid') || '',
    };
  },

  /**
   * Restore focus to the matching enabled career CTA when the semantic action still exists.
   */
  _restoreCareerFocusToken(token) {
    if (!token || !token.act || !this._careerEl || this._careerEl.hidden) return;
    if (typeof document === 'undefined') return;
    const active = document.activeElement;
    if (active
      && active !== document.body
      && active !== document.documentElement
      && typeof this._careerEl.contains === 'function'
      && !this._careerEl.contains(active)
      && this._rootEl
      && typeof this._rootEl.contains === 'function'
      && this._rootEl.contains(active)) {
      return;
    }
    let sel = 'button[data-career-act="' + token.act + '"]';
    if (token.careerId) sel += '[data-career-id="' + token.careerId + '"]';
    if (token.choiceId) sel += '[data-choice-id="' + token.choiceId + '"]';
    if (token.mid) sel += '[data-mid="' + token.mid + '"]';
    const target = this._careerEl.querySelector(sel + ':not([disabled])');
    if (!target || target.disabled || target.hidden) return;
    if (typeof target.focus !== 'function') return;
    try { target.focus({ preventScroll: true }); } catch (_) {
      try { target.focus(); } catch (__) { /* ignore */ }
    }
  },

  /**
   * Career strip for the flight log (origin selection followed by CL-UI-03 ladder state).
   * Presenter-only model; every button emits an owner intent and never writes career state.
   */
  _renderCareerChip(state) {
    if (!this._careerEl) return;
    const focusToken = this._captureCareerFocusToken();
    const registry = this._ctx && this._ctx.registry;
    let model = null;
    let originModel = null;
    try {
      model = buildMissionLogCareerChip(state, registry);
      originModel = buildMissionLogOriginChoiceModel(state, registry);
    } catch (_) {
      model = null;
      originModel = null;
    }
    const originCards = (originModel && originModel.visible && Array.isArray(originModel.cards))
      ? originModel.cards : [];
    const ladderChips = (model && model.visible && Array.isArray(model.chips)) ? model.chips : [];
    const chips = mergeMissionLogCareerChips(originCards, ladderChips);
    if (!chips.length) {
      this._careerEl.innerHTML = '';
      this._careerEl.hidden = true;
      if (this._careerHeader) this._careerHeader.hidden = true;
      return;
    }
    if (this._careerHeader) {
      this._careerHeader.hidden = false;
      const completedContract = state.missions?.receipts?.some(receipt => receipt?.outcome === 'completed')
        || state.story?.campaign47a?.stepProgress?.['1']?.completed?.includes('alloy_run');
      this._careerHeader.textContent = chips.some((chip) => chip && chip.originChoice)
        ? (completedContract || commissionEntries(state).length ? 'CAREER' : 'CHOOSE A FIRST CONTRACT') : 'CAREER LADDER';
    }
    this._careerEl.hidden = false;
    this._careerEl.innerHTML = chips.map((chip) => careerChipHtml(chip, state)).join('');
    this._restoreCareerFocusToken(focusToken);
  },

  _renderCommissions(state, entries = commissionEntries(state)) {
    const host = this._commissionsEl;
    if (!host) return;
    host.innerHTML = '';
    host.hidden = !entries.length;
    this._commissionHeader.hidden = !entries.length;
    if (!entries.length) return;
    const list = rows(entries.map((entry) => ({ id: entry.key, name: entry.title, sub: entry.listDetail,
      selected: this._commissionSelection?.key === entry.key && this._commissionSelection?.life === entry.life })), {
      ariaLabel: 'Commissions', onPick: (key) => {
        const current = commissionEntries(this._ctx.state).find((entry) => entry.key === key);
        if (!current) return;
        this._commissionSelection = { key: current.key, life: current.life };
        if (this._stageEl) this._stageEl.scrollTop = 0;
        this._render();
        cue('move');
      },
    });
    for (const row of list.querySelectorAll('.k-row')) {
      row.classList.add('sf-mlog-row');
      row.setAttribute('tabindex', '0');
    }
    host.appendChild(list);
  },

  _renderChosen(state, mission, tracked, entries = commissionEntries(state)) {
    const entry = entries.find((item) => item.key === this._commissionSelection?.key && item.life === this._commissionSelection?.life);
    if (!entry) { this._renderStage(state, mission, tracked); return; }
    this._renderCommissionStage(state, entry);
  },

  _renderCommissionStage(state, entry) {
    const stage = this._stageEl;
    if (!stage) return;
    stage.innerHTML = '';
    this._dialEl = null; this._routeEl = null; this._previewId = null;
    this._floorArt = sectorArtUrl(state?.world?.currentSectorId) || RELAY_STILL;
    if (this._floorEl) this._floorEl.classList.remove('is-tracing');
    const card = el('article', 'sf-mlog-card sf-mlog-commission-card');
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', 'Commission: ' + entry.title);
    card.appendChild(el('p', 'sf-mlog-kicker', 'Commission'));
    card.appendChild(el('h2', 'k-display k-t-title', entry.title));
    card.appendChild(el('p', 'k-sentence k-sentence--emph sf-mlog-next', entry.objective));
    const terms = el('div', 'sf-mlog-terms sf-mlog-commission-terms');
    for (const [label, value] of entry.details) {
      if (!value) continue;
      const row = el('div', 'k-row k-row--static');
      row.appendChild(el('span', 'k-62', label));
      row.appendChild(el('span', 'k-row__name', value));
      terms.appendChild(row);
    }
    card.appendChild(terms);
    const side = el('div', 'sf-mlog-side');
    const dial = el('div', 'orr-mdial is-empty');
    dial.setAttribute('aria-hidden', 'true');
    dial.innerHTML = missionDialSvg({ progress: 0, time: null })
      + '<div class="orr-mdial__read"><span class="orr-mdial__pct">—</span><span class="orr-mdial__w">Work in hand</span></div>';
    side.appendChild(dial);
    card.appendChild(side);
    const actions = el('div', 'sf-mlog-btns sf-mlog-commission-actions');
    const words = el('ul', 'k-words k-words--row');
    words.setAttribute('aria-label', 'Commission actions');
    for (const [index, item] of entry.actions.entries()) {
      const li = el('li');
      const button = el('button', 'k-word k-word--emph', item.verb);
      button.type = 'button';
      button.setAttribute('data-commission-action', item.key);
      button.setAttribute('aria-label', item.label);
      button.addEventListener('click', () => {
        const current = commissionEntries(this._ctx.state).find((v) => v.key === entry.key && v.life === entry.life);
        const action = current?.actions.find((v) => v.key === item.key);
        if (!action) { this._render(); return; }
        this._ctx.bus.emit(action.event, { ...action.payload });
      });
      li.appendChild(button);
      if (item.detail) {
        const detail = el('div', 'k-word-sub sf-mlog-commission-target', item.detail);
        button.id = 'sf-mlog-commission-verb-' + index;
        detail.id = 'sf-mlog-commission-target-' + index;
        button.setAttribute('aria-labelledby', button.id + ' ' + detail.id);
        if (item.detailCopy) setLocalizedTextTemplate(detail, item.detailCopy);
        li.appendChild(detail);
      }
      words.appendChild(li);
    }
    if (entry.actions.length) { actions.appendChild(words); card.appendChild(actions); }
    stage.appendChild(card);
  },

  _renderCompleted() {
    if (!this._compListEl || !this._ctx) return;
    const log = (this._ctx.state.missions && this._ctx.state.missions.completedLog) || [];
    const cinderglass = this._ctx.state.cinderglassJobView?.journal?.outcome
      ? cinderglassJobJournalReceipt(this._ctx.state) : null;
    const spurReceipts = (this._ctx.state.breakwaterSpurView?.receipts || []).slice(-4).map((receipt) => ({
      title: 'Breakwater Spur', body: receipt.text || '', meta: '',
      outcome: String(receipt.kind || 'record').replaceAll('_', ' '), tone: 'neutral',
    }));
    const result = this._ctx.state.counterweightCircuitView?.journal?.lastResult;
    const circuitReceipt = result ? { title: 'Counterweight Circuit',
      body: COUNTERWEIGHT_EVENTS.find(e => e.id === result.eventId)?.title || result.eventId || '',
      meta: result.reason ? String(result.reason).replaceAll('_', ' ') : '',
      outcome: [result.outcome, result.medal].filter(Boolean).join(' · '), tone: 'neutral' } : null;
    const ledger = this._ctx.state.missions?.receipts;
    const newest = Array.isArray(ledger) && ledger.find(Boolean);
    const extras = [...spurReceipts, ...(circuitReceipt ? [circuitReceipt] : []), ...(cinderglass ? [cinderglass] : [])];
    const count = (newest ? ledger.length : 0) + extras.length;
    const folded = count > 3;
    if (this._compToggle) {
      const dated = Number.isFinite(newest?.at_s);
      this._compTitle.textContent = dated ? 'Settled · Day ' + calendarDay(newest.at_s) : 'Settled';
      const toggle = this._compToggle;
      toggle.hidden = !!newest && !folded && !log.length;
      toggle.textContent = this._compVisible ? 'Hide' : folded ? 'Show ' + (count - 1) + ' older' : newest ? 'Career totals' : 'Show';
      toggle.setAttribute('aria-expanded', String(this._compVisible));
      this._compListEl.hidden = !newest && !this._compVisible && !folded;
      if (this._compListEl.hidden) { this._compListEl.innerHTML = ''; return; }
    }
    this._compListEl.innerHTML = '';
    // Format only visible settlements. A long ledger stays cheap on each objective update.
    const limit = folded && !this._compVisible ? 1 : count;
    const receipts = missionReceiptRows(this._ctx.state, limit);
    if (receipts.length < limit) receipts.push(...extras.slice(0, limit - receipts.length));
    if (!receipts.length && !log.length) {
      this._compListEl.innerHTML = '<div class="sf-mlog-empty"><p class="k-sentence k-38">No settlement receipts yet. The ledger writes its first line the first time a job pays out.</p></div>';
      return;
    }
    // Completed rows read at 38 %: plain spans inside static rows (k-row__name would lift them).
    const frag = document.createDocumentFragment?.() || el('div');
    if (!receipts.length && log.length) {
      const note = el('div', 'sf-mlog-empty');
      note.appendChild(el('p', 'k-sentence k-38', 'No recent receipts in this save yet. Career totals below were restored from older records.'));
      frag.appendChild(note);
    }
    if (receipts.length) {
      const receiptList = el('div', 'k-rows sf-mlog-receipts');
      for (const rowData of receipts) {
        const row = el('div', 'k-row k-row--static sf-mlog-receipt-row sf-mlog-receipt-row--' + rowData.tone);
        row.innerHTML =
          '<div>' +
            '<span class="k-38 sf-mlog-receipt-title">' + escapeHtml(rowData.title) + '</span>' +
            '<div class="k-row__sub sf-mlog-receipt-body">' + escapeHtml(rowData.body) + '</div>' +
            (rowData.meta ? '<div class="k-row__sub sf-mlog-receipt-meta">' + escapeHtml(rowData.meta) + '</div>' : '') +
          '</div>' +
          '<span class="k-38 sf-mlog-receipt-outcome">' + escapeHtml(rowData.outcome) + '</span>';
        receiptList.appendChild(row);
      }
      frag.appendChild(receiptList);
    }
    if (log.length && this._compVisible) {
      // CAREER TOTALS by contract type.
      frag.appendChild(sectionHeader('Career totals', 'sf-mlog-comp-subhead'));
      const totals = el('div', 'k-rows sf-mlog-comp-rows');
      for (const rec of log) {
        const row = el('div', 'k-row k-row--static sf-mlog-comp-row');
        const success = Math.max(0, Number(rec.success) || 0);
        const count = Math.max(success, Number(rec.count) || 0);
        const failed = Math.max(0, count - success);
        row.innerHTML =
          '<div>' +
            '<span class="k-38 sf-mlog-comp-type">' + escapeHtml(prettyType(rec.type)) + '</span>' +
            '<div class="k-row__sub sf-mlog-comp-count">' + success + ' completed · ' + failed + ' failed</div>' +
          '</div>' +
          '<span class="k-38 sf-mlog-comp-cr">+' + (rec.totalCr || 0).toLocaleString() + ' cr paid</span>';
        totals.appendChild(row);
      }
      frag.appendChild(totals);
    }
    this._compListEl.appendChild(frag);
  },

  /**
   * Fold or unfold the corridor log in one place: state, list visibility and the Show/Hide word
   * (with its aria-expanded) move together, so the section can never read "Hide" while closed.
   * The ledger list is emptied on fold; opening re-renders it from the saved ring.
   */
  _setCorridorLogOpen(open) {
    this._corrVisible = !!open;
    if (this._corrListEl) {
      this._corrListEl.hidden = !this._corrVisible;
      if (!this._corrVisible) this._corrListEl.innerHTML = '';
    }
    const toggle = this._corrToggle;
    if (toggle) {
      toggle.textContent = this._corrVisible ? 'Hide' : 'Show';
      toggle.setAttribute('aria-expanded', this._corrVisible ? 'true' : 'false');
    }
  },

  // U9 — the corridor log: the encounter director's saved receipts ring, newest first.
  // Saved with the game (RECEIPT_CAP 12), so the log survives Continue.
  _renderCorridorLog() {
    if (!this._corrListEl || !this._ctx) return;
    const dir = this._ctx.state.encounterDirector;
    const receipts = Array.isArray(dir && dir.receipts) ? dir.receipts.slice(-5).reverse() : [];
    this._corrListEl.innerHTML = '';
    if (!receipts.length) {
      this._corrListEl.innerHTML = '<div class="sf-mlog-empty"><p class="k-sentence k-38">Nothing in the corridor log yet. What happens out there writes itself in here.</p></div>';
      return;
    }
    const now = Number(this._ctx.state.simTime) || 0;
    const frag = document.createDocumentFragment();
    const list = el('div', 'k-rows sf-mlog-corridor-rows');
    for (const rec of receipts) {
      const ageS = Math.max(0, now - (Number(rec.t) || 0));
      const age = encounterAgeLabel(ageS);
      const title = String(rec.shape || 'encounter').replace(/_/g, ' ').toUpperCase();
      const outcome = String(rec.outcome || '').replace(/_/g, ' ').toUpperCase();
      const row = el('div', 'k-row k-row--static sf-mlog-receipt-row sf-mlog-receipt-row--corridor');
      row.innerHTML =
        '<div>' +
          '<span class="k-38 sf-mlog-receipt-title">' + escapeHtml(title) + '</span>' +
          '<div class="k-row__sub sf-mlog-receipt-body">' + escapeHtml(rec.text || '') + '</div>' +
        '</div>' +
        '<span class="k-38 sf-mlog-receipt-outcome">' + escapeHtml(outcome ? `${outcome} · ${age}` : age) + '</span>';
      list.appendChild(row);
    }
    frag.appendChild(list);
    this._corrListEl.appendChild(frag);
  },
};

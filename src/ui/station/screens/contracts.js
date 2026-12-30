import { ensureStyle } from '../../kit/style.js';
import { mountCinderglassJobContracts } from '../../../features/cinderglassJob/integration.js';
import { briefingDiagramHtml, contractDossierView, termRow, commitWordHtml } from '../../views/contractPresentation.js';
import { contractsFrameHtml } from '../../views/stationFrames.js';
// src/ui/station/screens/contracts.js — station Missions board (internal id remains contracts).
// A kit panel (Frontend Task C §1.5): the posted jobs and the player's own missions as rows down
// the hang column, the open job's dossier on the stage — its title, client, payout at hero size,
// the route and the risk each as one sentence, the terms as static rows, Accept as a word. Emits
// ui:acceptMission / ui:trackMission {missionId}; Field Hardware chrome (kit plates, keys, quiet
// type) is pinned from this module. Accept stays the same verb.
//
// When the station shell passes attention / missionId (from missionDockAttention), that job is
// sorted first and selected so turn-in / accept is not a scavenger hunt.
// `.sx-ct`, `.sx-ct__board`, `.sx-ct__dossier`, `.sx-ct__active`, `.sx-ct-row[data-mid]`,
// `.sx-ct-row.is-pick`, `.sx-job[data-active-mid]`, `.sx-job__track[data-track]`,
// `.sx-ct-commit[data-accept]`, `.sx-dossier__summary` and `.sx-tag[data-why]` are inert hooks the
// checks and probes query.
import { COMMODITIES , COMMODITY_BY_ID as CMDTY } from '../../../data/commodities.js';
import { MISSION_ATTENTION_KIND } from '../../../missions/missionAttention.js';
import { economyReadView } from '../../../systems/economyReadModel.js';
import { FACTION_BY_ID as FAC } from '../../../data/factions.js';
import { MISSION_TYPES } from '../../../data/missions.js';
import { SECTORS, SECTOR_NAME_BY_ID } from '../../../data/sectors.js';
import { otherDoorHint } from '../../../data/barks.js';
import { loadCrucibleMeta } from '../../../systems/survivalRecords.js';
import { replayStandingLines } from '../../../story/endings/worldAfter.js';
import { journeyActTrackerLabel } from '../../../data/journeyActs.js';
import { currentAct, offerAdvancesAct } from '../../../story/campaign47a/storySpine.js';
import { standingOrderProgressLines } from '../../../systems/captainStandingOrders.js';
import { contractTermById } from '../../../data/contractClauses.js';
import { entityLabel, entitySpanHtml } from '../../entityResolver.js';
import { renderKeepingFocus } from '../../restoreFocus.js';
import { ADVENTURE_EPISODES, validateEpisode } from '../../../data/adventureEpisodes.js';
import { episodeRewardQuote } from '../../../systems/adventureEpisodes.js';
import { ADVENTURE_ARENA_SITES } from '../../../data/adventureArenaSites.js';
import { composeEncounter, describeCast, castAnswer } from '../../../systems/encounterComposer.js';
import { enemyJobFor } from '../../../data/enemyJobs.js';
import { MAP_FOCUS, openGalaxyMap } from '../../mapAuthority.js';
import {
  missionBriefingDiagram,
  missionCargoFootprint,
  missionConsequenceSummary,
  missionPreflight,
  missionRouteScope,
  missionStandingRequirement,
  missionUpfrontCost,
} from '../../missionPreflight.js';
import { book4MissionChips } from '../../book4Choice.js';
import { mountDataState } from '../../uiPrimitives.js';
import { icon } from '../icons.js';
import { crestSvg } from '../../orrery/crests.js';
import { missionBoardReadiness } from '../stationHubModel.js';
import {
  FIRST_TRADE_SOURCE,
  firstHourBoardOfferPresentation,
  boardRecommendedOfferId,
  boardLeadOfferId,
  boardOpeningOfferId,
  heldOpeningJob,
  isFinalDispositionFiling,
  isPilotStarterLeadOffer,
} from '../stationMissionModel.js';
import { acceptMissionOnLane, chooseAdventureDecision, presentSurfaceDecisions } from '../../adventureDecisions.js';
import { objectiveText } from '../../screens/missionLog.js';
import { playerFacingContractTitle } from '../../sim/missionRecap.js';
import { closedFileRead } from '../closedFileRead.js';
import { formatDistance } from '../../units.js';
import {
  dressState,
  ensureInteriorStyle,
  paintCap,
  paintHero,
  paintKey,
  paintLegend,
  paintMarking,
  paintPlate,
  paintRow,
  pinKeyrack,
  syncKeys,
} from './fhChrome.js';
import { bindStationMarkup, stationControlAttrs } from '../stationBindingMap.js';
// DUST P5: mission-type tag chips — a small type glyph plus the type's own label leads each
// board row, so the board scans by verb instead of by reading every authored title.
import { missionTypeChipHtml, missionTypeGlyphSvg } from '../../icons/index.js';
import { createRouteOrrery, sectorOfStation } from '../../orrery/routeOrrery.js';
import { injectOrreryStationContracts } from '../../orrery/station-contractsLayouts.js';
import { arcGauge } from '../../orrery/instruments.js';
import { polar } from '../../orrery/svg.js';
import { createCounter, decrypt, typewriter } from '../../orrery/text.js';
import { reducedMotion, stagger } from '../../orrery/motion.js';
import { syncScrollExtent } from '../../orrery/scrollExtent.js';
import { dressLampKey } from '../../orrery/lampKey.js';
import { counted } from '../../numberFormat.js';
import { requestUiFrame, cancelUiFrame } from '../../uiFrameClock.js';
import { escapeHtml } from '../../views/identity.js';


const MISSION_DEF = new Map(MISSION_TYPES.map((def) => [def.type, def]));
const STATION_DEF = new Map(SECTORS.flatMap((sector) => (
  (sector.stations || []).map((station) => [station.id, station])
)));

const RISK_LABEL = ['Routine', 'Low', 'Elevated', 'High', 'Severe', 'Severe'];
// The board's lead job has one owner (stationMissionModel.js); its readers stay importable from here.
export { firstHourBoardOfferPresentation, boardRecommendedOfferId, boardLeadOfferId, boardOpeningOfferId };

const mid = (m) => (m && (m.id != null ? m.id : m.missionId));
const num = (v) => Math.max(0, Math.round(Number(v) || 0));
const cr = (v) => `${num(v).toLocaleString('en-US')} cr`;

// A job title that wraps to several lines must not turn into a wall of block glyphs while the
// dossier opens. Count rendered line boxes when layout is available; export the read so the focused
// proof uses the same rule rather than pinning a character-count proxy.
export function dossierTextLineCount(node) {
  if (!node) return 1;
  try {
    if (typeof document !== 'undefined' && typeof document.createRange === 'function') {
      const range = document.createRange();
      range.selectNodeContents(node);
      const count = range.getClientRects().length;
      if (count > 0) return count;
    }
    const own = typeof node.getClientRects === 'function' ? node.getClientRects().length : 0;
    return Math.max(1, own);
  } catch (_) {
    return 1;
  }
}

export function dossierTitleTextEffect(node) {
  return dossierTextLineCount(node) > 1 ? 'typewriter' : 'decrypt';
}

/** Tier-2 "why" for a clause/condition chip, from the ENUMERATED catalog only (grammar §7):
 * CONTRACT_CLAUSES / missionConditions via contractTermById. An unknown id renders NOTHING —
 * never the offer row's free text, never a guess. `tabindex` makes the reveal answer keyboard
 * focus, not just hover. Exported for the tier-2 check. */
export function clauseWhyAttr(clause) {
  const term = clause && clause.id ? contractTermById(clause.id) : null;
  const prose = term && term.prose ? String(term.prose).trim() : '';
  if (!prose) return '';
  return ` data-why="${escapeHtml(prose)}" tabindex="0"`;
}
const reward = (m) => num(m.reward != null ? m.reward : (m.reward_cr != null ? m.reward_cr : (m.rewardCr != null ? m.rewardCr : m.payout)));
const risk = (m) => num(m.riskTier != null ? m.riskTier : m.risk);
// A works contract says which kind of work it is: that is what a pilot scans the board for.
const WORKS_KIND_LABEL = Object.freeze({ rover: 'rover job', build: 'building job', yard: 'field build job', planet: 'planet job' });
// Sentence case: the board's type line and the dossier eyebrow both read "Passenger transport"
// (station rules un-caps both lines, so the raw id showed as "passenger transport").
const typeLabel = (t, m = null) => {
  const words = (m && m.params && m.params.works && WORKS_KIND_LABEL[m.params.works.rung])
    || String(t || 'mission').replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const facName = (m) => { const f = FAC.get(m.factionId); return (f && f.name) || (m.factionName) || 'Open mission'; };

/** The client's crest at row size (the kit's `.k-crest--row`; a neutral mark when the power has none). */
function crestHtml(factionId) {
  return crestSvg(factionId, 24, 'k-crest k-crest--row sx-ico') || icon('info', 24);
}

export function missionOffersFollowUp(mission) {
  const def = mission && MISSION_DEF.get(mission.type);
  return !!(def && def.chainable);
}

/** The visible board-header line ("Posted here" caps). The dispatch sublabel below it is
 *  retired by the station layout, so the current act names itself here, once. */
export function boardPostedHereLabel(state) {
  const act = currentAct(state);
  return act ? `Posted here · ${journeyActTrackerLabel(act)}` : 'Posted here';
}

export function missionBoardDispatchLabel(state, stationId, offerCount = 0) {
  // fh2-u-journey-acts (fix round): the act is named ONLY by the Posted-here header
  // (boardPostedHereLabel above); this dispatch instrument never carries the act
  // prefix, so no layout can print the act twice.
  const ob = state && state.onboarding;
  const choiceIds = ob && Array.isArray(ob.choiceOfferIds) ? ob.choiceOfferIds : [];
  if (ob && ob.active && !ob.finished && ob.choiceStationId === stationId && choiceIds.length === 3) {
    return 'FIRST FLIGHT / PICK ONE · HAUL / BOUNTY / SURVEY';
  }
  const board = state && state.missions && state.missions.boards
    && state.missions.boards[stationId];
  const slots = board && Array.isArray(board.slots) ? board.slots : [];
  const hasFirstTrade = slots.some((offer) => offer && offer.source === FIRST_TRADE_SOURCE);
  // The pilot's own starter job leads the first-hour board: it is work, not a delivery.
  if (ob && ob.active && !ob.finished && choiceIds.length === 0
    && slots.some((offer) => isPilotStarterLeadOffer(state, offer))) {
    return 'FIRST FLIGHT / RECOMMENDED JOB';
  }
  if (ob && ob.active && !ob.finished && hasFirstTrade) {
    return 'FIRST FLIGHT / RECOMMENDED DELIVERY';
  }
  const station = STATION_DEF.get(stationId);
  if (!station || !station.dispatchConflictKey) return 'LIVE DISPATCH / SELECT A MISSION';
  const conflict = state && state.conflicts && state.conflicts[station.dispatchConflictKey] || {};
  const phase = ['cold', 'tense', 'war'].includes(conflict.state) ? conflict.state.toUpperCase() : 'COLD';
  const tension = Math.max(0, Math.min(100, Math.round(Number(conflict.tension) || 0)));
  // The dispatch instrument needs terse operational identifiers (DMC/MTS), not the conversational
  // faction `short` labels (Drift/Meridian) used in prose elsewhere in Station OS.
  const sides = station.dispatchConflictKey.split(':')
    .map((id) => id.replace(/^faction_/, '').replace(/_/g, ' ').toUpperCase());
  return `${station.dispatchLabel || 'LIVE DISPATCH'} / ${Math.max(0, offerCount | 0)} LIVE / ${sides.join('–')} FRONT ${phase} · ${tension}/100`;
}


/** Row 458 — where a first-hour contract goes, as a short tag. Presentation only; '' when unknown. */
export function firstHourOfferDestinationTag(state, offer) {
  if (!firstHourBoardOfferPresentation(state, offer)) return '';
  const params = (offer && offer.params) || {};
  const stationRec = STATION_DEF.get(offer.destStationId || params.destStationId);
  const sectorId = offer.destSectorId || params.destSectorId;
  const sectorName = sectorId ? SECTOR_NAME_BY_ID.get(sectorId) : null;
  const here = state && state.world && state.world.currentSectorId;
  if (stationRec && stationRec.name) {
    return sectorName && sectorId !== here ? `→ ${stationRec.name} · ${sectorName}` : `→ ${stationRec.name}`;
  }
  return sectorName ? `→ ${sectorName}` : '';
}

// A live mission carries destStationId / destSectorId, not a name: resolve the berth, then the
// sector, before any fallback. (The row used to print the raw sector id, or "Destination".)
function destName(m) {
  const params = (m && m.params) || {};
  const named = m.destinationName || m.destName || m.destStationName
    || params.destinationName || params.destName || params.destStationName;
  if (named) return named;
  const stationRec = STATION_DEF.get(m.destStationId || params.destStationId);
  if (stationRec && stationRec.name) return stationRec.name;
  if (m.local) return 'Local system';
  const sectorId = m.destSectorId || params.destSectorId;
  return (sectorId && SECTOR_NAME_BY_ID.get(sectorId)) || 'Destination';
}

function destEntityHtml(m) {
  const params = (m && m.params) || {};
  const stn = m.destStationId || params.destStationId;
  const sec = m.destSectorId || params.destSectorId;
  if (stn) {
    const rec = STATION_DEF.get(stn);
    return entitySpanHtml('station:' + stn, escapeHtml((rec && rec.name) || destName(m)));
  }
  if (sec) return entitySpanHtml('sector:' + sec, escapeHtml(destName(m)));
  return escapeHtml(destName(m));
}

function originEntityHtml(state, label) {
  const id = state && state.ui && state.ui.dockedStationId;
  return id ? entitySpanHtml('station:' + id, escapeHtml(label)) : escapeHtml(label);
}

function clientEntityHtml(m) {
  return m.factionId
    ? entitySpanHtml('faction:' + m.factionId, escapeHtml(facName(m)))
    : escapeHtml(facName(m));
}

function cargoEntityHtml(cargo, cargoName) {
  if (!cargo || !cargoName) return '';
  return entitySpanHtml('commodity:' + cargo.commodityId, escapeHtml(cargoName));
}


const OPENING_SALVAGE_IDS = new Set(['cmdty_ore_iron', 'cmdty_ore_copper', 'cmdty_silicate', 'cmdty_ice_water', 'cmdty_volatiles']);
const OPENING_SALVAGE_CATEGORIES = new Set(['salvage']);
// "Sell salvage and take the job": how long the accept waits for the sale to settle in the mirror.
const SALE_SETTLE_TIMEOUT_MS = 2000;
const SALE_SETTLE_POLL_MS = 50;

/** The sellable field salvage in the hold, quoted at the docked station. Pure. */
export function openingSalvageLiquidation(state) {
  const items = state && state.player && state.player.cargo && state.player.cargo.items || {};
  const stationId = state && state.ui && state.ui.dockedStationId;
  const lots = [];
  let total = 0;
  if (!stationId) return { lots, total };
  for (const def of COMMODITIES) {
    const qty = Math.max(0, Math.floor(Number(items[def.id]) || 0));
    if (!qty || (!OPENING_SALVAGE_IDS.has(def.id) && !OPENING_SALVAGE_CATEGORIES.has(def.category))) continue;
    const quote = economyReadView(state).quote(stationId, def.id, 'sell', qty);
    if (!quote || quote.ok === false || !Number.isFinite(Number(quote.total))) continue;
    total += Math.max(0, Math.round(Number(quote.total)));
    lots.push({ commodityId: def.id, qty, total: Math.max(0, Math.round(Number(quote.total))) });
  }
  return { lots, total };
}

function openingHoldBlocker(blocker) {
  return typeof blocker === 'string' && /^Need .+ units of hold space for this contract/.test(blocker);
}

/**
 * Readiness for the briefing dossier. `missionPreflight` is the authority — the station does not
 * keep its own standing/funds/route/ship policy. Warnings stay warnings: a caution offer is still
 * acceptable, which is what the sim does with it. Consumed by `renderDossier`.
 */
export function missionDossierReadiness(mission, state) {
  const preflight = missionPreflight(mission, state);
  const blocker = preflight.blocker || null;
  const warning = blocker ? null : (preflight.warning || null);
  const readiness = missionBoardReadiness({ blocker, warning });
  const standing = missionStandingRequirement(mission, state);
  return {
    state: readiness.state,
    label: readiness.state === 'ready' ? 'Route clear' : (readiness.state === 'caution' ? 'Check' : 'Blocked'),
    detail: blocker || warning || 'Ship and account ready',
    blocker,
    warning,
    canAccept: !blocker,
    standingShort: !!(standing && !standing.ok),
    preflight,
  };
}

function cargoRequirement(m) {
  const params = m && m.params || {};
  const cargo = m && m.cargo || {};
  const footprint = missionCargoFootprint(m);
  const commodityId = params.cmdtyId || cargo.commodityId || cargo.cmdtyId
    || (m && m.cargoCommodityId);
  const qty = footprint.qty > 0
    ? footprint.qty
    : num(params.qty || cargo.qty || (m && m.cargoQty));
  return commodityId && qty > 0 ? { commodityId, qty } : null;
}

function sortFocusFirst(list, focusId) {
  if (!focusId || !list.length) return list.slice();
  const fid = String(focusId);
  return list.slice().sort((a, b) => {
    const aHit = String(mid(a)) === fid ? 0 : 1;
    const bHit = String(mid(b)) === fid ? 0 : 1;
    return aHit - bHit;
  });
}

/** The badge names the blocker when the pick is prep-gated; a bare PREP FIRST hides the work. */
function recommendedBadge(pick, missionId) {
  if (!pick || pick.missionId == null || String(pick.missionId) !== String(missionId)) return '';
  const label = String(pick.label || '');
  const blocker = String(pick.blocker || '').replace(/[.。]$/, '');
  if (!blocker) return label;
  return `${label} - ${blocker}`;
}

export function sortBoardOffers(list, state, focusId) {
  // The recommended job stands at the top of the board, where a stranger looks first; authored
  // first-hour rows keep their own order (they own the badge when present).
  // fh2-u-journey-acts fix: this render sort is the ONE place every board path converges
  // (fresh generation, sync-block unshifts, retained/cached boards), so the current act's
  // preference is applied here, live on every render: within the same standing (first-hour
  // rank, then the recommended promotion, then focus), an act-advancing row sorts ahead of
  // a neutral row. The promotion itself goes to the best act row when one exists — that
  // policy lives in boardRecommendedOfferId (stationMissionModel, the one lead owner), so
  // the badge, the lead plate and the opening selection move with the sort. Nothing is
  // locked or dropped; authored first-hour ranks still own the head outright.
  const pick = boardRecommendedOfferId(list, state);
  const pickId = pick && pick.missionId && !pick.blocker ? String(pick.missionId) : null;
  const act = currentAct(state);
  const decorated = list.map((offer, index) => ({
    offer,
    index,
    firstHour: firstHourBoardOfferPresentation(state, offer),
    picked: pickId != null && String(mid(offer)) === pickId,
    advances: offerAdvancesAct(offer, act),
  }));
  decorated.sort((a, b) => {
    const aRank = a.firstHour ? a.firstHour.rank : (a.picked ? -2 : Number.POSITIVE_INFINITY);
    const bRank = b.firstHour ? b.firstHour.rank : (b.picked ? -2 : Number.POSITIVE_INFINITY);
    if (aRank !== bRank) return aRank - bRank;
    if (focusId) {
      const aFocus = String(mid(a.offer)) === String(focusId) ? 0 : 1;
      const bFocus = String(mid(b.offer)) === String(focusId) ? 0 : 1;
      if (aFocus !== bFocus) return aFocus - bFocus;
    }
    if (a.advances !== b.advances) return a.advances ? -1 : 1;
    return a.index - b.index;
  });
  return decorated.map((row) => row.offer);
}

/** Authored mission copy shown in the dossier; missing copy leaves the existing preflight intact. */
export function missionDossierSummary(mission) {
  return typeof (mission && mission.summary) === 'string' ? mission.summary.trim() : '';
}

/** Final-disposition offers reuse the mission board transport, but are filings rather than jobs. */
export function finalDispositionPresentation(mission) {
  if (!isFinalDispositionFiling(mission)) return null;
  const choiceId = String(mission.storyDisposition).trim();
  const raw = mission.finalDisposition;
  const clean = (value, fallback = '') => {
    const text = typeof value === 'string' ? value.trim() : '';
    return text || fallback;
  };
  return {
    choiceId,
    issuerName: clean(raw.issuerName, facName(mission)),
    confirmPrompt: clean(raw.confirmPrompt, 'FILE THIS FINAL DISPOSITION?'),
    confirmHint: clean(raw.confirmHint, 'Irreversible after the separate confirmation.'),
    resolution: clean(raw.resolution, 'The world continues from the position you file.'),
    continuityTitle: clean(raw.continuityTitle, 'CONTINUING OPERATIONS'),
    continuityObjective: clean(raw.continuityObjective, 'Continue working in the same living world.'),
    destinationName: clean(mission.destinationName, 'ASH CACHE FILING DESK'),
  };
}

/**
 * An episode board offer (fh2-content-first-hour-episode-board-card): a posted row whose kind is
 * `episode`, naming one frozen row of the Adventure episodes table. The card's words come from
 * that record only — its name, its place, `describeCast`/`castAnswer` over the composed recipe,
 * its pay and its reward item — so the yard-raid and sluice jobs populate the cast by adding
 * table rows, never by editing this screen. The shipped table is empty today (yard-raid-round
 * is unlanded), so this resolves null for every ordinary offer and the board renders exactly as
 * before; `rows` is the same seam `episodeForSite(siteId, rows)` exposes to tests.
 * A row the table validator rejects upstream never becomes a card.
 */
export function episodeIdOfOffer(offer) {
  if (!offer || typeof offer !== 'object') return null;
  const params = offer.params && typeof offer.params === 'object' ? offer.params : {};
  const named = offer.episodeId || params.episodeId
    || (offer.episode && typeof offer.episode === 'object' ? offer.episode.id : null)
    || (offer.episode && typeof offer.episode === 'string' ? offer.episode : null);
  if (named) return String(named);
  if (offer.kind === 'episode' || offer.type === 'episode') {
    const id = offer.id != null ? offer.id : offer.missionId;
    return id != null && String(id) ? String(id) : null;
  }
  return null;
}

function episodePlaceName(row) {
  const site = ADVENTURE_ARENA_SITES.find((entry) => entry.siteId === row.siteId);
  if (site && site.name) return site.name;
  return SECTOR_NAME_BY_ID.get(row.sectorId) || row.siteId;
}

function episodeRewardItemName(row) {
  const id = row.rewardItemId;
  if (!id) return null;
  return entityLabel(`module:${id}`) || entityLabel(`commodity:${id}`) || entityLabel(`hull:${id}`)
    || String(id).replace(/^(cmdty|mod|item)_/, '').replace(/[_-]+/g, ' ').trim() || null;
}

export function episodeBoardPresentation(offer, { rows = ADVENTURE_EPISODES, state = null } = {}) {
  const id = episodeIdOfOffer(offer);
  if (!id || !Array.isArray(rows)) return null;
  const row = rows.find((entry) => entry && entry.id === id);
  if (!row || validateEpisode(row).length) return null;
  let plan = null;
  try { plan = composeEncounter(row.recipe); } catch (_) { return null; }
  if (!plan) return null;
  const cast = plan.groups.flatMap((group) => [...group.cast]);
  const championId = row.champion && row.champion.enemyId;
  if (championId && enemyJobFor(championId)?.job) cast.push({ enemyId: championId, count: 1 });
  const clearedAtRaw = state && state.missions && state.missions.episodes
    && state.missions.episodes[row.id] && state.missions.episodes[row.id].clearedAt;
  const clearedAt = Number.isFinite(Number(clearedAtRaw)) && clearedAtRaw != null && clearedAtRaw !== ''
    ? Number(clearedAtRaw) : null;
  const active = state && Array.isArray(state.missions && state.missions.active)
    ? state.missions.active : [];
  const accepted = active.some((job) => job && (
    String(job.episodeId || (job.params && job.params.episodeId) || '') === row.id
    || String(job.id != null ? job.id : '') === row.id
    || String(job.missionId != null ? job.missionId : '') === row.id
    || String(job.sourceOfferId || '') === row.id
  ));
  const { rewardCr, salvageCr } = episodeRewardQuote(state, row);
  return Object.freeze({
    id: row.id,
    name: row.name,
    placeName: episodePlaceName(row),
    sectorName: SECTOR_NAME_BY_ID.get(row.sectorId) || '',
    siteId: row.siteId,
    sectorId: row.sectorId,
    castLine: describeCast(cast),
    answerLine: castAnswer(plan),
    rewardCr, salvageCr,
    rewardItemName: salvageCr || rewardCr == null ? null : episodeRewardItemName(row),
    clearedAt,
    accepted,
  });
}

export function episodeClearedLabel(clearedAt) {
  if (!Number.isFinite(Number(clearedAt)) || clearedAt == null) return 'Cleared in this save';
  const total = Math.max(0, Math.round(Number(clearedAt)));
  const m = Math.floor(total / 60); const s = total % 60;
  return m > 0 ? `Cleared ${m}m ${s}s into this run` : `Cleared ${s}s into this run`;
}

/**
 * The episode's own dossier card: place, who is there, the plain answer, the pay and the item —
 * one more row kind in this screen, not a new screen. Taking it is the ticket's own Accept key
 * on the ordinary hold-and-commit path (fh2-content-first-hour-episode-take): it puts the
 * episode in YOURS and lights the goal, gate and ring markers. The key never promises a
 * teleport — entering is still flying into the ring. A cleared episode reads struck-through
 * with when the save cleared it.
 */
export function episodeDossierHtml(offer, state, options = {}) {
  const presentation = options.presentation
    || episodeBoardPresentation(offer, { rows: options.rows || ADVENTURE_EPISODES, state });
  if (!presentation) return '';
  const cleared = presentation.clearedAt != null;
  const accepted = presentation.accepted && !cleared;
  const place = presentation.sectorName && presentation.sectorName !== presentation.placeName
    ? `${presentation.placeName} · ${presentation.sectorName}` : presentation.placeName;
  const title = cleared
    ? `<span style="text-decoration:line-through">${escapeHtml(presentation.name)}</span>`
    : escapeHtml(presentation.name);
  return bindStationMarkup(
    `<div class="sx-dossier sx-dossier--episode${cleared ? ' is-cleared' : ''}" data-episode="${escapeHtml(presentation.id)}">` +
      `<p class="k-caps">Episode</p>` +
      `<h2 class="k-display k-t-title sx-dossier__title">${title}</h2>` +
      `<p class="k-sentence k-sentence--emph sx-episode__place">${escapeHtml(place)}</p>` +
      (presentation.rewardCr == null ? '' :
        `<div class="k-hero k-hero--hero sx-dossier__reward"><span class="k-hero__n">${num(presentation.rewardCr).toLocaleString('en-US')}</span><span class="k-hero__w">${cleared ? 'cr paid' : 'cr on completion'}</span></div>`) +
      `<ul class="k-rows sx-dossier__terms">` +
        termRow('Place', escapeHtml(place)) +
        (presentation.castLine ? termRow('Who is there', escapeHtml(presentation.castLine)) : '') +
        (presentation.answerLine ? termRow('What answers them', escapeHtml(presentation.answerLine)) : '') +
        (presentation.rewardItemName ? termRow('Item', escapeHtml(presentation.rewardItemName)) : '') +
        (presentation.salvageCr ? termRow('Rank capped', 'Includes ' + cr(presentation.salvageCr) + ' salvage instead of the part') : '') +
        (cleared
          ? termRow('Status', `<span style="text-decoration:line-through">Cleared</span>`, escapeHtml(episodeClearedLabel(presentation.clearedAt)))
          : accepted
            ? termRow('Status', 'Taken — in your log', `fly to the ring at ${escapeHtml(presentation.placeName)}`)
            : termRow('Status', 'Not yet taken', `take it, then fly to the ring at ${escapeHtml(presentation.placeName)}`)) +
      `</ul>` +
      (cleared
        ? ''
        : accepted
          ? `<p class="k-sentence">Taken. Your chart marks the ring at ${escapeHtml(presentation.placeName)} — fly into it to start the fight.</p>`
          : `<p class="k-sentence">Take it and your chart marks the ring at ${escapeHtml(presentation.placeName)} — the fight starts when you fly into it.</p>` +
            commitWordHtml({
              id: mid(offer) ?? presentation.id, ready: true, focus: !!options.focusAccept,
              readyLabel: 'Accept', blockedLabel: 'Not ready yet',
              aria: `Accept ${presentation.name} and put it in your log; the ring at ${presentation.placeName} is marked on your chart`,
              reason: '',
            })) +
    `</div>`
  );
}

/** A hyphenated code ("47-A") never breaks at its hyphen: the Yours card's narrow title column split the
 *  sample's name as "Bring back the 47-" / "A sample". The words stay byte-identical; a nowrap span holds
 *  the code on one line (station-contractsLayouts.js). Takes and returns escaped markup. */
function keepCodesWhole(html) {
  return String(html).replace(/\w+(?:-\w+)+/g, (code) => `<span class="sx-nobr">${code}</span>`);
}

/** One static row of the dossier's terms: label · value (· a fine note). */
function finalDispositionDossierHtml(mission, filing, options = {}) {
  const origin = options.origin || 'Ash Cache';
  const blocked = cleanText(options.blockedReason);
  const ready = !blocked;
  const focus = !!(options.focusAccept && ready);
  const title = cleanText(mission && mission.title) || `FINAL DISPOSITION — CHOICE ${filing.choiceId}`;
  const summary = missionDossierSummary(mission) || filing.confirmHint;
  const readiness = ready ? 'Eligibility verified · separate confirmation required' : blocked;
  return bindStationMarkup(
    `<div class="sx-dossier sx-dossier--filing${focus ? ' is-attention' : ''}">` +
      `<p class="k-caps">Final disposition</p>` +
      `<h2 class="k-display k-t-title sx-dossier__title">${escapeHtml(title)}</h2>` +
      `<p class="k-sentence k-sentence--emph">${escapeHtml(filing.issuerName)} · filing</p>` +
      `<div class="k-hero k-hero--hero k-hero--signal"><span class="k-hero__n">Choice ${escapeHtml(filing.choiceId)}</span><span class="k-hero__w">irreversible after confirmation</span></div>` +
      `<p class="k-sentence sx-dossier__summary">${escapeHtml(summary)}</p>` +
      `<p class="k-sentence" aria-label="Final disposition filing path">${escapeHtml(origin)} → review → confirm. Nothing files on selection; the confirmation is a separate prompt.</p>` +
      `<p class="k-sentence">${escapeHtml(filing.resolution)} The same world remains playable.</p>` +
      `<ul class="k-rows sx-dossier__terms">` +
        termRow('Issuer', escapeHtml(filing.issuerName)) +
        termRow('Confirmation', 'Separate prompt', 'nothing files on selection') +
        termRow('Continuity', escapeHtml(filing.continuityTitle), escapeHtml(filing.continuityObjective)) +
        termRow('Readiness', ready ? 'Ready to review' : 'Blocked', escapeHtml(readiness)) +
      `</ul>` +
      (ready ? '' : `<p class="k-sentence k-bad sx-dossier__gate">${escapeHtml(blocked)}</p>`) +
      commitWordHtml({
        id: mid(mission), ready, focus,
        readyLabel: 'Review Final Disposition', blockedLabel: 'Resolve Readiness',
        aria: `Review final disposition Choice ${filing.choiceId}; opens a separate irreversible confirmation`,
        reason: readiness,
      }) +
    `</div>`
  );
}

/**
 * The STANDING gauge's arc in each scales box: a shallow arc over the row's centre, bipolar
 * about the top (bearing 0). The loss half runs 0 to -half, the gain half 0 to +half; the labels
 * stand outside the arc's ends. composeDossier mounts the two arcGauge halves into the
 * `.orr-ct-standgauge` placeholder; the ticks, key and labels below are static string.
 */
// cy 106 (was 90) and a 96px box (was 84): the arc's crown stood 44px down, under the risk row's ROUTINE /
// SEVERE line (baseline 40) and its centre tick ran up through that line's baseline, so the gauge read as
// stray marks over the words. Now the risk row ends at 43 and the gauge begins at 55, and the STANDING words
// (baseline 86) sit under the arc's ends (71) instead of level with them.
const CT_STAND = { cx: 264, cy: 106, r: 46, half: 40, keyY: 86, labelY: 86, labelL: 232, labelR: 314, flatY: 50 };
const CT_STAND_COMPACT = { cx: 192, cy: 88, r: 40, half: 40, keyY: 63, labelY: 63, labelL: 158, labelR: 226, flatY: 40 };
/** The risk track's two end stops, the range a reading is placed against. */
const RISK_SCALE_ENDS = Object.freeze({ left: 'Routine', right: 'Severe' });

/**
 * The consequences as instruments of light (ORRERY §3.2: a quantity is an arc or a scale): RISK
 * as a banded track — a luminous band under a 1.5 core, the stretch from ROUTINE to the cursor
 * lit, a blade for a cursor — and STANDING as a library Arc Gauge, bipolar about a centre tick:
 * the failure half dim (the gauge's ghost tone), the success half lit, each half's head marking
 * the live end. Pure string; composeDossier mounts the gauge halves into the placeholder.
 */
export function consequenceScalesSvg(m, state, { compact = false } = {}) {
  // compact: a short screen draws the scales at 1:1 in a 400x70 box (no endpoint captions), so the labels never shrink
  const w = compact ? 400 : 520; const h = compact ? 70 : 96;
  const f = (n) => Math.round(n * 100) / 100;
  const r = Math.min(risk(m), 5);
  const high = r >= 3;
  const consequences = missionConsequenceSummary(m, state);
  const gain = Math.max(0, Number(consequences.repReward) || 0);
  const loss = Math.max(0, -(Number(consequences.repPenalty) || 0));
  let out = `<svg class="orr-svg" viewBox="0 0 ${w} ${h}" aria-hidden="true" focusable="false">`;
  // risk: a banded track with a lit stretch and a blade cursor
  const rx0 = compact ? 84 : 96; const rx1 = compact ? 300 : 336; const ry = compact ? 14 : 20;
  const rxc = rx0 + ((rx1 - rx0) * r) / 5;
  out += `<text class="orr-ct-scale__key" x="0" y="${ry + 4}">Risk</text>`;
  // the band and the blade take their colour from the sheet (station-contractsLayouts.js):
  // bone track under the lit stretch; the blade threat-red only at the high stops
  out += `<path class="orr-ct-scale__band" d="M ${rx0} ${ry} L ${rx1} ${ry}" fill="none" stroke-width="7" stroke-linecap="butt"/>`;
  out += `<path class="orr-ct-scale__fill${high ? ' is-high' : ''}" d="M ${rx0} ${ry} L ${f(rxc)} ${ry}" stroke-width="3.5" opacity=".6" stroke-linecap="butt"/>`;
  out += `<path class="orr-core orr-ct-scale__rule" d="M ${rx0} ${ry} L ${rx1} ${ry}" stroke-width="1.5"/>`;
  let ticks = '';
  for (let i = 0; i <= 5; i += 1) { const x = rx0 + ((rx1 - rx0) * i) / 5; ticks += `M ${f(x)} ${ry - 4} L ${f(x)} ${ry + 5} `; }
  out += `<path class="orr-core orr-ct-scale__tick" d="${ticks}" stroke-width="1"/>`;
  out += `<g class="orr-ct-scale__blade${high ? ' is-high' : ''}"><rect x="${f(rxc - 5)}" y="${ry - 11}" width="10" height="22" opacity=".16"/><rect x="${f(rxc - 2)}" y="${ry - 9}" width="4" height="18"/></g>`;
  // the reading rides above its own cursor tick, never in a column 150px away.
  // POLISH-2: at either end stop the reading IS that end's caption ("ROUTINE" directly above
  // "ROUTINE" read as a duplication glitch). The blade parked on the stop and the caption name it,
  // so the word is printed only where it adds a value the scale does not already say.
  const reading = String(RISK_LABEL[r] || '');
  const atLeftStop = !compact && Math.abs(rxc - rx0) < 0.5 && reading === RISK_SCALE_ENDS.left;
  const atRightStop = !compact && Math.abs(rxc - rx1) < 0.5 && reading === RISK_SCALE_ENDS.right;
  if (!atLeftStop && !atRightStop) out += `<text class="orr-ct-scale__word" x="${f(rxc)}" y="${ry - 12}" text-anchor="middle">${escapeHtml(reading)}</text>`;
  if (!compact) {
    out += `<text class="orr-ct-scale__end" x="${rx0}" y="${ry + 20}" text-anchor="start">${RISK_SCALE_ENDS.left}</text>`
      + `<text class="orr-ct-scale__end" x="${rx1}" y="${ry + 20}" text-anchor="end">${RISK_SCALE_ENDS.right}</text>`;
  }
  // standing: the gauge's skeleton — centre tick, end ticks, key and labels; the halves arrive as DOM
  const P = compact ? CT_STAND_COMPACT : CT_STAND;
  const [ccx0, ccy0] = polar(P.cx, P.cy, P.r - 5, 0);
  const [ccx1, ccy1] = polar(P.cx, P.cy, P.r + 5, 0);
  out += `<path class="orr-core orr-tick orr-tick--major" d="M ${f(ccx0)} ${f(ccy0)} L ${f(ccx1)} ${f(ccy1)}"/>`;
  for (const a of [-P.half, P.half]) {
    const [ix, iy] = polar(P.cx, P.cy, P.r - 4, a);
    const [ox, oy] = polar(P.cx, P.cy, P.r + 4, a);
    out += `<path class="orr-core orr-tick" d="M ${f(ix)} ${f(iy)} L ${f(ox)} ${f(oy)}"/>`;
  }
  out += `<g class="orr-ct-standgauge"></g>`;
  out += `<text class="orr-ct-scale__key" x="0" y="${P.keyY}">Standing</text>`;
  // the reading runs the way the gauge does: the loss outside the left end, the gain outside the right
  if (compact) {
    // a bare "−3 ⌒ +4" read as a code: the reading names both outcomes in one line right of the
    // arc (the left of the arc belongs to the STANDING key)
    const parts = [];
    if (gain > 0) parts.push(`<tspan class="orr-ct-scale__gain">+${gain}</tspan><tspan class="orr-ct-scale__end"> if done</tspan>`);
    if (loss > 0) parts.push(`${parts.length ? '<tspan class="orr-ct-scale__end"> · </tspan>' : ''}<tspan class="orr-ct-scale__lossword">−${loss}</tspan><tspan class="orr-ct-scale__end"> if failed</tspan>`);
    if (parts.length) out += `<text class="orr-ct-scale__word" x="${P.labelR}" y="${P.labelY}" text-anchor="start">${parts.join('')}</text>`;
    if (!loss && !gain) out += `<text class="orr-ct-scale__word" x="${P.cx}" y="${P.flatY}" text-anchor="middle">No change</text>`;
  } else {
    out += `<text class="orr-ct-scale__end" x="${P.labelL}" y="${P.labelY}" text-anchor="end">${loss > 0 ? `<tspan class="orr-ct-scale__lossword">−${loss}</tspan><tspan> on failure</tspan>` : 'On failure'}</text>`;
    out += `<text class="orr-ct-scale__end" x="${P.labelR}" y="${P.labelY}" text-anchor="start">${gain > 0 ? `<tspan class="orr-ct-scale__gain">+${gain}</tspan><tspan> on success</tspan>` : 'On success'}</text>`;
    if (!loss && !gain) out += `<text class="orr-ct-scale__word" x="${P.cx}" y="${P.flatY}" text-anchor="middle">No change</text>`;
  }
  out += `</svg>`;
  return out;
}

/** The risk in one sentence: the tier, then what finishing and failing do to the account. */
function riskSentence(m, consequences, facShort) {
  const r = Math.min(risk(m), 5);
  const pay = cr(reward(m));
  const repUp = consequences.repReward > 0 ? ` and +${consequences.repReward} ${facShort} standing` : '';
  const repDown = consequences.repPenalty < 0
    ? `${Math.abs(consequences.repPenalty)} ${facShort} standing` : '';
  const miss = consequences.collateral
    ? `you forfeit ${cr(consequences.collateral)}${repDown ? ` and ${repDown}` : ''}`
    : (repDown ? `you lose ${repDown}` : 'you lose nothing');
  // SF-112: the premium names its cause when the offer was priced on a real complication —
  // a customs weir on the lane, or the destination sector's thin patrol cover.
  const note = typeof m.riskNote === 'string' && m.riskNote ? ` — ${m.riskNote}` : '';
  return `${RISK_LABEL[r]} job${note}. Pays ${pay}${repUp}. If missed: ${miss}.`;
}

/** Seconds the contract allows, whether it is still a posted offer or its accepted instance. */
export function contractTimeLimitSeconds(m) {
  for (const key of ['duration_s', 'durationS']) {
    const value = Number(m && m[key]);
    if (Number.isFinite(value) && value > 0) return value;
  }
  const deadline = Number(m && (m.deadline_s != null ? m.deadline_s : m.deadlineS));
  const acceptedAt = Number(m && (m.acceptedAt_s != null ? m.acceptedAt_s : m.acceptedAtS));
  if (Number.isFinite(deadline) && Number.isFinite(acceptedAt) && deadline > acceptedAt) {
    return deadline - acceptedAt;
  }
  return null;
}

/** The dossier's player-facing Time row. */
export function contractTimeLabel(m) {
  if (m && m.timeLabel) return m.timeLabel;
  const seconds = contractTimeLimitSeconds(m);
  if (seconds == null) return 'Flexible';
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

/**
 * The briefing dossier for an ordinary contract — the markup the player reads before accepting.
 * Pure so the readiness it prints can be tested against the sim without a browser; `renderDossier`
 * is its only production caller. Final-disposition filings take `finalDispositionDossierHtml`
 * instead: the sim stages those through `ui:endgameChoose` and its separate irreversible
 * confirmation, deliberately ahead of mission accept preflight.
 */
export function missionDossierHtml(m, state, options = {}) {
  const origin = options.origin || 'This station';
  const focusAccept = !!options.focusAccept;
  const cargo = cargoRequirement(m);
  const cargoName = cargo ? ((CMDTY.get(cargo.commodityId) || {}).name || cargo.commodityId) : null;
  const jumps = m.jumps != null ? m.jumps : (m.routeJumps != null ? m.routeJumps : 0);
  const clauses = Array.isArray(m.clauses) ? m.clauses : [];
  const readiness = missionDossierReadiness(m, state);
  const ready = readiness.canAccept;
  const consequences = missionConsequenceSummary(m, state);
  const upfrontCr = missionUpfrontCost(m);
  const facShort = escapeHtml((FAC.get(m.factionId) || {}).short || 'faction');
  const authoredSummary = missionDossierSummary(m);
  const title = m.title || typeLabel(m.type, m);
  const routeScope = missionRouteScope(m, state);
  const routeText = routeScope && routeScope.text
    ? routeScope.text
    : (jumps > 0 ? `${counted(jumps, 'jump', 'jumps')}` : 'Route pending');
  // Restores the guidance the retired hub gave assistive tech: the verb must say what pressing it
  // does AND why it cannot be pressed, without depending on the visual readiness module.
  const liquidation = options.openingSell && openingHoldBlocker(readiness.blocker)
    ? openingSalvageLiquidation(state) : null;
  const liquidationOffered = !!(liquidation && liquidation.lots.length);
  const acceptAria = ready
    ? `Accept ${title} and bind its route. ${readiness.detail}.`
    : liquidationOffered
      ? `Sell opening salvage for ${liquidation.total.toLocaleString('en-US')} cr and accept ${title}.`
      : `Cannot accept ${title}. ${readiness.detail}.`;

  // INF-065: one mission (escort) briefed as a physical situation from its live target,
  // route, and known hazards, paired with a concrete approach — not another flavor paragraph.
  const briefing = missionBriefingDiagram(m, state, origin);
  return bindStationMarkup(contractDossierView({
    typeName: typeLabel(m.type, m),
    titleHtml: entitySpanHtml('contract:' + String(mid(m)), escapeHtml(title)),
    clientHtml: clientEntityHtml(m),
    reward: reward(m).toLocaleString('en-US'),
    summary: authoredSummary,
    routeHtml: `${originEntityHtml(state, origin)} → ${destEntityHtml(m)} · ${escapeHtml(routeText)}`,
    briefingHtml: briefingDiagramHtml(briefing),
    riskHtml: riskSentence(m, consequences, facShort),
    termsHtml: (cargoName ? termRow('Payload', cargoEntityHtml(cargo, cargoName), cargo.qty ? `${num(cargo.qty)} units` : '') : '')
      + termRow('Time', escapeHtml(contractTimeLabel(m)))
      // a forfeit is a loss: the one term that carries the threat channel's red tick
      // the collateral term always holds its line, so the commit key never moves between missions
      + (consequences.collateral ? termRow('Collateral', cr(consequences.collateral), 'on failure', { cls: 'sx-term--threat' }) : termRow('Collateral', 'None', '', { cls: 'sx-term--none' }))
      + (upfrontCr ? termRow('Upfront', cr(upfrontCr), 'to accept') : '')
      // plain words (R18): a follow-up is "another job after this one", a featured day is a bonus
      + (missionOffersFollowUp(m) ? termRow('Next', 'Another job follows this one') : '')
      + (m.featured ? termRow('Bonus', `Pays ×${m.featured.rewardMult}`, `+${m.featured.repBonus} standing`) : '')
      + book4MissionChips(m, state).map((chip) => termRow(chip.label || 'Note', escapeHtml(chip.text || ''))).join('')
      // a ready job needs no readiness line ("Route clear · Ship and account ready" read as a
      // checklist); a warning says what to check, and a blocker is named under the Accept key
      + (readiness.canAccept && readiness.warning ? termRow('Check', escapeHtml(readiness.detail)) : ''),
    readiness,
    clausesHtml: clauses.map((c) => `<li class="k-t-fine k-62"><span class="sx-tag"${clauseWhyAttr(c)}>${escapeHtml(c.label || c.id || 'clause')}</span></li>`).join(''),
    focusAccept,
    action: { id: mid(m), ready, focus: focusAccept && ready,
      readyLabel: 'Accept',
      blockedLabel: liquidationOffered
        ? `Sell salvage and take the job (+${liquidation.total.toLocaleString('en-US')} cr)`
        : 'Not ready yet',
      blockedActionable: liquidationOffered,
      aria: acceptAria, reason: readiness.detail },
  }));
}

/** A selection stays valid while it names either a posted offer or the job the player just took. */
export function contractSelectionIsLive(selectedId, postedOffers, activeMissions) {
  if (selectedId == null) return false;
  const id = String(selectedId);
  return (postedOffers || []).some((offer) => String(mid(offer)) === id)
    || (activeMissions || []).some((mission) => String(mid(mission)) === id
      || String(mission && mission.sourceOfferId || '') === id);
}

/** How far the sample waits from this berth, or '' when it is not placed. */
function openingJobRange(job, state) {
  const at = job?.params?.sampleBodyPos || job?.params?.samplePos;
  const ship = state?.entities?.get?.(state.playerId);
  if (!ship?.pos || !Number.isFinite(at?.x) || !Number.isFinite(at?.z)) return '';
  return formatDistance(Math.hypot(at.x - ship.pos.x, at.z - ship.pos.z));
}

/** The receipt a player sees after Accept: the same dossier seat, but no fresh Accept key. A job the
 *  pilot can leave for right now (`options.fly`) carries the key that goes there. */
export function acceptedMissionDossierHtml(m, state, options = {}) {
  const origin = options.origin || 'This station';
  const title = playerFacingContractTitle(m) || m.title || typeLabel(m.type, m);
  const objective = objectiveText(m) || 'Deliver the contract.';
  const time = contractTimeLabel(m);
  const range = options.fly ? openingJobRange(m, state) : '';
  return bindStationMarkup(
    `<div class="sx-dossier sx-dossier--taken">` +
      `<p class="k-caps">${options.fly ? 'Your job' : 'Job taken'}</p>` +
      `<h2 class="k-display k-t-title sx-dossier__title">${entitySpanHtml('contract:' + String(mid(m)), escapeHtml(title))}</h2>` +
      (options.fly ? '' : `<p class="k-sentence k-sentence--emph">${clientEntityHtml(m)}</p>`) +
      `<div class="k-hero k-hero--hero sx-dossier__reward"><span class="k-hero__n">${reward(m).toLocaleString('en-US')}</span><span class="k-hero__w">cr on completion</span></div>` +
      `<p class="k-sentence sx-dossier__summary">${escapeHtml(objective)}</p>` +
      (options.fly ? '' : `<p class="k-sentence">${escapeHtml(origin)} → ${destEntityHtml(m)} · route marked on your chart</p>`) +
      `<ul class="k-rows sx-dossier__terms">` +
        (options.fly
          ? (range ? termRow('Sample', escapeHtml(range), 'from this berth') : '')
          : termRow('Status', 'Active', 'already in your log')) +
        termRow(options.fly ? 'Bring it to' : 'Destination', destEntityHtml(m), options.fly ? '' : escapeHtml(destName(m))) +
        termRow('Time', escapeHtml(time)) +
      `</ul>` +
      (options.fly
        ? `<ul class="k-words k-words--row sx-dossier__foot"><li><button type="button" ${stationControlAttrs('fly-job')} class="k-word k-word--emph k-word--primary sx-ct-commit" data-fly="${escapeHtml(String(mid(m)))}"><span>Fly to the sample</span></button></li></ul>`
        : '') +
    `</div>`
  );
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/** The word under Accept: 'hold' when collateral is at risk, otherwise nothing. Accept is a press;
 *  only a job that can cost you money asks you to hold it (a stranger's first click on a safe job
 *  takes it). */
export function contractAcceptHoldNote(state, collateral) {
  return Number(collateral) > 0 ? 'hold' : '';
}

const PICK_STYLE_ID = 'sf-station-contracts-pick';

/**
 * The board's one lead row, and nothing else. A stranger reading the posted list sees a pile of
 * equal names, so the job the station actually recommends stands on a lit plate with the Hand's
 * amber bar on its leading edge, its title and pay at a larger emphasis, and its mark in amber at
 * full ink; every other offer keeps its place and its terms with its mark and pay held quieter.
 *
 * The station's sheets outbid each other by weight, not order (stationFlatLayouts.js owns the flat
 * grammar with eight :root and six #screens, and strips background-image and shadow from every
 * control), so this rule carries the same weight plus the classes it needs — the same device the
 * Bar's sheet uses — and never edits another screen's stylesheet.
 */
function ensureContractsPickStyle(doc = globalThis.document) {
  if (!doc || !doc.head || typeof doc.createElement !== 'function' || typeof doc.getElementById !== 'function') return;
  if (doc.getElementById(PICK_STYLE_ID)) return;
  const BONE = '236 230 216';
  const P = `html${':root'.repeat(8)} body ${'#screens'.repeat(6)} > .sx-berth.orr-station.orr-station .sx-ct`;
  const ROWS = `${P} .sx-ct__rows`;
  const PICK = '.sx-ct-row.is-pick';
  const OTHER = '.sx-ct-row:not(.is-pick)';
  ensureStyle(doc, PICK_STYLE_ID, `
${ROWS} .sx-ct-row--episode, ${P} .sx-dossier--episode .sx-ct-commit {
  min-height:44px !important;
}
/* ONE lead offer on the posted board: a raised plate, the Hand's amber on the leading edge, a
   taller row and larger type — so the list has one name to read before it has five. */
${ROWS} .sx-ct-row${PICK} {
  background-color:#1d1d21 !important;
  background-image:linear-gradient(90deg, #f2b950 0 3px, rgb(242 185 80 / 0) 3px) !important;
  outline:1px solid rgb(242 185 80 / .42) !important;
  outline-offset:-1px !important;
  border-radius:2px !important;
  border-bottom-color:transparent !important;
  padding-top:11px !important;
  padding-bottom:11px !important;
}
/* ...and it keeps that plate when it is the open row: the selection's own gold tint would
   otherwise be the only thing that distinguishes it, which is exactly the pile to avoid. */
${ROWS} .sx-ct-row${PICK}:is(.is-active, .is-selected, [aria-selected="true"]) {
  background-color:#241f16 !important;
  background-image:linear-gradient(90deg, #ffcf5c 0 3px, rgb(242 185 80 / 0) 3px) !important;
  outline:1px solid #f2b950 !important;
}
/* the plate's own outline must not swallow the keyboard ring: the lead row is the one a first
   dock opens on and focuses, so focus draws a brighter, wider ring outside the plate */
${ROWS} .sx-ct-row${PICK}:focus-visible {
  outline:2px solid #fff1cf !important;
  outline-offset:2px !important;
}
${ROWS} .sx-ct-row${PICK} .sx-ct-row__title {
  color:#fffaf0 !important;
  font-size:14.5px !important;
  font-weight:640 !important;
  line-height:1.28 !important;
}
${ROWS} .sx-ct-row${PICK} .sx-ct-row__badge {
  color:#f2b950 !important;
  font-size:12px !important;
  font-weight:750 !important;
  letter-spacing:.15em !important;
}
${ROWS} .sx-ct-row${PICK} .sx-ct-row__rew {
  color:#ffd98c !important;
  font-size:16px !important;
  font-weight:700 !important;
}
/* every other offer stays posted, quieter — but only on a board that HAS a lead row, so a board
   with nothing to recommend keeps painting exactly as it did */
${ROWS}:has(.sx-ct-row${PICK}) .sx-ct-row${OTHER} .sx-ct-row__badge { color:rgb(${BONE} / .56) !important; }
${ROWS}:has(.sx-ct-row${PICK}) .sx-ct-row${OTHER} .sx-ct-row__rew { color:rgb(${BONE} / .7) !important; }
${ROWS}:has(.sx-ct-row${PICK}) .sx-ct-row${OTHER} .sx-ct-row__title { color:rgb(${BONE} / .84) !important; }
${ROWS}:has(.sx-ct-row${PICK}) .sx-ct-row${OTHER}:is(:hover, :focus-visible) .sx-ct-row__title,
${ROWS}:has(.sx-ct-row${PICK}) .sx-ct-row${OTHER}:is(:hover, :focus-visible) .sx-ct-row__rew { color:rgb(248 244 234) !important; }
@media (forced-colors:active) {
  ${ROWS} .sx-ct-row${PICK} { outline:2px solid CanvasText !important; }
}
`);
}

export function createContractsScreen(ctx) {
  // this tab's layout home: the commit word rests in flow under its terms (never a pinned band
  // over them) and the consequence scales' paint lives in the sheet, not in svg attributes
  injectOrreryStationContracts();
  ensureContractsPickStyle();
  const el = document.createElement('div');
  el.className = 'k-panel sx-ct';
  el.innerHTML = contractsFrameHtml();
  const cinderglassContact = mountCinderglassJobContracts(ctx, el);
  const dispatchEl = el.querySelector('.sx-ct-dispatch__label');
  const postedHereEl = el.querySelector('.sx-ct__hang > .k-caps');
  let swarmHint = '';
  const standingEl = document.createElement('p');
  standingEl.className = 'k-sentence';
  standingEl.setAttribute('data-replay-standing-orders', '');
  dispatchEl.parentNode.appendChild(standingEl);
  const boardEl = el.querySelector('.sx-ct__board');
  const dossierEl = el.querySelector('.sx-ct__dossier');
  const activeEl = el.querySelector('.sx-ct__active');

  let selectedId = null;
  const acceptedThisVisit = new Set();
  const acceptedOfferById = new Map();
  const acceptedContractMatches = (job, id) => String(mid(job)) === String(id)
    || String(job && job.sourceOfferId || '') === String(id);
  const acceptedHere = (state) => [heldOpeningJob(state), ...[...acceptedThisVisit].map((id) => (
    activeJobs(state).find((job) => acceptedContractMatches(job, id)) || acceptedOfferById.get(id)
  ))].filter(Boolean);
  /** @type {null|{ focusMissionId?: string, kind?: string, reason?: string, title?: string, surface?: string }} */
  let attention = null;
  boardEl.setAttribute('role', 'tablist');
  // ORRERY (design/frontend/ORRERY.md §6 Contracts): the route as a beam on a mini orrery beside the
  // dossier, the dossier's words resolving on arrival, the reward rolling, and Accept held (a ring
  // fills) when collateral is at risk. The tab arrives once per show; a selection re-renders quietly.
  let routeInstrument = null;
  // The commit hold owns its own clock (the Industry FABRICATE pattern): pointer, keyboard and
  // the pad's A feed one rAF loop that fills the key's ring AND the route's combined hold path
  // together. hold = { frac, dir, source, ms, last, frame, done }.
  let hold = null;
  // P04 — a completed hold's 260 ms drain is a pending commit on the OFFER THAT WAS HELD, captured
  // by identity and stated terms at fire time. A repaint, a selection/context change or an offer
  // removal landing mid-drain retires it; a detached Accept node never falls through to whatever
  // the dossier happens to paint now.
  let pendingCommit = null;
  let acceptHoldMs = 180;
  /** True only while the shown offer puts collateral at risk: then Accept is held. Otherwise one
   *  press (click, Enter, Space, pad A) takes the job, and the ring plays through as its receipt. */
  let acceptNeedsHold = false;
  // No physical interaction has occurred yet. A negative finite sentinel would suppress
  // the first click during the first 1.5 seconds of the document's monotonic clock.
  let pointerAt = -Infinity;
  let keyAt = -Infinity;
  // the tether's hold painter, armed by layTether once the combined path is measured; the bench
  // reaches it as dossier.__ctHoldPath.set(p) for the deterministic 50%-hold still
  let paintHoldPath = null;
  let lastTetherG = null;
  let tetherTailArmed = false;
  let tetherTailTimer = 0;
  const standGauges = [];
  let arriving = false;
  const stopDecrypt = [];
  const raf = typeof globalThis.requestAnimationFrame === 'function' ? globalThis.requestAnimationFrame : null;

  function dressHangLabels() {
    ensureInteriorStyle();
    for (const cap of el.querySelectorAll('.sx-ct__hang > .k-caps')) paintLegend(cap, true);
    paintLegend(dispatchEl);
  }

  function dressBoard() {
    ensureInteriorStyle();
    if (boardEl.querySelector('.sf-state')) { dressState(boardEl); return; }
    for (const row of boardEl.querySelectorAll('.sx-ct-row')) {
      paintRow(row, row.classList.contains('is-active') || row.getAttribute('aria-selected') === 'true');
    }
  }

  function dressDossier() {
    ensureInteriorStyle();
    if (dossierEl.querySelector('.sf-state')) { dressState(dossierEl); return; }
    const dossier = dossierEl.querySelector('.sx-dossier') || dossierEl;
    paintPlate(dossier, 'sunk');
    paintLegend(dossier.querySelector('.k-caps'), true);
    paintMarking(dossier.querySelector('.sx-dossier__title, .k-t-title'));
    paintHero(dossier.querySelector('.k-hero__n'));
    paintLegend(dossier.querySelector('.k-hero__w'));
    for (const row of dossier.querySelectorAll('.k-row')) paintRow(row, false);
    pinKeyrack(dossier.querySelector('.sx-dossier__foot'));
    pinKeyrack(dossier.querySelector('.sx-dossier__clauses'));
    const accept = dossier.querySelector('.sx-ct-commit[data-accept], .sx-ct-commit[data-fly]');
    if (accept) paintKey(accept, 'primary');
    for (const tag of dossier.querySelectorAll('.sx-tag')) paintCap(tag);
    syncKeys(dossier);
  }

  function dressActive() {
    ensureInteriorStyle();
    for (const job of activeEl.querySelectorAll('.sx-job')) paintRow(job, job.classList.contains('is-tracked'));
    for (const btn of activeEl.querySelectorAll('[data-track]')) paintKey(btn, 'small');
    syncKeys(activeEl);
  }

  dressHangLabels();

  function offers(state) {
    const sid = state && state.ui && state.ui.dockedStationId;
    const boards = state && state.missions && state.missions.boards;
    const board = boards && sid && boards[sid];
    return (board && Array.isArray(board.slots) ? board.slots : []).filter(Boolean);
  }
  function activeJobs(state) {
    const a = state && state.missions && state.missions.active;
    return (Array.isArray(a) ? a : []).filter((m) => m && (m.status == null || m.status === 'active'));
  }

  function focusId() {
    return attention && attention.focusMissionId != null
      ? String(attention.focusMissionId)
      : (selectedId != null ? String(selectedId) : null);
  }

  // a short screen's ladder window ends on a row boundary: the dissolve runs in the gap between rows, never
  // through a live row. Measured after paint; a taller window keeps its CSS height.
  function fitLadderWindow() {
    try {
      if (typeof window === 'undefined' || window.innerHeight > 800) { boardEl.style.maxHeight = ''; return; }
      boardEl.style.maxHeight = '';
      // Layout boxes, not painted ones: the arrival rise slides each row up from below, and its
      // transform made a list that fits read as overflowing (scrollHeight, getBoundingClientRect),
      // so the last row was hidden behind MORE with the column half empty. A list that fits
      // keeps every row.
      const rows = [...boardEl.querySelectorAll('.sx-ct__rows .sx-ct-row, .sx-decision .sx-ct-row')];
      if (!rows.length) return;
      // A row's top inside the board's padding box, from offsetTop (which no transform moves).
      const layoutTop = (node) => {
        let y = 0;
        let n = node;
        while (n && n !== boardEl && !n.contains(boardEl)) { y += n.offsetTop; n = n.offsetParent; }
        if (!n || n === boardEl) return y;
        let a = 0;
        for (let m = boardEl; m && m !== n; m = m.offsetParent) a += m.offsetTop;
        return y - a - boardEl.clientTop;
      };
      const limit = boardEl.clientHeight;
      const last = rows[rows.length - 1];
      if (layoutTop(last) + last.offsetHeight <= limit + 1) return;
      let cut = 0;
      for (const row of rows) {
        const t = layoutTop(row);
        const b = t + row.offsetHeight;
        if (b <= limit - 2) cut = b;
        else { if (cut) boardEl.style.maxHeight = `${Math.round(Math.min(cut, t))}px`; return; }
      }
    } catch (_) { /* a headless host has no boxes to fit */ }
  }
  // The window is fitted to the column it stands in: a render while the door was still settling
  // (head and foot not yet at their final size) cut the list a row early for the whole visit.
  let hangFitObserver = null;
  let hangFitFrame = 0;
  {
    const hangEl = el.querySelector('.sx-ct__hang');
    if (hangEl && typeof ResizeObserver === 'function' && typeof requestAnimationFrame === 'function') {
      hangFitObserver = new ResizeObserver(() => {
        if (hangFitFrame) return;
        hangFitFrame = requestUiFrame(() => { hangFitFrame = 0; fitLadderWindow(); });
      });
      hangFitObserver.observe(hangEl);
    }
  }

  function renderBoard(state) {
    const list = sortBoardOffers(offers(state), state, focusId());
    const stationId = state && state.ui && state.ui.dockedStationId;
    const opening = heldOpeningJob(state);
    if ((list.length || opening) && !contractSelectionIsLive(selectedId, list, acceptedHere(state))) {
      // The board opens on the row it leads with (the same row the dock's attention names and the
      // badge marks), so the dossier beside it is the job to take and Accept is the one obvious press.
      selectedId = opening ? String(mid(opening)) : boardOpeningOfferId(list, state) || String(mid(list[0]));
    }
    if (postedHereEl) postedHereEl.textContent = boardPostedHereLabel(state);
    const dispatch = opening ? 'YOUR JOB' : missionBoardDispatchLabel(state, stationId, list.length);
    const standing = [replayStandingLines(state).join(' '), standingOrderProgressLines(state, stationId).join(' ')].filter(Boolean).join(' ');
    if (dispatchEl.textContent !== dispatch) dispatchEl.textContent = dispatch;
    const line = standing || (stationId === 'station_helios' && !opening ? swarmHint : '');
    standingEl.textContent = line;
    standingEl.hidden = !line;
    if (!list.length && !opening) {
      mountDataState(boardEl, 'empty', {
        code: 'BOARD_EMPTY',
        headline: 'The board is blank tonight.',
        fills: 'This berth can move everything it owns. Desks with freight they cannot shift post at busier stations — or wait a shift; boards answer to whoever gets desperate.',
        verb: {
          label: 'Open the Chart',
          onActivate: () => openGalaxyMap(ctx, { focus: MAP_FOCUS.SYSTEM, source: 'contracts-empty' }),
        },
      });
      dressBoard();
      return;
    }
    const recommended = boardRecommendedOfferId(list, state);
    // The board leads with ONE offer (the shared policy's ready pick, or the authored first-hour
    // delivery). It is the loud row: a lit plate, the mark in the Hand's amber, the pay at emphasis,
    // and the dossier beside it already open so Accept is the next press. Every other offer stays
    // posted, quieter, in its own place.
    const leadId = opening ? null : boardLeadOfferId(list, state);
    // ORRERY: the dispatch's choice hangs off the jobs it names, as flagged sub-rows on the same
    // ladder; only an option that names no posted job keeps its own section under the list.
    const decisions = presentSurfaceDecisions(state, stationId, 'contracts');
    const optionsByMission = new Map();
    const loose = [];
    for (const decision of decisions) {
      for (const option of decision.options) {
        const target = option.effect && option.effect.missionId != null ? String(option.effect.missionId) : null;
        const entry = { decision, option };
        if (target && list.some((m) => String(mid(m)) === target)) {
          if (!optionsByMission.has(target)) optionsByMission.set(target, []);
          optionsByMission.get(target).push(entry);
        } else loose.push(entry);
      }
    }
    // A sub-row that would only repeat its job's title carries the dispatch's flag instead, and the
    // tradeoff is its line; a loose option keeps its own label.
    // A sub-row is one tick line of facts (the first three of the tradeoff's clauses); the whole
    // tradeoff stays in the accessible name.
    const optionHtml = ({ decision, option }, sub, jobTitle = '') => {
      const repeats = sub && jobTitle && String(option.label || '').trim().toLowerCase() === String(jobTitle).trim().toLowerCase();
      // the row already shows the pay: the sub-line says only what dispatching changes
      const facts = sub ? String(option.tradeoff || '').split(' · ').filter((c) => !/^pays\b/i.test(c.trim())).slice(0, 3).join(' · ') : String(option.tradeoff || '');
      return (
        `<button type="button" ${stationControlAttrs('decision-option')} class="k-row sx-ct-row sx-decision__opt${sub ? ' sx-decision__opt--sub' : ''}" data-adventure-id="${escapeHtml(decision.id)}" data-adventure-option="${escapeHtml(option.id)}" aria-label="${escapeHtml(`${option.label}. ${option.tradeoff}`)}">` +
          `<span class="k-row__name">${repeats ? 'Dispatch this job' : escapeHtml(option.label)}</span>` +
          `<span class="k-row__sub">${escapeHtml(facts)}</span>` +
        `</button>`
      );
    };
    const decisionHtml = loose.length
      ? decisions.filter((d) => loose.some((e) => e.decision === d)).map((decision) => (
        `<section class="sx-decision">` +
          `<p class="k-sentence">${escapeHtml(decision.situation)}</p>` +
          loose.filter((e) => e.decision === decision).map((e) => optionHtml(e, false)).join('') +
        `</section>`
      )).join('')
      : '';
    // While the receipt shows, no posted row is selected; the first row keeps the board in the Tab order.
    const openingSelected = !!opening && String(mid(opening)) === selectedId;
    const anySelected = openingSelected || list.some((o) => String(mid(o)) === selectedId);
    const openingTitle = opening ? playerFacingContractTitle(opening) : '';
    boardEl.innerHTML = decisionHtml +
      `<ul class="k-rows sx-ct__rows">` +
      (opening
        ? `<li><button type="button" ${stationControlAttrs('mission-row')} class="sx-ct-row k-row is-pick${openingSelected ? ' is-active' : ''}" data-mid="${escapeHtml(String(mid(opening)))}" role="tab" aria-selected="${openingSelected}" tabindex="${openingSelected ? 0 : -1}"` +
            ` aria-label="${escapeHtml(`Your job. ${openingTitle}, ${reward(opening).toLocaleString('en-US')} cr`)}">` +
            `<span class="sx-ct-row__crest" aria-hidden="true">${crestHtml(opening.factionId)}</span>` +
            `<span class="k-row__name sx-ct-row__title">${missionTypeChipHtml(opening.type, { label: typeLabel(opening.type, opening) })}${escapeHtml(openingTitle)}</span>` +
            `<span class="k-row__num sx-ct-row__rew">${cr(reward(opening))}</span>` +
          `</button></li>`
        : '') +
      list.map((m, index) => {
        const id = String(mid(m));
        const selected = id === selectedId;
        const isLead = leadId != null && id === leadId;
        const rowClasses = ` k-row${selected ? ' is-active' : ''}${isLead ? ' is-pick' : ''}`;
        const needs = attention && String(attention.focusMissionId) === id && attention.surface === 'board'
          ? ' is-attention' : '';
        const r = risk(m);
        const filing = finalDispositionPresentation(m);
        const episode = filing ? null : episodeBoardPresentation(m, {
          rows: (ctx && ctx.episodeRows) || ADVENTURE_EPISODES, state,
        });
        const firstHour = opening ? null : firstHourBoardOfferPresentation(state, m);
        // The one recommended job needs only its word: its title already names where it goes (the
        // tag ran "RECOMMENDED → TETHYS TRADE HUB · TETH…" off the row). Choice rows keep theirs.
        const destTag = episode ? '' : (firstHour && firstHour.kind !== 'recommended' ? firstHourOfferDestinationTag(state, m) : '');
        // Authored first-hour provenance keeps the badge slot when it owns this offer; otherwise a
        // featured day's premium mark outranks the best-next pick. Never more than one, never a reorder.
        // An episode row owns its badge slot instead: EPISODE (or CLEARED) at its place name.
        const badge = episode
          ? `${episode.clearedAt != null ? 'CLEARED' : 'EPISODE'} · ${episode.placeName}`
          : (firstHour ? firstHour.label
            : opening ? '' : (recommendedBadge(recommended, id) || (m.featured ? 'FEATURED' : '')));
        const badgePrefix = badge ? `${badge}${destTag ? ' ' + destTag : ''} · ` : '';
        const rowAria = filing
          ? `${m.title || `Choice ${filing.choiceId}`}, final disposition from ${filing.issuerName}, separate irreversible confirmation required`
          : episode
            ? `${badgePrefix}${episode.name}, episode at ${episode.placeName}${episode.castLine ? `, ${episode.castLine}` : ''}${episode.answerLine ? `. ${episode.answerLine}` : ''}, ${episode.rewardCr == null ? 'Cleared' : cr(episode.rewardCr)}${episode.salvageCr ? ', including ' + cr(episode.salvageCr) + ' salvage' : ''}${episode.rewardItemName ? ` and ${episode.rewardItemName}` : ''}${episode.clearedAt != null ? `, ${episodeClearedLabel(episode.clearedAt)}` : ''}`
            : `${badgePrefix}${m.title || typeLabel(m.type, m)}, ${reward(m).toLocaleString('en-US')} cr, ${RISK_LABEL[Math.min(r, 5)]} job${missionOffersFollowUp(m) ? ', follow-up available on success' : ''}`;
        // FEATURED (and the other one-word marks) ride the type line in the row's own small
        // caps: "BOUNTY HUNT · FEATURED", not a heading above the list.
        const typeChip = missionTypeChipHtml(m.type, { label: episode ? 'Episode' : typeLabel(m.type, m) });
        const typeMark = badge
          ? `<span class="k-t-fine sx-ct-row__badge" aria-hidden="true"> · ${escapeHtml(badge)}${destTag ? ` <span class="sx-ct-row__dest">${escapeHtml(destTag)}</span>` : ''}</span>`
          : '';
        const typeLine = typeMark ? typeChip.replace(/<\/span>$/, `${typeMark}</span>`) : typeChip;
        return (
          `<li><button type="button" ${stationControlAttrs('mission-row')} class="sx-ct-row${rowClasses}${episode ? ' sx-ct-row--episode' : ''}${episode && episode.clearedAt != null ? ' is-cleared' : ''}${needs}" data-mid="${escapeHtml(id)}"${episode ? ` data-episode="${escapeHtml(episode.id)}"` : ''} role="tab" aria-selected="${selected}" tabindex="${selected || (!anySelected && index === 0) ? 0 : -1}"` +
            ` aria-label="${escapeHtml(rowAria)}${needs ? ', needs attention' : ''}">` +
            `<span class="sx-ct-row__crest" aria-hidden="true">${crestHtml(m.factionId)}</span>` +
            `<span class="k-row__name sx-ct-row__title"${episode && episode.clearedAt != null ? ' style="text-decoration:line-through"' : ''}>` +
              // DUST P5: the type chip leads the title (glyph is decorative; the type word is
              // real content, so the spoken row names its verb before its prose).
              `${typeLine}` +
              `${escapeHtml(episode ? episode.name : (m.title || typeLabel(m.type, m)))}` +
            `</span>` +
            (episode && episode.castLine
              ? `<span class="k-row__sub sx-ct-row__episode-sub">${escapeHtml(`${episode.castLine} · ${episode.placeName}`)}</span>`
              : '') +
            `<span class="k-row__num sx-ct-row__rew">${filing ? 'Review' : episode && episode.rewardCr == null ? 'Cleared' : cr(episode ? episode.rewardCr : reward(m))}</span>` +
          `</button>` +
          // A dispatch option that only names its own job is that job's Accept again: a second
          // row ("DISPATCH THIS JOB · risk 2 · Forge Foundry · 9 min") read as a stray line on
          // the list. Only an option that changes something beyond the job keeps a sub-row.
          (optionsByMission.get(id) || [])
            .filter(({ option }) => String(option.label || '').trim().toLowerCase() !== String(m.title || typeLabel(m.type, m)).trim().toLowerCase())
            .map((e) => optionHtml(e, true, m.title || typeLabel(m.type, m))).join('') +
          `</li>`
        );
      }).join('') +
      `</ul>`;
    dressBoard();
    syncScrollExtent(boardEl);
    fitLadderWindow();
    if (arriving && !reducedMotion()) {
      const rows = boardEl.querySelectorAll('.sx-ct-row');
      stagger(rows, { base: 60, step: 34 });
      for (const row of rows) row.classList.add('orr-rise');
    }
  }

  /** Two berths in the same sector are still different stops. Compare station ids, not labels. */
  function contractRoute(m, state) {
    const from = state.ui?.dockedStationId || ctx.station?.id;
    const to = m.destStationId || m.params?.destStationId;
    return {
      origin: sectorOfStation(from) || state.world?.currentSectorId || null,
      originName: STATION_DEF.get(from)?.name || ctx.station?.name || 'This station',
      dest: m.destSectorId || m.params?.destSectorId || sectorOfStation(to) || null,
      destName: destName(m),
      sameBerth: !!from && from === to,
    };
  }

  /** The ORRERY instruments on a rendered dossier: the route beam, the words that resolve, the
   *  rolling reward, the hold ring on Accept. Everything here is presentation over the markup the
   *  pure builder made; tests read that markup, not this. */
  // The route light: the hold IS the route. The orrery's beam (this station to the berth) carries the tab's
  // one ambient pulse, and the hold's progress lights a fill along that same beam while the key's own ring
  // fills. No line leaves the Accept key: the old tether ran a wire from the key across the glass into the
  // chart, which read as a leader line out of the button. The route reading (jumps, destination) is the
  // chart's own caption.
  let tetherSeq = 0;
  function layTether(dossier, routeHost, g) {
    try {
      const SVG_NS = 'http://www.w3.org/2000/svg';
      const mk = (name, cls) => {
        const node = document.createElementNS(SVG_NS, name);
        node.setAttribute('class', cls);
        return node;
      };
      let tether = dossier.querySelector(':scope > .sx-ct-tether');
      if (!tether) {
        tether = document.createElementNS(SVG_NS, 'svg');
        tether.setAttribute('class', 'sx-ct-tether');
        tether.setAttribute('aria-hidden', 'true');
        // the hold's light on the combined path: amber bloom under an amber core, pathLength 100 so the
        // hold fraction paints it, plus a head bead the clock seats with getPointAtLength each frame
        const holdBloom = mk('path', 'sx-ct-tether__holdbloom');
        holdBloom.setAttribute('fill', 'none');
        holdBloom.setAttribute('stroke-width', '10');
        holdBloom.setAttribute('stroke-linecap', 'round');
        holdBloom.setAttribute('stroke-linejoin', 'round');
        holdBloom.setAttribute('opacity', '.3');
        holdBloom.style.stroke = 'var(--dp-hand, #f2b950)';
        const holdCore = mk('path', 'sx-ct-tether__hold');
        holdCore.setAttribute('fill', 'none');
        holdCore.setAttribute('stroke-width', '2.5');
        holdCore.setAttribute('stroke-linecap', 'round');
        holdCore.setAttribute('stroke-linejoin', 'round');
        holdCore.style.stroke = 'var(--dp-hand, #f2b950)';
        tether.append(holdBloom, holdCore);
        const headBloom = mk('circle', 'sx-ct-tether__headbloom');
        headBloom.setAttribute('r', '8');
        headBloom.setAttribute('opacity', '.3');
        headBloom.style.fill = 'var(--dp-hand-hot, #ffd98c)';
        const head = mk('circle', 'sx-ct-tether__head');
        head.setAttribute('r', '3');
        head.style.fill = 'var(--dp-hand-hot, #ffd98c)';
        headBloom.style.display = 'none';
        head.style.display = 'none';
        tether.append(headBloom, head);
        // the pulse: one bead of ice on the beam — it rests at this station, runs to the berth, rests, and
        // goes again. The only moving light on the tab. (The orrery's own beam pulse is off on this tab.)
        const reduce = document.documentElement && document.documentElement.classList.contains('sf-reduce-motion');
        if (!reduce) {
          const id = `sx-ct-route-core-${++tetherSeq}`;
          holdCore.setAttribute('id', id);
          const pulse = document.createElementNS(SVG_NS, 'g');
          pulse.setAttribute('class', 'sx-ct-tether__pulse');
          for (const [r, cls] of [['6', 'sx-ct-tether__pulse-bloom'], ['2.2', 'sx-ct-tether__pulse-dot']]) {
            const c = document.createElementNS(SVG_NS, 'circle');
            c.setAttribute('r', r); c.setAttribute('class', cls);
            pulse.appendChild(c);
          }
          const motion = document.createElementNS(SVG_NS, 'animateMotion');
          for (const [k, v] of [['dur', '4.6s'], ['repeatCount', 'indefinite'], ['calcMode', 'spline'], ['keyPoints', '0;0;1;1'], ['keyTimes', '0;0.22;0.86;1'], ['keySplines', '0 0 1 1;0.45 0 0.2 1;0 0 1 1']]) motion.setAttribute(k, v);
          const mpath = document.createElementNS(SVG_NS, 'mpath');
          mpath.setAttribute('href', `#${id}`);
          motion.appendChild(mpath);
          pulse.appendChild(motion);
          tether.appendChild(pulse);
        }
        dossier.appendChild(tether);
      }
      const dr = dossier.getBoundingClientRect();
      const rr = routeHost.getBoundingClientRect();
      const hide = () => { tether.style.display = 'none'; };
      if (!(dr.width > 0) || !(rr.width > 0)) { hide(); return; }
      // at 1440p the station shell is zoomed: rects come back in zoomed px while the route orrery's points are
      // the element's own css px. The light's viewBox is the dossier's rect, so the points are scaled INTO it.
      let z = dossier.offsetWidth > 0 ? dr.width / dossier.offsetWidth : 1;
      if (!Number.isFinite(z) || z <= 0) z = 1;
      let zr = routeHost.offsetWidth > 0 ? rr.width / routeHost.offsetWidth : z;
      if (!Number.isFinite(zr) || zr <= 0) zr = z;
      const beam = Array.isArray(g.beam) ? g.beam : [];
      // a job at this berth has no beam: there is no route to light, the key's ring alone carries the hold
      if (beam.length < 2) { hide(); return; }
      // the light's own box is the frame: its viewBox is its rect, so a point lands where the chart drew it
      // (measured off the dossier's rect, the old line sat 16px below the key it left on a 1080 stage)
      tether.style.display = '';
      const tr = tether.getBoundingClientRect();
      if (!(tr.width > 0) || !(tr.height > 0)) { hide(); return; }
      lastTetherG = g;
      const at = (p) => `${(rr.left - tr.left + p.x * zr).toFixed(1)} ${(rr.top - tr.top + p.y * zr).toFixed(1)}`;
      const routeD = `M ${at(beam[0])} ${beam.slice(1).map((p) => `L ${at(p)}`).join(' ')}`;
      tether.setAttribute('viewBox', `0 0 ${tr.width.toFixed(1)} ${tr.height.toFixed(1)}`);
      const holdCore = tether.querySelector('.sx-ct-tether__hold');
      const holdBloom = tether.querySelector('.sx-ct-tether__holdbloom');
      const head = tether.querySelector('.sx-ct-tether__head');
      const headBloom = tether.querySelector('.sx-ct-tether__headbloom');
      for (const path of [holdCore, holdBloom]) {
        if (!path) continue;
        path.setAttribute('d', routeD);
        path.setAttribute('pathLength', '100');
        path.setAttribute('stroke-dasharray', '100');
        path.setAttribute('stroke-dashoffset', '100');
      }
      let runLen = 0;
      try { runLen = holdCore && holdCore.getTotalLength ? holdCore.getTotalLength() : 0; } catch (_) { /* a headless host has no lengths to measure */ }
      paintHoldPath = (p) => {
        const frac = Math.max(0, Math.min(1, p));
        const off = String(100 - frac * 100);
        if (holdCore) holdCore.setAttribute('stroke-dashoffset', off);
        if (holdBloom) holdBloom.setAttribute('stroke-dashoffset', off);
        const show = head && headBloom && frac > 0.001 && frac < 0.999 && runLen > 0;
        if (head) head.style.display = show ? '' : 'none';
        if (headBloom) headBloom.style.display = show ? '' : 'none';
        if (show) {
          try {
            const pt = holdCore.getPointAtLength(frac * runLen);
            head.setAttribute('cx', pt.x.toFixed(1)); head.setAttribute('cy', pt.y.toFixed(1));
            headBloom.setAttribute('cx', pt.x.toFixed(1)); headBloom.setAttribute('cy', pt.y.toFixed(1));
          } catch (_) { head.style.display = 'none'; headBloom.style.display = 'none'; }
        }
        return { p: frac, frac };
      };
      // the deterministic hold still: dossier.__ctHoldPath.set(0.5) seats the head halfway to the berth
      try { dossier.__ctHoldPath = { set: (p) => (paintHoldPath ? paintHoldPath(p) : null) }; } catch (_) { /* inert */ }
      if (hold && hold.frac > 0) paintHoldPath(hold.frac);
      tether.style.display = '';
      // the ladder's ticks: YOURS sits where the column puts it, right under the board (it was pushed down to
      // the old tether's line, which left a dead gap above it), and the tick series is phased from there
      try {
        const yours = document.querySelector('.sx-ct__yours');
        const firstJob = document.querySelector('.sx-job');
        const list = firstJob ? firstJob.parentElement : null;
        if (yours && list) {
          yours.style.removeProperty('margin-top');
          // the seam between the board and YOURS carries the rail, so the ladder stays one scale with a block gap
          const board = document.querySelector('.sx-ct__board');
          const seam = board ? Math.max(0, (yours.getBoundingClientRect().top - board.getBoundingClientRect().bottom) / z) : 0;
          yours.style.setProperty('--ct-seam', `${Math.round(seam)}px`);
          // ONE tick series for the whole ladder: every block, the seam and the section and row ticks are
          // phased from the ladder's first tick, so the pitch never breaks at a joint
          const hang = yours.parentElement;
          const kids = hang ? [...hang.children] : [];
          // on whole pixels: a box's background is painted from its snapped top, so the phase is taken between
          // rounded tops and every minor tick lands as one crisp row
          // phases in css px (rect px / z): the 8 px tick pitch is the sheet's own length
          const cssTop = (node) => node.getBoundingClientRect().top / z;
          const origin = Math.round(kids.length ? cssTop(kids[0]) : cssTop(yours));
          const phase = (y) => (((origin - Math.round(y)) % 8) + 8) % 8;
          const snap = (y) => origin + Math.round((y - origin) / 8) * 8;
          for (const kid of kids) kid.style.setProperty('--ct-tick-y', `${phase(cssTop(kid))}px`);
          const yrRect = yours.getBoundingClientRect();
          const yr = { top: yrRect.top / z, height: yrRect.height / z };
          yours.style.setProperty('--ct-seam-phase', `${phase(yr.top - seam)}px`);
          // YOURS's major tick on the series point nearest its label's centre (it replaces that minor tick)
          const padTop = parseFloat(getComputedStyle(yours).paddingTop) || 0;
          const labelMid = yr.top + padTop + (yr.height - padTop) / 2;
          yours.style.setProperty('--ct-yours-major', `${snap(labelMid) - Math.round(yr.top)}px`);
          // each tracked row's tick on the series point nearest its title's first line
          for (const job of list.querySelectorAll('.sx-job')) {
            const name = job.querySelector('.k-row__name') || job;
            const nrRect = name.getBoundingClientRect();
            const nr = { top: nrRect.top / z, height: nrRect.height / z };
            const lh = parseFloat(getComputedStyle(name).lineHeight) || nr.height;
            const mid = nr.top + Math.min(nr.height, lh) / 2;
            job.style.setProperty('--ct-row-y', `${snap(mid) - Math.round(cssTop(job))}px`);
          }
        }
      } catch (_) { /* cosmetic */ }
      // the dossier settles after the orrery's first layout (the scales land, the chart takes its height):
      // measure again on the next frames and redraw if anything moved; at most two extra passes per layout
      if (!g.__settled && typeof requestAnimationFrame === 'function') {
        const again = (n) => requestUiFrame(() => {
          const rr2 = routeHost.getBoundingClientRect(); const dr2 = dossier.getBoundingClientRect();
          const moved = Math.abs(rr2.top - rr.top) > 0.5 || Math.abs(rr2.left - rr.left) > 0.5 || Math.abs(rr2.height - rr.height) > 0.5 || Math.abs(dr2.top - dr.top) > 0.5 || Math.abs(dr2.left - dr.left) > 0.5 || Math.abs(dr2.width - dr.width) > 0.5;
          if (moved) layTether(dossier, routeHost, { ...g, __settled: n >= 2 });
          else if (n < 2) again(n + 1);
        });
        again(1);
      }
      // the tail: the reward counter and the resolving words keep nudging the reading for most of a second
      // after the settle passes run. One re-lay per dossier, after the arrival motion lands.
      if (!tetherTailArmed && typeof setTimeout === 'function') {
        tetherTailArmed = true;
        if (tetherTailTimer) clearTimeout(tetherTailTimer);
        tetherTailTimer = setTimeout(() => {
          tetherTailTimer = 0;
          try {
            if (dossier.isConnected && routeHost.isConnected && lastTetherG) layTether(dossier, routeHost, { ...lastTetherG, __settled: true });
          } catch (_) { /* cosmetic */ }
        }, 900);
      }
    } catch (_) { /* a headless host has no boxes to tether */ }
  }

  // `animate` belongs to a player's selection or the tab's arrival. A repaint that follows an
  // accept, a track or the driver's own refresh must paint the finished reading at once: leaving
  // the title typing from zero, the payout rolling from 0 and the route un-drawn made a real job
  // look hollow for half a second after Accept.
  function composeDossier(m, state, animate = false) {
    const dossier = dossierEl.querySelector('.sx-dossier');
    if (!dossier) return;
    for (const stop of stopDecrypt.splice(0)) stop();
    if (routeInstrument) { routeInstrument.dispose(); routeInstrument = null; }
    // A routine repaint may replace the button while the same offer is being held. Keep that
    // progress only while its identity, stated terms and current eligibility still match.
    const currentKey = acceptKey();
    const sameActiveHold = hold && !hold.done && currentKey
      && currentKey.getAttribute('data-accept') === hold.missionId
      && hold.terms != null && offerTermsKey(hold.missionId, state) === hold.terms;
    if (!sameActiveHold) endHold();
    for (const gauge of standGauges.splice(0)) { try { gauge.dispose(); } catch (_) { /* inert */ } }
    paintHoldPath = null;
    lastTetherG = null;
    tetherTailArmed = false;
    if (tetherTailTimer) { clearTimeout(tetherTailTimer); tetherTailTimer = 0; }
    // the route orrery beside the reading
    const routeHost = document.createElement('div');
    routeHost.className = 'orr-ct-route';
    routeHost.setAttribute('aria-hidden', 'true');
    dossier.appendChild(routeHost);
    // pulse:false: the tab's one ambient pulse rides the hold's path on the beam in layTether, not a
    // second loop. The chart prints its own route reading ("1 jump · to Tethys Junction") as its caption.
    routeInstrument = createRouteOrrery(routeHost, {
      pulse: false, instant: !animate,
      onLayout: (g) => layTether(dossier, routeHost, g),
    });
    routeInstrument.set(contractRoute(m, state));
    // the consequences as instruments: the risk on a banded track, the standing as a bipolar Arc
    // Gauge — the loss half dim like a ghost, the gain half lit. The sentence stays for the ear.
    const risky = dossier.querySelector('.sx-dossier__risk');
    if (risky) {
      const scales = document.createElement('div');
      scales.className = 'orr-ct-scales';
      scales.setAttribute('aria-hidden', 'true');
      const compact = typeof window !== 'undefined' && window.innerHeight > 0 && window.innerHeight <= 800;
      scales.innerHTML = consequenceScalesSvg(m, state, { compact });
      risky.insertAdjacentElement('afterend', scales);
      const slot = scales.querySelector('.orr-ct-standgauge');
      if (slot) {
        const cons = missionConsequenceSummary(m, state);
        const sLoss = Math.max(0, -(Number(cons.repPenalty) || 0));
        const sGain = Math.max(0, Number(cons.repReward) || 0);
        const P = compact ? CT_STAND_COMPACT : CT_STAND;
        try {
          const lossGauge = arcGauge({ cx: P.cx, cy: P.cy, r: P.r, from: 0, to: -P.half, width: 3, tone: 'hi', head: false });
          const gainGauge = arcGauge({ cx: P.cx, cy: P.cy, r: P.r, from: 0, to: P.half, width: 3, tone: 'phos', head: true });
          slot.append(lossGauge.el, gainGauge.el);
          lossGauge.set(sLoss / 10, { instant: true });
          gainGauge.set(sGain / 10, { instant: true });
          standGauges.push(lossGauge, gainGauge);
        } catch (_) { /* a headless host keeps the static skeleton */ }
      }
    }
    // the words resolve; the reward rolls — on selection, never on a repaint
    if (animate && !reducedMotion()) {
      const targets = [
        dossier.querySelector('.sx-dossier__title .sf-entity-link') || dossier.querySelector('.sx-dossier__title'),
        dossier.querySelector(':scope > .k-caps'),
        dossier.querySelector('.k-hero__w'),
        ...dossier.querySelectorAll('.sx-dossier__terms > li > .k-62'),
      ].filter(Boolean);
      targets.forEach((node, i) => {
        const text = node.textContent;
        if (!text) return;
        if (i === 0 && dossierTitleTextEffect(node) === 'typewriter') {
          stopDecrypt.push(typewriter(node, text, { cps: 82, delay: 40 }));
        } else {
          stopDecrypt.push(decrypt(node, text, { duration: 240, delay: 40 + i * 50 }));
        }
      });
    }
    const heroN = dossier.querySelector('.sx-dossier__reward .k-hero__n');
    if (heroN && !heroN.querySelector('.orr-counter__digit')) {
      const value = reward(m);
      const counter = createCounter(heroN);
      if (animate && raf && !reducedMotion()) { counter.set(0); raf(() => raf(() => counter.set(value))); }
      else counter.set(value);
    }
    // Accept is the tab's Lamp Key. Only an offer with collateral requires a physical 720 ms
    // hold. With no collateral, one activation plays a short 180 ms receipt automatically.
    // The ring and route light share the same identity-fenced commit.
    const accept = dossier.querySelector('.sx-ct-commit[data-accept]');
    const consequences = missionConsequenceSummary(m, state);
    acceptNeedsHold = consequences.collateral > 0;
    acceptHoldMs = acceptNeedsHold ? 720 : 180;
    const holdNote = contractAcceptHoldNote(state, consequences.collateral);
    if (accept && !accept.disabled) {
      const hint = acceptNeedsHold
        ? ` Hold to accept: ${cr(consequences.collateral)} collateral is at risk.`
        : '';
      accept.setAttribute('aria-label', `${accept.getAttribute('aria-label') || 'Accept'}${hint}`);
      if (!accept.querySelector('.dp-holdring')) {
        const ring = document.createElement('span');
        ring.className = 'dp-holdring';
        ring.setAttribute('aria-hidden', 'true');
        accept.appendChild(ring);
      }
      // the note names the gesture: a bare "hold" next to the route rail reads as a label, not an
      // instruction (the pinned contractAcceptHoldNote stays the yes/no signal; this is its wording)
      dressLampKey(accept, { hold: true, note: holdNote ? 'hold to accept' : '' });
    } else if (accept) {
      dressLampKey(accept);
    }
    const flyKey = dossier.querySelector('.sx-ct-commit[data-fly]');
    if (flyKey) dressLampKey(flyKey);
    // a short screen takes the smaller key
    if (accept && typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(max-height:800px)').matches) accept.classList.add('orr-lampkey--small');
  }

  const holdClock = () => (globalThis.performance && performance.now ? performance.now() : Date.now());
  const acceptKey = () => dossierEl.querySelector('.sx-ct-commit[data-accept]:not(:disabled)');
  // The same selected pad and binding that clicked the key must sustain it.
  const padHeld = () => ctx.gamepad?.actions?.accept?.held === true;
  /** One paint for the whole hold: the key's ring and the route's combined path move together. */
  function paintHold() {
    const key = acceptKey();
    const frac = hold ? hold.frac : 0;
    if (key) {
      const ring = key.querySelector('.dp-holdring');
      if (ring && ring.style) ring.style.setProperty('--sf-hold-p', String(frac));
      key.classList.toggle('is-holding', !!hold && hold.dir > 0 && !hold.done);
    }
    if (paintHoldPath) paintHoldPath(frac);
  }
  function endHold() {
    if (hold && hold.frame) cancelUiFrame(hold.frame);
    hold = null;
    paintHold();
  }
  /**
   * Retire a completed hold's pending commit (P04). Selection change, show-options, hide and
   * dispose call this directly; a dossier repaint does NOT — the commit validates the captured
   * offer identity and terms against live state and still lands on an unchanged repainted offer.
   */
  function cancelPendingCommit() {
    if (pendingCommit) pendingCommit.cancelled = true;
    pendingCommit = null;
  }
  /**
   * The terms the dossier stated for this offer, as one comparable string: the payout, the rep
   * outcomes, the collateral and upfront at risk, and the clause set. A board that no longer holds
   * the offer answers null — which never equals a captured non-null term set.
   */
  function offerTermsKey(missionId, state) {
    const offer = offers(state).find((row) => String(mid(row)) === String(missionId));
    if (!offer) return null;
    const cons = missionConsequenceSummary(offer, state) || {};
    const clauseIds = (Array.isArray(offer.clauses) ? offer.clauses : [])
      .map((clause) => clause && clause.id != null ? String(clause.id) : '')
      .filter(Boolean)
      .join('|');
    return JSON.stringify({
      reward: Number(cons.reward) || 0,
      repReward: Number(cons.repReward) || 0,
      repPenalty: Number(cons.repPenalty) || 0,
      collateral: Number(cons.collateral) || 0,
      upfront: missionUpfrontCost(offer),
      clauses: clauseIds,
    });
  }
  function stepHold() {
    if (!hold) return;
    hold.frame = 0;
    const t = holdClock();
    const dt = Math.max(0, t - hold.last);
    hold.last = t;
    if (hold.source === 'pad' && hold.generation !== ctx.gamepad?.holdGeneration) { endHold(); return; }
    if (hold.source === 'pad' && hold.dir > 0 && !padHeld()) hold.dir = -1;
    if (hold.dir > 0) {
      // Progress is elapsed monotonic press time; rAF only paints it. If frames stall while the
      // input remains down, the first later frame still sees the full hold duration.
      const elapsed = Math.max(0, t - hold.startedAt);
      hold.frac = Math.min(1, elapsed / hold.ms);
      if (elapsed >= hold.ms) { paintHold(); fireHold(hold.startedAt + hold.ms); return; }
    } else {
      // A released short hold falls back twice as fast; keep the spring frame-driven visually.
      hold.frac = Math.max(0, hold.frac - (dt / hold.ms) * 2);
    }
    // reduced motion shows the end state at once: no retract travel, the light simply goes out
    if (hold.frac <= 0 && hold.dir < 0) { endHold(); return; }
    paintHold();
    if (typeof requestAnimationFrame === 'function') hold.frame = requestUiFrame(stepHold);
  }
  function startHold(source) {
    const key = acceptKey();
    if (!key) return;
    const missionId = key.getAttribute('data-accept');
    const terms = offerTermsKey(missionId, ctx.state || {});
    if (terms == null) return;
    if (hold && (hold.missionId !== missionId || hold.terms !== terms)) endHold();
    if (hold && hold.done) return;
    if (hold?.source === 'pad' && hold.generation !== ctx.gamepad?.holdGeneration) endHold();
    if (!hold) {
      const startedAt = holdClock();
      hold = { frac: 0, dir: 1, source, ms: acceptHoldMs, last: startedAt,
        startedAt, frame: 0, done: false, missionId, terms };
    }
    else {
      const resumedAt = holdClock();
      hold.dir = 1;
      hold.source = source;
      // Preserve the visible spring position on a quick re-arm without counting the released gap.
      hold.startedAt = resumedAt - hold.frac * hold.ms;
      hold.last = resumedAt;
    }
    if (source === 'pad') hold.generation = ctx.gamepad.holdGeneration;
    if (!hold.frame && typeof requestAnimationFrame === 'function') { hold.last = holdClock(); hold.frame = requestUiFrame(stepHold); }
    else if (typeof requestAnimationFrame !== 'function') { hold.frac = 1; fireHold(); }
  }
  function releaseHold(source) {
    if (!hold || hold.done || hold.source === 'auto') return;
    if (source && hold.source !== source) return;
    // Capture/bubble listeners and document fallbacks can report the same release twice. Once
    // the first short release starts retracting, later events must not reuse the original press.
    if (hold.dir <= 0) return;
    const releasedAt = holdClock();
    const elapsed = Math.max(0, releasedAt - hold.startedAt);
    if (elapsed >= hold.ms) {
      hold.frac = 1;
      paintHold();
      fireHold(hold.startedAt + hold.ms);
      return;
    }
    if (reducedMotion()) { endHold(); return; }
    hold.dir = -1;
    hold.last = releasedAt;
    if (!hold.frame && typeof requestAnimationFrame === 'function') { hold.last = holdClock(); hold.frame = requestUiFrame(stepHold); }
  }
  function cancelHold() {
    if (hold && !hold.done) endHold();
  }
  function fireHold(completedAt = holdClock()) {
    if (!hold || hold.done) return;
    hold.done = true;
    const key = acceptKey();
    drainAndCommit(key, completedAt);
  }
  /**
   * The commit beat, in order: the berth flashes hot amber; the lit run retracts berth-to-key
   * into the tether's bead, which flares; the mission commits; and a pulse flies home from the
   * key to the new YOURS row's Track control. Reduced motion skips the travel and commits.
   */
  function drainAndCommit(key, completedAt) {
    const drainedHold = hold;
    const missionId = drainedHold?.missionId;
    // A delayed RAF may run after an offer or its terms changed without a repaint. Never
    // authorize the current key with a hold accumulated against a different contract.
    if (!key || key.getAttribute('data-accept') !== missionId || drainedHold.terms == null
        || offerTermsKey(missionId, ctx.state || {}) !== drainedHold.terms) {
      endHold();
      return;
    }
    const fromRect = typeof key.getBoundingClientRect === 'function' ? key.getBoundingClientRect() : null;
    // P04 — capture the held offer's identity and stated terms NOW. The retract runs ~260 ms of
    // live rAF while the board may repaint: the commit lands only on the offer that was held, and
    // only while that offer is still posted on the same terms.
    const token = pendingCommit = {
      missionId,
      terms: drainedHold.terms,
      cancelled: false,
    };
    if (routeInstrument && typeof routeInstrument.flashBerth === 'function') {
      try { routeInstrument.flashBerth(); } catch (_) { /* cosmetic */ }
    }
    const commit = () => {
      if (token.cancelled || pendingCommit !== token) return false;
      pendingCommit = null;
      const acc = key && key.isConnected ? key : acceptKey();
      if (key) key.classList.remove('is-holding');
      endHold();
      // Commit only the still-valid captured offer — never a detached-A fallback onto the
      // dossier's current B. The accept owner revalidates the intent on its side as usual; this
      // layer simply refuses to aim it at a contract the player did not hold.
      const stillValid = !!(missionId && token.terms != null && acc
        && acc.getAttribute('data-accept') === missionId
        && el.isConnected !== false
        && offerTermsKey(missionId, ctx.state || {}) === token.terms);
      if (!stillValid) return false;
      acceptMission(acc);
      if (fromRect && !reducedMotion()) later(() => flyHomeTrack(missionId, fromRect), 160);
      return true;
    };
    if (reducedMotion() || typeof requestAnimationFrame !== 'function'
      || holdClock() - completedAt >= 260) { commit(); return; }
    // the retract: the head travels the run backwards, berth to key, in about a quarter second
    const t0 = completedAt;
    const bead = dossierEl.querySelector('.sx-ct-tether__bead');
    const step = () => {
      // a retired drain lets the light die quietly — no commit, no further frames
      if (token.cancelled || pendingCommit !== token) return;
      const t = Math.min(1, (holdClock() - t0) / 260);
      if (hold && hold === drainedHold) { hold.frac = 1 - t; paintHold(); }
      if (t < 1) { requestUiFrame(step); return; }
      // the bead takes the light back: it swells as the run lands in it, then settles
      try {
        if (bead && bead.isConnected) {
          bead.setAttribute('r', '4.5');
          later(() => { if (bead.isConnected) bead.setAttribute('r', '2.5'); }, 280);
        }
      } catch (_) { /* cosmetic */ }
      commit();
    };
    requestUiFrame(step);
  }
  /** The last leg of the commit: a pulse from the key to the new YOURS row's Track control. */
  function flyHomeTrack(missionId, fromRect) {
    try {
      const target = activeEl.querySelector(`[data-active-mid="${missionId}"] .sx-job__track`)
        || el.querySelector(`[data-active-mid="${missionId}"] .sx-job__track`);
      if (!target || typeof target.getBoundingClientRect !== 'function') return;
      const tr = target.getBoundingClientRect();
      if (!(tr.width > 0) || !(fromRect.width > 0)) return;
      // fixed overlay, so viewport rects come back in the shell's zoomed px and must be carried
      // into css px before they are drawn
      const dr = dossierEl.getBoundingClientRect();
      const z = dossierEl.offsetWidth > 0 ? dr.width / dossierEl.offsetWidth : 1;
      const zz = Number.isFinite(z) && z > 0 ? z : 1;
      const x1 = (fromRect.left + fromRect.right) / 2 / zz;
      const y1 = (fromRect.top + fromRect.bottom) / 2 / zz;
      const x2 = (tr.left + tr.right) / 2 / zz;
      const y2 = (tr.top + tr.bottom) / 2 / zz;
      const SVG_NS = 'http://www.w3.org/2000/svg';
      const ov = document.createElementNS(SVG_NS, 'svg');
      ov.setAttribute('class', 'sx-ct-flyhome');
      ov.setAttribute('aria-hidden', 'true');
      ov.setAttribute('width', '100vw');
      ov.setAttribute('height', '100vh');
      ov.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:50;overflow:visible;';
      const ex = x2 + Math.abs(y1 - y2) * Math.sign(x1 - x2 || 1);
      const dd = `M ${x1.toFixed(1)} ${y1.toFixed(1)} H ${ex.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      const mk = (name, attrs) => {
        const n = document.createElementNS(SVG_NS, name);
        for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
        return n;
      };
      const id = `sx-ct-flyhome-${Date.now() % 100000}`;
      // the Hand's amber through the tokens, as the tether above paints it (no colour literals)
      const trail = mk('path', { d: dd, fill: 'none', 'stroke-width': '2', 'stroke-linejoin': 'round', opacity: '.8', id });
      trail.style.stroke = 'var(--dp-hand, #f2b950)';
      const dot = mk('circle', { r: '3' });
      dot.style.fill = 'var(--dp-hand-hot, #ffd98c)';
      const motion = mk('animateMotion', { dur: '.45s', repeatCount: '1', calcMode: 'spline', keyPoints: '0;1', keyTimes: '0;1', keySplines: '.4 0 .2 1' });
      motion.appendChild(mk('mpath', { href: `#${id}` }));
      dot.appendChild(motion);
      ov.append(trail, dot);
      el.appendChild(ov);
      const remove = () => ov.remove?.();
      later(remove, 650, remove);
    } catch (_) { /* cosmetic */ }
  }

  function renderDossier(state, animate = false) {
    const list = sortBoardOffers(offers(state), state, focusId());
    let m = list.find((x) => String(mid(x)) === selectedId);
    if (!m && selectedId != null) {
      const taken = acceptedHere(state).find((job) => acceptedContractMatches(job, selectedId));
      if (taken) {
        endHold();
        dossierEl.innerHTML = acceptedMissionDossierHtml(taken, state, {
          origin: (ctx.station && ctx.station.name) || 'This station',
          fly: taken === heldOpeningJob(state),
        });
        dressDossier();
        composeDossier(taken, state, false);
        return;
      }
    }
    if (!m) m = list[0];
    if (!m) {
      endHold();
      mountDataState(dossierEl, 'empty', {
        code: 'BRIEF_UNSELECTED',
        headline: 'Nothing under seal yet.',
        fills: 'The board only talks about what you point at. Pick a job to read its terms.',
        verb: {
          label: 'Open the Chart',
          onActivate: () => openGalaxyMap(ctx, { focus: MAP_FOCUS.SYSTEM, source: 'contracts-brief' }),
        },
      });
      dressDossier();
      return;
    }
    const focusAccept = attention && attention.kind === MISSION_ATTENTION_KIND.ACCEPT
      && String(attention.focusMissionId) === String(mid(m));
    const filing = finalDispositionPresentation(m);
    if (filing) {
      endHold();
      dossierEl.innerHTML = finalDispositionDossierHtml(m, filing, {
        origin: (ctx.station && ctx.station.name) || 'Ash Cache',
        focusAccept,
        blockedReason: m.requirementUnmet || m.lockedReason || null,
      });
      dressDossier();
      return;
    }
    const episodeHtml = episodeDossierHtml(m, state, {
      rows: (ctx && ctx.episodeRows) || ADVENTURE_EPISODES,
      focusAccept,
    });
    if (episodeHtml) {
      endHold();
      // The episode's Accept rides the same hold-and-commit path as a ticket's, read with the
      // ticket's own terms: no collateral is posted for an episode, so no hold is owed — and a
      // stale hold owed to the last ticket viewed must not survive into this dossier.
      const consequences = missionConsequenceSummary(m, state);
      acceptNeedsHold = consequences.collateral > 0;
      acceptHoldMs = acceptNeedsHold ? 720 : 180;
      dossierEl.innerHTML = episodeHtml;
      dressDossier();
      const accept = dossierEl.querySelector('.sx-ct-commit[data-accept]:not(:disabled)');
      if (accept && !accept.querySelector('.dp-holdring')) {
        const ring = document.createElement('span');
        ring.className = 'dp-holdring';
        ring.setAttribute('aria-hidden', 'true');
        accept.appendChild(ring);
      }
      return;
    }
    const recommended = boardRecommendedOfferId(list, state);
    dossierEl.innerHTML = missionDossierHtml(m, state, {
      origin: (ctx.station && ctx.station.name) || 'This station',
      focusAccept,
      openingSell: !!(recommended && String(recommended.missionId) === String(mid(m))),
    });
    dressDossier();
    composeDossier(m, state, animate);
  }

  function renderActive(state) {
    // The board is already leading with the opening's job, so this column does not say it twice.
    const opening = heldOpeningJob(state);
    const jobs = sortFocusFirst(activeJobs(state), focusId()).filter((job) => job !== opening);
    const heading = el.querySelector('.sx-ct__yours');
    if (heading) heading.style.setProperty('display', !jobs.length && opening ? 'none' : '', 'important');
    if (!jobs.length && opening) { activeEl.innerHTML = ''; return; }
    const trackedId = state && state.ui && state.ui.trackedMissionId;
    const sid = state && state.ui && state.ui.dockedStationId;
    activeEl.innerHTML = jobs.length
      ? `<ul class="k-rows sx-ct__jobs">` + jobs.map((m) => {
          const id = String(mid(m));
          const tracked = trackedId != null && String(trackedId) === id;
          const needs = attention && String(attention.focusMissionId) === id
            && (attention.surface === 'active' || attention.kind === MISSION_ATTENTION_KIND.TURN_IN || attention.kind === MISSION_ATTENTION_KIND.PICKUP);
          const atDest = sid && m.destStationId === sid;
          const status = needs && attention.kind === MISSION_ATTENTION_KIND.TURN_IN
            ? 'Ready at this berth'
            : (needs && attention.kind === MISSION_ATTENTION_KIND.PICKUP
              ? 'Starts here'
              : (atDest ? 'Destination berth' : destName(m)));
          // INF-058: the station row carries the same objective wording as the HUD, log and map —
          // the next concrete action with its live progress, not a title and a berth alone.
          const sub = [String(objectiveText(m) || '').replace(/\.\s*$/, ''), status].filter(Boolean).join(' · ');
          return (
            `<li class="k-row k-row--static sx-job${tracked ? ' is-tracked' : ''}${needs ? ' is-attention' : ''}" data-active-mid="${escapeHtml(id)}">` +
              `<span class="k-row__name sx-job__title">${missionTypeGlyphSvg(m.type)}${keepCodesWhole(escapeHtml(playerFacingContractTitle(m) || typeLabel(m.type, m)))}</span>` +
              `<span class="k-row__sub sx-job__meta${needs ? ' k-signal' : ''}">${keepCodesWhole(escapeHtml(sub))}</span>` +
              `<button type="button" ${stationControlAttrs('track')} class="k-word k-word--fine sx-job__track" data-track="${escapeHtml(id)}" aria-pressed="${tracked}">${tracked ? 'Tracked' : 'Track'}</button>` +
            `</li>`
          );
        }).join('') + `</ul>`
      : (() => {
          // inf-closed-file-board: an empty Yours column still names the last file you lost —
          // why it closed, what it cost, and where the next try is — instead of reading as if
          // nothing had happened. Pure read over missions' own receipts; null keeps the old line.
          const closed = closedFileRead(state, sid || (ctx && ctx.station && ctx.station.id));
          if (!closed) {
            return `<p class="k-sentence sx-ct__none">No active missions. Accept a job from the board to begin.</p>`;
          }
          return `<div class="sx-ct__closed" data-closed-file="${escapeHtml(closed.missionId)}">`
            + `<p class="k-sentence sx-ct__none">Your last file closed: ${escapeHtml(closed.title)} — ${escapeHtml(closed.cause)}</p>`
            + `<p class="k-sentence sx-ct__none">${escapeHtml(closed.cost)}</p>`
            + (closed.next ? `<p class="k-sentence sx-ct__none">${escapeHtml(closed.next)}</p>` : '')
            + `</div>`;
        })();
    dressActive();
  }

  const FOCUS_KEYS = ['data-accept', 'data-fly', 'data-track', 'data-adventure-option', 'data-mid', 'data-entity', 'data-why'];
  // Where the highlight goes when its control is gone. A taken job leads on to its own Fly or Track
  // key, never to the next offer's Accept; everything else falls back to the selected job.
  function focusAfterRedraw(at, neighbour) {
    if (at.hasAttribute('data-track') && neighbour) return neighbour;
    const pressed = at.getAttribute('data-accept') || at.getAttribute('data-fly');
    // a job in hand can carry an id of its own, not its offer's
    const job = pressed && activeJobs(ctx.state).find((row) => acceptedContractMatches(row, pressed));
    const next = job && [...el.querySelectorAll('[data-fly], [data-track]')]
      .find((key) => (key.getAttribute('data-fly') || key.getAttribute('data-track')) === String(mid(job)));
    return next || boardEl.querySelector('[data-mid][aria-selected="true"]') || boardEl.querySelector('[data-mid]');
  }
  const keepingFocus = (render, origin) => renderKeepingFocus(el, render,
    { keys: FOCUS_KEYS, fallback: focusAfterRedraw, origin });

  function renderAll(state, { animate = false, origin = null } = {}) {
    keepingFocus(() => {
      cinderglassContact.frame(state);
      renderBoard(state);
      renderDossier(state, animate);
      renderActive(state);
      // The ladder window is measured again once YOURS has its rows: measured before them, a short
      // screen cut the posted list a row early and left the column's foot empty under MORE.
      fitLadderWindow();
    }, origin);
  }

  function applyShowOptions(options = {}) {
    if (options.attention) attention = options.attention;
    else if (options.missionId != null) {
      attention = {
        focusMissionId: String(options.missionId),
        kind: options.focusSurface === 'board' ? 'accept' : 'active',
        reason: options.reason || 'Focused mission',
        title: options.title || 'Mission',
        surface: options.focusSurface || 'board',
      };
    }
    if (options.missionId != null) selectedId = String(options.missionId);
    else if (attention && attention.focusMissionId != null) selectedId = String(attention.focusMissionId);
    // a show/refresh that retargets the dossier is a context change: a drain armed on the old
    // selection is retired, not aimed at the new one (P04)
    if (pendingCommit && String(pendingCommit.missionId) !== String(selectedId)) cancelPendingCommit();
  }

  function select(id, focus) {
    if (id == null) return;
    if (hold && !hold.done) endHold();
    // a selection change is a context change — a completed hold's drain must not commit under it
    cancelPendingCommit();
    selectedId = String(id);
    const state = ctx.state || {};
    keepingFocus(() => { renderBoard(state); renderDossier(state, true); });
    if (focus) {
      const row = boardEl.querySelector(`[data-mid="${selectedId}"]`);
      if (row && typeof row.focus === 'function') row.focus();
    }
    if (ctx.bus) ctx.bus.emit('audio:cue', { id: 'ui_tab' });
  }

  boardEl.addEventListener('click', async (ev) => {
    const adventure = ev.target.closest('[data-adventure-option]');
    if (adventure) {
      const state = ctx.state || {};
      const stamp = visit;
      const chosen = await chooseAdventureDecision(state, adventure.getAttribute('data-adventure-id'), adventure.getAttribute('data-adventure-option'), {
        bus: ctx.bus,
      });
      if (!visitIsLive(stamp)) return;
      renderAll(ctx.state || state);
      if (ctx.bus) ctx.bus.emit('audio:cue', { id: chosen && chosen.ok ? 'ui_accept' : 'ui_deny' });
      return;
    }
    const btn = ev.target.closest('[data-mid]');
    if (!btn) return;
    select(btn.getAttribute('data-mid'), false);
  });

  // Arrow keys walk the posted jobs (a tablist: roving tabindex, selection follows focus).
  boardEl.addEventListener('keydown', (ev) => {
    const rows = [...boardEl.querySelectorAll('[data-mid]')];
    const cur = rows.indexOf(ev.target.closest('[data-mid]'));
    if (cur < 0 || !rows.length) return;
    let next = -1;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') next = (cur + 1) % rows.length;
    else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') next = (cur - 1 + rows.length) % rows.length;
    else if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = rows.length - 1;
    else return;
    ev.preventDefault();
    select(rows[next].getAttribute('data-mid'), true);
  });

  // Only the visible visit may paint. A pending mission request still belongs to
  // the simulation and must not be sent twice if the player reopens this board.
  let visit = 0;
  let visible = false;
  const visitTimers = new Map();
  const acceptsInFlight = new Set();
  const visitIsLive = stamp => visible && stamp === visit;
  function later(fn, ms, cancel) {
    if (!visible) { cancel?.(); return; }
    const id = setTimeout(() => {
      visitTimers.delete(id);
      fn();
    }, ms);
    visitTimers.set(id, cancel);
  }
  function endVisit() {
    visible = false;
    visit++;
    for (const [id, cancel] of visitTimers) {
      clearTimeout(id);
      cancel?.();
    }
    visitTimers.clear();
  }

  async function waitForHoldClear(offer, timeoutMs, stamp) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (!visitIsLive(stamp)) return false;
      const now = missionDossierReadiness(offer, ctx.state || {});
      if (!now || !openingHoldBlocker(now.blocker)) return true;
      await new Promise(resolve => later(resolve, SALE_SETTLE_POLL_MS, resolve));
    }
    return false;
  }

  async function acceptMission(acc) {
    if (!visible || !acc || acc.disabled) return;
    const missionId = acc.getAttribute('data-accept');
    // A return to the board while the first accept is still on the lane repaints a live key;
    // a second press must not send a second intent for the same contract.
    if (acceptsInFlight.has(String(missionId))) return;
    // Disabling the key drops its focus. Let it go now and hand it back with the answer, so a repaint
    // that lands in between cannot settle the highlight before the job is known to be taken.
    const origin = document.activeElement === acc ? acc : null;
    origin?.blur?.();
    acc.disabled = true;
    acceptsInFlight.add(String(missionId));
    try { await acceptMissionInVisit(missionId, visit, origin); }
    finally { acceptsInFlight.delete(String(missionId)); }
  }

  async function acceptMissionInVisit(missionId, stamp, origin = null) {
    const state = ctx.state || {};
    const stationId = state.ui && state.ui.dockedStationId;
    const offer = offers(state).find((row) => String(mid(row)) === String(missionId));
    const readiness = offer ? missionDossierReadiness(offer, state) : null;
    const recommended = offer ? boardRecommendedOfferId(offers(state), state) : null;
    if (offer && readiness && openingHoldBlocker(readiness.blocker)
      && recommended && String(recommended.missionId) === String(missionId)) {
      const sale = openingSalvageLiquidation(state);
      if (sale.lots.length && ctx.bus) {
        for (const lot of sale.lots) {
          ctx.bus.emit('ui:sell', { commodityId: lot.commodityId, qty: lot.qty, requireFullQuantity: true });
        }
        // The sale is settled by the sim and reaches this mirror a reply later; a fixed wait raced
        // it on a busy machine and the accept then refused on hold space. Accept once the hold
        // blocker is gone (or give the ordinary accept its own answer after two seconds).
        await waitForHoldClear(offer, SALE_SETTLE_TIMEOUT_MS, stamp);
        // the player left during the sale settle: the sale stands, the accept was never sent
        if (!visitIsLive(stamp)) return;
      }
    }
    const shown = presentSurfaceDecisions(state, stationId, 'contracts');
    const match = shown.find((decision) => decision.options.some((option) => (
      option.effect && option.effect.missionId === missionId
    )));
    let accepted = false;
    if (match && ctx.bus) {
      const option = match.options.find((row) => row.effect && row.effect.missionId === missionId);
      const chosen = await chooseAdventureDecision(state, match.id, option.id, { bus: ctx.bus });
      accepted = !!(chosen && chosen.ok);
    } else if (ctx.bus) {
      const res = await acceptMissionOnLane(ctx.bus, missionId);
      accepted = !!(res && res.ok);
    }
    // The verdict outlived the visit: the contract (if taken) is the sim's and shows in YOURS on
    // the next open; this visit's receipt, cue and repaint belong to a board that is gone.
    if (!visitIsLive(stamp)) return;
    if (ctx.bus) ctx.bus.emit('audio:cue', { id: accepted ? 'ui_accept' : 'ui_deny' });
    if (accepted) {
      acceptedThisVisit.add(String(missionId));
      if (offer) acceptedOfferById.set(String(missionId), offer);
    }
    later(() => renderAll(ctx.state || state, { origin }), 60);
  }

  // A collateral-bearing Accept is held: pointer down arms, up / cancel / leave lets go; keyboard
  // Enter/Space arms on keydown and lets go on keyup. The click that follows a pointer or key hold
  // belongs to that hold; the pad's A (a synthetic click) arms a hold that lasts while A stays down;
  // a bare activation with nothing held (assistive tech) runs the hold through on its own.
  const onAccept = (ev) => (ev.target && ev.target.closest ? ev.target.closest('.sx-ct-commit[data-accept]:not(:disabled)') : null);
  el.addEventListener('pointerdown', (ev) => {
    if (onAccept(ev) && ev.button === 0 && acceptNeedsHold) { pointerAt = holdClock(); startHold('pointer'); }
  });
  el.addEventListener('pointerup', (ev) => {
    if ((onAccept(ev) && acceptNeedsHold) || hold?.source === 'pointer') { pointerAt = holdClock(); releaseHold('pointer'); }
  }, true);
  for (const type of ['pointercancel', 'pointerleave']) {
    el.addEventListener(type, (ev) => {
      if (type === 'pointerleave') {
        const accept = onAccept(ev);
        if (accept && ev.relatedTarget
          && (accept === ev.relatedTarget || accept.contains?.(ev.relatedTarget))) return;
      }
      if ((onAccept(ev) && acceptNeedsHold) || hold?.source === 'pointer') { pointerAt = holdClock(); cancelHold(); }
    }, true);
  }
  el.addEventListener('keydown', (ev) => {
    if (!onAccept(ev) || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    // A risk-free Accept leaves the key to the button too, so Enter and Space also click it (a held,
    // collateral Accept is the only press that must not click).
    if (acceptNeedsHold) ev.preventDefault();
    keyAt = holdClock();
    // nothing at risk: the press is the accept (the ring plays through on its own)
    if (!ev.repeat) startHold(acceptNeedsHold ? 'key' : 'auto');
  });
  el.addEventListener('keyup', (ev) => {
    if (!onAccept(ev) || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    if (acceptNeedsHold) ev.preventDefault();
    keyAt = holdClock();
    releaseHold('key');
  });

  // A repaint detaches the pressed key, so its release can land on the document instead. Keep
  // releases authoritative even after focus/pointer ownership leaves the old DOM node.
  const releaseTarget = el.ownerDocument || globalThis.document;
  const onPointerReleased = () => {
    if (hold?.source !== 'pointer') return;
    pointerAt = holdClock(); releaseHold('pointer');
  };
  const onPointerCancelled = () => {
    if (hold?.source !== 'pointer') return;
    pointerAt = holdClock(); cancelHold();
  };
  const onKeyReleased = (ev) => {
    if (hold?.source !== 'key' || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    keyAt = holdClock(); releaseHold('key');
  };
  const cancelInteraction = () => { cancelPendingCommit(); cancelHold(); };
  const onEscape = (ev) => { if (ev.key === 'Escape') cancelInteraction(); };
  const onHidden = () => { if (document.visibilityState === 'hidden') cancelInteraction(); };
  releaseTarget?.addEventListener?.('pointerup', onPointerReleased, true);
  releaseTarget?.addEventListener?.('pointercancel', onPointerCancelled, true);
  releaseTarget?.addEventListener?.('keyup', onKeyReleased, true);
  releaseTarget?.addEventListener?.('keydown', onEscape, true);
  releaseTarget?.addEventListener?.('visibilitychange', onHidden, true);
  const lifecycleTarget = globalThis.window;
  const onWindowBlur = (ev) => {
    // Window capture also sees bubbling blur events from focused descendants. Those are normal
    // during pointer interaction (for example, when focus moves to the held control).
    if (ev?.target !== lifecycleTarget) return;
    cancelInteraction();
  };
  const onAcceptFocusOut = (ev) => {
    if (hold?.source === 'key' && onAccept(ev)) cancelInteraction();
  };
  el.addEventListener('focusout', onAcceptFocusOut, true);
  lifecycleTarget?.addEventListener?.('blur', onWindowBlur, true);
  lifecycleTarget?.addEventListener?.('pagehide', cancelInteraction, true);

  el.addEventListener('click', (ev) => {
    const acc = ev.target.closest('[data-accept]');
    if (acc && !acc.disabled) {
      // a held Accept fires from its ring, never from the tap that started the hold
      const t = holdClock();
      if (t - pointerAt < 1500 || t - keyAt < 1500) return;
      startHold(acceptNeedsHold && padHeld() ? 'pad' : 'auto');
      return;
    }
    const fly = ev.target.closest('[data-fly]');
    if (fly) {
      ctx.bus?.emit('ui:trackMission', { missionId: fly.getAttribute('data-fly'), flyOnUndock: true });
      // The press is the answer: a full hold does not stop a pilot who asked to go.
      ctx.bus?.emit('dock:undocked', { intent: 'explicit', source: 'job-board', held: true });
      return;
    }
    const trk = ev.target.closest('[data-track]');
    if (trk) {
      const id = trk.getAttribute('data-track');
      if (ctx.bus) { ctx.bus.emit('ui:trackMission', { missionId: id }); ctx.bus.emit('audio:cue', { id: 'ui_accept' }); }
      later(() => renderAll(ctx.state || {}), 60);
    }
  });

  const onMissionChanged = () => { if (visible) renderAll(ctx.state || {}); };
  if (ctx.bus && ctx.bus.on) ctx.bus.on('mission:updated', onMissionChanged);

  return {
    el,
    onShow(c) {
      visible = true;
      const next = c || ctx;
      applyShowOptions(next || {});
      if (next.state?.ui?.dockedStationId === 'station_helios') {
        swarmHint = otherDoorHint('adventure', loadCrucibleMeta().records?.lifetime?.bestBuild);
      }
      arriving = true;
      renderAll(next.state || {}, { animate: true });
      arriving = false;
    },
    refresh(c) {
      const next = c || ctx;
      if (next && (next.attention || next.missionId != null)) applyShowOptions(next);
      renderAll((next && next.state) || ctx.state || {});
    },
    onHide() {
      // leaving view is a context change — a drain in flight never commits behind the player's
      // back (P04); an unfinished hold retracts exactly as it always has.
      cancelPendingCommit();
      endHold();
      endVisit();
      // The receipt belongs to this visit only: the next time the board opens, it opens on a posted job.
      acceptedThisVisit.clear();
      acceptedOfferById.clear();
    },
    dispose() {
      endVisit();
      cinderglassContact.destroy();
      if (ctx.bus && ctx.bus.off) ctx.bus.off('mission:updated', onMissionChanged);
      releaseTarget?.removeEventListener?.('pointerup', onPointerReleased, true);
      releaseTarget?.removeEventListener?.('pointercancel', onPointerCancelled, true);
      releaseTarget?.removeEventListener?.('keyup', onKeyReleased, true);
      releaseTarget?.removeEventListener?.('keydown', onEscape, true);
      releaseTarget?.removeEventListener?.('visibilitychange', onHidden, true);
      el.removeEventListener('focusout', onAcceptFocusOut, true);
      lifecycleTarget?.removeEventListener?.('blur', onWindowBlur, true);
      lifecycleTarget?.removeEventListener?.('pagehide', cancelInteraction, true);
      for (const stop of stopDecrypt.splice(0)) stop();
      if (hangFitObserver) { hangFitObserver.disconnect(); hangFitObserver = null; }
      if (hangFitFrame) {
        cancelUiFrame(hangFitFrame);
        hangFitFrame = 0;
      }
      if (routeInstrument) { routeInstrument.dispose(); routeInstrument = null; }
      cancelPendingCommit();
      endHold();
      for (const gauge of standGauges.splice(0)) { try { gauge.dispose(); } catch (_) { /* inert */ } }
      if (tetherTailTimer) { clearTimeout(tetherTailTimer); tetherTailTimer = 0; }
      paintHoldPath = null;
    },
  };
}

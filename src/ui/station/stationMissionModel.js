// src/ui/station/stationMissionModel.js — station mission-board projections.
// Pure, DOM-free mission-board logic shared by station surfaces and checks: the board
// recommendation policy (best next contract or prep blocker), the ONE owner of the job a board
// leads with (badge, sort, opening selection and the dock's attention all read it), the
// active-mission reader, and the keyboard-activation rule for focusable mission cards.
import { STATION_BY_ID, SECTOR_BY_ID } from '../../data/sectors.js';
import { STORY_BEATS } from '../../data/missions.js';
import { STARTER_JOBS, activeOwnedShip, shipCarriesModule, starterJobStepsDone } from '../../data/starterJobs.js';
import { openingJob } from '../../onboarding/openingQuiet.js';
import { activeJobs } from '../trackedJob.js';
import { isUnassignedContract47a } from '../../missions/missionAttention.js';
import { missionPreflight, missionConsequenceSummary } from '../missionPreflight.js';
import { prettyId, prettyType } from './stationHubFormatters.js';
import { missionBoardReadiness } from './stationHubModel.js';
import { currentAct, offerAdvancesAct } from '../../story/campaign47a/storySpine.js';


/** Count live active jobs (status null/active) from sim state. */
export function activeMissionCount(state) {
  return activeJobs(state).filter((m) => !isUnassignedContract47a(state, m)).length;
}

/** Live jobs the pilot TOOK from a desk. The opening's own story contract (47-A) is installed at cold
 *  start, so it is the player's job on every surface (activeMissionCount) but never makes the Getting
 *  Started strip read "Jobs done" before the pilot has been to the board. */
export function deskJobCount(state) {
  return activeJobs(state).filter((m) => !(typeof m.storyTag === 'string' && m.storyTag.startsWith('campaign47a:'))).length;
}

function missionOfferId(m) {
  return m && (m.id != null ? m.id : m.missionId);
}

function missionRiskTier(m) {
  const raw = m && (m.riskTier != null ? m.riskTier : (m.risk != null ? m.risk : 0));
  const risk = Number(raw);
  return Number.isFinite(risk) ? Math.max(0, Math.round(risk)) : 0;
}

function firstLoopNeedsSafeWork(state) {
  const ob = state && state.onboarding;
  if (!ob || ob.finished === true) return false;
  const beatDoneAt = ob.beatDoneAt || {};
  return beatDoneAt.ticket == null && deskJobCount(state) === 0;
}

function missionDestName(m) {
  const direct = m.destName || m.destStationName;
  if (direct) return direct;
  const rawDest = m.dest || '';
  const stationId = m.destStationId || (String(rawDest).startsWith('station_') ? rawDest : null);
  const station = stationId ? STATION_BY_ID.get(stationId) : null;
  if (station) return station.name;
  const sectorId = m.destSectorId || (String(rawDest).startsWith('sector_') ? rawDest : null);
  const sector = sectorId ? SECTOR_BY_ID.get(sectorId) : null;
  if (sector) return sector.name;
  if (rawDest) return prettyId(rawDest);
  return 'the target area';
}

function missionRecommendationReason(m, preflight, readiness, consequences) {
  const risk = missionRiskTier(m);
  const reward = consequences && consequences.reward > 0
    ? '+' + consequences.reward.toLocaleString('en-US') + ' cr'
    : 'contract payout';
  const routeChip = (preflight.chips || []).find((chip) =>
    chip && (chip.text === 'Local system' || /^Jump route: /.test(chip.text) || /^Route: /.test(chip.text))
  );
  const route = routeChip ? routeChip.text : missionDestName(m || {});
  if (readiness.state === 'blocked') {
    return 'Prep first: ' + (preflight.blocker || readiness.title || 'clear the blocker') + '.';
  }
  if (readiness.state === 'caution') {
    return 'Strong pick after one check: ' + (preflight.warning || readiness.title || 'review readiness') +
      '. ' + reward + ', Risk ' + risk + ', ' + route + '.';
  }
  return 'Best board pick: ready now, ' + reward + ', Risk ' + risk + ', ' + route + '.';
}

/**
 * The live spine beat, or null once the book is closed/past the spine. While a beat is live the
 * board does not compete with it: no journey row posted means no recommendation badge at all
 * (B0 and B6 post world work, not board rows), rather than promoting procedural side work.
 */
function liveSpineBeat(state) {
  const story = state && state.story;
  if (!story) return null;
  const flags = story.flags || {};
  if (flags.endgame === true || flags.sandboxContinued === true
    || story.endgameChoice || story.endgameResolved === true) return null;
  // Same null guard as journeyActForBeat: a missing/empty/boolean beat is not beat 0.
  const raw = story.beatIndex;
  if (raw == null || raw === '' || typeof raw === 'boolean') return null;
  const beatIndex = Math.floor(Number(raw));
  if (!Number.isFinite(beatIndex) || beatIndex < 0 || beatIndex > 7) return null;
  const def = STORY_BEATS[beatIndex];
  return def && def.beat === beatIndex ? def : null;
}

/**
 * W1 Journey (owner direction 2026-11-06): a campaign47a book/chain/intro offer on the board IS
 * the journey's next step, so it outranks the procedural rows — reward/risk scoring is meaningless
 * for rows whose acceptance floor is the story contract's own. Final-disposition filings are not
 * journey steps (the contracts screen filters them before this runs; the guard repeats that
 * policy here so the model stays safe for any caller). The doubled interdiction contract is
 * explicitly "never a book step" and keeps its own row.
 *
 * The row must belong to the live beat (`campaign47aBeat`) and carry a real id; a stale or
 * unposted tag must not badge as the next step. The first ready row wins over a blocked one; when
 * every posted journey row is blocked, the first blocked row becomes the prep target.
 */
function journeyStepCandidate(slots, state) {
  const beat = liveSpineBeat(state);
  if (!beat) return null;
  const rows = (Array.isArray(slots) ? slots : [])
    .filter((m) => m
      && typeof m.storyTag === 'string'
      && !m.storyDisposition
      && m.storyTag !== 'campaign47a:b4:doubled'
      && (m.storyTag.startsWith('campaign47a:') || m.storyTag === 'story.branch_intro')
      && m.campaign47aBeat != null
      && Math.floor(Number(m.campaign47aBeat)) === beat.beat
      && missionOfferId(m) != null && missionOfferId(m) !== '')
    .map((mission) => {
      const preflight = missionPreflight(mission, state);
      return {
        mission,
        preflight,
        readiness: missionBoardReadiness(preflight),
        consequences: missionConsequenceSummary(mission, state),
      };
    });
  return rows.find((row) => row.readiness.state !== 'blocked') || rows[0] || null;
}

/**
 * Best next contract from the posted slots, or null. A journey step (the spine's own book job,
 * branch intro, or chain leg) dominates when one is posted; otherwise readiness dominates, then
 * reward over risk; the first loop is gated to Risk 0-1 work (prep-gated, never hidden) until a
 * choice is made. The journey row is exempt from the first-loop gate: it is the authored route,
 * not side work.
 */
export function recommendMissionBoardOffer(slots = [], state = {}) {
  const journey = journeyStepCandidate(slots, state);
  if (journey) {
    const { mission, preflight, readiness, consequences } = journey;
    const risk = missionRiskTier(mission);
    const route = missionDestName(mission || {});
    const reward = consequences.reward || 0;
    const blocked = readiness.state === 'blocked';
    return {
      mission,
      missionId: String(missionOfferId(mission)),
      kind: blocked ? 'warn' : readiness.kind,
      state: readiness.state,
      label: blocked ? 'PREP FIRST' : 'NEXT STEP',
      // The badge stays compact; the specific blocker is a separate field the board can paint.
      blocker: blocked ? (preflight.blocker || readiness.title || null) : null,
      title: mission.title || prettyType(mission.type),
      reason: blocked
        ? 'This is your next step. Prep first: ' + (preflight.blocker || readiness.title || 'clear the blocker') + '.'
        : 'This is your next step. ' + reward + ' cr, Risk ' + risk + ', ' + route + '.',
      actionLabel: blocked ? 'Resolve Prep' : 'Accept this job',
      disabled: blocked,
    };
  }
  // A live spine with no posted journey row keeps the board quiet. Procedural work stays
  // available as rows; it just does not claim the one recommendation badge. The exception is the
  // first-hour loop before the pilot's first job: a stranger's first dock has one obvious next
  // action, so the safest ready job is still recommended (and the board selects it).
  const firstLoopSafeWork = firstLoopNeedsSafeWork(state);
  if (liveSpineBeat(state) && !firstLoopSafeWork) return null;
  let candidates = (Array.isArray(slots) ? slots : [])
    .map((mission, index) => {
      if (!mission) return null;
      const id = missionOfferId(mission);
      if (id == null || id === '') return null;
      const preflight = missionPreflight(mission, state);
      const readiness = missionBoardReadiness(preflight);
      const consequences = missionConsequenceSummary(mission, state);
      const risk = missionRiskTier(mission);
      const collateral = consequences.collateral || 0;
      const reward = consequences.reward || 0;
      const readinessScore = readiness.state === 'ready' ? 10000 : (readiness.state === 'caution' ? 6500 : 1000);
      const score = readinessScore +
        Math.min(2200, reward / 8) -
        risk * 350 -
        Math.min(1600, collateral / 15) -
        (preflight.warning ? 250 : 0);
      return { mission, missionId: id, index, preflight, readiness, consequences, risk, score };
    })
    .filter(Boolean);
  if (firstLoopSafeWork) {
    const safeReady = candidates.filter((candidate) => candidate.risk <= 1 && candidate.readiness.state !== 'blocked');
    if (safeReady.length) candidates = safeReady;
  }
  candidates.sort((a, b) => (b.score - a.score) || (a.risk - b.risk) || (a.index - b.index));

  const best = candidates[0];
  if (!best) return null;
  const firstLoopRiskBlocked = firstLoopSafeWork && best.risk >= 2;
  const blocked = best.readiness.state === 'blocked' || firstLoopRiskBlocked;
  const reason = firstLoopRiskBlocked
    ? 'Prep first: take a Risk 0-1 contract before elevated work. Risk ' + best.risk + ' stays on the board.'
    : missionRecommendationReason(best.mission, best.preflight, best.readiness, best.consequences);
  return {
    mission: best.mission,
    missionId: best.missionId,
    kind: firstLoopRiskBlocked ? 'warn' : best.readiness.kind,
    state: firstLoopRiskBlocked ? 'blocked' : best.readiness.state,
    label: blocked ? 'PREP FIRST' : (best.readiness.state === 'caution' ? 'RECOMMENDED - CHECK' : 'RECOMMENDED'),
    blocker: blocked
      ? (firstLoopRiskBlocked
        ? 'take a Risk 0-1 contract first'
        : (best.preflight.blocker || best.readiness.title || null))
      : null,
    title: best.mission.title || prettyType(best.mission.type),
    reason,
    actionLabel: blocked ? 'Resolve Prep' : 'Accept Recommended',
    disabled: blocked,
  };
}

// ---------------------------------------------------------------------------------------------
// The board's lead job. One owner: the contracts board's badge, its sort, the row it opens on and
// the dock's attention focus (missionDockAttention.js) all read these functions, so a first dock
// can never badge one row while selecting another.
// ---------------------------------------------------------------------------------------------

export const FIRST_TRADE_SOURCE = 'firstTradeContract';
export const WARM_CARGO_SOURCE = 'warmCargoContract';
export const ONBOARDING_CHOICE_SOURCE = 'onboardingChoice';
export const STARTER_JOB_SOURCE = 'starterJob';

/** Final-disposition offers ride the board transport but are filings, not jobs. */
export function isFinalDispositionFiling(mission) {
  const choiceId = String(mission && mission.storyDisposition || '').trim();
  const raw = mission && mission.finalDisposition;
  return !!(choiceId && raw && String(raw.choiceId || '') === choiceId);
}

function firstHourBoardOpen(state) {
  const ob = state && state.onboarding;
  return !!(ob && ob.active && !ob.finished);
}

function offerBoardSlots(state, offer) {
  const stationId = (offer && (offer.stationId || (offer.params && offer.params.stationId)))
    || (state && state.ui && state.ui.dockedStationId);
  const board = stationId && state && state.missions && state.missions.boards && state.missions.boards[stationId];
  return board && Array.isArray(board.slots) ? board.slots : [];
}

/**
 * True when `offer` is THIS pilot's own opening job, step 1, still waiting to be taken: the
 * starter chain belongs to the active hull (Mule and Wasp share the plate, so the hull is the
 * key), the hull still carries the chain's tool (the same check the mission system makes at
 * accept), and neither the step nor a later one has been taken or completed.
 */
export function isPilotStarterLeadOffer(state, offer) {
  if (!offer || offer.source !== STARTER_JOB_SOURCE) return false;
  const params = offer.params || {};
  if (params.starterStep !== 1) return false;
  const job = STARTER_JOBS.find((row) => row.id === params.starterJobId);
  const ship = activeOwnedShip(state);
  if (!job || !ship || ship.defId !== job.shipId) return false;
  if (!shipCarriesModule(ship, job.requiredModule)) return false;
  if (starterJobStepsDone(state, job.id) > 0) return false;
  const active = state && state.missions && Array.isArray(state.missions.active) ? state.missions.active : [];
  return !active.some((m) => m && (m.status == null || m.status === 'active')
    && m.params && m.params.starterJobId === job.id);
}

function pilotStarterLeadPosted(state, offer) {
  return offerBoardSlots(state, offer).some((row) => isPilotStarterLeadOffer(state, row));
}

/**
 * First-hour board labels are presentation over mission-owned provenance, never a second offer.
 * In the first hour the pilot's own starter job leads (it is the work the New Game card, the
 * dock's seam cutter and the hull's fit all point at); once it is taken the authored Ice
 * Volatiles mass run leads, then the first trade haul.
 */
export function firstHourBoardOfferPresentation(state, offer) {
  if (!firstHourBoardOpen(state) || !offer) return null;
  const ob = state.onboarding;
  const id = String(missionOfferId(offer));
  const choiceIds = Array.isArray(ob.choiceOfferIds) ? ob.choiceOfferIds.map(String) : [];
  const choiceIndex = choiceIds.indexOf(id);
  if (offer.source === ONBOARDING_CHOICE_SOURCE && choiceIndex >= 0) {
    const authored = offer.onboardingChoice || {};
    const fallback = ['HAUL', 'BOUNTY', 'SURVEY'][choiceIndex] || 'CHOICE';
    return { label: String(authored.label || fallback).toUpperCase(), rank: choiceIndex, kind: 'choice' };
  }
  if (choiceIds.length !== 0) return null;
  if (isPilotStarterLeadOffer(state, offer)) {
    return { label: 'RECOMMENDED', rank: -3, kind: 'recommended' };
  }
  if (offer.source === WARM_CARGO_SOURCE) {
    if (pilotStarterLeadPosted(state, offer)) return null;
    return { label: 'RECOMMENDED', rank: -2, kind: 'recommended' };
  }
  if (offer.source === FIRST_TRADE_SOURCE) {
    // The mass-handling Ice Volatiles run is the recommendation while it is posted. The old
    // preloaded fuel-cell haul remains the fallback recommendation only when that Line job is
    // absent, and both yield to the pilot's own starter job.
    const slots = offerBoardSlots(state, offer);
    if (slots.some((row) => row && row.source === WARM_CARGO_SOURCE)) return null;
    if (pilotStarterLeadPosted(state, offer)) return null;
    return { label: 'RECOMMENDED', rank: -1, kind: 'recommended' };
  }
  return null;
}

/**
 * The one best-next pick for an ORDINARY board, as `{ missionId, label, blocker }` — the shared
 * policy above decides it, this only decides whether the board is allowed to show one.
 * Two suppressions, both about not competing with a stronger authored voice:
 *  · any authored first-hour presentation on the board owns the badge slot outright, so a second
 *    "RECOMMENDED"-class badge cannot appear on a different row;
 *  · final-disposition filings are withdrawn from the input — a filing carries no payout and no
 *    accept blocker, so the score would happily "recommend" an irreversible ending.
 */
export function boardRecommendedOfferId(list = [], state = {}) {
  const offers = (Array.isArray(list) ? list : []).filter(Boolean);
  if (offers.some((offer) => firstHourBoardOfferPresentation(state, offer))) return { missionId: null, label: '' };
  const ordinary = offers.filter((offer) => !isFinalDispositionFiling(offer));
  if (!ordinary.length) return { missionId: null, label: '' };
  const pick = recommendMissionBoardOffer(ordinary, state);
  if (!pick || pick.missionId == null) return { missionId: null, label: '', blocker: '' };
  // fh2-u-journey-acts fix: when the scored best row is neutral but the current act has
  // work posted, the board's one promotion (badge, lead plate, opening row) goes to the
  // best ACT row instead — the best act-advancing row, scored by the same policy above.
  // A journey-step pick is act work by definition and never moves.
  const act = currentAct(state);
  if (act && !offerAdvancesAct(pick.mission, act)) {
    const actRows = ordinary.filter((offer) => offerAdvancesAct(offer, act));
    if (actRows.length) {
      const actPick = recommendMissionBoardOffer(actRows, state);
      if (actPick && actPick.missionId != null) {
        return {
          missionId: String(actPick.missionId),
          label: String(actPick.label || pick.label || ''),
          blocker: String(actPick.blocker || ''),
        };
      }
      // Scoring the act subset came back empty (no readable candidate): the earliest
      // posted act row takes the promotion rather than a neutral row leading the board.
      return {
        missionId: String(missionOfferId(actRows[0])),
        label: String(pick.label || ''),
        blocker: '',
      };
    }
  }
  return {
    missionId: String(pick.missionId),
    label: String(pick.label || ''),
    blocker: String(pick.blocker || ''),
  };
}

/**
 * The ONE offer the board leads with, as a mission id (or null). Two sources, in the order the
 * badge already resolves:
 *  · the ordinary board's ready pick (a blocked pick is a prep target, not a job to hand a stranger);
 *  · the authored first-hour RECOMMENDED row with the lowest rank (the pilot's starter job, then
 *    the Ice Volatiles run, then the first trade haul).
 */
export function boardLeadOfferId(list = [], state = {}) {
  const offers = (Array.isArray(list) ? list : []).filter(Boolean);
  const pick = boardRecommendedOfferId(offers, state);
  if (pick && pick.missionId && !pick.blocker) return String(pick.missionId);
  let best = null;
  let bestRank = Number.POSITIVE_INFINITY;
  for (const offer of offers) {
    const firstHour = firstHourBoardOfferPresentation(state, offer);
    if (firstHour && firstHour.kind === 'recommended' && firstHour.rank < bestRank) {
      best = offer;
      bestRank = firstHour.rank;
    }
  }
  return best ? String(missionOfferId(best)) : null;
}

function boardRowIsLoud(offer) {
  return !!(offer && (offer.type === 'race' || offer.featured));
}

/**
 * The row a board OPENS on (selected, dossier open) and the dock's attention focuses: the lead;
 * else the badged pick even when it is prep-gated (its dossier says what to prep), unless that
 * pick is a race or a featured premium row; else the first authored first-hour row; else the
 * first row that is not a race or featured; else the first row. Null only for an empty board.
 */
export function boardOpeningOfferId(list = [], state = {}) {
  const offers = (Array.isArray(list) ? list : []).filter(Boolean);
  if (!offers.length) return null;
  const lead = boardLeadOfferId(offers, state);
  if (lead) return lead;
  const pick = boardRecommendedOfferId(offers, state);
  if (pick && pick.missionId) {
    const picked = offers.find((offer) => String(missionOfferId(offer)) === pick.missionId);
    if (picked && !boardRowIsLoud(picked)) return pick.missionId;
  }
  let authored = null;
  let authoredRank = Number.POSITIVE_INFINITY;
  for (const offer of offers) {
    const firstHour = firstHourBoardOfferPresentation(state, offer);
    if (firstHour && firstHour.rank < authoredRank) { authored = offer; authoredRank = firstHour.rank; }
  }
  if (authored) return String(missionOfferId(authored));
  // No lead, badge or authored row: open on the first act-advancing row (the same act
  // preference the render sort applies), never a loud row, so a raw slot list and the
  // rendered list open on the same job.
  const act = currentAct(state);
  if (act) {
    const actQuiet = offers.find((offer) => offerAdvancesAct(offer, act) && !boardRowIsLoud(offer));
    if (actQuiet) return String(missionOfferId(actQuiet));
  }
  const quiet = offers.find((offer) => !boardRowIsLoud(offer));
  return String(missionOfferId(quiet || offers[0]));
}

/**
 * Keyboard activation for focusable mission cards (role=button).
 * Enter/Space on the card itself select it — same path as a body click.
 * Nested native action controls (Accept etc.) must not re-trigger card selection.
 * Returns { missionId } when the key should activate selection; null otherwise.
 */
export function resolveMissionCardKeyboardSelection(ev) {
  if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return null;
  const target = ev.target;
  if (!target || typeof target.closest !== 'function') return null;
  const card = target.closest('.st-mission-card');
  // Nested buttons/inputs own their own activation; do not also select the card.
  if (!card || target !== card) return null;
  const mid = card.getAttribute('data-mid');
  if (mid == null || mid === '') return null;
  return { missionId: String(mid) };
}

/**
 * The opening's one job, already in the pilot's hands, while the desk holds everything else back for
 * it. The board leads with it and its key flies there. Null once the sample is aboard or the board opens.
 */
export function heldOpeningJob(state, stationId = state?.ui?.dockedStationId) {
  const board = state?.missions?.boards?.[stationId];
  const job = board && board.openingGated === true ? openingJob(state) : null;
  return job && job.params?.sampleRecovered !== true ? job : null;
}

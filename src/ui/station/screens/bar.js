import { isTextEntryTarget } from '../../../input/textEntry.js';
import { barFrameHtml } from '../../views/stationFrames.js';
import { mountDataState } from '../../uiPrimitives.js';
import { stationRegularRecognition } from '../stationArrival.js';
// src/ui/station/screens/bar.js — "Bar": the conversation as a kit panel (Frontend Task C §1.8).
// Left: who is here tonight as a column of words, then the leads as rows (survey data and board
// jobs with a priced / named verb). Right: the contact's role, name and portrait (the one image
// allowed, 240 px, no frame), what they remember of you, what they just said as the emphasised
// sentence, what you can ask as words, and any offer their reply produced as sentences and a word.
// Reuses the existing contact engine in ../barContacts.js — no gameplay reinvented.
// Emits ui:talkContact / ui:purchaseSurveyData / ui:acceptMission / ui:pushScreen.
// Field Hardware chrome (kit plates, keys, quiet type) is pinned from this module. Ask, accept,
// buy rumor, inspect, and map verbs stay the same.
// `.sx-bar`, `.sx-bar-row[data-contact]`, `.sx-bar-row__role`, `.sx-talk`, `.sx-talk__reply`,
// `.sx-choice[data-choice]`, `.sx-bar-offer*`, `[data-inspect]`, `[data-bigpic]` are hooks.
import {
  generateContacts,
  tellBarDeedOnce,
  installGhostConvoyBarListener,
  installOreLotBarListener,
  getChoices,
  buildReply,
  emitBarContactChoice,
  openDossArchiveMap,
  openVonnFreightLossMap,
  availableSurveyOffer,
  surveyOfferLabel,
  missionBoardSlots,
  barContactIntelTags,
  barRegularStoryLine,
} from '../barContacts.js';
import { furnaceDetailChoices, isFurnaceDetailChoice } from '../furnaceDetailConversation.js';
import { FENCE_SCRUB_WAITING, fenceScrubAnswerText } from '../fenceContact.js';
import {
  heliosCampaignActionCurrent,
  heliosCampaignChoices,
  takeHeliosCampaignAction,
} from '../heliosCampaignHandoff.js';
import { firstShiftMarketCurrent, openFirstShiftMarket } from '../starterWorkdayConversation.js';
import { stationContactMemoryFor, stationContactMemoryLine } from '../../../data/stationContacts.js';
import { mountContactPortrait } from '../../portraitArt.js';
import { createVoiceArc } from '../../orrery/waveform.js';
import { createReplyDial } from '../../orrery/barReplyDial.js';
import { injectOrreryStationBar } from '../../orrery/station-barLayouts.js';
import { syncScrollExtent } from '../../orrery/scrollExtent.js';
import { typewriter, decrypt } from '../../orrery/text.js';
import { reducedMotion, stagger } from '../../orrery/motion.js';
import { entitySpanHtml } from '../../entityResolver.js';
import { renderKeepingFocus } from '../../restoreFocus.js';
import { BINDINGS } from '../../bindings.js';
import { missionConsequenceSummary, missionPreflight } from '../../missionPreflight.js';
import { acceptMissionOnLane } from '../../adventureDecisions.js';
import {
  frontierRumorOffer,
  frontierRumorOwned,
  TETHYS_BLACK_MARKET_DISCOVERY,
} from '../../../data/frontierRumors.js';
import { barRumourFor } from '../../../data/barRumours.js';
import { expeditionBarRumorRowsForSector } from '../../../data/expeditionSignposts.js';
import { stationInfo } from '../../../economy/stationMarketProfile.js';
import { DOSS_ARCHIVE_CONTACT_ID, dossArchiveMapOffer } from '../../../data/dossArchive.js';
import { CERES_RETURN_CONTACT, CERES_RETURN_STATION } from '../../../story/ceresShiftReturn.js';
import { cinderDepartureChoices, cinderDepartureOfferCurrent, isCinderDepartureChoice } from '../cinderDepartureConversation.js';
import { VONN_FREIGHT_CONTACT_ID, vonnFreightLossMapOffer } from '../../../data/vonnFreightLoss.js';
import { MAP_FOCUS, openGalaxyMap } from '../../mapAuthority.js';
import { dressComms, watchComms } from './comms.js';
import { dressEvents, watchEvents } from './events.js';
import {
  ensureInteriorStyle,
  paintCap,
  paintKey,
  paintLegend,
  paintMarking,
  paintPlate,
  paintRow,
  pin,
  pinKeyrack,
  syncKeys,
} from './fhChrome.js';
import { markStationControl, stationControlAttrs, stationControlLabel } from '../stationBindingMap.js';
import { requestUiFrame } from '../../uiFrameClock.js';
import { openingJob } from '../../../onboarding/openingQuiet.js';
import { playerFacingContractTitle } from '../../../data/contractTitle.js';
import { castPendingLine } from '../../../systems/castNotices.js';
import { escapeHtml } from '../../views/identity.js';

const STYLE_ID = 'sf-station-bar-fh';
function ensureBarStyle() {
  ensureInteriorStyle();
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  // ORRERY overrides (bar-r15 B2-B4): scoped past the station-tabs sheet's specificity so they win
  // on weight alone, whatever the injection order. P matches that sheet's root plus our own column.
  const P = 'html body #screens > .sx-berth.orr-station';
  const PG = 'html.sf-gamepad-focus body #screens > .sx-berth.orr-station';
  // The one talk key. The station's sheets outbid each other by selector weight, not order
  // (stationFlatLayouts.js owns the flat key grammar at eight :root and six #screens), so this rule
  // carries the same weight plus the classes it needs: the reply the cursor is on reads as the
  // screen's primary key, and it only stands down when an offer below owns the pane's filled verb.
  const ASK = `html${':root'.repeat(8)} body ${'#screens'.repeat(6)} > .sx-berth.orr-station.orr-station` +
    ' .sx-bar .sx-talk.is-asking .sx-talk__choices > li .sx-choice.is-current:not(:disabled)';
  const BONE = '236 230 216';
  const spine = (x, a) => `linear-gradient(90deg, transparent ${x}px, rgb(${BONE} / ${a}) ${x}px, rgb(${BONE} / ${a}) ${x + 2}px, transparent ${x + 2}px) 0 0 / 100% 100% no-repeat`;
  const band = (x, a) => `linear-gradient(90deg, transparent ${x - 2.5}px, rgb(${BONE} / ${a}) ${x - 2.5}px, rgb(${BONE} / ${a}) ${x + 4.5}px, transparent ${x + 4.5}px) 0 0 / 100% 100% no-repeat`;
  style.textContent =
    '.sx-bar .k-word.fh-key::after{display:none!important}' +
    '.sx-bar .fh-keyrack{gap:6px!important;align-items:center!important;flex-wrap:wrap!important}' +
    '.sx-bar .sx-lead.fh-row,.sx-bar .sx-intel.fh-row,.sx-bar .sx-bar-offer__stake.fh-row{box-shadow:none!important;background-color:transparent!important}' +
    // who runs this place: the standing line beside the one thing to do, legible at bar distance
    `${P} .sx-bar .sx-bar__desk{display:grid!important;grid-template-columns:1fr auto;gap:4px 14px;align-items:center;margin:0 0 14px!important}` +
    `${P} .sx-bar .sx-bar__desk > :is(.k-caps, .k-row__sub){grid-column:1 / -1}` +
    `${P} .sx-bar .sx-bar__desk > .k-sentence{margin:0!important;font-size:14px!important;line-height:1.35!important;color:rgb(${BONE})!important}` +
    // B4: the reply backings touch, so the per-reply spine paint tiles into one continuous band
    `${P} .sx-bar .sx-talk .sx-talk__choices{gap:0!important;row-gap:0!important}` +
    // B2: no rectangular focus plate — the spine cursor segment stays, the veil fades from the spine to 0 within 200px
    `${P} .sx-bar .sx-talk .sx-talk__choices > li .sx-choice:is(:hover, :focus-visible),` +
    `${PG} .sx-bar .sx-talk .sx-talk__choices > li .sx-choice:focus{background:${spine(30, 0.62)}, ${band(30, 0.38)}, ` +
    'linear-gradient(90deg, transparent 0 30px, rgb(12 15 20 / .55) 34px, rgb(12 15 20 / 0) 230px)!important}' +
    // B3: the ladder band off the floor (.27 -> .32, about lum 80); the hover lift restated so it survives
    `${P} .sx-bar .sx-bar__hang::after{background:${spine(3, 0.55)}, ${band(3, 0.32)}!important}` +
    `${P} .sx-bar .sx-bar__hang:is(:hover, :focus-within)::after{background:${spine(3, 0.62)}, ${band(3, 0.38)}!important}` +
    // B5: an offer is the reply's consequence — it settles in on the settle preset (transform+opacity
    // only; reduce-motion lands it at once like every other arrival on this screen)
    '@keyframes sf-bar-offer-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}' +
    `${P} .sx-bar .sx-bar-offer{animation:sf-bar-offer-in 260ms cubic-bezier(.22,.61,.36,1) both}` +
    `html.sf-reduce-motion ${P} .sx-bar .sx-bar-offer{animation:none}` +
    // B6: the reply you are on is the bar's one filled key (the station's gold primary). It is the
    // same key the station uses for Undock and Buy, so "say this to them" is the loudest thing on
    // the screen after the shell's own verb — not three equal rows beside an Inspect column. Its word wears
    // the finish layer's warm lamp ink like every other station primary (a neutral on the lamp reads GREY ON LAMP).
    `${ASK}{background:#f2b950!important;border-color:#f2b950!important;color:var(--dp-fin-lamp-ink,#1a1104)!important;` +
    'box-shadow:inset 3px 0 0 #ffcf5c, 0 4px 14px rgb(0 0 0 / .45)!important}' +
    `${ASK}::before{background:#141414!important;border-color:#141414!important;color:#ffd98c!important}` +
    `${ASK}:is(:hover,:focus-visible){background:#ffcf5c!important;border-color:#ffcf5c!important;color:var(--dp-fin-lamp-ink,#1a1104)!important}` +
    `${ASK}:is(:hover,:focus-visible)::before{background:#141414!important;border-color:#141414!important;color:#ffcf5c!important}` +
    `${ASK}:focus-visible{outline:2px solid #fff!important;outline-offset:2px!important}`;
  document.head.appendChild(style);
}

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const roleLabel = (c) => {
  const authored = typeof c.roleLabel === 'string' ? c.roleLabel.trim() : '';
  // A role read as an id ("barkeep", "pilot") beside authored titles ("Cargo Registrar"): it now
  // opens with a capital like every other line on the rail.
  const raw = authored || String(c.role || 'contact').replace(/_/g, ' ');
  return raw.charAt(0).toUpperCase() + raw.slice(1);
};
const mid = (m) => (m && (m.id != null ? m.id : m.missionId));
const rewardOf = (m) => Math.max(0, Math.round(Number(
  m && (m.reward != null ? m.reward : (m.reward_cr != null ? m.reward_cr : (m.rewardCr != null ? m.rewardCr : m.payout))),
) || 0));

/** Durable, optional station handoff for the authored first purchased Tethys rumor. */
export function tethysRumorGuidance(state, stationId) {
  const discovery = TETHYS_BLACK_MARKET_DISCOVERY;
  if (stationId !== discovery.stationId) return null;
  const record = state && state.world && state.world.frontierRumors && state.world.frontierRumors.byId
    && state.world.frontierRumors.byId[discovery.rumorId];
  if (!record || record.phase !== 'rumored') return null;
  return {
    rumorId: discovery.rumorId,
    sectorId: discovery.sectorId,
    label: 'Quiet Traffic Lead',
  };
}

export function openTethysRumorGuidanceMap(ctx, stationId) {
  const guidance = tethysRumorGuidance(ctx && ctx.state, stationId);
  if (!guidance) return false;
  return openGalaxyMap(ctx, {
    focus: MAP_FOCUS.SYSTEM,
    sectorId: guidance.sectorId,
    label: guidance.label,
    source: 'station-bar:tethys-rumor-guidance',
  });
}

/** An offer's one verb as a primary word (the `sx-btn-primary` of old, in kit clothes). */
function offerWord(attrs, label) {
  return `<ul class="k-words k-words--row sx-bar-offer__foot"><li><button type="button" ${stationControlAttrs('offer')} class="k-word k-word--emph k-word--primary sx-bar-offer__verb" ${attrs}>${label}</button></li></ul>`;
}

let barRequestSequence = 0;

export function createBarScreen(ctx) {
  installGhostConvoyBarListener(ctx && ctx.bus, ctx && ctx.state);
  installOreLotBarListener(ctx && ctx.bus, ctx && ctx.state);
  const el = document.createElement('div');
  el.className = 'k-panel sx-bar';
  el.innerHTML = barFrameHtml();
  const railEl = el.querySelector('.sx-bar__rail');
  const stageEl = el.querySelector('.sx-bar__stage');
  const leadsEl = el.querySelector('.sx-bar__leads');
  railEl.setAttribute('role', 'tablist');

  let selectedId = null;
  let visible = false;
  let arriving = false; // the room staggers in on show only (ORRERY §3.5); a re-render is silent
  let erisLocalVisitId = null;
  let erisLeftVisitId = null;
  let erisOpenAnnounced = false;
  let erisServedVisitId = null;
  let erisLastReply = null;
  let saidText = null;   // what the selected contact just said
  // Some choices are decided by the simulation: the ask carries a request id and the line that
  // answers it arrives as an event, so the contact holds a waiting line until then.
  let pendingAsk = null;   // { requestId, choiceId, contact, stationId, waiting }
  let askAnswer = null;    // { requestId, text }
  function clearPendingAsk() {
    if (pendingAsk && !askAnswer) saidText = null;
    pendingAsk = null; askAnswer = null;
  }
  function hearAnswer(requestId, text) {
    askAnswer = { requestId, text };
    saidText = text;
    renderAll(ctx.state || {});
  }
  let furnaceSaid = false;  // saidText was minted from the quarantine slip — dies with its record
  // ORRERY (design/frontend/ORRERY.md §6 Bar): the portrait as cinema, the line typed as it is
  // spoken with a Waveform breathing under the name, the words resolving on arrival.
  let wave = null;
  let dial = null;   // the replies as a dial on her voice arc (barReplyDial.js); the list mirrors it
  let spokenText = null;   // the line the waveform has already voiced
  let stopType = null;
  const stopDecrypt = [];
  let pendingMissionOffer = null;
  let pendingCinderOffer = null;
  let pendingFirstShiftMarket = null;
  let pendingCampaignHandoff = null;
  let campaignHandoffAnswer = false;
  let firstShiftAnswer = false;
  let handoffEpoch = 0;
  let acceptancePending = false;
  let pendingFrontierRumorOffer = null;
  let pendingBarRumour = null;
  let acceptedMissionId = null;
  let pinnedContact = null;
  let pendingCourier = null;
  function clearCourierPending() {
    if (pendingCourier && selectedId === pendingCourier.id) saidText = null;
    pendingCourier = null;
  }
  // THE WORLD REMEMBERS (U-E): the one deed a contact opens with this dock. `opener` is memoised by
  // generateContacts so re-renders keep the same line; `told` flips once the line has been drawn.
  let deedSession = { stationId: null, opener: undefined, told: false };
  const offDockDeed = ctx && ctx.bus && typeof ctx.bus.on === 'function'
    ? ctx.bus.on('dock:docked', () => {
      deedSession = { stationId: null, opener: undefined, told: false };
      selectedId = null; saidText = null; // a new visit opens on whoever has something to say
    })
    : null;
  const offErisUndock = ctx?.bus?.on?.('dock:undocked', () => { erisLeftVisitId = erisLocalVisitId; });

  function dressShell() {
    const shell = (el.closest && el.closest('.sx-berth, .sx-app, .k-screen'))
      || (typeof document !== 'undefined' ? document : el);
    dressEvents(shell);
    dressComms(shell);
  }

  function dressRail() {
    ensureBarStyle();
    paintLegend(railEl.querySelector('.k-caps'), true);
    pinKeyrack(railEl.querySelector('.sx-bar__rows'));
    for (const btn of railEl.querySelectorAll('[data-contact]')) {
      paintKey(btn, 'legend');
      pin(btn, {
        'min-height': '44px',
        'flex-direction': 'column',
        'align-items': 'flex-start',
        'justify-content': 'center',
        width: '100%',
      });
    }
    syncKeys(railEl);
  }

  function dressStage() {
    ensureBarStyle();
    injectOrreryStationBar();
    if (stageEl.querySelector('.sx-empty')) {
      paintLegend(stageEl.querySelector('.sx-empty'), true);
      return;
    }
    const talk = stageEl.querySelector('.sx-talk') || stageEl;
    paintPlate(talk, 'sunk');
    paintLegend(stageEl.querySelector('.sx-talk__role'), true);
    paintMarking(stageEl.querySelector('.sx-talk__name'));
    pinKeyrack(stageEl.querySelector('.sx-talk__choices'));
    for (const btn of stageEl.querySelectorAll('[data-choice]')) paintKey(btn, 'legend');
    for (const offer of stageEl.querySelectorAll('.sx-bar-offer')) {
      paintPlate(offer, 'edge');
      pinKeyrack(offer.querySelector('.sx-bar-offer__chips'));
      pinKeyrack(offer.querySelector('.sx-bar-offer__foot'));
      for (const chip of offer.querySelectorAll('.sx-bar-offer__chip')) paintCap(chip);
      for (const row of offer.querySelectorAll('.sx-bar-offer__stake')) paintRow(row, false);
      const verb = offer.querySelector('.sx-bar-offer__verb');
      if (verb) paintKey(verb, 'primary');
    }
    syncKeys(stageEl);
  }

  function dressLeads() {
    ensureBarStyle();
    for (const cap of leadsEl.querySelectorAll('.k-caps')) paintLegend(cap, true);
    for (const row of leadsEl.querySelectorAll('.sx-lead, .sx-intel')) paintRow(row, false);
    pinKeyrack(leadsEl.querySelector('.sx-bar__foot'));
    pinKeyrack(leadsEl.querySelector('.sx-lead__rows'));
    for (const btn of leadsEl.querySelectorAll('[data-desk], [data-survey], [data-inspect], [data-mark-lead], [data-expedition-sector], [data-log]')) {
      paintKey(btn, btn.hasAttribute('data-log') ? 'legend' : 'small');
    }
    syncKeys(leadsEl);
    dressShell();
  }

  const sid = () => (ctx.state && ctx.state.ui && ctx.state.ui.dockedStationId) || null;
  const erisVisitId = () => {
    const savedId = ctx.state?.story?.flags?.eris_choir_bar_service?.visitId;
    return Number.isSafeInteger(savedId) ? Math.max(savedId, erisLocalVisitId || 0) : erisLocalVisitId;
  };
  function erisVisitCommand(choiceId, visitId = null) {
    if (sid() !== 'station_eris_margin' || ctx.state?.story?.flags?.eris_choir_chair_claimed == null) return;
    ctx.bus?.emit('ui:talkContact', { canonicalKey: 'eris_choir_chair', stationId: sid(), choiceId,
      visitId, requestId: `eris:${visitId}:${choiceId}` });
  }
  function enterErisVisit() {
    if (sid() !== 'station_eris_margin' || ctx.state?.story?.flags?.eris_choir_chair_claimed == null) return;
    const service = ctx.state?.story?.flags?.eris_choir_bar_service;
    const savedId = Number.isSafeInteger(service?.visitId) ? service.visitId : 0;
    const id = Math.max(savedId, erisLocalVisitId || 0);
    const left = erisLeftVisitId === id || (!erisLocalVisitId && !service?.active);
    erisLocalVisitId = left ? id + 1 : id;
    erisOpenAnnounced = true;
    erisVisitCommand('bar_enter', erisLocalVisitId);
  }
  function contacts(state) {
    try {
      if (deedSession.stationId !== sid()) deedSession = { stationId: sid(), opener: undefined, told: false };
      const generated = generateContacts(sid(), state, { deedSession }) || [];
      const chair = generated.find((contact) => contact.canonicalKey === 'eris_choir_chair');
      if (chair) {
        const service = state?.story?.flags?.eris_choir_bar_service;
        const visit = erisVisitId();
        chair.erisChoirServed = (Number.isSafeInteger(visit) && erisServedVisitId === visit) ||
          (service?.active === true && service.served === true && service.visitId === visit);
      }
      if (pinnedContact && pinnedContact.pinStationId && pinnedContact.pinStationId !== sid()) pinnedContact = null;
      if (pinnedContact && !generated.some((contact) => contact.id === pinnedContact.id)) {
        return [pinnedContact, ...generated];
      }
      // A sold story buyer keeps their closing word even if the sim's settle has not reached
      // this frame yet (worker transport): the pin replaces the stale offer in place.
      if (pinnedContact && (pinnedContact.storyBuyer || pinnedContact.endgameResolved)) {
        return generated.map((contact) => (contact.id === pinnedContact.id ? pinnedContact : contact));
      }
      return generated;
    } catch (_) { return pinnedContact ? [pinnedContact] : []; }
  }
  /** Who the bar opens on: the person with something to say about the pilot, else the first in. */
  function firstToSpeak(state, list) {
    return list.find((c) => c.deedId) || list.find((c) => castPendingLine(state, c)) || list[0] || null;
  }
  function selected(state) {
    const list = contacts(state);
    return list.find((c) => c.id === selectedId) || firstToSpeak(state, list);
  }

  function missionOfferAvailable(state, missionId) {
    const boards = state && state.missions && state.missions.boards;
    if (!missionId || !boards) return false;
    for (const board of Object.values(boards)) {
      if (Array.isArray(board && board.slots)
        && board.slots.some((offer) => offer && String(offer.id) === String(missionId))) return true;
    }
    return false;
  }

  function missionOfferHtml(state) {
    if (acceptedMissionId) {
      const label = `Mission Log (${BINDINGS.missionLog.label})`;
      return `<section class="sx-bar-offer is-accepted" aria-label="Accepted mission handoff">` +
        `<p class="k-sentence sx-bar-offer__state"><span class="k-good">Accepted and tracked.</span> ${escapeHtml(label)} carries the route, timer, and progress. Launch when Departure Check is green.</p>` +
        offerWord(`data-open-mission-log="${escapeHtml(String(acceptedMissionId))}"`, `Open ${escapeHtml(label)}`) +
      `</section>`;
    }
    const offer = pendingMissionOffer;
    if (!offer || !missionOfferAvailable(state, offer.id)
      || campaignHandoffAnswer && !heliosCampaignActionCurrent(state, sid(), pendingCampaignHandoff)
      || pendingCinderOffer && !cinderDepartureOfferCurrent(state, sid(), selected(state), pendingCinderOffer)) return '';
    const preflight = missionPreflight(offer, state);
    const consequences = missionConsequenceSummary(offer);
    const unmet = offer.requirementUnmet || offer.lockedReason || preflight.blocker || null;
    return `<section class="sx-bar-offer" aria-label="Mission readiness">` +
      `<ul class="k-words k-words--row sx-bar-offer__chips">${preflight.chips.map((chip) =>
        `<li class="k-t-fine sx-bar-offer__chip is-${escapeHtml(chip.kind)} ${chip.kind === 'bad' || chip.kind === 'loss' ? 'k-bad' : (chip.kind === 'good' || chip.kind === 'gain' ? 'k-good' : 'k-62')}">${escapeHtml(chip.text)}</li>`).join('')}</ul>` +
      `<ul class="k-rows sx-bar-offer__stakes">${consequences.chips.map((chip) =>
        `<li class="k-row k-row--static sx-bar-offer__stake is-${escapeHtml(chip.kind)}"><span class="k-62">${escapeHtml(chip.label)}</span><span class="k-row__num ${chip.kind === 'loss' || chip.kind === 'bad' ? 'k-bad' : ''}">${escapeHtml(chip.text)}</span></li>`).join('')}</ul>` +
      (preflight.warning ? `<p class="k-sentence sx-bar-offer__warning">${escapeHtml(preflight.warning)}</p>` : '') +
      (unmet ? `<p class="k-sentence k-bad sx-bar-offer__blocker">${escapeHtml(unmet)}</p>` : '') +
      offerWord(`data-accept-mission="${escapeHtml(String(offer.id))}"${unmet ? ' disabled' : ''}`, 'Accept + track') +
    `</section>`;
  }

  function campaignHandoffHtml(state) {
    const action = pendingCampaignHandoff;
    if (action?.kind === 'offer' || !heliosCampaignActionCurrent(state, sid(), action)) return '';
    const label = action.kind === 'mission' ? 'Track + open Mission Log' : 'Plot Scale 4 course';
    return '<section class="sx-bar-offer" aria-label="Next campaign leg">'
      + '<p class="k-sentence sx-bar-offer__state">' + escapeHtml(action.kind === 'mission'
        ? action.title + ' is already accepted. Tracking does not settle it.'
        : 'A course to the open Scale 4 ring. Your freight stays yours.') + '</p>'
      + offerWord('data-campaign-handoff', label) + '</section>';
  }

  function firstShiftMarketHtml(state) {
    if (!firstShiftMarketCurrent(state, sid(), pendingFirstShiftMarket)) return '';
    return '<section class="sx-bar-offer" aria-label="First shift iron buyer">'
      + '<p class="k-sentence sx-bar-offer__state">Review your held iron and the current price. Nothing is sold until you choose Sell.</p>'
      + offerWord('data-first-shift-market', 'Review iron at Market') + '</section>';
  }

  function frontierRumorOfferHtml() {
    const offer = pendingFrontierRumorOffer;
    if (!offer) return '';
    return `<section class="sx-bar-offer" aria-label="Frontier rumor card">` +
      `<p class="k-sentence sx-bar-offer__state">${escapeHtml(offer.kindLabel)} · ${entitySpanHtml('sector:' + offer.sectorId, escapeHtml(offer.sectorName))} search area · ${fmt(offer.price)} cr.</p>` +
      `<p class="k-sentence sx-bar-offer__warning">Approximate bearing only — no waypoint or automatic discovery.</p>` +
      offerWord(`data-buy-frontier-rumor="${escapeHtml(offer.id)}"`, `Buy rumor card · ${fmt(offer.price)} cr`) +
    `</section>`;
  }

  // Open with the room's rumour. Keep it beside a barkeep's answer, with the same Chart
  // button (and galaxy-map handler) the expedition strip below uses.
  function barRumourHtml(state) {
    const rumour = saidText ? pendingBarRumour : barRumourFor(sid(), state?.simTime);
    if (!rumour || !rumour.sectorId) return '';
    const line = saidText === rumour.line ? '' : `${escapeHtml(rumour.line)} `;
    return `<section class="sx-bar-offer" aria-label="Bar rumour">` +
      `<ul><li class="k-sentence">${line}<button type="button" ${stationControlAttrs('expedition-chart')} class="k-word k-word--fine sx-bar-offer__chart" data-expedition-sector="${escapeHtml(rumour.sectorId)}" aria-label="Chart ${escapeHtml(rumour.placeName || rumour.sectorId)}">${stationControlLabel('expedition-chart')}</button></li></ul>` +
    `</section>`;
  }

  // One physical expedition a jump out stands under the jobs, a different one every ten minutes; its key opens the
  // chart on its sector. The barkeep tells the rest.
  const roadsideOf = (state) => {
    const desk = state?.factionPresence?.desk;
    return desk?.stationId === sid() ? desk.lead || null : null;
  };
  function expeditionLeadHtml(state) {
    const info = stationInfo(state, sid());
    const rows = expeditionBarRumorRowsForSector(info && info.sectorId, info && info.neighbors, sid());
    const row = rows[Math.floor((Number(state.simTime) || 0) / 600) % rows.length];
    return !row ? '' :
      `<li class="k-row k-row--static sx-lead">` +
        `<span class="sx-lead__body"><span class="k-row__name sx-lead__t">${escapeHtml(row.title)}</span></span>` +
        `<button type="button" ${stationControlAttrs('expedition-chart')} class="k-word k-word--fine sx-lead__go" data-expedition-sector="${escapeHtml(row.sectorId)}" aria-label="Chart ${escapeHtml(row.title)}">${stationControlLabel('expedition-chart')}</button>` +
      `</li>`;
  }

  function tethysRumorGuidanceHtml(state) {
    const guidance = tethysRumorGuidance(state, sid());
    if (!guidance) return '';
    return `<section class="sx-bar-offer" aria-label="Quiet Traffic Lead guidance">` +
      `<p class="k-sentence sx-bar-offer__state"><span class="k-good">Quiet Traffic Lead added.</span> Tethys holds a broad amber search area. Select the ring, fly it manually, and pulse the scanner.</p>` +
      offerWord('data-open-tethys-rumor-map aria-label="Open Tethys search map for the Quiet Traffic Lead"', 'Open Tethys search map') +
    `</section>`;
  }

  function dossArchiveMapOfferHtml(state, contact) {
    if (!contact || contact.id !== DOSS_ARCHIVE_CONTACT_ID || !dossArchiveMapOffer(state)) return '';
    return `<section class="sx-bar-offer" aria-label="Doss archive cross-reference">` +
      `<p class="k-sentence sx-bar-offer__state"><span class="k-good">Archive cross-reference.</span> The Candle Fleet is a map reference only. It does not set a course or create a mission.</p>` +
      offerWord('data-open-doss-archive-map aria-label="Open the system map at The Candle Fleet archive cross-reference"', 'Open Candle Fleet map') +
    `</section>`;
  }

  // Unlike the legacy Doss string template above, this new case surface is composed from semantic
  // nodes so all copy stays text and the map-only control has an explicit accessible name.
  function appendVonnFreightLossMapOffer(state, contact) {
    if (!contact || contact.id !== VONN_FREIGHT_CONTACT_ID || !vonnFreightLossMapOffer(state)) return;
    const mount = stageEl.querySelector('.sx-talk');
    if (!mount || mount.querySelector('[data-vonn-freight-loss-map-offer]')) return;
    const offer = document.createElement('section');
    offer.className = 'sx-bar-offer';
    offer.setAttribute('data-vonn-freight-loss-map-offer', '');
    offer.setAttribute('aria-label', 'Sker-Run freight wreck');
    const stateLine = document.createElement('p');
    stateLine.className = 'k-sentence sx-bar-offer__state';
    const heading = document.createElement('span');
    heading.className = 'k-good';
    heading.textContent = 'Verified wreck marker. ';
    const copy = document.createElement('span');
    copy.textContent = 'Evidence marker only — opens the system map and does not set a course or create a mission.';
    stateLine.append(heading, copy);
    const foot = document.createElement('ul');
    foot.className = 'k-words k-words--row sx-bar-offer__foot';
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'k-word k-word--emph k-word--primary sx-bar-offer__verb';
    markStationControl(button, 'open-wreck-map');
    button.setAttribute('data-open-vonn-freight-loss-map', '');
    button.textContent = stationControlLabel('open-wreck-map');
    button.setAttribute('aria-label', 'Open the system map at the verified Sker-Run freight wreck.');
    item.append(button);
    foot.append(item);
    offer.append(stateLine, foot);
    mount.appendChild(offer);
  }

  // ---------- rail: who is here tonight ----------
  function renderRail(state) {
    const list = contacts(state);
    if (!list.length) {
      // Empty tells a tiny story (the contracts board's shape): why it is quiet and a way out.
      railEl.innerHTML = `<p class="k-caps">Here tonight</p>`;
      const quiet = document.createElement('div');
      railEl.appendChild(quiet);
      mountDataState(quiet, 'empty', {
        code: 'BAR_QUIET',
        compact: true,
        headline: 'Nobody in tonight.',
        fills: 'The regulars arrive with the day shift. The ones worth talking to arrive after a job makes you worth the hello.',
        verb: {
          label: 'Open the Chart',
          onActivate: () => openGalaxyMap(ctx, { focus: MAP_FOCUS.SYSTEM, source: 'bar-empty' }),
        },
      });
      dressRail();
      return;
    }
    if (!selectedId) selectedId = firstToSpeak(state, list).id;
    railEl.innerHTML =
      `<p class="k-caps">Here tonight</p>` +
      `<ul class="k-words sx-bar__rows">` +
      list.map((c) => {
        const on = c.id === selectedId;
        const met = stationRegularRecognition(state, c);
        return (
          `<li><button type="button" ${stationControlAttrs('contact')} class="k-word k-word--emph sx-bar-row${on ? ' is-active' : ''}" data-contact="${escapeHtml(c.id)}" role="tab" aria-selected="${on}"${on ? ' aria-current="true"' : ''} tabindex="${on ? 0 : -1}">` +
            `${c.memoryGlyph ? `<span aria-label="Contact record">${escapeHtml(c.memoryGlyph)}</span> ` : ''}${escapeHtml(c.name || 'Contact')}` +
            `<span class="k-word-sub sx-bar-row__role">${escapeHtml(met.band === 'new' ? roleLabel(c) : `${roleLabel(c)} · ${met.label}`)}</span>` +
          `</button></li>`
        );
      }).join('') +
      `</ul>`;
    dressRail();
  }

  // ---------- stage: the conversation ----------
  function renderStage(state) {
    const c = selected(state);
    if (!c) {
      mountDataState(stageEl, 'empty', {
        code: 'BAR_EMPTY',
        headline: 'The bar is empty tonight.',
        fills: 'Everyone who drinks at a port this thin is out earning. Busier stations keep their regulars past second bell.',
        verb: {
          label: 'Open the Chart',
          onActivate: () => openGalaxyMap(ctx, { focus: MAP_FOCUS.SYSTEM, source: 'bar-empty' }),
        },
      });
      dressStage();
      return;
    }
    const memory = stationContactMemoryFor(state, c.id);
    let memLine = '';
    try {
      // A regular you have met speaks their advanced line first — the visit ladder answers
      // with what changed since last time; the flat memory sentence stays the fallback.
      // Before either, the one thing you did that they have been waiting to mention.
      memLine = castPendingLine(state, c) || barRegularStoryLine(c, state, sid())
        || stationContactMemoryLine(memory, c.line) || c.line || '';
    } catch (_) { memLine = c.line || ''; }
    // A contact with something to say about the pilot says it first, even if you have met before.
    if (c.deedId || c.trackerId) memLine = c.line;
    const choices = (() => { try { return getChoices(c.role, c) || []; } catch (_) { return []; } })();

    stageEl.innerHTML =
      `<div class="sx-talk">` +
        `<header class="sx-talk__head">` +
          `<div class="sx-talk__id">` +
            `<p class="k-caps sx-talk__role">${escapeHtml(roleLabel(c))}</p>` +
            `<h2 class="k-display k-t-title sx-talk__name">${escapeHtml(c.name || 'Contact')}</h2>` +
            (memLine ? `<p class="k-sentence sx-talk__memory">${escapeHtml(memLine)}</p>` : '') +
          `</div>` +
          `<span class="sx-talk__avatar" data-bigpic aria-hidden="true"></span>` +
        `</header>` +
        `<p class="k-sentence k-sentence--emph sx-talk__reply${saidText ? ' is-said' : ' is-idle'}">` +
          `${escapeHtml(saidText || c.approach || '')}` +
        `</p>` +
        barRumourHtml(state) +
        `<ul class="k-words sx-talk__choices" aria-label="What you can ask">` +
          (choices.length
            ? choices.map((ch) => `<li><button type="button" ${stationControlAttrs('choice')} class="k-word k-word--emph sx-choice" data-choice="${escapeHtml(ch.id)}"${ch.disabled ? ` disabled title="${escapeHtml(ch.reason || '')}"` : ''}>${escapeHtml(ch.label)}</button></li>`).join('')
            : `<li class="k-sentence sx-muted">They have nothing to say.</li>`) +
        `</ul>` + campaignHandoffHtml(state) + firstShiftMarketHtml(state) + missionOfferHtml(state) + frontierRumorOfferHtml() + tethysRumorGuidanceHtml(state) + dossArchiveMapOfferHtml(state, c) +
      `</div>`;

    appendVonnFreightLossMapOffer(state, c);

    // The pane has one loud verb. While a usable offer stands under the words with its own primary
    // key (an accept, a buy, a map) that key is the primary and the reply list stays quiet; otherwise
    // the reply the cursor is on is the bar's talk action. A blocked offer verb is not a usable
    // action, so the replies keep the loud key instead of leaving the pane with none. 
    const talkEl = stageEl.querySelector('.sx-talk');
    if (talkEl) {
      talkEl.classList.toggle('is-asking',
        !talkEl.querySelector('.sx-bar-offer__verb:not(:disabled)'));
    }

    // Told exactly once per dock, and only when the line is on a live screen (not a hidden cache).
    if (c.deedId && el.isConnected !== false
      && !(el.closest && el.closest('[hidden]'))
      && stageEl.querySelector('.sx-talk__memory')) {
      tellBarDeedOnce(state, c, deedSession, sid());
    }

    const big = stageEl.querySelector('[data-bigpic]');
    if (big) {
      // The chair is a place, not a face: show the barkeep who serves it.
      const portraitContact = c.canonicalKey === 'eris_choir_chair'
        ? contacts(state).find((contact) => contact.role === 'barkeep' && contact.id !== c.id) || c
        : c;
      try { mountContactPortrait(big, portraitContact, { className: 'sx-portrait sx-portrait--lg', size: 1024, eager: true }); } catch (_) {}
    }
    dressStage();
    composeStage(c);
  }

  /** The waveform under the name; a fresh line is typed while the bars speak; labels resolve. */
  function composeStage(c) {
    if (dial) { try { dial.dispose(); } catch (_) {} dial = null; }
    if (wave) { wave.dispose(); wave = null; }
    if (stopType) { stopType(); stopType = null; }
    for (const stop of stopDecrypt.splice(0)) stop();
    const idEl = stageEl.querySelector('.sx-talk__id');
    const nameEl = stageEl.querySelector('.sx-talk__name');
    if (idEl && nameEl) {
      // the voice on the person: the Waveform drawn on an open arc anchored to the portrait's speaking side (never
      // closing round the head), its bars the line's own envelope, labelled by the spoken line through a leader
      // that runs level from the last glyph and elbows at 45 degrees to the arc's track
      const lineEl = stageEl.querySelector('.sx-talk__reply.is-said') || stageEl.querySelector('.sx-talk__memory') || stageEl.querySelector('.sx-talk__reply');
      const lineText = String((lineEl ? lineEl.textContent : c.line) || '');
      // the leader labels the voice, so it anchors to the same line whose envelope the bars carry —
      // at rest that is the memory (her opening words ride in it); once she speaks, the said line
      const spokenEl = lineEl || stageEl.querySelector('.sx-talk__memory') || nameEl;
      const avatar = stageEl.querySelector('[data-bigpic]');
      try {
        const sr = stageEl.getBoundingClientRect();
        const ar = avatar ? avatar.getBoundingClientRect() : null;
        // the words' own extent (a range over the text), not the element's box
        let mr = spokenEl.getBoundingClientRect();
        try { const rg = document.createRange(); rg.selectNodeContents(spokenEl); const rr = rg.getBoundingClientRect(); if (rr.width > 0) mr = rr; } catch (_) { /* the box stands in */ }
        // the voice arc draws in the stage's own css px (its viewBox is clientWidth x clientHeight); at 1440p the
        // shell is zoomed and rects come back in zoomed px, so every rect offset is divided by the zoom
        const z = stageEl.offsetWidth > 0 ? sr.width / stageEl.offsetWidth : 1;
        // On a phone this reserved-chair row has long copy over the barkeep portrait;
        // its decorative arc otherwise paints across the words.
        const chairArcFits = c.canonicalKey !== 'eris_choir_chair' || sr.width / z >= 500;
        if (chairArcFits && ar && ar.width > 120 * z && sr.width > 0) {
          const compact = sr.width / z < 1000;
          const cx = (ar.left - sr.left + ar.width * 0.48) / z;
          const cy = (ar.top - sr.top + ar.height * 0.44) / z;
          const r = (ar.width * 0.42) / z;
          const speak = createVoiceArc(stageEl, { text: lineText, cx, cy, r, bars: compact ? 48 : 64, leaderFrom: { x: (mr.right - sr.left) / z, y: (mr.top - sr.top + mr.height / 2) / z } });
          if (speak) {
            wave = { speak() {}, idle() {}, dispose() { speak.dispose(); } };
            // B1: the replies as a dial on her voice arc — one tick per reply on a short arc
            // concentric with the voice (outside her bars, in the dark glass), a bone cursor
            // swinging on the existing dial.focus wiring, focus previewing the reply's own
            // envelope against hers with her standing tick leaning warm or cold. Commit
            // re-renders the stage, so her answer becomes the voice (lineText above).
            try {
              const btns = [...stageEl.querySelectorAll('.sx-talk__choices [data-choice]')];
              dial = createReplyDial(speak, {
                replies: btns.map((b) => b.textContent || ''),
                leans: btns.map((b) => leanForChoice(b)),
                focus: currentChoiceIndex(),
                onHover: (i) => previewChoice(i),
                onPick: (i) => { const t = choiceBtns()[i]; if (t && !t.disabled) t.click(); else previewChoice(i); },
                onTurn: (dir) => previewChoice(currentChoiceIndex() + dir),
              });
            } catch (_) { dial = null; }
          }
        }
      } catch (_) { wave = null; }
    }
    const firstChoice = stageEl.querySelector('.sx-choice');
    if (firstChoice) firstChoice.classList.add('is-current');
    const reply = stageEl.querySelector('.sx-talk__reply');
    if (reply && saidText && saidText !== spokenText && !reducedMotion()
      && !firstShiftAnswer && !campaignHandoffAnswer) {
      spokenText = saidText;
      const text = reply.textContent;
      const ms = Math.min(6000, 300 + text.length * 22);
      if (wave) wave.speak(ms);
      stopType = typewriter(reply, text, { cps: 46, onDone: () => { if (wave) wave.idle(); stopType = null; } });
    } else if (!saidText) spokenText = null;
    if (reducedMotion()) return;
    const targets = [...stageEl.querySelectorAll('.sx-talk__role, .sx-choice')].filter(Boolean);
    targets.forEach((node, i) => { const text = node.textContent; if (text) stopDecrypt.push(decrypt(node, text, { duration: 220, delay: 40 + i * 40 })); });
  }

  // ---------- who runs this place: one standing line, one thing to do about it ----------
  let deskDrawn = '';
  const deskOf = (state) => {
    const desk = state?.factionPresence?.desk;
    return desk?.line && desk.stationId === sid() ? desk : null;
  };
  // the desk answers from the simulation, a beat after the press: redraw only when its words change
  function followDesk(state) {
    if (!visible || JSON.stringify(deskOf(state)) === deskDrawn) return;
    renderAll(state);
  }
  function deskHtml(state) {
    const desk = deskOf(state);
    deskDrawn = JSON.stringify(desk);
    if (!desk) return '';
    const { action } = desk;
    return `<div class="sx-bar__desk"><p class="k-caps">Run by ${escapeHtml(desk.name)}</p>` +
      `<p class="k-sentence">${escapeHtml(desk.line)}</p>` +
      (action ? `<button type="button" ${stationControlAttrs('faction-desk')} class="k-word k-word--fine sx-lead__go" data-desk="${escapeHtml(action.id)}"${action.reason ? ' disabled' : ''}>${escapeHtml(action.label)}</button>` : '') +
      (action?.reason ? `<p class="k-row__sub">${escapeHtml(action.reason)}</p>` : '') + '</div>';
  }

  // ---------- leads: intel + survey + board jobs ----------
  function renderLeads(state) {
    const c = selected(state);
    const stationId = sid();
    let tags = [];
    try { tags = (c ? barContactIntelTags(c, state, stationId) : []) || []; } catch (_) { tags = []; }
    let survey = null;
    try { survey = availableSurveyOffer(state, stationId); } catch (_) { survey = null; }
    let leads = [];
    let boardCount = 0;
    try { const all = missionBoardSlots(state, stationId) || []; boardCount = all.length; leads = all.slice(0, 2); } catch (_) { leads = []; }
    const held = openingJob(state);
    const credits = Math.max(0, Math.floor(Number(state && state.player && state.player.credits) || 0));

    const intelHtml = tags.length
      ? `<ul class="k-rows sx-intel__rows">${tags.map((t) =>
          `<li class="k-row k-row--static sx-intel sx-intel--${escapeHtml(t.kind || 'info')}"><span class="k-row__name">${escapeHtml(t.label)}</span><span class="k-row__sub">${escapeHtml(t.text)}</span></li>`).join('')}</ul>`
      : `<p class="k-sentence sx-muted">Nothing worth repeating yet.</p>`;

    const surveyRow = survey
      ? `<li class="k-row k-row--static sx-lead sx-lead--survey">` +
          `<span class="sx-lead__body"><span class="k-row__name sx-lead__t">${entitySpanHtml('sector:' + survey.sectorId, escapeHtml(survey.sectorName))}</span>` +
            `<span class="k-row__sub sx-lead__s">${escapeHtml(surveyOfferLabel ? (surveyOfferLabel(survey) || 'Nav data') : 'Nav data')}</span></span>` +
          `<button type="button" ${stationControlAttrs('buy-survey')} class="k-word k-word--fine sx-lead__go" data-survey="${escapeHtml(survey.sectorId)}"${credits >= survey.price ? '' : ' disabled'}>${stationControlLabel('buy-survey')} · ${fmt(survey.price)} cr</button>` +
        `</li>`
      : '';

    const leadRow = (m) => `<li class="k-row k-row--static sx-lead">` +
        `<span class="sx-lead__body"><span class="k-row__name sx-lead__t">${entitySpanHtml('contract:' + mid(m), escapeHtml(m.title || 'Contract'))}</span>` +
          `<span class="k-row__sub sx-lead__s">${fmt(rewardOf(m))} cr</span></span>` +
        `<button type="button" ${stationControlAttrs('inspect-lead')} class="k-word k-word--fine sx-lead__go" data-inspect="${escapeHtml(String(mid(m)))}">${stationControlLabel('inspect-lead')}</button>` +
      `</li>`;

    // Something waiting beside the lane outranks a wreck one jump out.
    const roadside = roadsideOf(state);
    const nearRow = roadside
      ? `<li class="k-row k-row--static sx-lead">` +
          `<span class="sx-lead__body"><span class="k-row__name sx-lead__t">${escapeHtml(roadside.title)}</span>` +
            `<span class="k-row__sub sx-lead__s">${fmt(roadside.payCr)} cr</span></span>` +
          `<button type="button" ${stationControlAttrs('mark-lead')} class="k-word k-word--fine sx-lead__go" data-mark-lead aria-label="Mark ${escapeHtml(roadside.title)}">${stationControlLabel('mark-lead')}</button>` +
        `</li>`
      : '';
    const [first = '', ...others] = leads.map(leadRow);
    const rowsHtml = first + nearRow + others.join('') + surveyRow + (nearRow ? '' : expeditionLeadHtml(state));
    leadsEl.innerHTML = deskHtml(state) +
      `<p class="k-caps">Leads</p>` +
      (rowsHtml
        ? `<ul class="k-rows sx-lead__rows">${rowsHtml}</ul>`
        : `<p class="k-sentence sx-muted">${held ? `${escapeHtml(playerFacingContractTitle(held))}. It is already yours.`
          : `No leads on the board${survey ? '' : ' and no survey data for sale here'}.`}</p>`) +
      // the board verb carries the board's count; the intel facts live on the Missions tab (the count is
      // the one that matters here, so it rides the verb instead of a block of its own)
      `<ul class="k-words k-words--row sx-bar__foot"><li><button type="button" ${stationControlAttrs('open-board')} class="k-word k-word--fine sx-bar__log" data-log>${stationControlLabel('open-board')}${boardCount > 0 ? ` <small class="sx-bar__log-n">· ${boardCount}</small>` : ''}</button></li><li><button type="button" ${stationControlAttrs('play-manifest')} class="k-word k-word--fine" data-play-manifest aria-label="Play cards — Manifest">${stationControlLabel('play-manifest')}</button></li></ul>` +
      `<div class="sx-bar__intel" hidden><p class="k-caps sx-intel__head">Intel</p>${intelHtml}</div>`;
    dressLeads();
    leadsEl.querySelector('.sx-lead')?.classList.add('is-current');
  }

  // the spine runs from the first heading's cap line to twelve px under the board key: never bare past the rail
  function seatSpine() {
    try {
      const hang = el.querySelector('.sx-bar__hang');
      const first = railEl.querySelector('.k-caps') || railEl;
      // the board key alone (a selector list would return lead 1's own button first)
      const last = leadsEl.querySelector('[data-station-control="open-board"]') || leadsEl.querySelector('.sx-bar__log') || leadsEl;
      if (!hang || !first || !last) return;
      const hr = hang.getBoundingClientRect();
      // css px: rects are zoomed at 1440p, scrollTop and the custom properties are not
      const z = hang.offsetWidth > 0 ? hr.width / hang.offsetWidth : 1;
      const top = (first.getBoundingClientRect().top - hr.top) / z + hang.scrollTop;
      // never past the rail's visible box: the fade completes inside it instead of being cut by the scroll edge
      const bottom = Math.min((last.getBoundingClientRect().bottom - hr.top) / z + hang.scrollTop + 12, hang.scrollTop + hang.clientHeight - 1);
      hang.style.setProperty('--bar-spine-top', `${Math.round(top)}px`);
      hang.style.setProperty('--bar-spine-h', `${Math.max(0, Math.round(bottom - top))}px`);
      // the contacts' minor ticks: one lands on the Hand's row
      const rows = railEl.querySelector('.sx-bar__rows');
      const chosen = rows && rows.querySelector('.sx-bar-row.is-active, .sx-bar-row[aria-selected="true"], .sx-bar-row[aria-current="true"]');
      if (rows && chosen) {
        const rrRect = rows.getBoundingClientRect(); const crRect = chosen.getBoundingClientRect();
        const rr = { top: rrRect.top / z }; const cr = { top: crRect.top / z, height: crRect.height / z };
        const armY = Math.floor(cr.top + cr.height / 2);
        const top0 = Math.round(rr.top);
        rows.style.setProperty('--bar-tick-y', `${(((armY - top0) % 8) + 8) % 8}px`);
        chosen.style.setProperty('--bar-arm-y', `${armY - Math.round(cr.top)}px`);
      }
    } catch (_) { /* cosmetic */ }
  }
  // A redraw replaces the control under the pad: land on the same one, or its nearest neighbour.
  const keepingFocus = (render) => renderKeepingFocus(el, render, {
    keys: ['data-desk', 'data-choice', 'data-contact', 'data-station-control', 'data-entity'],
    fallback(at, neighbour) {
      // the answer just given holds focus as text, and its redrawn copy has to be made focusable again
      const reply = at.classList.contains('sx-talk__reply') && stageEl.querySelector('.sx-talk__reply');
      if (reply) { reply.setAttribute('tabindex', '-1'); return reply; }
      return neighbour || leadsEl.querySelector('button:not([disabled])');
    },
  });
  function renderAll(state) { keepingFocus(() => renderAllBody(state)); }
  function renderAllBody(state) {
    if (pendingAsk && (sid() !== pendingAsk.stationId || !state.ui?.docked)) clearPendingAsk();
    renderRail(state); renderStage(state); renderLeads(state); seatSpine();
    if (typeof requestAnimationFrame === 'function') requestUiFrame(seatSpine);
    // the hang is the tab body's scroll window: its fold and extent cursor follow every re-render's
    // height, so the foot's board verbs dissolve under the rim ("more below") instead of standing
    // there guillotined mid-glyph (bench 1440x900)
    syncScrollExtent(railEl.closest('.sx-bar__hang') || railEl);
    // Arrival (ORRERY §3.5): on show, the regulars file in and the conversation rises; a later
    // refresh (a contact picked, a mission accepted) is silent. The rail's measured caps head and
    // the leads' board key stay still so the spine seats on resting ink.
    if (arriving && !reducedMotion()) {
      arriving = false;
      const units = [
        ...railEl.querySelectorAll('.sx-bar__rows > li'),
        ...stageEl.children,
      ].filter(Boolean);
      stagger(units, { base: 60, step: 40 });
      for (const unit of units) unit.classList.add('orr-rise');
    }
  }

  // ---------- interactions ----------
  function selectContact(id, focus) {
    if (!id || id === selectedId) return;
    clearPendingAsk();
    clearCourierPending();
    handoffEpoch++; selectedId = id; saidText = null;
    pendingCampaignHandoff = null; campaignHandoffAnswer = false;
    pendingFirstShiftMarket = null; firstShiftAnswer = false;
    pendingMissionOffer = null; pendingCinderOffer = null; pendingFrontierRumorOffer = null; pendingBarRumour = null; acceptedMissionId = null;
    const st = ctx.state || {};
    keepingFocus(() => { renderRail(st); renderStage(st); renderLeads(st); });
    if (focus) {
      const word = railEl.querySelector(`[data-contact="${CSS.escape(id)}"]`);
      if (word && typeof word.focus === 'function') word.focus();
    }
    if (ctx.bus) ctx.bus.emit('audio:cue', { id: 'ui_tab' });
  }

  railEl.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-contact]'); if (!b) return;
    selectContact(b.getAttribute('data-contact'), false);
  });
  // one reply is current at rest (the first); the pointer or the focus moves the mark
  const setCurrentChoice = (btn) => {
    for (const b of stageEl.querySelectorAll('.sx-choice.is-current')) if (b !== btn) b.classList.remove('is-current');
    if (btn) btn.classList.add('is-current');
  };
  // the dial and the list are one control: every road to a reply (pointer, wheel, keys, gamepad focus)
  // lands on the button AND swings the dial, so Enter always says the reply the cursor is on
  const choiceBtns = () => [...stageEl.querySelectorAll('.sx-talk__choices [data-choice]')];
  const currentChoiceIndex = () => {
    const btns = choiceBtns();
    const i = btns.findIndex((b) => b.classList.contains('is-current'));
    return i < 0 ? 0 : i;
  };
  function previewChoice(i) {
    const btns = choiceBtns();
    if (!btns.length) return;
    const btn = btns[((i % btns.length) + btns.length) % btns.length];
    setCurrentChoice(btn);
    if (dial) dial.focus(btns.indexOf(btn));
    if (btn && typeof btn.focus === 'function' && document.activeElement !== btn) {
      try { btn.focus({ preventScroll: true }); } catch (_) { btn.focus(); }
    }
  }
  // a farewell or a refusal cools her; a question or an order warms her. Deterministic, from the
  // reply's own id and words; the dial leans her standing tick with it.
  const COLD_REPLY_RE = /(bye|farewell|safe flying|not interested|dismiss|clean\b|leave|never mind|no thanks|enough|threat|pay up|\blie\b)/i;
  const leanForChoice = (btn) => (COLD_REPLY_RE.test(`${btn.getAttribute('data-choice') || ''} ${(btn.textContent || '')}`) ? -1 : 1);
  // A newly rendered choice can appear under a stationary pointer after the
  // answer is revealed. Do not move focus back to it until the pointer moves.
  let awaitingPointerMove = false;
  stageEl.addEventListener('pointermove', (ev) => {
    if (!awaitingPointerMove) return;
    awaitingPointerMove = false;
    const b = ev.target && ev.target.closest && ev.target.closest('.sx-choice');
    const i = b ? choiceBtns().indexOf(b) : -1;
    if (i >= 0) previewChoice(i);
  });
  stageEl.addEventListener('pointerover', (ev) => {
    if (awaitingPointerMove) return;
    const b = ev.target && ev.target.closest && ev.target.closest('.sx-choice');
    if (!b) return;
    const i = choiceBtns().indexOf(b);
    if (i >= 0) previewChoice(i);
    else setCurrentChoice(b);
  });
  stageEl.addEventListener('focusin', (ev) => {
    const b = ev.target && ev.target.closest && ev.target.closest('.sx-choice');
    if (!b) return;
    setCurrentChoice(b);
    if (dial) dial.focus(choiceBtns().indexOf(b));
  });
  stageEl.addEventListener('keydown', (ev) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const t = ev.target;
    if (isTextEntryTarget(t)) return;
    const btns = choiceBtns();
    // arrows walk the dial (it wraps: dials turn round); Home/End jump its ends; Enter says it natively
    if (t && t.closest && t.closest('.sx-choice')) {
      const cur = btns.indexOf(t.closest('.sx-choice'));
      if (cur < 0) return;
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') { ev.preventDefault(); previewChoice(cur + 1); }
      else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') { ev.preventDefault(); previewChoice(cur - 1); }
      else if (ev.key === 'Home') { ev.preventDefault(); previewChoice(0); }
      else if (ev.key === 'End') { ev.preventDefault(); previewChoice(btns.length - 1); }
    }
  });
  railEl.addEventListener('keydown', (ev) => {
    const words = [...railEl.querySelectorAll('[data-contact]')];
    const cur = words.indexOf(ev.target.closest('[data-contact]'));
    if (cur < 0 || !words.length) return;
    let next = -1;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') next = (cur + 1) % words.length;
    else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') next = (cur - 1 + words.length) % words.length;
    else if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = words.length - 1;
    else return;
    ev.preventDefault();
    selectContact(words[next].getAttribute('data-contact'), true);
  });

  stageEl.addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-campaign-handoff]')) {
      if (!visible || selected(ctx.state || {})?.canonicalKey !== 'kessler') return;
      const action = pendingCampaignHandoff;
      pendingCampaignHandoff = null;
      if (!takeHeliosCampaignAction(ctx, sid(), action)) {
        saidText = 'The contract changed. Ask Kessler again for the current route.';
      } else if (action.kind === 'course') {
        saidText = 'Scale 4 course requested. Check the map before launch; plotting does not move your ship or freight.';
      }
      renderStage(ctx.state || {});
      return;
    }
    if (ev.target.closest('[data-first-shift-market]')) {
      if (!visible || selected(ctx.state || {})?.canonicalKey !== 'kessler') return;
      if (!openFirstShiftMarket(ctx, sid(), pendingFirstShiftMarket)) {
        pendingFirstShiftMarket = null;
        saidText = 'The hold or ticket changed. Ask me again before taking this slip to Market.';
        renderStage(ctx.state || {});
      }
      return;
    }
    if (ev.target.closest('[data-open-vonn-freight-loss-map]')) {
      if (openVonnFreightLossMap(ctx) && ctx.bus) ctx.bus.emit('audio:cue', { id: 'ui_open' });
      return;
    }
    if (ev.target.closest('[data-mark-lead]')) {
      const lead = roadsideOf(ctx.state);
      if (!lead || !ctx.bus) return;
      ctx.bus.emit('ui:setCourse', { pos: { x: lead.x, z: lead.z }, label: lead.title, autopilot: false, source: 'station-bar:roadside' });
      ctx.bus.emit('toast', { text: `Marked: ${lead.title}`, kind: 'good', ttl: 3 });
      return;
    }
    const chartButton = ev.target.closest('[data-expedition-sector]');
    if (chartButton) {
      const focusSectorId = chartButton.getAttribute('data-expedition-sector');
      if (focusSectorId && openGalaxyMap(ctx, {
        focus: MAP_FOCUS.GALAXY,
        sectorId: focusSectorId,
        source: 'station-bar:expedition-rumor',
      }) && ctx.bus) ctx.bus.emit('audio:cue', { id: 'ui_open' });
      return;
    }
    if (ev.target.closest('[data-open-doss-archive-map]')) {
      if (openDossArchiveMap(ctx) && ctx.bus) ctx.bus.emit('audio:cue', { id: 'ui_open' });
      return;
    }
    if (ev.target.closest('[data-open-tethys-rumor-map]')) {
      if (openTethysRumorGuidanceMap(ctx, sid()) && ctx.bus) ctx.bus.emit('audio:cue', { id: 'ui_open' });
      return;
    }
    const rumorButton = ev.target.closest('[data-buy-frontier-rumor]');
    if (rumorButton && !rumorButton.disabled) {
      const rumorId = rumorButton.getAttribute('data-buy-frontier-rumor');
      const offer = frontierRumorOffer(ctx.state || {}, sid());
      if (!offer || offer.id !== rumorId) {
        pendingFrontierRumorOffer = null;
        saidText = 'That rumor card is no longer available.';
        renderStage(ctx.state || {});
        return;
      }
      const credits = Math.max(0, Math.floor(Number(ctx.state && ctx.state.player && ctx.state.player.credits) || 0));
      if (credits < offer.price) {
        saidText = `You need ${fmt(offer.price)} cr for that rumor card.`;
        if (ctx.bus) ctx.bus.emit('toast', { text: 'Not enough credits for a rumor card', kind: 'warn', ttl: 3 });
        renderStage(ctx.state || {});
        return;
      }
      if (ctx.bus) {
        ctx.bus.emit('ui:purchaseFrontierRumor', { rumorId, stationId: sid() });
        ctx.bus.emit('audio:cue', { id: 'ui_click' });
      }
      if (frontierRumorOwned(ctx.state || {}, rumorId)) {
        pendingFrontierRumorOffer = null;
        saidText = `${offer.kindLabel} added as an approximate amber search area. You still have to find it.`;
      }
      renderStage(ctx.state || {});
      renderLeads(ctx.state || {});
      return;
    }
    const accept = ev.target.closest('[data-accept-mission]');
    if (accept && !accept.disabled) {
      const missionId = accept.getAttribute('data-accept-mission');
      if (!visible || acceptancePending || pendingMissionOffer?.id !== missionId) return;
      const acceptingEpoch = handoffEpoch;
      const campaignAccept = campaignHandoffAnswer;
      if (campaignAccept && (selected(ctx.state || {})?.canonicalKey !== 'kessler'
        || pendingCampaignHandoff?.kind !== 'offer' || pendingCampaignHandoff.missionId !== missionId
        || !heliosCampaignActionCurrent(ctx.state, sid(), pendingCampaignHandoff))) {
        pendingMissionOffer = null;
        pendingCampaignHandoff = null;
        saidText = 'Job’s changed. Ask Kessler again.';
        renderStage(ctx.state || {});
        return;
      }
      if (campaignAccept) pendingCampaignHandoff = null;
      const cinderAccept = pendingCinderOffer;
      if (cinderAccept && !cinderDepartureOfferCurrent(ctx.state, sid(), selected(ctx.state || {}), pendingCinderOffer)) {
        pendingMissionOffer = null;
        pendingCinderOffer = null;
        saidText = 'Job’s changed. Ask again.';
        renderStage(ctx.state || {});
        return;
      }
      if (cinderAccept) pendingCinderOffer = null;
      const acceptingContact = selectedId;
      const wasAvailable = missionOfferAvailable(ctx.state || {}, missionId);
      if (ctx.bus) ctx.bus.emit('audio:cue', { id: 'ui_accept' });
      // The worker-lane rpc returns the authoritative verdict; the emitted path
      // (main lane) has no ack, so acceptance is verified by re-reading the offer.
      acceptancePending = true;
      let res;
      try { res = await acceptMissionOnLane(ctx.bus, missionId); }
      catch (_) { res = null; }
      finally { acceptancePending = false; }
      if (!visible || selectedId !== acceptingContact || handoffEpoch !== acceptingEpoch) return;
      const laneAccepted = res && res.ok === true && res.emitted !== true;
      const markAccepted = () => {
        acceptedMissionId = missionId;
        pendingMissionOffer = null;
        saidText = `You’ve got the job. Route’s in your log (${BINDINGS.missionLog.label}).`;
      };
      if (wasAvailable && !missionOfferAvailable(ctx.state || {}, missionId)) {
        markAccepted();
      } else if (laneAccepted) {
        markAccepted();
      } else {
        saidText = wasAvailable
          ? 'Mission still pending. Resolve the readiness blocker before accepting.'
          : 'That offer is no longer available.';
      }
      renderStage(ctx.state || {});
      renderLeads(ctx.state || {});
      return;
    }
    if (ev.target.closest('[data-open-mission-log]')) {
      if (ctx.bus) ctx.bus.emit('ui:pushScreen', { id: 'missionLog', source: 'station-bar' });
      return;
    }
    const b = ev.target.closest('[data-choice]'); if (!b || b.disabled) return;
    const st = ctx.state || {};
    const c = selected(st); if (!c) return;
    const choiceId = b.getAttribute('data-choice');
    // A furnace-detail button is minted with the slip's own signature — a hidden screen,
    // a changed contact, or a record that moved on must not answer as current or fire
    // its tracking/navigation intents.
    if (isFurnaceDetailChoice(choiceId)
        && (!visible || !furnaceDetailChoices(st, sid(), c).some(row => row.id === choiceId))) return;
    // Same rule for the Cinder desk: every choice id carries the receipts-and-board
    // signature it was read from, and an out-of-date signature fires no intents.
    if (isCinderDepartureChoice(choiceId)
        && (!visible || !cinderDepartureChoices(st, sid(), c).some(row => row.id === choiceId))) return;
    if (c.canonicalKey === 'kessler' && ['helios_47a_file', 'helios_47a_original'].includes(choiceId)
      && (!visible || !heliosCampaignChoices(st, sid()).some(choice => choice.id === choiceId))) {
      pendingCampaignHandoff = null;
      saidText = 'That file is no longer current. Ask Kessler again.';
      renderStage(st);
      return;
    }
    const choiceEpoch = ++handoffEpoch;
    const choiceStationId = sid();
    // A synchronous intent can hide/reopen the Bar, restore a save or change its contact.
    // Do not execute or commit an answer belonging to the visit that just ended.
    const handoffChoiceCurrent = () => visible && handoffEpoch === choiceEpoch
      && ctx.state === st && sid() === choiceStationId && selected(st)?.id === c.id;
    clearPendingAsk();
    // stationContacts answers only ids it knows as its own ('ceres-return:').
    const [prefix, waiting] = c.id === CERES_RETURN_CONTACT && sid() === CERES_RETURN_STATION
      && choiceId.startsWith('ceres_return_') ? ['ceres-return', 'Kessler looks for the current yard slip.']
      : c.fenceId && choiceId === 'fence_scrub' ? ['fence-scrub', FENCE_SCRUB_WAITING] : [];
    const ask = waiting ? { requestId: `${prefix}:${++barRequestSequence}`, choiceId, contact: c,
      stationId: sid(), waiting } : null;
    if (ask) pendingAsk = ask;
    if (c.canonicalKey === 'eris_choir_chair' && !erisOpenAnnounced) enterErisVisit();
    if (c.canonicalKey === 'eris_choir_chair' && choiceId === 'free_drink') erisLastReply = null;
    if (ctx.bus) {
      emitBarContactChoice(ctx.bus, {
        contactId: c.id, choiceId, stationId: sid(),
        canonicalKey: c.canonicalKey || null, trackerId: c.trackerId || null, name: c.name,
        role: c.role || null, // INF-074: lets contact memory tell barkeeps from merchants
        ...(ask ? { requestId: ask.requestId } : {}),
        ...(c.canonicalKey === 'eris_choir_chair' ? {
          visitId: erisVisitId(), requestId: `eris:${erisVisitId()}:${choiceId}`,
        } : {}),
      });
      ctx.bus.emit('audio:cue', { id: 'ui_click' });
    }
    if (!handoffChoiceCurrent()) return;
    if (c.endgameChoice === 'E' && choiceId === 'accept_next_run') {
      pendingCourier = { ...c, pinStationId: sid() };
    }
    let result = null;
    try { result = buildReply(c.role, choiceId, ctx, sid(), c); } catch (_) { result = null; }
    if (!handoffChoiceCurrent()) return;
    if (result && result.uniqueWreckRumor && ctx.bus) ctx.bus.emit('uniqueWreck:rumorHeard', result.uniqueWreckRumor);
    if (result && result.pinContact) {
      pinnedContact = { ...result.pinContact, pinStationId: sid() };
    }
    let answerText = (result && result.text) || 'They shrug.';
    if (ask) answerText = askAnswer?.requestId === ask.requestId ? askAnswer.text : ask.waiting;
    if (c.canonicalKey === 'eris_choir_chair' && erisLastReply?.visitId === erisVisitId()) {
      answerText = erisLastReply.outcome === 'settled' ? 'There’s your drink.'
        : 'The barkeep cannot pour just now. Try again shortly.';
    }
    if (result?.missionOffer && ctx.bus) ctx.bus.emit('comms:popup', {
      id: `bar-lead:${c.id}:${result.missionOffer.id || choiceId}`,
      sender: c.name || 'Contact', contactId: c.id, text: answerText,
      category: 'story', ttl: Math.max(8, Math.ceil(answerText.length / 18)), persist: true,
    });
    // Popup listeners can synchronously end this visit too. Keep the answer local
    // until that boundary has returned; lifecycle cleanup cannot clear an answer
    // whose handoff/receipt ownership flags have not been committed yet.
    if (!handoffChoiceCurrent()) return;
    saidText = answerText;
    furnaceSaid = !!(result && result.furnaceDetailAnswer);
    pendingCampaignHandoff = result?.campaignHandoff || null;
    campaignHandoffAnswer = result?.campaignHandoffAnswer === true;
    pendingMissionOffer = result && result.missionOffer || null;
    pendingCinderOffer = result?.cinderDepartureOffer || null;
    pendingFirstShiftMarket = result && result.firstShiftMarket || null;
    firstShiftAnswer = !!result?.firstShiftReceipt;
    pendingFrontierRumorOffer = result && result.frontierRumorOffer || null;
    pendingBarRumour = result && result.barRumour || null;
    acceptedMissionId = null;
    awaitingPointerMove = true;
    renderStage(ctx.state || {});
    renderLeads(ctx.state || {});
    // A short viewport may be scrolled down to the selected choice. The new
    // answer is above it, so reveal and focus it only after an explicit choice,
    // never during a passive refresh or when the cached screen is reopened.
    const reply = stageEl.querySelector('.sx-talk__reply');
    if (reply) {
      reply.setAttribute('tabindex', '-1');
      if (typeof reply.focus === 'function') {
        try { reply.focus({ preventScroll: true }); } catch (_) { reply.focus(); }
      }
      if (typeof reply.scrollIntoView === 'function') reply.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });

  leadsEl.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-play-manifest]')) {
      const opponent = selected(ctx.state || {});
      if (!opponent || !ctx.bus) return;
      ctx.state.ui.manifestOpponent = { id: opponent.id, name: opponent.name };
      ctx.bus.emit('ui:pushScreen', { id: 'manifest', source: 'station-bar' });
      return;
    }
    const act = ev.target.closest('[data-desk]');
    if (act && !act.disabled && ctx.bus) {
      const actionId = act.getAttribute('data-desk');
      if (actionId === 'board') ctx.bus.emit('station:navigate', { destination: 'contracts' });
      else ctx.bus.emit('factionDesk:act', { stationId: sid(), actionId });
      ctx.bus.emit('audio:cue', { id: 'ui_click' });
      return;
    }
    const sv = ev.target.closest('[data-survey]');
    if (sv && !sv.disabled) {
      if (ctx.bus) {
        ctx.bus.emit('ui:purchaseSurveyData', { sectorId: sv.getAttribute('data-survey'), stationId: sid() });
        ctx.bus.emit('audio:cue', { id: 'ui_click' });
      }
      setTimeout(() => renderAll(ctx.state || {}), 70);
      return;
    }
    const inspect = ev.target.closest('[data-inspect]');
    if (inspect) {
      if (ctx.bus) {
        ctx.bus.emit('station:navigate', { destination: 'contracts', options: { missionId: inspect.getAttribute('data-inspect') } });
        ctx.bus.emit('audio:cue', { id: 'ui_click' });
      }
      return;
    }
    if (ev.target.closest('[data-log]') && ctx.bus) ctx.bus.emit('station:navigate', { destination: 'contracts' });
  });

  watchEvents();
  watchComms();

  const offRecognition = ['stationContact:changed', 'faction:repChanged'].map((event) => {
    const handler = () => { if (visible) renderAll(ctx.state || {}); };
    ctx.bus?.on(event, handler);
    return () => ctx.bus?.off(event, handler);
  });
  // A slip answer is only honest against the record it was read from. Save transitions
  // and screen swaps retire it — the click-time signature guard covers everything else.
  const offFurnaceLifecycle = ['save:restoring', 'save:loaded'].map((event) => {
    const handler = () => {
      if (!furnaceSaid) return;
      furnaceSaid = false;
      saidText = null;
      if (visible) renderAll(ctx.state || {});
    };
    ctx.bus?.on?.(event, handler);
    return () => ctx.bus?.off?.(event, handler);
  });

  const offErisReceipt = ctx.bus?.on?.('comms:log', (event) => {
    if (sid() !== 'station_eris_margin' || event?.source !== 'eris_choir_chair'
        || (event.outcome !== 'settled' && event.outcome !== 'refused') || event.visitId !== erisVisitId()) return;
    erisLastReply = { visitId: event.visitId, outcome: event.outcome };
    if (event.outcome === 'settled') erisServedVisitId = event.visitId;
    if (!visible) return;
    if (selectedId === 'contact_eris_choir_chair' || selected(ctx.state || {})?.canonicalKey === 'eris_choir_chair') {
      saidText = event.outcome === 'settled' ? 'There’s your drink.'
        : 'The barkeep cannot pour just now. Try again shortly.';
    }
    renderAll(ctx.state || {});
  });
  const offCeresReceipt = ctx.bus?.on?.('comms:log', (event) => {
    if (!visible || !pendingAsk || sid() !== CERES_RETURN_STATION || !ctx.state.ui?.docked
      || selectedId !== CERES_RETURN_CONTACT || event?.source !== 'ceres_shift_return'
      || event.contactId !== CERES_RETURN_CONTACT || event.stationId !== CERES_RETURN_STATION
      || event.requestId !== pendingAsk.requestId || event.choiceId !== pendingAsk.choiceId
      || !['accepted', 'refused'].includes(event.outcome) || typeof event.text !== 'string' || askAnswer) return;
    hearAnswer(event.requestId, event.text);
  });
  const offFenceAnswer = ctx.bus?.on?.('fence:scrubAnswered', (event) => {
    if (!visible || !pendingAsk || askAnswer || event?.requestId !== pendingAsk.requestId
      || selectedId !== pendingAsk.contact.id) return;
    hearAnswer(event.requestId, fenceScrubAnswerText(pendingAsk.contact, event));
  });
  const offAskLoad = ['save:restoring', 'save:loaded'].map((event) => {
    const handler = () => {
      if (pendingAsk && selectedId === pendingAsk.contact.id) saidText = null;
      clearPendingAsk();
    };
    ctx.bus?.on?.(event, handler);
    return () => ctx.bus?.off?.(event, handler);
  });

  // The courier reviews terms now and receives the filed result later, from the sole story owner.
  // Keep that receipt with its speaker instead of lending it to the next generated contact.
  const offCourierReceipt = ctx.bus?.on?.('endgame:chosen', (event) => {
    const courier = pendingCourier;
    if (event?.choice !== 'E' || !courier || !visible || !ctx.state.ui?.docked
      || sid() !== courier.pinStationId || sid() !== 'station_ashcache'
      || selectedId !== courier.id) return;
    pendingCourier = null;
    pinnedContact = { ...courier, endgameResolved: true,
      line: '47-A closed. 47-B pending.', choices: [{ id: 'closed', label: 'Safe flying.' }] };
    saidText = '47-A closed for 1,200 cr. 47-B remains pending. No pardon, no rank. Safe flying.';
    renderAll(ctx.state || {});
  });
  const offCourierLifecycle = ['save:restoring', 'save:loaded', 'game:newGame', 'game:started', 'dock:undocked'].map((event) => {
    const handler = () => {
      clearCourierPending();
      if (pinnedContact?.endgameChoice === 'E') { pinnedContact = null; saidText = null; }
    };
    ctx.bus?.on?.(event, handler);
    return () => ctx.bus?.off?.(event, handler);
  });

  // A campaign or first-shift answer is honest only against the receipts and postings it was
  // read from. Save, run and dock transitions retire the pending handoff and its answer —
  // the click-time staleness guards cover everything else.
  const offCampaignLifecycle = ['save:restoring', 'save:loaded', 'game:newGame', 'game:started', 'dock:undocked'].map((event) => {
    const clear = () => {
      handoffEpoch++;
      acceptedMissionId = null;
      pendingMissionOffer = null;
      pendingCinderOffer = null;
      pendingFirstShiftMarket = null;
      pendingCampaignHandoff = null;
      if (campaignHandoffAnswer) { saidText = null; campaignHandoffAnswer = false; }
      if (firstShiftAnswer) { saidText = null; firstShiftAnswer = false; }
      if (visible) renderAll(ctx.state || {});
    };
    ctx.bus?.on?.(event, clear);
    return () => ctx.bus?.off?.(event, clear);
  });

  return {
    el,
    onShow(c) {
      if (!visible) enterErisVisit();
      visible = true;
      arriving = true;
      renderAll((c || ctx).state || {});
      arriving = false;
    },
    onHide() {
      visible = false;
      if (pendingAsk && selectedId === pendingAsk.contact.id) saidText = null;
      clearPendingAsk();
      clearCourierPending();
      handoffEpoch++;
      acceptedMissionId = null;
      pendingMissionOffer = null;
      pendingCinderOffer = null;
      pendingFirstShiftMarket = null;
      pendingCampaignHandoff = null;
      if (campaignHandoffAnswer) { saidText = null; campaignHandoffAnswer = false; }
      if (firstShiftAnswer) { saidText = null; firstShiftAnswer = false; }
      erisOpenAnnounced = false;
      if (furnaceSaid) { furnaceSaid = false; saidText = null; }
      const leavingVisitId = erisVisitId();
      // A station overlay hides the shell but leaves this tab mounted. Only a real tab
      // departure removes it; defer until the station has swapped its panel.
      queueMicrotask(() => {
        if (!visible && !el.isConnected && Number.isSafeInteger(leavingVisitId)) {
          erisLeftVisitId = leavingVisitId;
          if (selectedId === 'contact_eris_choir_chair' || selected(ctx.state || {})?.canonicalKey === 'eris_choir_chair') saidText = null;
          erisVisitCommand('bar_leave', leavingVisitId);
        }
      });
    },
    refresh(c) { renderAll((c || ctx).state || {}); },
    beat() { followDesk(ctx.state || {}); },
    dispose() {
      visible = false;
      clearPendingAsk();
      clearCourierPending();
      handoffEpoch++;
      if (typeof offCourierReceipt === 'function') offCourierReceipt();
      offCourierLifecycle.forEach((off) => off());
      offCampaignLifecycle.forEach((off) => off());
      if (typeof offCeresReceipt === 'function') offCeresReceipt();
      if (typeof offFenceAnswer === 'function') offFenceAnswer();
      offAskLoad.forEach((off) => off());
      offRecognition.forEach((off) => off());
      offFurnaceLifecycle.forEach((off) => off());
      if (typeof offErisReceipt === 'function') offErisReceipt();
      pinnedContact = null;
      if (typeof offDockDeed === 'function') offDockDeed();
      if (typeof offErisUndock === 'function') offErisUndock();
      if (dial) { try { dial.dispose(); } catch (_) {} dial = null; }
      if (wave) { wave.dispose(); wave = null; }
      if (stopType) { stopType(); stopType = null; }
      for (const stop of stopDecrypt.splice(0)) stop();
    },
  };
}

// The contact's record (contactDeedMemory) prints as a small drawn pip before the name: the bare glyph
// (○ ◐ ● −) set at name size read as a letter O in front of every new face.
const RECORD_BAND = { '○': 'unproven', '◐': 'remembered', '●': 'established', '−': 'strained' };
function barRecordMark(glyph) {
  const band = RECORD_BAND[glyph] || 'unproven';
  return `<span class="sx-bar-row__mark" data-mark="${band}" role="img" aria-label="Record: ${band}"></span>`;
}

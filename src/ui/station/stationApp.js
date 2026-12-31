import { isTextEntryTarget } from '../../input/textEntry.js';
import { stationFrameHtml } from '../views/stationFrames.js';
import { createStationPlaces } from './stationPlaces.js';
import { createStationArrivalPresenter } from './stationArrival.js';
import { createStationLifePresenter } from './stationLife.js';
import { createKiteCornerScreen } from '../orrery/kiteCornerProgram.js';
// src/ui/station/stationApp.js — Field Hardware berth chrome (PQ-194 / P33 shell).
// Docking is an arrival on the lit 3D berth: stencil station name, authority legend, one news
// tape, leftover event/ledger/mechanic strips, destination keys along the bottom edge, Undock as
// the primary key with a readiness light, credits and vitals on a quiet engraved plate. The
// Orbital Command website chrome (opaque header, Facilities sidebar, word-underlines) is retired.
//
// Behaviours carried over unchanged (same exported logic, new surface):
//   · Departure readiness  → Undock reads Ready/Check/Risk; launching while not ready opens a
//     Departure Check with the actual issues + jump-to-fix, then "Launch anyway".
//   · Cargo hold manifest  → the Hold vital opens the manifest (qty + what the station pays).
//   · First-dock handoff   → the opening docked route shows the 3-step guidance as a row of words.
import { createCommandDock } from './dock.js';
import { counterLine } from '../../data/counterLines.js';
import { mountLawFineDesk } from './lawFineDesk.js';
import { autoUpdate, computePosition, flip, offset, shift, size } from '@floating-ui/dom';
import { el } from '../kit/index.js';
import { isPhoneLayout } from '../phoneLayout.js';
import { disabledServiceWhy, disabledVitalActHtml, factionPresenceServiceRows, runFactionPresenceDockAction } from './serviceQuotes.js';
import { decantQuote } from '../../systems/stationServices.js';
import { localizeText } from '../../localization/sourceText.js';
import { stationIcon } from './stationArt.js';
import { createStationEffects, stationMotionAllowed } from './stationEffects.js';
import { playMechanical, stopMechanical, withScreenTransition } from '../deckplate/transition.js';
import { ensureStylesheet } from './stationStyles.js';
import {
  berthSeatDefId, bindReturningPilotSummary, buildDockArrival, finishReturnSummary, writeBerthArrival,
} from '../dockArrival.js';
import { createFactionsScreen } from './screens/factions.js';
import { createMarketScreen } from './screens/market.js';
import { createContractsScreen } from './screens/contracts.js';
import { createShipworksScreen } from './screens/shipworks.js';
import { createIndustryScreen } from './screens/industry.js';
import { createBarScreen } from './screens/bar.js';
import { createLedgerScreen } from './screens/ledger.js';
import { createConcourseScreen } from './screens/concourse.js';
import { buildServiceBundle, munitionsService, stationSaleLot } from './concourseModel.js';
import { SECTORS } from '../../data/sectors.js';
import { stationInfoFor } from '../../systems/missions.js';
import { FACTION_BY_ID as FACTION_REC } from '../../data/factions.js';
import { COMMODITY_BY_ID as CMDTY_REC } from '../../data/commodities.js';
import { commodityDisplayName } from '../commodityNames.js';
import { entitySpanHtml, decorateEntityNode } from '../entityResolver.js';
import { confirm, isConfirmOpen } from '../confirm.js';
import { acceptMissionOnLane } from '../adventureDecisions.js';
import { isHaulerSideLot } from '../../systems/cargoCustody.js';
import { inShipStores } from '../../systems/shipStores.js';
import { supplyRackName } from '../../data/supplyRacks.js';
import {
  holdUnitSellPrice,
  setStationExitOwner,
  stationExitNeedsConfirm,
} from './stationHubModel.js';
import {
  departureRig, departureTrial,
  departureReadinessChips,
  departureReadinessSummary,
  firstDockHandoffVisible,
  firstDockHandoffSteps,
} from './stationDepartureModel.js';
import { bindStationMarkup, markStationControl, stationControlAttrs, stationControlLabel } from './stationBindingMap.js';
import { missionDockAttention } from './missionDockAttention.js';
import { STORE_FLIGHT_SENTENCE } from '../../onboarding/storeSentence.js';
import { yardJobReadout } from './serviceQuotes.js';
import { isChoiceECourierReady } from '../../story/endings/eligibility.js';
import { injectOrreryStation, setVitalDial, vitalDialSvg, vitalValueHtml } from '../orrery/stationLayouts.js';
import { injectOrreryStationTabs } from '../orrery/stationTabsLayouts.js';
import { injectOrreryStationFlat } from '../orrery/stationFlatLayouts.js';
import { injectStationStandard } from '../orrery/stationStandard.js';
import { createStationRow } from '../orrery/stopDial.js';
import { clearTradeExpectation, consumeStationTradeReceipt, TRADE_EXPECTATION_KEY } from './tradeReceipt.js';
import { consumeFitCapabilityMilestone } from '../ship/capabilityMilestone.js';
import { counted, formatCount, pluralWord } from '../numberFormat.js';
import { requestUiFrame, cancelUiFrame } from '../uiFrameClock.js';
import { isChoiceDock, stationArrivalDestination } from '../../presentation/stationBerthStage.js';
import { createCarriedConfirmFence, installCarriedConfirmFence } from '../../core/inputCapture.js';
import { trapOverlayTab } from '../overlayFocusTrap.js';
import { titleCaseWords } from '../../data/contractTitle.js';
import { escapeHtml } from '../views/identity.js';


// The dock's view name for an operation id: identity except the Bar, which reads as Contacts.
const STATION_OPERATION_TO_VIEW = Object.freeze({
  market: 'market', shipworks: 'shipworks', industry: 'industry',
  contracts: 'contracts', factions: 'factions', bar: 'contacts', ledger: 'ledger',
});

export function stationReceiptOverlapsControls(receiptRect, controls) {
  return [...(controls || [])].some((el) => {
    if (!el || typeof el.getBoundingClientRect !== 'function') return false;
    const rect = el.getBoundingClientRect();
    return receiptRect.left < rect.right && receiptRect.right > rect.left
      && receiptRect.top < rect.bottom && receiptRect.bottom > rect.top;
  });
}

const STATION_REC = new Map();
for (const sec of SECTORS) for (const s of (sec.stations || [])) STATION_REC.set(s.id, { station: s, sector: sec });

// Legacy handoff/departure targets → the new destinations.
const TARGET_MAP = {
  market: 'market', hold: 'market', missions: 'contracts', shipyard: 'shipworks',
  outfit: 'shipworks', manufacture: 'industry', factions: 'factions', bar: 'bar', services: null,
  // Ship services (refuel, repair) live on the arrival concourse's Service ship button.
  concourse: 'concourse',
};

// `services` legitimately maps to no destination — services are verbs on the fascia now, not a
// screen. Resolving it through `TARGET_MAP[tab] || 'market'` silently converted that deliberate
// null into "open the Market", which is why the "Launch · safe to undock" handoff step opened the
// commodity list. A target that is a verb resolves to the verb.
const TARGET_ACTION = { services: 'undock' };
// One thing the pilot can do about a refused trade, by the economy's own reason.
const TRADE_REMEDY = Object.freeze({
  credits: 'Buy fewer, or sell something first',
  cargo_full: 'Sell some cargo to make room, then buy again',
  no_cargo: 'Pick a good that is in your hold',
  mission_cargo_locked: 'Deliver the sealed cargo to its job',
  black_market_locked: 'Finish the Quiet entrance delivery first',
  no_stock: 'Pick another good, or come back after restock',
  price_changed: 'Read the new total, then confirm again',
  contamination_refusal: 'Try another station',
  load_changed: 'Read the new total, then confirm again',
  credits_cap: 'Sell a smaller lot',
  untraded: 'Pick a good this station lists',
});
function resolveTarget(tab) {
  const destination = TARGET_MAP[tab] || null;
  if (destination) return { destination };
  const action = TARGET_ACTION[tab] || null;
  return action ? { action } : {};
}

// The sheet set lives in ./stationStyles.js so game boot (main.js) can load it without this
// module's graph. Also called by the in-flight THE SHIP screen (src/ui/ship/shipScreen.js): the
// shared shipworks stage wears .sx-sw* classes styled only by this sheet, so opening F2 before
// the first dock must not wait for a dock to inject it.
export { ensureStylesheet };

// The berth: the player's hull in the station's own dock interior — now drawn by the MAIN renderer
// (src/render/uiStage.js, packet P20) on the world canvas behind this screen, not by a second
// WebGLRenderer inside the panel.
//
// The ScreenManager now asks for the `berth` scene while the station is the top screen and the game's
// own renderer draws it, so there is exactly one GL context on the default route.
//
// This keeps the old object's shape — `show`, `setActive`, `dispose` — because the app calls all
// three from several places and none of them should have to know where the picture comes from.
function createBerth(canvas, ctx) {
  // The panel's own canvas is retired. It stays in the DOM because the layout and the stylesheet
  // both address it, but it never takes a context and never draws; the world is behind the screen.
  if (canvas) {
    canvas.hidden = true;
    canvas.dataset.kStage = 'main-context';
  }
  const stageRequest = () => (ctx && ctx.state && ctx.state.ui ? ctx.state.ui.stageRequest : null);
  return {
    /**
     * Seat the player's live hull. The stage resolves a ship def to its authored whole-ship asset,
     * so the berth shows the ship you actually fly rather than a stand-in.
     */
    show(state, hull) {
      const request = stageRequest();
      if (!request || request.scene !== 'berth') return;
      // Same identity the mechanic line was read from. Not a second living-hull writer.
      const defId = berthSeatDefId(state, hull);
      if (request.hullDefId === defId) return;
      // Re-request rather than mutate. A new request object is the signal: the stage compares the
      // hull it was built for against the hull the live request names and rebuilds on a mismatch,
      // so changing ship changes what is in the berth.
      ctx.state.ui.stageRequest = { ...request, hullDefId: defId, __lastStatus: undefined };
    },
    setActive(destination) {
      const request = stageRequest();
      if (request?.scene !== 'berth') return;
      const covered = destination !== 'concourse';
      if ((request.berthCovered === true) === covered) return;
      request.berthCovered = covered;
      // Bring back the shell's existing plate as soon as the player enters a work door.
      request.__lastStatus = covered ? 'plate' : undefined;
      if (covered) request.onStatus?.('plate');
    },
    dispose() {
      if (canvas) canvas.hidden = true;
    },
  };
}

// The station is four places plus Undock (design/overhaul/08_INTERFACE.md §7): Jobs, Market,
// Shipyard, People — the same four doors, in the same order and words, on the hub and on the rail
// inside every door. Industry, Factions and the Ledger are not places: they stay reachable from the
// links that name them (the Works door when you own works here, a faction link, a receipt) but they
// never stand on the rail. `rail: true` marks the four.
const DESTINATIONS = [
  // Player-facing label is Jobs (contracts is the stable internal rail id + TARGET_MAP alias).
  { id: 'contracts', label: stationControlLabel('contracts'), icon: 'contracts', create: createContractsScreen, rail: true },
  { id: 'market', label: stationControlLabel('market'), icon: 'market', create: createMarketScreen, rail: true },
  { id: 'shipworks', label: stationControlLabel('shipworks'), icon: 'shipworks', create: createShipworksScreen, rail: true },
  { id: 'bar', label: stationControlLabel('bar'), icon: 'people', create: createBarScreen, rail: true },
  { id: 'industry', label: stationControlLabel('industry'), icon: 'industry', create: createIndustryScreen },
  { id: 'factions', label: stationControlLabel('factions'), icon: 'factions', create: createFactionsScreen },
  { id: 'ledger', label: stationControlLabel('ledger'), icon: 'ledger', create: createLedgerScreen },
];
const RAIL_DESTINATIONS = DESTINATIONS.filter((d) => d.rail);
/** The rail's digit keys: 1 Jobs, 2 Market, 3 Shipyard, 4 People — the hub's door keys. */
const RAIL_ORDER = RAIL_DESTINATIONS.map((d) => d.id);

/** The one-line gloss each destination already had in the help pop. The rail speaks the same line.
 *  Sized to complete within the rail's ~36-character caption seat at 1920x1080 (bench 2026-11-14:
 *  longer glosses ellipsised at rest on every tab); the rail plate and aria-label carry the same
 *  line, so nothing is lost to the seat. */
export const STATION_HELP = {
  concourse: ['Concourse', 'Service your ship and choose a door into the station.'],
  market: ['Market', 'Buy and sell cargo.'],
  shipworks: ['Shipyard', 'Fit parts, paint, buy ships.'],
  industry: ['Works', 'Your works at this station.'],
  contracts: ['Jobs', 'Take paid work, then fly it.'],
  factions: ['Factions', 'Standing and unlocks per faction.'],
  bar: ['People', 'Talk to the people here.'],
  ledger: ["Ship's Ledger", 'Keeps what the manifests leave out.'],
};

// Drops a tile's data-sx-quiet-focus once the player acts on it (see the arrival focus below).
function clearQuietFocus(ev) {
  const tile = ev.currentTarget;
  tile.removeAttribute('data-sx-quiet-focus');
  tile.removeEventListener('keydown', clearQuietFocus);
  tile.removeEventListener('blur', clearQuietFocus);
}

/** Put each destination's existing help line on the rail tile, as a sub and as its spoken name. */
export function stampDestinationRail(dockEl, destinations = DESTINATIONS, help = STATION_HELP) {
  if (!dockEl || typeof dockEl.querySelector !== 'function') return [];
  const stamped = [];
  for (const dest of destinations) {
    const line = help?.[dest.id]?.[1];
    if (!line) continue;
    const tile = dockEl.querySelector(`[data-nav="${dest.id}"]`);
    if (!tile) continue;
    const spoken = `${dest.label}. ${line}`;
    if (tile.getAttribute('aria-label') !== spoken) tile.setAttribute('aria-label', spoken);
    const host = tile.parentNode && tile.parentNode.nodeType === 1 ? tile.parentNode : tile;
    let gloss = typeof host.querySelector === 'function' ? host.querySelector(':scope > .sx-tile__gloss') : null;
    if (!gloss && tile.ownerDocument && typeof tile.ownerDocument.createElement === 'function') {
      gloss = tile.ownerDocument.createElement('span');
      gloss.className = 'sx-tile__gloss k-t-fine';
      if (typeof gloss.setAttribute === 'function') gloss.setAttribute('aria-hidden', 'true');
      // The span rides beside the tile, not inside it: the row (ul.sx-dock__group--nav) is the
      // positioned ancestor that reserves the tick lane under the words, and a caption that
      // etches there must anchor to the row, which it cannot do from inside the positioned
      // tile button. The tile's aria-label still speaks the whole line.
      host.appendChild(gloss);
    }
    if (gloss && gloss.textContent !== line) gloss.textContent = line;
    stamped.push({ id: dest.id, line });
  }
  return stamped;
}

// The service verbs used to be dock tiles declared here. They now live on the vital they change
// (Repair on Hull, Refuel on Fuel, Sell on Hold), so each verb is named at its own meter and the
// dock is destinations only. `runAction` still owns the id → service-type mapping.

// ---- state readers ----
function playerEntity(state) {
  return state && state.entities && state.entities.get && state.playerId != null
    ? state.entities.get(state.playerId) : null;
}
function credits(state) { return Math.max(0, Math.round(Number(state && state.player && state.player.credits) || 0)); }
function hullFrac(state) { const s = playerEntity(state); return (s && s.hullMax > 0) ? Math.max(0, Math.min(1, (s.hull || 0) / s.hullMax)) : 1; }
function fuelFrac(state) { const f = state && state.fuel; return (f && f.max > 0) ? Math.max(0, Math.min(1, (f.current || 0) / f.max)) : 1; }
function cargoFrac(state) { const c = state && state.player && state.player.cargo; if (c && (Array.isArray(c.slots) || Number.isFinite(c.slotCount)) && c.slotCount > 0) return Math.max(0, Math.min(1, (Array.isArray(c.slots) ? c.slots.length : 0) / c.slotCount)); return (c && c.capVolume > 0) ? Math.max(0, Math.min(1, (c.usedVolume || 0) / c.capVolume)) : 0; }
// Meter colour is no longer chosen here. A vital carries a data-tone and the sheet owns the hue,
// so the "gain / caution / loss" contract lives in one place instead of being re-picked per meter.

function resolveStation(ctx) {
  if (ctx && ctx.station) {
    return {
      ...ctx.station,
      services: Array.isArray(ctx.station.services) ? ctx.station.services.slice() : [],
    };
  }
  const id = ctx && ctx.state && ctx.state.ui && ctx.state.ui.dockedStationId;
  const rec = id && STATION_REC.get(id);
  // Runtime-registered berths (the claimed Long Berth, GOLD-HOME) never sit in SECTORS —
  // their record lives in STATION_INFO and resolves through the same shape.
  if (!rec) {
    const info = id && stationInfoFor(ctx && ctx.state, id);
    if (info) {
      const fac = FACTION_REC.get(info.factionId);
      return {
        name: info.name || String(id),
        typeLabel: titleCaseWords(info.type || 'berth') + (info.size ? ' · Class ' + info.size : ''),
        factionId: info.factionId || null,
        factionName: fac ? fac.name : '',
        services: Array.isArray(info.services) ? info.services.slice() : [],
      };
    }
    return { name: 'Station', typeLabel: 'Berth', factionName: '', services: [] };
  }
  const s = rec.station;
  const fac = FACTION_REC.get(s.factionId);
  return {
    name: s.name || String(id),
    typeLabel: titleCaseWords(s.type || 'berth') + (s.size ? ' · Class ' + s.size : ''),
    factionId: s.factionId || null,
    factionName: fac ? fac.name : '',
    services: Array.isArray(s.services) ? s.services.slice() : [],
  };
}

function setTextIfChanged(node, value) {
  const next = String(value == null ? '' : value);
  if (node && node.textContent !== next) node.textContent = next;
}

// UI copy is never a command. Sealed freight, fuel cargo and job titles can
// all contain service names. Only the model's explicit destinations may act.
export function departureChipIntent(row) {
  if (!row?.verb) return null;
  if (row.targetScreen) return { screen: row.targetScreen };
  const target = resolveTarget(row.targetTab);
  if (target.action) return { action: target.action };
  if (!target.destination) return null;
  const options = row.tradeMode ? { tradeMode: row.tradeMode, commodityId: row.commodityId }
    : target.destination === 'contracts' ? { focusSurface: 'board' } : {};
  return { destination: target.destination, options, service: row.service };
}

function rememberTradeIntent(set, intentId) {
  if (!(set instanceof Set) || typeof intentId !== 'string' || !intentId) return;
  set.add(intentId);
  while (set.size > 128) set.delete(set.values().next().value);
}

export function createStationApp(rootEl, ctx, opts = {}) {
  bindReturningPilotSummary(ctx && ctx.bus, ctx && ctx.state);
  ensureStylesheet();
  const state = () => (ctx && ctx.state) || {};
  const stationId = () => (state().ui && state().ui.dockedStationId) || null;
  // The host `.screen` is the kit screen; `.sx-app` is a plain wrapper (display: contents) so the
  // regions below sit directly on the kit grid. `app.className` is seeded exactly once (the hub-
  // classes check reads that) and never wiped.
  if (rootEl && rootEl.classList) {
    // No `k-screen`: dropping it takes `#screens .sx-berth.k-screen` out of the cascade in one
    // move, and with it the `padding: 22px 400px 14px 32px` that reserved a hole for a floating
    // vitals panel. The frame owns the regions now (design/frontend/THE_BAR.md).
    rootEl.classList.add('screen', 'sx-berth', 'sx-observatory', 'dp-frame', 'dp-frame--screen', 'orr-station');
    // ORRERY: the shell's composition (vitals as dials, the destination rail's Hand, Undock in bone)
    injectOrreryStation(rootEl.ownerDocument || globalThis.document);
    injectOrreryStationTabs(rootEl.ownerDocument || globalThis.document);
    // Station Standard (design/frontend/STATION_STANDARD.md): organised, legible layer over the above
    injectStationStandard(rootEl.ownerDocument || globalThis.document);
    // the station's flat system: above every sheet, kept last in <head>
    injectOrreryStationFlat(rootEl.ownerDocument || globalThis.document);
    rootEl.dataset.dp = '1';
    rootEl.setAttribute('data-fh-temp', 'docked');
    rootEl.setAttribute('data-fh-register', 'bench');
  }
  const app = document.createElement('div');
  app.className = 'sx-app';
  app.innerHTML = bindStationMarkup(stationFrameHtml());
  rootEl.appendChild(app);
  const places = createStationPlaces(rootEl);

  const berthCanvas = app.querySelector('.sxb-berth__world');
  const berth = createBerth(berthCanvas, ctx);
  const crestName = app.querySelector('.sxb-berth__name');
  const identEl = app.querySelector('.sxb-berth__ident');
  const newsEl = app.querySelector('.sxb-berth__news');
  const eventEl = app.querySelector('.sxb-event');
  const titleBlock = app.querySelector('.sxb-berth');
  // THE DOOR HEAD. Inside a door the head is one slim plate in the hub's own voice: where you are
  // (the station, then the place you are standing in) on the left, your credits and the three
  // readings that matter on the right. The older head furniture — the stencil plate, the news tape,
  // the bay screen and station wire, the vitals dials with their service verbs, the credit line —
  // is hidden in a door by the Station Standard sheet: service lives on the hub's Service strip.
  const doorHeadEl = document.createElement('div');
  doorHeadEl.className = 'sx-dh';
  doorHeadEl.setAttribute('role', 'group');
  doorHeadEl.setAttribute('aria-label', 'Where you are and your account');
  if (titleBlock && typeof titleBlock.insertBefore === 'function') titleBlock.insertBefore(doorHeadEl, titleBlock.firstChild || null);
  else if (titleBlock && typeof titleBlock.appendChild === 'function') titleBlock.appendChild(doorHeadEl);
  let doorHeadSig = '';
  const vitalsEl = app.querySelector('.sxb-vitals');
  const lawFineDesk = mountLawFineDesk(app.querySelector('.sxb-crown'), ctx);
  const creditsEl = app.querySelector('.sxb-purse__value');
  const launchEl = app.querySelector('.sxb-launch');
  const launchStateEl = app.querySelector('.sxb-launch__state');
  const bodyEl = app.querySelector('.sx-screen__body');
  const handoffEl = app.querySelector('.sxb-handoff');
  const popEl = app.querySelector('.sx-pop');
  const helpEl = app.querySelector('.sxb-help');
  const footEl = app.querySelector('.sxb-ops');
  const facilityRailEl = app.querySelector('.of-facility-rail');
  const commsEl = app.querySelector('.sx-comms');
  const commsToggle = app.querySelector('.sx-comms__toggle');
  const commsCount = app.querySelector('.sx-comms__count');
  const commsHistoryEl = app.querySelector('.sx-comms__history');
  const receiptEl = app.querySelector('.sx-receipt');

  // Destinations only. Repair/Refuel/Resupply/Wash used to sit here as tiles carrying their own
  // cost labels, ~600px from the Hull/Fuel/Hold meters that justify them — the same fact stated
  // twice, with the verb detached from its number. They are now attached to their vital, so the
  // dock is a clean tab strip and keeps its ARIA tablist semantics undiluted by toolbar buttons.
  const dock = createCommandDock({
    destinations: RAIL_DESTINATIONS.map((d, i) => ({ ...d, key: String(i + 1) })),
    actions: [],
    onNavigate: (id) => navigate(id),
    onAction: (id) => runAction(id),
    onBack: () => navigate('concourse'),
    allowMotion: () => stationMotionAllowed(state()),
  });
  dock.el.querySelectorAll('.sx-tile').forEach((tile) => {
    tile.classList.add('fh-key', 'fh-key--legend');
  });
  app.querySelector('.sxb-ops__dock').appendChild(dock.el);
  // ORRERY: the destinations stand on a ruled line; the Hand rides it to the open one.
  const dockRail = createStationRow({ row: dock.el.querySelector('.sx-dock__group--nav') });
  let shown = true;
  let seenSideLot = null;

  // The pay receipt and the new board row can reach the station in either
  // order. Prompt once, from the posted row, and leave the main job intact.
  function offerReturnLoad() {
    if (!shown || stationId() !== 'station_coalition' || !state().ui?.docked || isConfirmOpen()) return;
    const posted = () => state().missions?.boards?.[stationId()]?.slots?.find(isHaulerSideLot);
    const lot = posted();
    if (!lot || lot.id === seenSideLot) return;
    seenSideLot = lot.id;
    confirm({
      title: 'Nothing to declare?',
      body: '“The paperwork says eight crates. Funny. I count nine.”\n' + lot.brief,
      confirmLabel: 'Take the crate',
      cancelLabel: 'Leave it',
      danger: true,
      dismissValue: null,
    }).then(async choice => {
      if (choice == null || !shown || !state().ui?.docked || posted()?.id !== lot.id) return;
      if (!choice) {
        ctx.bus.emit('career:origin:decline', { careerId: 'hauler', sideLotOfferId: lot.id });
        return;
      }
      const result = await acceptMissionOnLane(ctx.bus, lot.id);
      if (!result.ok || (result.emitted && !state().missions?.active?.some(isHaulerSideLot))) {
        showReceipt('Hold refused', 'Check cargo space and active jobs', 'The crate is still in Jobs');
      }
    });
  }
  const effects = createStationEffects({ root: rootEl, app, body: bodyEl, dock: dock.el, credits: creditsEl, getState: state });
  // Comms and Help are not places either. The receipt lane (.sx-comms) stays: purchases and
  // payouts still say themselves there; only the two keys leave the foot.
  if (commsToggle) commsToggle.hidden = true;
  if (helpEl) helpEl.hidden = true;
  const commands = { isOpen: false, setEnabled() {}, dispose() {} };

  const screenCache = new Map();
  let activeId = null;
  let stopPopPositioning = null;
  let popCloseTimer = 0;
  let popOpen = false;
  let popFocusFrame = 0;
  let popConfirmFence = null;
  let guideReturnFrame = 0;
  let phoneScrollFrame = 0;
  const refreshTimers = new Set();
  /** Whatever opened the live popover. Exempt from close-on-outside-click by construction. */
  let popAnchor = null;
  let popKind = '';
  let receiptTimer = 0;
  let commsOpen = false;
  let commsUnread = 0;
  let readoutsSignature = '';
  let handoffSignature = '';
  let guideThisDock = false;
  let arrivalRig = null;
  let remedyReturn = null;
  /** @type {null|ReturnType<typeof missionDockAttention>} */
  let lastMissionAttention = null;
  /** One auto-open per dock session so refreshes do not yank the player mid-flow. */
  let attentionAutoOpenedThisDock = false;
  const receiptHistory = [];
  const pendingReceipts = [];
  const subscriptions = [];
  let dockConfirmGuard = null;
  const retiredMarketTradeIntentIds = new Set();
  const shownTradeIntentIds = new Set();

  function scheduleRefresh(delayMs = 60) {
    const id = setTimeout(() => {
      refreshTimers.delete(id);
      if (shown) refresh();
    }, delayMs);
    refreshTimers.add(id);
    return id;
  }

  function clearRefreshTimers() {
    for (const id of refreshTimers) clearTimeout(id);
    refreshTimers.clear();
  }

  function isFocusableControl(node) {
    const connected = node ? (typeof node.isConnected === 'boolean' ? node.isConnected : !!node.parentNode) : false;
    return !!(connected && typeof node.focus === 'function'
      && !node.disabled && !node.hidden && !node.inert
      && node.getAttribute?.('aria-disabled') !== 'true');
  }

  function focusFallbackControl() {
    const candidates = [
      activeId === 'concourse'
        ? (concourseScreen.el.querySelector('.sx-cc-door') || concourseScreen.el.querySelector('.sx-cc-svc__primary'))
        : (dock.el && dock.el.querySelector('.sx-tile.is-active')),
      launchEl,
      app.querySelector('button:not(:disabled)'),
    ];
    for (const node of candidates) {
      if (isFocusableControl(node)) {
        try { node.focus({ preventScroll: true }); } catch (_) { try { node.focus(); } catch (__) {} }
        return;
      }
    }
  }

  // ---------- popover ----------
  function stopFloating() {
    if (stopPopPositioning) { try { stopPopPositioning(); } catch (_) {} }
    stopPopPositioning = null;
  }

  function positionPop(anchorEl) {
    if (!anchorEl || !anchorEl.isConnected || !popOpen || popEl.hidden) return;
    computePosition(anchorEl, popEl, {
      strategy: 'fixed',
      placement: 'bottom',
      middleware: [
        offset(12),
        flip({ padding: 14 }),
        shift({ padding: 14 }),
        size({
          padding: 14,
          apply({ availableWidth, availableHeight, elements }) {
            elements.floating.style.maxWidth = `${Math.max(0, availableWidth)}px`;
            elements.floating.style.maxHeight = `${Math.max(0, availableHeight)}px`;
          },
        }),
      ],
    }).then(({ x, y }) => {
      if (!popOpen || popEl.hidden) return;
      Object.assign(popEl.style, { left: `${x}px`, top: `${y}px` });
    }).catch(() => {});
  }

  function openPop(html, anchorEl, cls) {
    if (popCloseTimer) { clearTimeout(popCloseTimer); popCloseTimer = 0; }
    if (popFocusFrame) { cancelUiFrame(popFocusFrame); popFocusFrame = 0; }
    stopFloating();
    popOpen = true;
    popAnchor = anchorEl || null;
    popKind = cls || '';
    popConfirmFence = createCarriedConfirmFence(['Enter', 'NumpadEnter', 'Space', 'Escape']);
    popEl.inert = false;
    if (popEl.style) popEl.style.pointerEvents = '';
    popEl.removeAttribute?.('aria-hidden');
    popEl.className = 'sx-pop fh-plate fh-plate--raised' + (cls ? ' ' + cls : '');
    popEl.innerHTML = html;
    popEl.hidden = false;
    popEl.setAttribute('role', 'dialog');
    popEl.setAttribute('aria-modal', 'true');
    popEl.setAttribute('aria-label', cls === 'sx-pop--dep' ? 'Departure check' : cls === 'sx-pop--hold' ? 'Cargo manifest' : 'Station details');
    popEl.tabIndex = -1;
    const popSurface = cls === 'sx-pop--dep' ? 'departure-check' : cls === 'sx-pop--hold' ? 'hold-manifest' : 'station-pop';
    app.dataset.activeSurface = popSurface;
    if (rootEl && rootEl.dataset) rootEl.dataset.activeSurface = popSurface;
    positionPop(anchorEl);
    try {
      stopPopPositioning = autoUpdate(anchorEl, popEl, () => positionPop(anchorEl), {
        ancestorResize: true,
        ancestorScroll: true,
        elementResize: true,
        animationFrame: false,
      });
    } catch (_) {
      stopPopPositioning = null;
    }
    // The departure check opens on its primary word synchronously, so Enter / pad A launches and
    // a fix row is one step away without waiting a frame; other popovers focus their first control.
    const focusTarget = () => popEl.querySelector('[data-pop-launch]') || popEl.querySelector('button') || popEl;
    try { focusTarget().focus({ preventScroll: true }); } catch (_) { try { focusTarget().focus(); } catch (__) {} }
    popFocusFrame = requestUiFrame(() => {
      popFocusFrame = 0;
      if (!popOpen || popEl.hidden || !shown) return;
      popEl.classList.add('is-open');
      if (!popEl.contains(document.activeElement)) {
        try { focusTarget().focus({ preventScroll: true }); } catch (_) {}
      }
    });
  }
  function closePop({ immediate = false } = {}) {
    if (!popOpen && (!immediate || popEl.hidden)) return;
    const wasOpen = popOpen;
    popOpen = false;
    popConfirmFence = null;
    if (popFocusFrame) { cancelUiFrame(popFocusFrame); popFocusFrame = 0; }
    if (popCloseTimer) { clearTimeout(popCloseTimer); popCloseTimer = 0; }
    stopFloating();
    const hadFocus = popEl.contains(document.activeElement);
    const returnFocus = hadFocus ? popAnchor : null;
    popAnchor = null;
    popKind = '';
    // Neutralize the outgoing layer immediately so clicks, Escape, or door shortcuts cannot
    // hit or replay transactions inside the fading popover during the 150 ms visual fade.
    popEl.inert = true;
    if (popEl.style) popEl.style.pointerEvents = 'none';
    popEl.setAttribute('aria-hidden', 'true');
    if (helpEl) helpEl.setAttribute('aria-expanded', 'false');
    popEl.classList.remove('is-open');
    const nextSurface = kiteOpen ? 'kite' : (activeId || 'concourse');
    app.dataset.activeSurface = nextSurface;
    if (rootEl && rootEl.dataset) rootEl.dataset.activeSurface = nextSurface;
    if (wasOpen && hadFocus && !isConfirmOpen()) {
      if (isFocusableControl(returnFocus)) {
        try { returnFocus.focus({ preventScroll: true }); } catch (_) { try { returnFocus.focus(); } catch (__) {} }
      } else {
        focusFallbackControl();
      }
    }
    const finalize = () => {
      popEl.hidden = true;
      popEl.innerHTML = '';
      popEl.className = 'sx-pop fh-plate fh-plate--raised';
      popCloseTimer = 0;
    };
    if (immediate) {
      finalize();
      return;
    }
    // reset the variant class too, or the popover stays "findable" (and styled) while hidden
    popCloseTimer = setTimeout(finalize, 150);
  }
  // Close-on-outside-click, defined as a contract rather than a list.
  //
  // This used to carry a hand-written exemption list — [data-act="undock"] and [data-hold] — and
  // anything not on it was closed. A trigger's own handler runs during the same click that then
  // bubbles to here, so any NEW trigger opened a popover and this handler immediately shut it.
  // The help button was exactly that: it opened and closed on one click, which is why the card was
  // unreadable. Two entries on the list meant two people had already hit this and patched only
  // their own trigger.
  //
  // The element that opened the popover is now exempt by construction, whatever it is.
  app.addEventListener('click', (ev) => {
    if (!popOpen) return;
    if (popEl.contains(ev.target)) return;
    if (popAnchor && popAnchor.contains(ev.target)) return;
    closePop();
  });
  popEl.addEventListener('keydown', (ev) => {
    if (!popOpen || isConfirmOpen()) return;
    const isDiscrete = ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar' || ev.key === 'Escape';
    if ((popConfirmFence && popConfirmFence.swallowKeydown(ev)) || (ev.repeat && isDiscrete)) {
      ev.preventDefault();
      ev.stopPropagation();
      return;
    }
    if (trapOverlayTab(popEl, ev)) ev.stopPropagation();
  });
  popEl.addEventListener('keyup', (ev) => {
    if (!popOpen) return;
    if (popConfirmFence && popConfirmFence.swallowKeyup(ev)) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  });
  // Esc closes an open popover and must NOT fall through to the game's exit handler (which would
  // immediately re-open it). Capture-phase on window so we win regardless of where focus sits.
  // With no popover open, Esc falls through normally → exit request → Departure Check.
  const onEscCapture = (ev) => {
    if (!shown || commands.isOpen || isConfirmOpen() || ev.key !== 'Escape') return;
    if (ev.repeat) {
      if (popOpen || commsOpen) {
        ev.stopPropagation();
        ev.preventDefault();
      }
      return;
    }
    if (popOpen) {
      ev.stopPropagation();
      ev.preventDefault();
      closePop();
      return;
    }
    if (commsOpen) {
      ev.stopPropagation();
      ev.preventDefault();
      setCommsOpen(false);
    }
  };
  window.addEventListener('keydown', onEscCapture, true);

  /** The door keys: 1 Jobs, 2 Market, 3 Shipyard, 4 People. True when the key was taken. */
  const handleDigitKey = (ev) => {
    if (!shown || commands.isOpen || isConfirmOpen() || popOpen || kiteOpen) return false;
    if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.repeat) return false;
    const t = ev.target;
    if (isTextEntryTarget(t)) return false;
    const m = /^(?:Digit|Numpad)([1-5])$/.exec(ev.code || '') || /^([1-5])$/.exec(ev.key || '');
    if (!m) return false;
    const n = Number(m[1]);
    if (activeId === 'concourse') return !!concourseScreen.openDoorByKey(n);
    const target = RAIL_ORDER[n - 1];
    if (!target) return false;
    navigate(target);
    return true;
  };
  // In the game the UI input owner stops a modal screen's keys at the document, so they reach the
  // station through the screen's onKey (stationScreen.js), never this window listener: the door
  // keys printed on the hub and the rail did nothing in a real dock. The window listener remains
  // for hosts without that owner (the UI bench).
  const onDigitShortcut = (ev) => {
    if (ev.defaultPrevented) return;
    if (handleDigitKey(ev)) { ev.preventDefault(); ev.stopPropagation(); }
  };
  window.addEventListener('keydown', onDigitShortcut);

  // ---------- departure readiness ----------
  function departureNow() {
    const s = state();
    let chips = [];
    try { chips = departureReadinessChips(s) || []; } catch (_) { chips = []; }
    let sum = { state: 'ready', status: 'READY', title: 'Ready to launch.' };
    try { sum = departureReadinessSummary(chips) || sum; } catch (_) {}
    return { chips, state: sum.state, status: sum.status, title: sum.title };
  }

  function openDeparturePop(trial = departureTrial(state(), arrivalRig)) {
    const dep = departureNow();
    const anchor = launchEl;
    if (!anchor) return;
    // Rows: the surface at body, its state in k-good / k-signal / k-bad text; each row is the
    // jump-to-fix button. "Launch anyway" is the one primary word.
    const rows = dep.chips.map((c) => {
      const cls = c.kind === 'bad' ? 'is-bad k-bad' : (c.kind === 'warn' ? 'is-warn k-signal' : 'is-ok k-good');
      const action = departureChipIntent(c);
      const tag = action ? 'button' : 'div';
      const attrs = action ? ` type="button" ${stationControlAttrs('departure-chip')} data-departure-check="${escapeHtml(c.label)}"` : '';
      const name = action ? c.verb : c.label;
      return `<li><${tag}${attrs} class="k-row sx-depchip ${cls}">` +
        `<b class="k-row__name">${escapeHtml(name)}</b><span class="k-row__num">${escapeHtml(c.text)}</span></${tag}></li>`;
    }).join('');
    const stateCls = dep.state === 'ready' ? 'k-good' : (dep.state === 'check' ? 'k-signal' : 'k-bad');
    openPop(
      `<div class="sx-pop__head k-t-emph">Departure check · <em class="is-${dep.state} ${stateCls}">${escapeHtml(dep.status)}</em></div>` +
      `<ul class="k-rows sx-pop__chips">${rows}</ul>` +
      (trial ? `<button type="button" ${stationControlAttrs('departure-chip')} class="k-word fh-key" data-pop-practice="${trial}">Launch to Practice Yard · ${trial} lane</button>` : '') +
      `<button type="button" ${stationControlAttrs(dep.state === 'ready' ? 'undock' : 'launch-anyway')} class="k-word k-word--emph k-word--primary fh-key fh-key--primary sx-btn-primary" data-pop-launch>${dep.state === 'ready' ? stationControlLabel('undock') : stationControlLabel('launch-anyway')}</button>`,
      anchor, 'sx-pop--dep');
  }

  // ---------- cargo hold manifest ----------
  function openHoldPop(anchor) {
    const s = state();
    const cargo = (s.player && s.player.cargo) || {};
    const items = cargo.items || {};
    const sid = stationId();
    // The bag's Stores tab owns supplies and personal effects. The hold meter
    // and its Market shortcuts describe the same freight, including sealed lots.
    const ids = Object.keys(items).filter((id) => !inShipStores(id) && Number(items[id]) > 0);
    // The hold shows what the berth actually pays: the economy owner's sell quote is the same
    // figure the Market's Sell column reads (standing, strikes, market days, ending terms), so
    // the two screens can never name different prices for the same good.
    const economy = ctx.registry && typeof ctx.registry.get === 'function' ? ctx.registry.get('economy') : null;
    const rows = ids.map((id) => {
      const qty = Math.floor(Number(items[id]) || 0);
      const def = CMDTY_REC.get(id) || {};
      const volume = qty * Math.max(0, Number(def.volPerU) || 1);
      const mass = qty * Math.max(0, Number(def.massPerU) || 0);
      const { listed, available, reserved } = stationSaleLot(s, sid, id, qty);
      const name = commodityDisplayName(id);
      let total = null, unit = null;
      if (available > 0) {
        try {
          if (typeof economy?.quote === 'function') {
            // Market depth can change the price across a lot. Never extrapolate one unit.
            const lot = economy.quote(sid, id, 'sell', available);
            if (lot?.ok && lot.qty === available && Number.isSafeInteger(lot.total)) {
              total = lot.total;
              const one = reserved ? null : available === 1 ? lot : economy.quote(sid, id, 'sell', 1);
              if (one?.ok && one.qty === 1 && Number.isSafeInteger(one.total)) unit = one.total;
            }
          } else {
            unit = holdUnitSellPrice(s, sid, id);
            if (unit != null) total = unit * available;
          }
        } catch (_) { /* no quote */ }
      }
      const legality = titleCaseWords(def.legality || 'legal');
      const status = reserved === qty ? 'Reserved' : 'No local quote';
      const detail = total == null ? status : `${counted(available, 'unit', 'units')} for ${formatCount(total)} credits`;
      const action = !listed && !reserved ? 'Not traded here' : total == null ? 'View in Market' : 'Sell in Market';
      const partial = reserved > 0 && reserved < qty;
      const label = `${action}. ${name}. ${counted(qty, 'unit', 'units')}, ${counted(volume, 'hold unit', 'hold units')}.${partial ? ' ' + formatCount(reserved) + ' reserved.' : ''} ${detail}.`;
      const rate = !partial && unit != null && unit * available === total ? formatCount(unit) + ' / unit' : formatCount(available) + ' to sell';
      // One row per commodity: name · category, quantity, the station's quote, and the one press
      // that opens the Market's sell view for that good (the manifest itself never sells).
      return `<li><button type="button" ${stationControlAttrs('hold-row')} class="k-row sx-holdrow" ${!listed && !reserved ? 'disabled' : 'data-hold-item="' + escapeHtml(id) + '"'} data-hold-volume="${volume.toFixed(2)}" aria-label="${escapeHtml(label)}">` +
        `<span class="sx-holdrow__body"><span class="k-row__name">${escapeHtml(name)}</span><span class="k-row__sub">${escapeHtml(titleCaseWords(def.category || 'cargo'))} · ${escapeHtml(legality)} · ${counted(volume, 'unit', 'units')} · ${formatCount(mass)} t</span></span>` +
        `<span class="k-row__num sx-holdrow__load">${formatCount(qty)}<span class="k-t-data k-38"> ${partial ? formatCount(reserved) + ' reserved' : pluralWord(qty, 'unit', 'units')}</span></span>` +
        `<span class="k-row__num sx-holdrow__quote">${total != null ? formatCount(total) : '—'}<span class="k-t-data k-38">${total != null ? ' cr · ' + rate : ' ' + status}</span></span>` +
        `<span class="k-word k-word--fine k-word--primary sx-holdrow__go" aria-hidden="true">${action}</span></button></li>`;
    }).join('');
    const used = Number(cargo.usedVolume) || 0;
    const cap = Number(cargo.capVolume) || 0;
    const slotted = Number.isFinite(cargo.slotCount) && cargo.slotCount > 0;
    const usedSlots = Array.isArray(cargo.slots) ? cargo.slots.length : 0;
    const usedPct = slotted
      ? Math.max(0, Math.min(100, usedSlots / cargo.slotCount * 100))
      : (cap > 0 ? Math.max(0, Math.min(100, used / cap * 100)) : 0);
    const headText = slotted
      ? `${formatCount(usedSlots)} / ${formatCount(cargo.slotCount)} slots · ${usedPct.toFixed(0)}% · ${formatCount(used)} units`
      : `${formatCount(used)} / ${formatCount(cap)} units · ${usedPct.toFixed(0)}%`;
    const headAria = slotted
      ? `Cargo hold ${usedPct.toFixed(0)} percent full, ${formatCount(usedSlots)} of ${formatCount(cargo.slotCount)} slots used`
      : `Cargo hold ${usedPct.toFixed(0)} percent full, ${formatCount(used)} of ${formatCount(cap)} hold units used`;
    // The bay is one 2 px k-bar (no per-segment reveal: the rows below name every commodity).
    openPop(
      `<div class="sx-pop__head k-t-emph">Cargo hold <em class="k-62">${headText}</em></div>` +
      `<div class="k-bar sx-holdbay" role="img" aria-label="${headAria}">` +
        `<span class="k-bar__fill sx-holdbay__used" style="width:${usedPct.toFixed(2)}%"></span>` +
      `</div>` +
      (rows ? `<ul class="k-rows sx-holdlist" style="--k-row-cols: minmax(0,1fr) auto auto auto">${rows}</ul>`
            : `<p class="k-sentence sx-muted">Hold is empty. Buy cargo in the Market or mine it out there.</p>`),
      anchor, 'sx-pop--hold');
  }

  popEl.addEventListener('click', (ev) => {
    if (!popOpen) return;
    const chip = ev.target.closest('[data-departure-check]');
    if (chip) {
      const row = departureNow().chips.find(c => c.label === chip.getAttribute('data-departure-check'));
      if (!followRemedy(row, 'check')) openDeparturePop();
      return;
    }
    const holdItem = ev.target.closest('[data-hold-item]');
    if (holdItem) {
      navigate('market', { tradeMode: 'sell', commodityId: holdItem.getAttribute('data-hold-item') });
      closePop();
      return;
    }
    const practice = ev.target.closest('[data-pop-practice]');
    if (practice) { closePop(); commitUndock(practice.getAttribute('data-pop-practice')); return; }
    if (ev.target.closest('[data-pop-launch]')) { closePop(); commitUndock(); }
  });

  // Returning from a remedy recomputes the price, step and focus. A trip
  // through a different door cancels this one-shot return.
  function followRemedy(row, origin) {
    const intent = departureChipIntent(row);
    if (!intent) return false;
    if (intent.action) { runAction(intent.action); return true; }
    closePop();
    if (intent.screen) {
      remedyReturn = { origin, screen: intent.screen };
      ctx.bus.emit('ui:pushScreen', { id: intent.screen });
      return true;
    }
    navigate(intent.destination, intent.options);
    if (intent.service) {
      const key = concourseScreen.el.querySelector(`[data-cc-service="${intent.service}"]`);
      (key || launchEl).focus({ preventScroll: false });
    } else {
      remedyReturn = { origin, destination: intent.destination };
    }
    return true;
  }

  function returnToGuide(origin) {
    if (guideReturnFrame) cancelUiFrame(guideReturnFrame);
    guideReturnFrame = requestUiFrame(() => {
      guideReturnFrame = 0;
      if (!shown || isConfirmOpen()) return;
      if (origin === 'check') { openDeparturePop(); return; }
      const key = concourseScreen.el.querySelector('[data-cc-handoff]');
      (key || launchEl).focus({ preventScroll: true });
    });
  }

  // ---------- first-dock handoff ----------
  function currentGuide() {
    if (!guideThisDock || ctx?.screenMemory?.read?.('station', 'firstDockHandoffDismissed', false)) return null;
    const steps = firstDockHandoffSteps(state());
    const next = steps.find(st => !st.done);
    if (!next) return null;
    const done = steps.filter(st => st.done).map(st => st.label);
    return { next, target: departureChipIntent(next), completed: done.length ? 'Done · ' + done.join(', ') : '' };
  }

  function followGuide(key) {
    const next = currentGuide()?.next;
    if (next?.key === key) followRemedy(next, 'guide');
    else renderHandoff();
  }

  function renderHandoff() {
    const guide = currentGuide();
    const next = guide?.next;
    const target = guide?.target;

    // The lamp on the rail. Cleared every pass so a completed step does not leave a lit tab behind.
    const dockEl = app.querySelector('.sxb-ops__dock');
    if (dockEl) {
      for (const lit of dockEl.querySelectorAll('[data-dp-next]')) lit.removeAttribute('data-dp-next');
      if (target && target.destination) {
        // a destination id, matched by value (no CSS.escape: node-run tests have no CSS global)
        const tile = [...dockEl.querySelectorAll('[data-nav]')].find((t) => t.getAttribute('data-nav') === String(target.destination));
        if (tile) tile.setAttribute('data-dp-next', '');
      }
    }

    const html = !next || !target || activeId === 'concourse'
      ? ''
      : `<button type="button" ${stationControlAttrs('handoff-step')} class="sxb-next" data-handoff="${escapeHtml(next.key)}"` +
          ` data-why="${escapeHtml(next.text)}">` +
          `<span class="sxb-next__bead" aria-hidden="true"></span>` +
          `<span class="sxb-next__t">Next · ${escapeHtml(next.verb)}</span>` +
          `<span class="sxb-next__w">${escapeHtml(guide.completed || next.text)}</span>` +
        `</button>` +
        `<button type="button" ${stationControlAttrs('dismiss-handoff')} class="sxb-next__x" data-handoff-dismiss` +
          ` aria-label="${stationControlLabel('dismiss-handoff')} getting started guidance">${stationControlLabel('dismiss-handoff')}</button>`;
    if (!html) {
      if (!handoffEl.hidden) handoffEl.hidden = true;
      if (handoffSignature) handoffEl.replaceChildren();
      handoffSignature = '';
      return;
    }
    if (handoffEl.hidden) handoffEl.hidden = false;
    if (html !== handoffSignature) {
      handoffEl.innerHTML = html;
      handoffSignature = html;
    }
  }
  handoffEl.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-handoff-dismiss]')) {
      if (ctx && ctx.screenMemory) ctx.screenMemory.set('station', { firstDockHandoffDismissed: true });
      renderHandoff();
      return;
    }
    const b = ev.target.closest('[data-handoff]');
    if (b) followGuide(b.getAttribute('data-handoff'));
  });

  // ---------- screens ----------
  const concourseScreen = createConcourseScreen(ctx, {
    serviceQuote: opts.serviceQuote,
    peopleTarget: 'bar',
    getAttention: () => lastMissionAttention,
    currentGuide,
    onOpenDoor: (dest, options = {}) => navigate(dest, options),
    onServiceAll: () => runAction('service-all'),
    onServiceOne: (id) => runAction(id),
    onDismissHandoff: () => {
      if (ctx && ctx.screenMemory) ctx.screenMemory.set('station', { firstDockHandoffDismissed: true });
      renderHandoff();
    },
    followGuide,
  });
  screenCache.set('concourse', concourseScreen);

  function screenFor(dest) {
    if (screenCache.has(dest.id)) return screenCache.get(dest.id);
    let screen;
    if (typeof dest.create === 'function') {
      screen = dest.create(ctx);
    } else {
      const panel = el('div', 'k-panel sx-placeholder');
      panel.append(el('p', 'k-empty', `${dest.label} is not open at this berth.`));
      screen = { el: panel, onShow() {}, refresh() {}, dispose() {} };
    }
    screenCache.set(dest.id, screen);
    return screen;
  }

  // Kite's Corner borrows the current workspace, never the destination rail or its memory.
  const kiteButton = document.createElement('button');
  kiteButton.type = 'button'; kiteButton.className = 'k-word sx-kite-corner-open';
  kiteButton.textContent = 'Kite’s Corner';
  markStationControl(kiteButton, 'kite-corner-open');
  kiteButton.setAttribute('aria-label', 'Watch Kite’s Corner, Ceres service-room programme');
  kiteButton.setAttribute('aria-expanded', 'false');
  // The station frame always parents the help word; a detached frame (a DOM double, a frame
  // variant without the ops strip) keeps the entry unmounted instead of failing the whole dock.
  if (helpEl && helpEl.parentNode) helpEl.parentNode.insertBefore(kiteButton, helpEl);
  let kiteScreen = null, kiteOpen = false;
  function kiteHere() { return state().ui?.docked === true && stationId() === 'station_ceres'; }
  function syncKiteEntry() { kiteButton.hidden = !kiteHere(); }
  function closeKite(resume = true) {
    if (!kiteOpen) return;
    kiteScreen.onHide(); kiteOpen = false;
    kiteButton.setAttribute('aria-expanded', 'false');
    const previous = screenCache.get(activeId);
    bodyEl.setAttribute('aria-labelledby', 'sx-tab-' + activeId);
    app.dataset.activeSurface = activeId || 'concourse';
    if (rootEl && rootEl.dataset) rootEl.dataset.activeSurface = activeId || 'concourse';
    if (previous) bodyEl.replaceChildren(previous.el);
    if (resume && shown && previous) {
      previous.onShow?.(ctx);
      if (!kiteButton.hidden) kiteButton.focus({ preventScroll: true });
    }
  }
  function openKite() {
    if (!shown || !kiteHere() || kiteOpen) return;
    closePop(); setCommsOpen(false);
    screenCache.get(activeId)?.onHide?.();
    if (!kiteScreen) kiteScreen = createKiteCornerScreen(ctx, { onReturn: () => closeKite() });
    kiteOpen = true; kiteButton.setAttribute('aria-expanded', 'true');
    app.dataset.activeSurface = 'kite';
    if (rootEl && rootEl.dataset) rootEl.dataset.activeSurface = 'kite';
    bodyEl.removeAttribute('aria-labelledby');
    bodyEl.replaceChildren(kiteScreen.el); kiteScreen.onShow();
    kiteScreen.el.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }
  kiteButton.addEventListener('click', openKite);
  syncKiteEntry();

  function ensureDestinationFocus(screenEl) {
    if (!shown || popOpen || isConfirmOpen()) return;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (active?.matches?.('[data-nav][aria-selected="false"]') && dock.el.contains(active)) {
      dock.el.querySelector('.sx-tile.is-active')?.focus({ preventScroll: true });
      return;
    }
    if (active && active !== document.body && active !== document.documentElement && app.contains(active) && isFocusableControl(active)) return;
    // A screen names the control its arrival should land on (the concourse's one next step, else its
    // first door); without one the first control in DOM order takes it. Never an inline eyebrow link:
    // a focus ring on the station's faction word reads as the selection on a screen of doors.
    const named = screenEl && screenEl.querySelector && screenEl.querySelector('[data-arrival-focus]');
    const target = (isFocusableControl(named) ? named : null)
      || (screenEl && screenEl.querySelector && screenEl.querySelector('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), [tabindex="0"]'))
      || (dock.el && dock.el.querySelector('.sx-tile.is-active'))
      || launchEl;
    if (isFocusableControl(target)) {
      try { target.focus({ preventScroll: true }); } catch (_) { try { target.focus(); } catch (__) {} }
    }
  }

  function navigate(id, options = {}) {
    if (id === 'people') id = 'bar';
    // Get the screen before anything changes: one that cannot be built leaves the open tab, its rail and
    // its focus as they were, and says so. The next press tries again.
    const dest = DESTINATIONS.find((d) => d.id === id);
    let screen = concourseScreen;
    if (id !== 'concourse') {
      if (!dest) return false;
      try { screen = screenFor(dest); }
      catch (error) {
        console.error('[station] tab failed to open', id, error);
        ctx?.bus?.emit('toast', { text: `${dest.label} did not open. Try again.`, kind: 'warn', ttl: 5 });
        return false;
      }
    }
    if (guideReturnFrame) { cancelUiFrame(guideReturnFrame); guideReturnFrame = 0; }
    if (phoneScrollFrame) { cancelUiFrame(phoneScrollFrame); phoneScrollFrame = 0; }
    if (remedyReturn?.destination && id !== remedyReturn.destination) {
      const origin = remedyReturn.origin;
      remedyReturn = null;
      if (id === 'concourse') returnToGuide(origin);
    }
    if (id === 'concourse') {
      const leavingKite = kiteOpen;
      if (leavingKite) closeKite(false);
      if (titleBlock) titleBlock.hidden = true;
      if (facilityRailEl) facilityRailEl.hidden = true;
      if (activeId === 'concourse') {
        concourseScreen.onShow();
        return;
      }
      const prev = activeId && screenCache.get(activeId);
      if (!leavingKite && prev && typeof prev.onHide === 'function') { try { prev.onHide(); } catch (_) {} }
      activeId = 'concourse';
      app.dataset.operation = 'concourse';
      app.dataset.view = 'concourse';
      app.dataset.activeSurface = 'concourse';
      if (rootEl && rootEl.dataset) {
        rootEl.dataset.operation = 'concourse';
        rootEl.dataset.view = 'concourse';
        rootEl.dataset.activeSurface = 'concourse';
      }
      dock.setActive(null);
      bodyEl.removeAttribute('aria-labelledby');
      applyDestinationRegister('concourse');
      clearReceiptStroke();
      withScreenTransition(() => {
        bodyEl.replaceChildren(concourseScreen.el);
        renderHandoff();
        concourseScreen.onShow();
      }, 'pop', bodyEl);
      if (shown && prev) effects.navigate(true);
      if (ctx && ctx.bus && prev) ctx.bus.emit('audio:cue', { id: 'ui_tab' });
      closePop();
      ensureDestinationFocus(concourseScreen.el);
      return;
    }
    if (titleBlock) titleBlock.hidden = false;
    if (facilityRailEl) facilityRailEl.hidden = false;
    const leavingKite = kiteOpen;
    if (leavingKite) closeKite(false);
    if (id === activeId) {
      const active = screenCache.get(activeId);
      if (active && typeof active.onShow === 'function') active.onShow({ ...ctx, ...options });
      return;
    }
    const prev = activeId && screenCache.get(activeId);
    if (!leavingKite && prev && typeof prev.onHide === 'function') { try { prev.onHide(); } catch (_) {} }
    activeId = id;
    app.dataset.operation = id;
    const view = STATION_OPERATION_TO_VIEW[id] || id;
    app.dataset.view = view;
    app.dataset.activeSurface = id;
    if (rootEl && rootEl.dataset) {
      rootEl.dataset.operation = id;
      rootEl.dataset.view = view;
      rootEl.dataset.activeSurface = id;
    }
    dock.setActive(id);
    bodyEl.setAttribute('aria-labelledby', 'sx-tab-' + id);
    applyDestinationRegister(id);
    renderStatus();
    clearReceiptStroke();
    withScreenTransition(() => {
      bodyEl.replaceChildren(screen.el);
      if (typeof screen.onShow === 'function') screen.onShow({ ...ctx, ...options });
    }, 'push', bodyEl);
    if (shown) effects.navigate(false);
    indexedRowId = activeMarketRow()?.dataset.cmdty || null;
    if (ctx && ctx.bus) ctx.bus.emit('audio:cue', { id: 'ui_tab' });
    if (ctx && ctx.screenMemory) ctx.screenMemory.set('station', { destination: id });
    closePop();
    ensureDestinationFocus(screen.el);
    if (prev && isPhoneLayout()) {
      // Phone tabs share the berth's page scroll. A shorter destination must not inherit the
      // market's bottom-of-page offset and appear blank after its tab was touched.
      // Where the berth itself doesn't scroll (a portrait phone off the Market tab), that same
      // offset would hide the berth header with no way back: put the berth back at its top instead.
      phoneScrollFrame = requestUiFrame(() => {
        phoneScrollFrame = 0;
        if (activeId !== id || !shown || !rootEl.isConnected) return;
        const view = rootEl.ownerDocument?.defaultView;
        const oy = view?.getComputedStyle ? view.getComputedStyle(rootEl).overflowY : 'auto';
        if (oy === 'hidden' || oy === 'clip') rootEl.scrollTop = 0;
        else bodyEl.scrollIntoView({ block: 'start' });
      });
    }
  }

  // Market and Ledger use a deeper scrim. The Concourse shows the live bay.
  const DENSE = new Set(['market', 'ledger']);
  const TITLE_SIZED = new Set(['market', 'shipworks', 'contracts']);
  let arriving = false;
  let arrivedOnce = false;
  function applyDestinationRegister(id) {
    if (rootEl && rootEl.classList) rootEl.classList.toggle('k-screen--dense', DENSE.has(id));
    if (rootEl && rootEl.setAttribute) {
      rootEl.setAttribute('data-fh-register', arriving && !arrivedOnce ? 'poster' : 'bench');
    }
    const hero = !TITLE_SIZED.has(id) || (arriving && !arrivedOnce);
    crestName.classList.toggle('k-t-hero', hero);
    crestName.classList.toggle('k-t-title', !hero);
    crestName.classList.toggle('fh-hero', hero);
    crestName.classList.toggle('fh-title', !hero);
    titleBlock.classList.toggle('sxb-berth--clear', TITLE_SIZED.has(id));
    berth.setActive(id);
    places.show(id);
  }

  // Arrival (moment 4): the panel settles onto its frame once. The dock swell (sfx_dock_clunk) is
  // the audio system's own on dock:docked.
  function arrive() {
    arriving = false;
    arrivedOnce = true;
    applyDestinationRegister(activeId);
    playMechanical(bodyEl, 'enter');
  }

  const HELP = STATION_HELP;
  function restoreDestinationGloss() {
    stampDestinationRail(dock.el, DESTINATIONS, HELP);
  }
  restoreDestinationGloss();
  helpEl.addEventListener('click', () => {
    // Toggle, not re-open. With the trigger now exempt from close-on-outside-click, a second press
    // would otherwise re-render the same card forever with no way to dismiss it by the same button.
    if (popOpen && popKind === 'sx-pop--help') { closePop(); return; }
    const help = HELP[activeId] || ['Station operation', 'Pick an operation from the strip above.'];
    helpEl.setAttribute('aria-expanded', 'true');
    openPop(`<div class="sx-pop__head k-t-emph">${escapeHtml(help[0])}</div><p class="k-sentence sx-context-copy">${escapeHtml(help[1])}</p>`, helpEl, 'sx-pop--help');
  });

  // ---------- causal receipts ----------
  function renderCommsHistory() {
    commsToggle.setAttribute('aria-expanded', commsOpen ? 'true' : 'false');
    commsToggle.setAttribute('aria-label', commsOpen ? 'Close station communications history' : 'Open station communications history');
    commsHistoryEl.hidden = !commsOpen;
    commsCount.hidden = commsUnread <= 0;
    commsCount.textContent = String(commsUnread);
    if (!commsOpen) return;
    commsHistoryEl.innerHTML = receiptHistory.length
      ? `<div class="k-caps sx-comms__history-head">Berth session · ${receiptHistory.length} events</div>` +
        `<ul class="k-rows" style="--k-row-cols: auto minmax(0,1fr) auto">` +
        receiptHistory.slice().reverse().map((entry, reverseIndex) =>
          `<li class="k-row k-row--static sx-comms-entry" data-comms-entry>` +
            `<span class="k-t-fine k-38 sx-comms-entry__seq">${String(receiptHistory.length - reverseIndex).padStart(2, '0')}</span>` +
            `<span class="sx-comms-entry__body"><span class="k-row__sub">${escapeHtml(titleCaseWords(entry.kind.toLowerCase()))}</span><span class="k-row__name">${escapeHtml(entry.title)}</span></span>` +
            `<span class="k-row__num sx-comms-entry__delta">${escapeHtml(entry.delta || '')}</span>` +
          `</li>`).join('') +
        `</ul>`
      : `<p class="k-empty sx-comms__empty">No berth activity recorded yet.</p>`;
  }

  function setCommsOpen(open) {
    commsOpen = !!open;
    commsEl.classList.toggle('is-open', commsOpen);
    if (commsOpen) commsUnread = 0;
    renderCommsHistory();
  }

  commsToggle.addEventListener('click', () => setCommsOpen(!commsOpen));

  // ---------- the market's chosen row and its one receipt stroke ----------
  let indexedRowId = null;
  let receiptStroke = null;
  const activeMarketRow = () => (activeId === 'market' ? bodyEl.querySelector('.sx-mkt-row.is-active') : null);

  // Choosing a good indexes the row's tick sideways. Only the tick moves: the name, the prices
  // and the row's hit box hold still. It answers a real change, so a repeated press is silent.
  function indexMarketRow() {
    const row = activeMarketRow();
    const id = row?.dataset.cmdty || null;
    if (id === indexedRowId) return;
    indexedRowId = id;
    const name = row?.querySelector('.sx-mkt-row__name');
    if (name) playMechanical(name, 'select', { pseudoElement: '::after' });
  }
  for (const type of ['pointerup', 'click', 'keydown']) bodyEl.addEventListener(type, indexMarketRow);

  function clearReceiptStroke() { stopMechanical(receiptStroke); }

  // One stroke from the traded row to the hold count that changed, or to its price when none is
  // left. Drawn only from a settled receipt,
  // after the new numbers are already printed, and it never takes a press.
  function drawReceiptStroke(commodityId) {
    clearReceiptStroke();
    if (!shown || activeId !== 'market' || commodityId == null) return;
    const row = [...bodyEl.querySelectorAll('.sx-mkt-row')].find((node) => node.dataset.cmdty === String(commodityId));
    const count = row && [...row.querySelectorAll('.sx-mkt-row__held, .sx-mkt-row__sell')]
      .map((cell) => cell.getBoundingClientRect()).find((box) => box.width > 0);
    if (!count) return;
    const from = row.getBoundingClientRect();
    const list = (row.closest('.sx-mkt-browser__rail') || bodyEl).getBoundingClientRect();
    if (from.bottom <= list.top || from.bottom > list.bottom) return; // scrolled out of its list
    const stroke = app.ownerDocument.createElement('span');
    stroke.className = 'orr-mkt-stroke';
    stroke.setAttribute('aria-hidden', 'true');
    app.appendChild(stroke);
    const seat = (stroke.offsetParent || app).getBoundingClientRect();
    stroke.style.left = `${from.left - seat.left}px`;
    stroke.style.top = `${from.bottom - seat.top - 2}px`;
    stroke.style.width = `${Math.max(0, count.right - from.left)}px`;
    receiptStroke = stroke;
    playMechanical(stroke, 'stroke', {
      onSettled: () => { stroke.remove(); if (receiptStroke === stroke) receiptStroke = null; },
    });
  }

  function clearReceiptBanner() {
    clearReceiptStroke();
    if (receiptTimer) { clearTimeout(receiptTimer); receiptTimer = 0; }
    receiptEl.hidden = true;
    receiptEl.classList.remove('is-live', 'is-settled', 'k-out');
    const k = receiptEl.querySelector('.sx-receipt__kind');
    const t = receiptEl.querySelector('.sx-receipt__title');
    const d = receiptEl.querySelector('.sx-receipt__delta');
    if (k) k.textContent = '';
    if (t) t.textContent = '';
    if (d) d.textContent = '';
    commsEl.classList.remove('has-message');
  }

  function isFailedReceiptPayload(p) {
    return !!(p && (p.ok === false || p.refused === true || p.failed === true || p.error));
  }

  function showReceipt(kind, title, delta = '') {
    // INF-095: receipts are a shown-tree concern. Hidden ones QUEUE (a berth-service debit like
    // the customs toll posts before the screen mounts and must still be witnessed); flight-time
    // noise stays out because producers gate on dock:docked themselves.
    if (!shown) {
      pendingReceipts.push({ kind: String(kind || 'STATION'), title: String(title || ''), delta: String(delta || '') });
      if (pendingReceipts.length > 6) pendingReceipts.shift();
      return;
    }
    if (receiptTimer) clearTimeout(receiptTimer);
    receiptHistory.push({ kind: String(kind || 'STATION'), title: String(title || ''), delta: String(delta || '') });
    if (receiptHistory.length > 12) receiptHistory.shift();
    if (!commsOpen) commsUnread = Math.min(99, commsUnread + 1);
    renderCommsHistory();
    commsEl.classList.add('has-message');
    receiptEl.hidden = false;
    receiptEl.classList.remove('is-settled', 'k-out');
    receiptEl.querySelector('.sx-receipt__kind').textContent = titleCaseWords(String(kind).toLowerCase());
    receiptEl.querySelector('.sx-receipt__title').textContent = title;
    receiptEl.querySelector('.sx-receipt__delta').textContent = delta;
    receiptEl.classList.add('is-live');
    keepReceiptOffControls();
    // One line of text on the world; it fades by the kit's k-out, no plate, no pulse.
    receiptTimer = setTimeout(() => {
      receiptEl.classList.remove('is-live');
      receiptEl.classList.add('is-settled', 'k-out');
      receiptTimer = setTimeout(() => {
        receiptEl.hidden = true;
        receiptEl.classList.remove('k-out');
        commsEl.classList.remove('has-message');
      }, 280);
    }, 3600);
  }

  const arrivalPresenter = createStationArrivalPresenter(ctx, {
    ...opts.arrivalTimers,
    showReceipt,
    receiptVisible: () => receiptEl.hidden === false,
  });
  // The station's PA keeps its voice (bells, berth calls, the market desk's chime), but only the
  // market desk — news a trader can act on — is captioned in the receipt lane. Watch bells and
  // berth chatter were a second news crawl printed over the foot (retired, 08_INTERFACE §7).
  const LIFE_CAPTIONED = new Set(['Market desk']);
  const lifePresenter = createStationLifePresenter(ctx, {
    ...opts.lifeTimers,
    showReceipt: (kind, title, delta) => { if (LIFE_CAPTIONED.has(kind)) showReceipt(kind, title, delta); },
    receiptVisible: () => receiptEl.hidden === false,
  });

  function subscribe(event, handler) {
    const bus = ctx && ctx.bus;
    if (!bus || typeof bus.on !== 'function') return;
    bus.on(event, handler);
    subscriptions.push(() => { try { bus.off && bus.off(event, handler); } catch (_) {} });
  }

  // U5 self-serve decant: the yard answers the request, the meter moves on fuel:changed,
  // and the pilot hears the receipt in the same voice the services use.
  subscribe('service:decanted', (p = {}) => {
    if (!Number.isFinite(Number(p.cells)) || !(p.cells > 0)) return;
    const bus = ctx && ctx.bus;
    if (bus) bus.emit('toast', {
      text: `Decanted ${counted(p.cells, 'fuel cell', 'fuel cells')} — +${p.units} fuel.`,
      kind: 'info', ttl: 2.5,
    });
  });

  subscribe('station:navigate', (request = {}) => {
    // INF-095: a hidden app takes no navigation — it would corrupt the active tab for the
    // next dock. onShow re-renders the current destination from live state.
    if (!shown) return;
    const raw = request.destination === 'people' ? 'bar' : request.destination;
    const destination = raw === 'concourse' || DESTINATIONS.some((d) => d.id === raw)
      ? raw : null;
    if (!destination) return;
    navigate(destination, request.options && typeof request.options === 'object' ? request.options : {});
  });

  const retireMarketExpectation = () => {
    const expectation = state().ui && state().ui[TRADE_EXPECTATION_KEY];
    if (!expectation || typeof expectation.intentId !== 'string') return;
    if (expectation.intentId.startsWith('market:')) {
      rememberTradeIntent(retiredMarketTradeIntentIds, expectation.intentId);
    }
    clearTradeExpectation(state(), { intentId: expectation.intentId });
  };
  for (const event of ['game:new', 'game:newGame', 'save:loaded']) {
    subscribe(event, retireMarketExpectation);
  }
  subscribe('station:marketTradeIntentRetired', (p = {}) => {
    if (typeof p.intentId === 'string' && p.intentId.startsWith('market:')) {
      rememberTradeIntent(retiredMarketTradeIntentIds, p.intentId);
    }
  });

  subscribe('economy:tradeFailed', (p = {}) => {
    // These are in-flight coordination replies, not terminal refusals. Keep the
    // exact Market confirmation available for the authoritative success/failure.
    if (p.reason === 'intent_pending' || p.reason === 'trade_pending') return;
    const expectation = state().ui && state().ui[TRADE_EXPECTATION_KEY];
    if (expectation && expectation.intentId === p.intentId && expectation.status === 'recovering'
      && ['not_docked', 'station_changed'].includes(p.reason)) return;
    // A refused execute emits no tradeCompleted, so the market's confirmed-terms stamp would
    // outlive its trade — and simTime is frozen while docked, so the stamp's TTL never ages it
    // out. A later unstamped settle (an adventure decision on the same screen) must not borrow
    // confirmation it never made; the slot dies with the refusal.
    clearTradeExpectation(state(), p);
    app.dataset.acceptedOutcome = 'refused';
    clearReceiptStroke();
    // The toast says what went wrong; the receipt lane says the one thing to do about it.
    const stale = retiredMarketTradeIntentIds.has(p.intentId) || shownTradeIntentIds.has(p.intentId);
    if (shown && !stale && p.reason !== 'not_docked') {
      const rack = p.reason === 'cargo_full' && supplyRackName(p.commodityId);
      const remedy = rack ? 'Make room in the ' + rack.toLowerCase() + ' before buying more'
        : TRADE_REMEDY[p.reason] || 'Check the lot and try again';
      showReceipt(p.side === 'sell' ? 'Not sold' : 'Not bought', remedy);
    }
  });
  subscribe('economy:tradeCompleted', (p = {}) => {
    const receipt = consumeStationTradeReceipt(state(), p, {
      retiredIntentIds: retiredMarketTradeIntentIds,
      shownIntentIds: shownTradeIntentIds,
    });
    if (!receipt) return;
    app.dataset.acceptedOutcome = 'accepted';
    // SF-241: the receipt reads what settled through tradeTruth against the terms the market
    // confirmed — a partial fill says "6 of the 10 confirmed", a full fill reports agreement.
    showReceipt(receipt.title, receipt.line, receipt.detail);
    // The cargo handoff is a live task shortcut, not static onboarding copy. A completed trade
    // changes hold contents, credits, and whether the shortcut must open owned-only Sell mode.
    refresh();
    drawReceiptStroke(p.commodityId);
  });
  subscribe('station:marketTradeReceiptRecovered', (p = {}) => {
    const receipt = consumeStationTradeReceipt(state(), p, {
      retiredIntentIds: retiredMarketTradeIntentIds,
      shownIntentIds: shownTradeIntentIds,
    });
    if (!receipt) return;
    app.dataset.acceptedOutcome = 'accepted';
    showReceipt(receipt.title, receipt.line, receipt.detail);
    refresh();
    drawReceiptStroke(p.commodityId);
  });
  // Receipts speak plain words (R18): what happened, then what it cost or what it set up.
  // A refused or failed purchase/fit never plays a paid or fitted receipt animation.
  subscribe('module:fitRefused', () => { app.dataset.acceptedOutcome = 'refused'; });
  subscribe('module:purchased', (p = {}) => {
    if (isFailedReceiptPayload(p)) { app.dataset.acceptedOutcome = 'refused'; return; }
    app.dataset.acceptedOutcome = 'accepted';
    const said = counterLine(state().ui?.dockedStationId, 'sale', {}, p.defId);
    showReceipt('Shipyard', 'Part bought', `−${formatCount(p.price)} cr${said && ` · ${said}`}`);
  });
  // inf-fit-milestone: a fit that teaches the hull a new verb names it on the receipt — the
  // capability vocabulary's own words — instead of a mechanical loadout line.
  subscribe('module:equipped', (p = {}) => {
    if (isFailedReceiptPayload(p)) { app.dataset.acceptedOutcome = 'refused'; return; }
    app.dataset.acceptedOutcome = 'accepted';
    const gained = consumeFitCapabilityMilestone(state(), p);
    showReceipt('Shipyard', 'Part fitted', gained && gained.verb
      ? `New: ${String(gained.verb)}`
      : '');
  });
  subscribe('module:unequipped', (p = {}) => {
    if (isFailedReceiptPayload(p)) { app.dataset.acceptedOutcome = 'refused'; return; }
    app.dataset.acceptedOutcome = 'accepted';
    showReceipt('Shipyard', 'Part removed', 'Ready to refit · No cargo space used');
  });
  subscribe('ship:purchased', (p = {}) => {
    if (isFailedReceiptPayload(p)) { app.dataset.acceptedOutcome = 'refused'; return; }
    app.dataset.acceptedOutcome = 'accepted';
    showReceipt('Shipyard', 'Ship bought', p.price ? `−${formatCount(p.price)} cr` : '');
  });
  subscribe('mission:accepted', (p = {}) => {
    const s = state();
    const active = s && s.missions && Array.isArray(s.missions.active) ? s.missions.active : [];
    const job = active.find((m) => m && p && String(m.id) === String(p.missionId));
    showReceipt('Job taken', job && job.title ? String(job.title) : 'On your list', 'Route marked on your chart');
  });
  subscribe('mission:completed', (p = {}) => {
    const reward = Number(p.rewardCr);
    const delta = Number.isFinite(reward) && reward > 0 ? `+${formatCount(reward)} cr` : '';
    showReceipt('Job done', titleCaseWords(String(p.type || 'job')), delta);
  });
  subscribe('mission:updated', (payload = {}) => {
    // Board/active list can change while docked (accept, auto turn-in). Refresh rail attention.
    // A newly posted B5 choice may claim this dock session's one existing auto-open. If an earlier
    // mission handoff already used it, the Missions badge updates without yanking the player back.
    // INF-095: hidden in flight, this is pure waste (plus hidden auto-opens) — onShow recomputes.
    if (!shown) return;
    offerReturnLoad();
    applyDockAttention({
      allowAutoOpen: !kiteOpen && payload.onboardingChoice === true,
      refreshActive: !kiteOpen,
      choiceDock: !kiteOpen && payload.onboardingChoice === true,
    });
  });
  subscribe('haul:sold', ({ count, credits, wanted }) => showReceipt(wanted ? 'Sold, no names' : 'Sold',
    count === 1 ? 'Dead ship' : `${count} dead ships`, `+${formatCount(credits)} cr`));
  subscribe('credits:changed', (p = {}) => {
    const reason = String(p.reason || '');
    if (!reason.startsWith('service:')) return;
    const delta = Number(p.delta);
    if (isFailedReceiptPayload(p) || !Number.isFinite(delta) || (delta === 0 && !p.free)) {
      app.dataset.acceptedOutcome = 'refused';
      return;
    }
    app.dataset.acceptedOutcome = 'accepted';
    const serviceResult = {
      repair: 'Hull repaired',
      refuel: 'Fuel topped up',
      ammo: 'Munitions loaded',
      hull_wash: 'Hull washed',
      survey_fix: 'Survey fixed',
    }[reason.slice(8)] || `${titleCaseWords(reason.slice(8))} done`;
    showReceipt('Service', serviceResult, `${delta < 0 ? '−' : '+'}${formatCount(Math.abs(delta))} cr`);
  });

  // PQ-163.03: the first-hour store hook waits for the admitted dock surface — this comms
  // receipt. Present at most once per offer id and answer only after the receipt actually
  // drew here. The dock pause leaves no sim ticks to re-offer on, so the surface also pulls
  // the unpresented line from state.onboarding when it comes live (see onShow).
  let presentedStoreSentenceOfferId = null;
  function presentStoreSentence(offerId, text) {
    if (!shown || typeof text !== 'string' || !text) return false;
    if (presentedStoreSentenceOfferId === offerId) return false;
    presentedStoreSentenceOfferId = offerId;
    showReceipt('Flight school', text, 'Shipyard');
    const bus = ctx && ctx.bus;
    if (bus && typeof bus.emit === 'function') {
      bus.emit('firsthour:sentencePresented', { id: offerId });
    }
    return true;
  }
  subscribe('firsthour:sentenceOffer', (p = {}) => {
    presentStoreSentence(p.id != null ? String(p.id) : p.text, p.text);
  });
  // An offer can replay before this surface exists (the emit rides the one tick between
  // the dock commit and the pause, then the frozen sim never ticks again). When the berth
  // goes live, read the owed line straight from the sim record — shown only stamps after
  // the ack returns, so an unpainted line is still owed here.
  function presentOwedStoreSentence() {
    const st = state();
    const rec = st && st.onboarding && st.onboarding.storeSentence;
    if (!rec || rec.shown !== false) return;
    if (!st.ui || st.ui.docked !== true) return;
    presentStoreSentence('firsthour:sentence', STORE_FLIGHT_SENTENCE);
  }

  // A live receipt must never stand on a control. Anchored lanes move above the comms/command row
  // only when their measured box covers an actual action. The narrow Market lane is static flow
  // and is handled by its footer layout instead.
  function keepReceiptOffControls() {
    if (!receiptEl || receiptEl.hidden) return;
    const styleReader = receiptEl.ownerDocument?.defaultView?.getComputedStyle || globalThis.getComputedStyle;
    if (typeof styleReader === 'function') {
      try {
        const position = styleReader.call(receiptEl.ownerDocument?.defaultView || globalThis, receiptEl)?.position;
        // The narrow market lane is in normal flow; its stylesheet owns placement and naturally
        // reflows it when the viewport or scrollable panel changes. Anchoring it here would put it
        // back over the wrapped destination rail.
        if (position === 'static') return;
      } catch (_) { /* continue with measured collision handling in partial DOM hosts */ }
    }
    const r = receiptEl.getBoundingClientRect();
    if (!r.width || !r.height) return;
    // The dock can be a one-row scroller while its children wrap or overflow on a narrow berth.
    // Check the actual actionable boxes, not just that clipping wrapper's smaller rectangle.
    const dockControls = [...(dock.el?.querySelectorAll?.('[data-nav], [data-act]') || [])];
    const guards = [launchEl, commsToggle, helpEl, ...dockControls];
    const hits = stationReceiptOverlapsControls(r, guards);
    if (!hits) return;
    receiptEl.style.setProperty('left', 'auto', 'important');
    receiptEl.style.setProperty('right', '0', 'important');
    receiptEl.style.setProperty('top', 'auto', 'important');
    receiptEl.style.setProperty('bottom', 'calc(100% + 10px)', 'important');
  }
  let receiptPlacementFrame = 0;
  const refreshReceiptPlacement = () => {
    if (receiptPlacementFrame) return;
    if (typeof requestAnimationFrame !== 'function') { keepReceiptOffControls(); return; }
    receiptPlacementFrame = requestUiFrame(() => {
      receiptPlacementFrame = 0;
      keepReceiptOffControls();
    });
  };
  window.addEventListener('resize', refreshReceiptPlacement);
  // A station panel can scroll without scrolling the window. Capture its scroll changes so an
  // anchored receipt is rechecked against the controls currently visible to the player.
  rootEl.addEventListener('scroll', refreshReceiptPlacement, true);

  // ---------- dock actions ----------
  function actionCosts() {
    const s = state();
    const dep = departureNow();
    const undock = {
      text: dep.status,
      tone: dep.state === 'ready' ? 'gain' : (dep.state === 'check' ? 'warn' : 'loss'),
      title: dep.title,
    };
    const sq = opts.serviceQuote;
    if (typeof sq === 'function') {
      const toCost = (r, type) => {
        if (!r) return { text: '—' };
        const title = [r.buttonLabel, r.detail, r.cost > 0 ? `${formatCount(r.cost)} credits` : '']
          .filter(Boolean).join(' · ');
        if (r.disabled) {
          // a blocked verb names its block in a word or two ("Repair · no yard"), not its own
          // button label again ("Repair · Repair Hull"); done-state facts keep their label
          const why = disabledServiceWhy(r);
          const chips = Array.isArray(r.chips) ? r.chips : [];
          const block = why && (chips.find((c) => c && (c.kind === 'bad' || c.kind === 'warn')) || chips[0]);
          return { text: (block && block.text) || r.buttonLabel || 'OK', disabled: true, tone: 'gain', title, why };
        }
        const contents = type === 'ammo' && r.amount > 0 ? `${formatCount(r.amount)} mun · ` : '';
        return { text: contents + formatCount(r.cost) + ' cr', tone: 'warn', title };
      };
      const q = (t) => { try { return sq(t, s, playerEntity(s)); } catch (_) { return null; } };
      const washAvailable = resolveStation(ctx).services.includes('repair');
      const rightsQuote = q('redeem_rights');
      return {
        repair: toCost(q('repair'), 'repair'),
        refuel: toCost(q('refuel'), 'refuel'),
        insurance: toCost(q('insurance'), 'insurance'),
        // FB-049/FB-124 — the note and the manifest cover are berth services like the rest:
        // quote them through the same table so every verb shows its live number. A draw
        // pays the player, so it reads as a gain like redemption, not a price.
        loan: (() => {
          const lq = q('loan');
          return lq && !lq.disabled
            ? { text: `+${formatCount(lq.amount)} cr`, tone: 'gain', title: lq.detail }
            : { text: lq ? (lq.disabledReason || 'Unavailable') : 'Offline', disabled: true, title: lq ? lq.detail : 'Loan quote unavailable' };
        })(),
        settle: toCost(q('settle'), 'settle'),
        cargoInsure: toCost(q('cargo_insurance'), 'cargo_insurance'),
        wash: washAvailable
          ? toCost(q('hull_wash'), 'hull_wash')
          : { text: 'Offline', disabled: true, title: 'Hull wash requires a repair berth' },
        survey: (() => {
          const row = q('survey_fix');
          return row ? toCost(row, 'survey_fix') : null;
        })(),
        // Redemption pays the player, so the verb reads as a gain, not a price.
        rights: rightsQuote && !rightsQuote.disabled
          ? { text: `+${formatCount(rightsQuote.payout ?? rightsQuote.cost)} cr`, tone: 'gain', title: rightsQuote.detail }
          : { text: rightsQuote ? (rightsQuote.disabledReason || 'Unavailable') : 'Offline', disabled: true, title: rightsQuote ? rightsQuote.detail : 'Salvage rights quote unavailable' },
        undock,
      };
    }
    const hp = playerEntity(s);
    const hullMissing = hp && hp.hullMax > 0 ? Math.max(0, hp.hullMax - (hp.hull || 0)) : 0;
    const fuel = s.fuel || {};
    const fuelMissing = fuel.max > 0 ? Math.max(0, fuel.max - (fuel.current || 0)) : 0;
    return {
      repair: hullMissing > 0 ? { text: formatCount(Math.ceil(hullMissing * 6)) + ' cr', tone: 'warn' } : { text: 'Hull OK', disabled: true, tone: 'gain' },
      refuel: fuelMissing > 0 ? { text: formatCount(Math.ceil(fuelMissing * 3)) + ' cr', tone: 'warn' } : { text: 'Fuel OK', disabled: true, tone: 'gain' },
      wash: { text: 'Offline', disabled: true, title: 'Hull wash quote unavailable' },
      rights: { text: 'Offline', disabled: true, title: 'Salvage rights quote unavailable' },
      undock,
    };
  }

  function commitUndock(practiceTrial = null) {
    if (ctx && ctx.bus) ctx.bus.emit('dock:undocked', { committed: true, intent: 'explicit', source: 'sx-dock',
      ...(practiceTrial ? { practiceTrial } : {}) });
  }
  function departurePopOpen() { return popOpen && popKind === 'sx-pop--dep'; }

  function runAction(id, actionOpts = {}) {
    const bus = ctx && ctx.bus;
    if (id === 'undock') {
      // A second Launch press over the open check is the confirmation.
      if (departurePopOpen()) { closePop(); commitUndock(); return true; }
      const dep = departureNow();
      const trial = departureTrial(state(), arrivalRig);
      if (dep.state !== 'ready' || trial) { openDeparturePop(trial); return false; } // surface the risk, don't strand them
      commitUndock();
      return true;
    }
    if (id === 'service-all') {
      const bundle = buildServiceBundle(state(), playerEntity(state()), opts.serviceQuote);
      if (bundle.ready) {
        const armed = bundle.items.some((item) => item.id === 'resupply');
        if (bus) bus.emit('toast', { text: armed ? 'Ship is ready — hull, fuel, and munitions are topped off' : 'Ship is ready — hull and fuel are topped off', kind: 'info', ttl: 2 });
        return false;
      }
      if (!bundle.actionableItems.length) {
        if (bus) bus.emit('toast', { text: bundle.blockedReason || 'Ship service unavailable here', kind: 'warn', ttl: 3 });
        return false;
      }
      if (bus) {
        for (const item of bundle.actionableItems) {
          bus.emit('ui:service', {
            type: item.type,
            amount: Number.isFinite(Number(item.amount)) && Number(item.amount) > 0 ? Number(item.amount) : undefined,
          });
        }
        bus.emit('audio:cue', { id: 'ui_click' });
      }
      refresh();
      scheduleRefresh(60);
      return true;
    }
    if (id === 'resupply' && !(Number(actionOpts.amount) > 0)) {
      // Rearm loads what the one munitions source says (the hub strip and the vital read it too):
      // a top-up to a full load, never a second batch on top of a full magazine.
      const munitions = munitionsService(state(), playerEntity(state()), opts.serviceQuote);
      if (!munitions.shown) return false;
      if (munitions.item.done) {
        if (bus) bus.emit('toast', { text: 'Munitions already stocked', kind: 'info', ttl: 2 });
        return false;
      }
      if (munitions.item.actionable && munitions.item.amount > 0) return runAction('resupply', { amount: munitions.item.amount });
    }
    if (id === 'decant') {
      // U5 self-serve decant: the yard is not involved, so no quote and no pricing —
      // the yard request event carries the result and fuel:changed moves the meter.
      if (bus) bus.emit('service:decantRequest', {});
      scheduleRefresh(60);
      return true;
    }
    const typeMap = { repair: 'repair', refuel: 'refuel', resupply: 'ammo', wash: 'hull_wash', insurance: 'insurance', rights: 'redeem_rights', loan: 'loan', settle: 'settle', cargoInsure: 'cargo_insurance', survey: 'survey_fix' };
    const type = typeMap[id];
    if (!type && bus) {
      const presence = runFactionPresenceDockAction(bus, state(), stationId(), id);
      if (presence.ok && presence.targetTab) navigate(presence.targetTab);
      if (presence.ok || presence.reason) {
        scheduleRefresh(60);
        return presence.ok;
      }
    }
    if (type && bus) {
      if (type === 'hull_wash' && !resolveStation(ctx).services.includes('repair')) return false;
      let quote = null;
      if (typeof opts.serviceQuote === 'function') {
        try { quote = opts.serviceQuote(type, state(), playerEntity(state())); } catch (_) { quote = null; }
      }
      // A stale click on a dead-end verb explains itself instead of dying silently; the
      // quote is recomputed live so the reason always matches current credits/hold.
      if (quote && quote.disabled) {
        const why = disabledServiceWhy(quote) || quote.detail || 'That service is unavailable right now.';
        if (bus) bus.emit('toast', { text: `${quote.buttonLabel || 'Service'} unavailable: ${why}`, kind: 'warn', ttl: 3 });
        return false;
      }
      if (type === 'insurance') {
        if (quote) void runInsuranceService(quote);
        return false;
      }
      const explicitAmount = Number.isFinite(Number(actionOpts.amount)) && Number(actionOpts.amount) > 0
        ? Number(actionOpts.amount) : null;
      bus.emit('ui:service', {
        type,
        amount: explicitAmount != null
          ? explicitAmount
          : (quote && Number.isFinite(Number(quote.amount)) ? Number(quote.amount) : undefined),
      });
      bus.emit('audio:cue', { id: 'ui_click' });
    }
    scheduleRefresh(60);
    return true;
  }

  // ---------- vitals ----------
  let insurancePending = false;
  async function runInsuranceService(quote) {
    if (insurancePending) return;
    insurancePending = true;
    const quotedStation = stationId();
    try {
      const cancelling = Number(quote.amount) === 0;
      const ok = await confirm(cancelling ? {
        title: 'Cancel hull insurance?',
        body: 'Recovery on death goes back to the full uninsured hull-share fee instead of the flat deductible. Cargo loss still applies either way, and cancelling does not refund the paid deductible.',
        confirmLabel: 'Cancel Insurance',
        cancelLabel: 'Keep Insurance',
        danger: true,
      } : {
        title: 'Insure hull recovery?',
        body: `${quote.detail} · ${formatCount(quote.cost)} cr. If this hull is lost, station recovery charges the flat deductible instead of the uninsured share. Fitted modules are never at risk.`,
        confirmLabel: `Purchase · ${formatCount(quote.cost)} cr`,
        cancelLabel: 'Not Now',
      });
      if (!ok) return;
      const s = state();
      if (!s.ui?.docked || stationId() !== quotedStation) return;
      const current = opts.serviceQuote('insurance', s, playerEntity(s));
      // A delayed confirmation cannot toggle a policy that changed underneath it.
      if (!current || current.disabled || current.amount !== quote.amount || current.cost !== quote.cost) {
        refresh();
        return;
      }
      ctx.bus.emit('ui:service', { type: 'insurance', amount: current.amount });
      ctx.bus.emit('audio:cue', { id: 'ui_click' });
      refresh();
    } finally {
      insurancePending = false;
    }
  }

  // A vital is a resource and the verb that changes it, as one object. The verb is only rendered
  // when it is worth offering: a full tank shows "Full", not a Refuel button you cannot use.

  function vitalTone(frac, kind) {
    if (kind === 'hold') return 'live';
    if (frac > 0.6) return 'ok';
    if (frac > 0.3) return 'warn';
    return 'bad';
  }

  /** cost → the trailing element of a vital: the service verb as a fine word, or a quiet fact. */
  function vitalActHtml(id, cost, label, ghost = false) {
    if (!cost) return '';
    const text = String(cost.text == null ? '' : cost.text);
    if (cost.disabled) {
      // A dead-end verb with a speakable reason keeps its tab stop (aria-disabled + data-why)
      // instead of collapsing to a span that never explains itself. Ghost verbs keep their
      // hide-when-unaffordable contract, and done-state facts stay quiet spans.
      if (!ghost && cost.why) return disabledVitalActHtml(id, label, text, cost.why);
      return ghost ? '' : `<span class="sxb-vital__ok k-t-fine k-38">${escapeHtml(text)}</span>`;
    }
    const cls = 'k-word k-word--fine fh-key fh-key--small sxb-vital__act' + (ghost ? ' sxb-vital__act--ghost' : '');
    const why = cost.title ? ` data-why="${escapeHtml(cost.title)}"` : '';
    // the verb over its price (the words read "Repair · 22 cr" to anything that reads text)
    // one line per service: the verb, then its price. A leading detail ("66 mun · ") stays in the
    // text for anything that reads it, visually quiet; a ghost verb shows its price too when it has one.
    const parts = String(text).split(' · ');
    const price = parts.pop() || '';
    const detail = parts.length ? parts.join(' · ') + ' · ' : '';
    const priced = /\d/.test(price);
    const copy = ghost && !priced ? `<span class="orr-act__verb">${escapeHtml(label)}</span>`
      : `<span class="orr-act__verb">${escapeHtml(label)}</span><span class="orr-act__sep"> · </span>` +
        (detail ? `<span class="orr-act__detail">${escapeHtml(detail)}</span>` : '') +
        `<span class="orr-act__cost">${escapeHtml(price)}</span>`;
    return `<button type="button" ${stationControlAttrs(id)} class="${cls}" data-vital-act="${id}"${why}` +
      ` aria-label="${escapeHtml(cost.title || (label + ' ' + text))}">${copy}</button>`;
  }

  /**
   * U5 self-serve decant: the fuel vital's second verb, offered only while the hold carries
   * fuel cells and the tank has room. It needs no station service — the pilot is the crew —
   * so it renders even at the outposts the chart marks "no refuel". The key names the fuel it
   * will move BEFORE the press (inf-decant-quote): the same pre-commit read the verb resolves,
   * so the label never promises a pour the yard's pump or a sealed manifest would refuse.
   * New copy goes through localizeText.
   */
  function decantActHtml(s, fuel) {
    const quote = decantQuote(s);
    const held = quote && Number.isFinite(quote.held)
      ? quote.held
      : Math.floor(Number(s && s.player && s.player.cargo && s.player.cargo.items
        && s.player.cargo.items.cmdty_fuel_cells) || 0);
    const room = Math.max(0, (Number(fuel && fuel.max) || 0) - (Number(fuel && fuel.current) || 0));
    if (held <= 0 || room <= 0) return '';
    const count = { count: held, word: pluralWord(held, 'cell', 'cells') };
    if (quote && quote.ok && quote.cells > 0) {
      const aria = localizeText('Decant carried fuel cells into the tank — {count} {word} moves {units} fuel',
        { count: quote.cells, word: pluralWord(quote.cells, 'cell', 'cells'), units: quote.units });
      return `<button type="button" ${stationControlAttrs('decant')} class="k-word k-word--fine fh-key fh-key--small sxb-vital__act" data-vital-act="decant"` +
        ` aria-label="${aria}">${localizeText('Decant +{units}', { units: quote.units })}</button>`;
    }
    // A press that would refuse still renders: the refusal speaks its reason out loud. The
    // accessible name carries the same why before the click, not only after it.
    const aria = quote && !quote.ok && quote.reason === 'pump_owns_tank'
      ? localizeText('Decant refused — the paid pump owns {booked} of this tank, {count} {word} held', { ...count, booked: quote.booked })
      : quote && !quote.ok && quote.reason === 'tank_room'
        ? localizeText('Decant refused — {left} left in the tank and a fuel cell needs {cellUnits}, {count} {word} held',
          { ...count, left: quote.left, cellUnits: quote.cellUnits })
        : quote && !quote.ok && quote.reason === 'cells_sealed'
          ? localizeText('Decant refused — every cell aboard is sealed, {count} {word} held', count)
          : localizeText('Decant carried fuel cells into the tank — {count} {word} held', count);
    return `<button type="button" ${stationControlAttrs('decant')} class="k-word k-word--fine fh-key fh-key--small sxb-vital__act" data-vital-act="decant"` +
      ` aria-label="${aria}">${localizeText('Decant', {})}</button>`;
  }

  // A vital is one static kit row: the label at body 62 %, the value at emphasis (data-tone kept:
  // bad → k-bad, warn → k-signal), the verb as a fine word — and a 2 px k-bar under the label as
  // the track (the tab check reads its width). Hold's head is the manifest button.
  function vitalHtml(v) {
    const pct = Math.max(0, Math.min(100, Math.round(v.frac * 100)));
    const toneCls = v.tone === 'bad' ? ' k-bad' : (v.tone === 'warn' ? ' k-signal' : '');
    const track = v.track === false ? ''
      : `<span class="k-bar sxb-vital__track" role="img" aria-label="${escapeHtml(v.aria)}">` +
        vitalDialSvg({ frac: v.frac }) +
        `<span class="k-bar__fill sxb-vital__fill" style="width:${pct}%"></span></span>`;
    // a track-less unit (Munitions, Rights) still stands on its dial, drawn open (no fill)
    const bareDial = v.track === false
      ? `<span class="orr-vdial-bare" aria-hidden="true">${vitalDialSvg(v.frac > 0 || v.k === 'muni' ? { frac: v.frac } : { bare: true })}</span>` : '';
    const label = `${stationIcon(v.k)}<span class="sxb-vital__label k-t-body k-62">${escapeHtml(v.label)}</span>${track}`;
    const headEl = v.openHold
      ? `<button type="button" ${stationControlAttrs('hold-manifest')} class="k-word k-word--body sxb-vital__head" data-hold data-pop-owner` +
          ` aria-label="${escapeHtml(v.aria)}. Open the cargo manifest.">${label}</button>`
      : `<span class="sxb-vital__head">${label}</span>`;
    const value = `<span class="sxb-vital__value k-t-emph${toneCls}"${v.detail ? ` tabindex="0" data-why="${escapeHtml(v.detail)}"` : ''}>${vitalValueHtml(v.value, escapeHtml)}</span>`;
    const acts = v.acts.filter(Boolean);
    const actsEl = `<span class="sxb-vital__acts">${acts.join('')}</span>`;
    return `<li class="k-row k-row--static sxb-vital sxb-vital--${v.k}" data-tone="${v.tone}">${bareDial}${headEl}${value}${actsEl}</li>`;
  }

  function patchVitals(vitals) {
    const lis = [...vitalsEl.children];
    if (lis.length !== vitals.length || typeof document === 'undefined') return false;
    if (lis.some((li, i) => !li.classList.contains('sxb-vital--' + vitals[i].k))) return false;
    const tpl = document.createElement('template');
    // a DOM without <template> content (the node test shim) rebuilds the row instead
    if (!tpl || !tpl.content || typeof lis[0]?.querySelector !== 'function') return false;
    vitals.forEach((v, i) => {
      const li = lis[i];
      tpl.innerHTML = vitalHtml(v);
      const next = tpl.content.firstElementChild;
      if (!next) return;
      if (li.getAttribute('data-tone') !== v.tone) li.setAttribute('data-tone', v.tone);
      // the dial moves; its words are swapped only where they changed
      const dial = li.querySelector('.orr-vdial');
      if (!dial || !setVitalDial(dial, v.frac)) {
        const oldDial = li.querySelector('.sxb-vital__track, .orr-vdial-bare');
        const newDial = next.querySelector('.sxb-vital__track, .orr-vdial-bare');
        if (oldDial && newDial) oldDial.replaceWith(newDial);
      }
      const fillEl = li.querySelector('.sxb-vital__fill');
      const nextFill = next.querySelector('.sxb-vital__fill');
      if (fillEl && nextFill && fillEl.style.width !== nextFill.style.width) fillEl.style.width = nextFill.style.width;
      const track = li.querySelector('.sxb-vital__track');
      const nextTrack = next.querySelector('.sxb-vital__track');
      if (track && nextTrack && track.getAttribute('aria-label') !== nextTrack.getAttribute('aria-label')) track.setAttribute('aria-label', nextTrack.getAttribute('aria-label'));
      for (const sel of ['.sxb-vital__label', '.sxb-vital__value', '.sxb-vital__acts']) {
        const a = li.querySelector(sel);
        const b = next.querySelector(sel);
        if (a && b && a.outerHTML !== b.outerHTML) a.replaceWith(b);
      }
      const head = li.querySelector('button.sxb-vital__head');
      const nextHead = next.querySelector('button.sxb-vital__head');
      if (head && nextHead && head.getAttribute('aria-label') !== nextHead.getAttribute('aria-label')) head.setAttribute('aria-label', nextHead.getAttribute('aria-label'));
    });
    return true;
  }

  function renderDoorHead(s, st, ship, fuel, cargo) {
    const dest = DESTINATIONS.find((d) => d.id === activeId);
    if (!dest) return;
    const hullPct = Math.round(hullFrac(s) * 100);
    const fuelPct = Math.round(fuelFrac(s) * 100);
    const slotted = Number.isFinite(cargo.slotCount) && cargo.slotCount > 0;
    const holdUsed = slotted ? (Array.isArray(cargo.slots) ? cargo.slots.length : 0) : Math.round(Number(cargo.usedVolume) || 0);
    const holdCap = slotted ? cargo.slotCount : Math.round(Number(cargo.capVolume) || 0);
    const holdHtml = holdCap > 0
      ? `<button type="button" ${stationControlAttrs('hold-manifest')} class="sx-dh__vital sx-dh__vital--hold" data-hold data-pop-owner aria-label="Hold ${holdUsed} of ${holdCap}${slotted ? ' slots' : ''} used. Open the cargo manifest.">Hold <b>${holdUsed}/${holdCap}</b></button>`
      : '';
    const html =
      `<div class="sx-dh__where">` +
        `<p class="sx-dh__station">${escapeHtml(st.name || 'Station')}</p>` +
        `<h1 class="sx-dh__door">${escapeHtml(dest.label)}</h1>` +
      `</div>` +
      `<div class="sx-dh__purse">` +
        `<p class="sx-dh__credits"><span class="sx-dh__credits-k">Credits</span><strong class="sx-dh__credits-v">${formatCount(credits(s))}</strong></p>` +
        `<p class="sx-dh__vitals">` +
          `<span class="sx-dh__vital${hullPct < 70 ? ' is-warn' : ''}">Hull <b>${hullPct}%</b></span>` +
          `<span class="sx-dh__vital${fuelPct < 45 ? ' is-warn' : ''}">Fuel <b>${fuelPct}%</b></span>` +
          holdHtml +
        `</p>` +
      `</div>`;
    if (html === doorHeadSig) return;
    doorHeadSig = html;
    doorHeadEl.innerHTML = html;
  }

  function renderStatus() {
    syncKiteEntry();
    const s = state();
    const dockedStationId = stationId();
    if (rootEl && rootEl.dataset && rootEl.dataset.stationId !== dockedStationId) {
      if (dockedStationId) rootEl.dataset.stationId = dockedStationId;
      else delete rootEl.dataset.stationId;
    }
    effects.credits(credits(s));
    const ship = playerEntity(s);
    const fuel = (s && s.fuel) || {};
    const cargo = (s && s.player && s.player.cargo) || {};
    const costs = actionCosts();

    const hullF = hullFrac(s);
    const fuelF = fuelFrac(s);
    const holdF = cargoFrac(s);
    const carrying = Number(cargo.usedVolume) > 0;

    const vitals = [
      {
        k: 'hull', label: 'Hull', frac: hullF, tone: vitalTone(hullF, 'hull'),
        value: `${formatCount(ship && ship.hull)} / ${formatCount(ship && ship.hullMax)}`,
        aria: `Hull ${(hullF * 100).toFixed(0)} percent`,
        acts: [vitalActHtml('repair', costs.repair, 'Repair'),
               vitalActHtml('wash', costs.wash, 'Wash', true),
               vitalActHtml('insurance', costs.insurance, s.player?.insurance?.insuredModules ? 'Insured' : 'Insure', true)],
      },
      {
        k: 'fuel', label: 'Fuel', frac: fuelF, tone: vitalTone(fuelF, 'fuel'),
        value: `${formatCount(fuel.current)} / ${formatCount(fuel.max)}`,
        aria: `Fuel ${(fuelF * 100).toFixed(0)} percent`,
        acts: [vitalActHtml('refuel', costs.refuel, 'Refuel'), decantActHtml(s, fuel)],
      },
      {
        k: 'hold', label: 'Hold', frac: holdF, tone: vitalTone(holdF, 'hold'), openHold: true,
        // CARGO-BUILD-1: the bag's slot count is the capacity a trader reads here;
        // volume stays a physical readout inside the hold popup.
        value: Number.isFinite(cargo.slotCount) && cargo.slotCount > 0
          ? `${formatCount(Array.isArray(cargo.slots) ? cargo.slots.length : 0)} / ${formatCount(cargo.slotCount)} slots`
          : `${formatCount(cargo.usedVolume)} / ${formatCount(cargo.capVolume)} units`,
        aria: Number.isFinite(cargo.slotCount) && cargo.slotCount > 0
          ? `Cargo hold ${formatCount(Array.isArray(cargo.slots) ? cargo.slots.length : 0)} of ${formatCount(cargo.slotCount)} slots used`
          : `Cargo hold ${formatCount(cargo.usedVolume)} of ${formatCount(cargo.capVolume)} units`,
        acts: [carrying
          ? `<button type="button" ${stationControlAttrs('sell')} class="k-word k-word--fine fh-key fh-key--small sxb-vital__act" data-vital-act="sell"` +
            ` aria-label="Sell cargo at this station">Sell</button>`
          : '',
          // FB-124 — the manifest cover lives on the hold row it prices.
          vitalActHtml('cargoInsure', costs.cargoInsure, 'Cover', true)],
      },
    ];
    // FB-049 — the note is an instrument, and instruments need a visible home. One action
    // unit (like Munitions/Rights): present only while there is a balance to settle or a
    // line left to draw.
    const debtCr = Math.max(0, Math.round(Number(s.player && s.player.debt) || 0));
    const loanOpen = !!(costs.loan && !costs.loan.disabled);
    if (debtCr > 0 || loanOpen) {
      vitals.push({
        k: 'note', label: 'Ledger', frac: 0, tone: debtCr > 0 ? 'warn' : 'ok', track: false,
        value: debtCr > 0 ? `Debt ${formatCount(debtCr)} cr` : 'Credit line open',
        aria: debtCr > 0
          ? `${formatCount(debtCr)} credits owed — stale notes levy a daily bounty share`
          : 'A note can be drawn at this berth',
        acts: [
          vitalActHtml('settle', costs.settle, 'Settle'),
          vitalActHtml('loan', costs.loan, 'Draw', true),
        ],
      });
    }
    // Munitions has no meter in state, so it appears only when there is something to load, and only
    // on a hull whose weapons draw munitions. Count, load and price come from the same source the
    // hub's service strip reads (munitionsService), so the two screens never disagree.
    const munitions = munitionsService(s, ship, opts.serviceQuote);
    if (munitions.shown && munitions.need > 0) {
      const rearm = munitions.item;
      const muniAboard = munitions.aboard;
      const load = munitions.target;
      vitals.push({
        k: 'muni', label: 'Munitions',
        frac: Math.min(1, muniAboard / load),
        // the tile speaks its own urgency: an empty magazine is a bad reading (red dial), a thin
        // one warns, a topped-up one is merely a fact (stationLayouts data-tone hues)
        tone: muniAboard <= 0 ? 'bad' : muniAboard < load * 0.3 ? 'warn' : 'ok',
        track: false,
        value: `${formatCount(muniAboard)} / ${formatCount(load)}`, aria: `Munitions low: ${formatCount(muniAboard)} aboard of a ${formatCount(load)}-round load`,
        acts: [vitalActHtml('resupply', rearm.actionable
          ? { text: `${formatCount(rearm.amount)} mun · ${rearm.priceText}`, tone: 'warn', title: `Rearm · ${rearm.detail} · ${rearm.priceText}` }
          : { text: rearm.priceText, disabled: true, tone: 'gain', why: rearm.why }, 'Rearm')],
      });
    }
    // Claimed rights surface only while there is something to redeem — like Munitions, this is
    // an action unit, not a permanently-present tile.
    const rightsHeld = Math.max(0, Math.floor(Number(s.player && s.player.salvageRights) || 0));
    if (rightsHeld > 0) {
      vitals.push({
        k: 'rights', label: 'Salvage Rights', frac: 0, tone: 'ok', track: false,
        value: `${rightsHeld}`, aria: `${rightsHeld} salvage rights held`,
        acts: [vitalActHtml('rights', costs.rights, 'Redeem')],
      });
    }
    // A paid yard job is work the player is owed visibility on: the meter is the job itself.
    // The periodic re-render keeps progress, queue and holding live while the row exists.
    if (costs.survey) {
      vitals.push({
        k: 'search',
        label: 'Survey',
        frac: 0,
        tone: costs.survey.disabled ? 'warn' : 'ok',
        track: false,
        value: costs.survey.disabled ? 'Holding' : 'Seal unread',
        aria: costs.survey.title || 'Buy a survey fix for the sealed cache in this sector',
        acts: [vitalActHtml('survey', costs.survey, 'Buy fix')],
      });
    }
    const yard = yardJobReadout(s);
    if (yard) {
      vitals.push({
        k: 'industry', label: yard.label, frac: yard.frac, tone: yard.tone, track: true,
        value: `${yard.status} · ${yard.value}`,
        aria: yard.aria,
        detail: yard.detail,
        acts: [],
      });
    }

    const vitalsHtml = vitals.map(vitalHtml).join('');
    if (vitalsHtml !== readoutsSignature) {
      // The same vitals in the same order are patched in place, so a repair glides the dial up
      // instead of redrawing it; a vital arriving or leaving rebuilds the row.
      if (!patchVitals(vitals)) vitalsEl.innerHTML = vitalsHtml;
      readoutsSignature = vitalsHtml;
    }

    const dep = costs.undock || {};
    const depState = dep.tone === 'gain' ? 'ready' : (dep.tone === 'warn' ? 'check' : 'risk');
    launchEl.setAttribute('data-state', depState);
    launchEl.classList.toggle('fh-key--hazard', depState === 'risk');
    launchEl.classList.toggle('fh-key--primary', depState !== 'risk');
    if (dep.title) {
      launchEl.setAttribute('title', dep.title);
      launchEl.setAttribute('aria-label', `Undock. ${dep.title}`);
    }
    // The sub-word under Undock: Ready · Check · Risk (the tab check reads exactly these).
    setTextIfChanged(launchStateEl, titleCaseWords(depState));

    const st = resolveStation(ctx);
    renderDoorHead(s, st, ship, fuel, cargo);
    setTextIfChanged(crestName, st.name || 'Station');
    // The berth you are docked at is itself a door: the crest name opens the station dossier.
    const dockedRef = stationId() ? 'station:' + stationId() : null;
    if (crestName && crestName.getAttribute('data-entity') !== dockedRef) {
      crestName.classList.remove('sf-entity-link');
      crestName.removeAttribute('data-entity');
      crestName.removeAttribute('role');
      crestName.removeAttribute('tabindex');
      if (dockedRef) decorateEntityNode(crestName, dockedRef);
    }
    // The ident line carries the holding faction's name — a faction door, not just a caption.
    const identSig = `${st.typeLabel}|${st.factionName}`;
    if (identEl && identEl.dataset.identSig !== identSig) {
      identEl.dataset.identSig = identSig;
      const parts = [];
      if (st.typeLabel) parts.push(escapeHtml(st.typeLabel));
      if (st.factionName) {
        parts.push(st.factionId
          ? entitySpanHtml('faction:' + st.factionId, escapeHtml(st.factionName))
          : escapeHtml(st.factionName));
      }
      identEl.innerHTML = parts.join(' · ');
    }
    // Ticker line stays under the name. Leftover event card (badge/title/body/eventId) paints
    // beside it when this berth has a stored leftover card or a live leftover event. Leftover
    // story ledger paints on .sxb-berth__ledger through the same leftover writer.
    let arrival = { news: null, eventCard: null };
    try { arrival = buildDockArrival(s, { id: stationId(), name: st.name, services: st.services, typeLabel: st.typeLabel, factionName: st.factionName }); } catch (_) { /* keep empty arrival */ }
    writeBerthArrival(
      { newsEl, cardEl: eventEl, state: s },
      arrival,
      '',
    );
    // Shipworks borrows the bay to preview another hull. Everywhere else the ship in the bay
    // is the hull the mechanic just read.
    if (activeId !== 'shipworks') berth.show(s, arrival && arrival.hull);
    renderHandoff();
  }

  vitalsEl.addEventListener('click', (ev) => {
    const hold = ev.target.closest('[data-hold]');
    if (hold) {
      if (!popEl.hidden && popKind === 'sx-pop--hold') { closePop(); return; }
      openHoldPop(hold);
      return;
    }
    const act = ev.target.closest('[data-vital-act]');
    if (!act) return;
    const id = act.getAttribute('data-vital-act');
    if (id === 'sell') { navigate('market', { tradeMode: 'sell' }); return; }
    runAction(id);
  });

  if (typeof doorHeadEl.addEventListener === 'function') doorHeadEl.addEventListener('click', (ev) => {
    const hold = ev.target.closest('[data-hold]');
    if (!hold) return;
    if (!popEl.hidden && popKind === 'sx-pop--hold') { closePop(); return; }
    openHoldPop(hold);
  });

  launchEl.addEventListener('click', () => runAction('undock'));

  function applyDockAttention({ allowAutoOpen = false, refreshActive = true, choiceDock = false } = {}) {
    const s = state();
    if (isChoiceECourierReady(s, stationId())) {
      lastMissionAttention = null;
      const courierAttention = {
        kind: 'courier',
        autoOpen: true,
        destination: 'bar',
        title: 'Settlement courier waiting',
      };
      dock.setAttention('bar', {
        badge: '!',
        title: "Bar — settlement courier: Contract settled. New one's open.",
      });
      if (allowAutoOpen && !attentionAutoOpenedThisDock) {
        attentionAutoOpenedThisDock = true;
        navigate('bar');
      }
      restoreDestinationGloss();
      return courierAttention;
    }
    const attention = missionDockAttention(s, stationId());
    lastMissionAttention = attention;
    if (attention) {
      const why = attention.kind === 'accept'
        ? `Missions — ${attention.reason}`
        : `Missions — ${attention.title}: ${attention.reason}`;
      dock.setAttention('contracts', { badge: attention.badge, title: why });
    } else {
      dock.setAttention(null);
    }
    if ((choiceDock || (allowAutoOpen && attention && attention.autoOpen)) && !attentionAutoOpenedThisDock) {
      attentionAutoOpenedThisDock = true;
      navigate('contracts', {
        missionId: attention && attention.focusMissionId,
        attention,
        focusSurface: choiceDock ? 'board' : ((attention && attention.surface) || 'board'),
      });
      restoreDestinationGloss();
      return attention;
    }
    // If already on Missions, re-focus the attention row without changing tab.
    if (refreshActive && activeId === 'contracts' && attention) {
      const screen = screenCache.get('contracts');
      if (screen && typeof screen.onShow === 'function') {
        screen.onShow({
          ...ctx,
          missionId: attention.focusMissionId,
          attention,
          focusSurface: attention.surface,
        });
      }
    }
    restoreDestinationGloss();
    return attention;
  }

  function refresh(_nextCtx, options = {}) {
    // INF-095: the cached app survives undock; event-driven refreshes while hidden are DOM
    // churn nobody sees. onShow renders everything from live state, so resume needs no catch-up.
    if (!shown) return;
    offerReturnLoad();
    renderStatus();
    lawFineDesk.refresh();
    effects.syncPolicy();
    if (kiteOpen && !kiteHere()) closeKite(state().ui?.docked === true);
    applyDockAttention({ allowAutoOpen: false, refreshActive: !options.periodic && !kiteOpen });
    if (kiteOpen) { kiteScreen.refresh(); return; }
    // The global UI loop calls this every 18 frames so live hull/fuel/credit readouts stay current.
    // Station operation screens are event-driven and contain real pointer targets. Rebuilding them
    // on that cadence replaces hovered nodes and briefly leaves new Shipworks labels at their
    // unprojected/default position until the following animation frame.
    if (activeId === 'concourse') {
      concourseScreen.refresh();
      return;
    }
    if (options.periodic) { screenCache.get(activeId)?.beat?.(); return; }
    const dest = DESTINATIONS.find((d) => d.id === activeId);
    if (dest) {
      const screen = screenCache.get(dest.id);
      if (screen && typeof screen.refresh === 'function') {
        screen.refresh({
          ...ctx,
          missionId: lastMissionAttention && lastMissionAttention.focusMissionId,
          attention: lastMissionAttention,
        });
      }
    }
  }

  // Implicit exits (Esc / B / E / backdrop) must resolve here — otherwise they do nothing (Esc dead,
  // backdrop dead). Two paths reach us: the exit gate calls the registered owner (Esc/keys), and the
  // screen-manager backdrop emits station:exitRequest straight on the bus. Handle both.
  function requestStationExit(req = {}) {
    // A second leave request over the open departure check confirms it: E pressed twice launches,
    // the same as the check's own Launch word (lane 1, 12-07: keyboard and pad players were stuck
    // docked because E re-opened the check forever). A click on the backdrop is a click away and
    // only closes the check. Esc and pad B close it before they reach here (back()).
    if (departurePopOpen()) {
      closePop();
      if (req.source !== 'backdrop') commitUndock();
      return;
    }
    const dep = departureNow();
    const intent = req.intent === 'explicit' ? 'explicit' : 'implicit';
    const trial = departureTrial(state(), arrivalRig);
    if (stationExitNeedsConfirm(intent, dep.state, !!req.held) || (trial && !req.held)) { openDeparturePop(trial); return; }
    commitUndock();
  }
  try { setStationExitOwner({ requestStationExit }); } catch (_) {}
  let offExit = null;
  if (ctx && ctx.bus && typeof ctx.bus.on === 'function') {
    const handler = (req) => requestStationExit(req || {});
    ctx.bus.on('station:exitRequest', handler);
    offExit = () => { try { ctx.bus.off && ctx.bus.off('station:exitRequest', handler); } catch (_) {} };
  }

  renderStatus();
  berth.show(state());
  // Arrival lands on the calm Concourse — five doors, not a dashboard.
  arriving = true; // the first navigate does not settle the panel: arrive() choreographs it
  navigate('concourse');
  arriving = false;
  let pendingArrival = true;
  function resetDockAttention() {
    seenSideLot = null;
    guideThisDock = false;
    arrivalRig = null;
    remedyReturn = null;
    pendingArrival = true;
    attentionAutoOpenedThisDock = false;
    pendingReceipts.length = 0;
  }
  function resetSessionState() {
    resetDockAttention();
    receiptHistory.length = 0;
    commsUnread = 0;
    shownTradeIntentIds.clear();
    retiredMarketTradeIntentIds.clear();
    presentedStoreSentenceOfferId = null;
    delete app.dataset.acceptedOutcome;
    clearReceiptBanner();
    setCommsOpen(false);
    renderCommsHistory();
  }
  for (const event of ['game:new', 'game:newGame', 'save:loaded']) subscribe(event, resetSessionState);
  // Undock (moment 5): the panel fades out cleanly; keep footer controls live until screen closes.
  subscribe('dock:undocked', () => {
    resetDockAttention();
    clearReceiptStroke();
    stopMechanical(bodyEl);
    bodyEl.classList.add('k-out');
  });

  /** Back out of a door to the hub. True when it moved (Esc and the rail's Back both land here). */
  function back() {
    if (!shown) return false;
    if (popOpen) { closePop(); return true; }
    if (commsOpen) {
      setCommsOpen(false);
      if (isFocusableControl(commsToggle)) {
        try { commsToggle.focus({ preventScroll: true }); } catch (_) {}
      }
      return true;
    }
    if (kiteOpen) { closeKite(); return true; }
    if (!activeId || activeId === 'concourse') return false;
    const left = activeId;
    navigate('concourse');
    const door = concourseScreen.el.querySelector(`[data-cc-door="${left === 'bar' ? 'bar' : left}"]`);
    try { door?.focus({ preventScroll: true }); } catch (_) {}
    if (ctx && ctx.bus) ctx.bus.emit('audio:cue', { id: 'ui_back' });
    return true;
  }

  function activeScreen() {
    if (kiteOpen) return kiteScreen;
    if (activeId === 'concourse') return concourseScreen;
    const dest = DESTINATIONS.find((d) => d.id === activeId);
    return dest ? screenCache.get(dest.id) : null;
  }

  return {
    el: app,
    refresh,
    navigate,
    back,
    /** The screen's onKey: the door keys 1-4. True when the key was taken. */
    handleKey(ev) { return !!(ev && handleDigitKey(ev)); },
    onShow() {
      shown = true; commands.setEnabled(true); effects.show();
      // Docking and input can arrive from separate realms. A fresh keydown
      // arms that key immediately, even if its flight release never arrived.
      dockConfirmGuard?.();
      dockConfirmGuard = installCarriedConfirmFence(window);
      lawFineDesk.setActive(true);
      // A child screen such as Manifest covers this same dock. Returning resumes the player's
      // active view.
      const enteringDock = pendingArrival;
      if (enteringDock) {
        arrivalRig = departureRig(state());
        guideThisDock = firstDockHandoffVisible(state(), stationId());
      }
      bodyEl.classList.remove('k-out');
      footEl.classList.remove('k-out');
      // A stranger's first dock has one obvious next action: the job board, with the recommended
      // job selected. Every later dock arrives in the bay (the hub).
      const choiceArrival = enteringDock && isChoiceDock(state(), stationId());
      const arrivalDoor = enteringDock ? stationArrivalDestination(state(), stationId()) : null;
      if (arrivalDoor && activeId !== arrivalDoor) {
        // A door that cannot mount must never strand the arrival: the hub always can.
        let opened = false;
        try { opened = navigate(arrivalDoor, choiceArrival ? { focusSurface: 'board' } : undefined); }
        catch (err) { console.error('[station] arrival door failed', arrivalDoor, err); }
        if (opened === false) navigate('concourse');
      }
      if (choiceArrival) attentionAutoOpenedThisDock = true;
      renderStatus();
      berth.show(state());
      berth.setActive(activeId);
      // Arrival (moment 4) on the station's first show after dock:docked.
      if (pendingArrival) { pendingArrival = false; arrive(); }
      // Berth-service receipts that posted before this show (dock toll, scan-adjacent charges)
      // were queued by showReceipt's hidden gate — drain them now that the surface is live.
      while (pendingReceipts.length) {
        const row = pendingReceipts.shift();
        showReceipt(row.kind, row.title, row.delta);
      }
      // The owed first-dock sentence joins the same receipt lane — its offer may have
      // replayed before this mount existed, and the paused sim has no ticks to retry on.
      presentOwedStoreSentence();
      arrivalPresenter.show();
      lifePresenter.show();
      // Badge doors/rail on arrival without yanking the player off the Concourse.
      applyDockAttention({ allowAutoOpen: false, refreshActive: false });
      const scr = activeScreen();
      if (scr && typeof scr.onShow === 'function') {
        try {
          scr.onShow({
            ...ctx,
            missionId: lastMissionAttention && lastMissionAttention.focusMissionId,
            attention: lastMissionAttention,
            focusSurface: lastMissionAttention?.surface,
          });
        } catch (_) {}
      }
      app.dataset.activeSurface = activeId || 'concourse';
      delete app.dataset.acceptedOutcome;
      if (rootEl && rootEl.dataset) rootEl.dataset.activeSurface = activeId || 'concourse';
      // First focus lands cleanly on the active dock tile (or primary service/door on Concourse),
      // while returning from Pause/Map/Codex preserves a valid live control inside the station.
      const existingFocus = typeof document !== 'undefined' ? document.activeElement : null;
      const keepFocus = !enteringDock && existingFocus && rootEl.contains(existingFocus) && isFocusableControl(existingFocus);
      const activeTile = activeId === 'concourse'
        ? (concourseScreen.el.querySelector('.sx-cc-door') || concourseScreen.el.querySelector('.sx-cc-svc__primary'))
        : (dock.el && dock.el.querySelector('.sx-tile.is-active'));
      if (!keepFocus && !isConfirmOpen() && activeTile) {
        activeTile.setAttribute('data-sx-quiet-focus', '');
        activeTile.addEventListener('keydown', clearQuietFocus);
        activeTile.addEventListener('blur', clearQuietFocus);
        try { activeTile.focus({ preventScroll: true }); } catch (_) {}
      }
      if (remedyReturn?.screen) {
        returnToGuide(remedyReturn.origin);
        remedyReturn = null;
      }
      offerReturnLoad();
    },
    onHide() {
      if (dockConfirmGuard) { dockConfirmGuard(); dockConfirmGuard = null; }
      clearRefreshTimers();
      if (guideReturnFrame) { cancelUiFrame(guideReturnFrame); guideReturnFrame = 0; }
      if (phoneScrollFrame) { cancelUiFrame(phoneScrollFrame); phoneScrollFrame = 0; }
      lawFineDesk.setActive(false);
      lifePresenter.hide();
      arrivalPresenter.hide();
      finishReturnSummary(state());
      shown = false; commands.setEnabled(false); effects.hide();
      stopMechanical(bodyEl);
      clearReceiptBanner();
      setCommsOpen(false);
      const bulletin = app.querySelector('.so-bulletin');
      if (bulletin) bulletin.open = false;
      closePop({ immediate: true });
      dock.setAttention(null);
      restoreDestinationGloss();
      lastMissionAttention = null;
      berth.setActive(null);
      const scr = activeScreen();
      if (kiteOpen) closeKite(false);
      else if (scr && typeof scr.onHide === 'function') { try { scr.onHide(); } catch (_) {} }
    },
    dispose() {
      if (dockConfirmGuard) { dockConfirmGuard(); dockConfirmGuard = null; }
      clearRefreshTimers();
      if (guideReturnFrame) { cancelUiFrame(guideReturnFrame); guideReturnFrame = 0; }
      if (phoneScrollFrame) { cancelUiFrame(phoneScrollFrame); phoneScrollFrame = 0; }
      if (popFocusFrame) { cancelUiFrame(popFocusFrame); popFocusFrame = 0; }
      lawFineDesk.dispose();
      kiteButton.removeEventListener('click', openKite);
      kiteScreen?.dispose();
      lifePresenter.dispose();
      arrivalPresenter.dispose();
      shown = false; commands.dispose(); effects.dispose();
      stopMechanical(bodyEl);
      rootEl.classList.remove('sx-observatory');
      rootEl.removeAttribute('data-fh-temp');
      rootEl.removeAttribute('data-fh-register');
      berth.dispose();
      places.dispose();
      stopFloating();
      closePop({ immediate: true });
      clearReceiptBanner();
      if (receiptPlacementFrame) {
        cancelUiFrame(receiptPlacementFrame);
        receiptPlacementFrame = 0;
      }
      window.removeEventListener('resize', refreshReceiptPlacement);
      rootEl.removeEventListener('scroll', refreshReceiptPlacement, true);
      window.removeEventListener('keydown', onEscCapture, true);
      window.removeEventListener('keydown', onDigitShortcut);
      if (offExit) offExit();
      subscriptions.splice(0).forEach((off) => off());
      try { dock.dispose && dock.dispose(); } catch (_) {}
      try { dockRail.dispose(); } catch (_) {}
      try { setStationExitOwner(null); } catch (_) {}
      screenCache.forEach((s) => { try { s.dispose && s.dispose(); } catch (_) {} });
      screenCache.clear();
      app.remove();
    },
  };
}

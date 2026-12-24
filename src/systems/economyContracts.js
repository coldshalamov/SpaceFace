// economyContracts.js — BP-12 packet ECONOMY_BORN_MISSIONS ("Missions Born From The Field").
//
// The board isn't random — a fuel-run appears BECAUSE fuel actually got scarce out here, and the
// offer says so. This is a board-augment SOURCE: on `dock:docked` it reads the LOCAL + NEIGHBOR
// sector signals through the shipped field contract (sectorSim.sectorSignalFor), and when the
// dominant driver crosses a real threshold it emits AT MOST ONE `mission:offered` for that
// station-epoch, shaped EXACTLY like a missions.js board offer so the existing accept path
// (accept → _ensureMissionTargets → spawnBudget; completion → economy:grantCredits) consumes it
// unchanged.
//
// CRITICAL DISCIPLINE (the packet's failure modes, enforced structurally):
//   • OFFERS ONLY — this system NEVER writes state.missions (missions.js owns boards/active).
//     It emits the same `mission:offered` hook salvage.js already uses.
//   • Dedupe per station-epoch — one field evaluation per (stationId, epoch); re-docking inside
//     the same epoch is silent.
//   • Seeded — mulberry32(hash32(seed, stationId, epoch, 'econContract')); SELECTION is keyed to
//     the field driver (selectEconContract is roll-free), rng covers only qty/destination variety.
//   • Rewards are cosmetic-faction rep only (offer.factionId = the station's faction, exactly like
//     board offers) — hostility never couples to factionId (scanner.isHostileToPlayer owns that).
//   • Payout is tethered to the LIVE field (scarcity pay scales with modeled pricePressure).
//   • A calm field may post one bounded maintenance recovery; it never grants idle income.
//
// noTouch honored: missions.js / sectorSim.js / economy.js / dangerModel.js are imported read-only
// (their exported contracts), never edited. Budget: spawn:none at offer time · voice: one 'news'
// line per offer · draw:none.

import { dedupError } from '../core/warnDedup.js';
import { pluralWord } from '../core/numberFormat.js';
import { SECTORS, SECTOR_BY_ID } from '../data/sectors.js';
import { ECONOMY_BALANCE as BALANCE } from '../data/economyDerived.js';
import { quoteMissionEconomics, affordableContractQuantity, economicRiskTier } from '../economy/economyMissionTerms.js';
import { COMMODITIES, COMMODITY_BY_ID as CMDTY_BY_ID } from '../data/commodities.js';
import { stationBerthAdmits } from '../data/frontierRumors.js';
import { FACTION_BY_ID } from '../data/factions.js';
import { MISSION_TYPES, MISSION_TUNING, withBountyHeadMoney } from '../data/missions.js';
import { hash32, mulberry32 } from '../core/rng.js';
import { sectorSignalFor, effectiveDangerTierFor } from './sectorSim.js';
import { starvedIndustryNeedFor, marketStockStatus } from './economy.js';
import { economyLiveEvents } from '../economy/marketModel.js';
import { isPlayerWanted, heatLevelFor, wantedTierFor, HEAT_ESCAPE_FENCE_PAY_MULT } from './heat.js'; // READ-ONLY heat reads (C11)
import {
  DENIABLE_PAY_SCALE, DENIABLE_CAUSE_TAG, DENIABLE_AMBUSH_CLAUSE, OUTLAW_FRIENDLY_PERSONALITIES,
  ECON_CONTRACT_TEMPLATES, selectEconContract, fillCause, SCARCITY_PAY_SCALE, BLOCKADE_PAY_SCALE, BLOCKADE_RELIEF_CMDTYS,
  FIRST_TRADE_CONTRACT_STATION_ID,
  buildFirstTradeOffer,
  starvedOfferProse,
  SHORTAGE_GATE_REPAIR, isShortageGateRepair, shortageGateRepairProse,
} from '../data/economyContractTemplates.js';
import { isFenceBurned, emboldenedBonus } from '../data/deniableAftermath.js'; // READ-ONLY (C11 follow-ups)
import {
  FENCES, FENCE_BY_ID, FENCE_ROUTE_CAUSE_TAG, FENCE_ROUTE_LEGS, FENCE_ROUTE_LEG_PAY_SCALE,
  FENCE_ROUTE_LEG_WINDOW, fenceAmbushChance, fenceAppearsAt, fenceDealShape, fenceForStation, fenceRouteReady,
  fenceRowOf,
} from '../data/fences.js'; // READ-ONLY (U-B: fences with faces; fenceDesk is the ledger's writer)
import {
  massDeclarationForTarget, massDiscrepancy, normalizeMassScaleState, physicalMassT,
} from './cargoCustody.js';
import { slotFitFor } from './cargoHold.js';
import { openingTicketSettled } from '../data/starterJobs.js';

const TYPE_BY_ID = new Map(MISSION_TYPES.map((t) => [t.type, t]));

// AL-STORY-1 (row 423) — three authored "manifest declaration" cases. Each posts a real
// native tow_recovery whose params.massU equals the DECLARED weight on the papers; the
// body itself is heavier. Nothing about the measured value appears in the offer — the
// only honest way to learn it is to load the rope and hold it, then keep the slip.
const MASS_SCALE_CONTRACTS = Object.freeze([
  Object.freeze({
    kind: 'weight_audit', stationId: 'station_helios', declaredMassT: 20,
    issuer: 'Helios Variance Office', reference: '47-A',
    title: 'Manifest audit — declared 20 t',
    brief: 'The Variance Office wants this recovered unit audited against its papers, not its weight on faith. The manifest declaration is 20 t. Load it on the line and hold — the rope reads the true weight. Keep the weight slip and file it at customs.',
    summary: 'A recovery whose manifest declaration is 20 t. Weigh it on the line; file the slip at customs.',
  }),
  Object.freeze({
    kind: 'sealed_recovery', stationId: 'station_smuggler', declaredMassT: 24,
    issuer: 'Oriel Pask', reference: 'sealed consignment',
    title: 'Sealed recovery — declared 24 t',
    brief: 'A sealed consignment, declared 24 t on paper and worth whatever it actually weighs. Recover it — but read it on the line before you land it. Keep the weight slip; Oriel reads scales.',
    summary: 'Sealed cargo, declared 24 t. Weigh it before you land it; the slip is the negotiation.',
  }),
  Object.freeze({
    kind: 'carrier_frame', stationId: 'station_ceres', declaredMassT: 32,
    issuer: 'Ceres Dock Registrar', reference: 'disputed declaration',
    title: 'Carrier declaration — declared 32 t, disputed',
    brief: 'A carrier filed a 32 t declaration on this unit and the registrar doubts it. Tow it, let the line give the true reading, and file the weight slip at customs — the issuer’s papers are the thing on trial, not yours.',
    summary: 'A disputed manifest: declared 32 t. The rope gives the reading; customs files it against the issuer.',
  }),
]);

// Only kinds/stations with an authored customs outcome may be selected for filing — the
// sealed-recovery slip has no customs outcome and is never pickable.
const MASS_SCALE_FILING_OUTCOMES = Object.freeze({
  weight_audit: Object.freeze({ stationId: 'station_helios', outcome: 'mass_discrepancy_filed', statusText: 'WEIGHT SLIP FILED' }),
  carrier_frame: Object.freeze({ stationId: 'station_ceres', outcome: 'mass_frame_disputed', statusText: 'ISSUER DISPUTED' }),
});

// The first validated discrepancy gets one objective-channel caption: the line has
// established an undeclared load, the slip is kept, and the next action is named.
function massScaleCaptionText(decl, disc) {
  const declared = disc.declaredMassT;
  const measured = disc.measuredMassT;
  switch (decl.kind) {
    case 'weight_audit':
      return `Manifest declares ${declared} t — the line reads ${measured} t. The declaration was wrong. Keep the weight slip; file it at customs.`;
    case 'sealed_recovery':
      return `Papers declare ${declared} t and the rope reads ${measured} t — something undeclared is in there. Keep the slip; Oriel reads scales.`;
    case 'carrier_frame':
      return `The carrier declared ${declared} t; the line reads ${measured} t. That disputes the issuer's declaration, not your papers. File the slip at customs.`;
    default:
      return `Manifest declares ${declared} t — the line reads ${measured} t. Keep the weight slip.`;
  }
}

// station id → { id, name, type, factionId, sectorId } (same derivation missions/economy use).
const STATION_INFO = new Map();
for (const sec of SECTORS) {
  for (const st of (sec.stations || [])) {
    STATION_INFO.set(st.id, {
      id: st.id, name: st.name, type: st.type, tier: sec.tier || 0, size: st.size || 'M',
      services: st.services || [],
      factionId: st.factionId || sec.factionId, sectorId: sec.id,
    });
  }
}

const LEGAL_TRADE_CMDTYS = COMMODITIES.filter((c) => c.legality === 'legal').map((c) => c.id);
const SALVAGE_CMDTYS = ['cmdty_scrap_metal', 'cmdty_salvage_electronics']; // mirrors missions.js salvage_retrieval pool
const FUEL_CMDTY = 'cmdty_fuel_cells';

const DENIABLE_MIN_REP = -1000; // below any reachable standing: a deniable job asks for none
const FENCE_CLEAN_CLAUSE = 'Clean paper, short pay. I do not set up my own carriers.'; // mercy fence's card
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const round = Math.round;

/** True while the staged first-hour tutorial owns the voice channel (spec2/00 one-voice). */
export function isOnboardingActive(state) {
  const ob = state && state.onboarding;
  return !!(ob && ob.active && !ob.finished);
}

// ── ECON-P4 pure field-contract helpers (emit-only discipline; no missions authority) ─────────

/** Stable board-ready offer id: eco_<stationId>_<epoch>[_<slot>]. Pure. The optional slot
 *  distinguishes the two rows of one competing-feedstock evaluation (NXB-043). */
export function stableFieldOfferId(stationId, epoch, slot = '') {
  return slot ? `eco_${stationId}_${epoch}_${slot}` : `eco_${stationId}_${epoch}`;
}

/** Contract board epoch from simTime + refreshSec (missions config default 600). Pure. */
export function fieldContractEpoch(simTime, refreshSec = 600) {
  const step = Number(refreshSec) > 0 ? Number(refreshSec) : 600;
  return Math.floor((Number(simTime) || 0) / step);
}

/** True when this station already evaluated the given epoch. Pure over the dedupe bag. */
export function isStationEpochEvaluated(own, stationId, epoch) {
  if (!own || !stationId) return false;
  const bag = own.evaluatedEpochByStation;
  return !!(bag && bag[stationId] === epoch);
}

/**
 * Mark station+epoch evaluated in the local dedupe bag ONLY.
 * Does NOT write state.missions (missions.js owns boards/active).
 * Returns the bag for chaining; null when own is missing.
 */
export function markStationEpochEvaluated(own, stationId, epoch) {
  if (!own || typeof own !== 'object' || !stationId) return null;
  if (!own.evaluatedEpochByStation || typeof own.evaluatedEpochByStation !== 'object') {
    own.evaluatedEpochByStation = {};
  }
  own.evaluatedEpochByStation[stationId] = epoch;
  return own;
}

/** Ensure / return the local dedupe state bag (economyContracts only — not missions). */
export function ensureFieldContractState(state) {
  if (!state || typeof state !== 'object') {
    return { evaluatedEpochByStation: {}, firstTradeOffered: false };
  }
  if (!state.economyContracts || typeof state.economyContracts !== 'object') {
    state.economyContracts = { evaluatedEpochByStation: {}, firstTradeOffered: false };
  }
  if (!state.economyContracts.evaluatedEpochByStation
      || typeof state.economyContracts.evaluatedEpochByStation !== 'object') {
    state.economyContracts.evaluatedEpochByStation = {};
  }
  if (typeof state.economyContracts.firstTradeOffered !== 'boolean') {
    state.economyContracts.firstTradeOffered = !!state.economyContracts.firstTradeOffered;
  }
  return state.economyContracts;
}

/**
 * Plan the authored G06 first-trade offer for Helios. Deterministic for a seed.
 * Pure over seed + options; does not mutate state.
 */
export function planFirstTradeOffer(state, options = {}) {
  const seed = (state && state.meta && state.meta.seed) || 1;
  const cfg = (state && state.missions && state.missions.config) || MISSION_TUNING;
  const epoch = fieldContractEpoch(
    (state && state.simTime) || 0,
    (cfg && cfg.refreshSec) || 600,
  );
  return buildFirstTradeOffer(seed, {
    nonce: 'helios',
    expiresAtEpoch: epoch + 8,
    ...options,
  });
}

// Map-space sector distance → wu (same shape missions.js uses; deterministic, bounded).
function sectorDistanceWu(aSectorId, bSectorId) {
  if (!aSectorId || !bSectorId || aSectorId === bSectorId) return 600;
  const a = SECTOR_BY_ID.get(aSectorId), b = SECTOR_BY_ID.get(bSectorId);
  if (!a || !b || !a.position || !b.position) return 1800;
  const dx = b.position.x - a.position.x, dy = b.position.y - a.position.y;
  return clamp(600 + Math.hypot(dx, dy) * 650, 600, 6000);
}

function cmdtyName(id) { const c = CMDTY_BY_ID.get(id); return c ? c.name : 'cargo'; }

function offerClassFor(offer) {
  return offer && offer.type ? String(offer.type) : null;
}

export const economyContracts = {
  name: 'economyContracts',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this._ensureState();
    // missions._onExternalBoardOffer returns its accept/reject verdict through the synchronous
    // mission:offerBoarded event (bus.emit returns nothing). We hear it inside the same emit
    // that offered it, so a latch only commits after the board actually took the row.
    this._boardedOfferIds = new Set();
    this._deniableLatch = new Set(); // transient `${stationId}:${epoch}` — committed only once boarded
    this._onOfferBoarded = (p) => {
      if (p && p.offerId) {
        if (this._boardedOfferIds.size > 256) this._boardedOfferIds.clear();
        this._boardedOfferIds.add(p.offerId);
      }
    };
    this.bus.on('mission:offerBoarded', this._onOfferBoarded);
    this._onDocked = (p) => this._handleDock(p && p.stationId);
    this.bus.on('dock:docked', this._onDocked);
    // Only the market writer's acknowledgement can restore a parts counter. An intent,
    // a wrong lot, or a rejected freight transaction must never announce a repair.
    this._onFreightAccepted = (p) => this._onShortageRepairFreight(p);
    this.bus.on('economy:freightAccepted', this._onFreightAccepted);
    // Fresh runs reset dedupe. Loads restore it through deserialize before save:loaded fires.
    this._onStarted = () => this.newGame();
    this.bus.on('game:started', this._onStarted);
    // U-B: the fence desk says the next route leg is due; post it where the pilot just delivered.
    this._onRouteLegDue = (p) => {
      const fence = p && FENCE_BY_ID.get(p.fenceId);
      if (fence && p.pendingStationId) this._postRouteLeg(fence, p.pendingStationId, true);
    };
    this.bus.on('fence:routeLegDue', this._onRouteLegDue);
    // AL-STORY-1 — the durable receivers for the rope's measurement and the customs filing.
    this._onMassWeighed = (p) => this._recordMassWeigh(p);
    this.bus.on('tether:massWeighed', this._onMassWeighed);
    this._onMassScaleCompleted = (p) => this._recordMassScaleCompletion(p);
    this.bus.on('mission:completed', this._onMassScaleCompleted);
    this._onMassSlipFiled = (p) => this._recordMassSlipFiling(p);
    this.bus.on('customs:massSlipFiled', this._onMassSlipFiled);
    // Filed-slip notices are held while docked (the toast feed is invisible under
    // ui-modal-open); undock re-presents them on the first flight frame, once each.
    this._onMassScaleUndock = () => {
      const ms = this.state && this.state.economyContracts && this.state.economyContracts.massScale;
      const queue = ms && ms.pendingNotices;
      if (!queue || !queue.length) return;
      ms.pendingNotices = [];
      for (const notice of queue) this.bus.emit('toast', { text: notice.text, kind: 'info', ttl: 10 });
    };
    this.bus.on('dock:undocked', this._onMassScaleUndock);
    // A docked save restores into flight with no dock:undocked (the save owner's
    // reconciliation clears docking itself). The toast presenter mounts after this
    // handler, so the load only marks the drain due — update() paints the notices on
    // the first visible-flight tick, exactly once.
    this._massScaleDrainDue = false;
    this._onMassScaleLoaded = () => { this._massScaleDrainDue = true; };
    this.bus.on('save:loaded', this._onMassScaleLoaded);
    // economyContracts is NOT in PRODUCTION_UPDATE_ORDER — its update() never runs on the
    // real route. The drain rides `economy:tick`, which the economy system (in the order)
    // emits unconditionally on every update; `save:loaded` only marks the drain due, and
    // the first visible-flight tick paints the notices once.
    this._onMassScaleTick = () => this._drainMassScaleNotices();
    this.bus.on('economy:tick', this._onMassScaleTick);
  },

  _drainMassScaleNotices() {
    if (!this._massScaleDrainDue) return;
    const st = this.state;
    if (!st || st.mode !== 'flight') return;
    const docked = !!(st.ui && st.ui.docked) || !!(st.player && st.player.flags && st.player.flags.docked);
    if (docked) return;
    this._massScaleDrainDue = false;
    this._onMassScaleUndock();
  },

  update() {
    this._drainMassScaleNotices();
  },

  newGame() {
    this.state.economyContracts = { evaluatedEpochByStation: {}, firstTradeOffered: false };
    if (this._boardedOfferIds) this._boardedOfferIds.clear();
    if (this._deniableLatch) this._deniableLatch.clear();
  },

  _ensureState() {
    return ensureFieldContractState(this.state);
  },

  serialize() {
    const own = this._ensureState();
    return {
      evaluatedEpochByStation: { ...own.evaluatedEpochByStation },
      firstTradeOffered: !!own.firstTradeOffered,
      ...(own.shortageRepairs ? { shortageRepairs: JSON.parse(JSON.stringify(own.shortageRepairs)) } : {}),
      // AL-STORY-1: present only after the first validated write — old saves and byte-sensitive
      // sim snapshots must not grow a placeholder key.
      ...(own.massScale ? { massScale: normalizeMassScaleState(own.massScale) } : {}),
    };
  },

  deserialize(data) {
    const source = data && data.evaluatedEpochByStation;
    const evaluatedEpochByStation = {};
    if (source && typeof source === 'object') {
      for (const stationId of Object.keys(source).sort()) {
        const epoch = Number(source[stationId]);
        if (STATION_INFO.has(stationId) && Number.isFinite(epoch)) evaluatedEpochByStation[stationId] = Math.floor(epoch);
      }
    }
    this.state.economyContracts = {
      evaluatedEpochByStation,
      firstTradeOffered: !!(data && data.firstTradeOffered),
      ...(data && data.shortageRepairs && typeof data.shortageRepairs === 'object'
        ? { shortageRepairs: JSON.parse(JSON.stringify(data.shortageRepairs)) } : {}),
      // Only materialize when the save actually carries the slice — an old save means empty.
      ...(data && data.massScale && typeof data.massScale === 'object'
        ? { massScale: normalizeMassScaleState(data.massScale) } : {}),
    };
  },

  _epoch() {
    const cfg = (this.state.missions && this.state.missions.config) || MISSION_TUNING;
    return fieldContractEpoch(this.state.simTime, cfg.refreshSec || 600);
  },

  /**
   * Public station+epoch dedupe read — true when this station already evaluated the current
   * (or supplied) epoch. Emit-only system; never writes missions boards.
   */
  hasEvaluated(stationId, epoch = null) {
    const own = this._ensureState();
    const ep = epoch != null ? epoch : this._epoch();
    return isStationEpochEvaluated(own, stationId, ep);
  },

  _repOf(factionId) {
    const rec = factionId && this.state.factions ? this.state.factions[factionId] : null;
    return rec ? (rec.rep || 0) : 0;
  },

  /** Sector stations in authored order, minus any berth the pilot's standing can't dock at.
      Authored order keeps [0] the sector's primary berth and keeps the ungated surplus draw
      identical to the pre-gate stream — the gating is the only behavioral delta. */
  _dockableStations(sec) {
    return (sec && sec.stations || [])
      .filter((st) => stationBerthAdmits(st, this._repOf(st.factionId || sec.factionId), this.state));
  },

  /**
   * True when missions already owns this offer — either still listed on the station board or
   * already accepted into the active list. A taken-into-active offer is a delivered offer:
   * without this the latch would stay open and every later dock would re-emit (and be
   * rejected as) the same row.
   */
  _offerOnBoard(stationId, offerId) {
    const missions = this.state && this.state.missions;
    const board = missions && missions.boards && missions.boards[stationId];
    const slots = board && board.slots;
    if (Array.isArray(slots) && slots.some((row) => row && row.id === offerId)) return true;
    const active = missions && missions.active;
    if (Array.isArray(active) && active.some((row) => row
      && (row.id === offerId || row.sourceOfferId === offerId))) return true;
    return false;
  },

  /**
   * Emit mission:offered and report whether the board actually TOOK the row.
   * missions._onExternalBoardOffer emits mission:offerBoarded synchronously inside this emit
   * when it unshifts the row; the init listener captured the id, so a confirmed boarding is
   * readable the moment emit() returns. Board inspection is the belt to that suspenders.
   * When no missions board state exists at all (bare harness) the emit-only contract cannot
   * be confirmed or refused — treat the emit as delivered, matching the pre-gate semantics.
   */
  _emitOfferForBoard(stationId, offer) {
    this.bus.emit('mission:offered', offer);
    if (this._boardedOfferIds.delete(offer.id)) return true; // consumed: confirmed in this emit
    if (this._offerOnBoard(stationId, offer.id)) return true;
    const missions = this.state && this.state.missions;
    if (!missions || !missions.boards) return true;
    return false;
  },

  _handleDock(stationId) {
    try {
      if (!stationId) return;
      const info = STATION_INFO.get(stationId);
      if (!info) return; // gates / unknown stations post no contracts
      const own = this._ensureState();
      const epoch = this._epoch();
      const emittedClasses = new Set();

      // FND-PLAY-ONE-OPENER: at the Helios first dock Kessler's ticket is the
      // only live offer — no economy row (first-trade included) posts until
      // it is turned in. Every latch stays open, so the same rows post on
      // the next dock after the turn-in.
      if (stationId === FIRST_TRADE_CONTRACT_STATION_ID
        && isOnboardingActive(this.state) && !openingTicketSettled(this.state)) return;

      // G06: one authored first-trade teaching contract at Helios on/after first dock.
      // Emit-only — missions boards the offer via mission:offered. Once per run AND ONLY once
      // the row actually boards: a full board or a source-row collision must not spend the
      // latch — the same authored offer is re-attempted on the next dock until it lands.
      // A restored board already carrying the row commits the latch silently (no re-emit).
      if (stationId === FIRST_TRADE_CONTRACT_STATION_ID && !own.firstTradeOffered) {
        const firstTrade = planFirstTradeOffer(this.state);
        if (this._offerOnBoard(stationId, firstTrade.id)) {
          own.firstTradeOffered = true;
          const firstTradeClass = offerClassFor(firstTrade);
          if (firstTradeClass) emittedClasses.add(firstTradeClass);
        } else if (this._emitOfferForBoard(stationId, firstTrade)) {
          own.firstTradeOffered = true; // committed only after the board took the row
          const firstTradeClass = offerClassFor(firstTrade);
          if (firstTradeClass) emittedClasses.add(firstTradeClass);
          if (!isOnboardingActive(this.state)) {
            const line = `Contract posted at ${info.name}: ${firstTrade.title}`;
            const said = this.helpers && this.helpers.voice && typeof this.helpers.voice.say === 'function'
              ? this.helpers.voice.say({ channel: 'news', text: line, kind: 'contract' })
              : false;
            if (!said) this.bus.emit('toast', { text: line, kind: 'info', ttl: 4 });
          }
        }
        // else: the board refused it — the latch stays open and the next dock retries.
      }

      // U-B: a fence's route waits at the berth its last leg delivered to (retry if the board was full).
      this._postRouteLegsAt(stationId);

      // A newly posted shortage (or an aborted repair) can arrive after this epoch's field
      // evaluation. Retry this real need before the ambient cadence latch, without charging.
      // An already-boarded repair falls through: scheduled shortage windows run ~40 min,
      // and a live one must not starve every field evaluation of the berth's epoch cadence.
      const repair = this.planShortageRepairOffer(info, epoch);
      if (repair && !this._offerOnBoard(stationId, repair.id) && this._emitOfferForBoard(stationId, repair)) return;

      // C11: a WANTED pilot at an outlaw-friendly berth is offered the deniable job. It rides its
      // own per-station-epoch latch (separate from the field evaluation below) so a crime
      // committed AFTER an earlier calm dock in the same epoch still reaches the fence.
      if (this._offerDeniable(info, epoch)) return;

      // Dedupe per station-epoch: one field evaluation lands on the board per epoch.
      // "Evaluated" is committed ONLY when the epoch's offer actually boarded; a refused
      // offer leaves the epoch open so the identical seeded row retries on a later dock.
      if (!isStationEpochEvaluated(own, stationId, epoch)) {
        // NXB-043 — one evaluation may carry TWO rows: when the same feedstock is starving
        // two reachable yards, both bids post so the player sees the real competition.
        const offers = this.planOffers(info, epoch);
        if (!offers.length) markStationEpochEvaluated(own, stationId, epoch);
        else {
          const fieldClass = offerClassFor(offers[0]);
          if (fieldClass && emittedClasses.has(fieldClass)) {
            markStationEpochEvaluated(own, stationId, epoch);
          } else {
            // EMIT-ONLY: never writes state.missions — missions.js owns boards/active. The pair
            // is one evaluation: the class guard applies to it, not between its own rows.
            let boardedAny = false;
            for (const offer of offers) {
              if (this._offerOnBoard(stationId, offer.id)) {
                boardedAny = true; // boarded earlier — dedupe, silent
                continue;
              }
              if (!this._emitOfferForBoard(stationId, offer)) continue; // refused — retry stays open below
              boardedAny = true; // confirmed boarding this emit
              if (!isOnboardingActive(this.state)) {
                // One news line per row, through the arbiter (falls back to a toast like marketNews).
                const line = `Contract posted at ${info.name}: ${offer.title}`;
                const said = this.helpers && this.helpers.voice && typeof this.helpers.voice.say === 'function'
                  ? this.helpers.voice.say({ channel: 'news', text: line, kind: 'contract' })
                  : false;
                if (!said) this.bus.emit('toast', { text: line, kind: 'info', ttl: 4 });
              }
            }
            if (boardedAny) {
              if (fieldClass) emittedClasses.add(fieldClass);
              markStationEpochEvaluated(own, stationId, epoch);
            }
            // else: the board refused every row — the epoch stays open; the seeded offers retry.
          }
        }
      }

      // AL-STORY-1 — the manifest-declaration attempt runs AFTER the deniable job and the
      // ordinary field evaluation get their shots at the single economyContract board row,
      // on EVERY dock and outside the epoch latch: a refused row retries on the next dock,
      // never starves the field cadence into silence.
      this._offerMassScale(info, epoch);
    } catch (err) {
      dedupError('economyContracts/dock-docked', '[economyContracts] dock:docked', err);
    }
  },

  /**
   * AL-STORY-1 — plan one authored manifest-declaration case as a native tow_recovery.
   * params.massU is the DECLARED weight on the papers (the spawned body is heavier at the
   * 40 t native minimum); params.massDeclaration carries the audit metadata the custody
   * helpers re-read when the rope reports. No measured weight anywhere in the offer.
   */
  planMassScaleOffer(info, epoch, spec) {
    const params = {
      massU: spec.declaredMassT,
      taskTime: 40,
      physicalVerb: 'tow',
      completionMethods: ['tow_in', 'sling_in'],
      fValue: 1,
      massDeclaration: {
        version: 1,
        kind: spec.kind,
        declaredMassT: spec.declaredMassT,
        issuer: spec.issuer,
        reference: spec.reference,
        targetSlot: 0,
      },
    };
    const terms = quoteMissionEconomics({
      type: 'tow_recovery', tier: info.tier || 0, riskTier: 0, distance: 600, params,
    });
    return {
      id: `eco_mass_scale_${spec.kind}_${info.id}`,
      source: 'economyContract',
      type: 'tow_recovery',
      stationId: info.id,
      factionId: info.factionId,
      destStationId: info.id,
      destSectorId: info.sectorId,
      distance: 600,
      riskTier: 0,
      params,
      reward_cr: terms.rewardCr,
      collateral_cr: 0,
      duration_s: terms.deadlineS,
      time_limit_s: terms.deadlineS,
      expiresAtEpoch: epoch + 8,
      economyTerms: terms,
      storyTag: null,
      title: spec.title,
      brief: spec.brief,
      summary: spec.summary,
      cause: { tag: 'mass_scale', kind: spec.kind, issuer: spec.issuer },
    };
  },

  /**
   * Post this station's authored case — non-returning, so the ordinary field evaluation
   * below it keeps its epoch latch. Eligibility is the serialized onboarding record being
   * present AND inactive: bare harnesses (no state.onboarding) stay suppressed, real
   * pilots who finished or opted out are eligible. Skip a completed case or a row still
   * on the board/in the active list; an unfinished abandoned row stays recoverable by
   * re-emitting on a later dock.
   */
  _offerMassScale(info, epoch) {
    const state = this.state;
    const onboarding = state && state.onboarding;
    if (!onboarding || isOnboardingActive(state)) return;
    const ms = state.economyContracts && state.economyContracts.massScale;
    // The earned fence leg goes first: once the sealed slip physically exists it is the row
    // the pilot earned, so it claims the single economyContract slot ahead of a re-emitted
    // (recoverable) parent offer.
    this._offerMassScaleFence(info);
    for (const spec of MASS_SCALE_CONTRACTS) {
      if (spec.stationId !== info.id) continue;
      const offerId = `eco_mass_scale_${spec.kind}_${info.id}`;
      if (ms && ms.completed && ms.completed[offerId]) continue;
      if (this._offerOnBoard(info.id, offerId)) continue;
      this._emitOfferForBoard(info.id, this.planMassScaleOffer(info, epoch, spec));
    }
  },

  /**
   * Oriel's follow-up: once a validated sealed-recovery slip physically exists, she posts
   * one real courier leg through the same board emission. No slip, no offer. The row is
   * attempted on every dock like its parent until boarded/completed.
   */
  _offerMassScaleFence(info) {
    if (!info || info.id !== 'station_smuggler') return;
    const ms = this.state && this.state.economyContracts && this.state.economyContracts.massScale;
    if (!ms || !ms.slips) return;
    const slip = Object.keys(ms.slips).map((k) => ms.slips[k])
      .filter((s) => s && s.kind === 'sealed_recovery' && s.issuingStationId === 'station_smuggler')
      .sort((a, b) => {
        const ta = Number.isFinite(Number(a.weighedTick)) ? Number(a.weighedTick) : Infinity;
        const tb = Number.isFinite(Number(b.weighedTick)) ? Number(b.weighedTick) : Infinity;
        return ta - tb || String(a.slipId).localeCompare(String(b.slipId));
      })[0];
    if (!slip) return;
    const offerId = `eco_mass_scale_fence_${slip.slipId}`;
    const fence = ms.fenceOffers && ms.fenceOffers[slip.slipId];
    if (fence && fence.completed) return;
    if (this._offerOnBoard(info.id, offerId)) return;
    this._emitOfferForBoard(info.id, this.planMassScaleFenceOffer(info, slip));
  },

  /** The earned courier leg: preloaded sealed cargo, native cargo_delivery, Ceres berth. */
  planMassScaleFenceOffer(info, slip) {
    const dest = STATION_INFO.get('station_ceres');
    const params = { cmdtyId: 'cmdty_narcotics', qty: 1, taskTime: 40, fValue: 1 };
    const terms = quoteMissionEconomics({
      type: 'cargo_delivery',
      tier: Math.max(info.tier || 0, (dest && dest.tier) || 0),
      riskTier: 0, distance: 600, params, preloadedCargo: true,
    });
    return {
      id: `eco_mass_scale_fence_${slip.slipId}`,
      source: 'economyContract',
      type: 'cargo_delivery',
      stationId: info.id,
      factionId: info.factionId,
      destStationId: 'station_ceres',
      destSectorId: dest ? dest.sectorId : info.sectorId,
      distance: 600,
      riskTier: 0,
      preloadedCargo: true,
      params,
      reward_cr: terms.rewardCr,
      collateral_cr: 0,
      duration_s: terms.deadlineS,
      time_limit_s: terms.deadlineS,
      economyTerms: terms,
      storyTag: null,
      title: 'Oriel Pask: one sealed unit to Ceres',
      brief: `You already know what the line said — declared ${slip.declaredMassT} t, reading ${slip.measuredMassT} t. That much silence that heavy does not ride a public manifest. Carry one sealed unit to Ceres for me. You earned the ask by holding a scale nobody else bothers to keep.`,
      summary: 'One sealed unit, preloaded, to Ceres. Offered because the rope proved the manifest lied.',
      cause: { tag: 'mass_scale_fence', massSlipId: slip.slipId, fenceId: 'fence_oriel_pask' },
    };
  },

  /**
   * The lazily created massScale slice — ABSENT until the first validated write so old
   * saves and byte-sensitive sim snapshots never see a placeholder key.
   */
  _massScaleState() {
    const own = this._ensureState();
    own.massScale = normalizeMassScaleState(own.massScale);
    return own.massScale;
  },

  /**
   * tether:massWeighed → keep the durable slip. The event is only the notification: the
   * live target, its active mission, the declaration, and the body's authored mass are
   * all re-derived here, so a fabricated event with a valid-looking number files nothing.
   */
  _recordMassWeigh(payload) {
    try {
      const state = this.state;
      if (!state || !payload || !payload.slipId || payload.targetId == null) return;
      const target = state.entities && state.entities.get
        ? state.entities.get(payload.targetId) : null;
      const decl = target && massDeclarationForTarget(state, target);
      const measuredMassT = decl && physicalMassT(target);
      if (!decl || measuredMassT == null) return;
      // The event is a notification, not evidence: the telemetry owner's own projection must
      // carry this exact measurement and the live rope must still point at the body it
      // weighed. A fabricated emit with a valid-looking slipId but no owner-side proof
      // files nothing.
      const tele = state.player && state.player.masslineTelemetry;
      const mw = tele && tele.massWeighing;
      const tether = state.player && state.player.tether;
      if (!mw || mw.slipId !== payload.slipId || mw.targetId !== payload.targetId
          || Number(mw.targetSlot) !== decl.targetSlot
          || !Number.isFinite(Number(mw.measuredMassT))
          || Math.abs(Number(mw.measuredMassT) - measuredMassT) > 1e-6
          // The event payload must repeat the owner's own measurement — a forged emit
          // quoting any other mass is refused even when the rope and projection are real.
          || !Number.isFinite(Number(payload.measuredMassT))
          || Math.abs(Number(payload.measuredMassT) - Number(mw.measuredMassT)) > 1e-6
          || !tether || tether.active !== true || tether.targetId !== payload.targetId) return;
      const disc = massDiscrepancy(decl.declaredMassT, measuredMassT);
      const slipId = `mass-slip:${decl.sourceOfferId}:${decl.targetSlot}`;
      if (!disc || payload.slipId !== slipId
          || Number(payload.targetSlot) !== decl.targetSlot
          || String(payload.missionId) !== String(decl.missionId)
          || String(payload.sourceOfferId) !== String(decl.sourceOfferId)
          || String(payload.kind) !== String(decl.kind)) return;
      const ms = this._massScaleState();
      if (ms.slips[slipId]) return; // durable dedupe — the slip is already kept
      ms.slips[slipId] = {
        slipId,
        sourceOfferId: decl.sourceOfferId,
        missionId: decl.missionId,
        kind: decl.kind,
        issuer: decl.issuer,
        reference: decl.reference,
        targetSlot: decl.targetSlot,
        declaredMassT: disc.declaredMassT,
        measuredMassT: disc.measuredMassT,
        deltaMassT: disc.deltaMassT,
        ratio: disc.ratio,
        discrepant: disc.discrepant,
        issuingStationId: decl.issuingStationId,
        weighedTick: Number.isFinite(Number(payload.tick))
          ? Math.trunc(Number(payload.tick))
          : (Number.isFinite(state.tick) ? state.tick | 0 : null),
        weighedSimTime: Number.isFinite(Number(payload.simTime))
          ? Number(payload.simTime)
          : (Number.isFinite(state.simTime) ? state.simTime : null),
        filedAtStations: {},
      };
      // First validated discrepancy — one objective-channel explanation through the voice
      // arbiter (a toast stands in only for harnesses with no voice helper).
      const caption = massScaleCaptionText(decl, disc);
      const said = this.helpers && this.helpers.voice && typeof this.helpers.voice.say === 'function'
        ? this.helpers.voice.say({ channel: 'objective', id: `mass-scale:${slipId}`, text: caption, kind: 'objective', ttl: 8 })
        : false;
      if (!said) this.bus.emit('toast', { text: caption, kind: 'info', ttl: 8 });
    } catch (err) {
      dedupError('economyContracts/massWeighed', '[economyContracts] tether:massWeighed', err);
    }
  },

  /** mission:completed → close the authored case (or spend the fence leg). Payment stays
      with missions/economy; we only close our own bookkeeping so no second reward exists. */
  _recordMassScaleCompletion(payload) {
    try {
      const missionId = payload && payload.missionId;
      if (missionId == null) return;
      const missions = this.state && this.state.missions;
      const row = (Array.isArray(missions && missions.receipts) ? missions.receipts : [])
        .concat(Array.isArray(missions && missions.active) ? missions.active : [])
        .find((m) => m && (String(m.id) === String(missionId) || String(m.missionId) === String(missionId)));
      // The event's own sourceOfferId is authoritative (missions carries it); the mission row
      // lookup and the legacy id-equals-offer convention are fallbacks for older emitters.
      const sourceOfferId = payload.sourceOfferId != null ? String(payload.sourceOfferId)
        : (row && row.sourceOfferId != null ? String(row.sourceOfferId)
          : (String(missionId).startsWith('eco_mass_scale_') ? String(missionId) : null));
      if (!sourceOfferId || !sourceOfferId.startsWith('eco_mass_scale_')) return;
      const ms = this._massScaleState();
      if (sourceOfferId.startsWith('eco_mass_scale_fence_')) {
        const slipId = sourceOfferId.slice('eco_mass_scale_fence_'.length);
        if (!ms.fenceOffers[slipId]) ms.fenceOffers[slipId] = { offerId: sourceOfferId, completed: true };
        else ms.fenceOffers[slipId].completed = true;
        return;
      }
      ms.completed[sourceOfferId] = true;
    } catch (err) {
      dedupError('economyContracts/massScaleComplete', '[economyContracts] mission:completed', err);
    }
  },

  /**
   * customs:massSlipFiled → record the station filing on OUR slip only after validating
   * the acknowledgment against it. The audit slip filed at Helios additionally earns the
   * one Kessler line — registered through the story owner, never a story flag of ours.
   */
  _recordMassSlipFiling(payload) {
    try {
      const state = this.state;
      if (!state || !payload || !payload.slipId || !payload.stationId || !payload.outcome) return;
      const ms = this._massScaleState();
      const slip = ms.slips[payload.slipId];
      if (!slip) return; // an acknowledgment about evidence we do not hold files nothing
      if (String(slip.issuingStationId) !== String(payload.stationId)) return;
      const spec = MASS_SCALE_FILING_OUTCOMES[slip.kind];
      if (!spec || spec.outcome !== payload.outcome) return;
      if (slip.filedAtStations[payload.stationId]) return;
      slip.filedAtStations[payload.stationId] = {
        outcome: payload.outcome,
        tick: Number.isFinite(state.tick) ? state.tick | 0 : null,
        simTime: Number.isFinite(state.simTime) ? state.simTime : null,
      };
      // The law surface that issued this is dock-scoped and the toast feed is invisible
      // under ui-modal-open — hold the notice until undock and re-present it on the first
      // flight frame, so "WEIGHT SLIP FILED"/"ISSUER DISPUTED" is a line the player reads,
      // never one that expired unseen. Persisted in this slice, so a reload still delivers it.
      if (typeof payload.text === 'string' && payload.text) {
        const queue = ms.pendingNotices || (ms.pendingNotices = []);
        if (queue.length < 8) queue.push({ text: payload.text, statusText: payload.statusText ?? null });
      }
      if (slip.kind === 'weight_audit' && payload.stationId === 'station_helios' && !slip.storyLine) {
        slip.storyLine = true;
        this.bus.emit('ambientComms:register', {
          id: 'mass_scale_47a_weight_slip',
          sender: 'KESSLER',
          line: 'That slip you just filed — a manifest reading twenty under its own rope. I have seen that exact lie before: it is the same shape as 47-A. Keep the original slip. Whoever stamps that variance tends to erase the other copy.',
          persistent: true,
        });
      }
    } catch (err) {
      dedupError('economyContracts/massSlipFiled', '[economyContracts] customs:massSlipFiled', err);
    }
  },

  /** A sold-out industrial parts listing at an existing gate approach, never a new travel lock. */
  planShortageRepairOffer(info, epoch) {
    const state = this.state;
    const sectors = new Set([info.sectorId, ...(SECTOR_BY_ID.get(info.sectorId)?.neighbors || [])]);
    // Scheduled windows + injected rows — the closed form enumerates every live
    // event, not just the persisted dynamic list.
    const events = economyLiveEvents(state, state.simTime || 0)
      .filter((event) => event.type === 'shortage'
        && event.id && state.simTime < event.startT + event.duration)
      .slice().sort((a, b) => a.id.localeCompare(b.id));
    for (const event of events) {
      const dest = STATION_INFO.get(event.stationId);
      const sector = dest && SECTOR_BY_ID.get(dest.sectorId);
      if (!dest || !sectors.has(dest.sectorId) || !sector?.neighbors?.length
        || !SHORTAGE_GATE_REPAIR.stationTypes.includes(dest.type)) continue;
      if (!this._dockableStations(sector).some((st) => st.id === dest.id)) continue;
      if (state.economyContracts?.shortageRepairs?.[event.id]
        || state.missions?.active?.some((m) => m.status === 'active' && isShortageGateRepair(m)
          && m.cause.shortageEventId === event.id)) continue;
      const cmdtyId = SHORTAGE_GATE_REPAIR.components.find((id) => (event.commodityId === id || event.commodityId === '*')
        && marketStockStatus(state, dest.id, id).soldOut);
      if (!cmdtyId) continue;
      const def = CMDTY_BY_ID.get(cmdtyId);
      // Name a legitimate nearby producer, not a debug grant or an inaccessible shopping trip.
      const supplierSectors = new Set([dest.sectorId, ...sector.neighbors]);
      for (const id of sector.neighbors) {
        for (const next of (SECTOR_BY_ID.get(id)?.neighbors || [])) supplierSectors.add(next);
      }
      const supplier = [...STATION_INFO.values()].find((st) => st.id !== dest.id
        && supplierSectors.has(st.sectorId)
        && st.services.includes('trade')
        && st.tier >= (def.marketTier || 0) && def.producedBy.includes(st.type)
        && this._dockableStations(SECTOR_BY_ID.get(st.sectorId)).some((row) => row.id === st.id));
      if (!supplier) continue;
      const qty = SHORTAGE_GATE_REPAIR.qty;
      const cargoValue = def.basePrice * qty;
      const params = { cmdtyId, qty, cargoValue, fValue: 1 + cargoValue / 8000, taskTime: 30 };
      const distance = sectorDistanceWu(info.sectorId, dest.sectorId);
      const riskTier = clamp(effectiveDangerTierFor(state, dest.sectorId), 0, 4);
      // Price the purchase route as well: the player fronts the principal, never sealed freight.
      const terms = quoteMissionEconomics({ type: 'cargo_delivery', tier: dest.tier, riskTier,
        distance, params, preloadedCargo: false, fieldPressure: event.pressure || 0 });
      const prose = shortageGateRepairProse({ station: dest.name, commodity: def.name,
        supplier: supplier.name, volume: Number((qty * def.volPerU).toFixed(2)) });
      return {
        id: `eco_repair_${event.id}_${info.id}_${epoch}`, source: 'economyContract',
        type: 'salvage_retrieval', stationId: info.id, factionId: info.factionId,
        destStationId: dest.id, destSectorId: dest.sectorId, distance, riskTier, params,
        preloadedCargo: false, collateral_cr: 0, reward_cr: terms.rewardCr,
        time_limit_s: terms.deadlineS, duration_s: terms.deadlineS, economyTerms: terms,
        title: prose.title, summary: `${prose.line} ${prose.brief}`, brief: prose.brief,
        cause: { tag: SHORTAGE_GATE_REPAIR.tag, shortageEventId: event.id,
          supplierStationId: supplier.id, axis: 'stock', line: prose.line, details: prose.details },
        expiresAtEpoch: epoch + 1, storyTag: null,
      };
    }
    return null;
  },

  _onShortageRepairFreight(fact) {
    if (!fact) return;
    const mission = this.state.missions?.active?.find((m) => m.status === 'active'
      && isShortageGateRepair(m) && fact.receiptId === `mission-delivery:${m.id}`);
    if (!mission || fact.stationId !== mission.destStationId
      || fact.commodityId !== mission.params.cmdtyId || fact.qty !== mission.params.qty) return;
    const own = this._ensureState();
    const eventId = mission.cause.shortageEventId;
    if (own.shortageRepairs?.[eventId]) return;
    const station = STATION_INFO.get(fact.stationId);
    const minutes = Math.round(SHORTAGE_GATE_REPAIR.correctionDurationS / 60);
    const text = `${station.name}: ${cmdtyName(fact.commodityId)} back in stock (${fact.qty} received). `
      + `Parts prices ease for the next ${minutes} ${pluralWord(minutes, 'minute')}.`;
    const receipt = { ...fact, shortageEventId: eventId,
      completionMethod: mission.params.contractWreckGone === 'drained' ? 'salvaged_workpiece' : 'replacement_delivery',
      correctionDurationS: SHORTAGE_GATE_REPAIR.correctionDurationS, text };
    // Persist before publication: a matching freight replay can never repeat the aftermath.
    (own.shortageRepairs || (own.shortageRepairs = {}))[eventId] = receipt;
    // The correction is a price-only window: no boom stock-flood (skipStartDent), and
    // the relief cancels the shortage's still-live shelf residual so the counter
    // actually restocks — the delivered units plus what the event had stripped.
    this.bus.emit('mission:forceEvent', { type: 'boom', stationId: fact.stationId,
      commodityId: fact.commodityId, duration: SHORTAGE_GATE_REPAIR.correctionDurationS,
      relieves: eventId, skipStartDent: true });
    this.bus.emit('economy:shortageRepairRestored', { ...receipt });
  },

  /**
   * planOffer(info, epoch) -> board-shaped offer | null. Deterministic: same
   * (seed, stationId, epoch, field digest) ⇒ the same offer, bit for bit.
   */
  planOffer(info, epoch) {
    const state = this.state;
    // A live stock deficit outranks the rolled field contract: a neighbor yard whose industry
    // book is starving posts an inbound relief run for its hungriest input leg — the shortage is
    // the real hopper, and the delivery lands in its market through cargo:delivered → stock.
    const starved = this._starvedNeighborNeed(info);
    if (starved) {
      const offer = this._starvedIndustryOffer(info, starved, epoch);
      if (offer) return offer;
    }
    let local = sectorSignalFor(state, info.sectorId);
    let selected = local ? selectEconContract(local) : null;
    // Relief is a sealed OUTBOUND shipment from this supplier to a distressed neighbor.
    // Posting "bring fuel here" while already docked here allowed a zero-travel self-delivery.
    const reliefKeys = new Set(['blockade_relief', 'scarcity_fuel_run']);
    let reliefDestination = null;
    if (!selected || reliefKeys.has(selected.template.key)) {
      for (const id of [...(SECTOR_BY_ID.get(info.sectorId)?.neighbors || [])].sort()) {
        const signal = sectorSignalFor(state, id);
        const candidate = signal ? selectEconContract(signal) : null;
        const target = this._dockableStations(SECTOR_BY_ID.get(id))[0];
        if (!candidate || !reliefKeys.has(candidate.template.key) || !target) continue;
        if (!reliefDestination || signal.pricePressure > local.pricePressure) {
          selected = candidate; local = signal;
          reliefDestination = { stationId: target.id, sectorId: id };
        }
      }
      if (!reliefDestination) return null;
    }
    if (!selected) return null;

    const seed = (state.meta && state.meta.seed) || 1;
    const rng = mulberry32(hash32(seed, info.id, epoch, 'econContract') >>> 0);
    const cfg = (state.missions && state.missions.config) || MISSION_TUNING;

    // contested_space resolves the escort template to a patrol_clear (clear the contest, don't
    // just ride through it) — keyed to the driver, not a roll.
    let typeId = selected.template.offerType;
    if (selected.template.key === 'rising_danger_escort' && local.driver.danger === 'contested_space') {
      typeId = 'patrol_clear';
    }

    // ── destination + commodity, per template (neighbor signals read HERE) ─────────────────────
    const sector = SECTOR_BY_ID.get(info.sectorId);
    let destStationId = reliefDestination?.stationId || info.id;
    let destSectorId = reliefDestination?.sectorId || info.sectorId;
    let cmdtyId = null;
    if (selected.template.key === 'blockade_relief') {
      // BP-12 BLOCKADE_RELIEF: relief cargo (medical/food/fuel) INTO the besieged station. The
      // destination is the station itself (the player picks the cargo up at a neighbor and runs it
      // in past the interdiction). Seeded pick from the relief pool.
      cmdtyId = BLOCKADE_RELIEF_CMDTYS[Math.floor(rng() * BLOCKADE_RELIEF_CMDTYS.length)];
      // Destination is the actually disrupted neighbor, selected above.
    } else if (selected.template.key === 'scarcity_fuel_run') {
      cmdtyId = FUEL_CMDTY; // the fuel run: bring fuel IN to the scarce station
    } else if (selected.template.key === 'surplus_haul_out') {
      const eligible = LEGAL_TRADE_CMDTYS.filter((id) => (CMDTY_BY_ID.get(id)?.marketTier || 0) <= info.tier);
      cmdtyId = eligible[Math.floor(rng() * eligible.length)] || FUEL_CMDTY;
      // Haul TO the neighbor most in need: highest neighbor pricePressure wins (deterministic,
      // neighbor-id tie-break) — the "trade ahead of the field" read made actionable.
      let bestNeighbor = null;
      for (const nId of ((sector && sector.neighbors) || []).slice().sort()) {
        const nSig = sectorSignalFor(state, nId);
        const nSec = SECTOR_BY_ID.get(nId);
        if (!nSig || !nSec) continue;
        // A berth that refuses the pilot can't take the surplus — a gated-only
        // sector is skipped, not inherited as an unreachable destination.
        const stations = this._dockableStations(nSec);
        if (!stations.length) continue;
        if (!bestNeighbor || nSig.pricePressure > bestNeighbor.pressure) {
          bestNeighbor = { sectorId: nId, pressure: nSig.pricePressure, stations };
        }
      }
      if (bestNeighbor) {
        destSectorId = bestNeighbor.sectorId;
        destStationId = bestNeighbor.stations[Math.floor(rng() * bestNeighbor.stations.length)].id;
      }
    } else if (selected.template.key === 'station_loss_salvage') {
      cmdtyId = SALVAGE_CMDTYS[Math.floor(rng() * SALVAGE_CMDTYS.length)];
    }

    if (typeId === 'cargo_delivery' && destStationId === info.id) return null;

    // ── params: EXACTLY the shapes missions._rollParams produces for these types ───────────────
    const distance = sectorDistanceWu(info.sectorId, destSectorId);
    const def = TYPE_BY_ID.get(typeId) || {};
    const [rLo, rHi] = def.riskTierRange || [0, 4];
    const riskTier = clamp(effectiveDangerTierFor(state, destSectorId), rLo, rHi);
    let params;
    if (typeId === 'cargo_delivery') {
      const cargo = state.player?.cargo || {};
      const qty = affordableContractQuantity({desired:6+Math.floor(rng()*16),
        fitUnits: slotFitFor(state, cmdtyId)});
      if (qty < 1) return null;
      const unitVal = (CMDTY_BY_ID.get(cmdtyId) && CMDTY_BY_ID.get(cmdtyId).basePrice) || 50;
      const cargoValue = unitVal * qty;
      params = { cmdtyId, qty, cargoValue, fValue: 1 + cargoValue / 8000, taskTime: 20, passengers: 0 };
    } else if (typeId === 'salvage_retrieval') {
      const qty = 4 + Math.floor(rng() * 10);
      const unitVal = (CMDTY_BY_ID.get(cmdtyId) && CMDTY_BY_ID.get(cmdtyId).basePrice) || 30;
      const cargoValue = unitVal * qty;
      params = { cmdtyId, qty, cargoValue, fValue: 1 + cargoValue / 8000, taskTime: 30 };
    } else if (typeId === 'bounty_hunt') {
      const targetStrength = 1.2 + riskTier * 0.5 + rng() * 0.6;
      params = { clearCount: 1, killCount: 0, targetStrength, fValue: targetStrength, taskTime: 60 };
    } else if (typeId === 'patrol_clear') {
      const clearCount = 2 + Math.floor(rng() * 3);
      const targetStrength = (1.0 + riskTier * 0.4) * clearCount * 0.6;
      params = { clearCount, killCount: 0, targetStrength, fValue: targetStrength, taskTime: clearCount * 45 };
    } else { // escort
      const targetStrength = 1.0 + riskTier * 0.4 + rng() * 0.5;
      params = { targetStrength, fValue: targetStrength, taskTime: 90 };
    }

    // Canonical expected-net inversion. Sealed client cargo is not the player's principal.
    const preloadedCargo = typeId === 'cargo_delivery';
    const quotedTerms = quoteMissionEconomics({type:typeId,
      tier:Math.max(info.tier || 0,STATION_INFO.get(destStationId)?.tier || 0,riskTier),
      riskTier,distance,params,preloadedCargo,fieldPressure:Math.max(0,local.pricePressure || 0)});
    // Head money on field-posted bounty writs: a reach_bounty poster and a board writ on the
    // same dock are the same work and must read the same pay — the board roller already adds
    // the hunter's overhead premium, so the field poster matches it (same tier index).
    const economyTerms = typeId === 'bounty_hunt'
      ? withBountyHeadMoney(quotedTerms, quotedTerms.tier)
      : quotedTerms;
    const reward_cr = economyTerms.rewardCr;
    const time_limit_s = economyTerms.deadlineS;
    const collateral_cr = def.collateral ? economyTerms.collateralCr : 0;

    // ── prose: the offer NAMES the commodity and the cause ─────────────────────────────────────
    const causeSector = reliefDestination ? SECTOR_BY_ID.get(destSectorId) : sector;
    const sectorName = causeSector?.name || info.sectorId;
    const commodity = cmdtyId ? cmdtyName(cmdtyId) : null;
    const causeLine = fillCause(selected.template.cause, {
      commodity, sector: sectorName, station: reliefDestination
        ? (STATION_INFO.get(destStationId)?.name || sectorName) : info.name,
    });
    const title = this._titleFor(typeId, selected.template.key, params, info, destStationId, commodity);

    // Board-ready offer: stable id, cause-named prose, accept-path shape. Emit-only consumer.
    return {
      id: stableFieldOfferId(info.id, epoch),
      source: 'economyContract',
      type: typeId,
      stationId: info.id,
      factionId: info.factionId, // cosmetic + kill-rep only, exactly like board offers
      reward_cr, time_limit_s, duration_s: time_limit_s, collateral_cr, riskTier, preloadedCargo,
      economyTerms,
      destStationId, destSectorId, distance,
      params,
      title,
      summary: causeLine,
      cause: { tag: selected.causeTag, axis: selected.template.causeAxis, line: causeLine },
      expiresAtEpoch: epoch + 1,
      storyTag: null,
    };
  },

  /**
   * Reachable-region starvation scan: every tier-eligible industry input leg starving at a yard
   * this station can see — its own sector's other berths plus every neighbor sector's stations,
   * one hop, the same reach the signal templates already quote. The docked station itself is
   * never a destination (a self-delivery would be zero-travel). Each entry is the live hopper
   * fill — a posted shortage names real stock. Hungriest first, station-id tie-break.
   */
  _starvedStationNeeds(info) {
    const markets = this.state && this.state.economy && this.state.economy.markets;
    if (!markets) return [];
    const out = [];
    const seen = new Set([info.id]);
    const readSector = (sec) => {
      if (!sec) return;
      for (const st of (sec.stations || [])) {
        if (seen.has(st.id)) continue;
        seen.add(st.id);
        // A yard whose berth refuses the pilot can't take the freight — its
        // shortage is real but the contract could never settle there.
        if (!stationBerthAdmits(st, this._repOf(st.factionId || sec.factionId), this.state)) continue;
        const need = starvedIndustryNeedFor(st.type, sec.tier || 0, markets[st.id]);
        if (need) out.push({ need, stationId: st.id, sectorId: sec.id });
      }
    };
    readSector(SECTOR_BY_ID.get(info.sectorId));
    for (const nId of (SECTOR_BY_ID.get(info.sectorId)?.neighbors || []).slice().sort()) {
      readSector(SECTOR_BY_ID.get(nId));
    }
    out.sort((a, b) => (a.need.fill - b.need.fill)
      || (a.stationId < b.stationId ? -1 : a.stationId > b.stationId ? 1 : 0));
    return out;
  },

  /**
   * Neighbor-scan starvation read: the hungriest tier-eligible industry input across the sectors
   * this station can see. The need is the live hopper fill — a posted shortage names real stock.
   */
  _starvedNeighborNeed(info) {
    return this._starvedStationNeeds(info)[0] || null;
  },

  /**
   * planOffers(info, epoch) -> array of board-shaped offers (0, 1, or 2). One dock evaluation
   * lands at most ONE field decision — except NXB-043's competing pair: when one feedstock is
   * starving two different reachable yards, both bids post in the same evaluation so the player
   * can read the tradeoff. Deterministic: same (seed, stationId, epoch, markets) ⇒ same rows.
   */
  planOffers(info, epoch) {
    const needs = this._starvedStationNeeds(info);
    // Hungriest contested input: two or more distinct yards starve for the SAME commodity —
    // the available freight can't feed both, so both bids post and the player picks the loser.
    const byInput = new Map();
    for (const row of needs) {
      const group = byInput.get(row.need.inputId);
      if (group) group.push(row);
      else byInput.set(row.need.inputId, [row]);
    }
    const contested = [...byInput.values()]
      .filter((group) => group.length >= 2)
      .sort((a, b) => a[0].need.fill - b[0].need.fill)[0];
    if (contested) {
      const pair = contested.slice(0, 2).map((starved, index) => this._starvedIndustryOffer(
        info, starved, epoch, {
          slot: index === 0 ? '' : 'b',
          rivalStationId: contested[1 - index].stationId,
        },
      ));
      if (pair.every(Boolean)) return pair;
      // A bid that can't price (empty hold, unreachable qty) falls through to the single offer.
    }
    const offer = this.planOffer(info, epoch) || this.planMaintenanceOffer(info, epoch);
    return offer ? [offer] : [];
  },

  /**
   * Board-shaped relief run into a starving yard — same cargo_delivery/relief shape as the
   * signal templates so accept/settle paths are unchanged. Delivery lands via cargo:delivered →
   * stock, so fulfilling the contract physically re-feeds the line it claims to help.
   *
   * NXB-043 — `options.rivalStationId` marks a competing bid: two yards starving for the same
   * input get two rows whose freight is REAL (preloadedCargo: false — sealed client cargo
   * would conjure each berth its own supply and the offers would not actually compete). The
   * same physical lot can land in only one market, so accepting one run decides the other.
   */
  _starvedIndustryOffer(info, starved, epoch, options = {}) {
    const destStationId = starved.stationId;
    const destSectorId = starved.sectorId;
    const cmdtyId = starved.need.inputId;
    const rivalStationId = options.rivalStationId || null;
    const rivalName = rivalStationId
      ? (STATION_INFO.get(rivalStationId)?.name || rivalStationId) : null;
    const cargo = this.state.player?.cargo || {};
    const cargoDef = CMDTY_BY_ID.get(cmdtyId);
    const qty = affordableContractQuantity({
      desired: Math.min(20, starved.need.deficitUnits),
      fitUnits: slotFitFor(this.state, cmdtyId),
    });
    if (qty < 1) return null;
    const distance = sectorDistanceWu(info.sectorId, destSectorId);
    const riskTier = clamp(effectiveDangerTierFor(this.state, destSectorId), 0, 4);
    const unitVal = (cargoDef && cargoDef.basePrice) || 50;
    const cargoValue = unitVal * qty;
    const params = { cmdtyId, qty, cargoValue, fValue: 1 + cargoValue / 8000, taskTime: 20, passengers: 0 };
    const preloadedCargo = !rivalName; // a contested bid posts a call for real freight
    const economyTerms = quoteMissionEconomics({
      type: 'cargo_delivery',
      tier: Math.max(info.tier || 0, STATION_INFO.get(destStationId)?.tier || 0, riskTier),
      riskTier, distance, params, preloadedCargo, fieldPressure: 0.5,
    });
    const destName = STATION_INFO.get(destStationId)?.name || destSectorId;
    const commodity = cmdtyName(cmdtyId);
    const prose = starvedOfferProse({ qty, commodity, destName, rivalName });
    const causeLine = prose.line;
    return {
      id: stableFieldOfferId(info.id, epoch, options.slot || ''),
      source: 'economyContract',
      type: 'cargo_delivery',
      stationId: info.id,
      factionId: info.factionId,
      reward_cr: economyTerms.rewardCr, time_limit_s: economyTerms.deadlineS,
      duration_s: economyTerms.deadlineS, collateral_cr: 0, riskTier, preloadedCargo,
      economyTerms,
      destStationId, destSectorId, distance,
      params,
      title: prose.title,
      summary: causeLine,
      cause: {
        tag: 'industry_starved', axis: 'pricePressure', line: causeLine,
        ...(rivalStationId ? { rivalStationId } : null),
      },
      expiresAtEpoch: epoch + 1,
      storyTag: null,
    };
  },

  /** Local recovery is a real physical mission, not a cash stipend or an asteroid respawn.
   * No live or retained maintenance job anywhere => at most one invitation this cadence.
   * The canonical missions owner spawns the slag core only after acceptance.
   */
  planMaintenanceOffer(info, epoch) {
    if (isOnboardingActive(this.state)) return null;
    if (!Number.isFinite(this.state.simTime) || this.state.simTime < BALANCE.mission.maintenanceCadenceS) return null;
    const period = Math.max(1,Math.ceil(BALANCE.mission.maintenanceCadenceS/(((this.state.missions || {}).config || MISSION_TUNING).refreshSec || 300)));
    if (epoch % period !== 0) return null;
    const active = this.state.missions?.active || [];
    if (active.some((m) => m?.source === 'economyMaintenance' && m.status === 'active')) return null;
    const boards = Object.values(this.state.missions?.boards || {});
    if (boards.some((b) => (b?.slots || []).some((m) => m?.source === 'economyMaintenance'
      && Number(m.expiresAtEpoch) > epoch))) return null;
    const riskTier = Math.max(0,Math.min(4,effectiveDangerTierFor(this.state,info.sectorId) || 0));
    const params = {massU:28+Math.min(4,info.tier || 0)*4,taskTime:220,physicalVerb:'tow',
      completionMethods:['tow_in','sling_in'],fValue:1};
    const terms = quoteMissionEconomics({type:'tow_recovery',tier:info.tier || 0,
      riskTier,distance:600,params});
    return {id:`eco_maintenance_${info.id}_${epoch}`,type:'tow_recovery',source:'economyMaintenance',
      stationId:info.id,factionId:info.factionId,destStationId:info.id,destSectorId:info.sectorId,
      distance:600,riskTier,params,reward_cr:terms.rewardCr,collateral_cr:0,
      duration_s:terms.deadlineS,time_limit_s:terms.deadlineS,expiresAtEpoch:epoch+period,
      economyTerms:terms,storyTag:null,title:`Clear the approach: recovery at ${info.name}`,
      brief:'Recover a slag core from the approach and land it at the station. Paid on recovery, not attendance.',
      summary:'Standing port-maintenance work; a physical recovery, not a claim about a new local disaster.'};
  },

  /**
   * C11 — the PLAYER-situation context the template bank may read (`strength(signal, ctx)`).
   * Pure read of heat (never a writer): wanted flag, 0..5 heat level, named tier, and whether
   * this berth deals with outlaws (a blackmarket station, or a pirate/smuggler/scrapper flag).
   */
  _pressureContext(info) {
    const heat = this.state && this.state.player ? this.state.player.heat : 0;
    const faction = FACTION_BY_ID.get(info && info.factionId);
    const blackmarket = !!(info && info.type === 'blackmarket');
    // OUTLAW-HOUR: deniable freight is allowed at ANY station that hosts a fence who has
    // appeared — Helios included, lawful hub or not. A fence who has not appeared yet
    // (Maren before the 47-A slip is turned in) hosts nothing.
    const stationFence = fenceForStation(info && info.id);
    const hostsFence = !!stationFence && fenceAppearsAt(this.state, stationFence);
    return {
      wanted: isPlayerWanted(this.state),
      heatLevel: heatLevelFor(heat),
      wantedTier: wantedTierFor(heat),
      blackmarket,
      hostsFence,
      outlawFriendly: blackmarket || hostsFence
        || !!(faction && OUTLAW_FRIENDLY_PERSONALITIES.includes(faction.personality)),
    };
  },

  /** OUTLAW-HOUR: an appeared scale-liar fence (Maren) offers her first crate to a clean pilot. */
  _fenceOffersCleanDoor(fence) {
    if (!fence || !fence.quirk || fence.quirk.appearsAfter47A !== true) return false;
    if (!fenceAppearsAt(this.state, fence)) return false;
    return fenceRowOf(this.state, fence.id).trust < 1;
  },

  /** Post the existing freight for wanted pilots, or clean clinic carriers. True only if boarded. */
  _offerDeniable(info, epoch) {
    const ctx = this._pressureContext(info);
    // Hesper's clinic welcomes clean carriers; the other fences still require a warrant.
    const clinic = fenceForStation(info.id)?.id === 'fence_hesper_quill';
    // OUTLAW-HOUR: a fence who has not appeared (Maren before 47-A is turned in) posts nothing.
    const stationFence = fenceForStation(info.id);
    if (stationFence && !fenceAppearsAt(this.state, stationFence)) return false;
    // OUTLAW-HOUR: Maren's first sealed crate is the door into the outlaw hour, so she posts
    // it to the clean pilot whose 47-A slip brought her out; once one job for her is done
    // (trust >= 1) she wants the pilot hot like every other fence.
    const scaleLiarDoor = this._fenceOffersCleanDoor(stationFence);
    if ((!ctx.wanted && !clinic && !scaleLiarDoor) || !ctx.outlawFriendly || isOnboardingActive(this.state)) return false;
    // A fence the pilot survived (encounterDirector's burned seed) posts no deniable job for the
    // window; returning false lets the ordinary field evaluation post its normal offer instead.
    if (isFenceBurned(this.state, info.id, epoch)) return false;
    const latchKey = `${info.id}:${epoch}`;
    if (!this._deniableLatch) this._deniableLatch = new Set();
    if (this._deniableLatch.has(latchKey)) return false;
    const offer = this.planDeniableOffer(info, epoch, ctx);
    if (!offer) return false;
    if (this._offerOnBoard(info.id, offer.id)) { this._deniableLatch.add(latchKey); return false; }
    if (!this._emitOfferForBoard(info.id, offer)) return false; // refused: retry on a later dock
    this._deniableLatch.add(latchKey);
    // OUTLAW-HOUR: the escape bonus is spent by the fence job that BOARDed with it (the pay
    // was priced in planDeniableOffer); a refused or unboarded plan keeps the mark for the
    // next fence berth.
    if (offer.cause && offer.cause.deniable && offer.cause.deniable.escapeBonusPayMult
      && this.state.player && this.state.player.heatEscapeBonus) {
      delete this.state.player.heatEscapeBonus;
    }
    const line = `${clinic ? 'Clinic work' : 'Off-the-books job'} posted at ${info.name}: ${offer.title}`;
    const said = this.helpers && this.helpers.voice && typeof this.helpers.voice.say === 'function'
      ? this.helpers.voice.say({ channel: 'news', text: line, kind: 'contract' })
      : false;
    if (!said) this.bus.emit('toast', { text: line, kind: 'info', ttl: 4 });
    return true;
  },

  /**
   * planDeniableOffer(info, epoch, ctx?) -> board-shaped cargo_delivery | null. Deterministic in
   * (seed, stationId, epoch, heat level). Priced as the LAWFUL quote for the same run ×
   * DENIABLE_PAY_SCALE, with the ambush clause printed on the card AND carried on `cause.deniable`
   * so the encounter director can make it real at accept. Sealed client cargo (preloadedCargo) —
   * the pilot never fronts a principal for a crate they are not allowed to ask about.
   */
  planDeniableOffer(info, epoch, ctx = null) {
    const state = this.state;
    const pressure = ctx || this._pressureContext(info);
    const local = sectorSignalFor(state, info.sectorId) || null;
    const clinic = fenceForStation(info.id)?.id === 'fence_hesper_quill';
    const cleanDoor = !pressure.wanted && this._fenceOffersCleanDoor(fenceForStation(info.id));
    // Reuse the existing sealed-freight builder without pretending a clean pilot is wanted.
    const selected = clinic || cleanDoor
      ? { template: ECON_CONTRACT_TEMPLATES.find((t) => t.key === 'deniable_job') }
      : selectEconContract(local, pressure);
    if (selected?.template?.key !== 'deniable_job') return null;

    // U-B: the fence at this berth. A route in motion posts nothing else; trust >= 2 posts the
    // route's first leg; otherwise the quirk and trust (data/fences.js) shape the same job. A
    // berth with no fence, or a fence at trust 0 with no quirk, is exactly the C11 job.
    const fence = fenceForStation(info.id);
    // OUTLAW-HOUR: an unappeared fence (Maren pre-47-A) posts no job of any shape.
    if (fence && !fenceAppearsAt(state, fence)) return null;
    const fenceRow = fence ? fenceRowOf(state, fence.id) : null;
    if (fenceRow && fenceRow.route) return null;
    if (fence && fenceRouteReady(fenceRow)) {
      const legOne = this.planRouteLegOffer(fence, 1, info, epoch);
      if (legOne) return legOne; // an unberthable first leg falls through to the ordinary job
    }
    const shape = fenceDealShape(fence, fenceRow ? fenceRow.trust : 0);

    const seed = (state.meta && state.meta.seed) || 1;
    const rng = mulberry32(hash32(seed, info.id, epoch, 'deniableJob') >>> 0);

    // Destination: a dockable, non-military berth one hop out (a real drop with a real approach);
    // a sector with no neighbor berth falls back to another berth in the same sector. A trusted
    // fence sends the pilot two hops out (a longer leg); a corridor fence only drops lawful-side.
    const fromSector = SECTOR_BY_ID.get(info.sectorId);
    const hopOne = [...(fromSector?.neighbors || [])].sort();
    let hops = hopOne;
    if (shape.longLeg) {
      const far = [];
      for (const nId of hopOne) {
        for (const n2 of [...(SECTOR_BY_ID.get(nId)?.neighbors || [])].sort()) {
          if (n2 !== info.sectorId && !hopOne.includes(n2) && !far.includes(n2)) far.push(n2);
        }
      }
      if (far.length) hops = far;
    }
    const berthOk = (st, sec) => {
      if (st.type === 'military') return false;
      if (!shape.lawfulDestOnly) return true;
      const personality = FACTION_BY_ID.get(st.factionId || (sec && sec.factionId))?.personality;
      return st.type !== 'blackmarket' && !OUTLAW_FRIENDLY_PERSONALITIES.includes(personality);
    };
    const pool = [];
    for (const nId of hops) {
      for (const st of this._dockableStations(SECTOR_BY_ID.get(nId))) {
        if (berthOk(st, SECTOR_BY_ID.get(nId))) pool.push({ stationId: st.id, sectorId: nId });
      }
    }
    // OUTLAW-HOUR: a sealed-crate fence pins the drop (Maren: Ceres). An unberthable pin
    // posts nothing — the job waits for a dock where the berth can take it, like a route leg.
    // A trusted two-hop pool that lost the pin rebuilds from the one-hop pool first (the
    // pin is one hop by construction), so trust can never silence her.
    if (shape.destStationId) {
      let pinned = pool.filter((row) => row.stationId === shape.destStationId);
      if (!pinned.length && hops !== hopOne) {
        for (const nId of hopOne) {
          for (const st of this._dockableStations(SECTOR_BY_ID.get(nId))) {
            if (berthOk(st, SECTOR_BY_ID.get(nId)) && st.id === shape.destStationId) {
              pinned.push({ stationId: st.id, sectorId: nId });
            }
          }
        }
      }
      if (!pinned.length) return null;
      pool.length = 0;
      pool.push(...pinned);
    }
    if (!pool.length && hops !== hopOne) {
      for (const nId of hopOne) {
        for (const st of this._dockableStations(SECTOR_BY_ID.get(nId))) {
          if (berthOk(st, SECTOR_BY_ID.get(nId))) pool.push({ stationId: st.id, sectorId: nId });
        }
      }
    }
    if (!pool.length) {
      for (const st of this._dockableStations(SECTOR_BY_ID.get(info.sectorId))) {
        if (st.id !== info.id && berthOk(st, SECTOR_BY_ID.get(info.sectorId))) {
          pool.push({ stationId: st.id, sectorId: info.sectorId });
        }
      }
    }
    if (!pool.length) return null;
    const dest = pool[Math.floor(rng() * pool.length)];
    const destInfo = STATION_INFO.get(dest.stationId);

    const eligible = shape.cargoPool
      ? shape.cargoPool.filter((id) => CMDTY_BY_ID.has(id))
      : LEGAL_TRADE_CMDTYS.filter((id) => (CMDTY_BY_ID.get(id)?.marketTier || 0) <= info.tier);
    const cmdtyId = eligible[Math.floor(rng() * eligible.length)] || FUEL_CMDTY;
    const cargo = state.player?.cargo || {};
    const qty = affordableContractQuantity({
      // OUTLAW-HOUR: a sealed crate is ONE unit, whatever the hold could carry.
      desired: shape.sealedCrate ? 1 : Math.round((6 + Math.floor(rng() * 16)) * shape.qtyMult),
      fitUnits: slotFitFor(state, cmdtyId),
    });
    if (qty < 1) return null;
    const unitVal = (CMDTY_BY_ID.get(cmdtyId) && CMDTY_BY_ID.get(cmdtyId).basePrice) || 50;
    const cargoValue = unitVal * qty;
    const params = { cmdtyId, qty, cargoValue, fValue: 1 + cargoValue / 8000, taskTime: 20, passengers: 0 };
    const distance = sectorDistanceWu(info.sectorId, dest.sectorId);
    const def = TYPE_BY_ID.get('cargo_delivery') || {};
    const [rLo, rHi] = def.riskTierRange || [0, 4];
    const riskTier = clamp(effectiveDangerTierFor(state, dest.sectorId), rLo, rHi);
    const lawful = quoteMissionEconomics({
      type: 'cargo_delivery', tier: Math.max(info.tier || 0, destInfo?.tier || 0, riskTier),
      riskTier, distance, params, preloadedCargo: true, fieldPressure: 0,
    });
    // OUTLAW-HOUR: a just-escaped pilot's next fence job pays a tenth more. The mark is
    // READ here (priced into this card) and spent by _offerDeniable only once this offer
    // actually boards, so a refused board never eats the bonus.
    const escapeBonusPayMult = (state.player && state.player.heatEscapeBonus)
      ? HEAT_ESCAPE_FENCE_PAY_MULT : 1;
    const effectivePayScale = shape.payScale * escapeBonusPayMult;
    const rewardCr = Math.ceil(lawful.rewardCr * effectivePayScale);
    // A short-timer fence (volatile cargo) cuts the lawful deadline; everyone else keeps it.
    const deadlineS = shape.deadlineMult === 1
      ? lawful.deadlineS : Math.max(180, Math.round(lawful.deadlineS * shape.deadlineMult));
    // The terms the card reads stay honest: reward is the deniable pay, the lawful quote rides along.
    const economyTerms = {
      ...lawful,
      rewardCr,
      expectedNetCr: lawful.successProbability * (rewardCr + lawful.otherRevenueCr)
        - lawful.operatingCr - lawful.suppliedInputsCr - lawful.failureLossCr,
      lawfulRewardCr: lawful.rewardCr,
      deniablePayScale: effectivePayScale,
      ...(escapeBonusPayMult !== 1 ? { escapeBonusPayMult } : {}),
      ...(deadlineS !== lawful.deadlineS ? { deadlineS } : {}),
    };
    const payLabel = effectivePayScale === DENIABLE_PAY_SCALE
      ? 'double pay' : `${Math.round(effectivePayScale * 10) / 10}x pay`;
    const clause = shape.noSetup ? FENCE_CLEAN_CLAUSE : DENIABLE_AMBUSH_CLAUSE;

    const commodity = cmdtyName(cmdtyId);
    const causeLine = clinic
      ? 'Hesper Quill needs clinic supplies moved. Clean or wanted carriers welcome; normal berth, cargo and law checks still apply.'
      : fillCause(selected.template.cause, {
      commodity, sector: SECTOR_BY_ID.get(info.sectorId)?.name || info.sectorId, station: info.name,
    });
    const destName = destInfo?.name || dest.stationId;
    return {
      id: stableFieldOfferId(info.id, epoch, 'deniable'),
      source: 'economyContract',
      type: 'cargo_delivery',
      stationId: info.id,
      factionId: info.factionId,
      reward_cr: rewardCr, time_limit_s: deadlineS, duration_s: deadlineS,
      collateral_cr: 0, riskTier, preloadedCargo: true,
      // "No questions": the fence asks for no standing (the risk-tier rep gate would otherwise
      // bar the very wanted pilot this row exists for). The berth still gates docking.
      minRep: DENIABLE_MIN_REP,
      economyTerms,
      destStationId: dest.stationId, destSectorId: dest.sectorId, distance,
      params,
      title: `${clinic ? 'Clinic run' : 'Off the books'}: ${qty}u ${commodity} to ${destName} (${payLabel})`,
      brief: clause,
      summary: causeLine,
      cause: {
        tag: DENIABLE_CAUSE_TAG, axis: selected.template.causeAxis, line: causeLine,
        deniable: {
          ambushClause: clause,
          payScale: effectivePayScale,
          ...(escapeBonusPayMult !== 1 ? { escapeBonusPayMult } : {}),
          lawfulRewardCr: lawful.rewardCr,
          wantedLevel: pressure.heatLevel,
          wantedTier: pressure.wantedTier,
          // The card stays honest: trust and an emboldened fence's bonus are already in the odds.
          ambushChance: fenceAmbushChance(state, info.id, pressure.heatLevel, emboldenedBonus(state, info.id, epoch)),
          fenceStationId: info.id,
          fenceSectorId: info.sectorId,
          ...(fence ? { fenceId: fence.id, fenceName: fence.name, fenceTrust: fenceRow.trust } : {}),
        },
      },
      expiresAtEpoch: epoch + 1,
      storyTag: null,
    };
  },

  /**
   * U-B - one leg of a fence's ROUTE as a board-shaped cargo_delivery. Leg 1 is posted at the
   * fence's own berth by the deniable path; legs 2 and 3 are posted at the berth the previous leg
   * delivered to (the desk's `fence:routeLegDue`). The cargo is sealed client freight, the pay is
   * the lawful quote x FENCE_ROUTE_LEG_PAY_SCALE, and there is no ambush clause: a trusted fence
   * does not set up its own route. The one-time reward at the end is the desk's, not the card's.
   */
  planRouteLegOffer(fence, leg, info, epoch) {
    const state = this.state;
    const destId = fence && fence.route.legs[leg - 1];
    const destInfo = destId ? STATION_INFO.get(destId) : null;
    if (!info || !destInfo || leg < 1 || leg > FENCE_ROUTE_LEGS) return null;
    // A leg the world would not berth cannot settle: it waits (a later dock retries) rather than
    // writing a contract the pilot's standing cannot deliver.
    const destSector = SECTOR_BY_ID.get(destInfo.sectorId);
    const destRecord = ((destSector && destSector.stations) || []).find((st) => st.id === destId);
    if (!stationBerthAdmits(destRecord, this._repOf(destInfo.factionId), state)) return null;
    const cmdtyId = fence.route.cargo || FUEL_CMDTY;
    const cargo = state.player?.cargo || {};
    const qty = affordableContractQuantity({
      desired: 12,
      fitUnits: slotFitFor(state, cmdtyId),
    });
    if (qty < 1) return null;
    const unitVal = (CMDTY_BY_ID.get(cmdtyId) && CMDTY_BY_ID.get(cmdtyId).basePrice) || 50;
    const cargoValue = unitVal * qty;
    const params = { cmdtyId, qty, cargoValue, fValue: 1 + cargoValue / 8000, taskTime: 20, passengers: 0 };
    const distance = sectorDistanceWu(info.sectorId, destInfo.sectorId);
    const def = TYPE_BY_ID.get('cargo_delivery') || {};
    const [rLo, rHi] = def.riskTierRange || [0, 4];
    const riskTier = clamp(effectiveDangerTierFor(state, destInfo.sectorId), rLo, rHi);
    const lawful = quoteMissionEconomics({
      type: 'cargo_delivery', tier: Math.max(info.tier || 0, destInfo.tier || 0, riskTier),
      riskTier, distance, params, preloadedCargo: true, fieldPressure: 0,
    });
    const rewardCr = Math.ceil(lawful.rewardCr * FENCE_ROUTE_LEG_PAY_SCALE);
    const economyTerms = {
      ...lawful,
      rewardCr,
      expectedNetCr: lawful.successProbability * (rewardCr + lawful.otherRevenueCr)
        - lawful.operatingCr - lawful.suppliedInputsCr - lawful.failureLossCr,
      lawfulRewardCr: lawful.rewardCr,
      deniablePayScale: FENCE_ROUTE_LEG_PAY_SCALE,
    };
    const commodity = cmdtyName(cmdtyId);
    const line = leg === 1
      ? `${fence.name} has a run for a pilot they trust: three drops, each one unlocks the next. ${fence.quirk.summary}`
      : `${fence.name}'s run, leg ${leg} of ${FENCE_ROUTE_LEGS}: the next drop is waiting at ${info.name}.`;
    return {
      id: `fenceroute_${fence.id}_${leg}`,
      // Leg 1 boards as the station's off-the-books row; later legs ride the one-per-source slot
      // of the aftermath channel so a full field board at the berth cannot swallow them.
      source: leg === 1 ? 'economyContract' : 'encounterAftermath',
      type: 'cargo_delivery',
      stationId: info.id,
      factionId: info.factionId,
      reward_cr: rewardCr, time_limit_s: lawful.deadlineS, duration_s: lawful.deadlineS,
      collateral_cr: 0, riskTier, preloadedCargo: true,
      minRep: DENIABLE_MIN_REP,
      economyTerms,
      destStationId: destInfo.id, destSectorId: destInfo.sectorId, distance,
      params,
      title: `${fence.name}'s run, leg ${leg} of ${FENCE_ROUTE_LEGS}: ${qty}u ${commodity} to ${destInfo.name}`,
      brief: leg === FENCE_ROUTE_LEGS ? `Last drop. ${fence.route.reward.label} when it lands.` : 'Clean paper. Deliver it and the next drop posts.',
      summary: line,
      cause: {
        tag: FENCE_ROUTE_CAUSE_TAG, axis: 'heat', line,
        fenceRoute: {
          fenceId: fence.id, leg, of: FENCE_ROUTE_LEGS,
          fenceStationId: fence.stationId, destStationId: destInfo.id,
        },
      },
      expiresAtEpoch: leg === 1 ? epoch + 1 : epoch + FENCE_ROUTE_LEG_WINDOW,
      storyTag: null,
    };
  },

  /** Post every pending route leg waiting at this berth. True when a new row boarded. */
  _postRouteLegsAt(stationId) {
    let posted = false;
    for (const fence of FENCES) {
      if (!fenceAppearsAt(this.state, fence)) continue; // OUTLAW-HOUR: unappeared fences post nothing
      const row = fenceRowOf(this.state, fence.id);
      if (row.route && row.route.status === 'pending' && row.route.pendingStationId === stationId) {
        posted = this._postRouteLeg(fence, stationId, false) || posted;
      }
    }
    return posted;
  },

  _postRouteLeg(fence, stationId, announce) {
    const info = STATION_INFO.get(stationId);
    const row = fenceRowOf(this.state, fence.id);
    if (!info || !row.route || row.route.status !== 'pending' || row.route.pendingStationId !== stationId) return false;
    const offer = this.planRouteLegOffer(fence, row.route.leg, info, this._epoch());
    if (!offer) return false;
    if (this._offerOnBoard(stationId, offer.id)) return false; // already posted: silent
    if (!this._emitOfferForBoard(stationId, offer)) return false; // board refused: a later dock retries
    const text = `${fence.name} posted the next drop at ${info.name}: ${offer.title}`;
    const said = this.helpers && this.helpers.voice && typeof this.helpers.voice.say === 'function'
      ? this.helpers.voice.say({ channel: 'news', text, kind: 'contract' })
      : false;
    if (!said && announce) this.bus.emit('toast', { text, kind: 'info', ttl: 4 });
    return true;
  },

  _titleFor(typeId, templateKey, params, info, destStationId, commodity) {
    const destName = (STATION_INFO.get(destStationId) || info).name;
    switch (templateKey) {
      case 'blockade_relief':
        // Headline names the blockade cause — the offer card and the headline AGREE (same driver:
        // infrastructure_disruption). The relief run is war-priced because the field is starving.
        return `Blockade relief: run ${params.qty}u ${commodity} into ${destName} (infrastructure disrupted)`;
      case 'scarcity_fuel_run':
        return `Scarcity run: ${params.qty}u ${commodity} to ${destName} (route scarcity)`;
      case 'surplus_haul_out':
        return `Surplus haul: ${params.qty}u ${commodity} out to ${destName} (route surplus)`;
      case 'station_loss_salvage':
        return `Recover ${params.qty}u ${commodity} from the station loss near ${destName}`;
      case 'reach_bounty':
        return `Bounty: Reach raider wing near ${destName} (Reach pressure)`;
      case 'rising_danger_escort':
        return typeId === 'patrol_clear'
          ? `Clear ${params.clearCount} hostiles off the ${destName} lanes (danger rising)`
          : `Escort a convoy out of ${destName} (danger rising)`;
      default:
        return `Field contract at ${destName}`;
    }
  },

  destroy() {
    if (this.bus && this.bus.off && this._onOfferBoarded) this.bus.off('mission:offerBoarded', this._onOfferBoarded);
    if (this.bus && this.bus.off && this._onDocked) this.bus.off('dock:docked', this._onDocked);
    if (this.bus && this.bus.off && this._onFreightAccepted) this.bus.off('economy:freightAccepted', this._onFreightAccepted);
    if (this.bus && this.bus.off && this._onRouteLegDue) this.bus.off('fence:routeLegDue', this._onRouteLegDue);
    this._onRouteLegDue = null;
    if (this.bus && this.bus.off && this._onMassWeighed) this.bus.off('tether:massWeighed', this._onMassWeighed);
    if (this.bus && this.bus.off && this._onMassScaleCompleted) this.bus.off('mission:completed', this._onMassScaleCompleted);
    if (this.bus && this.bus.off && this._onMassSlipFiled) this.bus.off('customs:massSlipFiled', this._onMassSlipFiled);
    if (this.bus && this.bus.off && this._onMassScaleUndock) this.bus.off('dock:undocked', this._onMassScaleUndock);
    if (this.bus && this.bus.off && this._onMassScaleLoaded) this.bus.off('save:loaded', this._onMassScaleLoaded);
    this._onMassScaleLoaded = null;
    if (this.bus && this.bus.off && this._onMassScaleTick) this.bus.off('economy:tick', this._onMassScaleTick);
    this._onMassScaleTick = null;
    this._onMassWeighed = null;
    this._onMassScaleCompleted = null;
    this._onMassSlipFiled = null;
    this._onMassScaleUndock = null;
    if (this.bus && this._onStarted) this.bus.off('game:started', this._onStarted);
    this._onOfferBoarded = null;
    this._deniableLatch = null;
    this._onStarted = null;
    this._onDocked = null;
    this._onFreightAccepted = null;
  },
};

export default economyContracts;

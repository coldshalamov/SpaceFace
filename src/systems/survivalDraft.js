import { SAUCER_ID, saucerFittingRefusal, SAUCER_BRIEF, SAUCER_WEAPON_SLOTS } from '../data/saucer.js';
// Survival draft owner (PQ-133 / CRU-016) and refit host (CRU-017).
//
// When the run enters `draft`, this offers three seeded choices and opens the draft surface. When
// the player picks, the choice is applied through the REAL ships fitting APIs — grantModule then
// fitModule — exactly as any other module reaches a hull. Nothing here writes fittings by hand and
// nothing here writes state.run: the immutable pick record goes to runSession, which owns that
// envelope.
//
// It also guarantees the run never stalls. A draft with no legal offer, a refused fit, a refused
// re-roll, or a missing ships owner all still end in exactly one run:draftResolved, because
// survivalRun waits on that receipt forever. Buying a re-roll is never a resolution: it re-draws
// and leaves the surface open, so the pick or the skip is still owed.
//
// THE RUN WALLET BUYS SOMETHING (CRU-016b). Credits are earned physically — chips drop, magnetise
// and settle — and until now the only consumer was a row on the results screen. Here they buy one
// thing: another draw. The charge goes out as run:spendRequested and the swap only happens on the
// run:spent receipt that comes back, because runSession is the sole writer of state.run and it is
// the authority on whether the wallet could stand it. Nothing here decrements a balance.
//
// Refusals are SAID, not swallowed. A refused fit, a refused pick and a refused re-roll each set a
// plain-language notice the open surface reads back, so the player is never told "no" by a button
// that simply did nothing.
//
// Init-order only: event-driven, never registered in PRODUCTION_UPDATE_ORDER, never ticks.

import { validateRunStateForTick } from '../core/runState.js';
import { runLifetime } from './runSession.js';
import { MODULES } from '../data/modules.js';
import { SHIPS } from '../data/ships.js';
import {
  SURVIVAL_DRAFT_CHOICES,
  auditDraftCatalog,
  auditDraftShapes,
  offerDraft,
  rerollPrice,
  swarmPurchasePrice,
  swarmTierPrice,
  swarmSellPrice,
  fittingName,
} from '../data/survivalDraft.js';
import {
  bindSwarmRoleProblems,
  isSwarmDraftWave,
  isSwarmRefitWave,
  isSwarmRuleset,
  preferRoleCounterOffers,
  unbindSwarmRoleProblems,
} from './survivalSwarm.js';
import {
  EVOLUTION_OFFER_KIND,
  evolutionOffersFor,
} from '../data/survivalEvolutions.js';
import {
  SWARM_WEAPON_LEVEL_KIND,
  SWARM_WEAPON_LEVEL_MAX,
  applySwarmWeaponLevels,
  swarmWeaponLevelPrice,
  weaponLevelOf,
} from '../data/swarmWeaponLevels.js';
import { CIRCUIT_EVENT, CIRCUIT_MYSTERY, CIRCUIT_SERVICES, CIRCUIT_STAGE_COUNT, circuitChoicesFor, circuitFor, circuitMysteryOffer, circuitStateError, parseCircuitChoiceId } from './survivalCircuit.js';
import { compileChallenge, filterDraftOffers, normalizeMutators } from './survivalMutators.js';
import {
  runModifierRecord,
  summarizeRunBuild,
  validateRunModifier,
  verbBuildFamily,
} from '../data/runModifiers.js';
import { WEAPONS } from '../data/weapons.js';
import { BOMB_DEFS } from '../data/bombs.js';
import { buildSlotList, fits, getDerivedStats } from './ships.js';
import { swarmHullPrice } from '../data/swarmCatalog.js';
import {
  SWARM_BOMB_OFFERS,
  SWARM_CALLIN_CATALOG,
  SWARM_HULL_PATCH,
  SWARM_PACT_ONE_HULL,
  SWARM_PASSIVE_CATALOG,
  SWARM_PASSIVE_RECORD_KIND,
  SWARM_PASSIVE_STACK_MAX,
  swarmHullPatchQuote,
  swarmPassiveById,
  swarmPassiveCount,
  SWARM_CALLIN_MAX_PER_TYPE,
  SWARM_CALLIN_RECORD_KIND,
  SWARM_LEGENDARY_RECORD_KIND,
  SWARM_ROOM_LEGENDARIES,
  ownedSwarmLegendaryIds,
  swarmCallinById,
  swarmCallinCount,
  swarmLegendaryById,
} from '../data/swarmDraft.js';
import { SWARM_CROSSOVER_CATALOG, swarmCrossoverEarned } from '../data/swarmCrossover.js';
import { swarmRunRank, SWARM_RANK_SHOT_ID, SWARM_RANK_SHOT_MAX } from '../data/swarmRanks.js';
import {
  brokerMultiplier,
  consumeHangarReroll,
  hangarRank,
  hangarRerollState,
} from '../data/swarmHangar.js';
import { runHasPerk } from '../data/swarmPerks.js';
import { addCargo } from './cargo.js';
import { counted } from '../core/numberFormat.js';


/** Weapon levels are no longer sold in Swarm (see the shelf below). */
const SWARM_WEAPON_LEVELS_ON_SALE = false;
export const CRUCIBLE_DRAFT_SCREEN_ID = 'crucibleDraft';
export const CRUCIBLE_REFIT_SCREEN_ID = 'crucibleRefit';

/** Offer kinds that are not fittings: the shelf's hull row and its service counter. */
export const SWARM_HULL_OFFER_KIND = 'hull';
export const SWARM_SERVICE_OFFER_KIND = 'service';

/** Wallet prices for the service counter, in the same short-round economy as the shelf. */
export const SWARM_WELD_PRICE = 40;
export const SWARM_ORDNANCE_PRICE = 15;
/** swarmSupply's own rack ceiling — the service tops up to what the mode already calls full. */
const SWARM_ORDNANCE_RACK_MAX = 6;

/**
 * Stamped on the wallet charge and checked on the way back. runSession echoes `reason` onto both
 * run:spent and run:spendRejected, so this is what tells our own receipt apart from anyone else's
 * — a re-roll can never be applied off a spend it did not ask for.
 */
export const CRUCIBLE_REROLL_SPEND_REASON = 'crucible:draftReroll';
export const CRUCIBLE_PURCHASE_SPEND_REASON = 'crucible:purchase';

/**
 * SWARM-06 — Gambler's bench: two free re-deals a run on top of the Hangar's, then paid draws
 * at half the curve the gauntlet charges. The perk's "re-rolls cost half and deal one deeper"
 * reads honest here: the bench is deeper, and the paid tail is half-priced.
 */
const SWARM_GAMBLER_FREE_REROLLS = 2;
const SWARM_GAMBLER_PRICE_MULT = 0.5;

const MODULE_DEF_BY_ID = new Map([
  ...MODULES.map((def) => [def.id, def]),
  ...WEAPONS.map((def) => [def.id, def]),
]);
const SHIP_DEF_BY_ID = new Map(SHIPS.map((def) => [def.id, def]));

function heldDefIds(state) {
  const held = new Set();
  const player = state && state.player;
  const owned = Array.isArray(player && player.ownedShips) ? player.ownedShips : [];
  const index = Number.isInteger(player && player.activeShipIndex) ? player.activeShipIndex : 0;
  const fittings = owned[index] && Array.isArray(owned[index].fittings) ? owned[index].fittings : [];
  for (const defId of fittings) if (typeof defId === 'string' && defId) held.add(defId);
  const inventory = Array.isArray(player && player.moduleInventory) ? player.moduleInventory : [];
  for (const item of inventory) if (item && typeof item.defId === 'string' && item.defId) held.add(item.defId);
  return held;
}

/**
 * An already-owned unique, or any non-weapon whose second copy changes nothing.
 * Swarm guns stay: the ruleset grants usable additional stock of a weapon.
 */
export function isNoOpDuplicateOffer(offer, held, ruleset) {
  if (!offer || typeof offer.defId !== 'string' || !held || !held.has(offer.defId)) return false;
  if (offer.kind === SWARM_HULL_OFFER_KIND || offer.kind === SWARM_SERVICE_OFFER_KIND) return false;
  if (offer.kind === EVOLUTION_OFFER_KIND) return false;
  const def = MODULE_DEF_BY_ID.get(offer.defId);
  if (!def) return false;
  if (def.unique === true) return true;
  if (offer.replaces === offer.defId) return true;
  if (isSwarmRuleset(ruleset) && def.slotType === 'weapon' && def.unique !== true) return false;
  if (def.slotType && def.slotType !== 'weapon') return true;
  return false;
}

function prettyDefId(defId) {
  if (!defId) return 'empty';
  return String(defId).replace(/^(wpn|mod)_/, '').replace(/_/g, ' ');
}

function liveSurvivalRun(state) {
  if (!state) return null;
  const run = state.run;
  if (!run || typeof run !== 'object' || Array.isArray(run)) return null;
  if (run.kind !== 'survival') return null;
  if (run.phase === 'inactive') return null;
  if (!validateRunStateForTick(run, state.tick).ok) return null;
  return run;
}

export const survivalDraft = {
  name: 'survivalDraft',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || null;
    this.registry = ctx.registry || null;
    this._unsubs = [];
    this._reset();
    if (!this.bus || typeof this.bus.on !== 'function') return;
    bindSwarmRoleProblems(ctx);
    this._unsubs.push(() => unbindSwarmRoleProblems());
    this._unsubs.push(this.bus.on('run:transitioned', (p) => this._onTransitioned(p)));
    this._unsubs.push(this.bus.on('run:draftPickRequested', (p) => this.resolvePick(p)));
    // SWARM-08 B5 — the run owner is the sole writer of Circuit telemetry. It answers every
    // request; this surface refreshes on the acknowledgement and nothing optimistic is shown.
    this._unsubs.push(this.bus.on('run:circuitChoiceApplied', (p) => this._onCircuitChoiceApplied(p)));
    this._unsubs.push(this.bus.on('run:refitCloseRequested', (p) => this.closeRefit(p)));
    this._unsubs.push(this.bus.on('run:refitFitRequested', (p) => this.refitFit(p)));
    this._unsubs.push(this.bus.on('run:refitStripRequested', (p) => this.refitStrip(p)));
    // SWARM-05 §7.3 — sell-back and card hold. Both stay on the owner's seam: a sale consumes
    // through ships and pays through the wallet's award receipt; a held card re-enters the
    // next armory's stock as data, with live legality re-judged like any re-entrant row.
    this._unsubs.push(this.bus.on('run:refitSellRequested', (p) => this.refitSell(p)));
    this._unsubs.push(this.bus.on('run:draftLockRequested', (p) => this.lockOffer(p)));
    this._unsubs.push(this.bus.on('run:draftRerollRequested', () => this.requestReroll()));
    // The wallet's own receipts. We never read a balance and decide it was fine — runSession says
    // whether the charge landed, and only then do the cards change.
    this._unsubs.push(this.bus.on('run:spent', (p) => this._onSpent(p)));
    this._unsubs.push(this.bus.on('run:spendRejected', (p) => this._onSpendRejected(p)));
    // A trial is a receipt for the copy in a slot the moment it stops being that copy. A purchase
    // over the slot, a manual refit, or any unfit lands the displaced demo in the hold on the SAME
    // synchronous emit — so it can be retired deterministically instead of guessed at next armory.
    this._unsubs.push(this.bus.on('module:equipped', () => this._retireDisplacedTrials()));
    this._unsubs.push(this.bus.on('module:unequipped', () => this._retireDisplacedTrials()));
    // The opening armory pushes while the loading gate is still up; the closeAll that rides
    // game:started then hides it, and the run waits on a draft receipt that can never come.
    // Re-open the live draft once the synchronous chain settles — a resolved or never-opened
    // draft makes this a no-op.
    this._unsubs.push(this.bus.on('game:started', () => this._onGameStarted()));
    this._unsubs.push(this.bus.on('run:ended', () => this._reset()));
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
  },

  newGame() {
    this._reset();
  },

  _isOpeningEquipmentDraft(run) {
    return run?.wave === 0 && this._openingEquipmentLifetime != null
      && this._openingEquipmentLifetime === runLifetime(run);
  },

  /** Live offers for the draft surface. Empty when no draft is open. */
  currentOffers() {
    const run = liveSurvivalRun(this.state);
    const held = heldDefIds(this.state);
    const offers = (this._offers ? this._offers.slice() : [])
      // Backstop for the deal-time exclusion in _openDraft: at the +1 Shot cap the Twin Mount row stays in
      // the seeded stock but is hidden; forked_volley still needs a Twin bought before +1 Shot rank 2.
      .filter((offer) => !(run && isSwarmRuleset(run.ruleset) && offer.defId === 'mod_twin_mount'
        && swarmRunRank(run, SWARM_RANK_SHOT_ID) >= SWARM_RANK_SHOT_MAX))
      // A demoed row stays on the shelf though its defId now reads "held" — the trial copy is
      // not owned, and this card is the only way to buy it before the armory closes.
      .filter((offer) => !isNoOpDuplicateOffer(offer, held, run && run.ruleset)
        || (Number.isInteger(offer.slotIndex)
          && this._trials instanceof Map
          && this._trials.get(offer.slotIndex)?.defId === offer.defId));
    if (!run || !isSwarmRuleset(run.ruleset) || !this._draftInput) return offers;
    // Preserve the stock, but re-evaluate fitting targets after each purchase. Two offers may
    // initially want the same empty slot; the second purchase must see the new loadout.
    const loadout = this._activeLoadout();
    const player = this.state.player;
    const activeShip = player?.ownedShips?.[loadout.shipIndex];
    const legal = offerDraft({ ...this._draftInput, ...loadout, count: 100 }).offers || [];
    const legalById = new Map(legal.map((entry) => [entry.id, entry]));
    // Evolutions are not seeded cards — they exist exactly when the build holds their parts, so
    // they re-evaluate against the live loadout the same way slot legality does after a purchase.
    // A part that arrives mid-armory (bought, then stripped at the refit) turns the row on
    // without waiting for the next wave's snapshot.
    for (const entry of this._evolutionOffers(loadout)) legalById.set(entry.id, entry);
    // Hull and service rows have no fitting legality — the extras loop prices and judges them
    // itself. Left through this map they would all read "No compatible slot" at a null price.
    const ships = this._ships();
    const openingEquipment = this._isOpeningEquipmentDraft(run);
    const openingChoice = openingEquipment && !run.modifiers.some(row => row?.startingEquipment === true);
    const openingLoan = run.wave === 0 && !openingEquipment && run.telemetry?.swarmStake === 'ironbound';
    const rows = offers
      .filter((offer) => offer.kind !== SWARM_HULL_OFFER_KIND && offer.kind !== SWARM_SERVICE_OFFER_KIND)
      .map(offer => {
      const purchased = this._purchased?.has(offer.id) === true;
      const current = legalById.get(offer.id);
      const demoed = Number.isInteger(offer.slotIndex)
        && this._trials?.get(offer.slotIndex)?.defId === offer.defId;
      // The live demo IS the legality — offerDraft drops a fitted support module, so the card
      // that seeded the trial would read "No compatible slot" while it is still wearing it.
      const def = MODULE_DEF_BY_ID.get(offer.defId);
      // An evolution frees its ingredients' hardpoints before the ships owner judges it.
      // A normal fitting can be quoted against the ship exactly as it stands.
      const fitBlocker = current && !purchased && offer.kind !== EVOLUTION_OFFER_KIND
        ? ships?.moduleFitBlocker?.({ slotIndex: current.slotIndex, def }) : null;
      const fitRefusal = saucerFittingRefusal(loadout.hullId, def)
        || (fitBlocker && (fitBlocker.text || 'Fitting unavailable'));
      const legal = (!!current || demoed) && !fitRefusal;
      const replaces = (current || offer).replaces ?? null;
      const slotIndex = (current || offer).slotIndex;
      const trial = this._trials?.get(slotIndex);
      const replacesTrial = !!replaces && trial?.shipIndex === loadout.shipIndex && trial?.defId === replaces;
      const startingEquipment = openingChoice && legal && !purchased && !demoed && Number.isInteger(slotIndex)
        && def?.slotType === 'weapon' && def.tier <= 1 && def.id.startsWith('wpn_')
        && offer.kind !== EVOLUTION_OFFER_KIND;
      const price = startingEquipment ? 0
        : offer.kind === EVOLUTION_OFFER_KIND ? offer.price : swarmPurchasePrice(offer.defId);
      let purchaseStatus = null;
      if (purchased && def?.slotType === 'weapon' && offer.kind !== EVOLUTION_OFFER_KIND) {
        const instanceId = this._purchasedWeaponInstances?.get(offer.id);
        const fitted = instanceId != null && loadout.fittings.some((id, index) =>
          id === offer.defId && activeShip?.fittedInstances?.[index]?.instanceId === instanceId);
        const spare = instanceId != null && Array.isArray(player?.moduleInventory)
          && player.moduleInventory.some(item => item?.instanceId === instanceId && item.defId === offer.defId);
        purchaseStatus = fitted ? 'Fitted' : spare ? 'In spares' : 'Purchased';
      }
      return { ...offer, ...(current || {}), price, purchased, demoed, replaces,
        replacesName: replaces ? fittingName(replaces) : null,
        replacesTrial,
        ...(openingEquipment ? { startingEquipment, demoAvailable: false } : {}),
        ...(purchaseStatus ? { purchaseStatus } : {}),
        borrowAvailable: openingLoan && legal && !purchased && !demoed
          && def?.slotType === 'weapon' && Number.isInteger(slotIndex),
        held: !!(this._locked && this._locked.id === offer.id),
        lockedIn: !!(this._lockedInto && this._lockedInto.has(offer.id)),
        available: !purchased && legal && price != null && run.credits >= price,
        unavailableReason: purchased ? (purchaseStatus || 'Fitted') : fitRefusal || (!legal ? 'No compatible slot' :
          run.credits < price ? `Save ${price - run.credits} more cr` : null) };
    });
    const shown = new Set(rows.map((row) => row.id));
    for (const entry of this._evolutionOffers(loadout)) {
      if (shown.has(entry.id)) continue;
      const purchased = this._purchased?.has(entry.id) === true;
      rows.push({ ...entry, purchased,
        demoed: Number.isInteger(entry.slotIndex) && this._trials?.get(entry.slotIndex)?.defId === entry.defId,
        held: !!(this._locked && this._locked.id === entry.id),
        lockedIn: !!(this._lockedInto && this._lockedInto.has(entry.id)),
        available: !purchased && run.credits >= entry.price,
        unavailableReason: purchased ? 'Fitted' : run.credits < entry.price ? `Save ${entry.price - run.credits} more cr` : null });
    }
    // Hull and service rows never come out of offerDraft's slot legality — each carries its own
    // live check, re-read on every refresh so a weld stops offering once the hull is sound and a
    // hull row goes quiet while you are standing in it.
    for (const entry of this._armoryExtras(loadout, run)) {
      if (shown.has(entry.id)) continue;
      const purchased = this._purchased?.has(entry.id) === true;
      const blocked = entry.kind === SWARM_HULL_OFFER_KIND && entry._locked
        ? (entry._earnText || 'Earned, not bought.')
        : entry.kind === SWARM_HULL_OFFER_KIND && entry._flying
        ? 'In the cradle'
        : entry.kind === SWARM_HULL_OFFER_KIND && entry._cargoBlocked
          ? 'Cargo would overflow its hold'
          : entry.service === 'weld' && !entry._serviceHurt
          ? 'Hull already sound'
          : entry.service === 'hull_patch' && !(entry._patchRestored > 0)
            ? 'Hull already sound'
          : entry.service === 'ordnance' && (entry._serviceCharges || 0) >= SWARM_ORDNANCE_RACK_MAX
            ? 'Rack already full'
            : entry.service === 'payload' && entry._payloadBlocked
              ? entry._payloadBlocked
            : entry.service === 'mystery' && entry._mysteryEmpty
              ? 'Nothing this hull can mount'
              : entry.service === 'pact' && entry._pactBound
                ? 'The cradle is already closed'
                : null;
      // A legendary the run already owns stays visible but is never buyable again — not "Done"
      // like a consumed weld: the row is the room upgrade's receipt, so it says what it is.
      const legendaryOwned = entry.service === 'legendary' && entry._legendaryOwned === true;
      // A hull already on the manifest is a switch, not a sale — "bought this armory" must not
      // freeze it, or buying a second hull locks the first out of the cradle for the round.
      const spent = purchased && entry.kind !== SWARM_HULL_OFFER_KIND;
      rows.push({ ...entry, purchased,
        held: !!(this._locked && this._locked.id === entry.id),
        lockedIn: !!(this._lockedInto && this._lockedInto.has(entry.id)),
        available: !spent && !blocked && !legendaryOwned && run.credits >= entry.price,
        unavailableReason: legendaryOwned ? 'Owned for this run' : spent ? 'Done' : blocked
          || (run.credits < entry.price ? `Save ${entry.price - run.credits} more cr` : null) });
    }
    // The shelf is re-derived on every refresh — hull and service rows included — so the
    // contract's offer law (physics_only) is judged on the finished stock the player can
    // actually buy, not only on the cards dealt at open.
    return filterDraftOffers(rows, compileChallenge(run.seed, run.arenaMutators, run.ruleset));
  },

  /** PQ-175.02 catalog audit. Pure data; does not touch the open draft. */
  catalogAudit(ruleset) {
    return auditDraftCatalog(ruleset);
  },

  /** Honest shape ratio: verb cards that change a verb, not a number. */
  catalogShapes(ruleset) {
    return auditDraftShapes(ruleset);
  },

  currentWave() {
    return this._wave;
  },

  /** Paid re-rolls taken in the OPEN draft. Resets with every draft, not with the run. */
  rerollCount() {
    return this._rerolls || 0;
  },

  /**
   * SWARM-05 §7.3 — "Recommended for your build", the old three-card draft feel kept as the
   * shelf's headline. The build's dominant family comes off the same immutable modifier
   * records the wave planner reads; the picks are the unpurchased, non-hull, non-service
   * cards whose verb feeds it — fittable first, then cheapest. Empty until the run's own
   * picks name a family; the catalogue below stays the whole shelf either way.
   */
  recommendedOffers() {
    const run = liveSurvivalRun(this.state);
    if (!run || !isSwarmRuleset(run.ruleset) || !this._offers) return [];
    const build = summarizeRunBuild(run.modifiers);
    if (!build.dominant) return [];
    return this.currentOffers()
      .filter((offer) => !offer.purchased
        && offer.kind !== SWARM_HULL_OFFER_KIND
        && offer.kind !== SWARM_SERVICE_OFFER_KIND
        && verbBuildFamily(offer.verb) === build.dominant)
      .sort((a, b) => (b.available === true) - (a.available === true)
        || a.price - b.price
        || String(a.name).localeCompare(String(b.name)))
      .slice(0, 3);
  },

  /**
   * SWARM-05 §7.3 — hold a card for the next armory. The shelf re-deals every round; a hold
   * rides this._locked into the next _openDraft, which stocks the card first with live
   * legality re-judged like any re-entrant row. One hold at a time; asking again on the
   * held card lets it go, and a hold on a spent row or the service counter refuses.
   */
  lockOffer(request) {
    const run = liveSurvivalRun(this.state);
    if (!run || !isSwarmRuleset(run.ruleset) || run.phase !== 'draft' || !this._offers) return false;
    const offerId = request && request.offerId;
    if (this._locked && this._locked.id === offerId) {
      this._locked = null;
      this._emit('run:draftLockChanged', { wave: this._wave, offerId, locked: false });
      return true;
    }
    const offer = this.currentOffers().find((entry) => entry.id === offerId);
    // A bought card is no longer on the shelf to carry; the service counter is a live check
    // (a held weld that stopped mattering would pay for nothing); the flown hull is already
    // in the cradle; a locked earn is a goal, not stock — none of those can ride a hold.
    if (!offer || offer.purchased || offer.kind === SWARM_SERVICE_OFFER_KIND || offer._flying || offer._locked) {
      return false;
    }
    this._locked = { ...offer };
    this._emit('run:draftLockChanged', { wave: this._wave, offerId, locked: true });
    return true;
  },

  /**
   * The last refusal, in words a player can read. The surfaces poll this instead of subscribing,
   * so a re-render months after the event still says what happened rather than going quiet.
   */
  lastNotice() {
    return this._notice || null;
  },

  /** A presentation receipt belongs to this particular armory, never to campaign saves. */
  preparationReceipt() {
    const saved = this._preparationReceipt;
    if (!saved || !saved.lifetime || saved.lifetime !== runLifetime(this.state?.run) || saved.player !== this.state?.player
      || saved.value.generation !== this._armoryGeneration || saved.value.wave !== this._wave
      || this.state?.run?.phase !== 'draft' || this._resolved) return null;
    return { ...saved.value };
  },

  preparationGeneration() { return this._armoryGeneration; },

  _preparationCurrent(pending, { allowHullChange = false } = {}) {
    return !!pending && !!pending.lifetime && pending.lifetime === runLifetime(this.state?.run) && pending.player === this.state?.player
      && pending.generation === this._armoryGeneration && pending.wave === this._wave
      && this.state.run.phase === 'draft'
      && (allowHullChange || pending.ship === this.state.player.ownedShips?.[this.state.player.activeShipIndex])
      && ((pending.offer?.service !== 'weld' && pending.offer?.service !== 'hull_patch')
        || pending.entity === this._playerEntity());
  },

  _recordPreparation(pending, outcome) {
    if (!this._preparationCurrent(pending, { allowHullChange: true })) return;
    const offer = pending.offer;
    const entity = this._playerEntity();
    const value = Object.freeze({
      sequence: pending.sequence, generation: pending.generation, wave: pending.wave,
      outcome, offerId: offer?.id ?? pending.offerId, name: offer?.name || offer?.defId || 'Equipment',
      kind: offer?.kind || 'module', defId: offer?.defId || null, slotIndex: offer?.slotIndex ?? null,
      price: pending.paid && !pending.refunded ? offer.price : 0,
      charged: !!pending.paid && !pending.refunded,
      restoredHull: entity === pending.entity ? Math.max(0, (entity?.hull || 0) - pending.hull) : 0,
      restoredArmor: entity === pending.entity ? Math.max(0, (entity?.armorHp || 0) - pending.armor) : 0,
      text: this._notice || (outcome === 'accepted' ? 'Preparation complete.'
        : outcome === 'pending' ? 'Preparation in progress.' : 'Preparation refused.'),
    });
    this._preparationReceipt = { lifetime: pending.lifetime, player: pending.player, value };
  },

  _reset() {
    this._armoryGeneration = (this._armoryGeneration || 0) + 1;
    this._preparationSequence = this._preparationSequence || 0;
    this._preparationPending = null;
    this._preparationReceipt = null;
    this._openingEquipmentLifetime = null;
    this._offers = null;
    this._wave = 0;
    this._resolved = true;
    this._rerolls = 0;
    this._pendingReroll = null;
    this._draftInput = null;
    this._notice = null;
    this._pendingPurchase = null;
    this._purchased = new Set();
    this._purchasedWeaponInstances = new Map();
    this._trials = new Map();
    this._locked = null;
    this._lockedInto = new Map();
    this._gamblerUsed = 0;
    this._circuitMystery = null;
  },

  _onTransitioned(payload) {
    // SEED-SW-13 — leaving the armory (and coming back) keeps the purchased rate on the
    // gun the player is flying. The receipt lives on the run; this puts it back on the hull.
    this._reapplyWeaponLevels();
    const phase = payload && payload.phase;
    if (phase === 'draft') {
      this._openDraft();
      return;
    }
    if (phase === 'refit') {
      this._openRefit();
      return;
    }
    // Any other phase closes whatever surface was open; the screens are pausing surfaces and a
    // stale one would hold the world still.
    if (this._offers != null) this._offers = null;
    this._closeScreen(CRUCIBLE_DRAFT_SCREEN_ID);
    this._closeScreen(CRUCIBLE_REFIT_SCREEN_ID);
  },

  _openDraft() {
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    this._armoryGeneration = (this._armoryGeneration || 0) + 1;
    this._preparationReceipt = null;
    // A contract that strikes the draft — the Draftless wager, the one-gun mutators — does not
    // open a smaller armory; there is no armory. The phase machine is already auto-resolving the
    // stop, and what must not stand is a dealt shelf inside that pass-through: a pick, demo, hold,
    // purchase or re-roll could otherwise land in the window. So nothing is dealt, no screen
    // opens, and _resolved never goes false while the phase runs out.
    const challenge = compileChallenge(run.seed, run.arenaMutators, run.ruleset);
    if (challenge.skipDraft) {
      this._offers = null;
      this._wave = run.wave;
      this._resolved = false;
      this._finish({ picked: null, applied: false, reason: 'draftless' });
      return;
    }
    // Every swarm round but the Bench's (SWARM_DRAFT_EVERY) passes THROUGH `draft` — cleanup has
    // no legal edge straight back to wave_intro — and resolves here instead of opening a surface
    // for one frame. Without it every round boundary would flash a menu.
    if (isSwarmRuleset(run.ruleset) && !isSwarmDraftWave(run.wave) && run.telemetry?.circuit == null && !isSwarmRefitWave(run.wave)) {
      this._offers = null;
      this._wave = run.wave;
      this._resolved = false;
      this._finish({ picked: null, applied: false, reason: 'swarm_continuous' });
      return;
    }
    const loadout = this._activeLoadout();
    if (isSwarmRuleset(run.ruleset) && run.wave === 0 && this.state.player?.combatProfile === 'crucible' && !run.practice
      && !run.telemetry?.dailyDateKey && run.telemetry?.ghostHash == null && !run.arenaMutators?.length
      && !loadout.fittings.some(Boolean)) {
      this._openingEquipmentLifetime = runLifetime(run);
    }
    // Snapshot every input this draft was drawn from, INCLUDING count. A paid re-roll replays the
    // same inputs with a higher round number; re-deriving them live would let a peek disagree with
    // what the player gets after paying, and that equality is the whole determinism contract.
    this._draftInput = {
      seed: run.seed,
      wave: run.wave,
      hullId: loadout.hullId,
      fittings: loadout.fittings,
      pickCount: Array.isArray(run.draftHistory) ? run.draftHistory.length : 0,
      // Swarm is an armory: the player can plan and save for a known toy. Gauntlet keeps its
      // seeded three-card draft. Capacity and fitting authority still bound the eligible stock.
      count: isSwarmRuleset(run.ruleset) ? 100 : SURVIVAL_DRAFT_CHOICES,
      // The ruleset selects the POOL. A swarm run also draws attack traits and support modules,
      // because a three-slot weapon pool has nothing left to say after three picks.
      ruleset: run.ruleset,
      // At the +1 Shot cap a Twin Mount sale is dead, so it is kept out of the DEAL (a different card
      // fills the slot) rather than hidden afterwards, which would leave a hand of two.
      excludeDefIds: isSwarmRuleset(run.ruleset) && swarmRunRank(run, SWARM_RANK_SHOT_ID) >= SWARM_RANK_SHOT_MAX
        ? ['mod_twin_mount'] : [],
    };
    this._rerolls = 0;
    this._pendingReroll = null;
    this._notice = null;
    this._pendingPurchase = null;
    this._purchased = new Set();
    this._purchasedWeaponInstances = new Map();
    // A trial fit lives exactly one round: what was demoed at the last armory comes off here,
    // before the offers draw, so the cards price the build as it stands.
    this._clearTrials();
    const result = offerDraft(this._draftInput);
    const offers = result && result.ok && Array.isArray(result.offers) ? result.offers : [];
    this._wave = run.wave;
    this._resolved = false;
    const swarmDraft = isSwarmRuleset(run.ruleset);
    // S11 — in a swarm armory the written cards are the screen: three authored offers dealt on
    // top of the same shelf the armory always stocked. The dealt draw shares the shelf's seed
    // and reroll stream (round N is the same replay law), just the authored pool and count 3.
    let dealt = [];
    this._dealtIds = null;
    this._dealtInput = null;
    if (swarmDraft) {
      this._dealtInput = { ...this._draftInput, pool: 'authored', count: SURVIVAL_DRAFT_CHOICES };
      const dealtResult = offerDraft(this._dealtInput);
      dealt = (dealtResult && dealtResult.ok && Array.isArray(dealtResult.offers) ? dealtResult.offers : [])
        .map((offer) => ({ ...offer, dealt: true }));
      this._dealtIds = new Set(dealt.map((offer) => offer.id));
    }
    this._offers = preferRoleCounterOffers(offers, this.state)
      .filter((offer) => !(this._dealtIds && this._dealtIds.has(offer.id)));
    this._offers = dealt.concat(this._offers);
    // Named syntheses ride the armory list, gated to swarm: the gauntlet draft grants its pick
    // outright and has no run wallet, so "explicit conversion and cost" cannot exist there.
    // The extras are appended BEFORE the empty check: a bare hull stocks an empty fitting shelf
    // but still has a cradle and a service counter, and that armory must open too.
    if (isSwarmRuleset(run.ruleset)) {
      this._offers = this._offers.concat(this._evolutionOffers(loadout), this._armoryExtras(loadout, run));
    }
    const held = heldDefIds(this.state);
    this._offers = this._offers.filter((offer) => !isNoOpDuplicateOffer(offer, held, run.ruleset));
    // SWARM-05 §7.3 — a held card leads the shelf it was locked on. Re-entry is stock-shaped
    // data: legality, price and availability re-judge live in currentOffers like any
    // re-entrant row, so a build that can no longer take it still shows it, honestly marked.
    // The snapshot rides _lockedInto so the extras path (a held hull) and a mid-armory
    // re-roll both honour the same carry.
    this._lockedInto = new Map();
    if (this._locked) {
      const carry = this._locked;
      this._locked = null;
      this._lockedInto.set(carry.id, { ...carry, lockedIn: true });
      if (!this._offers.some((offer) => offer.id === carry.id)) {
        this._offers.unshift({ ...carry, lockedIn: true });
      }
    }
    // The contract's offer law judges the FINISHED shelf — evolutions, armory extras and a
    // carried hold alike — through the same filter the compiler owns (physics_only).
    this._offers = filterDraftOffers(this._offers, challenge);
    if (this._offers.length === 0) {
      // Nothing legal to offer on this hull. Resolve immediately rather than opening an empty
      // surface the player cannot dismiss.
      this._offers = null;
      this._emit('run:draftOffered', { wave: run.wave, offers: [], reason: result && result.reason });
      this._finish({ picked: null, applied: false, reason: 'no_legal_offer' });
      return;
    }
    this._emit('run:draftOffered', {
      wave: run.wave, offers: this._offers.map((o) => ({ ...o })), rerolls: 0,
    });
    this._openScreen(CRUCIBLE_DRAFT_SCREEN_ID);
  },

  /**
   * The synthesis rows a build can take right now. Empty on non-swarm rulesets and on hulls that
   * hold no complete part set — the absence is the offer state, never an error to report.
   */
  _evolutionOffers(loadout) {
    const player = this.state && this.state.player;
    const shipDef = loadout && loadout.hullId ? SHIP_DEF_BY_ID.get(loadout.hullId) : null;
    if (!shipDef) return [];
    const run = liveSurvivalRun(this.state);
    return evolutionOffersFor({
      hullId: loadout.hullId,
      slots: buildSlotList(shipDef),
      fittings: loadout.fittings,
      moduleInventory: (player && player.moduleInventory) || [],
      modifiers: run && run.modifiers,
    });
  },

  /** Put purchased weapon levels back onto the player's live guns. */
  _reapplyWeaponLevels() {
    const run = liveSurvivalRun(this.state);
    const entity = this._playerEntity();
    const weapons = entity && entity.data && entity.data.weapons;
    if (!run || !Array.isArray(weapons)) return;
    applySwarmWeaponLevels(weapons, run.modifiers);
  },

  _openRefit() {
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    this._notice = null;
    this._wave = run.wave;
    this._emit('run:refitOffered', { wave: run.wave, loadout: this._activeLoadout() });
    this._openScreen(CRUCIBLE_REFIT_SCREEN_ID);
  },

  /**
   * Everything a surface needs to draw the re-roll control, including WHY it is unavailable.
   *
   * `available:false` is never silence: the reason travels with it so the button can be drawn
   * plainly dead with the price and the balance beside it, rather than looking live and doing
   * nothing when it is pressed.
   */
  rerollState() {
    const run = liveSurvivalRun(this.state);
    // A wager or mutator that forbids re-deals (the No Re-rolls threat, the no_reroll mutator)
    // is law, not a price: it stands ahead of the Hangar's free draws and Gambler's bench alike.
    // The row still answers — dead, with the contract named — so the button can be drawn honestly
    // unavailable instead of looking live and doing nothing.
    if (run && compileChallenge(run.seed, run.arenaMutators, run.ruleset).skipReroll) {
      const info = {
        open: run.phase === 'draft' && !this._resolved,
        wave: this._wave,
        rerolls: this._rerolls || 0,
        price: 0,
        credits: Number.isFinite(run.credits) ? run.credits : 0,
        available: false,
        reason: 'no_reroll',
      };
      return { ...info, note: this._rerollRefusalText(info) };
    }
    if (run && isSwarmRuleset(run.ruleset)) {
      const hangarInfo = hangarRerollState(run);
      const drafting = run.phase === 'draft' && !this._resolved;
      // SWARM-06 — Gambler's bench: two free draws a run ride after the Hangar's, then paid
      // draws at half price once every bench is empty. `reason` stays 'hangar_reroll' while a
      // free draw of either kind remains — requestReroll consumes the Hangar's first.
      const gamblerLeft = runHasPerk(run, 'gambler')
        ? Math.max(0, SWARM_GAMBLER_FREE_REROLLS - (this._gamblerUsed || 0))
        : 0;
      if (hangarInfo.available === true || gamblerLeft > 0) {
        return {
          open: drafting,
          credits: run.credits,
          ...hangarInfo,
          available: drafting,
          reason: 'hangar_reroll',
          freeRerolls: hangarInfo.freeRerolls + gamblerLeft,
          gambler: gamblerLeft > 0,
        };
      }
      if (runHasPerk(run, 'gambler') && drafting && this._draftInput) {
        const wave = this._draftInput.wave;
        const rerolls = this._rerolls || 0;
        const price = Math.max(1, Math.round(rerollPrice(wave, rerolls) * SWARM_GAMBLER_PRICE_MULT));
        const credits = Number.isFinite(run.credits) ? run.credits : 0;
        const base = { open: true, wave, rerolls, price, credits };
        const next = this._peekOffers(rerolls + 1);
        const changes = this._dealtIds
          ? next.some((entry) => !this._dealtIds.has(entry.id))
          : next.some((entry) => !(this._offers || []).some((shown) => shown.id === entry.id));
        if (!changes) {
          const info = { ...base, available: false, reason: 'pool_exhausted' };
          return { ...info, note: this._rerollRefusalText(info) };
        }
        if (credits < price) {
          const info = { ...base, available: false, reason: 'insufficient_credits' };
          return { ...info, note: this._rerollRefusalText(info) };
        }
        return { ...base, available: true, reason: 'gambler_paid', note: '' };
      }
      return {
        open: false,
        credits: run.credits,
        ...hangarInfo,
      };
    }
    const offers = this._offers || [];
    const rerolls = this._rerolls || 0;
    if (!run || run.phase !== 'draft' || this._resolved || offers.length === 0 || !this._draftInput) {
      return {
        open: false, wave: this._wave, rerolls, price: 0, credits: 0,
        available: false, reason: 'no_draft', note: '',
      };
    }
    // Priced off the SNAPSHOT wave, the same one the cards were drawn from, so the price and the
    // offers can never come from two different waves.
    const wave = this._draftInput.wave;
    const price = rerollPrice(wave, rerolls);
    const credits = Number.isFinite(run.credits) ? run.credits : 0;
    const base = { open: true, wave, rerolls, price, credits };
    // Peek at the round the money would buy. Refusing to charge for cards the player has already
    // been shown is the difference between a price and a tax.
    const next = this._peekOffers(rerolls + 1);
    const changes = this._dealtIds
      ? next.some((entry) => !this._dealtIds.has(entry.id))
      : next.some((entry) => !offers.some((shown) => shown.id === entry.id));
    // The unavailable wording is built HERE so the sentence a player reads before pressing is the
    // same sentence they read after pressing. Two spellings of one refusal is how a surface starts
    // sounding like it is arguing with itself.
    if (!changes) {
      const info = { ...base, available: false, reason: 'pool_exhausted' };
      return { ...info, note: this._rerollRefusalText(info) };
    }
    if (credits < price) {
      const info = { ...base, available: false, reason: 'insufficient_credits' };
      return { ...info, note: this._rerollRefusalText(info) };
    }
    return { ...base, available: true, reason: null, note: '' };
  },

  /**
   * Buy another draw.
   *
   * The order matters: ASK the wallet, then act on its receipt. We do not read run.credits and
   * decide the charge was fine — runSession owns that envelope and its refusal is authoritative.
   * A re-roll never resolves the draft, so the pick or the skip is still owed afterwards and the
   * run cannot stall on a purchase.
   */
  requestReroll() {
    if (this._preparationPending) return false;
    const info = this.rerollState();
    if (info && info.reason === 'hangar_reroll' && info.available) {
      if (!info.open) return false;
      return this._applyHangarReroll();
    }
    if (!info.open) return false;
    if (!info.available) {
      this._notice = this._rerollRefusalText(info);
      this._emit('run:draftRerollRejected', {
        wave: info.wave, price: info.price, credits: info.credits, reason: info.reason,
      });
      return false;
    }
    // One charge, one token. The token is what stops a re-entrant or foreign run:spent from
    // applying a second draw off a single payment.
    this._pendingReroll = { price: info.price, next: info.rerolls + 1, wave: info.wave };
    this._emit('run:spendRequested', {
      credits: info.price, reason: CRUCIBLE_REROLL_SPEND_REASON,
    });
    if (this._pendingReroll) {
      // No receipt came back at all — no run owner listening. Nothing was charged, so nothing
      // changes and the draft is still answerable.
      this._pendingReroll = null;
      this._notice = 'The run wallet did not answer. Nothing was charged.';
      this._emit('run:draftRerollRejected', {
        wave: info.wave, price: info.price, credits: info.credits, reason: 'no_receipt',
      });
      return false;
    }
    return (this._rerolls || 0) === info.rerolls + 1;
  },

  _onSpent(payload) {
    if (payload?.reason === CRUCIBLE_PURCHASE_SPEND_REASON) {
      const pending = this._pendingPurchase;
      if (!pending || payload.credits !== pending.price) return;
      this._pendingPurchase = null;
      const preparation = this._preparationPending;
      if (preparation) {
        preparation.paid = true;
        const quote = this.currentOffers().find(offer => offer.id === pending.id);
        const sameQuote = quote && quote.price === pending.price && quote.defId === pending.defId
          && quote.slotIndex === pending.slotIndex && quote.kind === pending.kind;
        if (!this._preparationCurrent(preparation) || !sameQuote) {
          // The old run may already have been discarded by a callback. Never credit its successor.
          if (preparation.lifetime === runLifetime(this.state?.run) && this.state.run.phase === 'draft') {
            this._emit('run:awardRequested', { credits: pending.price, reason: 'crucible:purchaseRefund' });
          }
          this._notice = 'The selected build changed. Inspect the current offer before preparing it.';
          return;
        }
      }
      if (pending.kind === EVOLUTION_OFFER_KIND) {
        this._resolveEvolutionPurchase(pending);
        return;
      }
      if (pending.kind === SWARM_HULL_OFFER_KIND) {
        this._resolveHullPurchase(pending);
        return;
      }
      if (pending.kind === SWARM_SERVICE_OFFER_KIND) {
        this._resolveServicePurchase(pending);
        return;
      }
      this._fitStockOffer(pending, preparation);
      return;
    }
    const pending = this._pendingReroll;
    if (!pending) return;
    if (!payload || payload.reason !== CRUCIBLE_REROLL_SPEND_REASON) return;
    this._pendingReroll = null;
    const offers = this._redealOffers(pending.next);
    // Paid-for-nothing is not a state we ship. rerollState already refused an empty round, so this
    // is belt and braces: keep the standing offers rather than blanking a surface the run waits on.
    if (offers.length === 0) return;
    this._rerolls = pending.next;
    // S11 — the dealt cards stay on top: the counter-match reorder runs inside the shelf, not
    // over it, or a matching stock row would deal above the three the press actually bought.
    this._offers = offers.filter((offer) => offer.dealt === true)
      .concat(preferRoleCounterOffers(offers.filter((offer) => offer.dealt !== true), this.state));
    this._notice = null;
    this._emit('run:draftRerolled', {
      wave: pending.wave,
      rerolls: pending.next,
      price: pending.price,
      credits: Number.isFinite(payload.totalCredits) ? payload.totalCredits : null,
    });
    this._emit('run:draftOffered', {
      wave: pending.wave, offers: offers.map((o) => ({ ...o })), rerolls: pending.next,
    });
  },

  _onSpendRejected(payload) {
    if (payload?.reason === CRUCIBLE_PURCHASE_SPEND_REASON && this._pendingPurchase) {
      this._pendingPurchase = null;
      this._notice = 'Not enough run credits. Save for the next round.';
      return;
    }
    const pending = this._pendingReroll;
    if (!pending) return;
    if (!payload || payload.reason !== CRUCIBLE_REROLL_SPEND_REASON) return;
    this._pendingReroll = null;
    const credits = Number.isFinite(payload.available) ? payload.available : 0;
    this._notice = this._rerollRefusalText({
      reason: 'insufficient_credits', price: pending.price, credits,
    });
    this._emit('run:draftRerollRejected', {
      wave: pending.wave, price: pending.price, credits, reason: 'insufficient_credits',
    });
  },

  _rerollRefusalText(info) {
    if (info && info.reason === 'no_reroll') {
      return 'No re-rolls — the shelf deals once. What it says is what you fly.';
    }
    if (info && info.reason === 'pool_exhausted') {
      return 'Nothing else in the pool fits this hull — a re-roll would deal the same three.';
    }
    const price = (info && info.price) || 0;
    const credits = (info && info.credits) || 0;
    return `A re-roll costs ${price} cr. The run wallet holds ${credits} cr.`;
  },

  /** Replay the draft's own inputs at a given round. Pure: no state is touched by a peek. */
  _peekOffers(rerollCount) {
    const peekInput = this._dealtInput || this._draftInput;
    if (!peekInput) return [];
    // S11 — a swarm re-roll buys new CARDS, not a new shelf: the peek is the dealt three's
    // next round, the armory stock underneath stays put.
    const result = offerDraft({ ...peekInput, rerollCount });
    const offers = result && result.ok && Array.isArray(result.offers) ? result.offers : [];
    const preferred = preferRoleCounterOffers(offers, this.state);
    // A peek must see the shelf the contract would actually deal — an unfiltered peek would
    // sell a re-roll on rows physics_only has already struck from the armory.
    const run = liveSurvivalRun(this.state);
    return run
      ? filterDraftOffers(preferred, compileChallenge(run.seed, run.arenaMutators, run.ruleset))
      : preferred;
  },

  /**
   * Resolve the open draft. `offerId` null (or unknown) is a legal skip — the run moves on either
   * way. Applying goes through ships.grantModule + ships.fitModule; a refusal is reported and the
   * draft still resolves.
   */
  resolvePick(request) {
    const run = liveSurvivalRun(this.state);
    if (!run || run.phase !== 'draft') return false;
    if (this._resolved) return false;
    if (this._preparationPending) return false;
    const offers = this._offers || [];
    const offerId = request && request.offerId;
    // SWARM-08 B5 — Circuit controls are separate controls that travel the SAME draft-pick
    // intent. Match only the live offered ids; a stale revision/duplicate is refused without
    // resolving the draft, and a missing choice refuses the launch while one is owed.
    if (isSwarmRuleset(run.ruleset)) {
      const error = circuitStateError(run);
      if (error) {
        this._notice = error;
        this._emit('run:draftPickRejected', { wave: run.wave, offerId, reason: 'circuit_invalid' });
        this._refreshOffers(run);
        return false;
      }
      const circuit = circuitFor(run);
      const choices = circuitChoicesFor(run);
      if (offerId != null && choices.some((entry) => entry.id === offerId)) {
        this._emit('run:circuitChoiceRequested', { offerId });
        return true;
      }
      if (parseCircuitChoiceId(offerId)) {
        this._notice = 'That Circuit choice is no longer available.';
        this._emit('run:draftPickRejected', { wave: run.wave, offerId, reason: 'circuit_stale' });
        this._refreshOffers(run);
        return false;
      }
      if (offerId == null && circuit && (circuit.status === 'route' || circuit.status === 'finale')) {
        const openService = circuit.service
          ? CIRCUIT_SERVICES.find((svc) => svc.id === circuit.service.id)
          : null;
        this._notice = circuit.card
          ? CIRCUIT_EVENT.line
          : openService
            ? openService.line
            : circuit.status === 'route'
              ? 'Choose a destination before launching.'
              : 'Finish the Circuit or enter Overtime.';
        this._emit('run:draftPickRejected', { wave: run.wave, offerId: null, reason: 'circuit_choice_owed' });
        this._refreshOffers(run);
        return false;
      }
    }
    if (isSwarmRuleset(run.ruleset) && offerId != null && request && request.demo === true) {
      if (this._isOpeningEquipmentDraft(run)) return false;
      return this._demoFit(offerId);
    }
    if (isSwarmRuleset(run.ruleset) && offerId != null) return this._purchase(offerId, request?.quote);
    const offer = offers.find((entry) => entry.id === offerId) || null;
    this._offers = null;
    this._pendingReroll = null;
    this._closeScreen(CRUCIBLE_DRAFT_SCREEN_ID);

    if (!offer) {
      this._finish({ picked: null, applied: false, reason: 'skipped', offers });
      return true;
    }
    const applied = this._applyOffer(offer);
    if (applied.ok) {
      // The record is a NOTE about what the player chose. The live effect is the real fitting on
      // the run's own ephemeral hull; nothing run-shaped is written into a persistent fitting.
      // A note the author rejects is withheld. The fit already landed, and the draft still closes.
      this._noteModifier({
        kind: 'weapon',
        offerId: offer.id,
        verb: offer.verb,
        defId: offer.defId,
        slotIndex: offer.slotIndex,
        replaced: offer.replaces ?? null,
        wave: run.wave,
      }, {
        wave: run.wave,
        offered: offers.map((entry) => entry.id),
        picked: offer.id,
      });
    } else {
      // The surface has already closed and the run is moving on, so an inline notice would never
      // be read. Say it on the shipped toast channel instead — a refusal the player never hears
      // reads as a card that silently did nothing.
      this._notice = `${offer.verb} could not be fitted. Your loadout is unchanged.`;
      this._emit('run:draftPickRejected', {
        wave: run.wave, offerId: offer.id, reason: applied.reason,
      });
      this._emit('toast', { text: this._notice, kind: 'error', ttl: 4 });
    }
    this._finish({
      picked: applied.ok ? offer.id : null,
      applied: applied.ok,
      reason: applied.ok ? 'picked' : applied.reason,
      offers,
    });
    return true;
  },

  /**
   * SWARM-08 B5 — the run owner's answer to a Circuit request. The armory never guessed; it
   * refreshes only here, so a rejected or stale choice cannot appear committed. Entry and route
   * choices leave the armory OPEN (shopping continues); Overtime resolves it; Finish ends the run.
   */
  _onCircuitChoiceApplied(payload) {
    const run = liveSurvivalRun(this.state);
    if (!run || run.phase !== 'draft') return;
    const accepted = payload && payload.accepted === true;
    const kind = payload && payload.kind;
    if (!accepted) {
      this._notice = payload && typeof payload.reason === 'string'
        ? payload.reason
        : 'That Circuit choice was refused.';
      this._refreshOffers(run);
      return;
    }
    if (kind === 'overtime') {
      this._finish({ picked: null, applied: false, reason: 'circuit_overtime' });
      return;
    }
    if (kind === 'finish') return; // run:endRequested follows; run:ended resets this surface
    if (kind === 'event') {
      this._notice = CIRCUIT_EVENT.line;
      this._refreshOffers(run);
      return;
    }
    if (kind === 'salvage') {
      // The purse was charged before this echo fired; an armory that already resolved
      // (overtime, a queued second echo) must not bolt the part on — the purse comes back.
      if (this._resolved) {
        this._emit('run:awardRequested', {
          credits: CIRCUIT_EVENT.salvageCost,
          reason: 'circuit_derelict_refund',
        });
        return;
      }
      const applied = this._applyCircuitSalvage(payload && payload.salvage);
      if (!applied.ok) {
        this._emit('run:awardRequested', {
          credits: CIRCUIT_EVENT.salvageCost,
          reason: 'circuit_derelict_refund',
        });
        this._notice = 'The salvage would not fit. The purse was returned.';
      } else {
        const name = payload && payload.salvage && payload.salvage.name;
        this._notice = `Salvage fitted — ${name || 'a part'}.`;
      }
      this._refreshOffers(run);
      return;
    }
    if (kind === 'leave') {
      this._notice = 'Left the derelict. The stage fight is set.';
      this._refreshOffers(run);
      return;
    }
    if (kind === 'service' && payload && payload.serviceId === 'armory') {
      this._notice = 'The bench is open. Buy, then leave the bench to skip this stage.';
      this._refreshOffers(run);
      return;
    }
    if (kind === 'service' && payload && payload.serviceId === 'repair') {
      this._notice = 'Hull topped. This stage is skipped.';
      this._refreshOffers(run);
      return;
    }
    if (kind === 'service' && payload && payload.serviceId === 'treasure') {
      const name = payload.treasure && payload.treasure.name;
      this._notice = name
        ? `${name} is yours. This stage is skipped.`
        : 'Treasure bought. This stage is skipped.';
      this._refreshOffers(run);
      return;
    }
    if (kind === 'service_done') {
      this._notice = 'Bench closed. Choose the next stage.';
      this._refreshOffers(run);
      return;
    }
    // SEED-SW-34 — the box commits its stage through the ordinary route branch; the sealed
    // card it sells keys off the applied stop, not a second screen.
    if (kind === 'route' && parseCircuitChoiceId(payload && payload.offerId)?.kind === 'mystery') {
      const committed = circuitFor(run);
      const last = committed && committed.route[committed.route.length - 1];
      this._circuitMystery = { stage: last ? last.stage : null, wave: this._wave };
      this._notice = CIRCUIT_MYSTERY.line;
      this._refreshOffers(run);
      return;
    }
    const circuit = circuitFor(run);
    this._notice = kind === 'start'
      ? `Circuit entered — stage 1 of ${CIRCUIT_STAGE_COUNT}. Pick a destination after each stage.`
      : (circuit ? `Destination set — stage ${circuit.clearedStages + 1} of ${CIRCUIT_STAGE_COUNT}.` : null);
    this._refreshOffers(run);
  },

  /** Re-emit the live stock after a Circuit answer; this is the worker's published receipt. */
  _refreshOffers(run) {
    const offers = Array.isArray(this._offers) ? this._offers.map((offer) => ({ ...offer })) : [];
    this._emit('run:draftOffered', {
      wave: run && Number.isInteger(run.wave) ? run.wave : this._wave,
      offers,
      rerolls: this._rerolls,
      notice: this._notice,
    });
  },

  _purchase(offerId, quote) {
    if (this._preparationPending || this._pendingPurchase || this._pendingReroll) return false;
    const entity = this._playerEntity();
    const pending = {
      sequence: ++this._preparationSequence, generation: this._armoryGeneration, wave: this._wave,
      lifetime: runLifetime(this.state.run), player: this.state.player,
      ship: this.state.player?.ownedShips?.[this.state.player.activeShipIndex], entity,
      hull: Number(entity?.hull) || 0, armor: Number(entity?.armorHp) || 0, offerId,
      offer: this.currentOffers().find(entry => entry.id === offerId), paid: false, refunded: false,
    };
    this._preparationPending = pending;
    this._notice = null;
    this._recordPreparation(pending, 'pending');
    try {
      const accepted = this._purchaseOffer(offerId, quote);
      if (this._preparationReceipt?.value.sequence === pending.sequence
        && this._preparationReceipt.value.outcome === 'pending') this._recordPreparation(pending, 'denied');
      return accepted && this._preparationCurrent(pending, { allowHullChange: true });
    } finally {
      if (this._preparationReceipt?.value.sequence === pending.sequence
        && this._preparationReceipt.value.outcome === 'pending') this._preparationReceipt = null;
      if (this._preparationPending === pending) this._preparationPending = null;
    }
  },

  _purchaseOffer(offerId, quote) {
    const offer = this.currentOffers().find(entry => entry.id === offerId);
    if (!offer || !offer.available) {
      this._notice = offer?.unavailableReason || 'That offer is no longer available.';
      return false;
    }
    if (quote && (quote.price !== offer.price || quote.slotIndex !== (offer.slotIndex ?? null)
      || quote.replaces !== (offer.replaces ?? null) || quote.replacesTrial !== !!offer.replacesTrial)) {
      this._notice = 'The price or target slot changed. Review the updated offer before installing.';
      this._refreshOffers(liveSurvivalRun(this.state));
      return false;
    }
    // A pact is a signature, not a sale: the wallet is never asked — the purse flows the
    // other way — so it must not ride the spend receipt path a 0-credit ask cannot answer,
    // and it needs no fitting authority to sign.
    if (offer.service === 'pact') {
      return this._acceptPact(offer);
    }
    const ships = this._ships();
    if (!ships || typeof ships.fitModule !== 'function') {
      this._notice = 'Fitting is unavailable. Your money is safe.';
      return false;
    }
    // A manifest row never meets the wallet — the hull is already owned, the switch is free.
    if (offer.kind === SWARM_HULL_OFFER_KIND && Number.isInteger(offer._ownedIndex)) {
      return this._switchToOwnedHull(offer);
    }
    if (offer.kind === EVOLUTION_OFFER_KIND) {
      // Mounted parts come off BEFORE the blocker: the conversion frees their hardpoints, so the
      // fitting authority must judge the build as it will look after the trade, not before it.
      // A refused wallet then merely leaves the parts sitting in the hold — nothing is charged
      // and nothing is consumed.
      const fittings = this._activeLoadout().fittings;
      for (const defId of offer.consumes || []) {
        const slotIndex = fittings.indexOf(defId);
        if (slotIndex < 0) continue;
        if (!ships.unfitModule({ slotIndex })) {
          this._notice = 'A synthesis part would not come off. Nothing was charged.';
          return false;
        }
        if (!this._preparationCurrent(this._preparationPending)) return false;
      }
    }
    // Hulls and services never meet the hardpoint blocker — their legality was judged live in
    // currentOffers, and their own resolvers know why they might refuse.
    if (offer.kind !== SWARM_HULL_OFFER_KIND && offer.kind !== SWARM_SERVICE_OFFER_KIND) {
      const blocker = ships.moduleFitBlocker?.({ slotIndex: offer.slotIndex, def: MODULE_DEF_BY_ID.get(offer.defId) });
      if (blocker) {
        this._notice = blocker.text || 'That item no longer fits. Your money is safe.';
        return false;
      }
    }
    if (!this._preparationCurrent(this._preparationPending)) return false;
    if (offer.startingEquipment) return this._fitStockOffer(offer, this._preparationPending);
    this._pendingPurchase = offer;
    this._emit('run:spendRequested', { credits: offer.price, reason: CRUCIBLE_PURCHASE_SPEND_REASON });
    if (this._pendingPurchase) {
      this._pendingPurchase = null;
      this._notice = 'The run wallet did not answer. Preparation was not completed.';
      return false;
    }
    return this._purchased.has(offer.id);
  },

  _fitStockOffer(offer, preparation) {
    // Both opening and paid equipment use the real fitting writer. An expiring test copy
    // must retire before replacement so it cannot be mistaken for an owned spare.
    if (Number.isInteger(offer.slotIndex)) this._retireTrial(offer.slotIndex);
    const ship = preparation?.ship ?? this.state.player?.ownedShips?.[this.state.player.activeShipIndex];
    if (!this._ships()?.fitModule({ slotIndex: offer.slotIndex, defId: offer.defId })) {
      if (!offer.startingEquipment) {
        this._emit('run:awardRequested', { credits: offer.price, reason: 'crucible:purchaseRefund' });
      }
      this._notice = offer.startingEquipment ? `${offer.name} could not be fitted. Choose another gun.`
        : `${offer.name} could not be fitted. ${offer.price} cr refunded.`;
      return false;
    }
    this._purchased.add(offer.id);
    const item = ship?.fittedInstances?.[offer.slotIndex];
    if (item?.instanceId != null && item.defId === offer.defId && MODULE_DEF_BY_ID.get(offer.defId)?.slotType === 'weapon') {
      this._purchasedWeaponInstances?.set(offer.id, item.instanceId);
    }
    this._notice = offer.startingEquipment ? `${offer.name} fitted free for this run.`
      : `${offer.name} fitted. Buy again or launch the next round.`;
    const draft = { wave: this._wave, offered: (this._offers || []).map(o => o.id), picked: offer.id };
    const record = { offerId: offer.id, defId: offer.defId, slotIndex: offer.slotIndex, replaced: offer.replaces ?? null };
    // Keep the accepted free grant on the existing lifetime ledger, with the exact instance
    // in case it gets moved to a spare slot or replaced before the next round.
    if (offer.catalog === true || offer.startingEquipment) {
      this._emit('run:modifierRecordRequested', {
        record: { kind: 'catalog', ...record, wave: Math.max(1, this._wave),
          ...(offer.startingEquipment ? { startingEquipment: true, instanceId: item?.instanceId ?? null } : {}) },
        draft, wave: this._wave,
      });
    } else {
      this._noteModifier({ kind: 'weapon', ...record, verb: offer.verb, wave: this._wave }, draft);
    }
    this._emit('run:shopPurchased', { wave: this._wave, offerId: offer.id, price: offer.price });
    return true;
  },

  /**
   * One re-deal, whichever bench paid for it: the peeked round plus the swarm shelf's evolution
   * and armory rows, and a held card riding the re-deal exactly like the hangar path taught it.
   */
  _redealOffers(nextCount) {
    let offers = this._peekOffers(nextCount);
    const run = liveSurvivalRun(this.state);
    if (run && isSwarmRuleset(run.ruleset)) {
      // S11 — the peek is the next dealt three; the shelf stays the stock the player already
      // priced. Old dealt rows, re-derived extras and carried holds swap out by id, never by
      // position, so a mid-armory loadout change cannot strand a row in the wrong column.
      const dealt = offers.map((offer) => ({ ...offer, dealt: true }));
      const newIds = new Set(dealt.map((offer) => offer.id));
      const shelf = (this._offers || []).filter((offer) =>
        !(this._dealtIds && this._dealtIds.has(offer.id))
        && !newIds.has(offer.id)
        && offer.kind !== EVOLUTION_OFFER_KIND
        && offer.kind !== SWARM_HULL_OFFER_KIND
        && offer.kind !== SWARM_SERVICE_OFFER_KIND
        && offer.lockedIn !== true);
      this._dealtIds = newIds;
      const loadout = this._activeLoadout();
      offers = dealt.concat(shelf, this._evolutionOffers(loadout), this._armoryExtras(loadout, run));
      for (const [id, carry] of this._lockedInto || []) {
        if (!offers.some((offer) => offer.id === id)) offers.unshift({ ...carry });
      }
    }
    return run
      ? filterDraftOffers(offers, compileChallenge(run.seed, run.arenaMutators, run.ruleset))
      : offers;
  },

  _applyHangarReroll() {
    const run = liveSurvivalRun(this.state);
    if (!run) return false;
    const nextCount = (this._rerolls || 0) + 1;
    const offers = this._redealOffers(nextCount);
    if (offers.length === 0) return false;
    const consumed = consumeHangarReroll(run.telemetry && run.telemetry.hangar);
    if (!consumed.ok) {
      // SWARM-06 — the Hangar's bench is empty; Gambler's own two free draws still stand.
      if (!runHasPerk(run, 'gambler') || (this._gamblerUsed || 0) >= SWARM_GAMBLER_FREE_REROLLS) {
        return false;
      }
      this._gamblerUsed += 1;
      this._emit('swarm:perkTrigger', { perkId: 'gambler', wave: this._wave });
    } else {
      if (!run.telemetry || typeof run.telemetry !== 'object') run.telemetry = {};
      run.telemetry.hangar = consumed.hangar;
    }
    this._rerolls = nextCount;
    this._offers = offers;
    this._notice = null;
    this._emit('run:draftRerolled', {
      wave: this._wave,
      rerolls: nextCount,
      price: 0,
      credits: Number.isFinite(run.credits) ? run.credits : null,
      reason: 'hangar_reroll',
    });
    this._emit('run:draftOffered', {
      wave: this._wave,
      offers: offers.map((entry) => ({ ...entry })),
      rerolls: nextCount,
    });
    return true;
  },

  /**
   * The hull and service rows of the armory — every player ship on the shelf plus the counter
   * work no fitting slot can hold. They are offers like any other card: priced in the short-round
   * economy, bought through the wallet, and legality-judged live so a mid-shop hull swap
   * re-shelves the fittings the new hull can carry.
   */
  _armoryExtras(loadout, run) {
    if (!isSwarmRuleset(run.ruleset)) return [];
    const hangar = this.state && this.state.run && this.state.run.telemetry
      ? this.state.run.telemetry.hangar
      : null;
    const brokerOn = hangarRank(hangar, 'broker') > 0;
    const mul = brokerOn ? brokerMultiplier(hangar) : 1;
    const ask = (price) => (brokerOn ? Math.max(0, Math.round(price * mul)) : price);
    const extras = [];
    const player = this.state && this.state.player;
    const entity = this._playerEntity();
    const hullMax = Number.isFinite(entity && entity.hullMax) ? entity.hullMax : 0;
    const armorMax = Number.isFinite(entity && entity.armorMax) ? entity.armorMax : 0;
    const hurt = !!entity && ((hullMax > 0 && (Number(entity.hull) || 0) < hullMax)
      || (armorMax > 0 && (Number(entity.armorHp) || 0) < armorMax));
    extras.push({
      id: 'svc_weld', kind: SWARM_SERVICE_OFFER_KIND, service: 'weld',
      verb: 'Weld', name: 'Hull weld',
      blurb: 'Plate, weld and rinse the scars. Back to full before the next pack.',
      price: ask(SWARM_WELD_PRICE), category: 'Service', slotLabel: 'Hull & armor',
      _serviceHurt: hurt,
    });
    // The patch is the weld's cheap leg: a bounded mend priced by the scar it closes, so a
    // hurt pilot who cannot reach the weld's flat rate still buys their way out of a bad
    // round. The quote is re-read on every refresh — a mid-armory heal re-prices what is left.
    const patchQuote = entity ? swarmHullPatchQuote(entity.hull, hullMax) : { restored: 0, price: 0 };
    extras.push({
      id: SWARM_HULL_PATCH.offerId, kind: SWARM_SERVICE_OFFER_KIND, service: SWARM_HULL_PATCH.service,
      verb: SWARM_HULL_PATCH.verb, name: SWARM_HULL_PATCH.name,
      blurb: SWARM_HULL_PATCH.blurb,
      price: patchQuote.restored > 0 ? Math.max(1, ask(patchQuote.price)) : 0,
      category: SWARM_HULL_PATCH.category, slotLabel: SWARM_HULL_PATCH.slotLabel,
      _patchRestored: patchQuote.restored,
    });
    const held = player && player.cargo && player.cargo.items
      ? (player.cargo.items.cmdty_impulse_charge || 0) : 0;
    extras.push({
      id: 'svc_ordnance', kind: SWARM_SERVICE_OFFER_KIND, service: 'ordnance',
      verb: 'Rack', name: 'Ordnance top-up',
      blurb: 'Impulse charges racked to full for the charge-rack builds.',
      price: ask(SWARM_ORDNANCE_PRICE), category: 'Service', slotLabel: 'Cargo',
      _serviceCharges: held,
    });
    const rack = this.state?.bombs?.rack;
    for (const entry of SWARM_BOMB_OFFERS) {
      const def = BOMB_DEFS[entry.id];
      const fittedIndex = rack?.cells?.findIndex((cell) => cell?.id === entry.id) ?? -1;
      const socketIndex = fittedIndex >= 0 ? fittedIndex : (rack?.sockets || 0) - 1;
      const cell = rack?.cells?.[socketIndex];
      const full = cell?.id === entry.id && cell.count >= def.magazine;
      const rackOwner = this.registry?.get?.('bombs');
      extras.push({
        id: entry.offerId, kind: SWARM_SERVICE_OFFER_KIND, service: 'payload',
        payloadId: entry.id, payloadSocketIndex: socketIndex,
        verb: entry.verb, name: entry.name, blurb: entry.blurb,
        price: ask(swarmTierPrice(entry.tier)), category: 'Service',
        slotLabel: cell && cell.id !== entry.id
          ? `Bomb bay ${socketIndex + 1} · replaces ${BOMB_DEFS[cell.id]?.name || cell.id}`
          : `Bomb bay ${socketIndex + 1} · full magazine`,
        _payloadBlocked: socketIndex < 0 || !rackOwner?.grantSwarmPayloadMagazine
          ? 'No bomb rack available' : full ? 'Magazine already full' : null,
      });
    }
    // SWARM-07 B7 (row 270) — the room-control legendaries ride the service counter, gated on
    // cleared waves like every other armory row. They are not fittings: no defId, no slotIndex,
    // no demo. Ownership is derived afresh from the run's own modifier ledger on every refresh —
    // a bought row stays on the shelf, marked, because the shelf is the receipt.
    const ownedLegendaries = new Set(ownedSwarmLegendaryIds(run));
    const clearedWave = Number.isInteger(run.wave) ? run.wave : 0;
    for (const entry of SWARM_ROOM_LEGENDARIES) {
      if (clearedWave < entry.fromWave) continue;
      extras.push({
        id: entry.offerId, kind: SWARM_SERVICE_OFFER_KIND, service: 'legendary',
        legendaryId: entry.id,
        verb: entry.verb, name: entry.name,
        blurb: entry.blurb,
        price: ask(entry.price), category: entry.category, slotLabel: entry.slotLabel,
        _legendaryOwned: ownedLegendaries.has(entry.id),
      });
    }
    // SEED-SW-01..07 — the call-in charges ride the same service counter as spent stock: the row
    // shows the held count, a restock appends a run record, and firing spends one. The cap keeps
    // a charge a rack, not a vault.
    for (const entry of SWARM_CALLIN_CATALOG) {
      if (clearedWave < entry.fromWave) continue;
      const held = swarmCallinCount(run, entry.id);
      if (held >= SWARM_CALLIN_MAX_PER_TYPE) continue;
      extras.push({
        id: entry.offerId, kind: SWARM_SERVICE_OFFER_KIND, service: 'callin',
        callinId: entry.id,
        verb: entry.verb, name: entry.name,
        blurb: entry.blurb,
        price: ask(entry.price), category: entry.category, slotLabel: entry.slotLabel,
        _callinHeld: held,
      });
    }
    // SEED-SW-14 — the stacking passive: the same spent-stock rack, capped smaller, the row
    // showing the held stack. Copies ride the run's ledger, never the Hangar profile.
    for (const entry of SWARM_PASSIVE_CATALOG) {
      if (clearedWave < entry.fromWave) continue;
      const held = swarmPassiveCount(run, entry.id);
      if (held >= SWARM_PASSIVE_STACK_MAX) continue;
      extras.push({
        id: entry.offerId, kind: SWARM_SERVICE_OFFER_KIND, service: 'passive',
        passiveId: entry.id,
        verb: entry.verb, name: entry.name,
        blurb: entry.blurb,
        price: ask(entry.price), category: 'Service', slotLabel: `Passive · stack ${held}/${SWARM_PASSIVE_STACK_MAX}`,
        _passiveHeld: held,
      });
    }
    // SEED-SW-13 — one next-level row per gun that is actually bolted on. RETIRED from sale
    // (04_SWARM.md §5, release list 2026-11-19): +12 % fire rate per level was stat soup that
    // erased each gun's damage-or-kick trade. No row is offered; a level already on an old run
    // still applies through ships.js so a resumed run does not change under the player.
    const fittedIds = SWARM_WEAPON_LEVELS_ON_SALE && Array.isArray(loadout && loadout.fittings) ? loadout.fittings : [];
    const seenGuns = new Set();
    for (const defId of fittedIds) {
      if (typeof defId !== 'string' || defId.length === 0 || seenGuns.has(defId)) continue;
      const def = WEAPONS.find((row) => row && row.id === defId);
      if (!def || def.slotType !== 'weapon') continue;
      seenGuns.add(defId);
      const heldLevel = weaponLevelOf(run && run.modifiers, defId);
      if (heldLevel >= SWARM_WEAPON_LEVEL_MAX) continue;
      const nextLevel = heldLevel + 1;
      const basePrice = swarmWeaponLevelPrice(nextLevel);
      if (basePrice == null) continue;
      extras.push({
        id: `svc_wpn_level_${defId}_${nextLevel}`,
        kind: SWARM_SERVICE_OFFER_KIND,
        service: 'weapon_level',
        defId,
        weaponLevel: nextLevel,
        verb: 'Cadence',
        name: `${def.name} · Level ${nextLevel}`,
        blurb: 'The mount cycles faster. Less time between shots, and the gun stays the gun.',
        price: ask(basePrice),
        category: 'Service',
        slotLabel: `Fitted gun · level ${heldLevel}/${SWARM_WEAPON_LEVEL_MAX}`,
        _weaponLevelHeld: heldLevel,
      });
    }
    // SEED-SW-34 — the mystery box's sealed card rides the service counter for the armory the
    // node was picked in. The wave key keeps the crate from trailing the stage: a later armory
    // stocks only its own rows. The pull itself stays sealed until the wallet answers.
    const mystery = this._circuitMystery
      && this._circuitMystery.wave === this._wave
      && Number.isInteger(this._circuitMystery.stage)
      ? this._circuitMystery
      : null;
    if (mystery) {
      extras.push({
        id: 'svc_mystery_box', kind: SWARM_SERVICE_OFFER_KIND, service: 'mystery',
        verb: 'Unbox', name: 'Mystery box',
        blurb: 'A sealed crate. One fitting the hull can mount — no peeking.',
        price: ask(CIRCUIT_MYSTERY.cost), category: 'Service', slotLabel: 'Sealed crate',
        _mysteryStage: mystery.stage,
        _mysteryEmpty: !circuitMysteryOffer(this.state, run.seed, mystery.stage),
      });
    }
    // The mid-run pact — the counter's one row that is a wager, not stock. Signing costs no
    // credits (the wallet is never asked; the purse flows the other way), so the row's live
    // question is whether the run is already bound: a launch challenge, a trial, or this same
    // signature. The compiled contract answers it — the same read the cradle shelf makes below.
    const challenge = compileChallenge(run.seed, run.arenaMutators, run.ruleset);
    extras.push({
      id: SWARM_PACT_ONE_HULL.offerId, kind: SWARM_SERVICE_OFFER_KIND, service: SWARM_PACT_ONE_HULL.service,
      mutatorId: SWARM_PACT_ONE_HULL.mutatorId, purse: SWARM_PACT_ONE_HULL.purse,
      verb: SWARM_PACT_ONE_HULL.verb, name: SWARM_PACT_ONE_HULL.name,
      blurb: SWARM_PACT_ONE_HULL.blurb,
      price: 0, category: SWARM_PACT_ONE_HULL.category, slotLabel: SWARM_PACT_ONE_HULL.slotLabel,
      _pactBound: challenge.hullLocked === true,
    });
    const cargoUsed = player && player.cargo && Number.isFinite(player.cargo.usedVolume)
      ? player.cargo.usedVolume : 0;
    const ownedList = player && Array.isArray(player.ownedShips) ? player.ownedShips : [];
    // The door gives the hull away free; the opening armory fits it, not re-sells it. At
    // wave 0 only the flown hull rides the shelf (as the cradle row) — foreign hulls go on sale
    // once the run has begun, and the campaign-starter artifact is not a day-one switch.
    const opening = (this._wave || 0) <= 0;
    const flyingId = loadout && loadout.hullId;
    // One Hull: the cradle is not on this run's shelf — the launch hull is the hull you fly
    // out, so the armory never lists another one. This shelf is the only mid-run swap path.
    const shelfShips = challenge.hullLocked === true
      ? []
      : SHIPS;
    for (const ship of shelfShips) {
      if (!ship || typeof ship.id !== 'string') continue;
      if (opening && ship.id !== flyingId) continue;
      const ownedIndex = ownedList.findIndex((entry) => entry && entry.defId === ship.id);
      const owned = ownedIndex >= 0 ? ownedList[ownedIndex] : null;
      // The door refuses an unearned crossover hull (the Saucer) as a pick; the shelf refuses
      // it as a sale the same way — visible as the goal, never buyable. Same ledger, same law.
      const earnId = typeof ship.swarmEarned === 'string' && ship.swarmEarned ? ship.swarmEarned : null;
      const locked = !!earnId && !owned && !swarmCrossoverEarned(earnId);
      const earnRow = earnId ? SWARM_CROSSOVER_CATALOG.find((row) => row.id === earnId) : null;
      // setActiveShip refuses the swap when the run's hold is heavier than the new hull takes —
      // the row must say so up front, because the charge is real by the time the cradle would.
      // An owned hull is judged against ITS OWN capacity (the fittings it actually carries).
      const cargoCap = getDerivedStats(ship.id, owned && Array.isArray(owned.fittings)
        ? owned.fittings : [], player).cargoCap || 0;
      extras.push({
        id: `hull_${ship.id}`, kind: SWARM_HULL_OFFER_KIND, defId: ship.id,
        verb: owned ? 'Switch ship' : 'Buy ship', name: ship.name,
        blurb: ship.id === SAUCER_ID ? SAUCER_BRIEF : owned
          ? `On your manifest · ${ship.role} · ${buildSlotList(ship).length} hardpoints`
          : `${ship.role} hull · tier ${ship.tier} · ${buildSlotList(ship).length} hardpoints`,
        price: owned ? 0 : ask(swarmHullPrice(ship)), category: 'Ships',
        // A bought hull arrives BARE — the kit stays bolted to the hull being left, and comes
        // back with it on a switch. The row says so; a silent bare hull reads as stolen guns.
        slotLabel: owned
          ? 'Ship cradle — free switch, each hull keeps its own kit'
          : 'Ship cradle — arrives bare, this hull keeps its kit',
        _flying: ship.id === (loadout && loadout.hullId),
        _cargoBlocked: cargoUsed > cargoCap,
        _ownedIndex: ownedIndex >= 0 ? ownedIndex : null,
        _locked: locked,
        _earnText: locked
          ? (earnRow && earnRow.blurb ? `${ship.name} is earned — ${earnRow.blurb}` : `${ship.name} is earned, not bought.`)
          : null,
      });
    }
    return extras;
  },

  _playerEntity() {
    const state = this.state;
    if (!state || state.playerId == null || !state.entities) return null;
    return typeof state.entities.get === 'function' ? state.entities.get(state.playerId) : null;
  },

  /**
   * The named synthesis, after the wallet has already said yes.
   *
   * Order is the whole contract, because the charge is real by the time this runs:
   *   1. Unfit the consumed parts that are mounted — every failure aborts BEFORE anything is
   *      consumed, with unfitted parts simply waiting in the run inventory;
   *   2. the parts are removed from the run (conversion — they do not come back as spares);
   *   3. the evolved item fits where the offer said it would;
   *   4. on any post-consumption failure the parts are re-granted to the inventory and the wallet
   *      is refunded — a refused fit can never eat both the money and the build.
   */
  _resolveEvolutionPurchase(pending) {
    const ships = this._ships();
    const player = this.state && this.state.player;
    const inventory = (player && player.moduleInventory) || [];
    const refund = (text) => {
      for (const defId of pending.consumes) ships.grantModule({ defId, reason: 'crucible:evolutionRefund' });
      this._emit('run:awardRequested', { credits: pending.price, reason: 'crucible:purchaseRefund' });
      this._notice = text;
    };
    if (!ships || !player || !Array.isArray(inventory)) {
      refund('The synthesis could not run. Your parts and credits are safe.');
      return;
    }
    const fittings = this._activeLoadout().fittings;
    const mounted = pending.consumes
      .map((defId) => ({ defId, slotIndex: fittings.indexOf(defId) }))
      .filter((entry) => entry.slotIndex >= 0);
    for (const { slotIndex } of mounted) {
      if (!ships.unfitModule({ slotIndex })) {
        refund(`A part would not come off. ${pending.price} cr refunded — nothing was consumed.`);
        return;
      }
    }
    for (const defId of pending.consumes) {
      const index = inventory.findIndex((item) => item && item.defId === defId);
      if (index < 0) {
        refund('A synthesis part went missing mid-conversion. The run has been made whole.');
        return;
      }
      inventory.splice(index, 1);
    }
    const fitted = !!ships.fitModule({ slotIndex: pending.slotIndex, defId: pending.defId });
    if (!fitted) {
      refund(`${pending.name} could not be fitted. Parts returned and ${pending.price} cr refunded.`);
      return;
    }
    this._purchased.add(pending.id);
    const consumedNames = pending.consumes
      .map((defId) => (MODULE_DEF_BY_ID.get(defId) || {}).name || defId)
      .join(' + ');
    this._notice = `${pending.name} synthesized — ${consumedNames} consumed. Buy again or launch the next round.`;
    this._noteModifier({
      kind: 'evolution', offerId: pending.id, verb: pending.verb, defId: pending.defId,
      slotIndex: pending.slotIndex, replaced: null, consumes: pending.consumes.slice(),
      wave: this._wave,
    }, {
      wave: this._wave, offered: (this._offers || []).map((o) => o.id), picked: pending.id,
    });
    this._emit('run:shopPurchased', { wave: this._wave, offerId: pending.id, price: pending.price });
  },

  /**
   * The hull row, after the wallet has said yes: a real hull grant through the ships owner,
   * set active so the armory's next refresh re-shelves every card against the new hardpoints.
   * The fittings a hull swap cannot carry stay in the run's hold — never lost, only unmounted.
   */
  _resolveHullPurchase(pending) {
    const ships = this._ships();
    const player = this.state && this.state.player;
    const refund = (text) => {
      this._emit('run:awardRequested', { credits: pending.price, reason: 'crucible:purchaseRefund' });
      this._notice = text;
    };
    if (!ships || typeof ships.buyShip !== 'function'
      || !player || !Array.isArray(player.ownedShips)) {
      refund(`The cradle could not answer. ${pending.price} cr refunded.`);
      return;
    }
    const ownedBefore = player.ownedShips.length;
    if (!ships.buyShip({ defId: pending.defId, setActive: true, grant: true })) {
      refund(`${pending.name} would not leave the cradle. ${pending.price} cr refunded.`);
      return;
    }
    const granted = player.ownedShips[player.ownedShips.length - 1];
    if (player.ownedShips[player.activeShipIndex] !== granted) {
      // buyShip grants the hull even when the cradle refuses the switch (a hold heavier than the
      // new hull takes). The armory has no surface for "owned but not flyable" — the grant comes
      // back off the manifest and the wallet is made whole.
      if (player.ownedShips.length > ownedBefore
        && granted && granted.defId === pending.defId) player.ownedShips.pop();
      refund(`Your cargo would overflow its hold. ${pending.price} cr refunded.`);
      return;
    }
    // Trials are receipts for the hull you are leaving — retire every unpaid copy now that the
    // swap has landed. Closing the ledger without stripping them would leave free parts bolted
    // to a hull that stays owned. A refused swap keeps its demos.
    this._retireAllTrials();
    this._purchased.add(pending.id);
    this._notice = pending.defId === SAUCER_ID
      ? `Saucer ready. ${SAUCER_BRIEF} Previous ship kept; switch back free.`
      : `${pending.name} is now active for this run. Your previous ship keeps its equipment; switching back is free.`;
    this._emit('run:modifierRecordRequested', {
      record: { kind: 'hull', offerId: pending.id, defId: pending.defId, wave: Math.max(1, this._wave) },
      draft: { wave: this._wave, offered: (this._offers || []).map((o) => o.id), picked: pending.id },
      wave: this._wave,
    });
    this._emit('run:shopPurchased', { wave: this._wave, offerId: pending.id, price: pending.price });
  },

  /**
   * The manifest row: a free switch back to a hull the run already owns — no grant, no charge.
   * setActiveShip is the one switch authority; its cargo refusal was priced into the row up
   * front, so landing here means the swap takes. Demos retire exactly as a bought swap does —
   * they were receipts for the hull being left.
   */
  _switchToOwnedHull(offer) {
    const ships = this._ships();
    const player = this.state && this.state.player;
    const owned = player && Array.isArray(player.ownedShips)
      ? player.ownedShips[offer._ownedIndex] : null;
    if (!ships || typeof ships.setActiveShip !== 'function'
      || !owned || owned.defId !== offer.defId) {
      this._notice = 'That hull is no longer on your manifest.';
      return false;
    }
    if (!ships.setActiveShip(offer._ownedIndex)
      || player.ownedShips[player.activeShipIndex] !== owned) {
      this._notice = 'Your cargo would overflow its hold.';
      return false;
    }
    this._retireAllTrials();
    this._notice = `${offer.name} active — no charge. This ship keeps its own equipment.`
      + (offer.defId === SAUCER_ID ? ` ${SAUCER_BRIEF}` : '');
    this._emit('run:modifierRecordRequested', {
      record: { kind: 'hull', offerId: offer.id, defId: offer.defId, wave: Math.max(1, this._wave) },
      draft: { wave: this._wave, offered: (this._offers || []).map((o) => o.id), picked: offer.id },
      wave: this._wave,
    });
    this._emit('run:shopPurchased', { wave: this._wave, offerId: offer.id, price: 0 });
    return true;
  },

  /**
   * Sign the mid-run pact. The signature is the price — the wallet is never charged — so the
   * whole transaction is: re-judge the live contract, fold the mutator into `run.arenaMutators`
   * (the same write a launch challenge or a Threat wager makes), then pay the authored purse
   * through the wallet's own award receipt. Every consumer — this shelf's cradle rows, the
   * re-roll bench, the next draft gate — reads the bound list live through compileChallenge,
   * so the handicap binds on this refresh and stays bound for the run.
   */
  _acceptPact(offer) {
    const run = liveSurvivalRun(this.state);
    if (!run || run.phase !== 'draft' || this._resolved) {
      this._notice = 'The counter is closed.';
      return false;
    }
    const mutatorId = typeof offer.mutatorId === 'string' ? offer.mutatorId : null;
    const purse = Number.isInteger(offer.purse) && offer.purse > 0 ? offer.purse : 0;
    if (!mutatorId || purse <= 0) {
      this._notice = 'That pact is not on the counter.';
      return false;
    }
    // The signature is judged against the live contract, not the dealt card — a run already
    // bound (a launch challenge, a trial, or this same signature) cannot sign twice.
    if (compileChallenge(run.seed, run.arenaMutators, run.ruleset).hullLocked === true) {
      this._notice = 'The cradle is already closed — the pact is signed.';
      return false;
    }
    if (!this._preparationCurrent(this._preparationPending)) return false;
    run.arenaMutators = normalizeMutators([
      ...(Array.isArray(run.arenaMutators) ? run.arenaMutators : []),
      mutatorId,
    ]);
    // The signature's provenance rides the wager seam the Threat picks use — a pact bound
    // mid-run is the run's own handicap, not its launch contract. The records row reads this
    // stamp so a signed flight can never fingerprint as a launch `one_hull` challenge.
    if (!run.telemetry || typeof run.telemetry !== 'object') run.telemetry = {};
    if (!Array.isArray(run.telemetry.pacts)) run.telemetry.pacts = [];
    run.telemetry.pacts.push({ mutatorId, wave: Math.max(1, this._wave) });
    // The award's own clone commits the bound list and the purse on the same receipt — the
    // contract and the payment can never land on different runs.
    this._emit('run:awardRequested', { credits: purse, reason: 'crucible:pact' });
    this._purchased.add(offer.id);
    this._notice = `${offer.name} signed — ${purse} cr on the counter. The cradle stays closed.`;
    // Re-deal nothing: the dealt shelf keeps its rows minus what the bound contract strikes —
    // the cradle dies on this refresh, not on next visit's stock.
    const live = liveSurvivalRun(this.state) || run;
    const bound = compileChallenge(live.seed, live.arenaMutators, live.ruleset);
    this._offers = filterDraftOffers(
      (this._offers || []).filter((row) => row.kind !== SWARM_HULL_OFFER_KIND || !bound.hullLocked),
      bound,
    );
    this._emit('run:modifierRecordRequested', {
      record: {
        kind: 'pact', offerId: offer.id, mutatorId, purse,
        wave: Math.max(1, this._wave),
      },
      draft: {
        wave: this._wave, offered: (this._offers || []).map((o) => o.id), picked: offer.id,
      },
      wave: this._wave,
    });
    this._emit('run:shopPurchased', { wave: this._wave, offerId: offer.id, price: 0 });
    this._refreshOffers(liveSurvivalRun(this.state) || live);
    return true;
  },

  /**
   * The service counter: counter work, not a fitting. Weld restores the ENTITY's own numbers the
   * same way swarmSupply's repair cell does (there is no healing kernel; the clamp is the whole
   * contract), then reports the yard receipt on the shipped service channel so the living-hull
   * ledger patches the scars. Ordnance adds what the rack is missing, nothing more.
   */
  _resolveServicePurchase(pending) {
    const entity = this._playerEntity();
    const refund = (text) => {
      this._emit('run:awardRequested', { credits: pending.price, reason: 'crucible:purchaseRefund' });
      this._notice = text;
    };
    if (pending.service === 'weld') {
      if (!entity) {
        refund(`No hull in the cradle. ${pending.price} cr refunded.`);
        return;
      }
      const hullMax = Number.isFinite(entity.hullMax) ? entity.hullMax : 0;
      const armorMax = Number.isFinite(entity.armorMax) ? entity.armorMax : 0;
      const restoredHull = Math.max(0, hullMax - (Number(entity.hull) || 0));
      const restoredArmor = Math.max(0, armorMax - (Number(entity.armorHp) || 0));
      if (restoredHull <= 0 && restoredArmor <= 0) {
        refund(`The hull is already sound. ${pending.price} cr refunded.`);
        return;
      }
      entity.hull = hullMax;
      entity.armorHp = armorMax;
      this._emit('service:completed', { type: 'repair', restoredHull, restoredArmor });
      this._purchased.add(pending.id);
      this._notice = 'Welded to full — the scars read as patched, not new.';
      this._emit('run:shopPurchased', { wave: this._wave, offerId: pending.id, price: pending.price });
      return;
    }
    if (pending.service === 'hull_patch') {
      // The metered mend: the heal lands on the entity's own numbers under the same hullMax
      // clamp the weld and swarmSupply's cell use (no healing kernel — the clamp is the
      // contract). The quote is re-read live so a hull topped up since the card priced pays
      // for the scar as it stands, and a sound hull refunds rather than selling nothing.
      if (!entity) {
        refund(`No hull in the cradle. ${pending.price} cr refunded.`);
        return;
      }
      const hullMax = Number.isFinite(entity.hullMax) ? entity.hullMax : 0;
      const quote = swarmHullPatchQuote(entity.hull, hullMax);
      if (quote.restored <= 0) {
        refund(`The hull is already sound. ${pending.price} cr refunded.`);
        return;
      }
      const before = Number.isFinite(entity.hull) ? entity.hull : 0;
      entity.hull = Math.min(hullMax, before + quote.restored);
      const restoredHull = Math.max(0, Math.round(entity.hull - before));
      this._emit('service:completed', { type: 'repair', restoredHull, restoredArmor: 0 });
      this._purchased.add(pending.id);
      this._notice = `Patched +${restoredHull} hull. The weld can still take it the rest of the way.`;
      this._emit('run:shopPurchased', { wave: this._wave, offerId: pending.id, price: pending.price });
      return;
    }
    if (pending.service === 'ordnance') {
      const player = this.state && this.state.player;
      const held = player && player.cargo && player.cargo.items
        ? (player.cargo.items.cmdty_impulse_charge || 0) : 0;
      const missing = SWARM_ORDNANCE_RACK_MAX - held;
      if (missing <= 0) {
        refund(`The rack is already full. ${pending.price} cr refunded.`);
        return;
      }
      const added = addCargo(this.state, 'cmdty_impulse_charge', missing) || 0;
      if (added <= 0) {
        refund(`The rack would not take the charges. ${pending.price} cr refunded.`);
        return;
      }
      this._purchased.add(pending.id);
      this._notice = `${counted(added, 'impulse charge', 'impulse charges')} racked.`;
      this._emit('run:shopPurchased', { wave: this._wave, offerId: pending.id, price: pending.price });
      return;
    }
    if (pending.service === 'payload') {
      const run = liveSurvivalRun(this.state);
      const entry = SWARM_BOMB_OFFERS.find((row) => row.offerId === pending.id
        && row.id === pending.payloadId);
      const rackOwner = this.registry?.get?.('bombs');
      if (!run || run.phase !== 'draft' || !isSwarmRuleset(run.ruleset) || !entry
        || !rackOwner?.grantSwarmPayloadMagazine?.({
          socketIndex: pending.payloadSocketIndex, payloadId: entry.id,
        })) {
        refund(`That payload could not be loaded. ${pending.price} cr refunded.`);
        return;
      }
      this._purchased.add(pending.id);
      this._notice = `${entry.name} loaded — a full magazine is ready.`;
      this._emit('run:shopPurchased', { wave: this._wave, offerId: pending.id, price: pending.price });
      return;
    }
    if (pending.service === 'legendary') {
      // Room legendaries are run records, not cargo and not fittings: the wallet has already
      // taken the credits, so the only work left is the ledger row the rest of the run reads.
      // Every refusal refunds — the record is the purchase, and a purchase that cannot be
      // recorded cannot have happened.
      const run = liveSurvivalRun(this.state);
      const entry = swarmLegendaryById(pending.legendaryId);
      if (!run || run.phase !== 'draft' || !entry || entry.offerId !== pending.id) {
        refund(`That room upgrade is no longer on the shelf. ${pending.price} cr refunded.`);
        return;
      }
      if (ownedSwarmLegendaryIds(run).includes(entry.id)) {
        refund(`${entry.name} is already yours this run. ${pending.price} cr refunded.`);
        return;
      }
      this._purchased.add(pending.id);
      this._emit('run:modifierRecordRequested', {
        record: {
          kind: SWARM_LEGENDARY_RECORD_KIND, offerId: pending.id,
          legendaryId: entry.id, name: entry.name,
          wave: Math.max(1, this._wave),
        },
        draft: {
          wave: this._wave, offered: (this._offers || []).map((o) => o.id), picked: pending.id,
        },
        wave: this._wave,
      });
      // The wallet answers synchronously and so does the ledger: by here the run either holds
      // the record or it never will. A purchase the ledger would not keep is a failed purchase,
      // so the credits go back rather than buying silence.
      const committed = liveSurvivalRun(this.state);
      if (!committed || !ownedSwarmLegendaryIds(committed).includes(entry.id)) {
        this._purchased.delete(pending.id);
        refund(`${entry.name} would not stay on the manifest. ${pending.price} cr refunded.`);
        return;
      }
      this._notice = `${entry.name} fitted to the room — it holds until the run does not.`;
      this._emit('run:shopPurchased', { wave: this._wave, offerId: pending.id, price: pending.price });
      return;
    }
    if (pending.service === 'callin') {
      // SEED-SW-01..07 — a charge is stock: the wallet has taken the credits, so the only work
      // is one more count on the run's own ledger. Every refusal refunds.
      const run = liveSurvivalRun(this.state);
      const entry = swarmCallinById(pending.callinId);
      if (!run || run.phase !== 'draft' || !entry || entry.offerId !== pending.id) {
        refund(`That charge is no longer on the shelf. ${pending.price} cr refunded.`);
        return;
      }
      if (swarmCallinCount(run, entry.id) >= SWARM_CALLIN_MAX_PER_TYPE) {
        refund(`The ${entry.name} rack is full. ${pending.price} cr refunded.`);
        return;
      }
      this._purchased.add(pending.id);
      this._emit('run:modifierRecordRequested', {
        record: {
          kind: SWARM_CALLIN_RECORD_KIND, offerId: pending.id,
          callinId: entry.id, name: entry.name, count: 1,
          wave: Math.max(1, this._wave),
        },
        draft: {
          wave: this._wave, offered: (this._offers || []).map((o) => o.id), picked: pending.id,
        },
        wave: this._wave,
      });
      const committed = liveSurvivalRun(this.state);
      if (!committed || swarmCallinCount(committed, entry.id) <= pending._callinHeld) {
        this._purchased.delete(pending.id);
        refund(`The ${entry.name} would not stay on the manifest. ${pending.price} cr refunded.`);
        return;
      }
      this._notice = `${entry.name} racked (${swarmCallinCount(committed, entry.id)} held).`;
      this._emit('run:shopPurchased', { wave: this._wave, offerId: pending.id, price: pending.price });
      return;
    }
    if (pending.service === 'passive') {
      // SEED-SW-14 — one more copy on the run's ledger; the effect host reads the count.
      const run = liveSurvivalRun(this.state);
      const entry = swarmPassiveById(pending.passiveId);
      if (!run || run.phase !== 'draft' || !entry || entry.offerId !== pending.id) {
        refund(`That passive is no longer on the shelf. ${pending.price} cr refunded.`);
        return;
      }
      if (swarmPassiveCount(run, entry.id) >= SWARM_PASSIVE_STACK_MAX) {
        refund(`${entry.name} is fully stacked. ${pending.price} cr refunded.`);
        return;
      }
      this._purchased.add(pending.id);
      this._emit('run:modifierRecordRequested', {
        record: {
          kind: SWARM_PASSIVE_RECORD_KIND, offerId: pending.id,
          passiveId: entry.id, name: entry.name, count: 1,
          wave: Math.max(1, this._wave),
        },
        draft: {
          wave: this._wave, offered: (this._offers || []).map((o) => o.id), picked: pending.id,
        },
        wave: this._wave,
      });
      const committed = liveSurvivalRun(this.state);
      if (!committed || swarmPassiveCount(committed, entry.id) <= pending._passiveHeld) {
        this._purchased.delete(pending.id);
        refund(`The ${entry.name} would not stay on the manifest. ${pending.price} cr refunded.`);
        return;
      }
      this._notice = `${entry.name} stacked (${swarmPassiveCount(committed, entry.id)}/${SWARM_PASSIVE_STACK_MAX}).`;
      this._emit('run:shopPurchased', { wave: this._wave, offerId: pending.id, price: pending.price });
      return;
    }
    if (pending.service === 'weapon_level') {
      // SEED-SW-13 — the wallet has taken the credits. The receipt is the next level of a
      // gun that is fitted right now. A level that does not stick is refunded, and the
      // faster cycle is written onto the gun the weapons system already fires.
      const run = liveSurvivalRun(this.state);
      const defId = typeof pending.defId === 'string' ? pending.defId : '';
      const nextLevel = pending.weaponLevel;
      const heldLevel = weaponLevelOf(run && run.modifiers, defId);
      const fitted = this._activeLoadout().fittings.includes(defId);
      if (!run || run.phase !== 'draft' || !fitted || !Number.isInteger(nextLevel)
        || nextLevel !== heldLevel + 1 || nextLevel > SWARM_WEAPON_LEVEL_MAX) {
        refund(`That weapon level is no longer on the shelf. ${pending.price} cr refunded.`);
        return;
      }
      this._purchased.add(pending.id);
      this._emit('run:modifierRecordRequested', {
        record: {
          kind: SWARM_WEAPON_LEVEL_KIND, offerId: pending.id, defId,
          verb: 'Cadence', level: nextLevel, name: pending.name,
          wave: Math.max(1, this._wave),
        },
        draft: {
          wave: this._wave, offered: (this._offers || []).map((o) => o.id), picked: pending.id,
        },
        wave: this._wave,
      });
      const committed = liveSurvivalRun(this.state);
      if (!committed || weaponLevelOf(committed.modifiers, defId) !== nextLevel) {
        this._purchased.delete(pending.id);
        refund(`The weapon level would not stay on the manifest. ${pending.price} cr refunded.`);
        return;
      }
      this._reapplyWeaponLevels();
      this._notice = `${pending.name} — the gun cycles faster.`;
      this._emit('run:shopPurchased', { wave: this._wave, offerId: pending.id, price: pending.price });
      return;
    }
    if (pending.service === 'mystery') {
      // SEED-SW-34 — the box pays out after the wallet: one pull, seeded by run seed + stage,
      // over the fittings the hull can legally mount right now. Delivery is the same
      // grant-then-fit the shelf uses, so a pull that would not mount refunds in full —
      // no charge without delivery.
      const run = liveSurvivalRun(this.state);
      const stage = Number.isInteger(pending._mysteryStage) ? pending._mysteryStage : null;
      const offer = run && stage != null ? circuitMysteryOffer(this.state, run.seed, stage) : null;
      if (!offer) {
        refund(`The box had nothing this hull could mount. ${pending.price} cr refunded.`);
        return;
      }
      const applied = this._applyCircuitSalvage(offer);
      if (!applied.ok) {
        refund(`${offer.name} would not mount. ${pending.price} cr refunded.`);
        return;
      }
      this._purchased.add(pending.id);
      this._notice = `Unboxed — ${offer.name} bolted on.`;
      this._noteModifier({
        kind: 'weapon', offerId: pending.id, verb: 'Unbox', defId: offer.defId,
        slotIndex: offer.slotIndex, replaced: null, wave: this._wave,
      }, {
        wave: this._wave, offered: (this._offers || []).map((o) => o.id), picked: pending.id,
      });
      this._emit('run:shopPurchased', { wave: this._wave, offerId: pending.id, price: pending.price });
      return;
    }
    refund(`The counter does not know that service. ${pending.price} cr refunded.`);
  },

  /**
   * The demo: a fitting you fly for one round without paying for it. Fits free through the same
   * ships owner the purchases use — if it would refuse the real fit it refuses the demo — then
   * comes off when the next armory opens, unless you bought it. Only fittings can be demoed:
   * a hull you fly is a hull you own, and a weld you use is used.
   */
  _demoFit(offerId) {
    const run = liveSurvivalRun(this.state);
    if (!run || run.phase !== 'draft' || this._resolved) return false;
    const offer = this.currentOffers().find(entry => entry.id === offerId);
    if (!offer || !Number.isInteger(offer.slotIndex) || typeof offer.defId !== 'string') {
      this._notice = 'That is not a part you can fly on trial.';
      return false;
    }
    const ships = this._ships();
    if (!ships || typeof ships.fitModule !== 'function') {
      this._notice = 'Fitting is unavailable.';
      return false;
    }
    if (this._trials.get(offer.slotIndex)?.defId === offer.defId) {
      this._notice = `${offer.name} is already on trial.`;
      return false;
    }
    const blocker = ships.moduleFitBlocker?.({ slotIndex: offer.slotIndex, def: MODULE_DEF_BY_ID.get(offer.defId) });
    if (blocker) {
      this._notice = blocker.text || 'That item no longer fits.';
      return false;
    }
    // One trial at a time: a fresh demo retires EVERY standing trial BEFORE the new fit lands —
    // the outgoing copies are destroyed in place rather than bumped into the hold as unpaid
    // spares, and a second demo cannot quietly refit the whole ship for free. Checked after the
    // blocker so a refused demo cannot cost the one you already had.
    for (const slotIndex of [...this._trials.keys()]) this._retireTrial(slotIndex);
    if (!ships.fitModule({ slotIndex: offer.slotIndex, defId: offer.defId })) {
      this._notice = `${offer.name} could not be fitted for the trial.`;
      return false;
    }
    this._trials.set(offer.slotIndex, {
      slotIndex: offer.slotIndex,
      shipIndex: this._activeLoadout().shipIndex,
      defId: offer.defId,
    });
    this._notice = `${offer.name} on trial — it comes off at the next armory unless you buy it.`;
    return true;
  },

  /**
   * Retire exactly one trial copy. If its slot still wears the demo, the copy dies in place —
   * never pushed to the hold. If something already displaced it, the demo is the NEWEST matching
   * inventory row by the same synchronous emit order that put it there — so a paid copy of the
   * same def is never the one spliced out.
   */
  _retireTrial(slotIndex) {
    const trial = this._trials instanceof Map ? this._trials.get(slotIndex) : null;
    if (!trial) return;
    this._trials.delete(slotIndex);
    const ships = this._ships();
    const player = this.state && this.state.player;
    const ownedShips = player && Array.isArray(player.ownedShips) ? player.ownedShips : [];
    const owned = ownedShips[trial.shipIndex];
    if (owned && Array.isArray(owned.fittings) && owned.fittings[trial.slotIndex] === trial.defId) {
      owned.fittings[trial.slotIndex] = null;
      if (ships && typeof ships.recomputeIfActive === 'function') {
        ships.recomputeIfActive(trial.shipIndex, owned.fittings);
      }
      return;
    }
    const inventory = Array.isArray(player && player.moduleInventory) ? player.moduleInventory : [];
    for (let i = inventory.length - 1; i >= 0; i--) {
      if (inventory[i] && inventory[i].defId === trial.defId) { inventory.splice(i, 1); break; }
    }
  },

  _retireAllTrials() {
    if (!(this._trials instanceof Map)) return;
    for (const slotIndex of [...this._trials.keys()]) this._retireTrial(slotIndex);
  },

  /**
   * module:equipped/unequipped arrive on the same synchronous breath that pushed the displaced
   * copy into the hold — a trial whose slot no longer wears its defId is over, whichever hand
   * moved it, and the copy to destroy is the newest matching one.
   */
  _retireDisplacedTrials() {
    if (!(this._trials instanceof Map) || this._trials.size === 0) return;
    const player = this.state && this.state.player;
    const ownedShips = player && Array.isArray(player.ownedShips) ? player.ownedShips : [];
    for (const trial of [...this._trials.values()]) {
      const owned = ownedShips[trial.shipIndex];
      if (!owned || !Array.isArray(owned.fittings)
        || owned.fittings[trial.slotIndex] !== trial.defId) {
        this._retireTrial(trial.slotIndex);
      }
    }
  },

  /** The draft pushed under the loading gate re-opens once the real flight handoff settles. */
  _onGameStarted() {
    queueMicrotask(() => {
      const run = liveSurvivalRun(this.state);
      if (run && run.phase === 'draft' && this._offers && !this._resolved) {
        this._openScreen(CRUCIBLE_DRAFT_SCREEN_ID);
      }
    });
  },

  /** Trials end where they began: at the next armory every unpaid copy leaves the run. */
  _clearTrials() {
    this._retireAllTrials();
  },

  /**
   * Refit: fit a spare from the run's own inventory into a hardpoint.
   *
   * Goes to ships.fitModule DIRECTLY, not through the ui:fitModule intent — that intent is gated
   * behind shipworksStationAccess (a real berth with an outfitting service), and an arena has no
   * station. This is the same internal-owner route the Combat Lab setup and crafting rewards take,
   * so the fitting authority, its slot/size/capacity validation and its receipts are unchanged.
   */
  refitFit(request) {
    const run = liveSurvivalRun(this.state);
    if (!run) return this._refuseRefitRequest(request, 'fit', 'The run is no longer available for refitting.');
    if (run.phase !== 'refit' && !(run.ruleset === 'swarm' && run.phase === 'draft')) {
      return this._refuseRefitRequest(request, 'fit', 'Refit is closed. Your loadout is unchanged.');
    }
    const ships = this._ships();
    if (!ships || typeof ships.fitModule !== 'function') {
      return this._refuseRefitRequest(request, 'fit', 'Fitting is unavailable. Your loadout is unchanged.');
    }
    const slotIndex = request && request.slotIndex;
    const instanceId = request && request.instanceId;
    if (!Number.isInteger(slotIndex) || instanceId == null) {
      return this._refuseRefitRequest(request, 'fit', 'Choose a valid hardpoint and spare.');
    }
    // Read the def BEFORE the fit: a successful fit takes the spare out of inventory, and the
    // refusal wording needs its name.
    const def = this._spareDef(instanceId);
    const ok = !!ships.fitModule({ slotIndex, instanceId });
    const reason = ok ? null : this._fitRefusalText(ships, slotIndex, def);
    this._notice = ok ? `Fitted ${fittingName(def?.id) || 'the spare'} to hardpoint ${slotIndex + 1}.` : reason;
    this._emitRefitChanged(request, { wave: run.wave, slotIndex, action: 'fit', ok, reason });
    return ok;
  },

  /** Refit: strip a hardpoint back to the run's inventory, through the same owner. */
  refitStrip(request) {
    const run = liveSurvivalRun(this.state);
    if (!run) return this._refuseRefitRequest(request, 'strip', 'The run is no longer available for refitting.');
    if (run.phase !== 'refit' && !(run.ruleset === 'swarm' && run.phase === 'draft')) {
      return this._refuseRefitRequest(request, 'strip', 'Refit is closed. Your loadout is unchanged.');
    }
    const ships = this._ships();
    if (!ships || typeof ships.unfitModule !== 'function') {
      return this._refuseRefitRequest(request, 'strip', 'Removing fittings is unavailable. Your loadout is unchanged.');
    }
    const slotIndex = request && request.slotIndex;
    if (!Number.isInteger(slotIndex)) return this._refuseRefitRequest(request, 'strip', 'Choose a valid hardpoint.');
    const held = this._activeLoadout().fittings[slotIndex] || null;
    const ok = !!ships.unfitModule({ slotIndex });
    const reason = ok ? null : this._stripRefusalText(slotIndex, held);
    this._notice = ok ? `Moved ${fittingName(held) || 'the fitting'} from hardpoint ${slotIndex + 1} to spares.` : reason;
    this._emitRefitChanged(request, { wave: run.wave, slotIndex, action: 'strip', ok, reason });
    return ok;
  },

  /**
   * SWARM-05 §7.3 — sell a run fitting back to the armory for half its shelf price. A fitted
   * part leaves through ships.takeFittedModuleInstance, a spare through its hold-side twin
   * takeInventoryModuleInstance — the consume paths, never a hand-splice — and the payout is
   * the wallet's own award receipt, never a balance write. Swarm only: the gauntlet has no
   * shop, so nothing there has a price to halve. The def is read BEFORE the take, so a
   * refused sell still has its name — and nothing is consumed before the price is known.
   */
  refitSell(request) {
    const run = liveSurvivalRun(this.state);
    if (!run) return this._refuseRefitRequest(request, 'sell', 'The run is no longer available for selling parts.');
    if (!isSwarmRuleset(run.ruleset)) return this._refuseRefitRequest(request, 'sell', 'Selling parts is only available in Swarm.');
    if (run.phase !== 'refit' && run.phase !== 'draft') {
      return this._refuseRefitRequest(request, 'sell', 'Refit is closed. No part was sold.');
    }
    // The armory the wager struck has no counter either: selling a part back is priced off the
    // shelf and pays the wallet, so a no-draft contract refuses it in every shop phase.
    if (compileChallenge(run.seed, run.arenaMutators, run.ruleset).skipDraft) {
      this._notice = 'The armory is closed — nothing here buys.';
      this._emitRefitChanged(request, {
        wave: run.wave, slotIndex: Number.isInteger(request && request.slotIndex) ? request.slotIndex : null,
        action: 'sell', ok: false, reason: this._notice,
      });
      return false;
    }
    const ships = this._ships();
    if (!ships) return this._refuseRefitRequest(request, 'sell', 'Selling parts is unavailable. No part was sold.');
    const slotIndex = request && request.slotIndex;
    const instanceId = request && request.instanceId;
    const loadout = this._activeLoadout();
    let defId = null;
    let saleInstanceId = null;
    let take = null;
    if (Number.isInteger(slotIndex) && typeof ships.takeFittedModuleInstance === 'function') {
      defId = loadout.fittings[slotIndex] || null;
      saleInstanceId = this.state.player?.ownedShips?.[loadout.shipIndex]?.fittedInstances?.[slotIndex]?.instanceId;
      take = () => ships.takeFittedModuleInstance(loadout.shipIndex, slotIndex);
    } else if (instanceId != null && typeof ships.takeInventoryModuleInstance === 'function') {
      const inventory = this.state && this.state.player && this.state.player.moduleInventory;
      const item = Array.isArray(inventory)
        ? inventory.find((entry) => entry && entry.instanceId === instanceId)
        : null;
      defId = item ? item.defId : null;
      saleInstanceId = item?.instanceId;
      take = () => ships.takeInventoryModuleInstance(instanceId);
    }
    if (saleInstanceId != null && saleInstanceId === this._startingEquipmentInstanceId(run)) {
      return this._refuseRefitRequest(request, 'sell', 'Free starting equipment has no resale value.');
    }
    const refund = defId ? swarmSellPrice(defId) : null;
    if (!defId || !take || refund == null) {
      this._notice = 'Nothing there the armory will buy back.';
      this._emitRefitChanged(request, {
        wave: run.wave, slotIndex: Number.isInteger(slotIndex) ? slotIndex : null,
        action: 'sell', ok: false, reason: this._notice,
      });
      return false;
    }
    const taken = take();
    if (!taken) {
      this._notice = 'That part is no longer in the run.';
      this._emitRefitChanged(request, {
        wave: run.wave, slotIndex: Number.isInteger(slotIndex) ? slotIndex : null,
        action: 'sell', ok: false, reason: this._notice,
      });
      return false;
    }
    // A sold trial is already gone — the consume path does not emit module:unequipped, so the
    // record is retired here. Left standing it would hunt the newest same-defId copy next
    // armory and eat a paid one.
    if (this._trials instanceof Map) {
      for (const [trialSlot, trial] of [...this._trials]) {
        if (trial && trial.defId === defId
          && (Number.isInteger(slotIndex) ? trialSlot === slotIndex : true)) {
          this._trials.delete(trialSlot);
        }
      }
    }
    const credits = Math.max(0, refund);
    if (credits > 0) {
      this._emit('run:awardRequested', { credits, reason: 'swarm:sellBack' });
    }
    this._notice = `Sold ${fittingName(defId) || 'the part'} for ${credits} cr.`;
    this._emitRefitChanged(request, {
      wave: run.wave, slotIndex: Number.isInteger(slotIndex) ? slotIndex : null,
      action: 'sell', ok: true, credits, defId,
    });
    return true;
  },

  _refuseRefitRequest(request, action, reason) {
    // Correlated UI transactions always owe an acknowledgement, even if the run/phase or
    // fitting service disappeared before the queued command arrived. Legacy uncorrelated
    // callers retain their existing early-return behavior.
    if (typeof request?.requestId === 'string') {
      this._notice = reason;
      this._emitRefitChanged(request, {
        wave: Number.isInteger(this.state?.run?.wave) ? this.state.run.wave : 0,
        slotIndex: Number.isInteger(request.slotIndex) ? request.slotIndex : null,
        action, ok: false, reason,
      });
    }
    return false;
  },

  _emitRefitChanged(request, receipt) {
    this._emit('run:refitChanged', {
      ...receipt,
      ...(typeof request?.requestId === 'string' ? { requestId: request.requestId } : {}),
    });
  },

  /**
   * Every hardpoint on the run's hull, with EVERY spare that could legally go in it.
   *
   * The surface used to reach one spare — the newest — so a player who had drafted five weapons
   * could only ever refit the last one. Compatibility is decided here with the same buildSlotList
   * and fits() the fitting authority uses, so the list a player is shown and the list ships will
   * accept are the same list.
   */
  refitRows() {
    const loadout = this._activeLoadout();
    const shipDef = loadout.hullId ? SHIP_DEF_BY_ID.get(loadout.hullId) : null;
    if (!shipDef) return [];
    const slots = buildSlotList(shipDef);
    const player = this.state && this.state.player;
    const inventory = Array.isArray(player && player.moduleInventory) ? player.moduleInventory : [];
    const freeInstanceId = this._startingEquipmentInstanceId(liveSurvivalRun(this.state));
    const fitted = player?.ownedShips?.[loadout.shipIndex]?.fittedInstances;
    return slots.map((slot, slotIndex) => {
      const defId = loadout.fittings[slotIndex] || null;
      const spares = [];
      if (!defId) {
        for (const item of inventory) {
          if (!item || item.instanceId == null) continue;
          const def = MODULE_DEF_BY_ID.get(item.defId);
          if (!def || !fits(slot, def)) continue;
          spares.push({
            instanceId: item.instanceId,
            defId: item.defId,
            name: def.name || prettyDefId(item.defId),
            ...(item.instanceId === freeInstanceId ? { startingEquipment: true } : {}),
          });
        }
      }
      const heldDef = defId ? MODULE_DEF_BY_ID.get(defId) : null;
      const intrinsicDefId = !defId && loadout.hullId === SAUCER_ID && slot.type === 'weapon'
        ? SAUCER_WEAPON_SLOTS[slotIndex] || null : null;
      return {
        slotIndex,
        slotType: slot.type,
        slotSize: slot.size,
        defId,
        name: defId ? ((heldDef && heldDef.name) || prettyDefId(defId)) : null,
        ...(freeInstanceId != null && fitted?.[slotIndex]?.instanceId === freeInstanceId ? { startingEquipment: true } : {}),
        ...(intrinsicDefId ? { intrinsicDefId, intrinsicName: MODULE_DEF_BY_ID.get(intrinsicDefId)?.name } : {}),
        spares,
      };
    });
  },

  _startingEquipmentInstanceId(run) {
    return run?.modifiers?.find(row => row?.startingEquipment === true)?.instanceId ?? null;
  },

  _spareDef(instanceId) {
    const player = this.state && this.state.player;
    const inventory = Array.isArray(player && player.moduleInventory) ? player.moduleInventory : [];
    for (const item of inventory) {
      if (item && item.instanceId === instanceId) return MODULE_DEF_BY_ID.get(item.defId) || null;
    }
    return null;
  },

  /**
   * Why the fitting authority said no, in its own words where it has them. moduleFitBlocker is the
   * same check fitModule ran, so this reports the real reason rather than a guess made out here.
   */
  _fitRefusalText(ships, slotIndex, def) {
    if (!def) return 'That spare is no longer in the run inventory.';
    const blocker = typeof ships.moduleFitBlocker === 'function'
      ? ships.moduleFitBlocker({ slotIndex, def })
      : null;
    if (blocker && blocker.text) return blocker.text;
    return `${def.name || 'That spare'} cannot go in hardpoint ${slotIndex + 1}.`;
  },

  _stripRefusalText(slotIndex, held) {
    if (!held) return `Hardpoint ${slotIndex + 1} is already empty.`;
    return `${prettyDefId(held)} could not come off — the hold has no room for it.`;
  },

  /** Close the refit surface. survivalRun waits on run:refitClosed before the next wave. */
  closeRefit() {
    const run = liveSurvivalRun(this.state);
    if (!run || run.phase !== 'refit') return false;
    this._closeScreen(CRUCIBLE_REFIT_SCREEN_ID);
    this._emit('run:refitClosed', { wave: run.wave });
    return true;
  },

  /**
   * Ask the run to remember one pick. The author builds the note and the author
   * refuses a malformed one. Refusal does not undo a fit that already landed.
   */
  _noteModifier(args, draft) {
    // `run.wave` counts cleared waves, so the OPENING armory sits at 0 — but the record's
    // contract is "the 1-based wave that offered it", and the validator drops wave 0.
    // The shop before wave 1 is wave 1's shop: stamp it so, rather than losing the run's
    // first purchase to an internal counter the player never sees.
    const record = runModifierRecord({ ...args, wave: Math.max(1, args && args.wave) });
    if (!validateRunModifier(record).ok) return false;
    this._emit('run:modifierRecordRequested', { record, draft, wave: record.wave });
    return true;
  },

  _finish(detail) {
    this._resolved = true;
    const resolved = {
      wave: this._wave,
      picked: detail.picked,
      applied: !!detail.applied,
      reason: detail.reason || null,
    };
    // The run already listens. Emit only when a modifier actually landed, so a skip
    // still closes through run:draftResolved and does not look like a second choice.
    if (resolved.applied && resolved.picked != null) {
      this._emit('run:modifierChosen', resolved);
    }
    this._emit('run:draftResolved', resolved);
  },

  /**
   * Bolt the derelict's fitting through the same grant-then-fit the shelf uses.
   * The card is not a shelf offer, so a stale shelf snapshot does not block it.
   */
  _applyCircuitSalvage(offer) {
    if (!offer || typeof offer.defId !== 'string' || !Number.isInteger(offer.slotIndex)) {
      return { ok: false, reason: 'no_offer' };
    }
    const ships = this._ships();
    if (!ships || typeof ships.grantModule !== 'function' || typeof ships.fitModule !== 'function') {
      return { ok: false, reason: 'no_ships_owner' };
    }
    const def = MODULE_DEF_BY_ID.get(offer.defId);
    if (!def) return { ok: false, reason: 'unknown_module' };
    if (typeof ships.moduleFitBlocker === 'function') {
      const blocker = ships.moduleFitBlocker({ slotIndex: offer.slotIndex, def });
      if (blocker) return { ok: false, reason: blocker.reason || 'fit_refused' };
    }
    const player = this.state && this.state.player;
    const inventory = (player && player.moduleInventory) || [];
    const before = new Set(inventory.map((item) => item && item.instanceId));
    if (!ships.grantModule({ defId: offer.defId, reason: 'circuit:derelict' })) {
      return { ok: false, reason: 'grant_refused' };
    }
    let instance = null;
    for (let i = inventory.length - 1; i >= 0; i -= 1) {
      const item = inventory[i];
      if (item && item.defId === offer.defId && !before.has(item.instanceId)) {
        instance = item;
        break;
      }
    }
    if (!instance || instance.instanceId == null) {
      this._dropGranted(inventory, before);
      return { ok: false, reason: 'grant_missing' };
    }
    const fitted = ships.fitModule({ slotIndex: offer.slotIndex, instanceId: instance.instanceId });
    if (!fitted) {
      this._dropGranted(inventory, before);
      return { ok: false, reason: 'fit_refused' };
    }
    return { ok: true, reason: null };
  },

  /**
   * Grant then fit through the ships owner. This is the same route the outfitting UI and the
   * Combat Lab setup take; there is no Survival-only fitting path.
   */
  _applyOffer(offer) {
    const run = liveSurvivalRun(this.state);
    if (isNoOpDuplicateOffer(offer, heldDefIds(this.state), run && run.ruleset)) {
      return { ok: false, reason: 'duplicate' };
    }
    const drawn = this._draftInput && Array.isArray(this._draftInput.fittings) ? this._draftInput.fittings : null;
    const live = this._activeLoadout();
    if (drawn && live && JSON.stringify(drawn) !== JSON.stringify(live.fittings || [])) {
      return { ok: false, reason: 'stale_fit' };
    }
    const ships = this._ships();
    if (!ships || typeof ships.grantModule !== 'function' || typeof ships.fitModule !== 'function') {
      return { ok: false, reason: 'no_ships_owner' };
    }
    const def = MODULE_DEF_BY_ID.get(offer.defId);
    if (def && typeof ships.moduleFitBlocker === 'function') {
      const blocker = ships.moduleFitBlocker({ slotIndex: offer.slotIndex, def });
      if (blocker) return { ok: false, reason: 'fit_refused' };
    }
    const player = this.state && this.state.player;
    const inventory = (player && player.moduleInventory) || [];
    const before = new Set(inventory.map((item) => item && item.instanceId));
    if (!ships.grantModule({ defId: offer.defId, reason: 'crucible:draft' })) {
      return { ok: false, reason: 'grant_refused' };
    }
    let instance = null;
    for (let i = inventory.length - 1; i >= 0; i--) {
      const item = inventory[i];
      if (item && item.defId === offer.defId && !before.has(item.instanceId)) {
        instance = item;
        break;
      }
    }
    if (!instance || instance.instanceId == null) {
      this._dropGranted(inventory, before);
      return { ok: false, reason: 'grant_missing' };
    }
    const fitted = ships.fitModule({ slotIndex: offer.slotIndex, instanceId: instance.instanceId });
    if (!fitted) {
      this._dropGranted(inventory, before);
      return { ok: false, reason: 'fit_refused' };
    }
    return { ok: true, reason: null };
  },

  /** A refused fit must not leave the granted copy behind for a retry to stack. */
  _dropGranted(inventory, before) {
    if (!Array.isArray(inventory)) return;
    for (let i = inventory.length - 1; i >= 0; i--) {
      const item = inventory[i];
      if (item && !before.has(item.instanceId)) inventory.splice(i, 1);
    }
  },

  _ships() {
    return this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('ships')
      : null;
  },

  _activeLoadout() {
    const player = this.state && this.state.player;
    const ships = Array.isArray(player && player.ownedShips) ? player.ownedShips : [];
    const index = Number.isInteger(player && player.activeShipIndex) ? player.activeShipIndex : 0;
    const owned = ships[index] || null;
    return {
      hullId: owned && typeof owned.defId === 'string' ? owned.defId : null,
      fittings: Array.isArray(owned && owned.fittings) ? owned.fittings.slice() : [],
      shipIndex: index,
    };
  },

  _openScreen(id) {
    this._emit('ui:pushScreen', { id });
  },

  _closeScreen(id) {
    this._emit('ui:closeScreen', { id });
  },

  _emit(event, payload) {
    const preparation = this._preparationPending;
    if (preparation && event === 'run:awardRequested' && payload?.reason === 'crucible:purchaseRefund') {
      preparation.refunded = true;
    }
    if (preparation && event === 'run:shopPurchased' && payload?.offerId === preparation.offerId) {
      this._recordPreparation(preparation, 'accepted');
    }
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },
};

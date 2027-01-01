// A01-04/A01-05 — the Foundry floor's buyable pads (arena helios_core, Lane 2).
//
// Two wall-gun pads (Pulse Laser by the south gate, Concussion Cannon in the northeast corner,
// 500 each), THE CRATE (950), which sells a random hull-compatible gun and relocates after
// every third pull to one of three authored spots, never the same spot twice in a row —
// and the A01-05 hardware: THE FORGE behind the furnace on the north wall (5000, once per
// gun per run) and two TAPS mid-floor selling run-long modifiers at stepping prices.
// fh2-floor-lifeline adds THE REPAIR RACK on the exposed outside line: a finite per-round
// stock of paid hull top-ups (never a free/pity heal), sold through the same till.
//
// HOW A PAD WORKS
// ---------------
// A pad is an ordinary `type:'pickup'` entity — physics' contact collection IS the fly-through,
// the radar's pickup mark IS the floor mark, and the pickup visual (lit gem + beacon ring) IS
// the lit pad. Two authored deviations keep a till from behaving like loot:
//
//   * `data.playerCollectOnly` — only the player's hull ever asks for a receipt, so a passing
//     hostile cannot vacuum the till.
//   * The pad accepts NOTHING. On `pickup:collected` this owner stamps `acceptedAmount: 0`, so
//     the acceptance contract treats every crossing as fully refused and the pad survives —
//     the ordinary retry ledger then rate-limits repeat attempts for free.
//
// HOW A BUY WORKS
// ---------------
// The purse is never touched directly. An armed crossing emits `run:spendRequested` — the same intent
// the armory draft uses — and waits for the synchronous `run:spent` receipt before fitting.
// Fitting goes through `ships.fitModule`, the same armory seam as every other module: the gun
// replaces the occupied primary mount that takes it, or fills an empty compatible slot when
// that mount is unavailable or already carries the same gun. On a full rack, a second copy
// replaces the first different compatible gun. A refused fit refunds through `run:awardRequested`.
//
// Short of the price, the pad refuses visibly: `swarm:floorPadRefused` (the label layer flashes
// red over it), the one-line `Need N more` toast, and the ordinary deny cue.
//
// Determinism: the Crate's catalogue pick and its spot choice both draw from `state.rng`, and
// every clock is `state.simTime`. The director is hosted on the survivalArena slot beside the
// freight lane: init() once, arm() from _onWavePlanned, update() every fixed tick, teardown()
// with the room. Crate pulls and the spot cursor are run-scoped — they survive the room's
// per-wave re-arm and reset only when the run ends.

import { liveSwarmRun, luckStream } from '../core/runState.js';
import { makeStream } from '../core/rng.js';
import { clearPickupAcceptanceRetry } from '../core/pickupAcceptance.js';
import { runLifetime } from './runSession.js';
import { makeFloorKineticTurretSpec } from './swarmFortifyBody.js';
import { createSwarmFortifyEffects } from './swarmFortifyEffects.js';
import { activeFoundryHall } from './foundryHallRuntime.js';
import { applySwarmRepair } from './swarmSupply.js';
import { swarmPlacementIsClear } from './swarmSafety.js';
import { buildSlotList, fits } from './ships.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { WEAPONS, WEAPON_BY_ID } from '../data/weapons.js';
import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { foundryLevelOf, foundrySafeRoomAfter } from '../data/foundryStages.js';
import {
  SWARM_FLOOR_PAD_KIND,
  SWARM_FLOOR_INTERACT_REACH,
  SWARM_FLOOR_ARM_S,
  SWARM_FLOOR_WALL_GUN_RISE_S,
  SWARM_FLOOR_ARM_REQUEST,
  swarmFloorPadCanBuy,
  swarmFloorPadQuote,
  SWARM_FLOOR_WALL_GUN_PRICE,
  SWARM_FLOOR_CRATE_PRICE,
  SWARM_FLOOR_CRATE_PULLS_PER_MOVE,
  SWARM_FLOOR_PAD_RADIUS,
  SWARM_FLOOR_CRATE_RADIUS,
  SWARM_FLOOR_FORGE_RADIUS,
  SWARM_FLOOR_PAD_RETRY_S,
  SWARM_FLOOR_REFUSAL_FLASH_S,
  SWARM_FLOOR_CRATE_MOVE_S,
  SWARM_FLOOR_CRATE_LABEL,
  SWARM_FLOOR_REPAIR_PRICE,
  SWARM_FLOOR_REPAIR_PER_ROUND,
  SWARM_FLOOR_REPAIR_RADIUS,
  swarmRepairRackLabel,
  swarmFloorPlanFor,
  swarmPadNocturne,
  swarmPadBody,
  wallGunLabel,
} from '../data/swarmFloor.js';
import {
  SWARM_FORGE_PRICE,
  SWARM_FORGE_RECORD_KIND,
  SWARM_TAP_RECORD_KIND,
  SWARM_TAP_PRICES,
  SWARM_TAP_MAX_PURCHASES,
  swarmTapModById,
  swarmForgeFormName,
  swarmTapLabel,
} from '../data/swarmMods.js';
import {
  swarmHeldWeaponDefId,
  swarmPrimaryWeaponIndex,
  swarmTapAvailable,
  swarmTapCount,
  swarmTapsSoldOut,
} from './playerModifiers.js';

const FLOOR_OWNER = 'survival-floor';
const SPEND_REASON = 'swarm_floor_pad';
const REFUND_REASON = 'swarm_floor:refund';
const CRATE_PAD_ID = 'foundry-crate';
const BUY_CUE = 'sfx_ui_confirm';
const DENY_CUE = 'sfx_ui_error';
const FORGE_CUE = 'sfx_station_machinery';
const LIFT_CUE = 'sfx_dock_clunk';
const SETTLE_CUE = 'sfx_dock_clunk';
const FLOOR_GUN_NAME = 'Kinetic Turret';
// The turret's receipt on the run ledger: a resumed run reads it and raises the gun again.
const WALL_GUN_RECORD_KIND = 'swarm_wall_gun';


function simTimeOf(state) {
  return Number.isFinite(state && state.simTime)
    ? state.simTime
    : Math.max(0, Number(state && state.tick) || 0) / 60;
}

function weaponName(defId) {
  const def = WEAPON_BY_ID.get(defId);
  return (def && def.name) || defId || 'weapon';
}

/**
 * The hosted director. ctx is the system ctx ({ state, bus, helpers, registry }); arm/update/
 * teardown are called from the survivalArena slot.
 */
function padBodyData(kind) {
  const body = swarmPadBody(kind);
  return body ? { packagedPropFile: body.file, packagedPropSlot: body.slot, packagedPropRadius: body.radius } : {};
}

export function createSwarmFloorDirector(ctx) {
  const bus = ctx && ctx.bus;
  const helpers = (ctx && ctx.helpers) || {};
  const registry = (ctx && ctx.registry) || null;
  const state = ctx && ctx.state;

  let armed = null;             // { arenaId, at, wave, seed, spots: {x,z}[] }
  let pads = [];                // { rec, entity, spot:{x,z}, moving:null|{from,to,t0,dur,toSpot} }
  let padsById = new Map();     // entityId -> pad
  let consent = null;           // one approved quote for this pilot and pad life
  let pending = null;           // the purchase a spend receipt is expected to resolve
  let wallGun = null;           // one paid Foundry installation and its exact run lifetime
  let crate = { spotIndex: 0, pulls: 0 };   // run-scoped Crate memory
  let repairRack = { wave: null, left: SWARM_FLOOR_REPAIR_PER_ROUND }; // per-round rack stock
  let tapRng = null;            // the round's own seeded pour stream (never shares state.rng)
  // C01-05 — Everything Must Go's multiplier. The floor stays the single writer of
  // its own prices: the twist asks, this director re-prices every pad it owns.
  let priceFactor = 1;
  let unsubs = [];

  function emit(name, payload) {
    if (bus && typeof bus.emit === 'function') bus.emit(name, payload);
  }

  function ships() {
    return registry && typeof registry.get === 'function' ? registry.get('ships') : null;
  }

  function activeLoadout() {
    const player = state && state.player;
    const shipsList = player && Array.isArray(player.ownedShips) ? player.ownedShips : [];
    const owned = shipsList[(player && player.activeShipIndex) || 0];
    const shipDef = owned && SHIP_BY_ID.get(owned.defId);
    return shipDef ? { owned, shipDef } : null;
  }

  /**
   * Where a bought gun lands: the occupied PRIMARY mount that takes it (the same
   * lowest-index rule the Forge's held-gun read uses - the displaced gun goes to the
   * hold), else, when no occupied mount can take it (or the primary already carries this exact
   * def, so there is nothing to replace), the first empty mount that does, else the
   * lowest-index mount holding a different gun. Null when none exists.
   */
  function padSlotIndex(def) {
    const loadout = activeLoadout();
    if (!loadout) return null;
    const fittings = Array.isArray(loadout.owned.fittings) ? loadout.owned.fittings : [];
    const mountable = buildSlotList(loadout.shipDef)
      .filter((slot) => slot.type === 'weapon' && fits(slot, def));
    const primary = swarmPrimaryWeaponIndex(loadout.owned, loadout.shipDef,
      (slot) => fits(slot, def));
    if (primary >= 0 && fittings[primary] !== def.id) return primary;
    const empty = mountable.find((slot) => !fittings[slot.index]);
    if (empty) return empty.index;
    // Keep the matching primary and swap the first different gun.
    const other = mountable.find((slot) => {
      const id = fittings[slot.index];
      return id && id !== def.id && WEAPON_BY_ID.has(id);
    });
    return other ? other.index : null;
  }

  /**
   * The slot a dealt def would land in — or null when the armory's whole gate refuses it.
   * `fits` answers mount legality; the owner's `moduleFitBlocker` adds the rest (research and
   * earn ledgers, head conflicts, outfit budget, cargo headroom). THE CRATE only ever deals
   * from the dealable set, so a locked or unbudgetable gun can never be sold and refunded.
   */
  function dealableSlotIndex(def) {
    const slotIndex = padSlotIndex(def);
    if (slotIndex == null) return null;
    const sys = ships();
    if (sys && typeof sys.moduleFitBlocker === 'function') {
      const blocker = sys.moduleFitBlocker({
        shipIndex: (state.player && state.player.activeShipIndex) || 0,
        slotIndex,
        def,
        swarmGrant: true, // a Swarm floor gun is bought with credits, never with Adventure research
      });
      if (blocker) return null;
    }
    return slotIndex;
  }

  function wallGunFitPreview(def) {
    const slotIndex = def ? dealableSlotIndex(def) : null;
    const fittings = activeLoadout()?.owned.fittings;
    if (slotIndex == null) {
      return def && Array.isArray(fittings) && fittings.includes(def.id)
        ? 'Already fitted' : 'Cannot fit on this ship';
    }
    const replaced = fittings?.[slotIndex];
    return replaced ? `Replaces ${weaponName(replaced)}` : `Fits empty slot ${slotIndex + 1}`;
  }

  function refreshWeaponPadPreviews() {
    for (const { rec, entity, returnGun } of pads) {
      if (entity.alive === false) continue;
      let preview;
      if (returnGun) preview = 'Swap back here this round · No Scrap';
      else if (rec.kind === 'wall_gun' && !rec.installation) preview = wallGunFitPreview(WEAPON_BY_ID.get(rec.defId));
      else if (rec.kind === 'crate') preview = crateFitPreview();
      else continue;
      if (rec.fitPreview === preview) continue;
      rec.fitPreview = preview;
      helpers.markEntityVisualChanged?.(entity);
    }
  }

  /** Every legal roll and the mount it would use. Reading the catalogue consumes no randomness. */
  function* crateFittings() {
    if (!activeLoadout()) return;
    for (const def of WEAPONS) {
      if (!def || def.slotType !== 'weapon') continue;
      const slotIndex = dealableSlotIndex(def);
      if (slotIndex != null) yield { defId: def.id, slotIndex };
    }
  }

  function crateFitPreview() {
    const fittings = activeLoadout()?.owned.fittings;
    let fillsEmpty = false;
    let replaces = false;
    for (const { slotIndex } of crateFittings()) {
      if (fittings?.[slotIndex]) replaces = true;
      else fillsEmpty = true;
      if (fillsEmpty && replaces) break;
    }
    if (!fillsEmpty && !replaces) return 'No compatible gun fits\nNo charge';
    const fit = replaces
      ? fillsEmpty ? 'Any replaced gun goes to spares' : 'Replaced gun goes to spares'
      : 'Uses an empty weapon slot';
    return `Fits a random compatible gun\n${fit}`;
  }

  function rollCrateDefId() {
    const catalogue = [...crateFittings()];
    if (!catalogue.length) return null;
    const run = liveSwarmRun(state);
    const rng = luckStream(run, `crate:${run?.wave}:${crate.pulls}`)
      || (state && typeof state.rng === 'function' ? state.rng : null);
    const pick = Math.floor((rng ? rng() : 0) * catalogue.length) % catalogue.length;
    return catalogue[pick].defId;
  }

  /** The room's price line under the active sale factor — integer credits, never zero. */
  function priceOf(base) {
    if (!Number.isFinite(base) || base <= 0) return base;
    return Math.max(1, Math.floor(base * priceFactor));
  }

  /** The price a tap charges for its NEXT sale — the step for the count already bought. */
  function tapPriceNow() {
    const run = liveSwarmRun(state);
    if (!run) return priceOf(SWARM_TAP_PRICES[0]);
    const count = swarmTapCount(run);
    return count < SWARM_TAP_MAX_PURCHASES ? priceOf(SWARM_TAP_PRICES[count]) : null;
  }

  function forgePriceNow() {
    return state.run?.telemetry?.freeForge === true ? 0 : priceOf(SWARM_FORGE_PRICE);
  }

  function forgeLabel(price) { return price === 0 ? 'THE FORGE · FREE' : `THE FORGE · ${price}`; }

  function syncForgeQuote(pad) {
    const price = forgePriceNow();
    if (pad.rec.price === price) return;
    pad.rec.price = price;
    pad.rec.label = forgeLabel(price);
    helpers.markEntityVisualChanged?.(pad.entity);
  }

  /** The rack refills only when the round changes — a re-arm of the same round keeps it empty. */
  function syncRepairWave(wave) {
    if (repairRack.wave === wave) return;
    repairRack = { wave, left: SWARM_FLOOR_REPAIR_PER_ROUND };
  }

  /** A safe room's stop has a rack of its own, full when he gets there. Only one of the two ever sells. */
  function stockSafeRoom() {
    const stop = foundrySafeRoomAfter(foundryLevelOf(state.run), armed.wave);
    if (!stop || !pads.some((pad) => pad.rec.room === stop)) return;
    repairRack = { wave: armed.wave, left: SWARM_FLOOR_REPAIR_PER_ROUND };
    for (const pad of pads) if (pad.rec.kind === 'repair') refreshRepairRec(pad);
  }

  function repairPreview(room) {
    if (!(repairRack.left > 0)) return room ? 'Empty' : 'Empty this round';
    return `Restores hull · ${repairRack.left} left ${room ? 'here' : 'this round'}`;
  }

  /** Rewrite the rack pad's public price/stock line from the rack's own ledger. */
  function refreshRepairRec(pad) {
    const rec = pad && pad.rec;
    if (!rec) return;
    rec.price = priceOf(SWARM_FLOOR_REPAIR_PRICE);
    rec.stock = repairRack.left;
    rec.label = swarmRepairRackLabel(rec.price, repairRack.left);
    rec.fitPreview = repairPreview(rec.room);
    helpers.markEntityVisualChanged?.(pad.entity);
  }

  /**
   * C01-05 — the sale request. `swarm:floorSaleRequested` is the only door the twist
   * uses; the floor re-writes every live pad's own price and label so the tags the
   * player reads and the tills that charge them move together. factor 1 restores.
   */
  function _applyPriceFactor(factor) {
    const next = Number.isFinite(factor) && factor > 0 ? Math.min(1, factor) : 1;
    if (next === priceFactor) return;
    priceFactor = next;
    for (const pad of pads) {
      const rec = pad && pad.rec;
      if (!rec || pad.returnGun) continue;
      const priorPrice = rec.price;
      if (rec.kind === 'wall_gun') {
        rec.price = priceOf(pad.basePrice);
        rec.label = wallGunLabel(pad.pedestal ? FLOOR_GUN_NAME : weaponName(rec.defId), rec.price);
      } else if (rec.kind === 'crate') {
        const price = priceOf(SWARM_FLOOR_CRATE_PRICE);
        if (rec.price === price) continue;
        rec.price = price;
        rec.label = `THE CRATE · ${rec.price}`;
      } else if (rec.kind === 'forge') {
        syncForgeQuote(pad);
        continue;
      } else if (rec.kind === 'tap') {
        const mod = rec.modId ? swarmTapModById(rec.modId) : null;
        rec.price = rec.modId ? tapPriceNow() : null;
        rec.label = rec.modId ? swarmTapLabel(mod, rec.price) : swarmTapLabel(null);
      } else if (rec.kind === 'repair') {
        rec.price = priceOf(pad.basePrice ?? SWARM_FLOOR_REPAIR_PRICE);
        rec.stock = repairRack.left;
        rec.label = swarmRepairRackLabel(rec.price, repairRack.left);
      }
      if (priorPrice !== rec.price) helpers.markEntityVisualChanged?.(pad.entity);
    }
    emit('swarm:floorRepriced', {
      factor: priceFactor,
      pads: pads.map((pad) => ({ padId: pad.rec.padId, kind: pad.rec.kind,
        label: pad.rec.label, price: pad.rec.price })),
    });
  }

  /**
   * One deterministic tap offer: the pool is the catalogue minus every `swarm_tap`
   * receipt on the run's own ledger minus anything the caller wants kept out —
   * the sibling pad's live offer, so the pair never pours the same bottle. The draw
   * rides the round's own seeded stream so the pour never perturbs the shared
   * `state.rng` sequence the Crate and the wave planner already own.
   */
  function rollTapOffer(excludeIds = []) {
    const run = liveSwarmRun(state);
    if (!run || swarmTapsSoldOut(run)) return null;
    const pool = swarmTapAvailable(run, excludeIds);
    if (!pool.length) return null;
    const draw = tapRng ? tapRng() : 0;
    return pool[Math.floor(draw * pool.length) % pool.length];
  }

  function tapPads() {
    return pads.filter((pad) => pad.rec && pad.rec.kind === 'tap');
  }

  function siblingTapOffer(pad) {
    const sib = tapPads().find((row) => row !== pad && row.rec && row.rec.modId);
    return sib ? [sib.rec.modId] : [];
  }

  /**
   * Re-roll one tap's label truth: the offer, the next price step, or SOLD OUT
   * once the run's four-bottle till is dry. The entity's swarmFloorPad record IS
   * the label record — this is the same write the arm made.
   */
  function refreshTapRec(pad) {
    const run = liveSwarmRun(state);
    const rec = pad.rec;
    if (!run || swarmTapsSoldOut(run)) {
      rec.modId = null;
      rec.price = null;
      rec.label = swarmTapLabel(null);
      helpers.markEntityVisualChanged?.(pad.entity);
      return;
    }
    const price = tapPriceNow();
    const offer = rollTapOffer(siblingTapOffer(pad));
    rec.modId = offer ? offer.id : null;
    rec.price = price;
    rec.label = offer ? swarmTapLabel(offer, price) : swarmTapLabel(null);
    helpers.markEntityVisualChanged?.(pad.entity);
  }

  /** After a sale both pads re-read their own till: this one re-rolls, the sibling re-prices. */
  function refreshAllTapRecs() {
    for (const pad of tapPads()) refreshTapRec(pad);
  }

  function _spawnPad({ rec, spot, radius, basePrice, pedestal }) {
    if (state.run?.arenaMutators?.includes('weapons_cold')
        && (rec.kind === 'wall_gun' || rec.kind === 'crate' || rec.kind === 'forge')) return null;
    if (typeof helpers.spawnEntity !== 'function') return null;
    if (rec.kind === 'crate') rec.fitPreview = crateFitPreview();
    const entity = helpers.spawnEntity({
      type: 'pickup',
      team: 0,
      pos: { x: spot.x, z: spot.z },
      vel: { x: 0, z: 0 },
      rot: 0,
      radius,
      mass: 1,
      collides: true,
      // Pickup overlap handles fly-through purchases. The floor owns this
      // fixture's position, including crate moves between marked spots.
      physicsBody: false,
      data: {
        roomOwner: FLOOR_OWNER,
        kind: SWARM_FLOOR_PAD_KIND,
        // The generic pipeline requires a positive amount to publish a collectible event at
        // all; the pad's acceptance stamp is always zero, so the amount never leaves.
        amount: 1,
        anchored: true, // Physics contact owns the till. The salvage scoop skips this fixture.
        playerCollectOnly: true,
        swarmFloorPad: rec,
        nocturne: swarmPadNocturne(rec.kind),
        ...padBodyData(rec.kind),
      },
    });
    if (!entity || entity.id == null) return null;
    const pad = { rec, entity, spot: { x: spot.x, z: spot.z }, moving: null, basePrice, pedestal };
    pads.push(pad);
    padsById.set(entity.id, pad);
    return pad;
  }

  /** The Forge, or a safe room's own. `room` is that room's name. */
  function spawnForge(spec, at, room = null, fitPreview = null) {
    const price = forgePriceNow();
    _spawnPad({
      rec: {
        padId: spec.id,
        kind: 'forge',
        defId: null,
        price,
        label: forgeLabel(price),
        ...(fitPreview ? { fitPreview } : {}),
        ...(room ? { room } : {}),
      },
      spot: { x: at.x + spec.dx, z: at.z + spec.dz },
      radius: SWARM_FLOOR_FORGE_RADIUS,
    });
  }

  /** The rack, or a safe room's own. */
  function spawnRepair(spec, at, room = null) {
    const price = priceOf(SWARM_FLOOR_REPAIR_PRICE);
    _spawnPad({
      rec: {
        padId: spec.id,
        kind: 'repair',
        defId: null,
        price,
        stock: repairRack.left,
        label: swarmRepairRackLabel(price, repairRack.left),
        fitPreview: repairPreview(room),
        ...(room ? { room } : {}),
      },
      spot: { x: at.x + spec.dx, z: at.z + spec.dz },
      radius: SWARM_FLOOR_REPAIR_RADIUS,
      basePrice: SWARM_FLOOR_REPAIR_PRICE,
    });
  }

  /** `rooms` are the safe rooms whose pads stand this round, open or not. */
  function arm({ arenaId = null, at = null, installedAt = null, wave = 0, seed = 1, tapSeed = seed, rooms = [] } = {}) {
    teardown('rearm');
    // OVH-02 — any arena with a row in SWARM_FLOOR_PLANS arms its floor shops; an unplanned
    // arena still mounts nothing because the plan lookup is the only gate.
    const plan = swarmFloorPlanFor(arenaId);
    const anchor = at && Number.isFinite(at.x) && Number.isFinite(at.z) ? at : null;
    if (wallGun && (arenaId !== FOUNDRY_ARENA_ID || wallGun.lifetime !== runLifetime(state.run))) {
      retireWallGun('run_replaced');
    }
    if (!plan || !anchor) return;
    // A turret bought before the break stands again on a resumed run: the modifier record the
    // purchase stamped (and the resume slot carried) is its receipt � no second charge.
    if (!wallGun && arenaId === FOUNDRY_ARENA_ID) reinstallWallGun(plan, anchor);
    const spots = plan.crateSpots.map((offset) => ({ x: anchor.x + offset.dx, z: anchor.z + offset.dz }));
    armed = { arenaId, at: { x: anchor.x, z: anchor.z }, installedAt, wave, seed, spots };
    for (const spec of plan.wallGuns) {
      // PIT-01 — wall guns light in order: each spec carries the round it debuts on
      // ('Ten Wasps' sells none, 'Second Helpings' lights the first), and a pad the
      // round has not reached stays dark for this install.
      if (spec.wave != null && wave < spec.wave) continue;
      if (spec.pedestal && wallGun) continue;
      const def = WEAPON_BY_ID.get(spec.defId);
      const basePrice = spec.price ?? SWARM_FLOOR_WALL_GUN_PRICE;
      const price = priceOf(basePrice);
      const pedestal = spec.pedestal && { x: anchor.x + spec.pedestal.dx, z: anchor.z + spec.pedestal.dz };
      _spawnPad({
        rec: {
          padId: spec.id,
          kind: 'wall_gun',
          defId: spec.defId,
          price,
          label: wallGunLabel(pedestal ? FLOOR_GUN_NAME : def?.name, price),
          fitPreview: pedestal ? 'Raises a fixed gun · 32 rounds' : wallGunFitPreview(def),
          ...(pedestal ? { installation: 'kinetic_turret' } : {}),
        },
        spot: { x: anchor.x + spec.dx, z: anchor.z + spec.dz },
        radius: SWARM_FLOOR_PAD_RADIUS,
        basePrice, pedestal,
      });
    }
    const spot = spots[Math.max(0, Math.min(crate.spotIndex, spots.length - 1))];
    crate.spotIndex = Math.max(0, Math.min(crate.spotIndex, spots.length - 1));
    _spawnPad({
      rec: {
        padId: CRATE_PAD_ID,
        kind: 'crate',
        defId: null,
        price: priceOf(SWARM_FLOOR_CRATE_PRICE),
        label: `THE CRATE · ${priceOf(SWARM_FLOOR_CRATE_PRICE)}`,
      },
      spot,
      radius: SWARM_FLOOR_CRATE_RADIUS,
    });
    // A01-05 — the Forge and the two Taps. Tap offers roll here, at round start,
    // from the mods this run does not own yet; the two pads never vend the same
    // bottle in the same round. The pour stream is keyed on the run's luck and
    // the round number, so re-arms of the same round re-pour the same offers.
    tapRng = makeStream(tapSeed, `swarm-tap:${wave}`);
    if (plan.forge) {
      spawnForge(plan.forge, anchor, null, arenaId === FOUNDRY_ARENA_ID ? 'Arms the press · Dodge the return stroke' : null);
    }
    const tapSpecs = Array.isArray(plan.taps) ? plan.taps : [];
    const rolledOffers = [];
    for (const spec of tapSpecs) {
      const offer = rollTapOffer(rolledOffers.map((mod) => mod && mod.id));
      rolledOffers.push(offer);
      _spawnPad({
        rec: {
          padId: spec.id,
          kind: 'tap',
          defId: null,
          modId: offer ? offer.id : null,
          price: offer ? tapPriceNow() : null,
          label: offer ? swarmTapLabel(offer, tapPriceNow()) : swarmTapLabel(null),
        },
        spot: { x: anchor.x + spec.dx, z: anchor.z + spec.dz },
        radius: SWARM_FLOOR_PAD_RADIUS,
      });
    }
    // fh2-floor-lifeline — the repair rack: stock is per round, so a same-round re-arm
    // respawns the pad but never refills it; the next round's arm does.
    if (plan.repair) {
      syncRepairWave(wave);
      spawnRepair(plan.repair, anchor);
    }
    for (const room of rooms) {
      const shop = plan.safeRooms?.[room];
      if (shop?.forge) spawnForge(shop.forge, anchor, room);
      if (shop?.repair) spawnRepair(shop.repair, anchor, room);
    }
    emit('swarm:floorArmed', {
      arenaId, wave,
      pads: pads.map((pad) => ({ padId: pad.rec.padId, kind: pad.rec.kind,
        label: pad.rec.label, price: pad.rec.price, modId: pad.rec.modId ?? null,
        pos: { x: pad.spot.x, z: pad.spot.z } })),
    });
  }

  function _refuse(pad, run, reason, missing) {
    const rec = pad.rec;
    const now = simTimeOf(state);
    if (pad.entity && pad.entity.data && pad.entity.data.swarmFloorPad) {
      pad.entity.data.swarmFloorPad.refusedUntil = now + SWARM_FLOOR_REFUSAL_FLASH_S;
    }
    emit('swarm:floorPadRefused', {
      padId: rec.padId, kind: rec.kind, reason,
      price: rec.price, available: run && Number.isFinite(run.credits) ? run.credits : 0,
      missing: missing || 0,
      pos: { x: pad.spot.x, z: pad.spot.z },
    });
    emit('toast', {
      text: reason === 'insufficient_funds'
        ? `Need ${missing} more · ${rec.label.split('·')[0].trim()}`
        : rec.refuseText || `${rec.label.split('·')[0].trim()} does not fit your hull.`,
      kind: 'warn',
      ttl: 1.1,
    });
    emit('audio:cue', { id: DENY_CUE, position: { x: pad.spot.x, z: pad.spot.z }, gain: 0.5 });
  }

  /**
   * A refusal the pad voices itself — 'Already forged' is packet law, not a
   * computed deficit — the refusal event and the deny flash stay identical.
   */
  function _refuseText(pad, run, reason, text) {
    const rec = pad.rec;
    const now = simTimeOf(state);
    if (pad.entity && pad.entity.data && pad.entity.data.swarmFloorPad) {
      pad.entity.data.swarmFloorPad.refusedUntil = now + SWARM_FLOOR_REFUSAL_FLASH_S;
    }
    emit('swarm:floorPadRefused', {
      padId: rec.padId, kind: rec.kind, reason,
      price: rec.price, available: run && Number.isFinite(run.credits) ? run.credits : 0,
      missing: 0,
      pos: { x: pad.spot.x, z: pad.spot.z },
    });
    emit('toast', { text, kind: 'warn', ttl: 2 });
    emit('audio:cue', { id: DENY_CUE, position: { x: pad.spot.x, z: pad.spot.z }, gain: 0.5 });
  }

  function _attemptPurchase(pad) {
    const run = liveSwarmRun(state);
    if (!run) return;
    const rec = pad.rec;
    if (rec.kind === 'forge') { _attemptForge(pad, run); return; }
    if (rec.kind === 'tap') { _attemptTap(pad, run); return; }
    if (rec.kind === 'repair') { _attemptRepair(pad, run); return; }
    if (pad.returnGun) {
      const { instanceId, slotIndex, owned, replacement } = pad.returnGun;
      // Only trade the two real instances. Moving a gun elsewhere is not a free claim.
      if (owned !== activeLoadout()?.owned || owned.fittedInstances?.[slotIndex]?.instanceId !== replacement
        || !state.player.moduleInventory?.some(item => item.instanceId === instanceId && item.defId === rec.defId)) {
        _refuseText(pad, run, 'cannot_mount', 'That pair of guns has moved. No swap.');
        return;
      }
      _commitGun({ padId: rec.padId, kind: rec.kind, defId: rec.defId, instanceId, slotIndex, price: 0 }, pad);
      return;
    }
    const price = rec.price;
    if (run.credits < price) {
      _refuse(pad, run, 'insufficient_funds', price - run.credits);
      return;
    }
    if (pad.pedestal) {
      const lifetime = runLifetime(run);
      const spec = floorGunSpec(pad, run);
      if (!lifetime || !spec || !swarmPlacementIsClear(state, spec.pos, spec.radius)) {
        _refuseText(pad, run, 'pedestal_unavailable', 'The gun pedestal is blocked. No charge.');
        return;
      }
      pending = { padId: rec.padId, kind: rec.kind, defId: rec.defId, price, spec, lifetime };
      emit('run:spendRequested', { credits: price, reason: SPEND_REASON });
      pending = null;
      return;
    }
    const defId = rec.kind === 'crate' ? rollCrateDefId() : rec.defId;
    const def = defId ? WEAPON_BY_ID.get(defId) : null;
    const slotIndex = def ? dealableSlotIndex(def) : null;
    if (!def || slotIndex == null) {
      if (rec.kind === 'crate') _refuseText(pad, run, 'cannot_mount', 'No compatible gun fits. No charge.');
      else _refuse(pad, run, 'cannot_mount', 0);
      return;
    }
    pending = { padId: rec.padId, kind: rec.kind, defId, slotIndex, price };
    emit('run:spendRequested', { credits: price, reason: SPEND_REASON });
    // The receipt resolves synchronously inside the emit; a still-open pending means no wallet
    // owner answered (headless host without runSession) — drop it so a later crossing retries.
    pending = null;
  }

  function floorGunSpec(pad, run) {
    const player = state.entities.get(state.playerId);
    const weapons = registry?.get?.('weapons');
    if (wallGun || !player || typeof weapons?._spawnProjectile !== 'function') return null;
    let aimHeading = 0;
    let nearestSq = Infinity;
    for (const door of activeFoundryHall(state)?.doors || []) {
      const dx = door.pos.x - pad.pedestal.x;
      const dz = door.pos.z - pad.pedestal.z;
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq >= nearestSq) continue;
      nearestSq = distanceSq;
      aimHeading = Math.atan2(dz, dx);
    }
    return makeFloorKineticTurretSpec({ run, player, position: pad.pedestal, padId: pad.rec.padId,
      aimHeading, riseAt: simTimeOf(state) });
  }

  function retireFloorEntity(entity, reason) {
    if (!entity || entity.alive === false || state.entities.get(entity.id) !== entity) return;
    if (typeof helpers.removeEntity === 'function') helpers.removeEntity(entity.id, { reason: `floor-${reason}`, owner: FLOOR_OWNER });
    else entity.alive = false;
  }

  /** Raise the turret a saved run already paid for. Nothing is charged. */
  function reinstallWallGun(plan, anchor) {
    const run = liveSwarmRun(state);
    if (!run || !(run.modifiers || []).some((row) => row && row.kind === WALL_GUN_RECORD_KIND)) return;
    const gunSpec = plan.wallGuns.find((g) => g.pedestal);
    if (!gunSpec) return;
    const pedestal = { x: anchor.x + gunSpec.pedestal.dx, z: anchor.z + gunSpec.pedestal.dz };
    const jobSpec = floorGunSpec({ pedestal, rec: { padId: gunSpec.id } }, run);
    if (!jobSpec || !swarmPlacementIsClear(state, jobSpec.pos, jobSpec.radius)) return;
    let entity = null;
    try { entity = helpers.spawnEntity?.(jobSpec); } catch { entity = null; }
    if (!entity || entity.alive === false || state.entities.get(entity.id) !== entity) {
      retireFloorEntity(entity, 'installation_failed');
      return;
    }
    wallGun = { lifetime: runLifetime(state.run), records: [{ entity }],
      effects: createSwarmFortifyEffects(ctx) };
  }

  function retireWallGun(reason) {
    if (!wallGun) return;
    const [{ entity }] = wallGun.records;
    wallGun = null;
    retireFloorEntity(entity, reason);
  }

  function commitWallGun(pad, job) {
    const run = liveSwarmRun(state);
    if (runLifetime(run) !== job.lifetime) return;
    const padIsCurrent = () => !!pad && pad.entity.alive !== false && padsById.get(pad.entity.id) === pad
      && state.entities.get(pad.entity.id) === pad.entity
      && swarmFloorPadCanBuy(liveSwarmRun(state), pad.rec);
    let entity = null;
    if (padIsCurrent() && !wallGun && swarmPlacementIsClear(state, job.spec.pos, job.spec.radius)) {
      try { entity = helpers.spawnEntity?.(job.spec); } catch { /* A refused purchase refunds below. */ }
    }
    if (runLifetime(state.run) !== job.lifetime) {
      retireFloorEntity(entity, 'run_replaced');
      return;
    }
    if (!entity || entity.alive === false || state.entities.get(entity.id) !== entity || !padIsCurrent()) {
      retireFloorEntity(entity, 'installation_failed');
      emit('run:awardRequested', { credits: job.price, reason: REFUND_REASON });
      if (pad) _refuseText(pad, run, 'installation_failed', 'The gun did not rise. Scrap refunded.');
      return;
    }
    wallGun = { lifetime: job.lifetime, records: [{ entity }],
      effects: createSwarmFortifyEffects(ctx) };
    emit('run:modifierRecordRequested', {
      record: { kind: WALL_GUN_RECORD_KIND, offerId: job.padId, defId: job.defId, price: job.price,
        wave: Math.max(1, armed ? armed.wave : run.wave) },
      wave: armed ? armed.wave : run.wave,
    });
    padsById.delete(pad.entity.id);
    pads.splice(pads.indexOf(pad), 1);
    retireFloorEntity(pad.entity, 'gun_bought');
    const pos = { x: entity.pos.x, z: entity.pos.z };
    emit('audio:cue', { id: LIFT_CUE, gain: 0.8, position: pos });
    emit('swarm:floorPadBought', { padId: job.padId, kind: job.kind, defId: job.defId,
      entityId: entity.id, price: job.price, pos });
  }

  /**
   * THE FORGE — one gun, once per run. The receipt for a defId is the run ledger's
   * own `swarm_forge` row, so a forge survives re-arms and room teardowns. A held
   * Free Forge flag never touches the wallet; otherwise it is the ordinary
   * spend-then-commit flow the wall guns already use.
   */
  function _attemptForge(pad, run) {
    const rec = pad.rec;
    const heldId = swarmHeldWeaponDefId(state);
    if (!heldId) {
      _refuseText(pad, run, 'no_gun', 'No gun to forge');
      return;
    }
    const already = (run.modifiers || []).some(
      (row) => row && row.kind === SWARM_FORGE_RECORD_KIND && row.defId === heldId);
    if (already) {
      _refuseText(pad, run, 'already_forged', 'Already forged');
      return;
    }
    const forgePrice = forgePriceNow();
    if (forgePrice !== rec.price) { syncForgeQuote(pad); return; }
    const free = forgePrice === 0;
    if (!free && run.credits < forgePrice) {
      _refuse(pad, run, 'insufficient_funds', forgePrice - run.credits);
      return;
    }
    if (free) {
      _commitForge(pad, run, heldId, true);
      return;
    }
    pending = { padId: rec.padId, kind: 'forge', defId: heldId, price: forgePrice };
    emit('run:spendRequested', { credits: forgePrice, reason: SPEND_REASON });
    pending = null;
  }

  function _commitForge(pad, run, defId, free) {
    const def = WEAPON_BY_ID.get(defId);
    const form = swarmForgeFormName(defId, def && def.name);
    // The free pour is spent too — the flag clears the moment the forge answers.
    if (free && run.telemetry && typeof run.telemetry === 'object') {
      run.telemetry.freeForge = false;
    }
    emit('run:modifierRecordRequested', {
      record: {
        kind: SWARM_FORGE_RECORD_KIND, offerId: 'forge', defId,
        form, wave: Math.max(1, armed ? armed.wave : run.wave),
      },
      wave: armed ? armed.wave : run.wave,
    });
    const at = pad ? { x: pad.spot.x, z: pad.spot.z } : null;
    emit('audio:cue', { id: FORGE_CUE, position: at, gain: 0.9, rate: 0.8 });
    // A brief ship flash, through the generic presentation channel the rest of
    // the sim's visual receipts already ride — flash/vfx accessibility applies
    // inside the renderer, as for every cue.
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    emit('presentation:vfxCue', {
      id: 'swarm.forge', lane: 'swarm',
      position: player && player.pos ? { x: player.pos.x, z: player.pos.z } : at,
      magnitude: 1.5, particles: 22, lights: 1,
      sourceId: state.playerId, flashReduced: false,
    });
    emit('toast', { text: `THE FORGE · ${form}`, kind: 'good', ttl: 3 });
    emit('swarm:floorPadBought', {
      padId: pad ? pad.rec.padId : 'foundry-forge', kind: 'forge', defId, form,
      price: free ? 0 : pad?.rec.price ?? SWARM_FORGE_PRICE, pos: at,
    });
  }

  /**
   * A TAP — one bottle per crossing, four for the run across both pads. The pad's
   * offer is rolled at round start and re-rolled after each pour; the price steps
   * on the run's committed count, not on the pad.
   */
  function _attemptTap(pad, run) {
    const rec = pad.rec;
    if (swarmTapsSoldOut(run)) {
      refreshTapRec(pad);
      _refuseText(pad, run, 'sold_out', 'MODS SOLD OUT');
      return;
    }
    // If the ledger changed, show the fresh quote and require a new intent.
    const owned = (run.modifiers || []).some(
      (row) => row && row.kind === SWARM_TAP_RECORD_KIND && row.offerId === rec.modId);
    if (!rec.modId || owned) { refreshTapRec(pad); return; }
    const mod = rec.modId ? swarmTapModById(rec.modId) : null;
    if (!mod) {
      _refuseText(pad, run, 'sold_out', 'MODS SOLD OUT');
      return;
    }
    const price = tapPriceNow();
    if (price !== rec.price) {
      rec.price = price;
      rec.label = swarmTapLabel(mod, price);
      helpers.markEntityVisualChanged?.(pad.entity);
      return;
    }
    if (run.credits < price) {
      _refuse(pad, run, 'insufficient_funds', price - run.credits);
      return;
    }
    pending = { padId: rec.padId, kind: 'tap', modId: mod.id, price };
    emit('run:spendRequested', { credits: price, reason: SPEND_REASON });
    pending = null;
  }

  function _commitTap(job, pad) {
    const run = liveSwarmRun(state);
    const mod = swarmTapModById(job.modId);
    if (!run || !mod) return;
    emit('run:modifierRecordRequested', {
      record: {
        kind: SWARM_TAP_RECORD_KIND, offerId: mod.id,
        wave: Math.max(1, armed ? armed.wave : run.wave),
      },
      wave: armed ? armed.wave : run.wave,
    });
    const at = pad ? { x: pad.spot.x, z: pad.spot.z } : null;
    emit('audio:cue', { id: BUY_CUE, gain: 0.8, position: at });
    emit('toast', { text: `${mod.plainName || mod.name} — ${mod.shortText || mod.text}`, kind: 'good', ttl: 4 });
    emit('swarm:floorPadBought', {
      padId: job.padId, kind: 'tap', modId: mod.id, price: job.price, pos: at,
    });
    refreshAllTapRecs();
  }

  /**
   * THE REPAIR RACK — a bought top-up, never a pity heal: the heal happens only on a
   * paid, consented crossing, the stock is finite per round, and a full hull is
   * refused before the purse is touched so crossing at full hull costs nothing.
   */
  function _attemptRepair(pad, run) {
    const rec = pad.rec;
    if (repairRack.left <= 0) {
      refreshRepairRec(pad);
      _refuseText(pad, run, 'sold_out', rec.room ? 'REPAIR RACK EMPTY' : 'REPAIR RACK EMPTY — back next round');
      return;
    }
    const price = priceOf(SWARM_FLOOR_REPAIR_PRICE);
    if (price !== rec.price) { refreshRepairRec(pad); return; }
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    const max = player && Number.isFinite(player.hullMax) && player.hullMax > 0 ? player.hullMax : 0;
    const hull = player && Number.isFinite(player.hull) ? player.hull : max;
    if (!player || player.alive === false || max <= 0 || hull >= max) {
      _refuseText(pad, run, 'hull_full', 'Hull already full — no charge');
      return;
    }
    if (run.credits < price) {
      _refuse(pad, run, 'insufficient_funds', price - run.credits);
      return;
    }
    pending = { padId: rec.padId, kind: 'repair', price };
    emit('run:spendRequested', { credits: price, reason: SPEND_REASON });
    pending = null;
  }

  function _commitRepair(job, pad) {
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    const restored = repairRack.left > 0 ? applySwarmRepair(player, state.run) : 0;
    if (restored <= 0) {
      emit('run:awardRequested', { credits: job.price, reason: REFUND_REASON });
      if (pad) _refuseText(pad, liveSwarmRun(state), 'hull_full', 'Hull already full — Scrap refunded.');
      return;
    }
    repairRack.left -= 1;
    if (pad) refreshRepairRec(pad);
    const at = pad ? { x: pad.spot.x, z: pad.spot.z } : null;
    emit('audio:cue', { id: BUY_CUE, gain: 0.8, position: at });
    emit('toast', { text: `Repair rack — +${Math.round(restored)} hull`, kind: 'good', ttl: 3 });
    emit('swarm:floorPadBought', {
      padId: job.padId, kind: 'repair', price: job.price,
      restored: Math.round(restored), stockLeft: repairRack.left, pos: at,
    });
  }

  function _onSpent(payload) {
    if (!pending || !payload || payload.reason !== SPEND_REASON || payload.credits !== pending.price) return;
    const job = pending;
    pending = null;
    const pad = pads.find((row) => row.rec.padId === job.padId);
    if (job.spec) {
      commitWallGun(pad, job);
      return;
    }
    if (job.kind === 'forge') {
      _commitForge(pad, liveSwarmRun(state), job.defId, false);
      return;
    }
    if (job.kind === 'tap') {
      _commitTap(job, pad);
      return;
    }
    if (job.kind === 'repair') {
      _commitRepair(job, pad);
      return;
    }
    _commitGun(job, pad);
  }

  function _commitGun(job, pad) {
    const sys = ships();
    const owned = activeLoadout()?.owned;
    const displaced = owned?.fittings?.[job.slotIndex];
    const fitted = !!(sys && typeof sys.fitModule === 'function'
      && sys.fitModule({ slotIndex: job.slotIndex, defId: job.defId, instanceId: job.instanceId, swarmGrant: true }));
    if (!fitted) {
      if (job.instanceId != null) {
        _refuseText(pad, liveSwarmRun(state), 'cannot_mount', 'Swap refused. Both guns stay put.');
        return;
      }
      emit('run:awardRequested', { credits: job.price, reason: REFUND_REASON });
      emit('toast', {
        text: `${weaponName(job.defId)} could not be fitted — ${job.price} Scrap refunded`,
        kind: 'warn', ttl: 3,
      });
      return;
    }
    emit('audio:cue', {
      id: BUY_CUE, gain: 0.8,
      position: pad ? { x: pad.spot.x, z: pad.spot.z } : undefined,
    });
    const fittedText = `${weaponName(job.defId)} fitted`;
    // The armory owns the item (and its condition). The rack only holds a one-round
    // claim on the item pushed back by this fit, never a second copy of the gun.
    if (pad && displaced && job.kind === 'wall_gun') {
      const item = state.player.moduleInventory.at(-1);
      if (item?.defId === displaced && item.instanceId != null) {
        pad.returnGun = { instanceId: item.instanceId, owned, slotIndex: job.slotIndex,
          replacement: owned.fittedInstances[job.slotIndex].instanceId };
        Object.assign(pad.rec, { defId: displaced, price: 0, label: `SWAP BACK · ${weaponName(displaced)}`,
          fitPreview: 'Swap back here this round · No Scrap' });
        helpers.markEntityVisualChanged?.(pad.entity);
      }
    }
    emit('toast', {
      text: pad?.returnGun ? `${fittedText}. Swap back here this round.`
        : displaced ? `${fittedText}. ${weaponName(displaced)} moved to spares.` : fittedText,
      kind: 'good', ttl: 3,
    });
    emit('swarm:floorPadBought', {
      padId: job.padId, kind: job.kind, defId: job.defId, slotIndex: job.slotIndex,
      price: job.price,
      pos: pad ? { x: pad.spot.x, z: pad.spot.z } : null,
    });
    if (job.kind !== 'crate' || !pad) return;
    crate.pulls += 1;
    if (crate.pulls % SWARM_FLOOR_CRATE_PULLS_PER_MOVE === 0) _startCrateMove(pad);
  }

  function _onSpendRejected(payload) {
    if (!pending || !payload || payload.reason !== SPEND_REASON) return;
    const job = pending;
    pending = null;
    const pad = pads.find((row) => row.rec.padId === job.padId);
    if (pad) {
      const run = liveSwarmRun(state);
      _refuse(pad, run, 'insufficient_funds',
        Math.max(0, job.price - (Number(payload.available) || 0)));
    }
  }

  function clearConsent() {
    if (!consent) return;
    const { pad } = consent;
    consent = null;
    delete pad.rec.armedUntil;
    helpers.markEntityVisualChanged?.(pad.entity);
  }

  function inReach(pad, player, radius) {
    return !!player?.pos && player.alive !== false && !!pad?.entity?.pos
      && (pad.entity.pos.x - player.pos.x) ** 2 + (pad.entity.pos.z - player.pos.z) ** 2 <= radius ** 2;
  }

  function sameQuote(current, quote) {
    return !!current && !!quote && current.entityId === quote.entityId
      && current.generation === quote.generation && current.price === quote.price
      && current.label === quote.label && current.fit === quote.fit;
  }

  function currentFittings() {
    return activeLoadout()?.owned.fittings?.join('|') ?? '';
  }

  // Threat counts and kill awards replace the run record during the approach.
  // The run owner keeps this identity through those writes and replaces it on Again.
  function purchaseRun(run) { return runLifetime(run) ?? run; }

  function _onArmRequested(quote) {
    const run = liveSwarmRun(state);
    if (!armed) return;
    const pad = padsById.get(quote?.entityId);
    const player = state.entities.get(state.playerId);
    if (!pad || !swarmFloorPadCanBuy(run, pad.rec) || pad.moving || !inReach(pad, player, SWARM_FLOOR_INTERACT_REACH)
      || !sameQuote(swarmFloorPadQuote(pad.entity), quote)) return;
    clearConsent();
    const until = simTimeOf(state) + SWARM_FLOOR_ARM_S;
    consent = { pad, player, lifetime: purchaseRun(run), wave: run.wave, phase: run.phase,
      quote, modId: pad.rec.modId, fittings: currentFittings(), until };
    pad.rec.armedUntil = until;
    helpers.markEntityVisualChanged?.(pad.entity);
    // A harmless earlier touch uses the ordinary contact cooldown. A fresh intent can buy
    // on the next real contact, including when the pilot is already over the pad.
    clearPickupAcceptanceRetry(pad.entity.data);
  }

  function consentIsCurrent(player) {
    const run = state.run;
    if (!consent || !run || consent.lifetime !== purchaseRun(run) || consent.wave !== run.wave) return false;
    const fromIntro = consent.pad.pedestal && consent.phase === 'wave_intro' && run.phase === 'active';
    return (consent.phase === run.phase || fromIntro) && consent.player === player && swarmFloorPadCanBuy(run, consent.pad.rec)
      && state.entities.get(consent.pad.entity.id) === consent.pad.entity
      && !consent.pad.moving && consent.until > simTimeOf(state)
      && consent.modId === consent.pad.rec.modId
      && inReach(consent.pad, player, SWARM_FLOOR_INTERACT_REACH)
      && sameQuote(swarmFloorPadQuote(consent.pad.entity), consent.quote)
      && consent.fittings === currentFittings();
  }

  function _onCollected(payload) {
    if (!armed || !payload) return;
    const pad = padsById.get(payload.pickupId);
    if (!pad || !pad.entity || pad.entity.alive === false) return;
    if (payload.collectorId !== state.playerId) return;
    // The pad never yields amount — stamping zero makes every crossing a full refusal, so the
    // body survives and physics' ordinary retry ledger paces the next attempt for free.
    payload.acceptedAmount = 0;
    payload.acceptanceRetryAt = simTimeOf(state) + SWARM_FLOOR_PAD_RETRY_S;
    const player = state.entities.get(state.playerId);
    if (consent?.pad !== pad || !consentIsCurrent(player)
      || !inReach(pad, player, (player?.radius || 0) + (pad.entity.radius || 0))) return;
    // Pickup order varies with the spatial query. A short Tap can still be funded by
    // another real contact this tick. Never sweep or claim nearby chips ourselves.
    if (pad.rec.kind === 'tap' && state.run.credits < pad.rec.price) {
      for (const _id in state.stunts?.rewards?.chips) {
        consent.crossingTick = state.tick;
        return;
      }
    }
    clearConsent();
    _attemptPurchase(pad);
  }

  function _onAwarded(receipt) {
    if (receipt?.reason !== 'chip_scooped' || consent?.pad.rec.kind !== 'tap') return;
    const { pad, crossingTick, player } = consent;
    const current = state.run;
    if (crossingTick !== state.tick || !current || current.credits < pad.rec.price
      || !consentIsCurrent(state.entities.get(state.playerId))
      || !inReach(pad, player, player.radius + pad.entity.radius)) return;
    clearConsent();
    _attemptTap(pad, current);
  }

  function _startCrateMove(pad) {
    const spots = armed && armed.spots;
    if (!spots || spots.length < 2) return;
    const choices = spots.map((_, i) => i).filter((i) => i !== crate.spotIndex);
    const rng = state && typeof state.rng === 'function' ? state.rng : null;
    const next = choices[Math.floor((rng ? rng() : 0) * choices.length) % choices.length];
    const from = { x: pad.entity.pos.x, z: pad.entity.pos.z };
    const to = spots[next];
    const dist = Math.hypot(to.x - from.x, to.z - from.z);
    const dur = Math.max(0.01, SWARM_FLOOR_CRATE_MOVE_S, dist / 160);
    const now = simTimeOf(state);
    pad.moving = { from, to, t0: now, dur, toSpot: next };
    pad.rec.moving = true;
    helpers.markEntityVisualChanged?.(pad.entity);
    emit('swarm:floorCrateMoved', {
      fromSpot: crate.spotIndex, toSpot: next, pulls: crate.pulls,
      pos: { x: from.x, z: from.z },
    });
    emit('audio:cue', { id: LIFT_CUE, position: { x: from.x, z: from.z }, gain: 0.55, rate: 0.8 });
    crate.spotIndex = next;
  }

  function update(_dt, st) {
    const s = st || state;
    if (!armed) return;
    if (consent && !consentIsCurrent(s.entities.get(s.playerId))) clearConsent();
    if (consent?.crossingTick != null && consent.crossingTick !== s.tick) {
      const { pad } = consent;
      clearConsent();
      _refuse(pad, s.run, 'insufficient_funds', Math.max(0, pad.rec.price - s.run.credits));
    }
    const now = simTimeOf(s);
    if (wallGun && wallGun.lifetime === runLifetime(s.run)) {
      const [{ entity }] = wallGun.records;
      if (s.entities.get(entity.id) === entity && entity.alive !== false) {
        const mark = entity.data.swarmFortify;
        if (!mark.operational && now - mark.floorRiseAt >= SWARM_FLOOR_WALL_GUN_RISE_S) mark.operational = true;
        wallGun.effects.update(_dt, wallGun.records);
      }
    }
    for (const pad of pads) {
      const entity = pad.entity;
      if (!entity || entity.alive === false || !entity.pos) continue;
      if (pad.rec.kind === 'forge') syncForgeQuote(pad);
      if (pad.moving) {
        const move = pad.moving;
        const t = Math.min(1, Math.max(0, (now - move.t0) / move.dur));
        entity.pos.x = move.from.x + (move.to.x - move.from.x) * t;
        entity.pos.z = move.from.z + (move.to.z - move.from.z) * t;
        if (entity.vel) { entity.vel.x = 0; entity.vel.z = 0; }
        if (t >= 1) {
          pad.spot = { x: move.to.x, z: move.to.z };
          pad.moving = null;
          delete pad.rec.moving;
          helpers.markEntityVisualChanged?.(entity);
          emit('audio:cue', { id: SETTLE_CUE, position: { x: entity.pos.x, z: entity.pos.z }, gain: 0.6 });
        }
      } else {
        // The bolted fixture remains at its marked spot between scripted moves.
        entity.pos.x = pad.spot.x;
        entity.pos.z = pad.spot.z;
        if (entity.vel) { entity.vel.x = 0; entity.vel.z = 0; }
      }
    }
  }

  function retirePad({ entity }, reason, st) {
    if (!entity || entity.alive === false) return;
    entity.alive = false;
    emit('entity:retired', {
      id: entity.id, occupantGeneration: entity.occupantGeneration,
      type: entity.type, pos: entity.pos ? { x: entity.pos.x, z: entity.pos.z } : null,
      reason: `floor-${reason}`, owner: FLOOR_OWNER, simTime: simTimeOf(st),
    });
  }

  /** The walls of a safe room are gone, and its pads go with them. */
  function closeRoom(room) {
    if (consent?.pad.rec.room === room) clearConsent();
    for (const pad of pads) {
      if (pad.rec.room !== room) continue;
      padsById.delete(pad.entity.id);
      retirePad(pad, 'room_closed', state);
    }
    pads = pads.filter((pad) => pad.rec.room !== room);
  }

  function teardown(reason) {
    const st = ctx && ctx.state;
    clearConsent();
    // Keep the same fixtures and stock until rearm. A combat discount ends at the bell.
    if (reason === 'wave_cleared' && armed?.wave > 1) {
      _applyPriceFactor(1);
      stockSafeRoom();
      return;
    }
    for (const pad of pads) retirePad(pad, reason, st);
    pads = [];
    padsById.clear();
    armed = null;
    pending = null;
    if (reason !== 'rearm' && reason !== 'wave_cleared') retireWallGun(reason);
    // A plain 'rearm' keeps the sale factor — the same round's pads come back at
    // sale prices; any real boundary restores the room's price book with them.
    if (reason !== 'rearm') priceFactor = 1;
    if (reason === 'run_ended' || reason === 'destroy' || reason === 'new_game') {
      crate = { spotIndex: 0, pulls: 0 };
      repairRack = { wave: null, left: SWARM_FLOOR_REPAIR_PER_ROUND };
    }
  }

  return {
    init() {
      if (!bus || typeof bus.on !== 'function') return;
      unsubs.push(bus.on(SWARM_FLOOR_ARM_REQUEST, _onArmRequested));
      unsubs.push(bus.on('pickup:collected', (p) => _onCollected(p)));
      unsubs.push(bus.on('run:awarded', _onAwarded));
      unsubs.push(bus.on('run:spent', (p) => _onSpent(p)));
      unsubs.push(bus.on('run:spendRejected', (p) => _onSpendRejected(p)));
      unsubs.push(bus.on('save:restoring', () => retireWallGun('save_restoring')));
      unsubs.push(bus.on('ship:appearanceChanged', ({ id }) => {
        if (id === state.playerId) refreshWeaponPadPreviews();
      }));
      // C01-05 — Everything Must Go's sale ask: the floor re-writes its own tills.
      unsubs.push(bus.on('swarm:floorSaleRequested', (p) => {
        _applyPriceFactor(p && p.factor);
      }));
    },
    arm,
    closeRoom,
    update,
    teardown,
    destroy() {
      teardown('destroy');
      for (const off of unsubs) if (typeof off === 'function') off();
      unsubs = [];
    },
    diagnostics() {
      return {
        armed: !!armed,
        pads: pads.map((pad) => ({
          padId: pad.rec.padId, kind: pad.rec.kind, price: pad.rec.price,
          pos: pad.entity && pad.entity.pos
            ? { x: pad.entity.pos.x, z: pad.entity.pos.z } : null,
          moving: !!pad.moving,
        })),
        crate: { ...crate },
        repairRack: { ...repairRack },
      };
    },
    // Test seams.
    get _armed() { return armed; },
    get _pads() { return pads; },
    get _crate() { return crate; },
  };
}

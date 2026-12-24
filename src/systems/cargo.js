import { runIds } from '../core/runIdentity.js';
import { receiveCinderglassPod } from '../features/cinderglassJob/ownerSeams.js';
import { ANVIL_ORCHARD } from '../data/anvilOrchard.js';
// Cargo system (ARCHITECTURE §0.6 single-writer, §0.12/§0.13 cargo shape, spec 02-mining-ores-cargo).
// Owns state.player.cargo = { slots:[{commodityId,qty}], slotCount, items:{[cmdtyId]:qty} (derived
// mirror), usedVolume, usedMass, capVolume, capMass } — CARGO-BUILD-1 slot-bag law (R22, 06 §5.5).
// SLOTS are the only hard admission cap; usedVolume/usedMass stay computed readouts for handling,
// customs and HUD. All cargo mutation funnels through addCargo/removeCargo so the items mirror and
// the usedVolume/usedMass caches never desync. The salvage bay joins the same shape.
import { COMMODITIES, COMMODITY_NAME_BY_ID } from '../data/commodities.js';
import { PERSISTENT_CARGO } from '../data/narrative.js';
import { resolveGovernedCombatSpeed } from '../core/flight/propulsionCatalog.js';
import {
  finiteWholePickupAmount,
  PICKUP_ACCEPTANCE_RETRY_S,
} from '../core/pickupAcceptance.js';
import { spawnJettisonedCargoPod, volatileThrowSpeedScale } from './lootShards.js';
import { KESSLER_SCALE } from '../data/kessler.js';
import { kesslerPadPosition } from './kesslerScaleWorksite.js';
import { getDerivedStats } from './shipSpec.js';
import { shipworksStationAccess } from './shipworksAccess.js';
import { TALLY_THREE, tallyThreeBody, tallyThreeSource, tallyThreeFingerprint } from '../data/tallyThree.js';
import { salvageBaySaleAllowsIllicit } from '../economy/stationMarketProfile.js';
import { isBlackFlagAdventure } from '../shipjack/model.js';
import { ensureCommittedIntents } from './cargoCustody.js';
import {
  acceptDeadDropLoad,
  collectDeadDropLoads,
  commitDeadDropStow,
  deadDropReturnLine,
  deadDropStowLine,
  deadDropWitnessLine,
  noteDeadDropWitness,
  openDeadDropCap,
  planDeadDropStow,
} from './boreDeadDrop.js';
import { counted, pluralWord } from '../core/numberFormat.js';
import {
  fillSlots,
  packItemsIntoSlots,
  slotCountForCargoCap,
  slotUnitsFit,
  unitsPerSlotForDef,
} from '../data/cargoSlots.js';
import { beginCargoClaims, isPersistentCargo, isUnsellableCargo, reservedCargoQuantity, sellableCargoQuantity,
  markDroppedFreight, recoverDroppedFreight, restoreDroppedFreight } from './cargoReservations.js';
import { entityIndexFresh } from '../core/entityQuery.js';
export {
  isPersistentCargo, isUnsellableCargo, releasableContractUnits,
  reservedCargoQty, reservedCargoQuantity, sellableCargoQty, sellableCargoQuantity,
} from './cargoReservations.js';


/** Explicit SF20-03 receiver intent. Source and payment owners commit before Massline retires. */
export function deliverTallyThreeCrate(state,quote,registry) {
  const source=tallyThreeSource(state),salvage=registry?.get('salvage'),economy=registry?.get('economy');
  if(source?.delivery)return economy?.settleTallyThreeDelivery(source.delivery)||{ok:false,reason:'receiver-unavailable'};
  const crate=tallyThreeBody(state,TALLY_THREE.worldRecordId),receiver=quote?.receiver;
  const player=state?.entities?.get(state.playerId);
  if(!crate||!player||player.alive===false||crate!==quote?.crate||crate.occupantGeneration!==quote.generation
    ||state.entities.get(crate.id)!==crate||!receiver||receiver.alive===false||state.entities.get(receiver.id)!==receiver
    ||receiver.type!=='station'||receiver.data?.stationId!==TALLY_THREE.homeStationId
    ||state.world?.currentSectorId!==TALLY_THREE.sectorId)return {ok:false,reason:'body-or-receiver-changed'};
  if(source?.extracted||tallyThreeFingerprint(source)!==quote.fingerprint)return {ok:false,reason:'claim-or-contents-changed'};
  if(source.claimId&&source.claimId!==TALLY_THREE.claimId)return {ok:false,reason:'claim-disputed'};
  const line=Object.values(state.combat?.attachments?.byId || {}).find(a=>a?.state==='active'
    &&a.ownerId===state.playerId&&a.targetId===crate.id&&a.defId==='tether_standard'
    &&a.ownerGeneration===player.occupantGeneration&&a.targetGeneration===crate.occupantGeneration);
  const nativeLine=line&&registry.get('physics')?._sg02CombatPhysics?.getAttachmentTelemetry({attachmentId:line.id,physicsHandle:line.physicsHandle,tick:state.tick});
  if(!line||!nativeLine)return {ok:false,reason:'player-custody-required'};
  const ring=Math.max(0,Number(receiver.data?.dockRadius)||Number(receiver.radius)||0)+TALLY_THREE.receiverMargin;
  if(Math.hypot(crate.pos.x-receiver.pos.x,crate.pos.z-receiver.pos.z)+crate.radius>ring)return {ok:false,reason:'crate-outside-receiver'};
  if(Math.hypot(player.pos.x-receiver.pos.x,player.pos.z-receiver.pos.z)>ring+80)return {ok:false,reason:'pilot-outside-receiver'};
  if(Math.hypot(crate.vel.x-receiver.vel.x,crate.vel.z-receiver.vel.z)>TALLY_THREE.maxDeliverySpeed)return {ok:false,reason:'relative-speed-too-high'};
  const current=economy?.quoteTallyThreeCrate(source);
  if(!current?.ok||current.quoteCr!==quote.quoteCr||current.qty!==quote.qty)return {ok:false,reason:'value-quote-changed'};
  const receipt={receiptId:'tally-three:'+TALLY_THREE.worldRecordId,sourceKey:TALLY_THREE.sourceKey,
    worldRecordId:TALLY_THREE.worldRecordId,stationId:TALLY_THREE.homeStationId,
    commodityId:'cmdty_salvage_electronics',qty:quote.qty,quoteCr:quote.quoteCr,
    claimId:source.claimId,manifestId:TALLY_THREE.manifestId,tick:state.tick};
  const settled=salvage?._settleTallyCrate({fingerprint:quote.fingerprint,receipt});
  if(!settled?.ok)return settled||{ok:false,reason:'source-unavailable'};
  registry.get('combat')?.kernel?.attachments?.breakAttachment(line,'accepted_delivery',state.playerId);
  const paid=economy.settleTallyThreeDelivery(settled.receipt);
  return paid.ok?paid:{...paid,custodyAccepted:true,paymentPending:true,receiptId:receipt.receiptId,qty:receipt.qty};
}

// Three authored opening shipments, not a general receipt/inventory service. The existing
// economy journal saves these fixed slots; traffic remains the manifest writer.
const BREAKWATER_FREIGHT_KINDS = new Set(['consignment', 'supply', 'defended_unload']);
const BREAKWATER_SECTOR = 'sector_ceres_belt';
const BREAKWATER_SITE = 'site_breakwater_spur';
const breakwaterFreightKey = kind => 'breakwater-cargo:' + kind;
const finiteFreightPose = e => [e?.pos?.x, e?.pos?.z, e?.vel?.x, e?.vel?.z].every(Number.isFinite);

// One uniqueness pass per freight context: the fallback carrier counts are
// built lazily once and shared by the entity/receiver checks in that context.
// A fresh context (the live commit re-read) always rebuilds them.
function freightOriginalChecker(state) {
  let carriers = null;
  const carrierCounts = () => {
    if (carriers) return carriers;
    const counts = new Map(), seen = new Set();
    const visit = (other) => {
      if (!other || other.alive === false || seen.has(other)) return;
      seen.add(other);
      const id = other.data?.worldRecordId;
      if (id) counts.set(id, (counts.get(id) || 0) + 1);
    };
    for (const other of state.entityList || []) visit(other);
    for (const other of state.entities.values()) visit(other);
    carriers = { counts, seen };
    return carriers;
  };
  return (entity) => {
    if (!entity || entity.alive !== true || entity.destroyed === true || !(entity.hull > 0)
      || !Number.isSafeInteger(entity.occupantGeneration) || entity.occupantGeneration < 1
      || state.entities?.get(entity.id) !== entity || !finiteFreightPose(entity)) return false;
    const id = entity.data?.worldRecordId;
    if (!id) return true;
    const index = state.entityIndex;
    if (entityIndexFresh(state) && index._indexedIds.size === state.entities.size
      && index.byWorldRecordId instanceof Map
      && index.byWorldRecordIdCount instanceof Map
      && (index.byWorldRecordIdCount.get(id) || 0) === 1
      && index.byWorldRecordId.get(id) === entity) return true;
    // During a repair, either view may still contain a second live carrier of any type.
    const { counts, seen } = carrierCounts();
    return (counts.get(id) || 0) - (seen.has(entity) ? 1 : 0) === 0;
  };
}

function breakwaterFreightContext(owner, request) {
  const state = owner.state, { kind } = request;
  const row = state.world?.breakwaterSpur;
  if (!BREAKWATER_FREIGHT_KINDS.has(kind) || typeof request.worldRecordId !== 'string'
    || !request.worldRecordId.startsWith('breakwater:' + BREAKWATER_SITE + ':') || request.worldRecordId.length > 200
    || state.world?.currentSectorId !== BREAKWATER_SECTOR
    || row?.commission?.status !== 'paid' || ['failed', 'degraded'].includes(row.phase)) return null;
  const consignment = kind === 'consignment', loose = kind !== 'defended_unload';
  const original = loose ? row.looseLoad : row.freight?.hauler;
  if (!original || original.entityId !== request.entityId || original.generation !== request.generation
    || original.worldRecordId !== request.worldRecordId) return null;
  if (consignment ? row.charter !== 'bonded' || row.bonded?.bond?.status !== 'posted'
    || row.bonded?.job?.status !== 'open' || original.kind !== 'consignment' || original.status !== 'in_transit'
    : kind === 'supply' ? row.charter !== 'cooperative' || row.coop?.jobs?.supply?.status !== 'open'
      || original.kind !== 'supply' || !['waiting', 'in_transit'].includes(original.status)
    : row.charter !== 'cooperative' || row.coop?.jobs?.defend?.status !== 'scheduled'
      || original.purpose !== 'defended_unload' || original.phase !== 'approach') return null;
  const entity = state.entities?.get(request.entityId), receiver = state.entities?.get(request.receiverId);
  const uniqueOriginal = freightOriginalChecker(state);
  if (!uniqueOriginal(entity) || !uniqueOriginal(receiver)
    || entity === receiver || entity.data?.worldRecordId !== request.worldRecordId
    || entity.data.persistenceOwner !== (loose ? 'breakwaterSpur' : 'worldRecords')
    || entity.occupantGeneration !== request.generation
    || receiver.occupantGeneration !== request.receiverGeneration) return null;
  const record = state.world.records?.byId?.[request.worldRecordId];
  if (record && (record.alive === false || ['destroyed', 'defeated'].includes(record.outcome))) return null;
  const destinationId = consignment ? 'station_beltout' : BREAKWATER_SITE;
  if (consignment ? receiver.type !== 'station' || receiver.data?.stationId !== destinationId
    : receiver.data?.siteId !== destinationId || receiver.data?.siteRole !== 'freight_receiver') return null;
  const manifest = entity.data.cargoManifest, line = manifest?.lines?.[0];
  const manifestId = `breakwater:${kind}:${request.worldRecordId}`;
  if (manifest?.manifestId !== manifestId || manifest.lotId !== manifestId
    || manifest.destinationId !== destinationId || manifest.custody?.holderId !== request.worldRecordId
    || manifest.acceptedReceiptId || !Array.isArray(manifest.lines) || manifest.lines.length !== 1
    || !line || !Object.hasOwn(VOL, line.commodityId) || !Number.isSafeInteger(line.qty)
    || line.qty < 1 || line.qty > 100000 || manifest.totalQty !== line.qty) return null;
  const rows = (state.traffic?.freighters || []).filter(r => r?.id === entity.id || r?.worldRecordId === request.worldRecordId);
  if (rows.length > 1 || rows[0] && (rows[0].id !== entity.id
    || rows[0].worldRecordId !== request.worldRecordId || rows[0].manifest !== manifest)) return null;
  const native = owner.registry?.get('physics')?._sg02;
  if (native?.records?.get(entity.id)?.entity !== entity || native.records.get(receiver.id)?.entity !== receiver
    || native.records.get(receiver.id).body?.isFixed() !== true) return null;
  const links = Object.values(state.combat?.attachments?.byId || {})
    .filter(a => a?.state === 'active' && (a.targetId === entity.id || a.ownerId === entity.id));
  if (loose) {
    const link = links[0], joint = link && native.attachments?.get(String(link.id));
    if (links.length !== 1 || !['tether_standard', 'attachment_transport_clamp', 'attachment_salvage_clamp'].includes(link?.defId)
      || link.ownerId !== receiver.id || link.targetId !== entity.id || link.controllerId != null
      || link.ownerGeneration !== receiver.occupantGeneration || link.targetGeneration !== entity.occupantGeneration
      || !joint || joint.ownerEntity !== receiver || joint.targetEntity !== entity
      || joint.ownerLife !== receiver.occupantGeneration || joint.targetLife !== entity.occupantGeneration
      || !native.getAttachmentTelemetry({ attachmentId: link.id, physicsHandle: link.physicsHandle })) return null;
  } else {
    const entry = state.npcJobs?.byId?.[request.jobId], job = entry?.job;
    const waypoint = job?.route?.[job.routeIndex];
    if (links.length || entity.type !== 'ship' || !request.jobId || original.jobId !== request.jobId
      || row.coop.jobs.defend.haulerJobId !== request.jobId || entity.data.jobId !== request.jobId
      || entry?.entityId !== entity.id || entry.entityRef !== entity || entry.worldRecordId !== request.worldRecordId
      || entry.sectorId !== BREAKWATER_SECTOR || entry.control || job?.id !== request.jobId
      || job.kind !== 'hauler' || job.corrupt || job.materialized !== true || job.phase !== 'unload'
      || job.routeIndex !== job.route.length - 1 || waypoint?.id !== 'dest:' + BREAKWATER_SITE
      || !Number.isFinite(waypoint.pos?.x) || !Number.isFinite(waypoint.pos?.z)
      || Math.hypot(waypoint.pos.x - (receiver.pos.x - Math.sin(receiver.rot || 0) * 38), waypoint.pos.z - (receiver.pos.z - Math.cos(receiver.rot || 0) * 38)) > 1) return null;
  }
  // Real custody/job authority is required above; reach alone never completes a shipment.
  const reach = consignment ? Math.min(90, Math.max(0, Number(receiver.data?.dockRadius) || 0) + 20) : kind === 'defended_unload' ? 60 : 40;
  if (!(entity.radius > 0) || Math.hypot(entity.pos.x - receiver.pos.x, entity.pos.z - receiver.pos.z) + entity.radius > reach
    || Math.hypot(entity.vel.x - receiver.vel.x, entity.vel.z - receiver.vel.z) > 4) return null;
  return { row, original, entity, receiver, manifest, rec: rows[0] || null, destinationId,
    commodityId: line.commodityId, qty: line.qty };
}

// Fixed Breakwater draws also commit the exact authored receiving state. An arbitrary
// callback here would reopen the half-draw/Save boundary this transaction eliminates.
const BREAKWATER_MATERIALS = Object.freeze({
  commission: Object.freeze([{ commodityId: 'cmdty_scrap_metal', qty: 4 },
    { commodityId: 'cmdty_salvage_electronics', qty: 1 }]),
  scrap: Object.freeze([{ commodityId: 'cmdty_scrap_metal', qty: 8 }]),
});

function writableFreightFields(object, fields) {
  if (!object || ![Object.prototype, null].includes(Object.getPrototypeOf(object))) return false;
  return fields.every(key => {
    const d = Object.getOwnPropertyDescriptor(object, key);
    return d ? 'value' in d && d.writable : Object.isExtensible(object);
  });
}

// commodityId -> { volPerU, massPerU } lookup, built once from the static registry.
const VOL = Object.create(null);
const MASS = Object.create(null);
const LEGALITY = Object.create(null);
const STACK = Object.create(null);
for (const c of COMMODITIES) { VOL[c.id] = c.volPerU; MASS[c.id] = c.massPerU; LEGALITY[c.id] = c.legality; STACK[c.id] = c.stack; }
// Receipt copy needs the player-facing name (the mechanic voice uses the same registry).
function commodityName(commodityId) {
  return COMMODITY_NAME_BY_ID.get(commodityId) || String(commodityId || '');
}
const PERSISTENT_FOOTPRINT = new Map(PERSISTENT_CARGO.map((c) => [c.id, { vol: 0, mass: c.mass, persistent: true, stack: 1 }]));
const JETTISON_POD_RADIUS = 3;
const JETTISON_EJECT_SPEED = 60;
const JETTISON_CLEARANCE = 4;
const JETTISON_PICKUP_EMBARGO_S = 2;
export const HOT_DOCK_CRUISE_FRACTION = 0.2;
export const HOT_DOCK_MAX_PODS = 2;

// One commodity the mechanic can name. A later dock with no new spill deletes it,
// so the same sentence is not spoken again.
function clearDockSpill(state) {
  const cargo = state && state.player && state.player.cargo;
  if (cargo && Object.prototype.hasOwnProperty.call(cargo, 'dockSpill')) delete cargo.dockSpill;
}

function writeDockSpill(state, commodityId, count) {
  const cargo = state && state.player && state.player.cargo;
  if (!cargo) return;
  const qty = Math.floor(Number(count) || 0);
  if (typeof commodityId !== 'string' || !commodityId || qty <= 0) {
    clearDockSpill(state);
    return;
  }
  cargo.dockSpill = { commodityId, count: qty };
}

function volumePerUnit(def) {
  return def.persistent ? 0 : (def.vol > 0 ? def.vol : 1);
}

/** Per-unit hold footprint for a commodity — the same resolution and volume law addCargo's
    acceptance math uses. Exported for quote paths that must predict what the hold takes. */
export function cargoUnitVolume(state, commodityId) {
  const def = defOf(state, commodityId);
  return def ? volumePerUnit(def) : 1;
}

// ---- CARGO-BUILD-1: the slot bag --------------------------------------------------------------
// `cargo.slots` is a dense list of stacks [{commodityId, qty}] and `cargo.slotCount` the bag's
// bound, derived from the hull cargoCap (slotCountForCargoCap). Entries beyond slotCount are the
// over-cap tail: they stay aboard, block all adds, and drain first on removal. `cargo.items`
// remains the commodity→total mirror every read site consumes; only this module writes either.

/** Units of `commodityId` one slot holds (20 ordinary / 10 bulky / 1 never-stack). */
export function unitsPerSlotFor(state, commodityId) {
  const def = defOf(state, commodityId);
  return def ? unitsPerSlotForDef(def) : 20;
}

/** Lazy slot adoption: legacy holds ({items} only) pack once into slots; nothing is dropped,
 *  so an over-cap legacy load becomes the over-cap tail rather than being deleted. */
export function ensureSlots(state, cargo) {
  if (!cargo) return null;
  if (!Number.isFinite(cargo.slotCount) || cargo.slotCount <= 0) {
    cargo.slotCount = slotCountForCargoCap(cargo.capVolume);
  }
  if (!Array.isArray(cargo.slots)) {
    cargo.slots = packItemsIntoSlots(cargo.items || {}, (id) => unitsPerSlotFor(state, id));
  }
  return cargo;
}

/** Rebuild the derived items mirror from the slot list. */
export function syncItemsFromSlots(cargo) {
  const items = {};
  if (Array.isArray(cargo.slots)) {
    for (const s of cargo.slots) {
      if (s && s.qty > 0 && typeof s.commodityId === 'string') {
        items[s.commodityId] = (items[s.commodityId] || 0) + s.qty;
      }
    }
  }
  cargo.items = items;
  return items;
}

/** True while the bag carries more stacks than it has slots (migration, module loss). */
export function cargoOverCapacity(cargo) {
  return !!(cargo && Array.isArray(cargo.slots)
    && cargo.slots.length > (Number(cargo.slotCount) || 0));
}

/** Empty in-bag slots on a hold record — stacks beyond the bound sit in the over-cap tail. */
export function cargoFreeSlotCount(cargo) {
  if (!cargo || !Array.isArray(cargo.slots) || !(cargo.slotCount > 0)) return 0;
  return Math.max(0, Math.floor(cargo.slotCount) - Math.min(cargo.slots.length, Math.floor(cargo.slotCount)));
}

/** The ONE admission helper (packet Part A): how many more units of `commodityId` the hold
 *  accepts right now — partial in-bag stacks first, then empty slots. Over-cap → 0. Persistent
 *  story items can never be refused, so they report Infinity and land as the over-cap tail. */
export function slotFitFor(state, commodityId) {
  const cargo = state && state.player && state.player.cargo;
  const def = defOf(state, commodityId);
  if (!cargo || !def) return 0;
  if (def.persistent) return Infinity;
  // A route preview may inspect a legacy hold before the first transaction.
  // Pack only that case on a copy. Ordinary slot reads stay allocation-free.
  const slots = Array.isArray(cargo.slots) && Number.isFinite(cargo.slotCount) && cargo.slotCount > 0
    ? cargo : ensureSlots(state, { ...cargo });
  return slotUnitsFit(slots.slots, slots.slotCount, commodityId, unitsPerSlotForDef(def));
}

/** Minimum slots the current contents need once consolidated — the refit/berth "does the
 *  cargo fit the smaller hold" gate, counted the way the bag actually packs. */
export function slotsNeededForHold(state, cargoLike) {
  const cargo = cargoLike || (state && state.player && state.player.cargo);
  if (!cargo || !Array.isArray(cargo.slots)) return 0;
  const totals = new Map();
  for (const s of cargo.slots) {
    if (s && s.qty > 0) totals.set(s.commodityId, (totals.get(s.commodityId) || 0) + s.qty);
  }
  let need = 0;
  for (const [id, qty] of totals) need += Math.ceil(qty / unitsPerSlotFor(state, id));
  return need;
}

/** Read-side bag description so one screen can show cargo, unfitted gear and salvage alike. */
export function bagSections(state) {
  const p = state && state.player;
  const cargo = ensureSlots(state, p && p.cargo);
  const gear = Array.isArray(p && p.moduleInventory) ? p.moduleInventory : [];
  const bay = ensureBaySlots(state, p);
  return {
    cargo: {
      slots: cargo ? cargo.slots : [],
      slotCount: cargo ? cargo.slotCount : 0,
      freeSlots: cargoFreeSlotCount(cargo),
      overCapacity: cargoOverCapacity(cargo),
    },
    gear: { slots: gear.map((m) => ({ kind: 'module', defId: m && m.defId, instanceId: m && m.instanceId })), slotCount: null },
    salvage: bay ? { slots: bay.slots, slotCount: bay.slotCount, freeSlots: cargoFreeSlotCount(bay) } : null,
  };
}

// Resolve per-unit footprint, preferring a runtime content registry if one was loaded.
function defOf(state, id) {
  const reg = state && state.content && state.content.commodities;
  if (reg) {
    const c = Array.isArray(reg) ? reg.find((x) => x.id === id) : reg[id];
    if (c) return { vol: c.volPerU, mass: c.massPerU, legality: c.legality, basePrice: c.basePrice, stack: c.stack };
  }
  const staticDef = id in VOL ? { vol: VOL[id], mass: MASS[id], legality: LEGALITY[id], basePrice: BASE_PRICE[id], stack: STACK[id] } : null;
  if (staticDef) return staticDef;
  if (PERSISTENT_FOOTPRINT.has(id)) return PERSISTENT_FOOTPRINT.get(id);
  return null;
}

/** A stopped pilot can set their own freight down on the existing open Scale 4 deck.
 *  This is a pure read owned by cargo's jettison path — it never spawns, moves,
 *  weighs or collects a body; it only plans gentle set-down poses or a refusal. */
export function kesslerCargoRelease(state, player, radius, clearance, count = 1, firstSlot = 0) {
  if (!state || state.mode !== 'flight' || state.ui?.docked || state.player?.flags?.docked
      || state.physicsVenue?.active || !['adventure', 'campaign', undefined, null, ''].includes(state.run?.kind)
      || state.world?.currentSectorId !== KESSLER_SCALE.sectorId
      || !player?.alive || state.entities?.get(state.playerId) !== player
      || ![player.pos?.x, player.pos?.z, player.vel?.x, player.vel?.z, player.radius, radius, clearance].every(Number.isFinite)
      || player.radius < 0 || radius <= 0 || clearance < 0
      || Math.hypot(player.vel.x, player.vel.z) > 2) return null;
  const pad = kesslerPadPosition(), reach = player.radius + radius + clearance;
  // Keep the whole hull-side release and its two-second pickup embargo inside the
  // open measuring volume, irrespective of facing. Tight/oversized approaches refuse
  // rather than silently turning an expected gentle release into a fast dump.
  const distance = Math.hypot(player.pos.x - pad.x, player.pos.z - pad.z);
  if (distance > KESSLER_SCALE.padRadius) return null;
  if (distance + reach + radius + 10 > KESSLER_SCALE.padRadius) return { blocked: true, reason: 'clearance' };
  if (!Number.isSafeInteger(count) || count < 1 || count > 17
    || !Number.isSafeInteger(firstSlot) || firstSlot < 0 || firstSlot >= count) return { blocked: true };
  const rot = Number.isFinite(player.rot) ? player.rot : 0;
  const fx = Math.cos(rot), fz = Math.sin(rot);
  // Mixed rich/plain lots remain distinct pods. Fan them beside the aft release,
  // never at a common point or at the scale center. All slots are checked before
  // the cargo owner removes a single unit. Before each admission the owner checks
  // the remaining slots again, after synchronous cargo/spawn callbacks have run.
  // A tiny extra gap keeps diagonal world-coordinate roundoff from
  // making an already admitted neighbor appear inside the exact clearance edge.
  const spacing = radius * 2 + clearance + 1e-4;
  const positions = Array.from({ length: count }, (_, i) => {
    const across = (i === 0 ? 0 : Math.ceil(i / 2) * (i % 2 ? 1 : -1)) * spacing;
    return { x: player.pos.x - fx * reach - fz * across, z: player.pos.z - fz * reach + fx * across };
  });
  const bodies = [...(state.entityList || []), ...(state.world?.dressing?.rows || [])];
  const blocked = positions.slice(firstSlot).some(pos => Math.hypot(pos.x - pad.x, pos.z - pad.z) + radius + 10 > KESSLER_SCALE.padRadius
    || bodies.some(e => e && e !== player && e.alive !== false && e.physicsBody !== false
      && (e.collides !== false || e.data?.jettisonedCargo === true)
      && Number.isFinite(e.pos?.x) && Number.isFinite(e.pos?.z) && Number.isFinite(e.radius) && e.radius > 0
      && Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z) < e.radius + radius + clearance));
  return { blocked, positions, ejectSpeed: 2 };
}

/** The lot a flight jettison dumps.
 *  A held explicit focus is that lot, or a refusal when the lot is sealed.
 *  Another dumpable lot is the default only when no held focus was chosen.
 */
export function selectedJettisonLot(state) {
  const cargo = state && state.player && state.player.cargo;
  const items = cargo && cargo.items;
  if (!items || typeof items !== 'object') return null;
  const fromHold = typeof cargo.selectedId === 'string' && cargo.selectedId ? cargo.selectedId : '';
  const fromUi = !fromHold && state.ui && typeof state.ui.selectedCommodityId === 'string'
    ? state.ui.selectedCommodityId
    : '';
  const focus = fromHold || fromUi;
  // One claim pass for the whole selection read; discarded on return.
  const claimsCtx = beginCargoClaims();
  // An explicit fully sealed or persistent lot is a refusal. Do not substitute a different good.
  // A lot that still has unreserved units dumps those units, not a neighbor.
  if (focus && Number(items[focus]) > 0) {
    return sellableCargoQuantity(state, focus, claimsCtx) > 0 ? focus : null;
  }
  const ids = Object.keys(items)
    .filter((id) => Number(items[id]) > 0 && sellableCargoQuantity(state, id, claimsCtx) > 0)
    .sort();
  return ids[0] || null;
}

function jettisonRefusalText(state) {
  const items = state && state.player && state.player.cargo && state.player.cargo.items;
  if (!items || typeof items !== 'object') return 'Hold is empty';
  const held = Object.keys(items).some((id) => Number(items[id]) > 0);
  return held ? 'That lot is sealed — it stays aboard' : 'Hold is empty';
}

// Exported addCargo/removeCargo calls need their state-local bus without relying on whichever
// system instance initialized most recently. Bindings are weakly keyed by state so isolated
// runtimes cannot cross-talk and disposed states do not stay alive through this module.
const stateBindings = new WeakMap();
const ownerBindings = new WeakMap();

function detachBinding(binding) {
  if (!binding) return;
  for (const unsubscribe of binding.unsubs || []) {
    if (typeof unsubscribe === 'function') unsubscribe();
  }
  binding.unsubs.length = 0;
  if (stateBindings.get(binding.state) === binding) stateBindings.delete(binding.state);
  const owned = ownerBindings.get(binding.owner);
  if (owned) {
    owned.delete(binding);
    if (owned.size === 0) ownerBindings.delete(binding.owner);
  }
  if (binding.owner && binding.owner._binding === binding) {
    binding.owner._binding = null;
    binding.owner._unsubs = [];
  }
}

function attachBinding(state, bus, owner) {
  const existingBindings = ownerBindings.get(owner);
  if (existingBindings) {
    for (const binding of [...existingBindings]) detachBinding(binding);
  }
  const prior = stateBindings.get(state);
  if (prior) detachBinding(prior);
  const binding = {
    state,
    bus,
    owner,
    unsubs: [],
    dirty: false,
    massDirty: false,
  };
  stateBindings.set(state, binding);
  let owned = ownerBindings.get(owner);
  if (!owned) {
    owned = new Set();
    ownerBindings.set(owner, owned);
  }
  owned.add(binding);
  return binding;
}

function subscribe(binding, event, handler) {
  if (!binding || !binding.bus || typeof binding.bus.on !== 'function') return;
  const unsubscribe = binding.bus.on(event, handler);
  if (typeof unsubscribe === 'function') binding.unsubs.push(unsubscribe);
  else if (typeof binding.bus.off === 'function') {
    binding.unsubs.push(() => binding.bus.off(event, handler));
  }
}

function busForState(state) {
  const binding = state && typeof state === 'object' ? stateBindings.get(state) : null;
  return binding && binding.bus && typeof binding.bus.emit === 'function' ? binding.bus : null;
}

function collectLooseModules(state, defId, count) {
  if (!Array.isArray(state.player.moduleInventory)) state.player.moduleInventory = [];
  const inventory = state.player.moduleInventory;
  const ids = runIds(state);
  let next = BigInt(ids.module);
  // Inventory-only imports can bring their own ids. Rebase once per pickup batch.
  for (const item of inventory) {
    const match = /^mi_(\d+)$/.exec(item?.instanceId);
    if (!match) continue;
    const number = BigInt(match[1]);
    if (number >= next) next = number + 1n;
  }
  for (let i = 0; i < count; i++) inventory.push({ instanceId: 'mi_' + next++, defId });
  ids.module = String(next);
}

function emitChanged(state, cargo) {
  const bus = busForState(state);
  if (bus) bus.emit('cargo:changed', { cargo, usedU: cargo.usedVolume, massT: cargo.usedMass });
}

/** Content compares for recompute's quiet path — slots/items/richLots are rebuilt each pass,
 *  so identity never says anything. */
function sameStackList(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const sa = a[i], sb = b[i];
    if (!sa !== !sb || (sa && (sa.commodityId !== sb.commodityId || sa.qty !== sb.qty))) return false;
  }
  return true;
}
function sameItemsMap(a, b) {
  if (!a || !b) return a === b;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}
function sameRichLots(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return false;
  }
  return true;
}

function richLotSource(source, commodityId, qty) {
  if (!source || typeof source !== 'object') return null;
  const opportunityId = typeof source.richOpportunityId === 'string' && source.richOpportunityId
    ? source.richOpportunityId
    : typeof source.opportunityId === 'string' && source.opportunityId ? source.opportunityId : null;
  const provenanceId = typeof source.provenanceId === 'string' && source.provenanceId
    ? source.provenanceId : null;
  const explicitLotId = typeof source.lotId === 'string' && source.lotId ? source.lotId : null;
  if (!opportunityId && !provenanceId && !explicitLotId) return null;
  const sourceQty = source.richQty != null ? source.richQty
    : source.lotQty != null ? source.lotQty : qty;
  const amount = Math.max(0, Math.floor(Number(sourceQty) || 0));
  if (amount <= 0) return null;
  const lotId = explicitLotId || `rich-lot:${opportunityId}`;
  return {
    lotId,
    commodityId,
    qty: amount,
    ...(opportunityId ? {
      richOpportunityId: opportunityId,
      richBonusU: Math.max(0, Math.floor(Number(source.richBonusU) || 0)),
    } : {}),
    ...(provenanceId ? { provenanceId } : {}),
    ...(source.sourceKind ? { sourceKind: String(source.sourceKind) } : {}),
    ...(source.sourcePoiId ? { sourcePoiId: String(source.sourcePoiId) } : {}),
    ...(source.recordId ? { recordId: String(source.recordId) } : {}),
    ...(source.choiceId ? { choiceId: String(source.choiceId) } : {}),
    ...(source.fieldId != null ? { fieldId: String(source.fieldId) } : {}),
    ...(source.activityObjectSlotId != null ? { activityObjectSlotId: String(source.activityObjectSlotId) } : {}),
    ...(source.richResolution || source.resolution
      ? { resolution: source.richResolution || source.resolution }
      : {}),
    ...(typeof source.legalStatus === 'string' && source.legalStatus
      ? { legalStatus: source.legalStatus }
      : {}),
    // fh2-u-ore-purity: a mined lot's purity (0..1 share of its batch) rides the lot so the
    // claim refinery can scale yield. Absent on pre-purity lots — readers default neutral.
    ...(source.purity != null && Number.isFinite(Number(source.purity))
      ? { purity: Math.max(0, Math.min(1, Number(source.purity))) }
      : {}),
    sourceOwner: source.sourceOwner || (source.claimedByKind === 'npc' ? 'npc' : 'player'),
  };
}

function appendRichLot(cargo, source, commodityId, qty) {
  const lot = richLotSource(source, commodityId, qty);
  if (!lot) return;
  lot.qty = Math.min(lot.qty, qty);
  if (!Array.isArray(cargo.richLots)) cargo.richLots = [];
  const existing = cargo.richLots.find((row) => row && row.lotId === lot.lotId && row.commodityId === commodityId);
  if (existing) {
    const prevQty = existing.qty;
    existing.qty += lot.qty;
    if (lot.purity != null) {
      const prevPurity = existing.purity != null ? existing.purity : lot.purity;
      existing.purity = existing.qty > 0
        ? (prevPurity * prevQty + lot.purity * lot.qty) / existing.qty : lot.purity;
    }
    if (existing.legalStatus == null && lot.legalStatus != null) existing.legalStatus = lot.legalStatus;
    return;
  }
  cargo.richLots.push(lot);
}

function decrementRichLots(cargo, commodityId, qty) {
  if (!Array.isArray(cargo.richLots) || qty <= 0) return;
  let remaining = qty;
  for (const lot of cargo.richLots) {
    if (remaining <= 0) break;
    if (!lot || lot.commodityId !== commodityId || !(lot.qty > 0)) continue;
    const used = Math.min(remaining, lot.qty);
    lot.qty -= used;
    remaining -= used;
  }
  cargo.richLots = cargo.richLots.filter((lot) => lot && lot.qty > 0);
}

function richLotSourcesForQty(cargo, commodityId, qty) {
  if (!Array.isArray(cargo.richLots) || qty <= 0) return [];
  const allocations = [];
  let remaining = qty;
  for (const lot of cargo.richLots) {
    if (remaining <= 0) break;
    if (!lot || lot.commodityId !== commodityId || !(lot.qty > 0)) continue;
    const richQty = Math.min(remaining, lot.qty);
    allocations.push({ ...lot, richQty });
    remaining -= richQty;
  }
  return allocations;
}

/** Add `qty` units of `commodityId` to the player hold. Clamps to remaining SLOTS (the only
 *  hard admission cap): partial in-bag stacks fill first, then empty slots. Persistent story
 *  items can never be refused — they land as the over-cap tail if the bag is already full.
 *  Updates the usedVolume/usedMass caches incrementally (so back-to-back adds in one tick respect
 *  the cap and the emitted totals are accurate). Returns the amount actually accepted. */
export function addCargo(state, commodityId, qty, lotSource = null) {
  const cargo = state.player.cargo;
  const def = defOf(state, commodityId);
  const requested = finiteWholePickupAmount(qty);
  if (!def || requested <= 0 || !cargo) return 0;
  ensureSlots(state, cargo);
  const ups = unitsPerSlotForDef(def);
  const fit = def.persistent ? requested
    : slotUnitsFit(cargo.slots, cargo.slotCount, commodityId, ups);
  const accepted = Math.max(0, Math.min(requested, fit));
  if (accepted > 0) {
    fillSlots(cargo.slots, cargo.slotCount, commodityId, accepted, ups, { overflow: !!def.persistent });
    syncItemsFromSlots(cargo);
    cargo.usedVolume += accepted * volumePerUnit(def);
    cargo.usedMass += accepted * def.mass;
    if (lotSource) appendRichLot(cargo, lotSource, commodityId, accepted);
    emitChanged(state, cargo);
  }
  const bus = busForState(state);
  if (accepted < requested && bus) bus.emit('cargo:full', { commodityId });
  return accepted;
}

// ---- Salvage bay (hull-burst overhaul slice D, design doc section 7.5; flag combat.salvageBay) ----------------------
// The player's own KILL loot lands in a separate store instead of the trade hold: the hold keeps its trade and
// mining role, and the pilot never weighs loot against pack space. The bay auto-fills, is written only here, and
// its contents are cashed in when the player docks (the scrap rate) through the economy owner. When the bay is full a
// pickup is refused as usual and mining converts the remainder to credits (arcade overflow).
// state.player.salvageBay = { items:{[cmdtyId]:qty}, usedVolume }, created lazily (absent until the first pickup, so a
// player who never fights, and the frozen 47-A profile, carry no new field).
export const SALVAGE_BAY = Object.freeze({
  capMult: 5,       // bay volume = this x the ordinary hold...
  capFloor: 600,    // ...but never less than this, so a small hull still has a usable bay
  saleRate: 0.6,    // share of a commodity's reference price the dock pays (the doc's 60% scrap placeholder)
});
const BASE_PRICE = Object.create(null);
for (const c of COMMODITIES) BASE_PRICE[c.id] = Number.isFinite(c.basePrice) ? c.basePrice : 0;

export function salvageBayCap(state) {
  const hold = Number(state && state.player && state.player.cargo && state.player.cargo.capVolume) || 0;
  return Math.max(SALVAGE_BAY.capFloor, hold * SALVAGE_BAY.capMult);
}

/** The bay joins the same slot shape as the hold (CARGO-BUILD-1): its bound derives from the
 *  bay's volume cap through the one slot law, so a small hull keeps a usable bay. */
export function salvageBaySlotCount(state) {
  return slotCountForCargoCap(salvageBayCap(state));
}

function ensureBaySlots(state, player) {
  if (!player || !player.salvageBay || typeof player.salvageBay !== 'object') return null;
  const bay = player.salvageBay;
  bay.slotCount = salvageBaySlotCount(state);
  if (!Array.isArray(bay.slots)) {
    bay.slots = packItemsIntoSlots(bay.items || {}, (id) => unitsPerSlotFor(state, id));
  }
  return bay;
}

/** What the UI shows: { used, cap, units, summary? } or null when the bay has never held anything. Pure. */
export function salvageBayReading(state) {
  const bay = state && state.player && state.player.salvageBay;
  if (!bay) return null;
  let units = 0;
  for (const id in bay.items) units += Number(bay.items[id]) || 0;
  const reading = { used: Math.round(Number(bay.usedVolume) || 0), cap: Math.round(salvageBayCap(state)), units };
  // Read only. Same id sort as cash-in, so the tip does not follow insertion order.
  if (units > 0 && bay.items) {
    const parts = [];
    for (const id of Object.keys(bay.items).sort()) {
      const qty = Number(bay.items[id]);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      parts.push(`${commodityName(id)}: ${qty}`);
    }
    if (parts.length) reading.summary = parts.join(', ');
  }
  return reading;
}

function ensureBay(state) {
  const player = state.player;
  if (!player.salvageBay || typeof player.salvageBay !== 'object') {
    player.salvageBay = { slots: [], slotCount: salvageBaySlotCount(state), items: {}, usedVolume: 0 };
  }
  const bay = ensureBaySlots(state, player);
  if (!bay.items || typeof bay.items !== 'object') syncItemsFromSlots(bay);
  return bay;
}

/** Add kill loot to the salvage bay. Clamps to the bay's remaining slots. Returns the amount accepted. */
export function addSalvage(state, commodityId, qty) {
  const def = defOf(state, commodityId);
  const requested = finiteWholePickupAmount(qty);
  if (!def || requested <= 0) return 0;
  const volPerU = volumePerUnit(def);
  const bay = ensureBay(state);
  const ups = unitsPerSlotForDef(def);
  const fit = slotUnitsFit(bay.slots, bay.slotCount, commodityId, ups);
  const accepted = Math.max(0, Math.min(requested, fit));
  if (accepted > 0) {
    fillSlots(bay.slots, bay.slotCount, commodityId, accepted, ups);
    syncItemsFromSlots(bay);
    bay.usedVolume = (Number(bay.usedVolume) || 0) + accepted * volPerU;
    const bus = busForState(state);
    if (bus) bus.emit('salvage:changed', { used: Math.round(bay.usedVolume), cap: Math.round(salvageBayCap(state)) });
  }
  return accepted;
}

/** Quote legal scrap using the same active commodity registry and rounding as dock cash-in. */
export function salvageScrapValue(state, commodityId, qty) {
  const def = defOf(state, commodityId);
  const units = finiteWholePickupAmount(qty);
  const price = Number(def?.basePrice);
  if (!def || (def.legality && def.legality !== 'legal') || units <= 0
      || !Number.isFinite(price) || price <= 0) return 0;
  const value = Math.floor(units * price * SALVAGE_BAY.saleRate);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

/** Empty the bay and say what it was worth at the scrap rate. Returns { units, credits, lots } or null when empty. */
export function cashInSalvage(state, { includeIllicit = false } = {}) {
  const bay = state && state.player && state.player.salvageBay;
  if (!bay || !bay.items) return null;
  let units = 0;
  let credits = 0;
  const lots = [];
  const balance = Number(state.player?.credits);
  const receivingRoom = Number.MAX_SAFE_INTEGER - Math.max(0, Number.isFinite(balance) ? Math.round(balance) : 0);
  for (const id of Object.keys(bay.items).sort()) {
    const qty = Math.floor(Number(bay.items[id]) || 0);
    if (qty <= 0) continue;
    const def = defOf(state, id);
    if (!includeIllicit && def?.legality && def.legality !== 'legal') continue;
    const price = Number(def?.basePrice);
    // A custom/content-loaded find is valued by the same active registry as its footprint.
    // Unknown pricing keeps custody in the bay until the content can settle it.
    if (!Number.isFinite(price) || price <= 0) continue;
    const value = Math.floor(qty * price * SALVAGE_BAY.saleRate);
    if (!Number.isSafeInteger(value) || value <= 0) continue;
    if (value > receivingRoom - credits) continue;
    units += qty;
    credits += value;
    lots.push({ commodityId: id, qty, credits: value });
    delete bay.items[id];
  }
  // The slot list owns the bay: repack whatever the sale left behind so slots and the
  // items mirror tell the same story.
  bay.slots = packItemsIntoSlots(bay.items, (id) => unitsPerSlotFor(state, id));
  bay.usedVolume = Object.entries(bay.items).reduce((volume, [id, qty]) =>
    volume + Math.max(0, Math.floor(Number(qty) || 0)) * volumePerUnit(defOf(state, id) || {}), 0);
  if (units <= 0) return null;
  return { units, credits, lots };
}

// The dock receipt's own words (words-receipt-counts): "1 units" could not happen. Each line
// is a whole singular or plural sentence, and the money reads grouped like every other
// credit receipt on the station screens (25,000, not 25000). Pure text — exported so the
// focused test can read exactly what the dock says.
export function salvageCashInLine(units, credits) {
  const n = Math.max(0, Math.floor(Number(units) || 0));
  const cr = Math.max(0, Math.round(Number(credits) || 0)).toLocaleString('en-US');
  return n === 1
    ? `Salvage bay cashed in: 1 unit for ${cr} cr.`
    : `Salvage bay cashed in: ${n} units for ${cr} cr.`;
}

export function restrictedSalvageLine(units) {
  const n = Math.max(0, Math.floor(Number(units) || 0));
  return n === 1
    ? 'Restricted salvage stays in your bay: 1 unit. Lawful docks won\'t buy it.'
    : `Restricted salvage stays in your bay: ${n} units. Lawful docks won't buy it.`;
}

export function unvaluedSalvageLine(units) {
  const n = Math.max(0, Math.floor(Number(units) || 0));
  return n === 1
    ? 'Salvage remains in your bay: 1 unit could not be valued or paid.'
    : `Salvage remains in your bay: ${n} units could not be valued or paid.`;
}

/** Canonical bay custody removal for the customs owner. */
export function removeSalvageBayCargo(state, commodityId, requested) {
  const bay = state.player?.salvageBay, def = defOf(state, commodityId);
  if (!bay || !def) return 0;
  ensureBaySlots(state, state.player);
  if (!bay.items || !def) return 0;
  const amount = Math.min(Math.max(0, Math.floor(Number(bay.items[commodityId]) || 0)),
    Math.max(0, Math.floor(Number(requested) || 0)));
  if (!amount) return 0;
  const removed = removeUnitsFromSlots(bay, commodityId, amount);
  if (removed <= 0) return 0;
  syncItemsFromSlots(bay);
  bay.usedVolume = Math.max(0, (Number(bay.usedVolume) || 0) - removed * (def.vol || 1));
  return removed;
}

/** Take `qty` units of `commodityId` out of the slot list: the over-cap tail drains first, so a
 *  burdened hold returns to legal before legal stacks are touched. Mutates `cargo.slots` only —
 *  callers then sync the mirror, caches and rich lots. Pass `slotIndex` to drain one stack only
 *  (the jettison-a-stack path). */
function removeUnitsFromSlots(cargo, commodityId, qty, slotIndex = null) {
  let left = Math.max(0, Math.floor(Number(qty) || 0));
  if (!Array.isArray(cargo.slots) || left <= 0) return 0;
  let removed = 0;
  if (Number.isInteger(slotIndex)) {
    const s = cargo.slots[slotIndex];
    if (!s || s.commodityId !== commodityId) return 0;
    const take = Math.min(left, s.qty);
    s.qty -= take;
    removed = take;
    if (s.qty <= 0) cargo.slots.splice(slotIndex, 1);
    return removed;
  }
  for (let i = cargo.slots.length - 1; i >= 0 && left > 0; i--) {
    const s = cargo.slots[i];
    if (!s || s.commodityId !== commodityId) continue;
    const take = Math.min(left, s.qty);
    s.qty -= take;
    left -= take;
    removed += take;
    if (s.qty <= 0) cargo.slots.splice(i, 1);
  }
  return removed;
}

/** Commit a slot removal: mirror, caches, rich lots, the changed event. Shared by removeCargo
 *  and the slot-scoped jettison path. */
function settleRemoval(state, cargo, commodityId, removed, def) {
  syncItemsFromSlots(cargo);
  cargo.usedVolume = Math.max(0, (Number(cargo.usedVolume) || 0) - removed * volumePerUnit(def));
  cargo.usedMass = Math.max(0, (Number(cargo.usedMass) || 0) - removed * def.mass);
  decrementRichLots(cargo, commodityId, removed);
  emitChanged(state, cargo);
}

/** Remove up to `qty` units of `commodityId`. Returns the amount actually removed. */
export function removeCargo(state, commodityId, qty) {
  if (isPersistentCargo(state, commodityId)) return 0;
  const cargo = state.player.cargo;
  ensureSlots(state, cargo);
  const have = cargo.items[commodityId] || 0;
  const def = defOf(state, commodityId);
  const requested = finiteWholePickupAmount(qty);
  if (!def || requested <= 0 || have <= 0) return 0;
  const removed = removeUnitsFromSlots(cargo, commodityId, Math.min(requested, have));
  if (removed <= 0) return 0;
  settleRemoval(state, cargo, commodityId, removed, def);
  return removed;
}

/** Remove units from ONE bag stack (`cargo.slots[slotIndex]`). Used by the jettison-a-stack
 *  intent; reservation law is the caller's (jettison checks sellable before it calls). */
export function removeCargoFromSlot(state, slotIndex, qty) {
  const cargo = state.player.cargo;
  ensureSlots(state, cargo);
  const index = Math.floor(Number(slotIndex));
  const s = Number.isInteger(index) && index >= 0 ? cargo.slots[index] : null;
  if (!s) return 0;
  const def = defOf(state, s.commodityId);
  const requested = finiteWholePickupAmount(qty);
  if (!def || requested <= 0) return 0;
  if (isPersistentCargo(state, s.commodityId)) return 0;
  const removed = removeUnitsFromSlots(cargo, s.commodityId, Math.min(requested, s.qty), index);
  if (removed <= 0) return 0;
  settleRemoval(state, cargo, s.commodityId, removed, def);
  return removed;
}

// ---- CARGO-BUILD-1 Part B: stack intents ------------------------------------------------------
// Split, merge, move and sort manipulate the bag itself — no units leave the hold, nothing is
// created or lost. Each returns what it changed; UI (keyboard, controller, touch, drag) emits
// the matching intents and re-reads the slot list.

/** Split `cargo.slots[slotIndex]` into a second stack of `qty` units (half by default), placed
 *  in the next free slot. Refuses when the bag has no free slot or the stack can't give. */
export function splitCargoStack(state, slotIndex, qty) {
  const cargo = state && state.player && state.player.cargo;
  if (!ensureSlots(state, cargo)) return 0;
  const index = Math.floor(Number(slotIndex));
  const stack = Number.isInteger(index) && index >= 0 ? cargo.slots[index] : null;
  if (!stack || stack.qty < 2 || cargo.slots.length >= cargo.slotCount) return 0;
  const move = Math.min(Math.max(1, Math.floor(Number(qty) || Math.floor(stack.qty / 2))), stack.qty - 1);
  if (move <= 0) return 0;
  stack.qty -= move;
  cargo.slots.push({ commodityId: stack.commodityId, qty: move });
  syncItemsFromSlots(cargo);
  emitChanged(state, cargo);
  return move;
}

/** Merge stack `from` into stack `to` up to `to`'s stack size; `from` disappears when emptied. */
export function mergeCargoStacks(state, from, to) {
  const cargo = state && state.player && state.player.cargo;
  if (!ensureSlots(state, cargo)) return 0;
  const fromIndex = Math.floor(Number(from));
  const toIndex = Math.floor(Number(to));
  const a = Number.isInteger(fromIndex) ? cargo.slots[fromIndex] : null;
  const b = Number.isInteger(toIndex) ? cargo.slots[toIndex] : null;
  if (!a || !b || a === b || a.commodityId !== b.commodityId) return 0;
  const ups = unitsPerSlotFor(state, a.commodityId);
  const move = Math.min(a.qty, Math.max(0, ups - b.qty));
  if (move <= 0) return 0;
  a.qty -= move;
  b.qty += move;
  if (a.qty <= 0) cargo.slots.splice(cargo.slots.indexOf(a), 1);
  syncItemsFromSlots(cargo);
  emitChanged(state, cargo);
  return move;
}

/** Move the stack at `from` to bag position `to` (reorder within the bound; the over-cap tail
 *  follows the list). */
export function moveCargoStack(state, from, to) {
  const cargo = state && state.player && state.player.cargo;
  if (!ensureSlots(state, cargo)) return false;
  const fromIndex = Math.floor(Number(from));
  const toIndex = Math.floor(Number(to));
  if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex) || fromIndex === toIndex
    || fromIndex < 0 || fromIndex >= cargo.slots.length
    || toIndex < 0 || toIndex >= Math.max(0, Math.floor(cargo.slotCount))) return false;
  const [stack] = cargo.slots.splice(fromIndex, 1);
  cargo.slots.splice(Math.min(toIndex, cargo.slots.length), 0, stack);
  emitChanged(state, cargo);
  return true;
}

/** Sort the bag: consolidate each commodity into full stacks (sorted id order), partial stacks
 *  merge into one. The over-cap tail stays aboard — sorting never deletes units. */
export function sortCargoBag(state) {
  const cargo = state && state.player && state.player.cargo;
  if (!ensureSlots(state, cargo)) return 0;
  const totals = new Map();
  for (const s of cargo.slots) {
    if (s && s.qty > 0) totals.set(s.commodityId, (totals.get(s.commodityId) || 0) + s.qty);
  }
  const slots = [];
  for (const id of [...totals.keys()].sort()) {
    const ups = unitsPerSlotFor(state, id);
    let left = totals.get(id);
    while (left > 0) {
      const take = Math.min(left, ups);
      slots.push({ commodityId: id, qty: take });
      left -= take;
    }
  }
  cargo.slots = slots;
  syncItemsFromSlots(cargo);
  emitChanged(state, cargo);
  return slots.length;
}

export const cargo = {
  name: 'cargo',
  receiveCinderglassPod,
  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.registry = ctx.registry || null;
    const binding = attachBinding(this.state, this.bus, this);
    this._binding = binding;
    this._unsubs = binding.unsubs;
    this._dirty = false;
    this._massDirty = false;
    this._lastHotDockSpillTick = -1;
    this._pendingSpillAnnounce = null;

    const state = this.state;
    // Collapse any number of synchronous cargo mutations into one settled mass receipt during
    // cargo's registered simulation update. Consumers can refresh physics once per tick without
    // delaying or weakening the authoritative cargo:changed UI/data signal.
    subscribe(binding, 'cargo:changed', () => {
      binding.massDirty = true;
      if (this._binding === binding) this._massDirty = true;
    });

    // Story items (E1 depth program, PERSISTENT_CARGO): the emitter records the lock in
    // state.story.persistentCargo; this seam is the grant itself, so the hold actually carries
    // the black box / letter the narrative says the player took. Persistent items are vol 0,
    // so the grant can never be refused by a full hold.
    subscribe(binding, 'cargo:persistentAdded', (payload) => {
      if (!payload || typeof payload.id !== 'string' || !payload.id) return;
      const cargo = state.player && state.player.cargo;
      if (!cargo || (cargo.items && cargo.items[payload.id] > 0)) return;
      addCargo(state, payload.id, 1);
    });
    // An armed hot-dock spill receipt is run-scoped: it lives on this instance, never in save
    // data, so a quit-while-docked New Game or a save load can never carry it across. Leaving
    // it armed lets the fresh run's first undock announce pods that were never beside that
    // berth. Every run boundary clears it — game:new and the legacy game:newGame alias for New
    // Game, save:loaded for restores.
    const clearRunScopedSpillLatch = () => {
      this._pendingSpillAnnounce = null;
      this._lastHotDockSpillTick = -1;
    };
    subscribe(binding, 'game:new', clearRunScopedSpillLatch);
    subscribe(binding, 'game:newGame', clearRunScopedSpillLatch);

    // Saves made while the grant seam was dead carry the story lock but an empty hold: backfill
    // the missing persistent items on load so the manifest matches the narrative again.
    subscribe(binding, 'save:loaded', () => {
      clearRunScopedSpillLatch();
      const floating = restoreDroppedFreight(state);
      if (floating.size) this.bus.emit('cargo:freightLocationChanged');
      // The loader already recompute()s restored cargo before deriving ship stats, and every
      // hold touch re-packs lazily — only the persistent-story backfill needs this event.
      const locked = state.story && state.story.persistentCargo;
      if (!Array.isArray(locked)) return;
      for (const id of locked) {
        if (typeof id !== 'string' || !PERSISTENT_FOOTPRINT.has(id) || floating.has(id)) continue;
        if (!(state.player && state.player.cargo && state.player.cargo.items
          && state.player.cargo.items[id] > 0)) addCargo(state, id, 1);
      }
    });

    // Ejected ore / dropped cargo / loose modules collected by the player ship → hold or inventory.
    subscribe(binding, 'pickup:collected', (payload) => {
      if (!payload || payload.collectorId !== state.playerId) return; // NPC/drone collection is not the player hold
      const { kind, commodityId } = payload;
      const qty = finiteWholePickupAmount(payload.amount);
      if (kind === 'ore' || kind === 'cargo') {
        // Synchronous acceptance is the collection commit point. Physics/mining emit one mutable
        // payload, cargo writes the exact accepted remainder, then the emitting owner decides
        // whether the physical pickup survives. Downstream observers see stable final fields.
        const pickup = payload.pickupId != null && state.entities && state.entities.get
          ? state.entities.get(payload.pickupId) : null;
        const source = payload.richLotSource || payload.lotSource
          || pickup && pickup.data && (pickup.data.richLotSource || pickup.data.lotSource)
          || null;
        // Kill loot (the player's own kill burst; never a run wallet's) goes to the salvage bay, not the trade hold.
        const orchardPod = pickup && pickup.data && pickup.data.orchardId === ANVIL_ORCHARD.id
          && pickup.data.orchardKind === 'pod' && typeof pickup.data.worldRecordId === 'string'
          && pickup.data.worldRecordId.startsWith(`${ANVIL_ORCHARD.id}:`);
        if (orchardPod) {
          // Orchard pods represent a conserved finite-ledger lot. Refuse them whole unless
          // both the hold and the native owner can atomically retire that exact pod custody.
          const def = defOf(state, commodityId);
          const volume = def ? volumePerUnit(def) : NaN;
          const cargo = state.player.cargo;
          ensureSlots(state, cargo);
          const items = cargo.items;
          const capVolume = cargo.capVolume, usedVolume = cargo.usedVolume, usedMass = cargo.usedMass;
          const itemDescriptor = items && Object.getOwnPropertyDescriptor(items, commodityId);
          const volumeDescriptor = Object.getOwnPropertyDescriptor(cargo, 'usedVolume');
          const massDescriptor = Object.getOwnPropertyDescriptor(cargo, 'usedMass');
          const itemValue = itemDescriptor && 'value' in itemDescriptor ? itemDescriptor.value : 0;
          const mass = def && def.mass;
          const fits = qty > 0 && qty === finiteWholePickupAmount(pickup.data.amount)
            && Number.isFinite(volume) && Number.isFinite(mass) && Number.isFinite(itemValue)
            && Array.isArray(cargo.slots) && cargo.slotCount > 0
            && items && (Object.getPrototypeOf(items) === Object.prototype || Object.getPrototypeOf(items) === null)
            && (!itemDescriptor || 'value' in itemDescriptor && itemDescriptor.writable)
            && (itemDescriptor || Object.isExtensible(items))
            && volumeDescriptor && 'value' in volumeDescriptor && volumeDescriptor.writable
            && massDescriptor && 'value' in massDescriptor && massDescriptor.writable
            && (volume === 0 || slotUnitsFit(cargo.slots, cargo.slotCount, commodityId, unitsPerSlotForDef(def)) >= qty);
          const cargoCurrent = () => {
            const currentItem = Object.getOwnPropertyDescriptor(items, commodityId);
            return state.player.cargo === cargo && cargo.items === items
              && cargo.capVolume === capVolume && cargo.usedVolume === usedVolume && cargo.usedMass === usedMass
              && (itemDescriptor ? currentItem && 'value' in currentItem && currentItem.value === itemValue
                && currentItem.writable === itemDescriptor.writable : currentItem === undefined)
              && Object.getOwnPropertyDescriptor(cargo, 'usedVolume')?.value === usedVolume
              && Object.getOwnPropertyDescriptor(cargo, 'usedMass')?.value === usedMass;
          };
          let physics, orchard;
          try { physics = this.registry?.get?.('physics'); orchard = physics?._sg02; } catch (_) {}
          const ticket = fits && orchard && typeof orchard.prepareOrchardPodCollection === 'function'
            ? orchard.prepareOrchardPodCollection(pickup, state) : null;
          if (!fits) {
            payload.acceptedAmount = 0;
            payload.rejectedAmount = qty;
            payload.acceptanceRetryAt = (state.simTime || 0) + PICKUP_ACCEPTANCE_RETRY_S;
            if (qty <= 0) payload.invalidAmount = true;
            if (qty > 0) this.bus.emit('cargo:full', { commodityId });
            return;
          }
          if (!ticket || !cargoCurrent() || !ticket.preflight()) {
            payload.acceptedAmount = 0;
            payload.rejectedAmount = qty;
            payload.acceptanceRetryAt = (state.simTime || 0) + PICKUP_ACCEPTANCE_RETRY_S;
            return;
          }
          // The native ticket commits finite custody first. The following cargo mutation is
          // callback-free; only after both owners agree do observers receive cargo:changed.
          if (!ticket.commit()) {
            payload.acceptedAmount = 0;
            payload.rejectedAmount = qty;
            payload.acceptanceRetryAt = (state.simTime || 0) + PICKUP_ACCEPTANCE_RETRY_S;
            return;
          }
          // All dynamic descriptors and capacity arithmetic were prepared before finite
          // settlement; this commit is only data-property writes with no intervening callback.
          // The slot list is the record; the items mirror and caches re-derive from it.
          fillSlots(cargo.slots, cargo.slotCount, commodityId, qty, unitsPerSlotForDef(def), { overflow: def.persistent === true });
          syncItemsFromSlots(cargo);
          cargo.usedVolume = usedVolume + qty * volume;
          cargo.usedMass = usedMass + qty * mass;
          payload.acceptedAmount = qty;
          payload.rejectedAmount = 0;
          emitChanged(state, cargo);
          return;
        }
        const combatLoot = pickup && pickup.data
          && pickup.data.combatLoot === true && pickup.data.wallet !== 'run';
        const accepted = combatLoot ? addSalvage(state, commodityId, qty) : addCargo(state, commodityId, qty, source);
        payload.acceptedAmount = accepted;
        payload.rejectedAmount = Math.max(0, qty - accepted);
        if (!combatLoot && recoverDroppedFreight(state, pickup, commodityId, accepted)) {
          this.bus.emit('cargo:freightLocationChanged');
        }
        // Downstream outcome owners receive the finalized accepted provenance even when the core
        // collision seam supplied only pickupId. The payload is the synchronous commit receipt.
        if (source && source.provenanceId) {
          payload.lotSource = { ...source, lotQty: accepted };
        }
        if (qty <= 0) payload.invalidAmount = true;
        if (payload.rejectedAmount > 0) {
          payload.acceptanceRetryAt = (state.simTime || 0) + PICKUP_ACCEPTANCE_RETRY_S;
        }
      } else if (kind === 'module') {
        // physics only hands us a commodityId → treat it as the module defId; mint a deterministic instanceId.
        const count = typeof commodityId === 'string' && commodityId.length > 0 ? qty : 0;
        if (count > 0) collectLooseModules(state, commodityId, count);
        payload.acceptedAmount = count;
        payload.rejectedAmount = Math.max(0, qty - count);
        if (qty <= 0 || count <= 0) payload.invalidAmount = true;
        if (payload.rejectedAmount > 0) {
          payload.acceptanceRetryAt = (state.simTime || 0) + PICKUP_ACCEPTANCE_RETRY_S;
        }
      }
      // kind 'credits' is economy's concern (§4.4) — ignore here.
    });

    subscribe(binding, 'dock:docked', (payload) => this._spillHotArrival(payload || {}));
    // Docking cashes the salvage bay in at the scrap rate (credits through the economy owner).
    subscribe(binding, 'dock:docked', payload => this._cashInSalvage(payload));
    // The spill itself lands under the dock clunk and the station hub, so the undock is the
    // legible moment: the player is back in flight right beside their spilled pods. Cargo owns
    // the spill receipt, so cargo announces it here — once per spill, no repeat on later undocks.
    subscribe(binding, 'dock:undocked', () => this._announceHotDockSpill());

    // Active-ship cargo capacity changes (fit swap / stats recompute) → adopt the new derived cap.
    const setCap = (shipId, cargoCap) => {
      if (shipId !== state.playerId) return;
      if (typeof cargoCap === 'number' && cargoCap >= 0) {
        const cargo = state.player.cargo;
        const slotCount = slotCountForCargoCap(cargoCap);
        if (cargo.capVolume === cargoCap && cargo.slotCount === slotCount) return;
        cargo.capVolume = cargoCap;
        cargo.slotCount = slotCount; // a smaller bag leaves its excess as the over-cap tail
        binding.dirty = true;
        if (this._binding === binding) {
          this._dirty = true; // backstop recompute (a cap decrease leaves used > cap until volume drops)
        }
      }
    };
    subscribe(binding, 'ship:cargoCapChanged', ({ shipId, cargoCap }) => setCap(shipId, cargoCap));
    subscribe(binding, 'ship:slotsChanged', ({ shipId, slots }) => {
      if (shipId !== state.playerId || !Number.isFinite(slots) || slots <= 0) return;
      const cargo = state.player.cargo;
      if (cargo.slotCount === Math.floor(slots)) return;
      cargo.slotCount = Math.floor(slots);
      binding.dirty = true;
      if (this._binding === binding) this._dirty = true;
    });
    subscribe(binding, 'ship:statsChanged', ({ shipId, derived }) => {
      if (derived && typeof derived.cargoCap === 'number') setCap(shipId, derived.cargoCap);
    });

    // FB-061 — the hold is part of the hull. Ships announces a berth swap before it flips
    // activeShipIndex; cargo does the whole move here so state.player.cargo keeps one writer:
    // the live hold parks onto the outgoing record, the incoming hull's parked hold loads in,
    // and anything over the new capacity simply stays parked aboard that hull.
    subscribe(binding, 'ship:parkedHoldSwap', (payload) => this._swapParkedHold(payload || {}));
    // The cargo-deck verb: docked at a shipyard with a second hull parked, the deck crew moves
    // units between the live hold and that hull's hold. UI emits the intent only.
    subscribe(binding, 'ui:transferParkedCargo', (payload) => this._transferParkedCargo(payload || {}));

    // CARGO-BUILD-1 Part B — bag manipulation intents. Keyboard, controller, touch and drag all
    // emit the same intents; only the owner mutates the slot list.
    subscribe(binding, 'cargo:splitStack', (p) => splitCargoStack(state, p && p.slotIndex, p && p.qty));
    subscribe(binding, 'cargo:mergeStacks', (p) => mergeCargoStacks(state, p && p.from, p && p.to));
    subscribe(binding, 'cargo:moveStack', (p) => moveCargoStack(state, p && p.from, p && p.to));
    subscribe(binding, 'cargo:sortBag', () => sortCargoBag(state));
    // Stack-scoped jettison: the bag hands the owner a slot and a count; the existing jettison
    // path (seals, pods, drift, embargo) does the rest. confirmSealed is the screen's answer to
    // the sealed-freight confirmation data.
    subscribe(binding, 'cargo:jettisonStack', (p) => {
      if (!p || !Number.isFinite(p.slotIndex)) return;
      this.jettison(null, p.qty, { slotIndex: Math.floor(Number(p.slotIndex)), confirmSealed: p.confirmSealed === true });
    });
    // Drilling the false cap opens the room. The goods stay put until the pilot
    // steps inside; this listener only unseals the site record.
    subscribe(binding, 'drill:break', (payload) => {
      const opened = openDeadDropCap(state, payload);
      if (opened && opened.witnessedFlip && this.bus) {
        this.bus.emit('toast', { text: deadDropWitnessLine(), kind: 'warn', ttl: 2.2 });
      }
    });

    this.recompute(); // seed caches from whatever the starting hold contains
  },

  update(dt, state) {
    if (noteDeadDropWitness(state) && this.bus) {
      this.bus.emit('toast', { text: deadDropWitnessLine(), kind: 'warn', ttl: 2.2 });
    }
    const loads = collectDeadDropLoads(state);
    for (let i = 0; i < loads.length; i++) {
      const load = loads[i];
      const accepted = addCargo(state, load.commodityId, load.qty);
      if (!(accepted > 0)) continue;
      acceptDeadDropLoad(load.drop, load.commodityId, accepted);
      if (this.bus) {
        this.bus.emit('toast', { text: deadDropReturnLine(load.commodityId), kind: 'info', ttl: 1.8 });
      }
    }
    const actions = state && state.input && state.input.actions;
    if (actions && (actions.jettisonLot || actions.jettisonLotAll)) {
      // VERB-33: the modified edge dumps the whole selected lot — `qty == null` means every
      // free unit, spawning the remainder as ONE payload body beside the rich-source pods.
      // The unmodified tap stays the one-unit release VERB-13 authored.
      // A sealed bore mouth is not a pod: the same verb stows the lot behind the cap.
      const whole = !!actions.jettisonLotAll;
      actions.jettisonLot = false;
      actions.jettisonLotAll = false;
      const commodityId = selectedJettisonLot(state);
      const free = commodityId ? sellableCargoQuantity(state, commodityId) : 0;
      // CONTENT-HULL-VERBS-DROP: the Pelican's tap drops one full pod (a hold slot); every
      // other hull's tap stays the one-unit release. The modified edge is unchanged.
      const player = state.entities.get(state.playerId);
      const podDrop = !whole && player?.data?.derived?.signature?.podDrop === true;
      const tapQty = podDrop ? unitsPerSlotFor(state, commodityId) : 1;
      const qty = whole ? free : Math.min(tapQty, free);
      const plan = commodityId && qty > 0 ? planDeadDropStow(state, commodityId, qty) : null;
      if (plan) {
        const removed = removeCargo(state, commodityId, qty);
        const sealed = removed > 0 && commitDeadDropStow(state, plan, removed);
        if (sealed) {
          const sites = this.registry && typeof this.registry.get === 'function'
            ? this.registry.get('asteroidSites') : null;
          if (sites && typeof sites.noteDeadDropSealed === 'function') sites.noteDeadDropSealed(plan.site);
        }
        if (!sealed && removed > 0) addCargo(state, commodityId, removed);
        if (this.bus) {
          const witnessed = !!(sealed && plan.site.deadDrop && plan.site.deadDrop.witnessed);
          this.bus.emit('toast', {
            text: sealed ? deadDropStowLine(commodityId, witnessed) : 'Cargo could not be released — it stays aboard',
            kind: sealed && !witnessed ? 'info' : 'warn',
            ttl: sealed ? 2.2 : 1.6,
          });
        }
      } else {
        const dumped = commodityId ? this.jettison(commodityId, whole ? null : tapQty) : 0;
        if (!(dumped > 0) && this.bus) {
          this.bus.emit('toast', {
            text: commodityId ? 'Cargo could not be released — it stays aboard' : jettisonRefusalText(state),
            kind: 'warn',
            ttl: 1.6,
          });
        }
      }
    }
    const binding = stateBindings.get(state);
    const dirty = binding ? binding.dirty : this._dirty;
    const massDirty = binding ? binding.massDirty : this._massDirty;
    if (dirty) {
      this.recompute(state);
      if (binding) binding.dirty = false;
      this._dirty = false;
    }
    if (massDirty) {
      if (binding) binding.massDirty = false;
      this._massDirty = false;
      const c = state.player.cargo;
      const bus = binding && binding.bus ? binding.bus : this.bus;
      if (bus && typeof bus.emit === 'function') {
        bus.emit('cargo:massSettled', { cargo: c, usedU: c.usedVolume, massT: c.usedMass });
      }
    }
  },

  /** Authoritative full recompute: the slot list is truth; items mirror, usedVolume/usedMass
   *  and the rich-lot bounds all re-derive from it (drift backstop). Emits only when the
   *  derived read actually moves — a same-answer recompute is silent. */
  recompute(state = this.state) {
    const cargo = state.player.cargo;
    const before = cargo ? {
      usedVolume: cargo.usedVolume, usedMass: cargo.usedMass,
      slotCount: cargo.slotCount, capVolume: cargo.capVolume,
      slots: cargo.slots, items: cargo.items, richLots: cargo.richLots,
    } : null;
    ensureSlots(state, cargo);
    syncItemsFromSlots(cargo);
    let vol = 0, mass = 0;
    for (const s of cargo.slots) {
      if (!s || s.qty <= 0) continue;
      const def = defOf(state, s.commodityId);
      if (!def) continue;
      vol += s.qty * volumePerUnit(def);
      mass += s.qty * def.mass;
    }
    cargo.usedVolume = vol;
    cargo.usedMass = mass;
    const bay = ensureBaySlots(state, state.player);
    if (bay) {
      syncItemsFromSlots(bay);
      let bayVol = 0;
      for (const s of bay.slots) {
        if (!s || s.qty <= 0) continue;
        const def = defOf(state, s.commodityId);
        if (def) bayVol += s.qty * volumePerUnit(def);
      }
      bay.usedVolume = bayVol;
    }
    if (Array.isArray(cargo.richLots)) {
      const available = cargo.items || {};
      const remaining = { ...available };
      cargo.richLots = cargo.richLots
        .filter((lot) => lot && typeof lot.commodityId === 'string' && lot.qty > 0 && available[lot.commodityId] > 0)
        .map((lot) => {
          const qty = Math.min(Math.floor(Number(lot.qty) || 0), Math.floor(Number(remaining[lot.commodityId]) || 0));
          remaining[lot.commodityId] = Math.max(0, (remaining[lot.commodityId] || 0) - qty);
          return { ...lot, qty };
        })
        .filter((lot) => lot.qty > 0);
    }
    const changed = !before
      || before.usedVolume !== cargo.usedVolume || before.usedMass !== cargo.usedMass
      || before.slotCount !== cargo.slotCount || before.capVolume !== cargo.capVolume
      || !sameStackList(before.slots, cargo.slots)
      || !sameItemsMap(before.items, cargo.items)
      || !sameRichLots(before.richLots, cargo.richLots);
    if (changed) emitChanged(state, cargo);
  },

  addCargo(commodityId, qty, lotSource = null) {
    return addCargo(this.state, commodityId, qty, lotSource);
  },

  removeCargo(commodityId, qty) {
    return removeCargo(this.state, commodityId, qty);
  },

  // ---- FB-061: parked holds ---------------------------------------------------------------
  // `ownedShip.cargo` is the hold aboard a hull that is not flying: { items, richLots,
  // usedVolume, usedMass }. Written only here; absent on old saves and created the first time a
  // hull actually parks with units aboard (an empty store deletes itself, records stay lean).

  _parkedStore(owned, state = this.state) {
    const store = owned.cargo && typeof owned.cargo === 'object'
      ? owned.cargo
      : (owned.cargo = { slots: [], items: {}, richLots: [] });
    if (!Array.isArray(store.slots)) {
      store.slots = packItemsIntoSlots(store.items || {}, (id) => unitsPerSlotFor(state, id));
    }
    if (!store.items || typeof store.items !== 'object') syncItemsFromSlots(store);
    if (!Array.isArray(store.richLots)) store.richLots = [];
    return store;
  },

  _syncParkedCaches(state, store) {
    syncItemsFromSlots(store);
    let vol = 0;
    let mass = 0;
    for (const s of store.slots || []) {
      if (!s || s.qty <= 0) continue;
      const def = defOf(state, s.commodityId);
      if (!def) continue;
      vol += s.qty * volumePerUnit(def);
      mass += s.qty * def.mass;
    }
    store.usedVolume = vol;
    store.usedMass = mass;
    return store;
  },

  /**
   * Berth swap, run on `ship:parkedHoldSwap` before ships flips activeShipIndex: the live hold
   * merges onto the outgoing record (adding to any remainder already parked aboard that hull),
   * then the incoming hull's parked hold loads into the live hold under the new capacity.
   * Cargo the pilot cannot put down — sealed contract freight, story items — never parks; if it
   * alone would overflow the new hold the swap refuses before anything moves. What does not fit
   * stays aboard the parked hull. Nothing is created or lost: every unit is held somewhere.
   */
  _swapParkedHold(payload) {
    const state = this.state;
    const p = state && state.player;
    const live = p && p.cargo;
    if (!p || !Array.isArray(p.ownedShips) || !live || !live.items) return false;
    const from = p.ownedShips[payload && payload.fromIndex];
    const to = p.ownedShips[payload && payload.toIndex];
    if (!from || !to || from === to) return false;
    const cap = Math.max(0, Number(payload && payload.cargoCapVolume) || 0);
    const targetSlots = slotCountForCargoCap(cap);
    ensureSlots(state, live);

    // Feasibility first: reserved units ride with the pilot, so the stacks they need have to
    // fit the new bag — same "sealed must fit" law, counted in slots instead of volume.
    // One claim pass serves both loops below: the swap moves hold units only,
    // never missions or pods, and held quantities are re-read per id.
    const claimsCtx = beginCargoClaims();
    let mustCarrySlots = 0;
    for (const id of Object.keys(live.items)) {
      const held = Math.floor(Number(live.items[id]) || 0);
      const keep = Math.min(held, reservedCargoQuantity(state, id, claimsCtx));
      if (keep <= 0) continue;
      const def = defOf(state, id);
      if (def) mustCarrySlots += Math.ceil(keep / unitsPerSlotForDef(def));
    }
    if (mustCarrySlots > targetSlots) {
      if (payload) payload.refused = 'sealed_cargo_overflow';
      return false;
    }

    const store = this._parkedStore(from, state);
    for (const id of Object.keys(live.items)) {
      const held = Math.floor(Number(live.items[id]) || 0);
      const keep = Math.min(held, reservedCargoQuantity(state, id, claimsCtx));
      const parkedQty = held - keep;
      if (parkedQty <= 0) continue;
      // Parked holds are uncapped: every parked unit lands as stacks on that hull's record.
      fillSlots(store.slots, Infinity, id, parkedQty, unitsPerSlotFor(state, id), { overflow: true });
      removeUnitsFromSlots(live, id, parkedQty);
      syncItemsFromSlots(store);
      for (const lot of richLotSourcesForQty(live, id, parkedQty)) appendRichLot(store, lot, id, lot.richQty);
      decrementRichLots(live, id, parkedQty);
    }
    syncItemsFromSlots(live);

    // The live hold now carries only what must ride with the pilot; adopt the incoming cap so
    // the parked hold's load phase obeys it before ships re-derives the entity.
    live.capVolume = cap;
    live.slotCount = targetSlots;
    this.recompute(state);

    const parked = to.cargo && (Array.isArray(to.cargo.slots) || to.cargo.items) ? this._parkedStore(to, state) : null;
    let movedUnits = 0;
    if (parked) {
      const ids = Object.keys(parked.items)
        .filter((id) => Math.floor(Number(parked.items[id]) || 0) > 0)
        .sort();
      for (const id of ids) {
        const qty = Math.floor(Number(parked.items[id]) || 0);
        if (qty <= 0 || !defOf(state, id)) continue;
        const accepted = addCargo(state, id, qty);
        if (accepted <= 0) continue;
        removeUnitsFromSlots(parked, id, accepted);
        for (const lot of richLotSourcesForQty(parked, id, accepted)) appendRichLot(live, lot, id, lot.richQty);
        decrementRichLots(parked, id, accepted);
        movedUnits += accepted;
      }
      this._syncParkedCaches(state, parked);
      if (!Object.keys(parked.items).length) delete to.cargo;
    }
    this._syncParkedCaches(state, store);
    if (!Object.keys(store.items).length) delete from.cargo;
    const bus = busForState(state);
    if (bus) bus.emit('cargo:parkedHoldSwapped', { fromIndex: payload.fromIndex, toIndex: payload.toIndex, loadedUnits: movedUnits });
    return true;
  },

  /**
   * The cargo-deck verb (`ui:transferParkedCargo`): docked at a shipyard with a second hull in
   * the berths, move units between the live hold and that parked hull's hold. `direction` is
   * 'load' (parked → live hold, under the live cap) or 'stow' (live → parked, under the parked
   * hull's own derived hold cap). Sealed/persistent units never leave the pilot's hold.
   */
  _transferParkedCargo({ shipIndex, direction, commodityId, qty }) {
    const state = this.state;
    const access = shipworksStationAccess(state);
    if (!access.hull) {
      const bus = busForState(state);
      if (bus) bus.emit('toast', { text: access.hullReason || 'Dock at a shipyard', kind: 'error', ttl: 3 });
      return false;
    }
    const p = state.player;
    if (!p || !Array.isArray(p.ownedShips) || p.ownedShips.length < 2) return false;
    const index = Number(shipIndex);
    const live = p.cargo;
    if (!Number.isInteger(index) || index === p.activeShipIndex || !live || !live.items) return false;
    const owned = p.ownedShips[index];
    if (!owned) return false;
    const dir = direction === 'stow' ? 'stow' : 'load';
    ensureSlots(state, live);
    const source = dir === 'load' ? (owned.cargo ? this._parkedStore(owned, state) : null) : live;
    if (!source) return false;
    const target = dir === 'load' ? live : this._parkedStore(owned, state);
    const targetSlotCount = dir === 'load'
      ? Math.max(0, Math.floor(Number(live.slotCount) || 0))
      : slotCountForCargoCap(Math.max(0, Number(getDerivedStats(owned.defId, owned.fittings || [], p).cargoCap) || 0));
    const ids = (commodityId ? [commodityId] : Object.keys(source.items))
      .filter((id) => Math.floor(Number(source.items[id]) || 0) > 0)
      .sort();
    let moved = 0;
    // One claim pass for the whole deck-crew move; missions/pods never change here.
    const claimsCtx = beginCargoClaims();
    for (const id of ids) {
      const def = defOf(state, id);
      if (!def) continue;
      let want = Math.floor(Number(source.items[id]) || 0);
      if (dir === 'stow') want = Math.min(want, sellableCargoQuantity(state, id, claimsCtx));
      if (qty != null) want = Math.min(want, Math.max(0, Math.floor(Number(qty) || 0)));
      if (want <= 0) continue;
      const ups = unitsPerSlotForDef(def);
      const fit = target === live
        ? slotUnitsFit(target.slots, targetSlotCount, id, ups)
        : want; // parked holds are uncapped — the deck crew stows whatever the pilot releases
      const accepted = Math.min(want, fit);
      if (accepted <= 0) continue;
      fillSlots(target.slots, target === live ? targetSlotCount : Infinity, id, accepted, ups, { overflow: target !== live });
      syncItemsFromSlots(target);
      target.usedVolume = (Number(target.usedVolume) || 0) + accepted * volumePerUnit(def);
      target.usedMass = (Number(target.usedMass) || 0) + accepted * def.mass;
      removeUnitsFromSlots(source, id, accepted);
      for (const lot of richLotSourcesForQty(source, id, accepted)) appendRichLot(target, lot, id, lot.richQty);
      decrementRichLots(source, id, accepted);
      moved += accepted;
    }
    syncItemsFromSlots(source);
    this._syncParkedCaches(state, dir === 'load' ? source : target);
    if (owned.cargo && owned.cargo.items && !Object.keys(owned.cargo.items).length) delete owned.cargo;
    this.recompute(state);
    const bus = busForState(state);
    if (bus) {
      bus.emit('cargo:parkedTransfer', { shipIndex: index, direction: dir, movedUnits: moved });
      bus.emit('toast', {
        text: moved > 0
          ? `Deck crew moved ${counted(moved, 'unit', 'units')} ${dir === 'load' ? 'aboard' : 'onto the parked hull'}.`
          : 'Nothing the deck crew could move.',
        kind: moved > 0 ? 'success' : 'info',
        ttl: 3,
      });
    }
    return moved > 0;
  },

  _spillHotArrival(payload = {}) {
    const state = this.state;
    const player = state && state.entities && state.entities.get && state.entities.get(state.playerId);
    if (!state || !player || !player.pos || !player.vel) return null;
    const tick = state.tick | 0;
    if (this._lastHotDockSpillTick === tick) return null;
    const cruiseSpeed = resolveGovernedCombatSpeed(player, state, 0);
    if (!(cruiseSpeed > 0)) {
      clearDockSpill(state);
      return null;
    }
    const threshold = cruiseSpeed * HOT_DOCK_CRUISE_FRACTION;
    const entrySpeed = Math.hypot(Number(player.vel.x) || 0, Number(player.vel.z) || 0);
    if (!(entrySpeed > threshold)) {
      clearDockSpill(state);
      return null;
    }
    const desiredPods = entrySpeed >= threshold * 1.25 ? HOT_DOCK_MAX_PODS : 1;
    const items = state.player && state.player.cargo && state.player.cargo.items || {};
    const claimsCtx = beginCargoClaims();
    const commodityIds = Object.keys(items).filter((id) => Number(items[id]) > 0 && !isUnsellableCargo(state, id, claimsCtx)).sort();
    const spilled = Object.create(null);
    let pods = 0;
    for (const commodityId of commodityIds) {
      while (pods < desiredPods && Number(items[commodityId]) > 0) {
        const amount = this.jettison(commodityId, 1, { bay: true, slot: pods });
        if (!(amount > 0)) break;
        spilled[commodityId] = (spilled[commodityId] || 0) + amount;
        pods += 1;
      }
      if (pods >= desiredPods) break;
    }
    if (pods === 0) {
      clearDockSpill(state);
      return null;
    }
    this._lastHotDockSpillTick = tick;
    const commodityId = commodityIds.find((id) => (spilled[id] || 0) > 0) || null;
    writeDockSpill(state, commodityId, commodityId ? spilled[commodityId] : 0);
    const receipt = {
      stationId: payload.stationId || null,
      entrySpeed,
      cruiseSpeed,
      threshold,
      fraction: HOT_DOCK_CRUISE_FRACTION,
      pods,
      spilled,
      tick,
    };
    this._pendingSpillAnnounce = receipt;
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit('cargo:hotDockSpill', receipt);
    // PIC-28: the spill is seen at the berth, not only counted. One presentation cue anchored
    // to the dock position carries the lot count; the world-cue whitelist resolves it into the
    // berth-apron mark. Odds, pods and physics above are untouched; no pickups are spawned here.
    if (this.bus && typeof this.bus.emit === 'function' && player.pos) {
      this.bus.emit('presentation:cue', {
        id: 'cargo.spill.berth',
        sourceEvent: 'cargo:hotDockSpill',
        sourceId: state.playerId,
        position: { x: Number(player.pos.x) || 0, z: Number(player.pos.z) || 0 },
        spilled,
        count: pods,
      });
    }
    return receipt;
  },

  /**
   * One-shot undock receipt for a hot-dock spill: the cause ("came in hot"), the loss (named
   * pods), and the remedy in place (they are floating right beside the ship, scoopable). The
   * announcement rides the toast + alert voices; the spilled pods themselves are persistent
   * payload entities, so the beat resolves in the world whether or not the player reacts.
   */
  _cashInSalvage(payload = {}) {
    // Admission and dock settlement must read the same runtime profile. Process-global
    // compatibility flags may belong to another concurrently hosted simulation.
    const sale = cashInSalvage(this.state, { includeIllicit: salvageBaySaleAllowsIllicit(this.state, payload.stationId) });
    const remaining = Object.entries(this.state.player.salvageBay?.items || {});
    const restricted = remaining.reduce((sum, [id, qty]) => sum + (defOf(this.state, id)?.legality && defOf(this.state, id).legality !== 'legal' ? Math.max(0, Number(qty) || 0) : 0), 0);
    const retained = remaining.reduce((sum, [, qty]) => sum + Math.max(0, Number(qty) || 0), 0);
    if (restricted && this.bus?.emit) this.bus.emit('toast', {
      text: restrictedSalvageLine(restricted),
      kind: 'warn', ttl: 7,
    });
    if (retained > restricted && this.bus?.emit) this.bus.emit('toast', {
      text: unvaluedSalvageLine(retained - restricted),
      kind: 'warn', ttl: 7,
    });
    if (!sale || !this.bus || typeof this.bus.emit !== 'function') return;
    if (sale.credits > 0) {
      this.bus.emit('economy:grantCredits', {
        amount: sale.credits,
        reason: 'salvage:bay_sale',
        receiptId: `salvage_bay:${this.state.tick | 0}`,
      });
    }
    this.bus.emit('salvage:bayCashedIn', { units: sale.units, credits: sale.credits, lots: sale.lots });
    // cashIn marks the leftover volume so the first-fill hint never fires AT the berth saying
    // "Dock to cash it" right after the dock just paid out.
    this.bus.emit('salvage:changed', { used: Math.round(this.state.player.salvageBay?.usedVolume || 0), cap: Math.round(salvageBayCap(this.state)), cashIn: true });
    this.bus.emit('toast', {
      text: salvageCashInLine(sale.units, sale.credits),
      kind: 'good',
      ttl: 6,
    });
    this.bus.emit('audio:cue', { id: 'sfx_loot_collect' });
  },

  _announceHotDockSpill() {
    const receipt = this._pendingSpillAnnounce;
    this._pendingSpillAnnounce = null;
    if (!receipt || !this.bus || typeof this.bus.emit !== 'function') return;
    const spilled = receipt.spilled && typeof receipt.spilled === 'object' ? receipt.spilled : {};
    const names = Object.keys(spilled)
      .filter((id) => Number(spilled[id]) > 0)
      .sort()
      .map((id) => commodityName(id))
      .filter(Boolean);
    if (!names.length) return;
    const pods = Math.max(1, Math.floor(Number(receipt.pods) || names.length));
    const list = names.length > 1
      ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
      : names[0];
    this.bus.emit('toast', {
      text: `Came in hot — the hold cracked open. ${pods} ${list} ${pluralWord(pods, 'pod', 'pods')} floating by the dock.`,
      kind: 'warn',
      ttl: 6,
    });
    this.bus.emit('audio:cue', { id: 'alert' });
  },

  destroy() {
    const owned = ownerBindings.get(this);
    if (owned) {
      for (const binding of [...owned]) detachBinding(binding);
    }
    this._binding = null;
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this.helpers = null;
    this._dirty = false;
    this._massDirty = false;
    this._lastHotDockSpillTick = -1;
    this._pendingSpillAnnounce = null;
  },

  /** BLACK FLAG partial victory: the existing freight owner ejects a finite real lot.
   * No direct player award: the pod still has to be recovered through ordinary cargo input. */
  releaseVesselFreight({ vesselId, entityId, operationId } = {}) {
    const state = this.state;
    const refuse = (reason) => ({ ok: false, reason });
    if (!isBlackFlagAdventure(state)) return refuse('Freight access is available in Adventure only');
    if (typeof operationId !== 'string' || operationId.length < 3 || operationId.length > 120) return refuse('Missing operation identity');
    const target = state.entities?.get(entityId);
    const vessel = (state.player?.shipjack || state.shipjack)?.vesselsById?.[vesselId];
    const attempt = (state.player?.shipjack || state.shipjack)?.custodyAttempts?.[vesselId];
    const player = state.entities?.get(state.playerId);
    if (!target || target.alive === false || target.type !== 'ship' || target.id === state.playerId
      || !vessel || target.data?.vesselId !== vesselId || vessel.location?.entityId !== target.id
      || vessel.generation !== target.data?.shipjackGeneration) return refuse('Vessel identity or physical occupant changed');
    if (!player || player.alive === false || Math.hypot(target.pos.x - player.pos.x, target.pos.z - player.pos.z) > 115) {
      return refuse('Close within 115 m to maintain the cargo-door link');
    }
    if (attempt?.phase !== 'foothold' || !(attempt.windowUntil >= state.simTime)) return refuse('Establish a live electronic foothold first');
    if (target.data.violenceCargoSpilled || target.data.freightRewardOwner === 'manifest_custody'
      || target.data.freightCustody) return refuse('This freight has already been released or belongs to an active custody contract');
    const manifest = target.data.cargoManifest;
    const lines = manifest?.lines;
    if (!Array.isArray(lines) || lines.length === 0 || lines.length > 16
      || !lines.every((line) => VOL[line?.commodityId] != null && Number.isSafeInteger(line.qty) && line.qty > 0 && line.qty <= 100000)) {
      return refuse('No verified freight is aboard this vessel');
    }
    const traffic = this.registry?.get?.('traffic');
    if (!traffic || typeof traffic._spillHaulerCargoFromViolence !== 'function') return refuse('The freight owner is unavailable');
    // This owner already reconciles both the live hull and durable traffic manifest, names
    // the rightful owner on a persistent physical pod, and alerts local salvage competitors.
    const pod = traffic._spillHaulerCargoFromViolence(target, player, 'shipjack_breach');
    if (!pod || pod.alive === false) return refuse('This carrier has no releasable civilian freight hatch');
    pod.data.sourceVesselId = vesselId;
    pod.data.releaseOperationId = operationId;
    const receipt = { ok: true, operationId, vesselId, entityId, payloadId: pod.id,
      commodityId: pod.data.commodityId, qty: pod.data.amount,
      manifestId: manifest.manifestId || null, at: state.simTime || 0 };
    this.bus.emit('cargo:vesselFreightReleased', receipt);
    return receipt;
  },

  /** Two finite material jobs; all cargo + accepted feature writes precede one notification. */
  acceptBreakwaterMaterials(kind) {
    const state = this.state, recipe = Object.hasOwn(BREAKWATER_MATERIALS, kind) && BREAKWATER_MATERIALS[kind];
    const refuse = reason => ({ ok: false, reason });
    if (!recipe) return refuse('invalid_kind');
    const key = 'breakwater-materials:' + kind;
    if (state.economy?.committedIntents && Object.hasOwn(state.economy.committedIntents, key))
      return refuse('already_accepted');
    const row = state.world?.breakwaterSpur, stock = row?.coop?.stock, job = row?.coop?.jobs?.scrap;
    if (state.world?.currentSectorId !== BREAKWATER_SECTOR || !row || ['failed', 'degraded'].includes(row.phase)
      || !stock || !Number.isFinite(stock.repair) || stock.repair < 0 || stock.repair > 60
      || !Number.isFinite(stock.fuel) || stock.fuel < 0 || stock.fuel > 40) return refuse('receiver_unavailable');
    if (kind === 'commission' ? row.commission?.status !== 'none'
      || !['drive', 'drum'].every(role => row.sockets?.[role]?.status === 'seated')
      : row.charter !== 'cooperative' || row.commission?.status !== 'paid' || job?.status !== 'open')
      return refuse('job_closed');
    const hold = state.player?.cargo;
    ensureSlots(state, hold);
    const items = hold?.items;
    if (!hold || !Array.isArray(hold.slots) || !Number.isFinite(hold.usedVolume) || !Number.isFinite(hold.usedMass)
      || !writableFreightFields(hold, ['usedVolume', 'usedMass', 'richLots'])
      || !writableFreightFields(items, recipe.map(line => line.commodityId))
      || !writableFreightFields(stock, ['repair', 'fuel'])
      || (kind === 'commission' ? !writableFreightFields(row.commission, ['status', 'paidAt'])
        : !writableFreightFields(job, ['status']) || !writableFreightFields(row, ['pendingPayouts'])))
      return refuse('cargo_unavailable');
    const plan = [];
    let volume = 0, mass = 0;
    const claimsCtx = beginCargoClaims();
    for (const { commodityId, qty } of recipe) {
      const have = items[commodityId], def = defOf(state, commodityId);
      if (!def || !Number.isSafeInteger(have) || have < qty || sellableCargoQuantity(state, commodityId, claimsCtx) < qty)
        return refuse('insufficient_materials');
      if (have === qty && Object.getOwnPropertyDescriptor(items, commodityId)?.configurable !== true)
        return refuse('cargo_unavailable');
      const vol = volumePerUnit(def);
      if (!Number.isFinite(vol) || vol < 0 || !Number.isFinite(def.mass) || def.mass < 0) return refuse('cargo_unavailable');
      plan.push({ commodityId, qty, left: have - qty });
      volume += qty * vol; mass += qty * def.mass;
    }
    // Prepare canonical provenance changes without mutating the live metadata yet.
    const next = { richLots: Array.isArray(hold.richLots) ? hold.richLots.map(lot => lot && { ...lot }) : undefined };
    for (const line of plan) decrementRichLots(next, line.commodityId, line.qty);
    const journal = ensureCommittedIntents(state);
    if (!journal || !writableFreightFields(journal, [key])) return refuse('owner_unavailable');
    const receipt = { receiptId: key, kind, lines: recipe.map(line => ({ ...line })), tick: state.tick };
    const pendingPayouts = kind === 'scrap'
      ? { ...row.pendingPayouts, scrap: { sourceId: 'breakwater:coop:scrap' } } : null;
    // Only prepared plain writable data fields follow: no callback, observer or Save boundary.
    for (const line of plan) removeUnitsFromSlots(hold, line.commodityId, line.qty);
    syncItemsFromSlots(hold);
    hold.usedVolume = Math.max(0, hold.usedVolume - volume);
    hold.usedMass = Math.max(0, hold.usedMass - mass);
    if (next.richLots) hold.richLots = next.richLots;
    if (kind === 'commission') {
      row.commission.status = 'paid'; row.commission.paidAt = state.simTime;
      stock.repair = 10; stock.fuel = 8;
    } else {
      job.status = 'accepted';
      row.pendingPayouts = pendingPayouts;
      stock.repair = Math.min(60, stock.repair + 12);
    }
    journal[key] = { receipt, result: { ok: true } };
    emitChanged(state, hold);
    return { ok: true, receipt: { ...receipt, lines: receipt.lines.map(line => ({ ...line })) } };
  },

  /** Read the canonical fact, never a feature-supplied success event. Fixed three-slot bound. */
  getBreakwaterFreightReceipt(kind) {
    if (!BREAKWATER_FREIGHT_KINDS.has(kind)) return null;
    const entry = this.state.economy?.committedIntents?.[breakwaterFreightKey(kind)];
    const r = entry?.receipt;
    if (entry?.result?.ok !== true || r?.kind !== kind || r.receiptId !== breakwaterFreightKey(kind)
      || typeof r.worldRecordId !== 'string' || !r.worldRecordId.startsWith('breakwater:' + BREAKWATER_SITE + ':')
      || r.manifestId !== `breakwater:${kind}:${r.worldRecordId}` || r.lotId !== r.manifestId
      || !Number.isSafeInteger(r.generation) || r.generation < 1 || !Number.isSafeInteger(r.receiverGeneration)
      || r.receiverGeneration < 1 || !Object.hasOwn(VOL, r.commodityId) || !Number.isSafeInteger(r.qty)
      || r.qty < 1 || r.qty > 100000 || entry.result.qty !== r.qty) return null;
    return { ...r };
  },

  /** Consume one actual opening shipment. No wallet/feature-stock writer or intent listener. */
  acceptBreakwaterFreight(request = {}) {
    const kind = request?.kind, key = breakwaterFreightKey(kind), state = this.state;
    const refuse = reason => ({ ok: false, reason });
    if (!BREAKWATER_FREIGHT_KINDS.has(kind)) return refuse('invalid_kind');
    const existing = state.economy?.committedIntents;
    if (existing && Object.hasOwn(existing, key)) {
      const r = this.getBreakwaterFreightReceipt(kind);
      return refuse(r && r.worldRecordId === request.worldRecordId && r.entityId === request.entityId
        && r.generation === request.generation && r.receiverId === request.receiverId
        && r.receiverGeneration === request.receiverGeneration && r.jobId === (request.jobId || null)
        ? 'already_accepted' : 'receipt_conflict');
    }
    const context = breakwaterFreightContext(this, request);
    if (!context) return refuse('unaccepted_freight');
    const traffic = this.registry?.get('traffic'), economy = this.registry?.get('economy');
    if (typeof traffic?._setTrafficManifest !== 'function'
      || kind === 'consignment' && typeof economy?.applyFreightDelivery !== 'function') return refuse('owner_unavailable');
    const journal = ensureCommittedIntents(state);
    if (!journal) return refuse('owner_unavailable');
    // A foreign/matching economy fact without this physical owner's commit cannot authorize
    // another debit or launder an anonymous delivery into a physical receipt.
    if (Object.hasOwn(journal, 'freight:' + key)) return refuse('receipt_conflict');
    const { entity, receiver, manifest, rec, commodityId, qty, destinationId } = context;
    const offered = JSON.stringify(manifest);
    const receipt = { receiptId: key, kind, entityId: entity.id, worldRecordId: request.worldRecordId,
      generation: entity.occupantGeneration, receiverId: receiver.id,
      receiverGeneration: receiver.occupantGeneration, destinationId, jobId: request.jobId || null,
      manifestId: manifest.manifestId, lotId: manifest.lotId, commodityId, qty, tick: state.tick };
    let committed = false;
    const commitCustody = result => {
      const current = breakwaterFreightContext(this, request);
      if (committed || state.economy?.committedIntents !== journal || journal[key] || !current
        || current.row !== context.row || current.original !== context.original
        || current.entity !== entity || current.receiver !== receiver || current.manifest !== manifest
        || current.rec !== rec || JSON.stringify(manifest) !== offered
        || result?.ok !== true || result.receiptId !== key || result.commodityId !== commodityId
        || kind === 'consignment' && result.stationId !== destinationId
        || result.qty !== qty || result.acceptedLines?.length !== 1
        || result.acceptedLines[0].commodityId !== commodityId || result.acceptedLines[0].qty !== qty) return false;
      const next = { ...manifest, lines: [], totalQty: 0, totalValue: 0, acceptedReceiptId: key,
        custody: { ...manifest.custody, holderId: destinationId, holderKind: 'receiver' } };
      // The production setter is callback-free and updates both current manifestations of
      // the same lot. No notification/Save boundary exists between debit and journal commit.
      try {
        if (traffic._setTrafficManifest(entity, rec, next) !== true) throw new Error('manifest_refused');
      } catch {
        entity.data.cargoManifest = manifest;
        if (rec) rec.manifest = manifest;
        return false;
      }
      journal[key] = { receipt: { ...receipt }, result: { ok: true, qty } };
      committed = true;
      return true;
    };
    if (kind === 'consignment') {
      try {
        const result = economy.applyFreightDelivery({ receiptId: key, stationId: destinationId,
          commodityId, qty, commitCustody });
        if (!committed) return refuse(result?.reason || 'custody_not_committed');
      } catch (error) {
        if (!committed) throw error;
        // An observer may throw after the durable economy/custody commit. Never resurrect it.
      }
    } else if (!commitCustody({ ok: true, receiptId: key, commodityId, qty,
      acceptedLines: [{ commodityId, qty }] })) return refuse('custody_not_committed');
    // World capture also reads the live hold during a reentrant Save; refresh its retained
    // record now when available. Failure here cannot reverse committed cargo/stock.
    try { this.registry?.get('world')?.upsertWorldRecord?.(entity); } catch { /* live capture retries */ }
    this.bus.emit('cargo:breakwaterFreightAccepted', { ...receipt });
    return { ok: true, receipt: { ...receipt } };
  },

  /** Dump up to `qty` units of `commodityId` as a colliding persistent cargo pod. Returns amount
   *  dumped. `options.slotIndex` scopes the dump to one bag stack (the drag-off-a-slot gesture);
   *  `options.confirmSealed` is the screen's answer to sealed-freight confirmation. */
  jettison(commodityId, qty, options = null) {
    if (this._jettisonInFlight) return 0;
    const state = this.state;
    const player = state.entities.get(state.playerId);
    if (!player || player.alive === false || typeof this.helpers?.spawnEntity !== 'function') return 0;
    const hold = state.player.cargo;
    ensureSlots(state, hold);
    const slotIndex = Number.isInteger(options && options.slotIndex) ? options.slotIndex : null;
    if (slotIndex != null) {
      const stack = hold.slots[slotIndex];
      if (!stack) return 0;
      if (commodityId == null) commodityId = stack.commodityId;
      if (commodityId !== stack.commodityId) return 0;
    }
    if (commodityId == null) return 0;
    // One pre-mutation claim pass for the free/reserved pair; the context is
    // discarded before any unit moves, so pod seals below re-read live state.
    const claimsCtx = beginCargoClaims();
    const free = sellableCargoQuantity(this.state, commodityId, claimsCtx);
    const reserved = reservedCargoQuantity(this.state, commodityId, claimsCtx);
    if (qty == null) qty = slotIndex != null
      ? Math.min(free, hold.slots[slotIndex] ? hold.slots[slotIndex].qty : 0)
      : free;
    qty = Math.max(0, Math.floor(Number(qty) || 0));
    // Sealed contract freight: a dump that would reach into the seal refuses and hands the
    // screen its confirmation data — unless the request already carries the confirm answer,
    // in which case the sealed units really do go overboard and the contract owner is told.
    const sealedBreach = reserved > 0 && qty > free;
    if (sealedBreach && !(options && options.confirmSealed === true)) {
      if (this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('cargo:jettisonSealed', { commodityId, requested: qty, sellable: free, reserved,
          slotIndex });
      }
      return 0;
    }
    const held = Math.max(0, Math.floor(Number(hold.items[commodityId]) || 0));
    qty = Math.min(qty, sealedBreach ? held : free);
    if (slotIndex != null) qty = Math.min(qty, hold.slots[slotIndex] ? hold.slots[slotIndex].qty : 0);
    if (qty <= 0) return 0;
    const richSources = richLotSourcesForQty(state.player.cargo, commodityId, qty);
    const releaseBodies = richSources.length + (richSources.reduce((n, r) => n + r.richQty, 0) < qty ? 1 : 0);
    // Only a calm, clear set-down inside Scale 4 changes the existing release impulse.
    // Hot-dock spills retain their own bay law; all other jettisons remain fast.
    const deckRelease = options?.bay ? null : kesslerCargoRelease(state, player, JETTISON_POD_RADIUS, JETTISON_CLEARANCE, releaseBodies);
    if (deckRelease?.blocked) {
      this.bus?.emit('toast', { text: deckRelease.reason === 'clearance'
        ? 'Scale 4 needs clearance around the hull. Move toward the ring center; if your hull cannot fit, jettison outside and tow the pod in.'
        : 'Scale 4 release blocked behind the hull. Make room, or release one free unit at a time.', kind: 'warn', ttl: 5 });
      return 0;
    }
    this._jettisonInFlight = true;
    let removed = 0, dumped = 0;
    const acceptedRich = new Map();
    try {
      removed = slotIndex != null
        ? removeCargoFromSlot(state, slotIndex, qty)
        : removeCargo(state, commodityId, qty);
      if (removed <= 0) return 0;
      const px = player.pos.x, pz = player.pos.z;
      const rot = Number.isFinite(player.rot) ? player.rot : 0;
      const fx = Math.cos(rot), fz = Math.sin(rot);
      const r = Math.max(0, Number(player.radius) || 0) + JETTISON_POD_RADIUS + JETTISON_CLEARANCE;
      const vx = Number.isFinite(player.vel && player.vel.x) ? player.vel.x : 0;
      const vz = Number.isFinite(player.vel && player.vel.z) ? player.vel.z : 0;
      const def = defOf(state, commodityId);
      const unitMass = def && Number.isFinite(def.mass) ? def.mass : 0.5;
      const bay = !!(options && options.bay);
      // A deliberate dump leaves aft at eject speed. A hot dock leaves the pods beside the hull,
      // almost stopped, so they sit in the bay instead of riding the approach back out the lane.
      // A calm release inside the Scale 4 ring is a gentle set-down instead.
      const eject = bay ? 0 : deckRelease ? deckRelease.ejectSpeed : JETTISON_EJECT_SPEED * volatileThrowSpeedScale(commodityId);
      let deckSlot = 0;
      const spawnJettisonPod = (amount, richSource = null) => {
        if (!(amount > 0)) return;
        const slot = bay ? Math.max(0, Math.floor(Number(options && options.slot) || 0)) : 0;
        const along = bay ? (slot - 0.5) * (JETTISON_POD_RADIUS * 2.4) : 0;
        const pos = deckRelease ? deckRelease.positions[deckSlot] : bay
          ? { x: px - fz * r + fx * along, z: pz + fx * r + fz * along }
          : { x: px - fx * r, z: pz - fz * r };
        if (deckRelease) {
          // Cargo removal and prior pod admission publish synchronous events. Re-read
          // the current pilot and remaining clear slots before committing this body.
          // A changed pose/context or new obstacle refuses through the existing refund
          // path; it must never fall back to fast ejection or a stale world position.
          const current = kesslerCargoRelease(state, player, JETTISON_POD_RADIUS,
            JETTISON_CLEARANCE, releaseBodies, deckSlot);
          const here = current?.positions?.[deckSlot++];
          if (!current || current.blocked || !here || here.x !== pos.x || here.z !== pos.z
            || player.pos.x !== px || player.pos.z !== pz || player.vel.x !== vx || player.vel.z !== vz
            || (Number.isFinite(player.rot) ? player.rot : 0) !== rot) return;
        }
        const vel = bay
          ? { x: vx * 0.04, z: vz * 0.04 }
          : { x: vx - fx * eject, z: vz - fz * eject };
        // Industrial-beam payload body: mass, collides, tetherable, flags.persistent. Not a TTL pickup.
        const pod = spawnJettisonedCargoPod(state, {
          pos,
          vel,
          radius: JETTISON_POD_RADIUS,
          commodityId,
          amount,
          unitMass,
          richSource,
          pickupEmbargoUntil: state.simTime + JETTISON_PICKUP_EMBARGO_S,
          factionId: player.factionId || 'player',
          ownerId: player.id,
        }, this.helpers);
        if (pod && pod.alive !== false) {
          markDroppedFreight(state, pod, Math.max(0, amount - Math.max(0, free - dumped)));
          dumped += amount;
          if (richSource) acceptedRich.set(richSource.lotId, (acceptedRich.get(richSource.lotId) || 0) + amount);
        }
      };
      let allocated = 0;
      for (const richSource of richSources) {
        const amount = Math.min(removed - allocated, richSource.richQty);
        spawnJettisonPod(amount, richSource);
        allocated += amount;
      }
      spawnJettisonPod(Math.max(0, removed - allocated));
    } finally {
      try {
        const retained = removed - dumped;
        if (retained > 0) {
          // This is the return of existing custody, not a new pickup. Even a synchronous
          // fit/capacity change cannot make refused pods erase the pilot's original stock —
          // the units land back as stacks (over-cap tail included), never as a written total.
          const hold = state.player.cargo;
          const retDef = defOf(state, commodityId);
          fillSlots(hold.slots, hold.slotCount, commodityId, retained,
            retDef ? unitsPerSlotForDef(retDef) : 20, { overflow: true });
          for (const source of richSources) {
            const amount = source.richQty - (acceptedRich.get(source.lotId) || 0);
            if (amount > 0) appendRichLot(hold, source, commodityId, amount);
          }
          this.recompute(state);
          emitChanged(state, hold);
        }
        // Accepted pods are already physical custody even if a later admission throws.
        // Their public verb receipt must land before the exception leaves this attempt.
        // LAW-10: the receipt names the legality and what is left aboard, so an active
        // customs scan can tell a dumped scanned lot (hold reads clean → aborted scan
        // with a suspicion note) from an unrelated dump. Additive only — the pod keeps
        // its contraband stamp, so a later cone/weir read still prices heat as before.
        if (dumped > 0 && this.bus && typeof this.bus.emit === 'function') {
          const lotDef = defOf(state, commodityId);
          const holdRemaining = Math.max(0,
            Math.floor(Number(state.player.cargo.items[commodityId]) || 0));
          this.bus.emit('cargo:jettisoned', {
            commodityId,
            amount: dumped,
            legality: (lotDef && lotDef.legality) || 'legal',
            holdRemaining,
          });
          // Contract owner notification: confirmed seal breaches ride their own event so
          // missions/contracts can settle the lost freight; the screen's confirmation is
          // what made this dump legal in the first place.
          const sealedAmount = sealedBreach ? Math.max(0, dumped - free) : 0;
          if (sealedAmount > 0) {
            this.bus.emit('cargo:sealedFreightJettisoned', {
              commodityId, amount: dumped, sealedAmount, reserved,
            });
          }
        }
      } finally { this._jettisonInFlight = false; }
    }
    return dumped;
  },
};

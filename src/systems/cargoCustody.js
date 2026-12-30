import { occupantGenerationOf } from '../core/entity.js';
import { cargoIdentityOf, identityFromManifest } from '../data/cargoIdentity.js';

// SalvagePool is the inventory. These rows only identify the lots still in
// that pool, so a second beam pass cannot open another copy of a shipment.
export function transferRackLots(victim, spine, rack, retained, bus, stampCarrier) {
  const data = victim?.data;
  const manifest = data?.cargoManifest;
  if (!manifest?.lines?.length || !spine?.data || data.manifestPayloadDropped
      || data.freightCustody || data.freightRewardOwner === 'manifest_custody') return false;
  const lots = new Map();
  for (const line of manifest.lines) {
    const lotId = line.lotId || manifest.lotId || manifest.manifestId;
    const qty = Math.floor(Number(line.qty));
    if (typeof lotId !== 'string' || !lotId || !line.commodityId || !Number.isSafeInteger(qty) || qty <= 0) return false;
    let lot = lots.get(lotId);
    if (!lot) {
      // The first sealed lot is outboard unless the author named a rack.
      // Splitting a seal by quantity would make one sellable id live twice.
      const seamId = line.rackSeamId || manifest.rackSeamId;
      const freed = rack && (seamId ? rack.data.fractureSeamId === seamId
        : lots.size === 0 && /_(port|starboard)_/.test(rack.data.fractureSeamId));
      lot = { body: freed ? rack : spine, lines: [] };
      lots.set(lotId, lot);
    }
    lot.lines.push({ lotId, commodityId: line.commodityId, qty });
  }
  // The durable marker reserves a share of the cargo on ordinary deaths.
  // Replace that reservation with the actual intact lots on a seam break.
  const pool = spine.data.salvagePool ||= {};
  for (const [id, qty] of Object.entries(retained || {})) {
    if (pool[id] > qty) pool[id] -= qty;
    else delete pool[id];
  }
  for (const { body, lines } of lots.values()) {
    const hold = body.data.salvagePool ||= {};
    const records = body.data.salvageLots ||= [];
    for (const row of lines) {
      hold[row.commodityId] = (hold[row.commodityId] || 0) + row.qty;
      records.push(row);
    }
    if (body === rack) {
      (body.flags ||= {}).persistent = true;
      body.data.homeSectorId = spine.data.homeSectorId ?? data.homeSectorId;
    }
  }
  if (spine.data.salvageLots?.length) stampCarrier(spine, victim);
  if (rack?.data?.salvageLots?.length) stampCarrier(rack, victim);
  data.manifestPayloadDropped = true;
  for (const [lotId, { body }] of lots) {
    bus?.emit('freight:custodyChanged', { manifestId: manifest.manifestId, lotId, carrierId: victim.id,
      holderId: body.id, holderGeneration: occupantGenerationOf(body), holderKind: 'wreck', reason: 'rack_severed' });
  }
  return true;
}

/** PQ-148.03 — copy origin/destination/owner onto pod data without inventing a second cargo writer. */
export function stampCargoIdentity(target, spec = {}) {
  if (!target || !spec || typeof spec !== 'object') return target;
  const identity = spec.cargoIdentity && typeof spec.cargoIdentity === 'object'
    ? spec.cargoIdentity
    : (identityFromManifest(spec, spec) || cargoIdentityOf(spec));
  const originId = spec.originId ?? spec.originStationId ?? (identity && identity.originId);
  const destinationId = spec.destinationId ?? spec.destStationId ?? (identity && identity.destinationId);
  const ownerId = spec.ownerId != null ? spec.ownerId : (identity && identity.ownerId);
  const ownerName = spec.ownerName != null ? spec.ownerName : (identity && identity.ownerName);
  if (originId != null) target.originId = originId;
  if (destinationId != null) target.destinationId = destinationId;
  if (ownerId != null) target.ownerId = ownerId;
  if (ownerName != null) target.ownerName = ownerName;
  const stamped = cargoIdentityOf(target);
  if (stamped) target.cargoIdentity = stamped;
  return target;
}

export function displayNameOf(entity) {
  if (!entity) return null;
  const data = entity.data || {};
  return data.displayName || data.name || data.freighterLabel || data.freighterName || entity.name || null;
}

// BREAK-SCATTER: the carrier stamp shared by the kill path (lootShards) and the
// seam-split path (hullFracture) so a severed rack's lots carry the same identity
// whichever lane moved them.
export function stampManifestCarrier(entity, victim) {
  const manifest = victim.data.cargoManifest;
  entity.data.sourceVictimId = victim.id;
  if (victim.data.openingRockCollateral && typeof victim.data.openingRockCollateral === 'object') {
    entity.data.openingRockCollateral = { ...victim.data.openingRockCollateral };
  }
  entity.data.manifestId = typeof manifest.manifestId === 'string' ? manifest.manifestId : null;
  stampCargoIdentity(entity.data, identityFromManifest(manifest, {
    ownerId: manifest.ownerId || victim.id,
    ownerName: manifest.ownerName || displayNameOf(victim),
    originId: manifest.originId || manifest.originStationId,
    destinationId: manifest.destinationId || manifest.destStationId,
    role: manifest.role || 'civilian',
    isCivilian: true,
  }) || {
    ownerId: victim.id,
    ownerName: displayNameOf(victim),
    originId: manifest.originId || manifest.originStationId || null,
    destinationId: manifest.destinationId || manifest.destStationId || null,
  });
}

export function releaseRackLots(lots, commodityId, amount, spawn) {
  let released = 0;
  for (const lot of lots) {
    if (lot.commodityId !== commodityId || lot.qty <= 0) continue;
    const want = Math.min(lot.qty, amount - released);
    const got = spawn(want, { lotId: lot.lotId, sourceKind: 'wreck_salvage' });
    lot.qty -= got;
    released += got;
    if (got !== want || released >= amount) return released;
  }
  return released + spawn(amount - released, null);
}

/** The same private parcel on the board and in the active mission bag. A pilot's
 * loose stolen goods or another sealed shipment never authorize a handover. */
export function isHaulerSideLot(row) {
  return row?.type === 'smuggling_run' && row.preloadedCargo === true
    && row.params?.haulerSideLot === true && row.params.cmdtyId === 'cmdty_stolen_goods'
    && row.params.qty === 1 && row.stationId === 'station_coalition' && row.destStationId === 'station_helios';
}
// PQ-177.06 — operation-owned cargo and one-commit sales.
// Production adapter for tools/reference/.../transferPlan.mjs semantics. That file is never imported.
// Canonical writers stay economy→credits and cargo→player cargo. An operation hold is NOT the
// player hold: workers may only move their own shipment.

export function ensureShipment(group) {
  if (!group || typeof group !== 'object') return null;
  if (!group.shipment || typeof group.shipment !== 'object') {
    group.shipment = {
      id: `shipment:${group.id || 'op'}`,
      owner: `operation:${group.id || 'op'}`,
      origin: group.sectorId || null,
      destination: null,
      items: {},
      deliveryState: 'loading',
    };
  }
  if (!group.shipment.items || typeof group.shipment.items !== 'object' || Array.isArray(group.shipment.items)) {
    group.shipment.items = {};
  }
  if (!group.saleReceipts || typeof group.saleReceipts !== 'object' || Array.isArray(group.saleReceipts)) {
    group.saleReceipts = {};
  }
  return group.shipment;
}

export function shipmentUsed(group) {
  const shipment = ensureShipment(group);
  if (!shipment) return 0;
  let used = 0;
  for (const qty of Object.values(shipment.items)) used += Math.max(0, qty | 0);
  return used;
}

export function shipmentQty(group, good) {
  const shipment = ensureShipment(group);
  if (!shipment || !good) return 0;
  return Math.max(0, shipment.items[good] | 0);
}

export function addToShipment(group, good, qty, capVolume) {
  const shipment = ensureShipment(group);
  if (!shipment || !good) return 0;
  const want = Math.max(0, Math.floor(Number(qty) || 0));
  if (want <= 0) return 0;
  const cap = Math.max(0, Math.floor(Number(capVolume) || 0));
  const room = Math.max(0, cap - shipmentUsed(group));
  const take = cap > 0 ? Math.min(want, room) : want;
  if (take <= 0) return 0;
  shipment.items[good] = (shipment.items[good] | 0) + take;
  shipment.deliveryState = 'loading';
  return take;
}

export function takeFromShipment(group, good, qty) {
  const shipment = ensureShipment(group);
  if (!shipment || !good) return 0;
  const want = Math.max(0, Math.floor(Number(qty) || 0));
  const have = shipment.items[good] | 0;
  const take = Math.min(want, have);
  if (take <= 0) return 0;
  const left = have - take;
  if (left <= 0) delete shipment.items[good];
  else shipment.items[good] = left;
  return take;
}

export function tradeFingerprint(plan) {
  return JSON.stringify([
    plan.stationId || null,
    plan.good,
    plan.quantity,
    plan.unitPrice,
    plan.quoteVersion,
  ]);
}

export function commitShipmentSale(group, plan, apply) {
  const shipment = ensureShipment(group);
  if (!shipment) return { ok: false, reason: 'no_shipment' };
  const intentId = plan && plan.intentId;
  if (typeof intentId !== 'string' || !intentId) return { ok: false, reason: 'invalid_intent' };
  const prior = group.saleReceipts[intentId];
  if (prior) {
    if (prior.fingerprint !== tradeFingerprint(plan)) {
      return { ok: false, reason: 'receipt_id_collision' };
    }
    return { ok: true, duplicate: true, receipt: prior.receipt };
  }
  const quantity = Math.max(0, Math.floor(Number(plan.quantity) || 0));
  if (quantity <= 0) return { ok: false, reason: 'invalid_quantity' };
  if (shipmentQty(group, plan.good) < quantity) return { ok: false, reason: 'insufficient_stock' };
  const removed = takeFromShipment(group, plan.good, quantity);
  if (removed !== quantity) return { ok: false, reason: 'insufficient_stock' };
  const credited = apply && typeof apply === 'function' ? apply(plan) : 0;
  const receipt = {
    id: intentId,
    stationId: plan.stationId || null,
    good: plan.good,
    quantity,
    unitPrice: plan.unitPrice | 0,
    total: plan.total | 0,
    quoteVersion: plan.quoteVersion,
    credited: credited | 0,
  };
  group.saleReceipts[intentId] = { fingerprint: tradeFingerprint(plan), receipt };
  shipment.destination = plan.stationId || shipment.destination;
  shipment.deliveryState = shipmentUsed(group) > 0 ? 'loading' : 'delivered';
  group.pendingSale = null;
  return { ok: true, duplicate: false, receipt };
}

// Retry correlation only needs the newest intents. Like the pod-intake and cargo-kill rings,
// the journal is insertion-ordered and sheds its oldest rows past the cap, so market:*/freight:*
// receipts cannot grow the save without bound.
export const COMMITTED_INTENTS_CAP = 512;

/** Drop the oldest keys of an insertion-ordered journal, in place, past COMMITTED_INTENTS_CAP. */
export function boundCommittedIntents(journal) {
  if (!journal || typeof journal !== 'object') return journal;
  const keys = Object.keys(journal);
  for (let i = 0; i + COMMITTED_INTENTS_CAP < keys.length; i++) delete journal[keys[i]];
  return journal;
}

export function ensureCommittedIntents(state) {
  if (!state || !state.economy) return null;
  if (!state.economy.committedIntents || typeof state.economy.committedIntents !== 'object'
    || Array.isArray(state.economy.committedIntents)) {
    state.economy.committedIntents = {};
  }
  return boundCommittedIntents(state.economy.committedIntents);
}

// ── AL-STORY-1 (row 423) — manifest declarations vs the rope's own reading ──────────────
// Pure helpers: they never move cargo, alter an entity's mass, or touch shipment records.
// The declaration lives on the mission's params (params.massDeclaration); the measured
// number comes off the live body only.

/**
 * The declared-mass metadata an ACTIVE mission carries for this physical target, or null.
 * The target must be stamped with that mission's identity (data.missionId / data.missionTag)
 * and the declaration's durable target slot — unrelated asteroids, escorts, and ambient
 * cargo never carry a declaration.
 */
export function massDeclarationForTarget(state, target) {
  if (!state || !target || target.alive === false || target.destroyed === true) return null;
  if (!state.entities?.get || state.entities.get(target.id) !== target) return null;
  const data = target.data && typeof target.data === 'object' ? target.data : null;
  if (!data) return null;
  const missionId = data.missionId != null && data.missionId !== ''
    ? String(data.missionId)
    : (data.missionTag != null && data.missionTag !== '' ? String(data.missionTag) : null);
  if (!missionId) return null;
  const active = state.missions && Array.isArray(state.missions.active) ? state.missions.active : null;
  if (!active) return null;
  const mission = active.find((m) => m && String(m.id) === String(missionId));
  if (!mission || mission.status !== 'active' || mission.type !== 'tow_recovery') return null;
  if (!Array.isArray(mission.targetEntityIds)
      || !mission.targetEntityIds.some(id => String(id) === String(target.id))) return null;
  const decl = mission.params && mission.params.massDeclaration;
  if (!decl || typeof decl !== 'object') return null;
  const declaredMassT = Number(decl.declaredMassT);
  const targetSlot = Number(decl.targetSlot);
  if (!Number.isFinite(declaredMassT) || !(declaredMassT > 0)
      || !Number.isSafeInteger(targetSlot) || targetSlot < 0) return null;
  if (massTargetSlotOf(data, missionId) !== targetSlot) return null;
  return {
    version: Number.isFinite(Number(decl.version)) ? Number(decl.version) : 1,
    kind: typeof decl.kind === 'string' && decl.kind ? decl.kind : null,
    declaredMassT,
    issuer: typeof decl.issuer === 'string' && decl.issuer ? decl.issuer : null,
    reference: decl.reference != null ? String(decl.reference) : null,
    targetSlot,
    missionId: String(mission.id),
    sourceOfferId: mission.sourceOfferId != null ? String(mission.sourceOfferId) : String(mission.id),
    issuingStationId: mission.destStationId != null ? String(mission.destStationId) : null,
  };
}

// A mission owner grants this transient lease only while stamping the actual original
// recovery body. Saved declaration fields alone never grant a Line-tier exception.
const massScaleTowLeases = new WeakMap();
const MASS_SCALE_ISSUERS = Object.freeze({ weight_audit: 'station_helios', sealed_recovery: 'station_smuggler', carrier_frame: 'station_ceres' });
function activeMassScaleTowMission(state, target) {
  if (!target || target.alive !== true || !(target.hull > 0) || target.type !== 'asteroid'
    || state?.entities?.get(target.id) !== target || target.data?.physicalRole !== 'slag_core') return null;
  const data=target.data,mission=state.missions?.active?.find(m=>m?.status==='active'
    &&m.type==='tow_recovery'&&m.id===data.missionId&&m.id===data.missionTag);
  const decl=mission?.params?.massDeclaration,stationId=MASS_SCALE_ISSUERS[decl?.kind];
  if (!mission || !stationId || decl.version!==1 || decl.targetSlot!==0
    || mission.destStationId!==stationId
    || mission.sourceOfferId!==`eco_mass_scale_${decl.kind}_${stationId}`
    || data.missionTargetSlot!==0 || data.identityKey!==`mission:${mission.id}:0`
    || !data.worldRecordId || !Number.isFinite(decl.declaredMassT) || !(decl.declaredMassT>0)) return null;
  return mission;
}
export function registerMassScaleTow(state, target, mission) {
  const generation=occupantGenerationOf(target);
  if (generation==null || activeMassScaleTowMission(state,target)!==mission) return false;
  massScaleTowLeases.set(target,{state,generation,mission,recordId:target.data.worldRecordId,identity:target.data.identityKey});
  return true;
}
export function isOriginalMassScaleTow(state, target) {
  const lease=target&&massScaleTowLeases.get(target),mission=activeMassScaleTowMission(state,target);
  return !!(lease&&mission&&lease.state===state&&lease.mission===mission
    &&lease.generation===occupantGenerationOf(target)&&lease.recordId===target.data.worldRecordId
    &&lease.identity===target.data.identityKey&&massDeclarationForTarget(state,target));
}

// Mirror of missions.js's missionTargetSlotOf (module-private there): explicit
// data.missionTargetSlot first, then the `mission:<id>:<slot>` identityKey tail.
function massTargetSlotOf(data, missionId) {
  const explicit = Number(data.missionTargetSlot);
  if (Number.isInteger(explicit) && explicit >= 0) return explicit;
  const identity = typeof data.identityKey === 'string' ? data.identityKey : '';
  const prefix = `mission:${missionId}:`;
  if (!identity.startsWith(prefix)) return null;
  const tail = identity.slice(prefix.length);
  if (!/^\d+$/.test(tail)) return null;
  const parsed = Number(tail);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/** Read the native-normalized body mass when published; entity mass is the pre-body fallback.
 * A mission's declaration and pre-physics spawn hint never override the mass the line moves.
 */
export function physicalMassT(target) {
  if (!target || target.alive === false || target.destroyed === true) return null;
  const bodyMass = Number(target.physicsBody?.mass);
  if (Number.isFinite(bodyMass) && bodyMass > 0) return bodyMass;
  const mass = Number(target.mass);
  return Number.isFinite(mass) && mass > 0 ? mass : null;
}

/** Declared vs measured. Pure arithmetic over two positive masses; null on invalid input. */
export function massDiscrepancy(declaredMassT, measuredMassT) {
  const declared = Number(declaredMassT);
  const measured = Number(measuredMassT);
  if (!Number.isFinite(declared) || !Number.isFinite(measured)
      || !(declared > 0) || !(measured > 0)) return null;
  const deltaMassT = measured - declared;
  const ratio = measured / declared;
  if (!Number.isFinite(ratio) || !(ratio > 0)) return null;
  return {
    declaredMassT: declared,
    measuredMassT: measured,
    deltaMassT,
    ratio,
    discrepant: Math.abs(deltaMassT) > Math.max(0.1, declared * 0.05),
  };
}

/**
 * Normalize the economyContracts.massScale save slice. Tolerant of old saves — a missing
 * or malformed slice yields the empty shape; every retained row is plain serializable data.
 */
export function normalizeMassScaleState(raw) {
  const out = { version: 1, slips: {}, completed: {}, fenceOffers: {} };
  if (raw && typeof raw === 'object' && Array.isArray(raw.pendingNotices)) {
    for (const row of raw.pendingNotices) {
      if (!row || typeof row !== 'object' || typeof row.text !== 'string' || !row.text) continue;
      out.pendingNotices = out.pendingNotices || [];
      if (out.pendingNotices.length < 8) {
        out.pendingNotices.push({
          text: row.text,
          statusText: row.statusText != null ? String(row.statusText) : null,
        });
      }
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  if (raw.slips && typeof raw.slips === 'object' && !Array.isArray(raw.slips)) {
    for (const key of Object.keys(raw.slips).sort()) {
      const row = normalizeMassSlip(raw.slips[key]);
      if (row) out.slips[row.slipId] = row;
    }
  }
  if (raw.completed && typeof raw.completed === 'object' && !Array.isArray(raw.completed)) {
    for (const key of Object.keys(raw.completed).sort()) {
      if (raw.completed[key]) out.completed[String(key)] = true;
    }
  }
  if (raw.fenceOffers && typeof raw.fenceOffers === 'object' && !Array.isArray(raw.fenceOffers)) {
    for (const key of Object.keys(raw.fenceOffers).sort()) {
      const row = normalizeFenceOffer(raw.fenceOffers[key]);
      if (row) out.fenceOffers[String(key)] = row;
    }
  }
  return out;
}

function normalizeMassSlip(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const slipId = typeof raw.slipId === 'string' && raw.slipId ? raw.slipId : null;
  const kind = typeof raw.kind === 'string' && raw.kind ? raw.kind : null;
  const discrepancy = massDiscrepancy(raw.declaredMassT, raw.measuredMassT);
  const targetSlot = Number(raw.targetSlot);
  const sourceOfferId = raw.sourceOfferId != null ? String(raw.sourceOfferId) : null;
  if (!slipId || !kind || !discrepancy
      || !Number.isSafeInteger(targetSlot) || targetSlot < 0 || !sourceOfferId) return null;
  const filedAtStations = {};
  const filed = raw.filedAtStations;
  if (filed && typeof filed === 'object' && !Array.isArray(filed)) {
    for (const stationId of Object.keys(filed).sort()) {
      const row = filed[stationId];
      if (!row || typeof row !== 'object') continue;
      filedAtStations[String(stationId)] = {
        outcome: row.outcome != null ? String(row.outcome) : null,
        tick: Number.isFinite(Number(row.tick)) ? Number(row.tick) : null,
        simTime: Number.isFinite(Number(row.simTime)) ? Number(row.simTime) : null,
      };
    }
  }
  return {
    slipId,
    sourceOfferId,
    missionId: raw.missionId != null ? String(raw.missionId) : null,
    kind,
    issuer: raw.issuer != null ? String(raw.issuer) : null,
    reference: raw.reference != null ? String(raw.reference) : null,
    targetSlot,
    ...discrepancy,
    issuingStationId: raw.issuingStationId != null ? String(raw.issuingStationId) : null,
    weighedTick: Number.isFinite(Number(raw.weighedTick)) ? Number(raw.weighedTick) : null,
    weighedSimTime: Number.isFinite(Number(raw.weighedSimTime)) ? Number(raw.weighedSimTime) : null,
    filedAtStations,
    ...(raw.storyLine === true ? { storyLine: true } : {}),
  };
}

function normalizeFenceOffer(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const offerId = typeof raw.offerId === 'string' && raw.offerId ? raw.offerId : null;
  if (!offerId) return null;
  return { offerId, completed: raw.completed === true };
}

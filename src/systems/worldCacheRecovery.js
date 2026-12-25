// Vesta and Pallas have distinct decisions and save schemas. Both recover
// a single finite cargo lot from the position the player investigated.
import { queryLane } from '../core/entityQuery.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import {
  VESTA_ORE_CACHE, VESTA_ORE_CACHE_CHOICES, normalizeVestaOreCacheState, vestaOreCacheChoice,
} from '../data/vestaOreCache.js';
import {
  PALLAS_HIDDEN_CACHE, PALLAS_HIDDEN_CACHE_CHOICES, PALLAS_HIDDEN_CACHE_LOTS,
  PALLAS_HIDDEN_CACHE_RESOLUTION_ID, normalizePallasHiddenCacheState,
  pallasHiddenCacheChoice, pallasHiddenCacheLot,
} from '../data/pallasHiddenCache.js';

const VESTA = {
  ...VESTA_ORE_CACHE,
  key: 'vestaOreCache', kind: 'ore', source: 'vesta_ore_cache',
  cluePoiId: VESTA_ORE_CACHE.relayPoiId, clueSignalId: VESTA_ORE_CACHE.relaySignalId,
  carrier: 'physical_relay_ore_residue',
  resolution: 'vesta-ore-cache:resolution:v1', title: 'SHIFT-END CACHE',
  phase: { preserve: 'preserved', report: 'reported', take: 'taken' },
  details: {
    preserve: 'Seal left intact. The fixed cache remains in the ship chart for a later return.',
    report: 'DMC dispatch acknowledged the sealed cache report.',
    take: 'Seal opened. Six units of legal nickel ore remain a physical recovery, limited by hold space.',
  },
};
const PALLAS = {
  ...PALLAS_HIDDEN_CACHE,
  key: 'pallasHiddenCache', kind: 'cargo', source: 'pallas_hidden_cache',
  carrier: 'physical_pirate_wreck_manifest',
  resolution: PALLAS_HIDDEN_CACHE_RESOLUTION_ID, title: 'BLACK-WAKE CACHE',
  phase: { recover: 'recovered', report: 'reported', criminal_use: 'criminal_used' },
  details: {
    recover: 'Weapons case secured. The finite restricted lot remains a physical pickup at the cache.',
    report: 'Drift Market logged the Pallas cache report through its own station desk.',
    criminal_use: 'Custody tags burned. The finite stolen-goods lot remains a physical pickup at the cache.',
  },
};

const worldCacheLotScratch = [];
function findCacheLotEntity(state, lotKey, lotId) {
  if (!state || !lotKey || lotId == null) return null;
  for (const lane of ['pickups', 'payloads']) {
    const list = queryLane(state, lane, worldCacheLotScratch, 'list');
    for (let i = 0; i < list.length; i++) {
      const entity = list[i];
      if (entity && entity.alive !== false && entity.data && entity.data[lotKey] === lotId) {
        worldCacheLotScratch.length = 0;
        return entity;
      }
    }
    worldCacheLotScratch.length = 0;
  }
  return null;
}


function investigate(world, def, own, payload) {
  const completedAt = Math.max(0, Number(payload.completedAt) || Number(world.state.simTime) || 0);
  if (payload.poiId === def.cluePoiId) {
    if (own.phase !== 'unfound') return false;
    own.phase = 'searching';
    own.evidence = {
      evidenceId: def.evidenceId, sourcePoiId: def.cluePoiId, signalId: def.clueSignalId,
      foundAt: completedAt, carrier: def.carrier,
    };
    own.search = {
      center: sectorLocalToGlobalForSector(def.searchCenterLocal, def.sectorId),
      radius: def.searchRadiusWu, sourceEvidenceId: def.evidenceId,
    };
    world.bus.emit(def.key + ':clueRecovered', {
      recordId: own.recordId, sectorId: def.sectorId, phase: own.phase,
      evidence: { ...own.evidence }, search: { ...own.search, center: { ...own.search.center } },
    });
    return true;
  }
  if (payload.poiId !== def.cachePoiId || own.phase !== 'searching') return false;
  const pos = payload.pos;
  own.phase = 'choice';
  own.cache = {
    poiId: def.cachePoiId,
    fixedPos: pos && Number.isFinite(Number(pos.x)) && Number.isFinite(Number(pos.z))
      ? { x: Number(pos.x), z: Number(pos.z) }
      : sectorLocalToGlobalForSector(def.cacheLocalPos, def.sectorId),
    foundAt: completedAt,
  };
  if (def === VESTA) world._presentVestaOreCacheDecision('physical-investigation');
  else world._presentPallasHiddenCacheDecision('physical-investigation');
  return true;
}

function resolveChoice(world, def, own, payload, choice) {
  if (own.phase !== 'choice' || !own.cache || own.receipt || !choice) return false;
  if (payload.recordId && payload.recordId !== own.recordId) return false;
  const report = choice.id === 'report';
  if (report && def === PALLAS && !world._canReportPallasHiddenCache()) return false;
  const lot = def === PALLAS ? pallasHiddenCacheLot(choice.id) : choice.id === 'take' ? VESTA : null;
  const resolvedAt = Math.max(0, Number(world.state.simTime) || 0);
  own.phase = def.phase[choice.id];
  own.choiceId = choice.id;
  own.resolvedAt = resolvedAt;
  own.receipt = {
    id: def.resolution, recordId: own.recordId, sectorId: def.sectorId, cachePoiId: def.cachePoiId,
    choiceId: choice.id, outcome: own.phase, title: def.title + ' ' + choice.label,
    detail: def.details[choice.id], resolvedAt,
  };
  // Commit the receipt and lot before any synchronous event can read the save.
  if (report) {
    if (def.reportStationId) own.receipt.stationId = def.reportStationId;
    own.receipt.factionId = def.reportFactionId;
    own.receipt.repDelta = def.reportRepDelta;
    world.bus.emit('faction:repDelta', {
      factionId: def.reportFactionId, delta: def.reportRepDelta, reason: def.source + '_report',
    });
  } else if (lot) {
    const { lotId, provenanceId, commodityId, totalQty } = lot;
    Object.assign(own.receipt, { lotId, commodityId, totalQty });
    own.cargoLot = {
      lotId, provenanceId, commodityId, totalQty, collectedQty: 0, lostQty: 0,
      remainingQty: totalQty, collectionReceipts: [],
    };
    if (def === VESTA) world._spawnVestaOreCachePickup(def.sectorId);
    else world._spawnPallasHiddenCachePickup(def.sectorId);
  }
  world.bus.emit(def.key + ':resolved', {
    recordId: own.recordId, choiceId: choice.id, receipt: { ...own.receipt },
  });
  return true;
}

function spawnPickup(world, def, own, lot) {
  const cargo = own.cargoLot;
  if (!lot || !own.cache || !cargo || !(cargo.remainingQty > 0)) return null;
  if (cargo.lotId !== lot.lotId || cargo.provenanceId !== lot.provenanceId
    || cargo.commodityId !== lot.commodityId) return null;
  const lotKey = def.key + 'LotId';
  const live = findCacheLotEntity(world.state, lotKey, lot.lotId);
  if (live) return live;
  const entity = world.helpers.spawnEntity({
    type: 'pickup', pos: { ...own.cache.fixedPos }, vel: { x: 0, z: 0 },
    radius: 1.5, mass: 0.1, collides: true, ttl: Infinity,
    data: {
      kind: def.kind, commodityId: lot.commodityId, amount: cargo.remainingQty,
      name: lot.pickupName || 'Shift-End Nickel Ore',
      [lotKey]: lot.lotId, [def.key + 'Revision']: cargo.collectedQty + cargo.lostQty,
      richLotSource: {
        lotId: lot.lotId, provenanceId: lot.provenanceId, sourceKind: def.source,
        sourcePoiId: def.cachePoiId, recordId: def.recordId,
        choiceId: def === VESTA ? 'take' : own.choiceId,
        lotQty: cargo.remainingQty, sourceOwner: 'player',
      },
    },
  });
  world._stampHomeSector(entity, def.sectorId);
  world.bus.emit(def.key + ':pickupReady', {
    recordId: own.recordId, pickupId: entity.id,
    ...(def === PALLAS ? { lotId: lot.lotId } : {}),
    remainingQty: cargo.remainingQty, pos: { ...entity.pos },
  });
  return entity;
}

export const worldCacheRecovery = {
  _vestaOreCacheState() {
    const own = normalizeVestaOreCacheState(this.state.world.vestaOreCache);
    this.state.world.vestaOreCache = own;
    return own;
  },

  _pallasHiddenCacheState() {
    const own = normalizePallasHiddenCacheState(this.state.world.pallasHiddenCache);
    this.state.world.pallasHiddenCache = own;
    return own;
  },

  _presentVestaOreCacheDecision(source = 'world') {
    const own = this._vestaOreCacheState();
    if (own.phase !== 'choice' || !own.cache) return false;
    // Continue re-enters the sector before save:loaded announces that presentation state is ready.
    // Hold this one transient edge so the usable post-load prompt is not consumed early.
    if (source === 'sector-enter' && this._vestaDecisionNeedsRebind) return false;
    const signature = `${own.recordId}:${own.cache.foundAt}`;
    if (this._vestaDecisionSignature === signature) return false;
    this._vestaDecisionSignature = signature;
    this.bus.emit('vestaOreCache:decisionReady', {
      recordId: own.recordId,
      sectorId: VESTA_ORE_CACHE.sectorId,
      phase: own.phase,
      headline: 'SHIFT-END ORE CACHE',
      prompt: 'The seal is intact. Choose what the ship records and what leaves this rock.',
      source,
      choices: VESTA_ORE_CACHE_CHOICES.map((choice) => ({ ...choice })),
      fixedPos: { ...own.cache.fixedPos },
    });
    return true;
  },

  _canReportPallasHiddenCache() {
    const ui = this.state && this.state.ui;
    return !!(ui && ui.docked === true && ui.dockedStationId === PALLAS_HIDDEN_CACHE.reportStationId);
  },

  _presentPallasHiddenCacheDecision(source = 'world', stationId = null) {
    const own = this._pallasHiddenCacheState();
    if (own.phase !== 'choice' || !own.cache) return false;
    if (source === 'sector-enter' && this._pallasDecisionNeedsRebind) return false;
    const reportAvailable = stationId === PALLAS_HIDDEN_CACHE.reportStationId || this._canReportPallasHiddenCache();
    const signature = `${own.recordId}:${own.cache.foundAt}:${reportAvailable ? 'drift-report' : 'field'}`;
    if (this._pallasDecisionSignature === signature) return false;
    this._pallasDecisionSignature = signature;
    this.bus.emit('pallasHiddenCache:decisionReady', {
      recordId: own.recordId,
      sectorId: PALLAS_HIDDEN_CACHE.sectorId,
      phase: own.phase,
      headline: 'BLACK-WAKE WEAPONS CACHE',
      prompt: reportAvailable
        ? 'Drift Market can file the cache report. Other dispositions leave a physical lot at the fixed cache.'
        : 'The cache is fixed. Recover or criminal use leaves a physical lot at the cache; report only from Drift Market.',
      source,
      reportAvailable,
      reportStationId: PALLAS_HIDDEN_CACHE.reportStationId,
      choices: PALLAS_HIDDEN_CACHE_CHOICES.map((choice) => ({
        ...choice,
        available: choice.id !== 'report' || reportAvailable,
        ...(choice.id === 'report' && !reportAvailable
          ? { unavailableReason: 'Dock at Drift Market to file this report.' }
          : {}),
      })),
      fixedPos: { ...own.cache.fixedPos },
    });
    return true;
  },

  _onVestaOreCacheSignalInvestigated(payload) {
    return payload.sectorId === VESTA.sectorId && investigate(this, VESTA, this._vestaOreCacheState(), payload);
  },

  _onPallasHiddenCacheSignalInvestigated(payload) {
    return payload.sectorId === PALLAS.sectorId && investigate(this, PALLAS, this._pallasHiddenCacheState(), payload);
  },

  _onVestaOreCacheChoice(payload) {
    return resolveChoice(this, VESTA, this._vestaOreCacheState(), payload,
      vestaOreCacheChoice(String(payload.choiceId || payload.choice || '')));
  },

  _onPallasHiddenCacheChoice(payload) {
    return resolveChoice(this, PALLAS, this._pallasHiddenCacheState(), payload,
      pallasHiddenCacheChoice(String(payload.choiceId || payload.choice || '')));
  },

  _spawnVestaOreCachePickup(sectorId = this.state.world.currentSectorId) {
    if (sectorId !== VESTA.sectorId || this.state.world.currentSectorId !== sectorId) return null;
    const own = this._vestaOreCacheState();
    return own.phase === 'taken' ? spawnPickup(this, VESTA, own, VESTA) : null;
  },

  _spawnPallasHiddenCachePickup(sectorId = this.state.world.currentSectorId) {
    if (sectorId !== PALLAS.sectorId || this.state.world.currentSectorId !== sectorId) return null;
    const own = this._pallasHiddenCacheState();
    return spawnPickup(this, PALLAS, own, pallasHiddenCacheLot(own.choiceId));
  },

  // Most pickups are ordinary loot. Route by provenance before rebuilding
  // either durable cache or cloning its receipts.
  _collectCachePickup(payload) {
    const pickup = payload.pickupId != null ? this.state.entities?.get?.(payload.pickupId) : null;
    const data = pickup?.data;
    if (data?.jettisonedCargo) return false;
    const source = payload.lotSource || payload.richLotSource || data?.lotSource || data?.richLotSource;
    if (!source) return false;
    let own, def, lot;
    if (source.lotId === VESTA.lotId) {
      def = lot = VESTA;
      own = this._vestaOreCacheState();
      if (own.phase !== 'taken') return false;
    } else if (source.lotId === PALLAS_HIDDEN_CACHE_LOTS.recover.lotId
        || source.lotId === PALLAS_HIDDEN_CACHE_LOTS.criminal_use.lotId) {
      def = PALLAS;
      own = this._pallasHiddenCacheState();
      lot = pallasHiddenCacheLot(own.choiceId);
      if (!lot || source.lotId !== lot.lotId || source.commodityId && source.commodityId !== lot.commodityId) return false;
    } else return false;

    const cargo = own.cargoLot;
    if (source.provenanceId !== lot.provenanceId || !cargo || !(cargo.remainingQty > 0)) return false;
    const revisionKey = def.key + 'Revision';
    const revision = Math.max(0, Math.floor(Number(data?.[revisionKey]) || cargo.collectedQty + cargo.lostQty));
    const receiptId = lot.lotId + ':collection:' + revision;
    if (cargo.collectionReceipts.some((entry) => entry.id === receiptId)) return false;
    const playerPickup = payload.collectorId === this.state.playerId;
    const amount = playerPickup ? payload.acceptedAmount : payload.amount;
    const qty = Math.max(0, Math.min(cargo.remainingQty, Math.floor(Number(amount) || 0)));
    if (!(qty > 0)) return false;
    const acceptedQty = playerPickup ? qty : 0;
    const lostQty = playerPickup ? 0 : qty;
    cargo.collectedQty += acceptedQty;
    cargo.lostQty += lostQty;
    cargo.remainingQty = Math.max(0, cargo.totalQty - cargo.collectedQty - cargo.lostQty);
    cargo.collectionReceipts.push({ id: receiptId, acceptedQty, lostQty });
    if (cargo.collectionReceipts.length > 16) cargo.collectionReceipts.shift();
    if (data) data[revisionKey] = revision + qty;
    this.bus.emit(def.key + ':cargoChanged', {
      recordId: own.recordId, lotId: cargo.lotId, acceptedQty, lostQty,
      collectedQty: cargo.collectedQty, remainingQty: cargo.remainingQty,
    });
    return true;
  },
};

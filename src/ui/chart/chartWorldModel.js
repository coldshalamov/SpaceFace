// SpaceFace chart world model — one read-only data layer for every chart surface.
//
// Built from the published worker snapshot (the game `state` the sim steps:
// sector records, live entities, the dormant rock field) — never a second
// query into the sim, and never wall time: the model's clock is the snapshot's
// `simTime`, the frame-published pose time.
//
// `refresh(snapshot)` rebuilds the feature set (sector shapes, lanes, faction
// fronts, stations, gates, rock-field outlines, hazards, individual rocks,
// wrecks, pickups, live traffic) into a spatial tile index with one tile size
// per LOD band (see chartLod.js). Refresh is incremental at the tile level:
// a tile whose feature fingerprint is unchanged keeps its existing tile
// object; only changed or vanished tiles are replaced or dropped.
//
// This module also carries the contact-memory intel that used to live in
// src/ui/navigation/localSpaceMapModel.js (folded in, not kept beside it):
// sensor tracks with confidence decay, landmarks, market beacons and trade
// route ranking. Same class, same methods — the chart screen owns one
// instance, feeds it observations, and reads remembered contacts back through
// `projectTrack`. No DOM code; it can feed canvas, WebGL or accessibility views.

import { finite, clampNumber } from '../../core/math.js';
import {
  sectorGlobalOrigin,
  sectorLocalToGlobalForSector,
  sectorMembershipAtGlobal,
} from '../../data/sectorCoordinates.js';
import { SECTORS } from '../../data/sectors.js';
import {
  CHART_BANDS,
  chartBandRank,
  minBandForKind,
  normalizeChartBand,
  tileKeyFor,
} from './chartLod.js';

export const CHART_WORLD_SCHEMA_VERSION = 1;

// The kinds that move between refreshes and are drawn live, never baked into the ground.
const LIVE_KINDS = new Set(['traffic', 'wreck', 'pickup']);

const DEFAULTS = Object.freeze({
  contactHalfLifeS: 35,
  hostileHalfLifeS: 18,
  staticHalfLifeS: 3600,
  minimumConfidence: 0.04,
  positionQuantum: 0.1,
  velocityQuantum: 0.05,
});

export class ChartWorldModel {
  constructor(options = {}) {
    this.options = { ...DEFAULTS, ...options };
    this.tracks = new Map();
    this.marketBeacons = new Map();
    this.landmarks = new Map();
    this.timeS = 0;
    this.revision = 0;
    // Tile index: key (chartLod.tileKeyFor) -> { band, fingerprint, features }.
    this.tiles = new Map();
    this.featuresById = new Map();
    this._catalog = null;
    this._catalogInputs = [];
    this.sectorId = null;
    this.worldRevision = 0;
    // The ground's own counter: it moves only when a tile's terrain (everything but the moving
    // marks: traffic, wrecks, pickups) changed, so baked ground and the static marks key on it
    // and a passing ship never rebakes the minimap's ground.
    this.staticRevision = 0;
    this.lastRefresh = null;
    // featuresForBand answers, per band and sector, for the tile index at `_bandFeaturesRevision`.
    // The flight minimap and the chart read the same band several times a paint; the answer only
    // changes when a tile does, and every tile change bumps worldRevision.
    this._bandFeatures = new Map();
    this._bandFeaturesRevision = -1;
    this._staticBandFeatures = new Map();
    this._staticBandFeaturesRevision = -1;
  }

  advance(timeS) {
    this.timeS = Math.max(this.timeS, finite(timeS, this.timeS));
    this._decayTracks();
  }

  observeContact(contact, observation = {}) {
    if (!contact || contact.id == null) return null;
    const id = String(contact.id);
    const timeS = finite(observation.timeS, this.timeS);
    this.timeS = Math.max(this.timeS, timeS);
    const previous = this.tracks.get(id);
    const confidence = clampNumber(finite(observation.confidence, 1), 0, 1);
    const track = {
      id,
      kind: classify(contact),
      name: String(contact.name || previous && previous.name || id),
      factionId: contact.factionId ?? contact.faction ?? (previous ? previous.factionId : null),
      // An explicit reading wins; inheritance is only for callers that do not report hostility.
      //
      // This used to OR against the previous track, which made hostility a one-way latch. Hostility
      // is genuinely transient — a lawful patrol reads hostile only while the player is WANTED
      // (systems/scanner.js) — so once heat cleared, the live mark reverted to neutral while the
      // remembered mark stayed red forever. Worse, `hostile` also selects the decay half-life
      // (18s vs 35s), so a mis-latched track silently faded twice as fast as it should.
      //
      // Both live callers (the star chart's _syncLocalIntel and the legacy localmap) always pass a
      // real boolean for ships and omit the field entirely for stations/asteroids, so OR-inheritance
      // survives exactly where it was load-bearing.
      hostile: contact.hostile != null
        ? !!contact.hostile
        : !!(observation.hostile || (previous && previous.hostile)),
      position: quantizeVec(contact.pos || contact.position, this.options.positionQuantum),
      velocity: quantizeVec(contact.vel || contact.velocity, this.options.velocityQuantum),
      radius: Math.max(0, finite(contact.radius, previous && previous.radius || 0)),
      heading: finite(contact.rot ?? contact.heading, previous && previous.heading || 0),
      confidence: Math.max(confidence, previous ? previous.confidence * 0.85 : 0),
      lastSeenS: timeS,
      firstSeenS: previous ? previous.firstSeenS : timeS,
      source: String(observation.source || 'active-sensor'),
      signature: Math.max(0, finite(observation.signature, contact.signature || 1)),
      threat: clampNumber(finite(observation.threat, contact.threat || 0), 0, 1),
      targetable: contact.targetable !== false,
      dockable: !!contact.dockable,
      static: isStaticKind(classify(contact)),
      metadata: { ...(previous && previous.metadata || {}), ...(contact.metadata || {}), ...(observation.metadata || {}) },
    };
    this.tracks.set(id, track);
    this.revision++;
    return track;
  }

  observeMany(contacts, observation = {}) {
    const out = [];
    for (const contact of contacts || []) {
      const track = this.observeContact(contact, observation);
      if (track) out.push(track);
    }
    return out;
  }

  markLandmark(landmark) {
    if (!landmark || landmark.id == null) return null;
    const id = String(landmark.id);
    const value = {
      id,
      kind: String(landmark.kind || 'poi'),
      name: String(landmark.name || id),
      position: quantizeVec(landmark.pos || landmark.position, this.options.positionQuantum),
      discovered: landmark.discovered !== false,
      factionId: landmark.factionId ?? null,
      icon: landmark.icon || null,
      metadata: { ...(landmark.metadata || {}) },
    };
    this.landmarks.set(id, value);
    this.revision++;
    return value;
  }

  /**
   * Store a delayed, imperfect station quote. A beacon is a player investment, not
   * omniscience: every quote carries age, latency, confidence and source.
   */
  recordMarketBeacon(stationId, market, observation = {}) {
    const id = String(stationId);
    const capturedAtS = finite(observation.capturedAtS, this.timeS);
    const receivedAtS = finite(observation.receivedAtS, this.timeS);
    const quotes = {};
    for (const [commodityId, quote] of Object.entries(market || {})) {
      quotes[commodityId] = {
        buy: nonNegative(quote && quote.buy, null),
        sell: nonNegative(quote && quote.sell, null),
        stock: nonNegative(quote && quote.stock, null),
        demand: nonNegative(quote && quote.demand, null),
        trend: finite(quote && quote.trend, 0),
      };
    }
    const beacon = {
      stationId: id,
      capturedAtS,
      receivedAtS,
      latencyS: Math.max(0, receivedAtS - capturedAtS),
      reliability: clampNumber(finite(observation.reliability, 0.92), 0, 1),
      source: String(observation.source || 'player-beacon'),
      compromised: !!observation.compromised,
      quotes,
    };
    this.marketBeacons.set(id, beacon);
    this.revision++;
    return beacon;
  }

  getTrack(id) { return this.tracks.get(String(id)) || null; }
  getMarketBeacon(id) { return this.marketBeacons.get(String(id)) || null; }

  buildLocalMap({ player, mode = 'system', range = null, route = [], missionGeometry = [], hazards = [], lanes = [], docking = [] } = {}) {
    const now = this.timeS;
    const center = quantizeVec(player && player.pos, this.options.positionQuantum);
    const speed = Math.hypot(finite(player && player.vel && player.vel.x), finite(player && player.vel && player.vel.z));
    const inferredRange = range || (mode === 'tactical' ? Math.max(700, speed * 10) : mode === 'system' ? null : 2500);
    const contacts = [];

    for (const track of this.tracks.values()) {
      const projected = projectTrack(track, now, this.options);
      if (inferredRange != null && distance(projected.position, center) > inferredRange) continue;
      contacts.push(projected);
    }

    const landmarks = Array.from(this.landmarks.values()).filter((x) => x.discovered);
    const normalizedHazards = normalizeGeometry(hazards);
    const normalizedLanes = normalizeGeometry(lanes);
    const normalizedDocking = normalizeGeometry(docking);
    const normalizedRoute = normalizeGeometry(route);
    const normalizedMissionGeometry = normalizeGeometry(missionGeometry);
    return Object.freeze({
      schemaVersion: CHART_WORLD_SCHEMA_VERSION,
      revision: this.revision,
      timeS: now,
      mode,
      center,
      range: inferredRange,
      player: player ? {
        id: player.id,
        position: center,
        velocity: quantizeVec(player.vel, this.options.velocityQuantum),
        heading: finite(player.rot),
        speed,
      } : null,
      contacts: sortContacts(contacts, center),
      landmarks,
      hazards: normalizedHazards,
      lanes: normalizedLanes,
      docking: normalizedDocking,
      route: normalizedRoute,
      missionGeometry: normalizedMissionGeometry,
      bounds: computeMapBounds(center, contacts, landmarks, inferredRange, [
        ...normalizedHazards,
        ...normalizedLanes,
        ...normalizedDocking,
        ...normalizedRoute,
        ...normalizedMissionGeometry,
      ]),
      legend: buildLegend(contacts, landmarks),
    });
  }

  /**
   * Rebuild the tile index from one published snapshot. Read-only over the
   * snapshot: nothing here is written back into sim state, and remembered
   * tracks are untouched (feeding/decaying them stays the caller's job).
   *
   * Features are galactic-global (x/z are global WU, the frame live entities
   * live in); sector-record anchors and hazard centers are sector-local in
   * the snapshot and converted exactly once, here.
   *
   * Incremental: tiles whose fingerprint survives unchanged keep their tile
   * object; only changed tiles are replaced and vanished tiles dropped.
   * `options.liveKinds: false` leaves out the moving marks (traffic, wrecks,
   * pickups) for a surface that only draws the ground.
   * Returns the refresh stats (also kept on `lastRefresh`).
   */
  refresh(snapshot, options = {}) {
    if (!snapshot || typeof snapshot !== 'object') return this.lastRefresh;
    const timeS = Math.max(this.timeS, finite(snapshot.simTime, this.timeS));
    this.timeS = timeS;
    this.sectorId = currentSectorIdOf(snapshot);

    // The scope and chart share the same index. Keep the galaxy's sealed tiles across refreshes.
    // A live station, rock or contact only needs to rebuild the tiles it actually occupies.
    const live = collectEntityFeatures(snapshot, options);
    const records = sectorRecordsOf(snapshot);
    if (catalogChanged(this._catalogInputs, records, this.sectorId, live) || !this._catalog) {
      this._catalog = indexFeatures(collectCatalogFeatures(records, this.sectorId, live));
    }
    const { tiles: nextTiles, byId: nextById } = indexFeatures(live.features, this._catalog);
    let changedTiles = 0;
    let removedTiles = 0;
    let staticChanged = false;
    for (const [key, tile] of nextTiles) {
      const previous = this.tiles.get(key);
      if (previous === tile) continue;
      if (previous && previous.ground === tile.ground && previous.live === tile.live) {
        nextTiles.set(key, previous);
      } else {
        changedTiles++;
        if ((previous ? previous.ground : '') !== tile.ground) staticChanged = true;
      }
    }
    for (const [key, tile] of this.tiles) {
      if (nextTiles.has(key)) continue;
      removedTiles++;
      if (tile.ground) staticChanged = true;
    }
    if (changedTiles > 0 || removedTiles > 0) this.worldRevision++;
    if (staticChanged) this.staticRevision++;

    this.tiles = nextTiles;
    this.featuresById = nextById;
    this.lastRefresh = Object.freeze({
      timeS,
      sectorId: this.sectorId,
      featureCount: nextById.size,
      tileCount: nextTiles.size,
      changedTiles,
      removedTiles,
      worldRevision: this.worldRevision,
      staticRevision: this.staticRevision,
    });
    return this.lastRefresh;
  }

  /**
   * All features visible at `band`, optionally narrowed to a sector or bounds, sorted by id. An
   * answer without bounds is computed once per tile revision and shared: it is frozen, so a
   * caller filters or copies it, never sorts or edits it in place.
   */
  featuresForBand(band, { sectorId = null, bounds = null } = {}) {
    const bandId = normalizeChartBand(band);
    if (this._bandFeaturesRevision !== this.worldRevision) {
      this._bandFeatures.clear();
      this._bandFeaturesRevision = this.worldRevision;
    }
    const memoKey = bounds ? null : `${bandId}|${sectorId == null ? '*' : `s:${sectorId}`}`;
    if (memoKey !== null) {
      const hit = this._bandFeatures.get(memoKey);
      if (hit) return hit;
    }
    const out = [];
    const seen = new Set();
    for (const tile of this.tiles.values()) {
      if (tile.band !== bandId) continue;
      for (const feature of tile.features) {
        if (seen.has(feature.id)) continue;
        seen.add(feature.id);
        if (sectorId != null && feature.sectorId !== sectorId) continue;
        if (bounds && (feature.x < bounds.minX || feature.x > bounds.maxX || feature.z < bounds.minZ || feature.z > bounds.maxZ)) continue;
        out.push(feature);
      }
    }
    out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (memoKey === null) return out;
    Object.freeze(out);
    this._bandFeatures.set(memoKey, out);
    return out;
  }

  /**
   * The ground at `band`: every feature but the moving marks (traffic, wrecks, pickups), sorted
   * by id, answered once per staticRevision. What a baked tile and the static marks draw from.
   */
  staticFeaturesForBand(band) {
    const bandId = normalizeChartBand(band);
    if (this._staticBandFeaturesRevision !== this.staticRevision) {
      this._staticBandFeatures.clear();
      this._staticBandFeaturesRevision = this.staticRevision;
    }
    const hit = this._staticBandFeatures.get(bandId);
    if (hit) return hit;
    const out = Object.freeze(this.featuresForBand(bandId).filter((f) => !LIVE_KINDS.has(f.kind)));
    this._staticBandFeatures.set(bandId, out);
    return out;
  }

  featureById(id) {
    return this.featuresById.get(String(id)) || null;
  }

  /** Tile keys currently held for `band` (all bands when omitted). */
  tileKeys(band = null) {
    const bandId = band == null ? null : normalizeChartBand(band);
    const keys = [];
    for (const key of this.tiles.keys()) {
      if (bandId == null || key.startsWith(`${bandId}:`)) keys.push(key);
    }
    return keys.sort();
  }

  snapshot() {
    return {
      schemaVersion: CHART_WORLD_SCHEMA_VERSION,
      timeS: this.timeS,
      revision: this.revision,
      tracks: Array.from(this.tracks.values()).map(copyTrack),
      marketBeacons: Array.from(this.marketBeacons.values()).map((x) => ({ ...x, quotes: structuredCloneSafe(x.quotes) })),
      landmarks: Array.from(this.landmarks.values()).map((x) => ({ ...x, metadata: { ...x.metadata } })),
    };
  }

  restore(snapshot = {}) {
    this.timeS = Math.max(0, finite(snapshot.timeS));
    this.revision = Math.max(0, Math.trunc(finite(snapshot.revision)));
    this.tracks.clear();
    this.marketBeacons.clear();
    this.landmarks.clear();
    // Tiles are a projection of the live snapshot, not saved state: the next
    // refresh rebuilds them. Emptying the index is a tile change like any other.
    this.tiles.clear();
    this.featuresById.clear();
    this._catalog = null;
    this._catalogInputs.length = 0;
    this.worldRevision++;
    this.staticRevision++;
    this.lastRefresh = null;
    for (const track of snapshot.tracks || []) this.tracks.set(String(track.id), copyTrack(track));
    for (const beacon of snapshot.marketBeacons || []) this.marketBeacons.set(String(beacon.stationId), { ...beacon, quotes: structuredCloneSafe(beacon.quotes) });
    for (const landmark of snapshot.landmarks || []) this.landmarks.set(String(landmark.id), { ...landmark, metadata: { ...(landmark.metadata || {}) } });
  }

  _decayTracks() {
    for (const [id, track] of this.tracks) {
      const age = Math.max(0, this.timeS - track.lastSeenS);
      const halfLife = track.static
        ? this.options.staticHalfLifeS
        : track.hostile ? this.options.hostileHalfLifeS : this.options.contactHalfLifeS;
      const confidence = track.confidence * Math.pow(0.5, age / Math.max(halfLife, 0.001));
      if (confidence < this.options.minimumConfidence && !track.static) {
        this.tracks.delete(id);
        this.revision++;
      }
    }
  }
}

export function rankTradeRoutes({
  beacons,
  cargoCapacity,
  loadCapacityFor,
  credits = null,
  currentStationId = null,
  travelEstimator,
  riskEstimator,
  nowS = 0,
  heldCargo = null,
  sortBy = 'best',
} = {}) {
  const list = beacons instanceof Map ? Array.from(beacons.values()) : Array.from(beacons || []);
  const holdLots = heldCargo && Array.isArray(heldCargo.lots) ? heldCargo.lots : [];
  if (holdLots.length) {
    const holdQuotes = {};
    for (const lot of holdLots) {
      if (!lot || !lot.commodityId) continue;
      const units = Math.max(0, finite(lot.units, 0));
      if (!(units > 0)) continue;
      holdQuotes[String(lot.commodityId)] = {
        // Cost basis can be unknown; zero is a valid "liquidate what you have" floor.
        buy: Math.max(0, finite(lot.costBasis, 0)),
        sell: Math.max(0, finite(lot.sellHint, finite(lot.costBasis, 0))),
        stock: units,
        demand: units,
        source: 'held',
      };
    }
    if (Object.keys(holdQuotes).length) {
      list.push({
        stationId: String(heldCargo.stationId || '__hold_here__'),
        quotes: holdQuotes,
        capturedAtS: finite(heldCargo.capturedAtS, nowS),
        reliability: clampNumber(finite(heldCargo.reliability, 1), 0, 1),
        source: 'held',
        synthetic: true,
      });
    }
  }
  const routes = [];
  for (const origin of list) {
    if (currentStationId
      && !origin.synthetic
      && String(origin.stationId) !== String(currentStationId)) {
      continue;
    }
    for (const destination of list) {
      if (origin === destination || origin.stationId === destination.stationId) continue;
      for (const [commodityId, sourceQuote] of Object.entries(origin.quotes || {})) {
        const destQuote = destination.quotes && destination.quotes[commodityId];
        if (!destQuote || !Number.isFinite(sourceQuote.buy) || !Number.isFinite(destQuote.sell)) continue;
        const unitProfit = destQuote.sell - sourceQuote.buy;
        if (!(unitProfit > 0)) continue;
        // Selling what is aboard requires no free space. Only new loads must fit.
        const capacity = origin.synthetic ? sourceQuote.stock
          : loadCapacityFor ? loadCapacityFor(commodityId) : cargoCapacity;
        const stockLimit = Number.isFinite(sourceQuote.stock) ? sourceQuote.stock : capacity;
        const demandLimit = Number.isFinite(destQuote.demand) ? destQuote.demand : capacity;
        // Cargo aboard is paid for. A new load can cost no more than the purse holds.
        const affordable = !origin.synthetic && Number.isFinite(credits) && sourceQuote.buy > 0
          ? Math.floor(credits / sourceQuote.buy) : Infinity;
        const units = Math.max(0, Math.min(capacity, stockLimit, demandLimit, affordable));
        if (!(units > 0)) continue;
        const travel = typeof travelEstimator === 'function' ? travelEstimator(origin.stationId, destination.stationId) : { timeS: 1, fuel: 0 };
        const risk = typeof riskEstimator === 'function' ? clampNumber(riskEstimator(origin.stationId, destination.stationId), 0, 1) : 0;
        const ageS = Math.max(nowS - origin.capturedAtS, nowS - destination.capturedAtS, 0);
        const reliability = Math.min(origin.reliability ?? 1, destination.reliability ?? 1) * Math.exp(-ageS / 1800);
        const gross = unitProfit * units;
        const expected = gross * reliability * (1 - risk * 0.65);
        routes.push({
          originId: origin.stationId,
          destinationId: destination.stationId,
          commodityId,
          units,
          unitProfit,
          grossProfit: gross,
          expectedProfit: expected,
          profitPerMinute: expected / Math.max(1, finite(travel.timeS, 1)) * 60,
          fuel: Math.max(0, finite(travel.fuel)),
          risk,
          ageS,
          reliability,
          originSynthetic: !!origin.synthetic,
          source: origin.source || sourceQuote.source || 'memory',
          // A price at either end that nobody has read makes the whole route a guess.
          estimated: sourceQuote.source === 'model' || destQuote.source === 'model',
        });
      }
    }
  }
  if (String(sortBy) === 'safest') {
    routes.sort((a, b) => a.risk - b.risk
      || b.expectedProfit - a.expectedProfit
      || b.profitPerMinute - a.profitPerMinute);
  } else {
    routes.sort((a, b) => b.profitPerMinute - a.profitPerMinute
      || b.expectedProfit - a.expectedProfit
      || a.risk - b.risk);
  }
  return routes;
}

export function computeMapBounds(center, contacts = [], landmarks = [], fixedRange = null, geometry = []) {
  if (fixedRange != null) return { minX:center.x-fixedRange, maxX:center.x+fixedRange, minZ:center.z-fixedRange, maxZ:center.z+fixedRange };
  let minX=center.x, maxX=center.x, minZ=center.z, maxZ=center.z;
  for (const item of [...contacts, ...landmarks, ...geometry]) {
    const p = item.position || item.pos;
    if (!p) continue;
    minX=Math.min(minX,p.x); maxX=Math.max(maxX,p.x); minZ=Math.min(minZ,p.z); maxZ=Math.max(maxZ,p.z);
  }
  const span = Math.max(500, maxX-minX, maxZ-minZ);
  const pad = span*0.12;
  return { minX:minX-pad,maxX:maxX+pad,minZ:minZ-pad,maxZ:maxZ+pad };
}

/**
 * Project a remembered track forward to `now`: dead-reckon its position along the last known
 * velocity and decay confidence on the half-life for its class.
 *
 * Exported so other surfaces (the unified star chart's LOCAL level) read the same decay curve
 * instead of duplicating it. `options` defaults to DEFAULTS so an omitted argument reproduces the
 * previous behaviour exactly; it used to be three hardcoded literals here, which meant a
 * ChartWorldModel built with custom half-lives decayed on one curve for pruning and a different
 * one for display.
 */
export function projectTrack(track, now, options = DEFAULTS) {
  const dt = Math.max(0, now - track.lastSeenS);
  const halfLife = track.static
    ? finite(options.staticHalfLifeS, DEFAULTS.staticHalfLifeS)
    : track.hostile
      ? finite(options.hostileHalfLifeS, DEFAULTS.hostileHalfLifeS)
      : finite(options.contactHalfLifeS, DEFAULTS.contactHalfLifeS);
  return {
    ...copyTrack(track),
    position: { x:track.position.x+track.velocity.x*dt, z:track.position.z+track.velocity.z*dt },
    ageS:dt,
    confidence:clampNumber(track.confidence*Math.pow(0.5,dt/Math.max(halfLife,0.001)),0,1),
    stale:dt>(track.static?180:12),
  };
}

// ---------------------------------------------------------------------------------------------
// Snapshot -> features (the world half of the model)
// ---------------------------------------------------------------------------------------------

function currentSectorIdOf(snapshot) {
  return (snapshot.world && snapshot.world.currentSectorId)
    || snapshot.currentSectorId
    || null;
}

function sectorRecordsOf(snapshot) {
  const content = snapshot.content && snapshot.content.sectors;
  if (content) {
    const list = Array.isArray(content) ? content : Object.values(content);
    if (list.length) return list.filter((s) => s && s.id);
  }
  const worldSectors = snapshot.world && snapshot.world.sectors;
  if (worldSectors) {
    const list = Array.isArray(worldSectors) ? worldSectors : Object.values(worldSectors);
    const usable = list.filter((s) => s && s.id);
    if (usable.length) return usable;
  }
  // No live records yet (a freshly created state that has not run world
  // newGame — the UI bench's seeded state is one): fall back to the authored
  // sector catalog, the same fallback the chart screen's sectorRecords()
  // uses, so the terrain basins exist on every route that draws sectors.
  return SECTORS.filter((s) => s && s.id);
}

function snapshotEntities(snapshot) {
  if (Array.isArray(snapshot.entityList)) return snapshot.entityList;
  const entities = snapshot.entities;
  if (entities && typeof entities.values === 'function') return Array.from(entities.values());
  if (entities && typeof entities === 'object') return Object.values(entities);
  return [];
}

function finitePoint(pos) {
  return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? pos : null;
}

function entityHomeSector(entity, pos) {
  const data = entity.data || {};
  return data.homeSectorId || data.sectorId || entity.homeSectorId
    || (pos ? sectorMembershipAtGlobal(pos) : null);
}

function makeFeature(feature) {
  return Object.freeze({
    count: 0,
    ...feature,
    x: finite(feature.x),
    z: finite(feature.z),
    radius: Math.max(0, finite(feature.radius)),
  });
}

// Catalog tiles are immutable. Copy a bucket on the first insertion only, so when a live object
// leaves a tile its original catalog bucket is already available, including an empty background.
function indexFeatures(features, catalog = null) {
  const byId = new Map(catalog?.byId);
  const tiles = new Map(catalog?.tiles);
  const dirty = [];
  for (const feature of features) {
    if (byId.has(feature.id)) continue;
    byId.set(feature.id, feature);
    const minRank = chartBandRank(minBandForKind(feature.kind));
    for (const band of CHART_BANDS) {
      if (band.rank < minRank) continue;
      const key = tileKeyFor(band.id, feature.x, feature.z);
      let tile = tiles.get(key);
      if (!tile || Object.isFrozen(tile)) {
        tile = { band: band.id, features: tile ? tile.features.slice() : [], ground: '', live: '' };
        tiles.set(key, tile);
        dirty.push(tile);
      }
      tile.features.push(feature);
    }
  }
  // The renderer invalidates baked terrain only on a ground change. A moving ship changes the
  // live half alone. Write each fragment once however many bands the feature appears in.
  const fragments = new Map();
  for (const tile of dirty) {
    tile.features.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const f of tile.features) {
      const live = LIVE_KINDS.has(f.kind);
      let s = fragments.get(f);
      if (s === undefined) {
        s = `${f.id}@${Math.round(f.x)},${Math.round(f.z)}r${Math.round(f.radius || 0)}c${f.count || 0}`;
        if (!live) s += `${f.current ? '*' : ''}f${f.factionId || ''}`;
        fragments.set(f, s);
      }
      if (live) tile.live += s + ';';
      else tile.ground += s + ';';
    }
    Object.freeze(tile.features);
    Object.freeze(tile);
  }
  return { byId, tiles };
}

// Snapshots can replace the records or mutate them in place. Compare only values used to project
// the catalog, retaining scalars rather than the worker snapshot. A live port suppresses its
// authored fallback until it leaves, even if its coordinates change on every refresh.
function catalogChanged(inputs, records, sectorId, { liveStationIds, liveGateTargets }) {
  let i = 0;
  let changed = false;
  const put = value => {
    if (inputs[i] !== value) { changed = true; inputs[i] = value; }
    i++;
  };
  put(sectorId);
  put(records.length);
  for (const r of records) {
    put(r.id); put(r.name); put(r.owner || r.factionId); put(r.worldRadius);
    put(r.neighbors?.length);
    for (const id of r.neighbors || []) put(id);
    const hazards = Array.isArray(r.hazards) ? r.hazards : [];
    put(hazards.length);
    for (const h of hazards) {
      put(h?.type); put(h?.center?.x); put(h?.center?.z); put(h?.radius);
    }
    put(r.stations?.length);
    for (const s of r.stations || []) {
      const anchor = s && (s.pos || s.anchor || s.position);
      put(s?.id); put(s?.name); put(s?.factionId); put(anchor?.x); put(anchor?.z);
      put(liveStationIds.has(String(s?.id)));
    }
    put(r.gates?.length);
    for (const gate of r.gates || []) {
      const anchor = gate && (gate.pos || gate.anchor || gate.position);
      put(gate?.to); put(anchor?.x); put(anchor?.z);
      put(liveGateTargets.has(`${r.id}:${gate?.to}`));
    }
  }
  if (inputs.length !== i) { inputs.length = i; changed = true; }
  return changed;
}

function collectCatalogFeatures(records, currentSectorId, { liveStationIds, liveGateTargets }) {
  const features = [];
  const recordById = new Map(records.map((record) => [record.id, record]));

  // Sector shapes, lanes, faction fronts and hazard zones from the records.
  const laneKeys = new Set();
  for (const record of records) {
    const origin = sectorGlobalOrigin(record.id);
    const factionId = record.owner || record.factionId || null;
    features.push(makeFeature({
      id: `sector:${record.id}`,
      kind: 'sector',
      name: record.name || record.id,
      x: origin.x,
      z: origin.z,
      radius: finite(record.worldRadius, 4096),
      sectorId: record.id,
      factionId,
      current: record.id === currentSectorId,
    }));

    for (const neighborId of record.neighbors || []) {
      const key = record.id < neighborId ? `${record.id}|${neighborId}` : `${neighborId}|${record.id}`;
      if (laneKeys.has(key)) continue;
      laneKeys.add(key);
      const neighborOrigin = sectorGlobalOrigin(neighborId);
      const midX = (origin.x + neighborOrigin.x) / 2;
      const midZ = (origin.z + neighborOrigin.z) / 2;
      features.push(makeFeature({
        id: `lane:${key}`,
        kind: 'lane',
        name: `${record.name || record.id} — ${(recordById.get(neighborId) || {}).name || neighborId}`,
        x: midX,
        z: midZ,
        sectorId: record.id,
        factionId,
        fromSectorId: record.id,
        toSectorId: neighborId,
      }));
      const neighbor = recordById.get(neighborId);
      const neighborFaction = neighbor && (neighbor.owner || neighbor.factionId || null);
      if (neighbor && factionId && neighborFaction && factionId !== neighborFaction) {
        features.push(makeFeature({
          id: `front:${key}`,
          kind: 'front',
          name: `${factionId} / ${neighborFaction}`,
          x: midX,
          z: midZ,
          sectorId: record.id,
          factionId,
          fromSectorId: record.id,
          toSectorId: neighborId,
          otherFactionId: neighborFaction,
        }));
      }
    }

    const hazards = Array.isArray(record.hazards) ? record.hazards : [];
    hazards.forEach((hazard, index) => {
      if (!hazard || !finitePoint(hazard.center)) return;
      const global = sectorLocalToGlobalForSector(hazard.center, record.id);
      features.push(makeFeature({
        id: `hazard:${record.id}:${index}:${hazard.type || 'hazard'}`,
        kind: 'hazard',
        name: hazard.type || 'Hazard',
        hazardType: hazard.type || null,
        x: global.x,
        z: global.z,
        radius: finite(hazard.radius, 300),
        sectorId: record.id,
        factionId,
      }));
    });
  }

  // Record station/gate fallbacks for sectors with no live entity yet. Their
  // anchors are sector-local (converted once, to the global frame above).
  for (const record of records) {
    const origin = sectorGlobalOrigin(record.id);
    for (const station of record.stations || []) {
      if (!station || !station.id || liveStationIds.has(String(station.id))) continue;
      const anchor = finitePoint(station.pos || station.anchor || station.position);
      const global = anchor ? sectorLocalToGlobalForSector(anchor, record.id) : origin;
      features.push(makeFeature({
        id: `station:${station.id}`,
        kind: 'station',
        name: station.name || station.id,
        x: global.x,
        z: global.z,
        sectorId: record.id,
        factionId: station.factionId || record.owner || record.factionId || null,
        stationId: station.id,
        anchored: !!anchor,
      }));
    }
    for (const gate of record.gates || []) {
      if (!gate || !gate.to) continue;
      if (liveGateTargets.has(`${record.id}:${gate.to}`)) continue;
      const anchor = finitePoint(gate.pos || gate.anchor || gate.position);
      const global = anchor ? sectorLocalToGlobalForSector(anchor, record.id) : origin;
      features.push(makeFeature({
        id: `gate:${record.id}:${gate.to}`,
        kind: 'gate',
        name: `Gate → ${(recordById.get(gate.to) || {}).name || gate.to}`,
        x: global.x,
        z: global.z,
        sectorId: record.id,
        targetSectorId: gate.to,
        anchored: !!anchor,
      }));
    }
  }

  return features;
}

function collectEntityFeatures(snapshot, options) {
  const features = [];
  const currentSectorId = currentSectorIdOf(snapshot);
  const playerId = snapshot.playerId;
  const entities = snapshotEntities(snapshot);
  const liveKinds = options.liveKinds !== false;
  const hostileFn = liveKinds && typeof options.isHostile === 'function' ? options.isHostile : null;
  const player = hostileFn && playerId != null
    ? entities.find((e) => e && e.id === playerId)
    : null;
  // Live entities win over record fallbacks: stations/gates, traffic, rocks,
  // wrecks and pickups exactly where the sim has them.
  const liveStationIds = new Set();
  const liveGateTargets = new Set();
  const rockFeatures = [];
  for (const entity of entities) {
    if (!entity || entity.alive === false) continue;
    // Reject projectiles, FX and (for the minimap) tactical contacts before resolving a home
    // sector. An untagged entity otherwise triggers a nearest-sector search across the galaxy.
    const type = entity.type;
    if (type !== 'station' && type !== 'asteroid') {
      if (!liveKinds) continue;
      if (type === 'ship' || type === 'drone') {
        if (playerId != null && entity.id === playerId) continue;
      } else if (type !== 'wreck' && type !== 'pickup') continue;
    }
    if (!finitePoint(entity.pos)) continue;
    const data = entity.data || {};
    const sectorId = entityHomeSector(entity, entity.pos);
    if (entity.type === 'station') {
      const isGate = !!(data.isGate || data.isWormhole);
      const stationId = data.stationId || null;
      liveStationIds.add(String(stationId || entity.id));
      if (isGate) {
        const targetSectorId = data.gateTo || data.targetSectorId || data.linkSectorId || null;
        if (targetSectorId) liveGateTargets.add(`${sectorId}:${targetSectorId}`);
      }
      features.push(makeFeature({
        id: `station:${stationId || entity.id}`,
        kind: isGate ? 'gate' : 'station',
        name: data.name || entity.name || (isGate ? 'Gate' : 'Station'),
        x: entity.pos.x,
        z: entity.pos.z,
        radius: finite(entity.radius),
        sectorId,
        factionId: entity.factionId || data.factionId || null,
        entityId: entity.id,
        stationId,
        targetSectorId: isGate ? (data.gateTo || data.targetSectorId || data.linkSectorId || null) : null,
      }));
    } else if (entity.type === 'ship' || entity.type === 'drone') {
      let hostile = !!(data.hostile);
      if (hostileFn) {
        try { hostile = !!hostileFn(entity, player && player.team, snapshot); } catch (_) { /* keep the flag fallback */ }
      }
      features.push(makeFeature({
        id: `traffic:${entity.id}`,
        kind: 'traffic',
        name: data.name || entity.name || entity.role || 'contact',
        x: entity.pos.x,
        z: entity.pos.z,
        vx: finite(entity.vel && entity.vel.x),
        vz: finite(entity.vel && entity.vel.z),
        rot: finite(entity.rot),
        radius: finite(entity.radius),
        sectorId,
        factionId: entity.factionId || null,
        entityId: entity.id,
        hostile,
      }));
    } else if (entity.type === 'asteroid') {
      const rock = makeFeature({
        id: `rock:${entity.id}`,
        kind: 'rock',
        name: data.name || entity.name || 'Rock',
        x: entity.pos.x,
        z: entity.pos.z,
        radius: finite(entity.radius, 8),
        sectorId,
        entityId: entity.id,
      });
      rockFeatures.push(rock);
      features.push(rock);
    } else if (entity.type === 'wreck' || entity.type === 'pickup') {
      features.push(makeFeature({
        id: `${entity.type}:${entity.id}`,
        kind: entity.type,
        name: data.name || entity.name || (entity.type === 'wreck' ? 'Wreck' : 'Pickup'),
        x: entity.pos.x,
        z: entity.pos.z,
        radius: finite(entity.radius),
        sectorId,
        factionId: entity.factionId || null,
        entityId: entity.id,
      }));
    }
  }

  // Dormant field rocks (not yet woken as live entities) are still real rocks
  // of the sector; a rock with a live entity is already counted above.
  const fieldRocks = snapshot.world && snapshot.world.asteroidField
    && Array.isArray(snapshot.world.asteroidField.rocks)
    ? snapshot.world.asteroidField.rocks
    : [];
  fieldRocks.forEach((rec, index) => {
    if (!rec || rec.alive === false || rec.liveEntityId != null || !finitePoint(rec.pos)) return;
    if (rec.type !== 'asteroid' && rec.fieldResident !== true) return;
    const rock = makeFeature({
      id: `rock:${rec.id != null ? rec.id : `field-${index}`}`,
      kind: 'rock',
      name: 'Rock',
      x: rec.pos.x,
      z: rec.pos.z,
      radius: finite(rec.radius, 8),
      sectorId: rec.homeSectorId || (rec.data && rec.data.homeSectorId) || sectorMembershipAtGlobal(rec.pos),
      entityId: rec.liveEntityId || null,
    });
    rockFeatures.push(rock);
    features.push(rock);
  });

  // Rock-field outlines: one aggregate per sector the rocks belong to.
  const rocksBySector = new Map();
  for (const rock of rockFeatures) {
    const key = rock.sectorId || currentSectorId || 'unknown';
    const group = rocksBySector.get(key) || [];
    group.push(rock);
    rocksBySector.set(key, group);
  }
  for (const [sectorId, rocks] of rocksBySector) {
    let cx = 0;
    let cz = 0;
    for (const rock of rocks) { cx += rock.x; cz += rock.z; }
    cx /= rocks.length;
    cz /= rocks.length;
    let radius = 50;
    for (const rock of rocks) {
      radius = Math.max(radius, Math.hypot(rock.x - cx, rock.z - cz) + (rock.radius || 0));
    }
    features.push(makeFeature({
      id: `rockfield:${sectorId}`,
      kind: 'rockfield',
      name: 'Rock field',
      x: cx,
      z: cz,
      radius,
      count: rocks.length,
      sectorId,
    }));
  }

  return { features, liveStationIds, liveGateTargets };
}

function sortContacts(contacts, center) {
  return contacts.sort((a,b) => Number(b.hostile)-Number(a.hostile) || b.threat-a.threat || distance(a.position,center)-distance(b.position,center) || a.id.localeCompare(b.id));
}

function buildLegend(contacts, landmarks) {
  const kinds = new Set();
  for (const x of contacts) kinds.add(x.hostile?'hostile':x.kind);
  for (const x of landmarks) kinds.add(x.kind);
  return Array.from(kinds).sort();
}

function classify(contact) {
  const t=String(contact.type||contact.kind||'unknown');
  if(t==='ship'||t==='drone') return contact.hostile?'hostile':'ship';
  if(t==='station'||t==='gate'||t==='asteroid'||t==='wreck'||t==='pickup'||t==='hazard') return t;
  return t;
}
function isStaticKind(kind){return kind==='station'||kind==='gate'||kind==='asteroid'||kind==='hazard'||kind==='poi';}
function normalizeGeometry(list){return Array.from(list||[]).map((x)=>({...x,position:quantizeVec(x.position||x.pos,0.1)}));}
function copyTrack(t){return {...t,position:{...t.position},velocity:{...t.velocity},metadata:{...(t.metadata||{})}};}
function quantizeVec(v,q){return {x:quantize(finite(v&&v.x),q),z:quantize(finite(v&&v.z),q)};}
function quantize(v,q){return q>0?Math.round(v/q)*q:v;}
function distance(a,b){return Math.hypot(finite(a&&a.x)-finite(b&&b.x),finite(a&&a.z)-finite(b&&b.z));}
function structuredCloneSafe(value){return value==null?value:JSON.parse(JSON.stringify(value));}
function nonNegative(v,fallback){return Number.isFinite(v)?Math.max(0,v):fallback;}

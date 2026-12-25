// Salvage discovery loop (GDD pillar 1 — "wire the momentum toy": a floating communicator near
// wreckage starts a mission). This system turns the `derelict_field` named zones (src/data/
// sectorZones.js) into a reason to fly out: on sector entry it deterministically scatters 0-2
// salvage points near each derelict zone — wreck debris you can tether/haul, and occasionally a
// floating COMMUNICATOR beacon. Reaching or scanning a communicator reveals a black-box log line and
// OFFERS a short salvage mission (src/data/wreckMissions.js) via a `mission:offered` comms hook the
// missions/UI layer can consume.
//
// OWNERSHIP (§0.6): this system owns ONLY state.salvage (its own subtree of records) and the wreck
// entities it spawns through the core spawnEntity helper. It never edits missions/economy/scanner
// state — it emits intents/hooks (`mission:offered`, `salvage:placed`, `salvage:communicatorFound`,
// toasts/audio) that other systems already listen for or can opt into. It degrades gracefully: if a
// sector has no derelict_field zones, or spawnEntity/zones are absent, it is a strict no-op — so the
// deterministic golden sim (which never enters a derelict field with this wired) is unperturbed.
//
// DETERMINISM (§0.5): all placement + template rolls derive from mulberry32(hash32(seed, sectorId,
// zoneId, …)); NEVER Math.random. The per-zone hash stream is independent of live state.world.rng
// draw-order, so interleaving with other sector:enter consumers can't shift our rolls.

import { deferSectorEnterMaterialization } from '../core/sectorEnterDefer.js';
import { zonesForSector, VESTA_DERELICT_SALVAGE_SOURCE } from '../data/sectorZones.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { SECTORS, SECTOR_BY_ID } from '../data/sectors.js';
import { stationBerthAdmits } from '../data/frontierRumors.js';
import { pickWreckMission, wreckMissionById } from '../data/wreckMissions.js';
import { buildAdventureOffer } from './wreckCourt.js';
import { WRECK_COLLIDER_PROPORTIONS } from '../data/wreckClasses.js';
import { COMMODITY_NAME_BY_ID, COMMODITY_VALUE_BY_ID } from '../data/commodities.js';


function spokenUnits(n) {
  return `${n} unit${n === 1 ? '' : 's'}`;
}

function spokenCommodity(id) {
  const name = COMMODITY_NAME_BY_ID.get(id);
  if (typeof name === 'string' && name.trim()) return name.trim();
  return String(id || 'cargo').replace(/^cmdty_/, '').replaceAll('_', ' ');
}
import { WRECK_ECOLOGY_DAY_S, isPlayerWreckMarker, playerWreckMarker } from './aftermathWrecks.js';
import { addSalvage } from './cargo.js';
import { entityIndexFresh, queryLane, queryTypes } from '../core/entityQuery.js';
import { getFarActor } from '../world/farActorTable.js';
import { REACTOR_TOW_CLEAR_CUE } from '../presentation/combatActionCues.js';
import { TALLY_THREE, tallyThreeBody, tallyThreeFingerprint } from '../data/tallyThree.js';

// Tuning (kept conservative so we never blow the ship/entity budget — brief: ≤2 salvage per zone).
const MAX_SALVAGE_PER_ZONE = 2;     // hard cap on entities placed per derelict zone
const COMMUNICATOR_CHANCE = 0.6;    // per-zone odds the first salvage point is a communicator hook
const SCATTER_MIN = 90;             // min offset from zone center (world units)
const SCATTER_FRAC = 0.55;          // scatter radius as a fraction of the zone radius
const COMMUNICATOR_FIND_RADIUS = 140; // player within this of a communicator triggers the offer
const WRECK_RADIUS = 9;             // matches intervention wrecks (tether/collision friendly)
const WRECK_MASS = 1800;            // heavy but towable; the old 1e6 placeholder defeated the verb
const WRECK_SALVAGE_TIME = 8;       // seconds the salvage beam takes to drain (mining._drainWreck)
const SALVAGE_SOURCE_SCHEMA = 'spaceface.salvageSourceLedger.v1';
const MAX_DURABLE_SOURCES = 16;
// FND-LIFE-65: authored derelict points (sector|zone|point) keep a durable ledger of
// only their changed quantities plus settled/lost sort-core claims, so unloading the
// field or Continuing cannot refill a worked wreck to its authored roll.
const MAX_POINT_LEDGER_ENTRIES = 8192;

// Debris salvage pools — cheap, deterministic-per-seed loot so a plain wreck is still worth tethering.
const DEBRIS_POOLS = [
  { cmdty_scrap_metal: 3 },
  { cmdty_scrap_metal: 2, cmdty_ore_iron: 3 },
  { cmdty_salvage_electronics: 2 },
  { cmdty_scrap_metal: 4 },
];

// SF-029 (PB-MASS-B) — the wreck-side salvage-sorting job. A rolled debris wreck holds its
// valuable core under a breakable clamp, ringed by light dangerous debris, with a static cradle
// a tow away. The job is the SAME combat grammar as everything else on the line: latch the core,
// pull until the clamp's own break envelope gives, then fly the tow — the two authored gaps in
// the ring are the safe pull directions, the straight run to the cradle is the risky fast route,
// and every unit paid follows the delivered integrity the real geometry actually left. This is
// deliberately NOT a missions row: no board, no phase advancement — the reward is real salvage
// bay custody routed through the cargo owner's addSalvage, and the job lives and dies with the
// physical pocket.
const SORT_POCKET_ODDS = 0.35;      // per debris-wreck roll (independent rng stream, never zone rng)
const SORT_CORE_RADIUS = 5;
const SORT_CORE_MASS = 620;         // truthful heavy mass — the readout must say "heavy"
const SORT_CORE_HULL = 60;
const SORT_DEBRIS_COUNT = 7;
const SORT_DEBRIS_MASS = 45;        // light dangerous debris against the heavy core
const SORT_RING_INNER = 60;         // debris ring around the wreck (core sits inside it)
const SORT_RING_OUTER = 110;
const SORT_GAP_HALF_RAD = 0.55;     // half-width of each authored safe pull lane
const SORT_CRADLE_DISTANCE = 320;   // one 90°-off-gap bearing: the risky fast route through the ring
const SORT_CRADLE_RADIUS = 14;
const SORT_CRADLE_MASS = 1e9;
const SORT_CLAMP_DEF_ID = 'attachment_salvage_clamp';
const SORT_DELIVER_MAX_SPEED = 25;  // wu/s relative to the static cradle — a docked tow, not a fly-through
const SORT_IMPACT_DAMAGE = 0.15;    // integrity per debris impact; floor(qty × integrity) is what pays
const SORT_CORE_OFFSET = 2;         // center gap between wreck skin and core skin at spawn
const SALVAGE_CARRIER_TYPES = Object.freeze(['wreck', 'payload', 'fx']);
const _salvagePointScratch = [];
const _salvageClaimScratch = [];
const _salvageRetireScratch = [];
const _salvageWreckScratch = [];

// A communicator's contract names real cargo: whatever the offer asks the player to haul must be
// physically in the wreck for the job to close, so haul-type templates fold their authored
// commodity into the wreck's salvage pool at spawn (no invented cargo — recovery, not delivery).


// D130 structural counter (headless/quantum safe): how many entities the fallback
// salvage-point walk visited on its last call. Runtime-only on the system instance —
// never on state.salvage, so read-path lookups cannot drift the save payload/goldens.
function noteSalvagePointScanVisits(sys, visited) {
  if (!sys || typeof sys !== 'object') return;
  try {
    ((sys._rt && typeof sys._rt === 'object') ? sys._rt : (sys._rt = {})).lastPointScanVisits = visited | 0;
  } catch (_) { /* transient probe field only */ }
}

export const salvage = {
  name: 'salvage',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.registry = ctx.registry;
    const state = this.state;
    this._ensureState();
    if (this.helpers) {
      // Source-state API. Mining and traffic can ask this owner to claim/drain/take the authored
      // Vesta wreck, but never write state.salvage or a source-backed wreck pool themselves.
      this.helpers.salvage = {
        ...(this.helpers.salvage || {}),
        source: (sourceKey) => this._sourceSnapshot(sourceKey),
        entityForPoint: (salvagePointId, sourceKey = null) => this._entityForPoint(salvagePointId, sourceKey),
        claimSource: (request) => this._claimSource(request),
        releaseSourceClaim: (request) => this._releaseSourceClaim(request),
        takeSource: (request) => this._takeSource(request),
        drainSource: (request) => this._drainSource(request),
        noteAuthoredRemaining: (request) => this._noteAuthoredRemaining(request),
        settleTallyCrate: (request) => this._settleTallyCrate(request),
        observeTallyManifest: (entity) => this._observeTallyManifest(entity),
        contestTallyClaim: () => this._contestTallyClaim(),
        noteTally: (field) => this._noteTally(field),
      };
    }

    // On sector entry, (re)plan salvage for this sector's derelict fields.
    // Live GPU + flight + hard enter: defer into the cook's FIFO — the census
    // drains the same plan under its slice clock in listener order.
    this.bus.on('sector:enter', (p) => {
      // A tail-sliced emit's payload can outlive the enter that minted it: entering B
      // while A's tail drains would replan A's sector on the live world and filter
      // state.salvage.points to the dead sector. Synthetic payloads (tests, census)
      // carry no epoch and always run.
      if (p && p.enterEpoch != null && this.state && this.state.world
          && this.state.world.enterSerial != null
          && p.enterEpoch !== this.state.world.enterSerial) return;
      if (deferSectorEnterMaterialization(this.state, p, this._cookProvider)) return;
      this._planForSector(p && p.sectorId);
    });

    // Census mount (vesper pattern): register a cook provider so derelict salvage points
    // plan inside the renderer's deterministic sector census (jump + opening) instead of
    // relying on this listener's emit position. _planForSector's plannedSectorId guard
    // makes the emit listener's own call a no-op — ordering insurance, not a second plan.
    if (this.helpers) {
      this._cookProvider = (sector) => this._planForSectorSteps((sector && sector.id)
        || (this.state && this.state.world && this.state.world.currentSectorId));
      (this.helpers.sectorCookProviders
        || (this.helpers.sectorCookProviders = []))
        .push(this._cookProvider);
    }
    this.bus.on('aftermathWreck:recorded', (p) => this._onPlayerWreckMarker(p));
    this.bus.on('aftermathWreck:spawned', (p) => this._onPlayerWreckSpawned(p));
    // Scanning a communicator is an alternate trigger to reaching it (scan:completed carries a target).
    this.bus.on('scan:completed', (p) => this._onScan(p));
    // Clear transient entity ids BEFORE Continue rebuilds the sector. The prior save:loaded clear ran
    // after world.enterSector, erasing the newly planned points and leaving orphan wreck entities.
    this.bus.on('save:restoring', () => {
      state.salvage.points = [];
      state.salvage.plannedSectorId = null;
      if (Array.isArray(state.salvage.sortPockets)) state.salvage.sortPockets = [];
    });
    // The haul stays quiet. This fires only once the reactor is clear of the blast.
    this.bus.on('salvage:reactorTowedClear', () => this._onReactorTowedClear());
    // BP-01.1 receipt: an NPC vulture crew claims the field (e1EncounterRuntime H6 settle) —
    // a fixed acknowledgment on the existing toast/comms seams so the claim is legible to the
    // player instead of a silent event. Pure receipt; no gameplay outcome is applied here.
    this.bus.on('salvage:fieldVulture', (p) => {
      const text = p && p.text ? String(p.text)
        : 'Vulture crew on the field — a salvage claim is already being stripped.';
      this.bus.emit('toast', { text, kind: 'salvage', ttl: 4 });
      this.bus.emit('comms:log', {
        from: 'WRECK FIELD',
        text: p && p.detail ? String(p.detail) : 'A scavenger outfit filed the salvage claim first. What is left still drifts.',
        kind: 'salvage',
      });
    });
  },

  newGame() {
    const body=tallyThreeBody(this.state,TALLY_THREE.worldRecordId);
    if(body)this.helpers.removeEntity?.(body.id);
    this.state.salvage = freshSalvageState();
  },

  serialize() {
    this._captureTallyMotion();
    const state = this._ensureState();
    const sources = {};
    for (const sourceKey of Object.keys(state.sources).sort((a, b) => a.localeCompare(b))) {
      const normalized = normalizeSourceRecord(state.sources[sourceKey], sourceDescriptor(sourceKey));
      if (normalized) sources[sourceKey] = normalized;
    }
    const points = {};
    for (const key of Object.keys(state.pointLedger).sort((a, b) => a.localeCompare(b))) {
      const normalized = normalizePointLedgerEntry(state.pointLedger[key]);
      if (normalized) points[key] = normalized;
    }
    return { schema: SALVAGE_SOURCE_SCHEMA, sources, points };
  },

  deserialize(data) {
    const schemaOk = data && !Array.isArray(data) && data.schema === SALVAGE_SOURCE_SCHEMA;
    const sources = schemaOk ? normalizeSourceLedger(data.sources) : {};
    // A v34 slot carries no `points` bag (seeded {} by the v34->v35 migration):
    // every authored point then re-rolls untouched, exactly as v34 play left it.
    const pointLedger = schemaOk ? normalizePointLedger(data.points) : {};
    this.state.salvage = { points: [], plannedSectorId: null, sortPockets: [], sources, pointLedger };
  },

  // The source ledger is deliberately narrow: only authored descriptors may occupy it.  That keeps
  // a malformed save from turning arbitrary wrecks into durable commodity sources.
  _ensureState() {
    if (!this.state.salvage || typeof this.state.salvage !== 'object' || Array.isArray(this.state.salvage)) {
      this.state.salvage = freshSalvageState();
    }
    const salvageState = this.state.salvage;
    if (!Array.isArray(salvageState.points)) salvageState.points = [];
    if (!Array.isArray(salvageState.sortPockets)) salvageState.sortPockets = [];
    if (!salvageState.sources || typeof salvageState.sources !== 'object' || Array.isArray(salvageState.sources)) {
      salvageState.sources = {};
    }
    if (!salvageState.pointLedger || typeof salvageState.pointLedger !== 'object' || Array.isArray(salvageState.pointLedger)) {
      salvageState.pointLedger = {};
    }
    if (typeof salvageState.plannedSectorId !== 'string') salvageState.plannedSectorId = null;
    return salvageState;
  },

  _sourceRecord(sourceKey, create = false) {
    const descriptor = sourceDescriptor(sourceKey);
    if (!descriptor) return null;
    const salvageState = this._ensureState();
    const existing = normalizeSourceRecord(salvageState.sources[sourceKey], descriptor);
    if (existing) {
      salvageState.sources[sourceKey] = existing;
      return existing;
    }
    if (!create || Object.keys(salvageState.sources).length >= MAX_DURABLE_SOURCES) return null;
    const fresh = freshSourceRecord(descriptor);
    salvageState.sources[sourceKey] = fresh;
    return fresh;
  },

  _sourceSnapshot(sourceKey) {
    const record = this._sourceRecord(sourceKey, false);
    return record ? snapshotSourceRecord(record, sourceDescriptor(sourceKey)) : null;
  },

  // ── FND-LIFE-65 authored-point ledger ──────────────────────────────────────────────
  // One entry per authored derelict point, keyed by sector|zone|deterministic point id.
  // An entry exists only once the point's quantities changed: `remaining` is the host
  // remainder the player actually faces ({} = fully drained/settled — never a tombstone
  // minted at partial pickup), `pocket` is the sort-core claim's lifecycle. Untouched
  // points have no row and re-roll their authored pool on sector entry.
  _pointLedgerKey(sectorId, zoneId, pointId) {
    return `${sectorId}|${zoneId}|${pointId}`;
  },

  _pointLedgerEntry(sectorId, zoneId, pointId, create = false) {
    const salvageState = this._ensureState();
    const key = this._pointLedgerKey(sectorId, zoneId, pointId);
    const existing = normalizePointLedgerEntry(salvageState.pointLedger[key]);
    if (existing) {
      salvageState.pointLedger[key] = existing;
      return existing;
    }
    if (!create || Object.keys(salvageState.pointLedger).length >= MAX_POINT_LEDGER_ENTRIES) return null;
    const fresh = {};
    salvageState.pointLedger[key] = fresh;
    return fresh;
  },

  // Mining's write-through for ordinary authored wrecks (the source-backed twice-owned
  // wrecks keep their own ledger above). Records the remainder after a drain/deposit and
  // syncs the live-or-far host pools — authored mirror included — so shelving between
  // the drain and the save can never resurrect the units that left.
  _noteAuthoredRemaining(request = {}) {
    const pointId = cleanIdentity(request.salvagePointId);
    const sectorId = cleanIdentity(request.sectorId);
    if (!pointId || !sectorId) return { ok: false };
    const zoneId = cleanIdentity(request.zoneId) || pointId.replace(/:sal\d+$/, '');
    if (!zoneId) return { ok: false };
    const entry = this._pointLedgerEntry(sectorId, zoneId, pointId, true);
    if (!entry) return { ok: false };
    entry.remaining = clonePool(request.remainingPool);
    const host = this._entityForPoint(pointId, null, true);
    if (host && host.data) {
      host.data.salvagePool = clonePool(entry.remaining);
      if (host.data.authoredSalvagePool && typeof host.data.authoredSalvagePool === 'object'
        && !Array.isArray(host.data.authoredSalvagePool)) {
        host.data.authoredSalvagePool = clonePool(entry.remaining);
      }
    }
    return { ok: true, entry: normalizePointLedgerEntry(entry) };
  },

  _writePocketClaim(pocket, patch = {}) {
    if (!pocket || !pocket.id) return null;
    const pointId = String(pocket.id).replace(/:sort$/, '');
    const entry = this._pointLedgerEntry(pocket.sectorId, pocket.zoneId, pointId, true);
    if (!entry) return null;
    const claim = normalizePocketClaim({ ...(entry.pocket || {}), commodityId: pocket.commodityId, ...patch });
    if (claim) entry.pocket = claim;
    return claim;
  },

  _captureTallyMotion() {
    const record=this.state.salvage?.sources?.[TALLY_THREE.sourceKey];
    const body=tallyThreeBody(this.state,TALLY_THREE.worldRecordId);
    if(record&&!record.extracted&&body&&[body.pos.x,body.pos.z,body.vel.x,body.vel.z,body.rot,body.angVel].every(Number.isFinite)){
      record.motion={pos:{x:body.pos.x,z:body.pos.z},vel:{x:body.vel.x,z:body.vel.z},rot:body.rot,angVel:body.angVel};
      record.remainingHull=Math.max(0,Math.min(80,Number(body.hull)||0));
    }
  },

  _noteTally(field) {
    if(!['met','assessorLost'].includes(field))return false;
    const record=this._sourceRecord(TALLY_THREE.sourceKey,false);if(!record)return false;
    record[field]=true;return true;
  },

  _observeTallyManifest(entity) {
    if(entity!==tallyThreeBody(this.state,TALLY_THREE.worldRecordId))return false;
    const record=this._sourceRecord(TALLY_THREE.sourceKey,false);
    if(!record||record.extracted||record.evidenceObserved)return false;
    record.evidenceObserved=true;record.evidenceRevision+=1;
    return true;
  },

  _contestTallyClaim() {
    const record=this._sourceRecord(TALLY_THREE.sourceKey,false);
    const body=tallyThreeBody(this.state,TALLY_THREE.worldRecordId);
    if(!record||record.extracted||!body||!record.evidenceObserved)return {ok:false,reason:'manifest-not-observed'};
    const owner=body.data?.cargoIdentity?.ownerId;
    if(owner!==TALLY_THREE.claimId||record.claimId===owner)return {ok:false,reason:'claim-agrees-with-manifest'};
    record.claimId=owner;record.disputedBy=null;record.evidenceRevision+=1;
    body.data.salvorClaimedBy=owner;
    return {ok:true,source:this._sourceSnapshot(TALLY_THREE.sourceKey)};
  },

  _settleTallyCrate({fingerprint,receipt}={}) {
    const record=this._sourceRecord(TALLY_THREE.sourceKey,false);
    if(record?.delivery)return {ok:true,duplicate:true,receipt:{...record.delivery}};
    if(!record||record.extracted||fingerprint!==tallyThreeFingerprint(record)
      ||receipt?.sourceKey!==TALLY_THREE.sourceKey||receipt?.worldRecordId!==TALLY_THREE.worldRecordId
      ||receipt?.stationId!==TALLY_THREE.homeStationId)return {ok:false,reason:'source-changed'};
    record.delivery={...receipt};record.extracted=true;record.remainingPool={};record.claimId=null;
    record.extractedBy='player';record.workId=receipt.receiptId;
    this._retireSourceEntity(record,TALLY_THREE.sourceKey);
    return {ok:true,duplicate:false,receipt:{...record.delivery}};
  },

  _entityForPoint(salvagePointId, sourceKey = null, hostOnly = false) {
    const salvageState = this._ensureState();
    const wantedPointId = cleanIdentity(salvagePointId);
    const wantedSourceKey = cleanIdentity(sourceKey);
    if (!wantedPointId) return null;
    if (wantedSourceKey) {
      const record = this._sourceRecord(wantedSourceKey, false);
      if (!record || record.extracted || poolTotal(record.remainingPool) <= 0) return null;
    }
    const point = salvageState.points.find((entry) => entry && entry.id === wantedPointId
      && (!wantedSourceKey || entry.sourceKey === wantedSourceKey));
    const entities = this.state.entities;
    // A sort core, its ring and its cradle share the parent point's id. None is the host.
    const accepts = (entity) => !hostOnly || (entity.type === 'wreck' && !entity.data.sortPocketId);
    if (point && entities && typeof entities.get === 'function') {
      const entity = entities.get(point.entityId);
      // Entity ids recycle through freeIds, and point.entityId is not a world-ledger
      // reference — nothing keeps it honest when the bound body dies through a path that
      // does not retire the point (combat kill, teardown, lifetime cull). A bare id hit can
      // therefore name a foreign body one spawn later; trust it only when the occupant's
      // own data still carries this point's binding (marker-bound player wrecks bind by
      // markerId instead). Anything else drops the stale binding and falls to the walk,
      // which can still find the true rematerialized carrier.
      const boundData = entity && entity.data;
      const stillBound = !!(entity && entity.alive !== false && boundData
        && (boundData.salvagePointId === wantedPointId
          || (point.markerId != null && boundData.markerId === point.markerId))
        && (!wantedSourceKey || boundData.salvageSourceKey === wantedSourceKey));
      if (stillBound && accepts(entity)) return entity;
      point.entityId = null;
    }
    // Salvage-point fallback: bound the walk to the live index buckets that can
    // carry a salvagePointId — wrecks (husk/debris/cradle), payloads (sort-pocket
    // core), and fx (POI recovery markers) — or, when the index is not ready, a
    // single entityList pass. One pass either way: per-type scans in the cold path
    // would re-walk the same fat list three times.
    let visited = 0;
    const consider = (entity) => {
      visited += 1;
      const data = entity && entity.data;
      return entity && entity.alive !== false && data && data.salvagePointId === wantedPointId
        && accepts(entity) && (!wantedSourceKey || data.salvageSourceKey === wantedSourceKey) ? entity : null;
    };
    const indexReady = entityIndexFresh(this.state);
    const findIn = (list) => {
      for (let i = 0; i < list.length; i++) {
        const hit = consider(list[i]);
        if (hit) return hit;
      }
      return null;
    };
    let hit = null;
    if (indexReady) {
      for (const lane of ['wrecks', 'payloads', 'fx']) {
        const rows = queryLane(this.state, lane, _salvagePointScratch, 'list');
        hit = findIn(rows);
        _salvagePointScratch.length = 0;
        if (hit) break;
      }
    } else {
      const rows = queryTypes(this.state, SALVAGE_CARRIER_TYPES, _salvagePointScratch, 'list');
      hit = findIn(rows);
      _salvagePointScratch.length = 0;
    }
    // A resident sector can have a dormant wreck awaiting promotion. Reserve its id on
    // re-entry too, without giving live-only callers (scans and cutters) a dormant row.
    const far = this.state.world?.farActors?.rows;
    if (!hit && hostOnly && far?.length) hit = findIn(far);
    noteSalvagePointScanVisits(this, visited);
    return hit || null;
  },

  _claimSource(request = {}) {
    const sourceKey = cleanIdentity(request.sourceKey);
    const claimantId = cleanIdentity(request.claimantId);
    const workId = cleanIdentity(request.workId);
    const record = this._sourceRecord(sourceKey, false);
    if (!record || !claimantId || record.extracted || poolTotal(record.remainingPool) <= 0) {
      return { ok: false, source: this._sourceSnapshot(sourceKey) };
    }
    if (record.claimId && record.claimId !== claimantId) {
      return { ok: false, claimedBy: record.claimId, source: snapshotSourceRecord(record, sourceDescriptor(sourceKey)) };
    }
    record.claimId = claimantId;
    if (workId) record.workId = workId;
    const entity = this._entityForPoint(record.salvagePointId, sourceKey);
    if (entity && entity.data) entity.data.salvorClaimedBy = claimantId;
    return { ok: true, source: snapshotSourceRecord(record, sourceDescriptor(sourceKey)) };
  },

  // Every live body stamped for this source by this claimant loses its stamp. The ledger row
  // can be absent (older save subtree, normalized-out record) while a persistent stamped body
  // survives, and traffic's _clearSalvorClaim delegates source-bound release wholly to this
  // owner — refusing to sweep when the record is gone or names another claimant leaves
  // `salvorClaimedBy` welded on the body: custody gates, pallet jacks, sorters and towlines all
  // keep honoring a claim nothing can ever clear. A stamp that matches claimantId but not the
  // ledger's claimId is stale by definition — the ledger is the authority — so the sweep runs
  // on every return path, not only the matched-claim one.
  _clearSourceClaimStamps(sourceKey, claimantId, salvagePointId = null) {
    if (!sourceKey || !claimantId || !this.state || !this.state.entities) return 0;
    let cleared = 0;
    const rows = queryTypes(this.state, SALVAGE_CARRIER_TYPES, _salvageClaimScratch, 'map');
    for (let i = 0; i < rows.length; i++) {
      const entity = rows[i];
      const data = entity && entity.data;
      if (!entity || !data || data.salvageSourceKey !== sourceKey
        || data.salvorClaimedBy !== claimantId
        || (salvagePointId != null && data.salvagePointId !== salvagePointId)) continue;
      delete data.salvorClaimedBy;
      cleared += 1;
    }
    _salvageClaimScratch.length = 0;
    return cleared;
  },

  _releaseSourceClaim(request = {}) {
    const sourceKey = cleanIdentity(request.sourceKey);
    const claimantId = cleanIdentity(request.claimantId);
    const record = this._sourceRecord(sourceKey, false);
    const pointId = record ? record.salvagePointId : null;
    const clearedStamps = this._clearSourceClaimStamps(sourceKey, claimantId, pointId);
    if (!record || !claimantId || (record.claimId && record.claimId !== claimantId)) {
      return { ok: false, clearedStamps, source: this._sourceSnapshot(sourceKey) };
    }
    const hadClaim = record.claimId === claimantId;
    record.claimId = null;
    if (hadClaim && !record.extracted) record.workId = null;
    return { ok: true, clearedStamps, source: snapshotSourceRecord(record, sourceDescriptor(sourceKey)) };
  },

  _takeSource(request = {}) {
    const sourceKey = cleanIdentity(request.sourceKey);
    const claimantId = cleanIdentity(request.claimantId);
    const workId = cleanIdentity(request.workId);
    const record = this._sourceRecord(sourceKey, false);
    if (!record || !claimantId || record.extracted || record.claimId !== claimantId) {
      return { ok: false, duplicate: !!(record && record.extracted), pool: {}, source: this._sourceSnapshot(sourceKey) };
    }
    const pool = clonePool(record.remainingPool);
    if (poolTotal(pool) <= 0) {
      record.extracted = true;
      record.claimId = null;
      this._retireSourceEntity(record, sourceKey);
      return { ok: false, duplicate: true, pool: {}, source: snapshotSourceRecord(record, sourceDescriptor(sourceKey)) };
    }
    record.remainingPool = {};
    record.claimId = null;
    record.workId = workId || record.workId || null;
    record.extractedBy = claimantId;
    record.extracted = true;
    this._retireSourceEntity(record, sourceKey);
    return { ok: true, pool, source: snapshotSourceRecord(record, sourceDescriptor(sourceKey)) };
  },

  _drainSource(request = {}) {
    const sourceKey = cleanIdentity(request.sourceKey);
    const minerId = cleanIdentity(request.minerId);
    const record = this._sourceRecord(sourceKey, false);
    if (!record || !minerId || record.extracted || poolTotal(record.remainingPool) <= 0) {
      return { ok: false, taken: {}, source: this._sourceSnapshot(sourceKey) };
    }
    const taken = takePool(record.remainingPool, request.requested);
    // Pickup admission can refuse reserved units. Return them through this owner before
    // syncing or retiring the source so the wreck and saved ledger keep one balance.
    if (typeof request.admit === 'function') {
      for (const id of Object.keys(taken)) {
        const qty = taken[id];
        const admitted = Math.min(qty, Math.max(0, Math.floor(Number(request.admit(id, qty)) || 0)));
        if (admitted < qty) record.remainingPool[id] = (record.remainingPool[id] || 0) + qty - admitted;
        if (admitted > 0) taken[id] = admitted;
        else delete taken[id];
      }
    }
    if (poolTotal(taken) <= 0) return { ok: false, taken: {}, source: snapshotSourceRecord(record, sourceDescriptor(sourceKey)) };
    if (record.claimId && record.claimId !== minerId) record.disputedBy = minerId;
    if (poolTotal(record.remainingPool) <= 0) {
      record.remainingPool = {};
      record.claimId = null;
      record.workId = `player-mining:${minerId}`;
      record.extractedBy = minerId;
      record.extracted = true;
      this._retireSourceEntity(record, sourceKey);
    } else {
      this._syncSourceEntity(record, sourceKey);
    }
    return { ok: true, taken, source: snapshotSourceRecord(record, sourceDescriptor(sourceKey)) };
  },

  _syncSourceEntity(record, sourceKey) {
    const entity = this._entityForPoint(record.salvagePointId, sourceKey);
    if (entity && entity.data) entity.data.salvagePool = clonePool(record.remainingPool);
  },

  _retireSourceEntity(record, sourceKey) {
    if (this.state && this.state.entities) {
      const rows = queryTypes(this.state, SALVAGE_CARRIER_TYPES, _salvageRetireScratch, 'map');
      for (let i = 0; i < rows.length; i++) {
        const entity = rows[i];
        const data = entity && entity.data;
        if (entity && data && data.salvagePointId === record.salvagePointId && data.salvageSourceKey === sourceKey) {
          entity.alive = false;
          break;
        }
      }
      _salvageRetireScratch.length = 0;
    }
    const point = this._ensureState().points.find((entry) => entry && entry.id === record.salvagePointId
      && entry.sourceKey === sourceKey);
    if (point) point.entityId = null;
  },

  // =====================================================================================
  // PLACEMENT (deterministic, on sector entry)
  // =====================================================================================
  _planForSector(sectorId) {
    // Sync lane (emit listener): drain the chunked steps inline — the census drive
    // holds the same generator across its slices.
    for (const _ of this._planForSectorSteps(sectorId)) { /* inline */ }
  },

  *_planForSectorSteps(sectorId) {
    const state = this.state;
    if (!sectorId) return;
    // Idempotent within a visit: re-entering the same sector without leaving keeps the same layout.
    if (state.salvage.plannedSectorId === sectorId && state.salvage.points.some((s) => s.sectorId === sectorId)) return;

    // Only the active sector has discovery points. Resident bodies are adopted on return.
    state.salvage.points = state.salvage.points.filter((s) => s.sectorId === sectorId);
    // plannedSectorId stamps in the tail: a census-spliced run (iterator.return mid-scatter)
    // must not latch the sector as planned on a partial point set — the re-run adopts
    // existing rows by id below and finishes the same deterministic layout.
    // A REDUCED neighbour still owns its physical sorting job. Keep the clamp and delivery
    // state until the host goes away, checking the point too because entity ids recycle.
    if (Array.isArray(state.salvage.sortPockets)) {
      state.salvage.sortPockets = state.salvage.sortPockets.filter((p) => {
        if (!p) return false;
        const host = state.entities?.get(p.wreckId) || getFarActor(state, p.wreckId);
        return host && host.alive !== false && !host.data?.sortPocketId
          && p.id === `${host.data?.salvagePointId}:sort`;
      });
    }
    const byId = new Set();
    for (const p of state.salvage.points) if (p && p.id != null) byId.add(p.id);
    // One recovery-row table for the whole plan: the per-point `.find` below re-walked
    // every recovery record for every point minted in this pass. First row per point
    // wins, matching the find's array order.
    const recoveryByPoint = new Map();
    const recoveryRecords = state.recoveryEncounters && state.recoveryEncounters.records;
    if (recoveryRecords && typeof recoveryRecords === 'object') {
      for (const row of Object.values(recoveryRecords)) {
        if (row && row.salvagePointId != null && !recoveryByPoint.has(row.salvagePointId)) {
          recoveryByPoint.set(row.salvagePointId, row);
        }
      }
    }

    const zones = (typeof zonesForSector === 'function' ? zonesForSector(sectorId) : [])
      .filter((z) => z && z.type === 'derelict_field' && z.center);
    if (!zones.length) {
      this._bindPlayerWreckFromAftermath(sectorId);
      return;
    }

    const hash32 = (this.helpers && this.helpers.hash32) || fallbackHash32;
    const mulberry32 = (this.helpers && this.helpers.mulberry32) || fallbackMulberry32;
    const seed = state.meta && state.meta.seed;
    const spawnEntity = this.helpers && this.helpers.spawnEntity;

    if(sectorId===TALLY_THREE.sectorId){
      const rec=this._makeSourceSalvagePoint(sectorId,{id:TALLY_THREE.zoneId},TALLY_THREE,spawnEntity);
      if(rec&&!byId.has(rec.id)){byId.add(rec.id);state.salvage.points.push(rec);}
    }

    for (const zone of zones) {
      yield;
      if (zone.salvageCutterSource) {
        const rec = this._makeSourceSalvagePoint(sectorId, zone, zone.salvageCutterSource, spawnEntity);
        if (rec && !byId.has(rec.id)) { byId.add(rec.id); state.salvage.points.push(rec); }
        continue;
      }
      const rng = mulberry32(hash32(seed, sectorId, zone.id, 'salvage'));
      // 0..MAX per zone (biased toward 1-2 so a derelict field usually reads as populated).
      const count = Math.min(MAX_SALVAGE_PER_ZONE, Math.round(rng() * (MAX_SALVAGE_PER_ZONE + 0.4)));
      if (count <= 0) continue;
      const radius = Math.max(SCATTER_MIN + 20, (zone.radius || 400) * SCATTER_FRAC);
      const wantComm = rng() < COMMUNICATOR_CHANCE;

      for (let i = 0; i < count; i++) {
        yield;
        const ang = rng() * Math.PI * 2;
        const r = SCATTER_MIN + Math.sqrt(rng()) * (radius - SCATTER_MIN);
        const pos = { x: zone.center.x + Math.cos(ang) * r, z: zone.center.z + Math.sin(ang) * r };
        const isCommunicator = wantComm && i === 0;   // at most one communicator per zone, first slot
        // A killed first run left this row pushed — still roll its identical rng draws
        // so the remaining slots roll the same stream, but skip the spawn and push
        // (null spawnEntity short-circuits the wreck + sort-pocket mint inside).
        const rec = this._makeSalvagePoint(sectorId, zone, i, pos, isCommunicator, rng,
          byId.has(`${zone.id}:sal${i}`) ? null : spawnEntity, seed);
        if (byId.has(rec.id)) continue;
        // A durable recovery sidecar may already own this stable point across Continue. Reserve it
        // before salvage:placed so survivor/loss promotion systems cannot claim the same wreck.
        const recovery = recoveryByPoint.get(rec.id);
        if (recovery) {
          rec.offered = true;
          rec.recoveryEncounterId = recovery.id;
        }
        state.salvage.points.push(rec);
        byId.add(rec.id);
      }
    }

    state.salvage.plannedSectorId = sectorId;
    if (state.salvage.points.length) {
      this.bus.emit('salvage:placed', {
        sectorId,
        count: state.salvage.points.length,
        communicators: state.salvage.points.filter((s) => s.isCommunicator).length,
      });
    }
    this._publishWreckFieldSources(sectorId, zones, state.salvage.points);
    this._bindPlayerWreckFromAftermath(sectorId);
  },

  _publishWreckFieldSources(sectorId, zones, points) {
    if (!this.bus || typeof this.bus.emit !== 'function' || !Array.isArray(zones)) return 0;
    // First point per zone, grouped once — the per-zone filter re-walked every point.
    const firstByZone = new Map();
    for (const point of points || []) {
      if (point && !firstByZone.has(point.zoneId)) {
        firstByZone.set(point.zoneId, point);
      }
    }
    let published = 0;
    for (const zone of zones) {
      const local0 = firstByZone.get(zone.id);
      const pos = local0 && local0.pos
        ? { x: local0.pos.x, z: local0.pos.z }
        : (zone.center ? sectorLocalToGlobalForSector(zone.center, sectorId) : null);
      if (!pos) continue;
      this.bus.emit('wreckField:source', {
        fieldId: `salvage:${zone.id}`,
        sectorId,
        zoneId: zone.id,
        kind: 'salvage',
        pos,
        // Authored derelicts have been here for years. Age them one day so the field is an
        // encounter place on the first visit, still using the same sim-day clock.
        bornAt: -WRECK_ECOLOGY_DAY_S,
      });
      published += 1;
    }
    return published;
  },

  _onPlayerWreckMarker(payload) {
    if (!isPlayerWreckMarker(payload)) return null;
    return this._bindPlayerWreckPoint(payload);
  },

  _onPlayerWreckSpawned(payload) {
    if (!payload || !payload.markerId) return null;
    const marker = playerWreckMarker(this.state);
    if (!marker || marker.markerId !== payload.markerId) return null;
    return this._bindPlayerWreckPoint(marker, payload.entityId);
  },

  _bindPlayerWreckFromAftermath(sectorId) {
    const marker = playerWreckMarker(this.state);
    if (!marker || (sectorId && marker.sectorId !== sectorId)) return null;
    let entityId = null;
    const list = queryLane(this.state, 'wrecks', _salvageWreckScratch, 'list');
    for (let i = 0; i < list.length; i++) {
      const entity = list[i];
      if (entity && entity.alive !== false && entity.data && entity.data.markerId === marker.markerId) {
        entityId = entity.id;
        break;
      }
    }
    _salvageWreckScratch.length = 0;
    return this._bindPlayerWreckPoint(marker, entityId);
  },

  _bindPlayerWreckPoint(marker, entityId = null) {
    if (!isPlayerWreckMarker(marker) || !marker.markerId) return null;
    const salvageState = this._ensureState();
    const id = `player_wreck:${marker.markerId}`;
    let rec = salvageState.points.find((point) => point && point.id === id);
    if (!rec) {
      rec = {
        id,
        sectorId: marker.sectorId,
        zoneId: marker.zoneId || null,
        pos: { x: marker.pos.x, z: marker.pos.z },
        playerWreck: true,
        markerId: marker.markerId,
        isCommunicator: false,
        offered: false,
        entityId: entityId,
      };
      salvageState.points.push(rec);
    } else {
      rec.pos = { x: marker.pos.x, z: marker.pos.z };
      rec.playerWreck = true;
      rec.markerId = marker.markerId;
      if (entityId != null) rec.entityId = entityId;
    }
    return rec;
  },

  _makeSalvagePoint(sectorId, zone, idx, localPos, isCommunicator, rng, spawnEntity, seed = null) {
    // Zone scatter is authored in sector-local XZ. Entity positions, discovery records and the
    // wreckField:source consumed by scavenger ecology all use galactic-global XZ, just like world.
    const pos = sectorLocalToGlobalForSector(localPos, sectorId);
    const id = `${zone.id}:sal${idx}`;
    let mission = null;
    if (isCommunicator) mission = pickWreckMission(rng);
    const pool = isCommunicator ? { cmdty_scrap_metal: 1 } : pickPool(rng);
    // Communicator missions with authored haul params put their contract cargo in the wreck pool:
    // "recover the box / canisters / offering" is a pull job, not a fetch-quest.
    if (isCommunicator && mission && mission.params && mission.params.cmdtyId) {
      const qty = Math.max(1, Math.floor(Number(mission.params.qty) || 1));
      pool[mission.params.cmdtyId] = (Math.floor(Number(pool[mission.params.cmdtyId]) || 0)) + qty;
    }

    // Roll before adoption so a retained wreck never shifts the next point's scatter.
    const existing = this._entityForPoint(id, null, true);
    let wreckEntity = existing;
    // FND-LIFE-65: reconcile the adopted live/far host with the durable ledger BEFORE
    // constructing anything — the ledger's remainder is the quantity authority, so a
    // shelved host whose lean row lost its pools (or kept the authored mirror) cannot
    // resurrect drained units. A fully drained/settled point with no active core claim
    // spawns no wreck at all; untouched points (no row) spawn the authored roll.
    const ledgerEntry = this._pointLedgerEntry(sectorId, zone.id, id, false);
    const ledgerRemaining = ledgerEntry && Object.hasOwn(ledgerEntry, 'remaining') ? ledgerEntry.remaining : null;
    const pocketClaim = ledgerEntry ? ledgerEntry.pocket : null;
    const pocketActive = !!(pocketClaim && pocketClaim.state === 'held');
    if (existing && existing.data && ledgerRemaining) {
      existing.data.salvagePool = clonePool(ledgerRemaining);
      if (existing.data.authoredSalvagePool && typeof existing.data.authoredSalvagePool === 'object'
        && !Array.isArray(existing.data.authoredSalvagePool)) {
        existing.data.authoredSalvagePool = clonePool(ledgerRemaining);
      }
    }
    if (!existing && typeof spawnEntity === 'function'
      && !(ledgerRemaining && poolTotal(ledgerRemaining) <= 0 && !pocketActive)) {
      // A wreck entity: tether-compatible (ATTACHABLE_TYPES includes 'wreck') and drainable by the
      // salvage beam (mining._drainWreck reads data.salvagePool / data.salvageTimeLeft). The
      // communicator carries the mission hook + a scan glyph so it reads distinctly on radar.
      const spawnPool = ledgerRemaining ? clonePool(ledgerRemaining) : pool;
      wreckEntity = spawnEntity({
        type: 'wreck',
        homeSectorId: sectorId,
        pos: { x: pos.x, z: pos.z },
        radius: WRECK_RADIUS,
        mass: WRECK_MASS,
        hull: 1,
        hullMax: 1,
        // SFQ-B025: author the named mass on the body — normalization keeps it instead of
        // substituting the generic wreck-density value.
        physicsBody: { shape: 'capsule', mass: WRECK_MASS },
        data: {
          homeSectorId: sectorId,
          sectorId,
          persistenceOwner: 'salvage',
          parentType: isCommunicator ? 'communicator' : 'debris',
          proportions: WRECK_COLLIDER_PROPORTIONS,
          loot: [],
          salvagePool: spawnPool,
          // Preserve the pool across far-actor shelve→promote: without it
          // salvageActions._annotate re-rolls the catalog pool on respawn and drain
          // progress silently refills. After a drain/mint the ledger remainder above
          // is what the mirror carries — still the host's current stock, never the
          // original authored roll.
          authoredSalvagePool: { ...spawnPool },
          salvageTimeLeft: WRECK_SALVAGE_TIME,
          salvagePointId: id,
          isCommunicator: !!isCommunicator,
          wreckMissionId: mission ? mission.id : null,
          scanLabel: isCommunicator ? 'Distress Communicator' : 'Wreck Debris',
        },
      });
    }

    // SF-029: a rolled wreck hosts the salvage-sorting pocket. The roll draws from its OWN
    // seed-hashed stream — never from the zone rng above — so existing placement rolls stay
    // byte-identical whether or not the pocket lands.
    const hasPocket = existing && this.state.salvage.sortPockets.some((p) =>
      p.id === `${id}:sort` && p.wreckId === existing.id);
    if (wreckEntity && !isCommunicator && seed != null && !hasPocket) {
      if (pocketClaim && pocketClaim.state !== 'held') {
        // Settled or lost core claim: its entry is spent with the claim. Minting a
        // second pocket here was the Continue duplication — the host remainder in
        // the ledger already excludes the taken entry.
      } else if (pocketClaim && pocketClaim.state === 'held') {
        this._restoreSortPocket(sectorId, zone, id, wreckEntity, seed, spawnEntity, pocketClaim);
      } else {
        this._makeSortPocket(sectorId, zone, id, wreckEntity, seed, spawnEntity);
      }
    }

    return {
      id,
      sectorId,
      zoneId: zone.id,
      pos: { x: pos.x, z: pos.z },
      entityId: wreckEntity?.id ?? null,
      isCommunicator: !!isCommunicator,
      wreckMissionId: wreckEntity?.data?.wreckMissionId ?? mission?.id ?? null,
      offered: false,        // flips true once the mission has been offered (dedupe)
    };
  },

  // =====================================================================================
  // SF-029 — salvage-sorting pocket: spawn, clamp adoption, integrity, cradle delivery
  // =====================================================================================

  _makeSortPocket(sectorId, zone, pointId, wreck, seed, spawnEntity, restoreClaim = null) {
    if (typeof spawnEntity !== 'function' || !wreck || wreck.alive === false) return null;
    const hash32 = (this.helpers && this.helpers.hash32) || fallbackHash32;
    const mulberry32 = (this.helpers && this.helpers.mulberry32) || fallbackMulberry32;
    const rng = mulberry32(hash32(seed, sectorId, zone.id, 'sort', pointId));
    if (rng() >= SORT_POCKET_ODDS) return null;
    // The core is the wreck's own leading pool entry — no invented cargo, the job is a SORT of
    // what this wreck already truthfully carries. A restore claim (FND-LIFE-65) instead
    // re-mints the SAME held entry at the same deterministic geometry: the odds draw above
    // is consumed either way so every following draw lands as the original mint placed it,
    // but no second host debit happens — the ledger remainder already excludes the entry.
    const wreckPool = wreck.data && wreck.data.salvagePool && typeof wreck.data.salvagePool === 'object'
      ? wreck.data.salvagePool : null;
    let commodityId = null;
    let poolQty = 0;
    if (restoreClaim) {
      commodityId = cleanIdentity(restoreClaim.commodityId);
      poolQty = Math.max(0, Math.floor(Number(restoreClaim.qty) || 0));
    } else {
      commodityId = wreckPool ? Object.keys(wreckPool).find((cid) => Math.floor(Number(wreckPool[cid]) || 0) > 0) : null;
      poolQty = commodityId ? Math.floor(Number(wreckPool[commodityId])) : 0;
    }
    if (!commodityId || poolQty <= 0) return null;
    const spawnedThisMint = [];

    const pocketId = `${pointId}:sort`;
    const wx = wreck.pos.x, wz = wreck.pos.z;
    const TAU = Math.PI * 2;
    const gapA = rng() * TAU;
    const gapB = (gapA + Math.PI) % TAU;
    // The core starts seated at the wreck under its clamp.
    const coreAng = rng() * TAU;
    const coreDist = WRECK_RADIUS + SORT_CORE_RADIUS + SORT_CORE_OFFSET;
    // The cradle sits 90° off the first safe gap: the straight run crosses the ring (the risky
    // fast route); the two gaps are the safe pull directions that then curve to the cradle.
    const cradleAng = (gapA + (rng() < 0.5 ? 1 : -1) * Math.PI / 2) % TAU;

    const core = spawnEntity({
      type: 'payload',
      homeSectorId: sectorId,
      pos: { x: wx + Math.cos(coreAng) * coreDist, z: wz + Math.sin(coreAng) * coreDist },
      vel: { x: 0, z: 0 },
      radius: SORT_CORE_RADIUS,
      mass: SORT_CORE_MASS,
      hull: SORT_CORE_HULL,
      hullMax: SORT_CORE_HULL,
      // Sensor body like every authored payload: no component impacts, but SG-02 keeps a real
      // dynamic body so the massline can attach and the clamp can hold it.
      collides: false,
      physicsBody: {
        dynamic: true,
        radius: SORT_CORE_RADIUS,
        mass: SORT_CORE_MASS,
        inertiaY: 0.5 * SORT_CORE_MASS * SORT_CORE_RADIUS * SORT_CORE_RADIUS,
        ccd: false,
        material: 'massline_sensor',
      },
      data: {
        parentType: 'sort_core',
        role: 'sort_core',
        loot: [],
        salvagePool: { [commodityId]: poolQty },
        salvagePointId: pointId,
        scanLabel: 'Wreck Drive Core',
        sortPocketId: pocketId,
        transientSector: false,
        // The pocket is the point's sector content: unstamped bodies survived the sector exit
        // live and unbound (D207), and another sector's salvor adopter re-tagged them.
        homeSectorId: sectorId,
        sectorId,
      },
    });
    if (!core || core.alive === false) return null;
    spawnedThisMint.push(core.id);

    // Light dangerous debris ring with two authored gaps. Angular placement retries are bounded
    // and seeded; geometry is real — the lanes are actually clear.
    const debrisIds = [];
    for (let k = 0; k < SORT_DEBRIS_COUNT; k++) {
      let placed = false;
      for (let attempt = 0; attempt < 6 && !placed; attempt++) {
        const ang = (k / SORT_DEBRIS_COUNT) * TAU + rng() * (TAU / SORT_DEBRIS_COUNT);
        const nearGap = angularNear(ang, gapA, SORT_GAP_HALF_RAD) || angularNear(ang, gapB, SORT_GAP_HALF_RAD);
        if (nearGap) continue;
        const r = SORT_RING_INNER + rng() * (SORT_RING_OUTER - SORT_RING_INNER);
        const debris = spawnEntity({
          type: 'wreck',
          homeSectorId: sectorId,
          pos: { x: wx + Math.cos(ang) * r, z: wz + Math.sin(ang) * r },
          vel: { x: 0, z: 0 },
          radius: 3 + rng() * 2,
          mass: SORT_DEBRIS_MASS,
          hull: 1,
          hullMax: 1,
          physicsBody: { shape: 'capsule', mass: SORT_DEBRIS_MASS },
          data: {
            parentType: 'sort_debris',
            loot: [],
            authoredSalvagePool: { cmdty_scrap_metal: 1 },
            authoredScanLabel: 'Light Debris',
            salvagePointId: pointId,
            sortPocketId: pocketId,
            homeSectorId: sectorId,
            sectorId,
          },
        });
        if (debris && debris.alive !== false) { debrisIds.push(debris.id); spawnedThisMint.push(debris.id); }
        placed = true;
      }
    }

    const cradlePos = { x: wx + Math.cos(cradleAng) * SORT_CRADLE_DISTANCE, z: wz + Math.sin(cradleAng) * SORT_CRADLE_DISTANCE };
    const cradle = spawnEntity({
      type: 'wreck',
      homeSectorId: sectorId,
      pos: cradlePos,
      vel: { x: 0, z: 0 },
      radius: SORT_CRADLE_RADIUS,
      mass: SORT_CRADLE_MASS,
      hull: 1e9,
      hullMax: 1e9,
      // SG-02 substance law: a static destination needs the authored static body.
      collides: true,
      physicsBody: {
        dynamic: false,
        radius: SORT_CRADLE_RADIUS,
        mass: SORT_CRADLE_MASS,
      },
      data: {
        parentType: 'sort_cradle',
        loot: [],
        authoredSalvagePool: {},
        authoredScanLabel: 'Salvage Cradle',
        salvagePointId: pointId,
        sortPocketId: pocketId,
        homeSectorId: sectorId,
        sectorId,
      },
    });
    if (!cradle || cradle.alive === false) {
      // Failed cradle creation transfers nothing — and leaves no orphan core/debris
      // behind that a scoop could later pay twice. Retire this attempt's bodies.
      const entities = this.state && this.state.entities;
      if (entities && typeof entities.get === 'function') {
        for (const spawnedId of spawnedThisMint) {
          const orphan = entities.get(spawnedId);
          if (orphan) orphan.alive = false;
        }
      }
      return null;
    }

    const salvageState = this._ensureState();
    const pocket = {
      id: pocketId,
      schema: 'spaceface.salvageSort.v1',
      sectorId,
      zoneId: zone.id,
      wreckId: wreck.id,
      coreId: core.id,
      cradleId: cradle.id,
      debrisIds,
      commodityId,
      poolQty,
      gapAngles: [gapA, gapB],
      clampId: null,
      phase: restoreClaim && restoreClaim.phase === 'free' ? 'free' : 'held', // held → free → delivered | lost
      integrity: restoreClaim && Number.isFinite(Number(restoreClaim.integrity))
        ? Math.max(0, Math.min(1, Number(restoreClaim.integrity))) : 1,
      prevCorePos: null,
      contacts: null,         // debris ids currently touching the towed core (lazily a Set)
    };

    if (!restoreClaim) {
      // Single custody at mint: the core TAKES the host's leading entry, it does not copy it.
      // Debit the live pool (delete at zero) and mirror into authoredSalvagePool when present,
      // so far-actor promotion can never refill the entry the core now carries. A lost pocket
      // loses the entry with the core body; delivery pays only what the core still holds.
      // The debit sits AFTER the cradle gate, immediately above the pocket push: a mint that
      // fails at the cradle spawn leaves the host pool (and its mirror) untouched, so a later
      // re-mint can still take the entry — never debited into an orphan core with no pocket.
      wreckPool[commodityId] -= poolQty;
      if (wreckPool[commodityId] <= 0) delete wreckPool[commodityId];
      const authoredPool = wreck.data && wreck.data.authoredSalvagePool;
      if (authoredPool && typeof authoredPool === 'object' && !Array.isArray(authoredPool)
        && Object.prototype.hasOwnProperty.call(authoredPool, commodityId)) {
        authoredPool[commodityId] -= poolQty;
        if (authoredPool[commodityId] <= 0) delete authoredPool[commodityId];
      }
      // The debit is a durable quantity change: the ledger remainder is the post-mint
      // host stock, so Continue cannot re-take this entry from a refilled roll.
      const ledgerEntry = this._pointLedgerEntry(sectorId, zone.id, pointId, true);
      if (ledgerEntry) ledgerEntry.remaining = clonePool(wreckPool);
    }
    salvageState.sortPockets.push(pocket);
    this._writePocketClaim(pocket, {
      state: 'held',
      phase: pocket.phase,
      qty: poolQty,
      integrity: pocket.integrity,
      paid: restoreClaim ? Math.max(0, Math.floor(Number(restoreClaim.paid) || 0)) : 0,
      lostQty: restoreClaim ? Math.max(0, Math.floor(Number(restoreClaim.lostQty) || 0)) : 0,
    });
    return pocket;
  },

  // Bodies (live or far) already carrying this pocket's stamp. Reconciled before any
  // respawn so a Continue that restored the entities adopts the very core the player
  // left instead of minting a twin beside it.
  _sortBodiesForPocket(pocketId) {
    const bodies = { core: null, cradle: null, debrisIds: [] };
    const consider = (entity) => {
      const data = entity && entity.data;
      if (!entity || entity.alive === false || !data || data.sortPocketId !== pocketId) return;
      if (data.parentType === 'sort_core' || data.role === 'sort_core') {
        if (!bodies.core) bodies.core = entity;
      } else if (data.parentType === 'sort_cradle') {
        if (!bodies.cradle) bodies.cradle = entity;
      } else if (data.parentType === 'sort_debris') {
        bodies.debrisIds.push(entity.id);
      }
    };
    const entities = this.state && this.state.entities;
    if (entities && typeof entities.values === 'function') {
      for (const entity of entities.values()) consider(entity);
    } else if (entities && typeof entities.get === 'function' && this.state.entityList) {
      for (const entity of this.state.entityList) consider(entity);
    }
    const farRows = this.state && this.state.world && this.state.world.farActors
      && this.state.world.farActors.rows;
    if (Array.isArray(farRows)) for (const row of farRows) consider(row);
    return bodies;
  },

  // FND-LIFE-65: rebuild an active pocket from its held claim after unload/Continue.
  // Adoption first (bodies win); only a body-less claim respawns at mint geometry,
  // through _makeSortPocket's restore path with no second host debit.
  _restoreSortPocket(sectorId, zone, pointId, wreck, seed, spawnEntity, claim) {
    const pocketId = `${pointId}:sort`;
    const bodies = this._sortBodiesForPocket(pocketId);
    if (bodies.core || bodies.cradle) {
      const salvageState = this._ensureState();
      const pocket = {
        id: pocketId,
        schema: 'spaceface.salvageSort.v1',
        sectorId,
        zoneId: zone.id,
        wreckId: wreck.id,
        coreId: bodies.core ? bodies.core.id : null,
        cradleId: bodies.cradle ? bodies.cradle.id : null,
        debrisIds: bodies.debrisIds,
        commodityId: claim.commodityId,
        poolQty: Math.max(0, Math.floor(Number(claim.qty) || 0)),
        gapAngles: [],
        clampId: null,
        phase: claim.phase === 'free' ? 'free' : 'held',
        integrity: Number.isFinite(Number(claim.integrity))
          ? Math.max(0, Math.min(1, Number(claim.integrity))) : 1,
        prevCorePos: null,
        contacts: null,
      };
      if (bodies.core && bodies.core.data && claim.commodityId && pocket.poolQty > 0) {
        bodies.core.data.salvagePool = { [claim.commodityId]: pocket.poolQty };
      }
      salvageState.sortPockets.push(pocket);
      return pocket;
    }
    if (typeof spawnEntity !== 'function') return null;
    return this._makeSortPocket(sectorId, zone, pointId, wreck, seed, spawnEntity, claim);
  },

  _sortAttachments() {
    const registry = this.registry;
    if (!registry || typeof registry.get !== 'function') return null;
    const actions = registry.get('actions');
    if (actions && actions.kernel && actions.kernel.attachments) return actions.kernel.attachments;
    const combat = registry.get('combat');
    return combat && combat.kernel && combat.kernel.attachments ? combat.kernel.attachments : null;
  },

  _updateSortPockets(dt, state) {
    const pockets = state.salvage && state.salvage.sortPockets;
    if (!pockets || !pockets.length) return;
    if (state.mode && state.mode !== 'flight') return;
    const attachments = this._sortAttachments();
    const entities = state.entities;
    if (!entities || typeof entities.get !== 'function') return;
    const bus = this.bus;
    for (const pocket of pockets) {
      if (!pocket || pocket.phase === 'delivered' || pocket.phase === 'lost') continue;
      if (state.world?.currentSectorId && pocket.sectorId !== state.world.currentSectorId) continue;
      // A dormant pocket's pieces sit on the far-actor table. Missing live bodies are not a
      // shear — the pocket resumes when the player approaches and the rows promote.
      const coreHeld = this._sortBodyHeld(pocket.coreId);
      const cradleHeld = this._sortBodyHeld(pocket.cradleId);
      const wreckHeld = this._sortBodyHeld(pocket.wreckId);
      if (coreHeld === 'far' || cradleHeld === 'far' || wreckHeld === 'far') continue;
      const core = entities.get(pocket.coreId);
      if (coreHeld !== 'live' || !core || core.alive === false) { this._loseSortPocket(pocket, 'core_lost'); continue; }
      const wreck = entities.get(pocket.wreckId);
      const cradle = entities.get(pocket.cradleId);
      if (cradleHeld !== 'live' || !cradle || cradle.alive === false) { this._loseSortPocket(pocket, 'cradle_lost'); continue; }

      // Clamp truth: adopted once both bodies are live, then read from the attachment authority.
      // ONLY an ADOPTED clamp observed no-longer-active shears the core — the kernel keeps broken
      // records in its byId map, so a non-active state IS the kernel's own break verdict, and a
      // record the authority lost outright means the constraint is physically gone either way.
      // A failed CREATION attempt (the physics port can still be booting) is transient: it stays
      // 'held' silently and retries next tick — a boot race never reads as a shear, and a core
      // under an unadopted pocket stays uncollectible.
      if (pocket.clampId == null) {
        if (wreckHeld !== 'live' || !wreck || wreck.alive === false) {
          // The wreck died holding the core: the clamp authority breaks with it.
          // A shelved wreck already continued above; this is a real loss.
          this._separateSortCore(pocket, 'wreck_lost');
        } else if (attachments && pocket.phase !== 'free') {
          // Adoption is the initial clamp only: a pocket restored free after unload/
          // Continue (FND-LIFE-65 claim) must not re-clamp to its host and re-held.
          const created = attachments.create({
            defId: SORT_CLAMP_DEF_ID,
            ownerId: wreck.id,
            targetId: core.id,
            sourceWorld: { x: wreck.pos.x, y: 0, z: wreck.pos.z },
            targetWorld: { x: core.pos.x, y: 0, z: core.pos.z },
          });
          if (created && created.ok) {
            pocket.clampId = created.attachment ? created.attachment.id : created.id;
            pocket.phase = 'held';
          }
          // else: creation can fail while the physics port boots — retry next tick, still held.
        }
      } else {
        const clamp = attachments ? attachments.get(pocket.clampId) : null;
        if (attachments && clamp && clamp.state !== 'active') {
          this._separateSortCore(pocket, 'clamp_broken');
        }
      }

      if (pocket.phase === 'free') {
        this._sortDebrisContact(pocket, core, entities);
        // Delivery: free core, inside the cradle, slow enough to be set down. While the clamp
        // still holds, the core CANNOT be collected — the acceptance case that keeps the job
        // physical instead of a proximity timer.
        const dx = cradle.pos.x - core.pos.x, dz = cradle.pos.z - core.pos.z;
        const reach = (Number(cradle.radius) || 0) + (Number(core.radius) || 0);
        const speed = Math.hypot(Number(core.vel && core.vel.x) || 0, Number(core.vel && core.vel.z) || 0);
        if (dx * dx + dz * dz <= reach * reach && speed <= SORT_DELIVER_MAX_SPEED) {
          this._deliverSortPocket(pocket, core, cradle, state);
          continue;
        }
      }
      pocket.prevCorePos = { x: core.pos.x, z: core.pos.z };
    }
  },

  _separateSortCore(pocket, reason) {
    pocket.phase = 'free';
    this._writePocketClaim(pocket, { state: 'held', phase: 'free', qty: pocket.poolQty, integrity: pocket.integrity });
    if (!this.bus) return;
    this.bus.emit('salvage:sortSeparated', {
      schema: 'spaceface.salvageSort.v1', pocketId: pocket.id,
      wreckId: pocket.wreckId, coreId: pocket.coreId, reason,
    });
    if (reason !== 'wreck_lost') {
      // One honest line: the clamp is a physical thing that broke under load.
      this.bus.emit('comms:log', {
        from: 'WRECK FIELD',
        text: 'CLAMP SHEARED — the drive core is loose. Cradle marks the drop.',
        kind: 'salvage',
      });
    }
  },

  _sortDebrisContact(pocket, core, entities) {
    if (!pocket.prevCorePos) return;
    if (!pocket.contacts) pocket.contacts = new Set();
    for (const debrisId of pocket.debrisIds) {
      const debris = entities.get(debrisId);
      if (!debris || debris.alive === false) continue;
      const rSum = (Number(core.radius) || 0) + (Number(debris.radius) || 0);
      // Swept between ticks: the towed core's segment against the debris disk, so a fast tow
      // cannot tunnel through the light debris without the contact being read.
      const ax = pocket.prevCorePos.x, az = pocket.prevCorePos.z;
      const bx = core.pos.x, bz = core.pos.z;
      const dx = bx - ax, dz = bz - az;
      const len2 = dx * dx + dz * dz;
      const t = len2 > 1e-12
        ? Math.max(0, Math.min(1, ((debris.pos.x - ax) * dx + (debris.pos.z - az) * dz) / len2))
        : 0;
      const nx = ax + dx * t - debris.pos.x, nz = az + dz * t - debris.pos.z;
      const hit = nx * nx + nz * nz <= rSum * rSum;
      if (hit && !pocket.contacts.has(debrisId)) {
        pocket.contacts.add(debrisId);
        pocket.integrity = Math.max(0, pocket.integrity - SORT_IMPACT_DAMAGE);
        this._writePocketClaim(pocket, { state: 'held', phase: pocket.phase, qty: pocket.poolQty, integrity: pocket.integrity });
        if (this.bus) {
          this.bus.emit('salvage:sortImpact', {
            schema: 'spaceface.salvageSort.v1', pocketId: pocket.id,
            debrisId, integrity: pocket.integrity,
          });
          this.bus.emit('toast', {
            text: `Core scored by debris — integrity ${Math.round(pocket.integrity * 100)}%.`,
            kind: 'warn', ttl: 3,
          });
        }
      } else if (!hit && pocket.contacts.has(debrisId)) {
        pocket.contacts.delete(debrisId);
      }
    }
  },

  _deliverSortPocket(pocket, core, cradle, state) {
    const bay = state.player && state.player.salvageBay;
    const usedNow = bay ? Number(bay.usedVolume) || 0 : 0;
    // A cradle that already refused this fill stays quiet until the bay actually
    // loses volume. Sitting inside the ring must not toast on every tick.
    if (pocket.bayRefuseUsed != null && usedNow >= pocket.bayRefuseUsed - 1e-6) return;

    const paid = Math.floor(pocket.poolQty * pocket.integrity);
    const accepted = addSalvage(state, pocket.commodityId, paid);
    const refused = Math.max(0, paid - accepted);
    const lost = Math.max(0, pocket.poolQty - paid);
    const repairEstimateCr = lost > 0 ? lost * Math.max(0, Math.floor(COMMODITY_VALUE_BY_ID.get(pocket.commodityId) || 0)) : 0;
    if (refused > 0) {
      // The bay kept what fit. The rest stays on the live core so a later dump can finish the set-down.
      pocket.poolQty = refused;
      pocket.integrity = 1;
      if (core.data) core.data.salvagePool = { [pocket.commodityId]: refused };
      const refusedClaim = this._pointLedgerEntry(pocket.sectorId, pocket.zoneId, String(pocket.id).replace(/:sort$/, ''), false)?.pocket;
      this._writePocketClaim(pocket, {
        state: 'held', phase: 'free', qty: refused, integrity: 1,
        paid: (refusedClaim?.paid || 0) + accepted,
        lostQty: (refusedClaim?.lostQty || 0) + lost,
      });
      const after = state.player && state.player.salvageBay;
      pocket.bayRefuseUsed = after ? Number(after.usedVolume) || 0 : usedNow;
      if (!this.bus) return;
      this.bus.emit('toast', {
        text: accepted > 0
          ? `Cradle held the core — the bay took ${spokenUnits(accepted)} and ${spokenUnits(refused)} ${refused === 1 ? 'is' : 'are'} still on it.`
          : `Cradle held the core — no room in the bay. ${spokenUnits(refused)} ${refused === 1 ? 'stays' : 'stay'} on the core.`,
        kind: 'warn', ttl: 4,
      });
      if (lost > 0) {
        this.bus.emit('comms:log', {
          from: 'SALVAGE CRADLE',
          text: `Delivery short: ${spokenUnits(lost)} scored. That is ${repairEstimateCr} cr of core repair you are eating.`,
          kind: 'salvage',
        });
      }
      return;
    }
    pocket.phase = 'delivered';
    const deliveredClaim = this._pointLedgerEntry(pocket.sectorId, pocket.zoneId, String(pocket.id).replace(/:sort$/, ''), false)?.pocket;
    this._writePocketClaim(pocket, {
      state: 'delivered', qty: pocket.poolQty, integrity: pocket.integrity,
      paid: (deliveredClaim?.paid || 0) + accepted,
      lostQty: (deliveredClaim?.lostQty || 0) + lost,
    });
    if (pocket.bayRefuseUsed != null) delete pocket.bayRefuseUsed;
    // The cradle took the core; this runtime spawned it and retires it.
    core.alive = false;
    if (!this.bus) return;
    const receipt = {
      schema: 'spaceface.salvageSort.v1',
      pocketId: pocket.id,
      cradleId: pocket.cradleId,
      commodityId: pocket.commodityId,
      poolQty: pocket.poolQty,
      integrity: pocket.integrity,
      paid,
      accepted,
      lost,
      repairEstimateCr,
    };
    this.bus.emit('salvage:sortDelivered', receipt);
    const pct = Math.round(pocket.integrity * 100);
    this.bus.emit('toast', {
      text: accepted > 0
        ? `Cradle took the core — ${spokenUnits(accepted)} ${spokenCommodity(pocket.commodityId)} to the bay (${pct}% integrity).`
        : 'Cradle took the core — the salvage bay could not take one more unit.',
      kind: accepted > 0 ? 'info' : 'warn', ttl: 4,
    });
    if (lost > 0) {
      this.bus.emit('comms:log', {
        from: 'SALVAGE CRADLE',
        text: `Delivery short: ${spokenUnits(lost)} scored. That is ${repairEstimateCr} cr of core repair you are eating.`,
        kind: 'salvage',
      });
    }
    this.bus.emit('audio:cue', { id: 'scan_resolve', gain: 0.6 });
  },

  _sortBodyHeld(id) {
    if (id == null) return 'gone';
    const entities = this.state && this.state.entities;
    const live = entities && typeof entities.get === 'function' ? entities.get(id) : null;
    if (live && live.alive !== false) return 'live';
    if (getFarActor(this.state, id)) return 'far';
    return 'gone';
  },

  _loseSortPocket(pocket, reason) {
    pocket.phase = 'lost';
    const lostClaim = this._pointLedgerEntry(pocket.sectorId, pocket.zoneId, String(pocket.id).replace(/:sort$/, ''), false)?.pocket;
    this._writePocketClaim(pocket, {
      state: 'lost', qty: pocket.poolQty, integrity: pocket.integrity,
      paid: lostClaim?.paid || 0,
      lostQty: (lostClaim?.lostQty || 0) + Math.max(0, Math.floor(Number(pocket.poolQty) || 0)),
    });
    if (this.bus) {
      this.bus.emit('salvage:sortLost', {
        schema: 'spaceface.salvageSort.v1', pocketId: pocket.id, reason,
      });
    }
  },

  _makeSourceSalvagePoint(sectorId, zone, descriptor, spawnEntity) {
    if (!descriptor || descriptor.sectorId !== sectorId || descriptor.zoneId !== zone.id) return null;
    const sourceKey = cleanIdentity(descriptor.sourceKey);
    const record = this._sourceRecord(sourceKey, true);
    if (!record || record.extracted || poolTotal(record.remainingPool) <= 0) return null;

    const existing = this._entityForPoint(record.salvagePointId, sourceKey);
    let entityId = existing ? existing.id : null;
    if (!existing && typeof spawnEntity === 'function') {
      const ent = spawnEntity({
        type: descriptor===TALLY_THREE?'payload':'wreck',
        pos: { ...(record.motion?.pos || descriptor.pos) },
        ...(descriptor===TALLY_THREE?{vel:{...record.motion.vel},rot:record.motion.rot,angVel:record.motion.angVel,flags:{persistent:true}}:{}),
        radius: descriptor.radius || WRECK_RADIUS,
        mass: descriptor.mass || WRECK_MASS,
        hull: descriptor===TALLY_THREE?record.remainingHull:1,
        hullMax: descriptor===TALLY_THREE?80:1,
        physicsBody: { shape: 'capsule', mass: descriptor.mass || WRECK_MASS },
        data: {
          parentType: 'freighter',
          proportions: WRECK_COLLIDER_PROPORTIONS,
          loot: [],
          salvagePool: clonePool(record.remainingPool),
          authoredSalvagePool: clonePool(record.remainingPool),
          salvageTimeLeft: WRECK_SALVAGE_TIME,
          salvagePointId: record.salvagePointId,
          salvageSourceKey: sourceKey,
          isCommunicator: false,
          wreckMissionId: null,
          scanLabel: descriptor===TALLY_THREE?'Claim Crate — Ceres Refinery':'Dead Freighter Drift',
          ...(descriptor===TALLY_THREE?{worldRecordId:TALLY_THREE.worldRecordId,sectorId,homeSectorId:sectorId,
            transientSector:false,role:'tally_claim_crate',kind:'cargo',commodityId:'cmdty_salvage_electronics',
            salvorClaimedBy:record.claimId,cargoIdentity:{ownerId:TALLY_THREE.claimId,ownerName:TALLY_THREE.ownerName,
              originId:TALLY_THREE.homeStationId,destinationId:TALLY_THREE.homeStationId},manifestId:TALLY_THREE.manifestId}:{}),
        },
      });
      entityId = ent ? ent.id : null;
    }
    return {
      id: record.salvagePointId,
      sourceKey,
      sectorId,
      zoneId: zone.id,
      pos: { x: descriptor.pos.x, z: descriptor.pos.z },
      entityId,
      isCommunicator: false,
      wreckMissionId: null,
      offered: false,
    };
  },

  // =====================================================================================
  // TRIGGER (proximity OR scan) → reveal log + offer mission
  // =====================================================================================
  update(dt, state) {
    // SF-029: sort pockets tick first — their clamp/damage/delivery reads are flight-mode gated
    // and a strict no-op until a pocket actually rolled.
    this._updateSortPockets(dt, state);
    const list = state.salvage && state.salvage.points;
    if (!list || !list.length) return;             // no salvage → strict no-op (golden-sim safe)
    if (state.mode && state.mode !== 'flight') return;
    // Any un-offered communicators left? If not, skip the proximity scan entirely.
    let pending = false;
    for (const s of list) { if (s.isCommunicator && !s.offered) { pending = true; break; } }
    if (!pending) return;

    const player = state.entities && state.entities.get(state.playerId);
    if (!player || player.alive === false || !player.pos) return;
    const r2 = COMMUNICATOR_FIND_RADIUS * COMMUNICATOR_FIND_RADIUS;
    for (const s of list) {
      if (!s.isCommunicator || s.offered) continue;
      const dx = s.pos.x - player.pos.x, dz = s.pos.z - player.pos.z;
      if (dx * dx + dz * dz <= r2) this._offerFromPoint(s);
    }
  },

  // Relief, not a second strain tone: the wanted-clear fall is the "pressure is gone"
  // voice. One play, and only on the clear — never while the line is still hauling.
  _onReactorTowedClear() {
    this.bus?.emit('audio:cue', { id: REACTOR_TOW_CLEAR_CUE, gain: 0.7 });
  },

  _onScan(p) {
    const list = this.state.salvage && this.state.salvage.points;
    if (!list || !list.length || !p) return;
    const targetId = p.targetId != null ? p.targetId : (p.entityId != null ? p.entityId : null);
    if (targetId == null) return;
    for (const s of list) {
      if (!s.isCommunicator || s.offered || s.entityId !== targetId) continue;
      // A recycled entity id must not honor a foreign occupant as this point's bound
      // carrier: _entityForPoint verifies the stamped binding (dropping a stale pin and
      // walking to the true carrier), and the offer fires only when the verified bound
      // entity is the one actually scanned.
      const bound = this._entityForPoint(s.id, s.sourceKey);
      if (bound && bound.id === targetId) this._offerFromPoint(s);
    }
  },

  /**
   * True when this point's offer is already claimed by the durable trails missions owns — a
   * settle receipt, a live accepted mission, or a still-boarded row. Sector replan forgets
   * `offered` (points are rebuilt on entry/Continue), so without this check a settled find
   * would re-sound its signal and re-emit an offer the board must reject anyway.
   */
  _offerAlreadyKnown(point) {
    const offerId = `salvage_${point && point.id}`;
    const missionState = this.state.missions;
    if (!missionState) return false;
    if ((missionState.receipts || []).some((r) => r && r.sourceOfferId === offerId)) return true;
    if ((missionState.active || []).some((m) => m && m.sourceOfferId === offerId)) return true;
    for (const board of Object.values(missionState.boards || {})) {
      if ((board && board.slots || []).some((o) => o && o.id === offerId)) return true;
    }
    return false;
  },

  // Reveal the black-box/log line and emit the mission offer hook. Idempotent per point.
  _offerFromPoint(point) {
    if (!point || point.offered) return;
    point.offered = true;
    const mission = point.wreckMissionId ? this._resolveMission(point.wreckMissionId) : null;
    if (!mission) {
      // Communicator with no template (degraded) — still surface the discovery, no offer.
      this.bus.emit('toast', { text: 'A dead communicator drifts silent in the wreckage.', kind: 'salvage', ttl: 3 });
      return;
    }

    // Replan rebuilt this point un-offered; the contract it carries may already be settled,
    // live, or still sitting on a board. In every case stay quiet — no replayed signal, no
    // re-emitted row (the receipt is the authority that also blocks re-boarding).
    if (this._offerAlreadyKnown(point)) return;

    // The black-box / distress log line (the hook the brief asks for).
    this.bus.emit('comms:log', { from: mission.giver || 'Derelict', text: mission.log, kind: 'salvage' });
    this.bus.emit('toast', { text: `Signal recovered — ${mission.giver}: "${truncate(mission.log, 80)}"`, kind: 'salvage', ttl: 5 });
    this.bus.emit('audio:cue', { id: 'scan_resolve' });

    // The mission offer — a self-contained comms hook the missions/UI layer can consume. We do NOT
    // touch missions state directly (we don't own it); we hand over the full template so a listener
    // can add it to the active list / show an accept prompt.
    const offer = this._buildOffer(mission, point);
    // Only emit a row the board can actually host — an unreachable stationId would spend the
    // offer silently. With the remote fallback this stays a defensive gate, not the path.
    if (offer.stationId) this.bus.emit('mission:offered', offer);
    this.bus.emit('salvage:communicatorFound', {
      salvagePointId: point.id,
      sectorId: point.sectorId,
      zoneId: point.zoneId,
      missionId: mission.id,
      pos: { x: point.pos.x, z: point.pos.z },
    });
  },

  _resolveMission(id) {
    // Small local import-free lookup: pickWreckMission already imported; use its by-id sibling lazily.
    return wreckMissionByIdSafe(id);
  },

  _repOf(factionId) {
    const rec = factionId && this.state && this.state.factions ? this.state.factions[factionId] : null;
    return rec ? (rec.rep || 0) : 0;
  },

  // Deterministic origin/destination station for the wreck contract: the sector's own
  // mission-capable dock (a communicator offer is a local recovery job, not a courier leg).
  // hash32(point.id) picks the slot so re-entering the sector re-issues the same board row.
  _wreckStation(point) {
    const sec = SECTOR_BY_ID.get(point && point.sectorId);
    if (!sec) return null;                    // an uncharted sector id can host no board at all
    // The filing desk must be a berth this pilot can reach: the dock gate's own floor —
    // explicit minRep first, repGated meaning positive standing — plus the dynamic
    // access rules (the Den's entrance run). A rep-5 pilot files at Sker locally; a
    // Quiet -50 pilot cannot file at the Outpost.
    const dockable = (s, sectorFactionId) => !!s
      && stationBerthAdmits(s, this._repOf(s.factionId || sectorFactionId), this.state);
    const stations = sec.stations || [];
    const capable = stations.filter((s) => s.services && s.services.includes('missions') && dockable(s, sec.factionId));
    const pool = capable.length ? capable : stations.filter((s) => dockable(s, sec.factionId));
    if (pool.length) {
      const idx = fallbackHash32(point.id, 'salvage-station') % pool.length;
      return pool[idx] || pool[0] || null;
    }
    // The sector's own docks are either absent or entirely rep-locked — boarding there would
    // spend the communicator's one offer on a row the player can never reach. Reroute the
    // posting to a deterministic mission-capable dock anywhere on the chart instead: the
    // contract is still playable, just filed at the operator's home station.
    const remote = [];
    for (const sector of SECTORS) {
      for (const s of (sector && sector.stations) || []) {
        if (dockable(s, sector.factionId) && s.services && s.services.includes('missions')) remote.push(s);
      }
    }
    if (!remote.length) return null;
    remote.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    return remote[fallbackHash32(point.id, 'salvage-station-remote') % remote.length] || null;
  },

  _buildOffer(mission, point) {
    // Board-schema offer (missions._onExternalBoardOffer): id/type/stationId/params are required.
    // The board is the sector's mission dock; the job itself is fieldwork at the wreck.
    const station = this._wreckStation(point);
    if (point.wreckCourtCaseId && station) {
      const offer = buildAdventureOffer(point.wreckCourtSeed);
      return { ...offer, id: `salvage_${point.id}`, offerId: `salvage_${point.id}`,
        stationId: station.id, sectorId: point.sectorId, destSectorId: point.sectorId,
        destStationId: station.id, salvagePointId: point.id, reward_cr: 0,
        duration_s: 2400, time_limit_s: 2400,
        params: { ...offer.params, wreckCourtCaseId: point.wreckCourtCaseId,
          salvagePointId: point.id, wreckCourtOrigin: { x: point.pos.x, z: point.pos.z } } };
    }
    const params = { ...(wreckOfferParams(mission)) };
    if (mission.params && typeof mission.params === 'object') Object.assign(params, mission.params);
    params.salvagePointId = point.id;
    params.wreckMissionId = mission.id;
    params.wreckPos = { x: point.pos.x, z: point.pos.z };
    params.wreckSectorId = point.sectorId;
    return {
      id: `salvage_${point.id}`,
      offerId: `salvage_${point.id}`,   // legacy field kept for any consumer keyed on it
      source: 'salvage',
      salvagePointId: point.id,
      sectorId: point.sectorId,
      zoneId: point.zoneId,
      type: mission.type,
      stationId: station ? station.id : null,
      factionId: null,                  // circumstance contract — no standing gate on a wreck find
      destStationId: station ? station.id : null,
      destSectorId: point.sectorId,
      distance: 600,
      riskTier: 1,
      collateral_cr: 0,
      duration_s: 2400,                 // a drifting wreck is a same-trip job, not an open contract
      time_limit_s: 2400,
      title: mission.title,
      summary: mission.summary,
      brief: mission.log ? `"${truncate(mission.log, 140)}"` : (mission.summary || null),
      giver: mission.giver,
      log: mission.log,
      reward_cr: mission.reward_cr || 0,
      choice: mission.choice || null,
      tag: mission.tag || 'wreck_salvage',
      wreckMissionId: mission.id,
      params,
      pos: { x: point.pos.x, z: point.pos.z },
    };
  },
};

// Per-type floor for communicator templates that carry no authored params (the pod is the
// physical passenger; other types always author their cargo). Kept minimal — templates own
// the numbers; this only guarantees a valid board shape for a degraded table row.
function wreckOfferParams(mission) {
  switch (mission && mission.type) {
    case 'cargo_delivery':
    case 'smuggling_run':
      return { cmdtyId: 'cmdty_classified_salvage', qty: 1, cargoValue: 140, fValue: 1, taskTime: 30 };
    case 'salvage_retrieval':
      return { cmdtyId: 'cmdty_salvage_electronics', qty: 2, cargoValue: 70, fValue: 1, taskTime: 30 };
    case 'bounty_hunt':
      return { targetStrength: 2, fValue: 1.2, taskTime: 90 };
    case 'patrol_clear':
      return { clearCount: 2, killCount: 0, targetStrength: 1.4, fValue: 1.4, taskTime: 90 };
    case 'recon_scan':
      return { scanTargets: 1, progress: 0, fValue: 1, taskTime: 25 };
    case 'passenger_transport':
      return { passengers: 1, fValue: 1, taskTime: 20 };
    // The physical verbs finally have world presence: a communicator tow/pull offer
    // carries the same verbs and completion methods the runner's _rollParams speaks,
    // so the board row names the action the fieldwork performs.
    case 'tow_recovery':
      return {
        cmdtyId: 'cmdty_salvage_electronics', qty: 2, cargoValue: 70,
        fValue: 1, taskTime: 40,
        physicalVerb: 'tow', completionMethods: ['tow_in', 'sling_in'],
      };
    case 'rescue_under_fire':
      return {
        podCount: 2, escortCount: 2, escortsDown: 0, podsLost: 0,
        targetStrength: 1.5, fValue: 1.5, taskTime: 70,
        physicalVerb: 'pull', completionMethods: ['stage_tow', 'corridor_pull'],
      };
    default:
      return { fValue: 1, taskTime: 30 };
  }
}

// ── helpers ──────────────────────────────────────────────────────────────────────────────────
function wreckMissionByIdSafe(id) { try { return wreckMissionById(id); } catch (_) { return null; } }

function pickPool(rng) {
  const i = Math.floor((typeof rng === 'function' ? rng() : 0) * DEBRIS_POOLS.length) % DEBRIS_POOLS.length;
  // shallow copy so per-point drain can't mutate the shared template
  return { ...DEBRIS_POOLS[i] };
}

function truncate(s, n) {
  if (typeof s !== 'string') return '';
  return s.length <= n ? s : s.slice(0, n - 1) + '…';
}

/** Wrap an angle difference to [-PI, PI] and test it against a half-width. */
function angularNear(ang, center, halfWidth) {
  let d = (ang - center) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d) <= halfWidth;
}

function freshSalvageState() {
  return { points: [], plannedSectorId: null, sortPockets: [], sources: {}, pointLedger: {} };
}

function normalizePocketClaim(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const commodityId = cleanIdentity(raw.commodityId);
  if (!commodityId) return null;
  const state = raw.state === 'delivered' || raw.state === 'lost' ? raw.state : 'held';
  const claim = {
    commodityId,
    qty: Math.max(0, Math.floor(Number(raw.qty) || 0)),
    state,
  };
  if (raw.phase === 'free' || raw.phase === 'held') claim.phase = raw.phase;
  if (raw.integrity != null && Number.isFinite(Number(raw.integrity))) {
    claim.integrity = Math.max(0, Math.min(1, Number(raw.integrity)));
  }
  if (raw.paid != null && Number.isFinite(Number(raw.paid))) {
    claim.paid = Math.max(0, Math.floor(Number(raw.paid)));
  }
  if (raw.lostQty != null && Number.isFinite(Number(raw.lostQty))) {
    claim.lostQty = Math.max(0, Math.floor(Number(raw.lostQty)));
  }
  return claim;
}

// An entry survives normalization only with a durable fact: an own `remaining`
// key (even {} — fully drained is a fact, absence is "untouched") or a pocket claim.
function normalizePointLedgerEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const hasRemaining = Object.hasOwn(raw, 'remaining');
  const pocket = normalizePocketClaim(raw.pocket);
  if (!hasRemaining && !pocket) return null;
  const entry = {};
  if (hasRemaining) entry.remaining = normalizePool(raw.remaining);
  if (pocket) entry.pocket = pocket;
  return entry;
}

function normalizePointLedger(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result = {};
  for (const key of Object.keys(raw).sort((a, b) => a.localeCompare(b))) {
    if (Object.keys(result).length >= MAX_POINT_LEDGER_ENTRIES) break;
    const parts = key.split('|');
    if (parts.length !== 3 || parts.some((part) => !part)) continue;
    const [sectorId, zoneId, pointId] = parts;
    if (!pointId.startsWith(`${zoneId}:sal`)) continue;
    const entry = normalizePointLedgerEntry(raw[key]);
    if (entry) result[key] = entry;
  }
  return result;
}

function sourceDescriptor(sourceKey) {
  if(sourceKey===TALLY_THREE.sourceKey)return TALLY_THREE;
  if (sourceKey !== VESTA_DERELICT_SALVAGE_SOURCE.sourceKey) return null;
  return VESTA_DERELICT_SALVAGE_SOURCE;
}

function freshSourceRecord(descriptor) {
  return {
    sourceKey: descriptor.sourceKey,
    salvagePointId: descriptor.salvagePointId,
    sectorId: descriptor.sectorId,
    zoneId: descriptor.zoneId,
    remainingPool: clonePool(descriptor.pool),
    claimId: descriptor.claimId || null,
    workId: null,
    extractedBy: null,
    disputedBy: null,
    extracted: false,
    ...(descriptor===TALLY_THREE?tallySourceFields({}):{}),
  };
}

function normalizeSourceLedger(rawSources) {
  if (!rawSources || typeof rawSources !== 'object' || Array.isArray(rawSources)) return {};
  const result = {};
  for (const sourceKey of Object.keys(rawSources).sort((a, b) => a.localeCompare(b))) {
    if (Object.keys(result).length >= MAX_DURABLE_SOURCES) break;
    const descriptor = sourceDescriptor(sourceKey);
    const record = normalizeSourceRecord(rawSources[sourceKey], descriptor);
    if (record) result[sourceKey] = record;
  }
  return result;
}

function normalizeSourceRecord(raw, descriptor) {
  if (!descriptor || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const remainingPool = normalizePool(raw.remainingPool);
  const extracted = raw.extracted === true || poolTotal(remainingPool) <= 0;
  return {
    sourceKey: descriptor.sourceKey,
    salvagePointId: descriptor.salvagePointId,
    sectorId: descriptor.sectorId,
    zoneId: descriptor.zoneId,
    remainingPool: extracted ? {} : remainingPool,
    claimId: extracted ? null : cleanIdentity(raw.claimId),
    workId: cleanIdentity(raw.workId),
    extractedBy: cleanIdentity(raw.extractedBy),
    disputedBy: cleanIdentity(raw.disputedBy),
    extracted,
    ...(descriptor===TALLY_THREE?tallySourceFields(raw):{}),
  };
}

function snapshotSourceRecord(record, descriptor) {
  if (!record || !descriptor) return null;
  const remainingPool = clonePool(record.remainingPool);
  return {
    sourceKey: descriptor.sourceKey,
    salvagePointId: descriptor.salvagePointId,
    sectorId: descriptor.sectorId,
    zoneId: descriptor.zoneId,
    homeStationId: descriptor.homeStationId,
    remainingPool,
    remainingQty: poolTotal(remainingPool),
    claimId: cleanIdentity(record.claimId),
    workId: cleanIdentity(record.workId),
    extractedBy: cleanIdentity(record.extractedBy),
    disputedBy: cleanIdentity(record.disputedBy),
    extracted: record.extracted === true || poolTotal(remainingPool) <= 0,
    ...(descriptor===TALLY_THREE?tallySourceFields(record):{}),
  };
}

function tallySourceFields(raw) {
  const m=raw.motion;
  const valid=[m?.pos?.x,m?.pos?.z,m?.vel?.x,m?.vel?.z,m?.rot,m?.angVel].every(Number.isFinite);
  const delivery=raw.delivery?.sourceKey===TALLY_THREE.sourceKey&&raw.delivery?.worldRecordId===TALLY_THREE.worldRecordId
    &&raw.delivery?.stationId===TALLY_THREE.homeStationId&&typeof raw.delivery?.receiptId==='string'
    &&Number.isSafeInteger(raw.delivery?.qty)&&raw.delivery.qty>0&&Number.isSafeInteger(raw.delivery?.quoteCr)&&raw.delivery.quoteCr>=0
    ?{...raw.delivery}:null;
  return {motion:valid?{pos:{...m.pos},vel:{...m.vel},rot:m.rot,angVel:m.angVel}:{pos:{...TALLY_THREE.pos},vel:{x:0,z:0},rot:0,angVel:0},
    remainingHull:Math.max(0,Math.min(80,Number.isFinite(raw.remainingHull)?raw.remainingHull:80)),
    met:raw.met===true,assessorLost:raw.assessorLost===true,evidenceObserved:raw.evidenceObserved===true,
    evidenceRevision:Math.max(0,Math.min(Number.MAX_SAFE_INTEGER,Math.trunc(Number(raw.evidenceRevision)||0))),delivery};
}

function normalizePool(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result = {};
  for (const commodityId of Object.keys(raw).sort((a, b) => a.localeCompare(b))) {
    const qty = Number(raw[commodityId]);
    const wholeQty = Number.isFinite(qty) ? Math.floor(qty) : 0;
    if (typeof commodityId === 'string' && commodityId && wholeQty > 0) {
      result[commodityId] = wholeQty;
    }
  }
  return result;
}

function clonePool(pool) {
  return normalizePool(pool);
}

function poolTotal(pool) {
  return Object.values(pool || {}).reduce((sum, qty) => {
    const normalized = Number(qty);
    return sum + (Number.isFinite(normalized) && normalized > 0 ? Math.floor(normalized) : 0);
  }, 0);
}

function takePool(remainingPool, requested) {
  const wanted = normalizePool(requested);
  const taken = {};
  for (const commodityId of Object.keys(wanted).sort((a, b) => a.localeCompare(b))) {
    const available = Number(remainingPool && remainingPool[commodityId]) || 0;
    const qty = Math.min(Math.floor(available), wanted[commodityId]);
    if (qty <= 0) continue;
    taken[commodityId] = qty;
    const remainder = Math.floor(available) - qty;
    if (remainder > 0) remainingPool[commodityId] = remainder;
    else delete remainingPool[commodityId];
  }
  return taken;
}

function cleanIdentity(value) {
  const normalized = typeof value === 'number' && Number.isSafeInteger(value)
    ? String(value)
    : (typeof value === 'string' ? value.trim() : '');
  return normalized ? normalized.slice(0, 160) : null;
}

// FNV-1a fallback (mirrors core/rng.hash32) — only used if the core helper isn't wired (headless).
function fallbackHash32(...args) {
  let h = 0x811c9dc5;
  const str = args.join('|');
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
function fallbackMulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

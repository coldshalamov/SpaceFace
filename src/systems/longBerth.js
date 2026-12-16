// Row 445 GOLD-HOME — the Long Berth: tow the abandoned yard tug to a claim, restore it in
// three paid stages, and keep towed trophies parked in its yard across reload.
//
// Single-writer contracts: credits move through `economy:chargeCredits`, cargo through cargo's
// own API via a `longBerth:pay` receipt the system settles itself (no foreign-state writes).
// The berth marker is a normal station entity — it docks through the real dock:range gate and
// the stock station shell; `state.longBerth` is this system's sole write.
import {
  LONG_BERTH_ONEOFF_ID, LONG_BERTH_STATION_ID, LONG_BERTH_NAME,
  BERTH_CLAIM_RANGE_WU, BERTH_YARD_RADIUS_WU, BERTH_DOCK_RADIUS_WU, BERTH_MARKER_OFFSET_WU,
  BERTH_STAGES, berthStageDef, berthGrant, berthTrophyLabel,
} from '../data/longBerth.js';
import { COMMODITY_NAME_BY_ID } from '../data/commodities.js';
import { WORLD_ONE_OFFS } from '../data/worldOneOffs.js';
import { STATION_INFO } from './missions.js';
import { removeCargo } from './cargo.js';
import { entityIndexReady } from '../core/entityIndexRead.js';
import { queryLane, queryTypes } from '../core/entityQuery.js';
import { indexedWorldRecordEntity } from '../world/livingWorldViews.js';
import { stableRecordId, RECORD_KIND } from '../world/worldRecords.js';


function goodsLabel(id, qty) {
  const name = COMMODITY_NAME_BY_ID.get(id) || String(id || 'cargo').replace(/^cmdty_/, '').replace(/_/g, ' ');
  return `${qty}u ${name}`;
}

const SCAN_S = 1.0;
const TOW_SPEED_EPS = 8; // WU/s — the tug must be parked before the claim holds
const LONG_BERTH_TUG_ONE_OFF = WORLD_ONE_OFFS.find((row) => row.id === LONG_BERTH_ONEOFF_ID) || null;
const LONG_BERTH_QUERY_TYPES = Object.freeze([
  'wreck', 'ship', 'drone', 'station', 'payload', 'pickup', 'container', 'fx', 'asteroid', 'fauna', 'machine',
]);
const _longBerthTrophyScratch = [];

function ensureSlice(state) {
  const lb = state.longBerth || (state.longBerth = { version: 1 });
  if (lb.claimed !== true) lb.claimed = false;
  if (!Number.isFinite(lb.stage)) lb.stage = 0;
  if (!Array.isArray(lb.trophies)) lb.trophies = [];
  if (!Array.isArray(lb.crew)) lb.crew = [];
  if (!Array.isArray(lb.towedIds)) lb.towedIds = [];
  return lb;
}

function id32(v) { return typeof v === 'string' && v.length > 0 && v.length <= 96; }

export const longBerth = {
  name: 'longBerth',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this._scanT = 0;

    const lb = ensureSlice(this.state);
    if (lb.claimed) this._registerStation();

    // Any body the player ever latches earns tow history on its durable identity — a trophy is
    // only "towed home" if the rope actually touched it.
    this.bus.on('tether:latched', (p) => {
      const e = this.state.entities.get(p && p.targetId);
      const wrid = e && e.data && e.data.worldRecordId;
      if (wrid && id32(wrid)) {
        const slice = ensureSlice(this.state);
        if (!slice.towedIds.includes(wrid)) {
          slice.towedIds.push(wrid);
          if (slice.towedIds.length > 128) slice.towedIds.splice(0, slice.towedIds.length - 128);
        }
        if (e.data.oneOffId === LONG_BERTH_ONEOFF_ID) e.data.berthTowedOnce = true;
      }
    });

    this.bus.on('longBerth:claim', () => this._tryClaim());
    this.bus.on('longBerth:restore', () => this._tryRestore());
    this.bus.on('save:loaded', () => {
      const slice = ensureSlice(this.state);
      if (slice.claimed) this._registerStation();
    });
  },

  // Everything durable is plain data; markerEntityId is a runtime handle the save:loaded
  // registration and _syncMarker remint, so it stays out of the envelope.
  serialize() {
    const lb = ensureSlice(this.state);
    return {
      version: lb.version,
      claimed: lb.claimed === true,
      stage: lb.stage,
      trophies: lb.trophies,
      crew: lb.crew,
      towedIds: lb.towedIds,
      tugWorldRecordId: lb.tugWorldRecordId || null,
    };
  },

  deserialize(data) {
    if (!data || typeof data !== 'object') return;
    const lb = ensureSlice(this.state);
    lb.claimed = data.claimed === true;
    lb.stage = Number.isFinite(data.stage) ? data.stage : 0;
    // Entries are hostile until shaped: _yardTrophies dereferences t.worldRecordId
    // every scan, so a corrupt save must not adopt junk that throws per tick.
    lb.trophies = (Array.isArray(data.trophies) ? data.trophies : [])
      .filter((t) => t && typeof t === 'object' && typeof t.worldRecordId === 'string')
      .map((t) => ({
        worldRecordId: t.worldRecordId,
        label: typeof t.label === 'string' ? t.label : t.worldRecordId,
        type: typeof t.type === 'string' ? t.type : 'wreck',
        at: Number.isFinite(t.at) ? t.at : 0,
      }))
      // Same caps the live paths enforce — a hostile save can't adopt an
      // unbounded list that every yard scan and roster includes() then walks.
      .slice(-24);
    lb.crew = (Array.isArray(data.crew) ? data.crew : []).filter((id) => typeof id === 'string');
    lb.towedIds = (Array.isArray(data.towedIds) ? data.towedIds : []).filter((id) => typeof id === 'string').slice(-128);
    lb.tugWorldRecordId = typeof data.tugWorldRecordId === 'string' ? data.tugWorldRecordId : null;
    lb.markerEntityId = null;
  },

  update(dt, state) {
    this._scanT -= dt;
    if (this._scanT > 0) return;
    this._scanT = SCAN_S;
    const lb = ensureSlice(state);
    const tug = this._findTug();
    if (!tug) return;

    if (!lb.claimed) this._maybeOfferClaim(tug, lb);
    else {
      if (lb.stage >= 1) this._syncMarker(tug);
      this._yardTrophies(tug, lb);
      this._offerRestoreIfDue(tug, lb);
    }
  },

  _findTug() {
    const state = this.state, entities = state?.entities;
    if (!entities) return null;
    const lb = ensureSlice(state);
    const recordId = (typeof lb.tugWorldRecordId === 'string' && lb.tugWorldRecordId)
      || (LONG_BERTH_TUG_ONE_OFF ? stableRecordId((state.meta && state.meta.seed) || 1,
        LONG_BERTH_TUG_ONE_OFF.sectorId, RECORD_KIND.WRECK, `worldOneOff:${LONG_BERTH_TUG_ONE_OFF.id}`) : null);
    if (recordId) {
      const indexed = indexedWorldRecordEntity(state, recordId);
      if (indexed && indexed.alive !== false && indexed.data?.oneOffId === LONG_BERTH_ONEOFF_ID) return indexed;
    }
    const wrecks = queryLane(state, 'wrecks', this._wreckScratch || (this._wreckScratch = []), 'map');
    for (let i = 0; i < wrecks.length; i++) {
      const e = wrecks[i];
      if (e && e.alive !== false && e.data && e.data.oneOffId === LONG_BERTH_ONEOFF_ID) {
        wrecks.length = 0;
        return e;
      }
    }
    wrecks.length = 0;
    return null;
  },

  _playerNear(pos, radius) {
    const p = this.state.entities.get(this.state.playerId);
    if (!p || !p.pos) return false;
    const dx = p.pos.x - pos.x, dz = p.pos.z - pos.z;
    return dx * dx + dz * dz <= radius * radius;
  },

  _tugParked(tug) {
    const v = tug.vel || {};
    return Math.hypot(v.x || 0, v.z || 0) <= TOW_SPEED_EPS;
  },

  _claimEligible(tug, lb = ensureSlice(this.state)) {
    const wrid = tug?.data?.worldRecordId;
    const towed = tug?.data?.berthTowedOnce === true || (id32(wrid) && lb.towedIds.includes(wrid));
    return !!towed && this._playerNear(tug.pos, BERTH_CLAIM_RANGE_WU) && this._tugParked(tug);
  },

  _maybeOfferClaim(tug, lb) {
    const visible = this._claimEligible(tug, lb);
    // The UI adapter owns the card; the offer is presence-gated every scan so a stale card can
    // never claim from far away.
    this.bus.emit('longBerth:claimOffer', { visible });
  },

  _tryClaim() {
    const lb = ensureSlice(this.state);
    const tug = this._findTug();
    // The UI offer is only a snapshot. Recheck tow history, proximity and speed
    // when its intent arrives so moving away or towing the tug again cannot claim
    // against a stale card.
    if (!tug || lb.claimed || !this._claimEligible(tug, lb)) {
      if (tug && !lb.claimed) this._maybeOfferClaim(tug, lb);
      return;
    }
    lb.claimed = true;
    lb.stage = 0;
    lb.tugWorldRecordId = tug.data && tug.data.worldRecordId || null;
    this._registerStation();
    this.bus.emit('toast', {
      text: `${LONG_BERTH_NAME} is yours — she still needs work before she takes a hull.`,
      kind: 'success', ttl: 6,
    });
  },

  _registerStation() {
    if (STATION_INFO.has(LONG_BERTH_STATION_ID)) return;
    STATION_INFO.set(LONG_BERTH_STATION_ID, {
      id: LONG_BERTH_STATION_ID,
      name: LONG_BERTH_NAME,
      type: 'yard',
      size: 'S',
      missionProfile: 'home',
      factionId: null,
      sectorId: 'sector_ceres_belt',
      sectorTier: 1,
      security: 'low',
      desklessOutpost: true,
      services: [],
      repGated: false,
      minRep: -999,
      record: null,
      home: true,
    });
  },

  // The dockable body: a real station entity shadowing the tug's live pose. Existing index
  // lanes (stations/dockStations/damageables) pick it up; the tug remains the visual.
  _syncMarker(tug) {
    const lb = ensureSlice(this.state);
    const marker = this._findMarker();
    if (!marker) {
      if (!this.helpers || typeof this.helpers.spawnEntity !== 'function') return;
      const pos = this._markerPos(tug);
      const e = this.helpers.spawnEntity({
        type: 'station',
        factionId: null,
        pos,
        radius: 14,
        mass: 0,
        collides: false,
        ttl: Infinity,
        data: {
          stationId: LONG_BERTH_STATION_ID,
          name: LONG_BERTH_NAME,
          dockRadius: BERTH_DOCK_RADIUS_WU,
          longBerthMarker: true,
        },
      });
      if (e) lb.markerEntityId = e.id;
    } else {
      const p = this._markerPos(tug);
      marker.pos.x = p.x;
      marker.pos.z = p.z;
    }
  },

  _markerPos(tug) {
    return { x: tug.pos.x + BERTH_MARKER_OFFSET_WU, z: tug.pos.z + BERTH_MARKER_OFFSET_WU };
  },

  _findMarker() {
    const state = this.state, index = state?.entityIndex;
    const indexed = entityIndexReady(state) && index?.byStationId instanceof Map
      ? index.byStationId.get(LONG_BERTH_STATION_ID) : null;
    if (indexed && indexed.alive !== false && indexed.data?.longBerthMarker) return indexed;
    const stations = queryLane(state, 'stations', this._stationScratch || (this._stationScratch = []), 'map');
    for (let i = 0; i < stations.length; i++) {
      const e = stations[i];
      if (e && e.data && e.data.longBerthMarker && e.alive !== false) {
        stations.length = 0;
        return e;
      }
    }
    stations.length = 0;
    return null;
  },

  _offerRestoreIfDue(tug, lb) {
    const next = berthStageDef(lb.stage + 1);
    const visible = !!next && this._playerNear(tug.pos, BERTH_CLAIM_RANGE_WU);
    const costBits = [];
    if (next) {
      costBits.push(`${next.cost.credits} cr`);
      for (const [c, n] of Object.entries(next.cost.cargo || {})) costBits.push(goodsLabel(c, n));
    }
    this.bus.emit('longBerth:restoreOffer', {
      visible,
      stage: next ? next.stage : null,
      label: next ? next.label : null,
      verb: next ? next.verb : null,
      costText: costBits.join(' · '),
    });
  },

  _tryRestore() {
    const lb = ensureSlice(this.state);
    const tug = this._findTug();
    if (!tug || !lb.claimed) return;
    const next = berthStageDef(lb.stage + 1);
    if (!next || !this._playerNear(tug.pos, BERTH_CLAIM_RANGE_WU)) return;
    // Cargo is checked before the charge lands so a half-paid restore cannot happen; units leave
    // through cargo's own writer so usedVolume/usedMass caches stay honest.
    const cargo = this.state.player && this.state.player.cargo;
    for (const [cid, n] of Object.entries(next.cost.cargo || {})) {
      const have = cargo && cargo.items ? (cargo.items[cid] || 0) : 0;
      if (have < n) {
        this.bus.emit('toast', { text: `The yard needs ${goodsLabel(cid, n)} you don't carry.`, kind: 'error', ttl: 4 });
        return;
      }
    }
    const credits = this.state.player && Number(this.state.player.credits);
    if (!Number.isFinite(credits) || credits < next.cost.credits) {
      this.bus.emit('toast', { text: `The yard quotes ${next.cost.credits} cr — you're short.`, kind: 'error', ttl: 4 });
      return;
    }
    for (const [cid, n] of Object.entries(next.cost.cargo || {})) removeCargo(this.state, cid, n);
    this.bus.emit('economy:chargeCredits', { amount: next.cost.credits, reason: `longBerth:restore:${next.key}` });
    lb.stage = next.stage;
    this._registerStation();
    const info = STATION_INFO.get(LONG_BERTH_STATION_ID);
    info.services = next.services.slice();
    this.bus.emit('toast', { text: next.line, kind: 'success', ttl: 7 });
    this.bus.emit('longBerth:stage', { stage: lb.stage });
  },

  // Released towed bodies inside the yard radius join the persistent trophy roster, once each.
  _yardTrophies(tug, lb) {
    if (!berthGrant(Math.max(1, lb.stage), 'yard')) return;
    const state = this.state;
    const index = state.entityIndex;
    const indexedReady = entityIndexReady(state)
      && index?.byWorldRecordId instanceof Map && index?.byWorldRecordIdCount instanceof Map;
    const addTrophy = (e, wrid) => {
      if (!e || e.alive === false || e === tug || !e.data || !e.pos) return false;
      if (lb.trophies.some((t) => t.worldRecordId === wrid)) return false;
      const dx = e.pos.x - tug.pos.x, dz = e.pos.z - tug.pos.z;
      if (dx * dx + dz * dz > BERTH_YARD_RADIUS_WU * BERTH_YARD_RADIUS_WU) return false;
      lb.trophies.push({
        worldRecordId: wrid,
        label: berthTrophyLabel(e),
        type: e.type || 'wreck',
        at: Number(state.simTime) || 0,
      });
      if (lb.trophies.length > 24) lb.trophies.splice(0, lb.trophies.length - 24);
      this.bus.emit('longBerth:trophy', { worldRecordId: wrid, label: berthTrophyLabel(e), count: lb.trophies.length });
      this.bus.emit('toast', {
        text: `${berthTrophyLabel(e)} parked in the Long Berth yard.`,
        kind: 'info', ttl: 5,
      });
      return true;
    };
    for (const wrid of lb.towedIds) {
      if (!wrid || lb.trophies.some((t) => t.worldRecordId === wrid)) continue;
      if (indexedReady && (index.byWorldRecordIdCount.get(wrid) || 0) === 1) {
        addTrophy(index.byWorldRecordId.get(wrid) || null, wrid);
        continue;
      }
      // Ambiguous/multiple carriers and standalone fixtures keep the old Map-order scan
      // through the live actor lanes, selecting the first qualifying body.
      const matches = queryTypes(state, LONG_BERTH_QUERY_TYPES, _longBerthTrophyScratch, 'map');
      for (let i = 0; i < matches.length; i++) {
        const e = matches[i];
        if (!e || e.alive === false || !e.data || e.data.worldRecordId !== wrid) continue;
        if (addTrophy(e, wrid)) break;
      }
      _longBerthTrophyScratch.length = 0;
    }
  },
};

export default longBerth;

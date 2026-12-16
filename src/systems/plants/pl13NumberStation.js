// PL-13 The number station — off the lane in Orcus Shadow a beacon blinks the same patient
// pattern it has blinked for years. Read it and it is a coordinate. The coordinate is in Sedna
// Dark, and what is buried there pays for the trip.
// Invariants: deterministic on state.simTime; the beacon and the cache are real physical bodies
// spawned through helpers.spawnEntity; the reward settles once through economy:grantCredits.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL13_PATTERN_EVENT = 'plants:pl13:patternHeard';
export const PL13_CACHE_EVENT = 'plants:pl13:cacheClaimed';

export const PL13_SEDNA_CACHE_POS = Object.freeze(sectorLocalToGlobalForSector({ x: -1340, z: 960 }, 'sector_sedna_dark'));

export const PL13_TUNING = Object.freeze({
  plId: 'pl13',
  orcusBeaconPos: Object.freeze(sectorLocalToGlobalForSector({ x: 1120, z: -780 }, 'sector_orcus_shadow')),
  beaconRangeWu: 280,
  cacheRangeWu: 120,
  rewardCr: 1800,
  blinkPeriodS: 3.2,
});

export const pl13NumberStation = {
  modes: ['flight'],
  name: 'plants13',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._beaconId = null;
    this._cacheId = null;
    this._secondBeaconId = null;
  },

  _world(state) {
    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
    return world;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const sectorId = state.world && state.world.currentSectorId;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const world = this._world(state);

    if (sectorId === 'sector_orcus_shadow') {
      // The beacon itself, blinking off-lane.
      let beacon = this._beaconId != null && state.entities.get(this._beaconId);
      if ((!beacon || beacon.alive === false) && typeof this.helpers?.spawnEntity === 'function') {
        beacon = this.helpers.spawnEntity({
          type: 'prop', mass: 40, radius: 10, collides: false,
          pos: { ...PL13_TUNING.orcusBeaconPos }, vel: { x: 0, z: 0 },
          data: { pl13OrcusBeacon: true, scanLabel: 'UNLICENSED BEACON', nonHostile: true },
        });
        if (beacon && beacon.id != null) this._beaconId = beacon.id;
      }
      if (beacon && beacon.pos) {
        // The blink phase is pure simTime — presentation reads the same stamp.
        beacon.data.blinkOn = (now % PL13_TUNING.blinkPeriodS) < PL13_TUNING.blinkPeriodS * 0.4;
        const d = Math.hypot(player.pos.x - beacon.pos.x, player.pos.z - beacon.pos.z);
        if (d <= PL13_TUNING.beaconRangeWu && world.pl13PatternKnown !== true) {
          world.pl13PatternKnown = true;
          if (this.bus) {
            this.bus.emit(PL13_PATTERN_EVENT, {
              beaconId: beacon.id,
              cachePos: { x: PL13_SEDNA_CACHE_POS.x, z: PL13_SEDNA_CACHE_POS.z },
              sectorId: 'sector_sedna_dark',
              t: now,
            });
            this.bus.emit('toast', { text: 'Beacon blinks: -1340, 960 — Sedna.', kind: 'info', ttl: 4.0 });
          }
        }
      }
    } else {
      this._beaconId = null;
    }

    if (sectorId === 'sector_sedna_dark') {
      let cache = this._cacheId != null && state.entities.get(this._cacheId);
      if ((!cache || cache.alive === false) && world.pl13CacheClaimed !== true
        && typeof this.helpers?.spawnEntity === 'function') {
        cache = this.helpers.spawnEntity({
          type: 'debris', mass: 55, radius: 12, collides: true,
          pos: { x: PL13_SEDNA_CACHE_POS.x, z: PL13_SEDNA_CACHE_POS.z }, vel: { x: 0, z: 0 },
          data: {
            pl13SednaCache: true, scanLabel: 'COLD CACHE', tetherable: true,
            masslineTetherable: true, nonHostile: true,
          },
        });
        if (cache && cache.id != null) this._cacheId = cache.id;
      }
      // The second beacon — the one PL-155's fair trade harmonizes with.
      let second = this._secondBeaconId != null && state.entities.get(this._secondBeaconId);
      if ((!second || second.alive === false) && typeof this.helpers?.spawnEntity === 'function') {
        second = this.helpers.spawnEntity({
          type: 'prop', mass: 40, radius: 10, collides: false,
          pos: { x: PL13_SEDNA_CACHE_POS.x + 90, z: PL13_SEDNA_CACHE_POS.z - 70 }, vel: { x: 0, z: 0 },
          data: { pl13SednaSecondBeacon: true, scanLabel: 'FAINT BEACON', nonHostile: true },
        });
        if (second && second.id != null) this._secondBeaconId = second.id;
      }
      if (cache && cache.pos && world.pl13CacheClaimed !== true) {
        const d = Math.hypot(player.pos.x - cache.pos.x, player.pos.z - cache.pos.z);
        const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
          && Object.values(state.combat.attachments.byId).some((att) => att
            && String(att.targetId) === String(cache.id) && String(att.ownerId) === String(state.playerId));
        if (d <= PL13_TUNING.cacheRangeWu || latched) {
          world.pl13CacheClaimed = true;
          cache.alive = false;
          if (this.bus) {
            this.bus.emit('entity:retired', { id: cache.id, cause: 'plants:pl13:claimed', t: now });
            this.bus.emit('economy:grantCredits', {
              amount: PL13_TUNING.rewardCr, reason: 'pl13_sedna_cache', label: 'COLD CACHE',
            });
            this.bus.emit(PL13_CACHE_EVENT, { cacheId: cache.id, rewardCr: PL13_TUNING.rewardCr, t: now });
            this.bus.emit('toast', {
              text: 'Sedna cache opened — a second beacon blinks deeper out.', kind: 'good', ttl: 4.0,
            });
          }
        }
      }
    } else {
      this._cacheId = null;
      this._secondBeaconId = null;
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._beaconId = null;
    this._cacheId = null;
    this._secondBeaconId = null;
  },
};

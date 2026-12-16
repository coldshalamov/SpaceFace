// PL-95 Lost property — a box strapped to the roof of Benny's bus. Line it off at
// speed and it pops open: it is a hat. Your ship can wear it. (Pairs with PL-126.)

import { entityIndexLaneVersion, indexedTypeScan } from '../../world/livingWorldViews.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL95_HAT_EVENT = 'plants:pl95:hatClaimed';
const BUS_LANES = ['shipLike'];

export const PL95_TUNING = Object.freeze({
  plId: 'pl95',
  busRoutePos: Object.freeze(sectorLocalToGlobalForSector({ x: 640, z: 920 }, 'sector_tethys_junction')),
  busSector: 'sector_tethys_junction',
  activationRadiusWu: 560,
  speedNeededWuS: 45,
  busSpeedWuS: 52,
});

function isBus(e) {
  const data = e?.data;
  return !!(data && (data.benny === true || data.transitBus === true || data.pl18BennyBus === true));
}

export const pl95LostProperty = {
  modes: ['flight'],
  name: 'plants95',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._busId = null;
    this._boxId = null;
    this._claimed = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    const ratedPull = (p) => {
      // The live release record names the line's owner in sourceId, not ownerId.
      const ownerId = p && (p.sourceId != null ? p.sourceId : p.ownerId);
      if (!p || p.targetId !== this._boxId || ownerId !== (this.state && this.state.playerId)) return;
      this._claim();
    };
    on('tether:releaseRated', ratedPull);
    on('tether:whipImpact', (p) => {
      if (!p || p.targetId !== this._boxId) return;
      this._claim();
    });
  },

  _claim() {
    if (this._claimed) return;
    const state = this.state;
    if (!state) return;
    this._claimed = true;
    const box = this._boxId != null && state.entities && state.entities.get(this._boxId);
    if (box) {
      box.alive = false;
      box.data.hatRevealed = true;
    }
    const player = (state.player = state.player && typeof state.player === 'object' ? state.player : {});
    const cosmetics = (player.cosmetics = player.cosmetics && typeof player.cosmetics === 'object' ? player.cosmetics : {});
    cosmetics.busHat = true;
    player.wearingHat = true;
    if (this.bus) {
      this.bus.emit(PL95_HAT_EVENT, {});
      this.bus.emit('toast', { text: "Box pops open: it's a hat. Your ship wears it now.", kind: 'good', ttl: 4.2 });
    }
  },

  _findBus(state) {
    const found = this._busId != null ? state.entities.get(this._busId) : null;
    if (found && found === this._busEntity && found.alive !== false) return found;
    this._busId = null;
    this._busEntity = null;

    // Both authored buses are tagged in their ship spawn specs. The typed lane keeps
    // that order and bumps on same-tick appends. An unready index still reads the list.
    const ships = indexedTypeScan(state, 'ships');
    const version = entityIndexLaneVersion(state, BUS_LANES);
    const canRememberMiss = version !== -1 && ships === state.entityIndex?.ships;
    if (canRememberMiss && ships === this._busMissShips && version === this._busMissVersion) return null;
    this._busMissShips = null;
    let hasTaggedBus = false;
    for (const ship of ships) {
      if (!isBus(ship)) continue;
      hasTaggedBus = true;
      if (ship.alive === false || state.entities.get(ship.id) !== ship) continue;
      this._busId = ship.id;
      this._busEntity = ship;
      return ship;
    }
    // A stale/dead tagged row is not proof of absence until the lane retires it.
    if (canRememberMiss && !hasTaggedBus) {
      this._busMissShips = ships;
      this._busMissVersion = version;
    }
    return null;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if (this._claimed) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const T = PL95_TUNING;

    // Find Benny's bus — or lazy-spawn it on the Tethys route.
    let bus = this._findBus(state);
    if (!bus) {
      if ((state.world && state.world.currentSectorId) !== T.busSector) return;
      if (Math.hypot(player.pos.x - T.busRoutePos.x, player.pos.z - T.busRoutePos.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      bus = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 110, radius: 12,
        pos: { x: T.busRoutePos.x, z: T.busRoutePos.z },
        vel: { x: T.busSpeedWuS, z: 0 },
        data: { benny: true, pl95LazyBus: true, nonHostile: true, scanLabel: "BENNY'S BUS" },
      });
      if (!bus) return;
      this._busId = bus.id;
      this._busEntity = bus;
    }

    // The strapped box rides the roof while the bus is moving at speed.
    if (!this._boxId) {
      const busSpeed = bus.vel ? Math.hypot(bus.vel.x || 0, bus.vel.z || 0) : 0;
      if (busSpeed < 20) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      const box = this.helpers.spawnEntity({
        type: 'prop', mass: 14, radius: 5, collides: true,
        pos: { x: bus.pos.x, z: bus.pos.z - 8 }, vel: bus.vel ? { x: bus.vel.x, z: bus.vel.z } : { x: 0, z: 0 },
        data: { pl95RoofBox: true, tetherable: true, strapped: true, scanLabel: 'STRAPPED BOX' },
      });
      if (box && box.id != null) this._boxId = box.id;
      return;
    }

    const box = state.entities.get(this._boxId);
    if (!box || box.alive === false) return;
    // Still strapped: it rides with the bus.
    if (box.data && box.data.strapped === true && bus.pos && box.pos) {
      const busSpeed = bus.vel ? Math.hypot(bus.vel.x || 0, bus.vel.z || 0) : 0;
      if (busSpeed < 5) return;
      box.pos.x = bus.pos.x;
      box.pos.z = bus.pos.z - 8;
      if (box.vel && bus.vel) { box.vel.x = bus.vel.x; box.vel.z = bus.vel.z; }
    }

    // Latched off at speed: the player is moving fast and holds the box on the Line.
    const attachments = (state.combat && state.combat.attachments && state.combat.attachments.byId) || {};
    let latched = false;
    for (const key of Object.keys(attachments)) {
      const att = attachments[key];
      if (att && att.targetId === box.id && att.ownerId === state.playerId) { latched = true; break; }
    }
    if (!latched) return;
    if (box.data) box.data.strapped = false;
    const playerSpeed = player.vel ? Math.hypot(player.vel.x || 0, player.vel.z || 0) : 0;
    if (playerSpeed >= T.speedNeededWuS) this._claim();
  },

  destroy() {
    if (this._unsubs) for (const off of this._unsubs) { try { off(); } catch { /* already gone */ } }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._busId = null;
    this._busEntity = null;
    this._busMissShips = null;
    this._busMissVersion = -1;
    this._boxId = null;
    this._claimed = false;
  },
};

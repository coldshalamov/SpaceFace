// PL-18 The lost stop — out in Triton Wake there is a bus shelter. There is no bus route in
// Triton Wake. Wait at it long enough and Late Benny's bus pulls in anyway, because of course
// it does. Get aboard inside the window and the ride is straight to Helios Prime.
// Invariants: the wait is simulation seconds only; Benny's line is the authored one; the jump
// goes through the world system's own enterSector when it is reachable, with a sector:jumpRequest
// intent as the recorded fallback — never a direct state teleport hack.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL18_BENNY_EVENT = 'plants:pl18:bennyArrived';
export const PL18_DEPARTED_EVENT = 'plants:pl18:departedForHelios';
export const PL18_BOARD_EVENT = 'plants:pl18:board';

export const PL18_TUNING = Object.freeze({
  plId: 'pl18',
  shelterPos: Object.freeze(sectorLocalToGlobalForSector({ x: -820, z: 740 }, 'sector_triton_wake')),
  waitRangeWu: 180,
  waitMaxSpeedWuS: 18,
  waitRequiredS: 30,
  boardRangeWu: 110,
  boardWindowS: 25,
  destinationSectorId: 'sector_helios_prime',
});

export const pl18LostStop = {
  modes: ['flight'],
  name: 'plants18',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this.registry = ctx.registry || null;
    this._unsubs = [];
    this._shelterId = null;
    this._busId = null;
    this._waitS = 0;
    this._bennyArrivedAt = -Infinity;
    this._boarded = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on(PL18_BOARD_EVENT, () => this._tryBoard());
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const sectorId = state.world && state.world.currentSectorId;
    if (sectorId !== 'sector_triton_wake') {
      this._shelterId = null;
      this._busId = null;
      this._waitS = 0;
      return;
    }
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;

    // The shelter, floating where no route goes.
    let shelter = this._shelterId != null && state.entities.get(this._shelterId);
    if ((!shelter || shelter.alive === false) && typeof this.helpers?.spawnEntity === 'function') {
      shelter = this.helpers.spawnEntity({
        type: 'prop', mass: 90, radius: 14, collides: true,
        pos: { ...PL18_TUNING.shelterPos }, vel: { x: 0, z: 0 },
        data: { pl18BusShelter: true, scanLabel: 'BUS SHELTER', nonHostile: true },
      });
      if (shelter && shelter.id != null) this._shelterId = shelter.id;
    }
    if (!shelter || !shelter.pos) return;

    const playerSpeed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
    const nearShelter = Math.hypot(player.pos.x - shelter.pos.x, player.pos.z - shelter.pos.z)
      <= PL18_TUNING.waitRangeWu;

    // ── Benny's arrival: the 30 patient seconds. ──
    if (this._bennyArrivedAt === -Infinity && !this._boarded) {
      if (nearShelter && playerSpeed <= PL18_TUNING.waitMaxSpeedWuS) {
        this._waitS += dt;
      } else {
        this._waitS = 0;
      }
      if (this._waitS >= PL18_TUNING.waitRequiredS && typeof this.helpers?.spawnEntity === 'function') {
        const busEntity = this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 120, radius: 16,
          pos: { x: shelter.pos.x + 46, z: shelter.pos.z + 12 }, vel: { x: 0, z: 0 },
          data: {
            pl18BennyBus: true, benny: true, transitBus: true, nonHostile: true,
            scanLabel: "LATE BENNY'S BUS",
          },
        });
        if (busEntity && busEntity.id != null) {
          this._busId = busEntity.id;
          this._bennyArrivedAt = now;
          if (this.bus) {
            this.bus.emit(PL18_BENNY_EVENT, { busId: busEntity.id, shelterId: shelter.id, t: now });
            this.bus.emit('toast', { text: "This isn't on my route.", kind: 'info', ttl: 3.6 });
          }
        }
      }
      return;
    }

    // ── The boarding window. ──
    if (this._boarded) return;
    if (now - this._bennyArrivedAt > PL18_TUNING.boardWindowS) return;
    const busEntity = this._busId != null && state.entities.get(this._busId);
    if (!busEntity || busEntity.alive === false || !busEntity.pos) return;
    const nearBus = Math.hypot(player.pos.x - busEntity.pos.x, player.pos.z - busEntity.pos.z)
      <= PL18_TUNING.boardRangeWu;
    const slowEnough = playerSpeed <= PL18_TUNING.waitMaxSpeedWuS + 6;
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(busEntity.id) && String(att.ownerId) === String(state.playerId));
    if ((nearBus && slowEnough) || latched) this._tryBoard();
  },

  _tryBoard() {
    const s = this.state;
    if (!s || this._boarded) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    if (this._bennyArrivedAt === -Infinity) return;
    if (now - this._bennyArrivedAt > PL18_TUNING.boardWindowS) return;
    this._boarded = true;
    const destination = PL18_TUNING.destinationSectorId;
    if (this.bus) {
      this.bus.emit(PL18_DEPARTED_EVENT, {
        busId: this._busId, sectorId: destination, t: now,
      });
      this.bus.emit('toast', { text: 'Benny shrugs. The door closes. Helios Prime.', kind: 'good', ttl: 3.6 });
    }
    // The ride itself: the world system's own entry when reachable, otherwise the recorded
    // intent for whoever owns travel in this runtime. Never a bare state mutation.
    const world = this.registry && typeof this.registry.get === 'function' ? this.registry.get('world') : null;
    if (world && typeof world.enterSector === 'function') {
      try { world.enterSector(destination, { fromJump: true }); } catch (_) { /* travel owner busy */ }
    } else if (this.bus) {
      this.bus.emit('sector:jumpRequest', { sectorId: destination, reason: 'plants:pl18:benny' });
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._shelterId = null;
    this._busId = null;
    this._waitS = 0;
    this._bennyArrivedAt = -Infinity;
    this._boarded = false;
  },
};

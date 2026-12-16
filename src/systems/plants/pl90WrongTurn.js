// PL-90 Wrong turn — a very large hauler missed the lane and wedged itself diagonal
// across the gap. Shove its tail round or put the Line on it and the lane clears.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL90_CLEARED_EVENT = 'plants:pl90:cleared';

export const PL90_TUNING = Object.freeze({
  plId: 'pl90',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1180, z: -720 }, 'sector_ceres_belt')),
  sector: 'sector_ceres_belt',
  activationRadiusWu: 560,
  haulerMass: 420,
  tailSwingWu: 55,
  impactSpeedWuS: 10,
});

export const pl90WrongTurn = {
  modes: ['flight'],
  name: 'plants90',
  // update() opens with a pure guard on this same sector.
  sectors: Object.freeze([PL90_TUNING.sector]),

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._spawned = false;
    this._haulerId = null;
    this._cleared = false;
    this._tailHome = null;
    this._nudged = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => {
      const state = this.state;
      if (!state || this._cleared || this._haulerId == null || !p) return;
      const involvesHauler = p.aId === this._haulerId || p.bId === this._haulerId;
      const involvesPlayer = p.aId === state.playerId || p.bId === state.playerId;
      if (!involvesHauler || !involvesPlayer) return;
      if ((p.preSolveClosingSpeed || 0) < PL90_TUNING.impactSpeedWuS) return;
      this._nudged = true;
    });
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL90_TUNING.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL90_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const hauler = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: T.haulerMass, radius: 22, collides: true,
        pos: { x: T.anchor.x, z: T.anchor.z }, vel: { x: 0, z: 0 },
        rot: 0.8,
        data: { pl90WedgedHauler: true, nonHostile: true, tetherable: true, scanLabel: 'WEDGED HAULER', wedged: true },
      });
      if (hauler && hauler.id != null) {
        this._haulerId = hauler.id;
        // Tail sits opposite the nose, swung across the gap.
        this._tailHome = { x: hauler.pos.x - Math.cos(0.8) * 40, z: hauler.pos.z - Math.sin(0.8) * 40 };
      }
      return;
    }

    if (this._cleared) return;
    const hauler = this._haulerId != null && state.entities.get(this._haulerId);
    if (!hauler || hauler.alive === false || !hauler.pos) return;

    // The Line counts as a shove when it is the player's rope on the hull.
    const attachments = (state.combat && state.combat.attachments && state.combat.attachments.byId) || {};
    let playerLatched = false;
    for (const key of Object.keys(attachments)) {
      const att = attachments[key];
      if (att && att.targetId === hauler.id && att.ownerId === state.playerId) { playerLatched = true; break; }
    }
    if (playerLatched) {
      // A latched haul swings the tail: integrate a slow deterministic swing.
      hauler.rot = (hauler.rot || 0) - dt * 0.35;
      this._nudged = true;
    }
    if (!this._nudged) return;

    // Tail position from the hull's rotation; enough swing and the gap is clear.
    const rot = hauler.rot != null ? hauler.rot : 0.8;
    const tailX = hauler.pos.x - Math.cos(rot) * 40;
    const tailZ = hauler.pos.z - Math.sin(rot) * 40;
    const swung = this._tailHome ? Math.hypot(tailX - this._tailHome.x, tailZ - this._tailHome.z) : 0;
    const moved = this._tailHome ? Math.hypot(hauler.pos.x - T.anchor.x, hauler.pos.z - T.anchor.z) : 0;
    if (swung >= T.tailSwingWu || moved >= T.tailSwingWu) {
      this._cleared = true;
      hauler.data.wedged = false;
      if (this.bus) {
        this.bus.emit(PL90_CLEARED_EVENT, { t: now });
        this.bus.emit('economy:grantCredits', { amount: 700, reason: 'plants:pl90:cleared' });
        this.bus.emit('toast', { text: 'Hauler swings free of the gap — lane clears.', kind: 'good', ttl: 4 });
      }
    }
  },

  destroy() {
    if (this._unsubs) for (const off of this._unsubs) { try { off(); } catch { /* already gone */ } }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._haulerId = null;
    this._cleared = false;
    this._tailHome = null;
    this._nudged = false;
  },
};

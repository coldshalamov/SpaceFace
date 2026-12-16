// 13_JOBS_AND_HEISTS.md — Vesta, Heist: The Plate Straight from the Pour (Line Class V).
// A colossal warship plate, still glowing, fresh out of the Pour. A thin line burns and
// holds; a Class V line walks it out of the yard to Yusuf Tane's berth. "Don't read it. Fly it."
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits/heat, no job required.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const J13_WARSHIP_COMPLETED = 'jobs13:warshipPlate:completed';

export const J13_WARSHIP_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1460, z: -1180 }, 'sector_vesta_forge')),
  sector: 'sector_vesta_forge',
  activationRadiusWu: 640,
  clearWu: 360,
  requiredLineClass: 5,
  payoutCr: 9500,
});

function dist(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0));
}

function playerLineClass(state) {
  const lc = state.player && state.player.lineClass;
  return Number.isFinite(lc) ? lc : 1;
}

export const heistWarshipPourPlate = {
  modes: ['flight'],
  sectors: Object.freeze([J13_WARSHIP_TUNING.sector]),
  name: 'heistWarshipPourPlate',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._plateId = null;
    this._underClassWarned = false;
    this._alarmRaised = false;
    this._done = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const T = J13_WARSHIP_TUNING;
    if ((state.world && state.world.currentSectorId) !== T.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;

    if (!this._spawned) {
      if (state.world.warshipPlateFitted === true) return;
      if (dist(player.pos, T.anchor) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const plate = this.helpers.spawnEntity({
        type: 'prop', mass: 740, radius: 24,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { heistWarshipPlate: true, tetherable: true, nonHostile: true, scanLabel: 'WARSHIP POUR PLATE', glowing: true },
      });
      if (plate && plate.id != null) this._plateId = plate.id;
      return;
    }

    if (this._done) return;
    const plate = this._plateId != null && state.entities.get(this._plateId);
    if (!plate || plate.alive === false || !plate.pos) return;
    if (!plate.vel) plate.vel = { x: 0, z: 0 };

    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(plate.id) && String(att.ownerId) === String(state.playerId));
    if (!latched) {
      plate.vel.x *= (1 - 0.4 * dt);
      plate.vel.z *= (1 - 0.4 * dt);
      plate.pos.x += plate.vel.x * dt;
      plate.pos.z += plate.vel.z * dt;
      return;
    }

    if (playerLineClass(state) < T.requiredLineClass) {
      if (!this._underClassWarned) {
        this._underClassWarned = true;
        if (this.bus) {
          this.bus.emit('jobs13:warshipPlate:underClass', { lineClass: playerLineClass(state), t: now });
          this.bus.emit('toast', { text: 'Too much for this Line — it needs a Class V Line.', kind: 'warn', ttl: 3.6 });
        }
      }
      return;
    }

    // Class V: the plate comes out of the cradle, slow and burning.
    const dx = player.pos.x - plate.pos.x;
    const dz = player.pos.z - plate.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    plate.vel.x = (dx / d) * 22;
    plate.vel.z = (dz / d) * 22;
    plate.pos.x += plate.vel.x * dt;
    plate.pos.z += plate.vel.z * dt;

    if (!this._alarmRaised && dist(plate.pos, T.anchor) >= 60) {
      this._alarmRaised = true;
      if (this.bus) {
        this.bus.emit('heat:add', { delta: 2, reason: 'warship_plate_heist' });
        this.bus.emit('jobs13:warshipPlate:yardAlarm', { t: now });
        this.bus.emit('toast', { text: 'The yard alarm rings off the Pour — that plate is spoken for.', kind: 'warn', ttl: 4 });
      }
    }

    if (dist(plate.pos, T.anchor) >= T.clearWu) {
      this._done = true;
      state.world.warshipPlateFitted = true;
      if (this.bus) {
        this.bus.emit(J13_WARSHIP_COMPLETED, { t: now });
        this.bus.emit('economy:grantCredits', { amount: T.payoutCr, reason: 'jobs13_warship_plate', label: 'WARSHIP PLATE' });
        this.bus.emit('toast', { text: "Yusuf Tane: 'Don't read it. Fly it.'", kind: 'good', ttl: 4.4 });
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this.helpers = null;
    this._spawned = false;
    this._plateId = null;
    this._underClassWarned = false;
    this._alarmRaised = false;
    this._done = false;
  },
};

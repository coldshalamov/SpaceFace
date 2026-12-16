// 13_JOBS_AND_HEISTS.md — Ceres, Heist: The Door (Line Class IV).
// The sealed door at the back of the Ninth Mouth. A thin line strains and holds; a Class IV
// line slides it open on a Weight-thread cache that reads 12.4 heavier than its volume.
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits, no job required.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const J13_NINTH_COMPLETED = 'jobs13:ninthDoor:completed';

export const J13_NINTH_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1460, z: 1280 }, 'sector_ceres_belt')),
  sector: 'sector_ceres_belt',
  activationRadiusWu: 600,
  slideWu: 140,
  requiredLineClass: 4,
  payoutCr: 7500,
  relicCollectWu: 70,
  relicTowClearWu: 220,
});

function dist(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0));
}

function playerLineClass(state) {
  const lc = state.player && state.player.lineClass;
  return Number.isFinite(lc) ? lc : 1;
}

export const heistNinthMouthDoor = {
  modes: ['flight'],
  sectors: Object.freeze([J13_NINTH_TUNING.sector]),
  name: 'heistNinthMouthDoor',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._doorId = null;
    this._relicId = null;
    this._underClassWarned = false;
    this._opened = false;
    this._done = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const T = J13_NINTH_TUNING;
    if ((state.world && state.world.currentSectorId) !== T.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;

    if (!this._spawned) {
      if (state.world.ninthMouthDoorOpened === true) return;
      if (dist(player.pos, T.anchor) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const door = this.helpers.spawnEntity({
        type: 'prop', mass: 620, radius: 22,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { heistNinthDoor: true, tetherable: true, nonHostile: true, scanLabel: 'NINTH MOUTH DOOR', sealed: true },
      });
      if (door && door.id != null) this._doorId = door.id;
      return;
    }

    if (this._done) return;

    // Once open, the relic sits in the dark behind the door frame.
    if (this._opened) {
      const relic = this._relicId != null && state.entities.get(this._relicId);
      if (!relic || relic.alive === false || !relic.pos) return;
      if (!relic.vel) relic.vel = { x: 0, z: 0 };
      const relicLatched = state.combat && state.combat.attachments && state.combat.attachments.byId
        && Object.values(state.combat.attachments.byId).some((att) => att
          && String(att.targetId) === String(relic.id) && String(att.ownerId) === String(state.playerId));
      if (relicLatched) {
        const dx = player.pos.x - relic.pos.x;
        const dz = player.pos.z - relic.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        relic.vel.x = (dx / d) * 24;
        relic.vel.z = (dz / d) * 24;
      } else {
        relic.vel.x *= (1 - 0.4 * dt);
        relic.vel.z *= (1 - 0.4 * dt);
      }
      relic.pos.x += relic.vel.x * dt;
      relic.pos.z += relic.vel.z * dt;
      const recovered = dist(player.pos, relic.pos) <= T.relicCollectWu
        || dist(relic.pos, T.anchor) >= T.relicTowClearWu;
      if (recovered) {
        this._done = true;
        state.world.ninthMouthDoorOpened = true;
        if (this.bus) {
          this.bus.emit(J13_NINTH_COMPLETED, { t: now });
          this.bus.emit('economy:grantCredits', { amount: T.payoutCr, reason: 'jobs13_ninth_door', label: 'WEIGHT-THREAD RELIC' });
          this.bus.emit('toast', { text: 'Weight-thread relic recovered — scale reads 12.4 heavier than it looks.', kind: 'good', ttl: 4.4 });
        }
      }
      return;
    }

    const door = this._doorId != null && state.entities.get(this._doorId);
    if (!door || door.alive === false || !door.pos) return;
    if (!door.vel) door.vel = { x: 0, z: 0 };

    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(door.id) && String(att.ownerId) === String(state.playerId));
    if (!latched) return;

    if (playerLineClass(state) < T.requiredLineClass) {
      if (!this._underClassWarned) {
        this._underClassWarned = true;
        if (this.bus) {
          this.bus.emit('jobs13:ninthDoor:underClass', { lineClass: playerLineClass(state), t: now });
          this.bus.emit('toast', { text: 'Ninth Mouth door holds — needs a Class IV Line.', kind: 'warn', ttl: 3.6 });
        }
      }
      return;
    }

    // Class IV: the door slides on its track, grinding open.
    const dx = player.pos.x - door.pos.x;
    const dz = player.pos.z - door.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    door.vel.x = (dx / d) * 20;
    door.vel.z = (dz / d) * 20;
    door.pos.x += door.vel.x * dt;
    door.pos.z += door.vel.z * dt;

    if (!this._opened && dist(door.pos, T.anchor) >= T.slideWu) {
      this._opened = true;
      if (door.data) door.data.sealed = false;
      if (this.bus) {
        this.bus.emit('jobs13:ninthDoor:opened', { t: now });
        this.bus.emit('vfx:burst', { pos: { x: door.pos.x, z: door.pos.z }, kind: 'impact', source: 'ninth_door' });
        this.bus.emit('toast', { text: 'The Ninth Mouth door grinds open on its track.', kind: 'info', ttl: 3.4 });
      }
      if (typeof this.helpers?.spawnEntity === 'function') {
        const relic = this.helpers.spawnEntity({
          type: 'prop', mass: 90, radius: 9,
          pos: { x: T.anchor.x + 14, z: T.anchor.z + 10 }, vel: { x: 0, z: 0 },
          data: { heistHeavyCrate: true, tetherable: true, nonHostile: true, scanLabel: 'WEIGHT-THREAD RELIC' },
        });
        if (relic && relic.id != null) this._relicId = relic.id;
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this.helpers = null;
    this._spawned = false;
    this._doorId = null;
    this._relicId = null;
    this._underClassWarned = false;
    this._opened = false;
    this._done = false;
  },
};

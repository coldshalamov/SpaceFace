// 13_JOBS_AND_HEISTS.md — Tethys, Heist: The Whole String (Line Class III).
// A coupled mega-string of freight containers sits on the border track between Customs and
// the Pitborn. A thin line strains and holds; a Class III line hauls the whole string off
// the track, and every alarm in the junction rings at once. Clear the yard and Kessler
// reads the scale: "Twelve point four. Again. Interesting."
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits/heat,
// no job required.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const J13_STRING_COMPLETED = 'jobs13:wholeString:completed';

export const J13_STRING_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1180, z: 1140 }, 'sector_tethys_junction')),
  sector: 'sector_tethys_junction',
  activationRadiusWu: 640,
  trackBreakWu: 260,
  clearWu: 420,
  requiredLineClass: 3,
  payoutCr: 5500,
});

function dist(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0));
}

function playerLineClass(state) {
  const lc = state.player && state.player.lineClass;
  return Number.isFinite(lc) ? lc : 1;
}

export const heistWholeString = {
  modes: ['flight'],
  sectors: Object.freeze([J13_STRING_TUNING.sector]),
  name: 'heistWholeString',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._stringId = null;
    this._underClassWarned = false;
    this._pursuitRaised = false;
    this._done = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== J13_STRING_TUNING.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = J13_STRING_TUNING;

    if (!this._spawned) {
      if (state.world.wholeStringHeistDone === true) return;
      if (dist(player.pos, T.anchor) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const string = this.helpers.spawnEntity({
        type: 'prop', mass: 480, radius: 18,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { heistStringLead: true, tetherable: true, nonHostile: true, scanLabel: 'COUPLED FREIGHT STRING', trackLocked: true },
      });
      if (string && string.id != null) this._stringId = string.id;
      return;
    }

    if (this._done) return;
    const string = this._stringId != null && state.entities.get(this._stringId);
    if (!string || string.alive === false || !string.pos) return;
    if (!string.vel) string.vel = { x: 0, z: 0 };

    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(string.id) && String(att.ownerId) === String(state.playerId));
    if (!latched) {
      string.vel.x *= (1 - 0.4 * dt);
      string.vel.z *= (1 - 0.4 * dt);
      string.pos.x += string.vel.x * dt;
      string.pos.z += string.vel.z * dt;
      return;
    }

    const lineClass = playerLineClass(state);
    if (lineClass < T.requiredLineClass) {
      // The track lock holds. One dry strain warning per heist.
      if (!this._underClassWarned) {
        this._underClassWarned = true;
        if (this.bus) {
          this.bus.emit('jobs13:wholeString:underClass', { lineClass, t: now });
          this.bus.emit('toast', { text: 'Coupling holds — needs a Class III Line to pull the whole string.', kind: 'warn', ttl: 3.6 });
        }
      }
      return;
    }

    // Class III: the line takes the strain and the whole string comes off the track.
    const dx = player.pos.x - string.pos.x;
    const dz = player.pos.z - string.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    string.vel.x = (dx / d) * 24;
    string.vel.z = (dz / d) * 24;
    string.pos.x += string.vel.x * dt;
    string.pos.z += string.vel.z * dt;

    const offTrack = dist(string.pos, T.anchor);
    if (!this._pursuitRaised && offTrack >= T.trackBreakWu) {
      this._pursuitRaised = true;
      if (string.data) string.data.trackLocked = false;
      if (this.bus) {
        this.bus.emit('heat:add', { delta: 2, reason: 'whole_string_heist' });
        this.bus.emit('jobs13:wholeString:pursuit', { t: now });
        this.bus.emit('toast', { text: 'Customs and Pitborn both light up — the whole string is moving.', kind: 'warn', ttl: 4 });
      }
    }

    if (this._pursuitRaised && offTrack >= T.clearWu) {
      this._done = true;
      state.world.wholeStringHeistDone = true;
      if (this.bus) {
        this.bus.emit(J13_STRING_COMPLETED, { t: now });
        this.bus.emit('economy:grantCredits', { amount: T.payoutCr, reason: 'jobs13_whole_string', label: 'THE WHOLE STRING' });
        this.bus.emit('toast', { text: "Kessler: 'Twelve point four. Again. Interesting.'", kind: 'good', ttl: 4.4 });
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this.helpers = null;
    this._spawned = false;
    this._stringId = null;
    this._underClassWarned = false;
    this._pursuitRaised = false;
    this._done = false;
  },
};

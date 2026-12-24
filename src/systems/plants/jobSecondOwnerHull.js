// 13_JOBS_AND_HEISTS.md — Sker, Job: Second Owner, Same Hull.
// A half-stripped hull hangs on the Chop Line with two of its parts already in the bins.
// Buy the parts back off Tinker Zell and the pilot gets their hull whole — or snatch it off
// the Line and tow it out past the Door, and Boss Vane notices exactly whose weather it is.
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits, no job required.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { holdPlantOffer, shortOfCredits } from './plantOffer.js';

export const J13_OWNER_SETTLED = 'jobs13:secondOwner:settled';

export const J13_OWNER_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1340, z: 1220 }, 'sector_sker_haven')),
  sector: 'sector_sker_haven',
  activationRadiusWu: 580,
  gateExit: Object.freeze(sectorLocalToGlobalForSector({ x: 1020, z: 1220 }, 'sector_sker_haven')),
  snatchWu: 280,
  callRadiusWu: 180,
  buyCostCr: 900,
  boughtPayCr: 1400,
  snatchedPayCr: 1600,
});

function dist(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0));
}

export const jobSecondOwnerHull = {
  modes: ['flight'],
  sectors: Object.freeze([J13_OWNER_TUNING.sector]),
  name: 'jobSecondOwnerHull',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._hullId = null;
    this._done = false;
    this._unsubs = [];
    const on = (ev, fn) => {
      if (!this.bus || typeof this.bus.on !== 'function') return;
      this._unsubs.push(this.bus.on(ev, fn));
    };
    on('jobs13:secondOwner:buyParts', () => this._buyBack());
  },

  _buyBack() {
    const state = this.state;
    if (!state || this._done || !this._spawned) return;
    const T = J13_OWNER_TUNING;
    if (shortOfCredits(this, state, T.buyCostCr)) return;
    this._done = true;
    holdPlantOffer(this, 'secondOwner', false);
    state.world.skerPilotOwesYou = true;
    if (this.bus) {
      this.bus.emit('economy:chargeCredits', { amount: T.buyCostCr, reason: 'jobs13_zell_parts', label: "ZELL'S PARTS" });
      this.bus.emit(J13_OWNER_SETTLED, { method: 'bought_back', t: Number(state.simTime) || 0 });
      this.bus.emit('economy:grantCredits', { amount: T.boughtPayCr, reason: 'jobs13_second_owner', label: 'SECOND OWNER' });
      this.bus.emit('toast', { text: 'Parts bought back from Zell — pilot gets their hull whole.', kind: 'good', ttl: 4 });
    }
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const T = J13_OWNER_TUNING;
    if ((state.world && state.world.currentSectorId) !== T.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;

    if (!this._spawned) {
      if (state.world.skerPilotOwesYou === true || state.world.owesVaneFavor === true) return;
      if (dist(player.pos, T.anchor) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const hull = this.helpers.spawnEntity({
        type: 'prop', mass: 320, radius: 16,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { jobChopHull: true, tetherable: true, nonHostile: true, scanLabel: 'HALF-STRIPPED HULL' },
      });
      if (hull && hull.id != null) this._hullId = hull.id;
      for (let i = 0; i < 2; i += 1) {
        this.helpers.spawnEntity({
          type: 'prop', mass: 30, radius: 5,
          pos: { x: T.anchor.x + 40 + i * 30, z: T.anchor.z + 26 }, vel: { x: 0, z: 0 },
          data: { jobChopPart: true, nonHostile: true, scanLabel: 'BINNED PART' },
        });
      }
      return;
    }

    if (this._done) return;
    const hull = this._hullId != null && state.entities.get(this._hullId);
    if (!hull || hull.alive === false || !hull.pos) return;
    if (!hull.vel) hull.vel = { x: 0, z: 0 };

    holdPlantOffer(this, 'secondOwner', dist(player.pos, hull.pos) <= T.callRadiusWu, {
      sender: 'TINKER ZELL', headline: 'HALF A SHIP', detail: 'Its pilot wants the parts back.',
      choices: [{ id: 'buyParts', label: `BUY THE PARTS · ${T.buyCostCr} CR` }, { id: 'leave', label: 'LEAVE THEM', cancel: true }],
    });

    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(hull.id) && String(att.ownerId) === String(state.playerId));
    if (latched) {
      const dx = player.pos.x - hull.pos.x;
      const dz = player.pos.z - hull.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      hull.vel.x = (dx / d) * 24;
      hull.vel.z = (dz / d) * 24;
    } else {
      hull.vel.x *= (1 - 0.4 * dt);
      hull.vel.z *= (1 - 0.4 * dt);
    }
    hull.pos.x += hull.vel.x * dt;
    hull.pos.z += hull.vel.z * dt;

    // Snatched off the Line and towed out past the Door.
    if (dist(hull.pos, T.anchor) >= T.snatchWu) {
      this._done = true;
      holdPlantOffer(this, 'secondOwner', false);
      state.world.owesVaneFavor = true;
      if (this.bus) {
        this.bus.emit('jobs13:secondOwner:vaneNoticed', { t: now });
        this.bus.emit('toast', { text: "Vane: 'My gate. My weather.'", kind: 'warn', ttl: 4 });
        this.bus.emit(J13_OWNER_SETTLED, { method: 'snatched', t: now });
        this.bus.emit('economy:grantCredits', { amount: T.snatchedPayCr, reason: 'jobs13_second_owner', label: 'SECOND OWNER' });
      }
    }
  },

  destroy() {
    if (Array.isArray(this._unsubs)) {
      for (const off of this._unsubs) { try { if (typeof off === 'function') off(); } catch (_) {} }
    }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this.helpers = null;
    this._spawned = false;
    this._hullId = null;
    this._done = false;
  },
};

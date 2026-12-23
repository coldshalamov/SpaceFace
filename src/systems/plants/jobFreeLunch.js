// 13_JOBS_AND_HEISTS.md — Tethys, Job: Free Lunch.
// Big Ansel's shutter is down at noon and his supply crate rides third in a moving
// container string. Throw the siding switch (the Pitborn take their 300 fee) and pull the
// crate off the stopped string — or line it straight off the moving train for the bigger
// tip. Either way the shutter rolls up with your name chalked on the dish.
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits, no job required.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { holdPlantOffer, shortOfCredits } from './plantOffer.js';

export const J13_LUNCH_SERVED = 'jobs13:freeLunch:served';

export const J13_LUNCH_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -1260, z: 1080 }, 'sector_tethys_junction')),
  sector: 'sector_tethys_junction',
  activationRadiusWu: 580,
  shutter: Object.freeze(sectorLocalToGlobalForSector({ x: -1260, z: 1160 }, 'sector_tethys_junction')),
  sidingSwitch: Object.freeze(sectorLocalToGlobalForSector({ x: -1180, z: 1020 }, 'sector_tethys_junction')),
  shutterRadiusWu: 95,
  switchBumpRadiusWu: 42,
  switchCallRadiusWu: 160,
  sidingFeeCr: 300,
  sidingPayCr: 850,
  livePullPayCr: 1200,
  trainSpeedWuS: 34,
  pullFreeSeparationWu: 75,
});

function dist(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0));
}

export const jobFreeLunch = {
  modes: ['flight'],
  sectors: Object.freeze([J13_LUNCH_TUNING.sector]),
  name: 'jobFreeLunch',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._crateId = null;
    this._switchId = null;
    this._carIds = [];
    this._stopped = false;
    this._pulledFree = false;
    this._done = false;
    this._unsubs = [];
    const on = (ev, fn) => {
      if (!this.bus || typeof this.bus.on !== 'function') return;
      this._unsubs.push(this.bus.on(ev, fn));
    };
    on('jobs13:freeLunch:useSiding', () => this._useSiding());
    on('tether:releaseRated', (p) => {
      if (!this._done && this._crateId != null && p && String(p.targetId) === String(this._crateId)) {
        this._pulledFree = true;
      }
    });
  },

  _useSiding() {
    const state = this.state;
    if (!state || this._done || !this._spawned || this._stopped) return;
    if (shortOfCredits(this, state, J13_LUNCH_TUNING.sidingFeeCr)) return;
    this._stopped = true;
    if (this.bus) {
      this.bus.emit('economy:chargeCredits', { amount: J13_LUNCH_TUNING.sidingFeeCr, reason: 'jobs13_siding_fee', label: 'PITBORN SIDING' });
      this.bus.emit('jobs13:freeLunch:sidingThrown', { t: Number(state.simTime) || 0 });
      this.bus.emit('toast', { text: 'The siding switch throws — the string clanks to a stop. The Pitborn count their fee.', kind: 'info', ttl: 3.6 });
    }
  },

  _serve(state, method) {
    if (this._done) return;
    this._done = true;
    state.world.anselDishChalked = true;
    const pay = method === 'siding' ? J13_LUNCH_TUNING.sidingPayCr : J13_LUNCH_TUNING.livePullPayCr;
    if (this.bus) {
      this.bus.emit(J13_LUNCH_SERVED, { method, payCr: pay, t: Number(state.simTime) || 0 });
      this.bus.emit('economy:grantCredits', { amount: pay, reason: 'jobs13_free_lunch', label: "ANSEL'S LUNCH" });
      this.bus.emit('toast', { text: "Ansel's shutter rolls up — your name is chalked on the dish.", kind: 'good', ttl: 4 });
    }
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== J13_LUNCH_TUNING.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const T = J13_LUNCH_TUNING;

    if (!this._spawned) {
      if (state.world.anselDishChalked === true) return;
      if (dist(player.pos, T.anchor) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      // The moving string: two freight cars with Ansel's crate riding third behind them.
      for (let i = 0; i < 2; i += 1) {
        const car = this.helpers.spawnEntity({
          type: 'prop', mass: 200, radius: 11,
          pos: { x: T.anchor.x + 120 + i * 46, z: T.anchor.z }, vel: { x: T.trainSpeedWuS, z: 0 },
          data: { jobTrainCar: true, nonHostile: true, scanLabel: 'CONTAINER STRING' },
        });
        if (car && car.id != null) this._carIds.push(car.id);
      }
      const crate = this.helpers.spawnEntity({
        type: 'prop', mass: 60, radius: 8,
        pos: { x: T.anchor.x + 120 + 2 * 46, z: T.anchor.z }, vel: { x: T.trainSpeedWuS, z: 0 },
        data: { jobAnselCrate: true, tetherable: true, nonHostile: true, scanLabel: "ANSEL'S SUPPLY", ridingString: true },
      });
      if (crate && crate.id != null) this._crateId = crate.id;
      const siding = this.helpers.spawnEntity({
        type: 'prop', mass: 40, radius: 6,
        pos: { ...T.sidingSwitch }, vel: { x: 0, z: 0 },
        data: { jobSidingSwitch: true, nonHostile: true, scanLabel: 'SIDING SWITCH' },
      });
      if (siding && siding.id != null) this._switchId = siding.id;
      return;
    }

    if (this._done) return;
    const crate = this._crateId != null && state.entities.get(this._crateId);
    if (!crate || crate.alive === false || !crate.pos) return;
    if (!crate.vel) crate.vel = { x: 0, z: 0 };

    // The string rolls on until the siding switch stops it.
    const stringSpeed = this._stopped ? 0 : T.trainSpeedWuS;
    for (const id of this._carIds) {
      const car = state.entities.get(id);
      if (!car || car.alive === false || !car.pos || !car.vel) continue;
      car.vel.x = stringSpeed;
      car.pos.x += car.vel.x * dt;
      if (car.pos.x > T.anchor.x + 700) car.pos.x = T.anchor.x - 260;
    }

    // Bump the siding switch the physical way.
    if (!this._stopped) {
      const sw = this._switchId != null && state.entities.get(this._switchId);
      holdPlantOffer(this, 'freeLunch', !!(sw && sw.pos) && dist(player.pos, sw.pos) <= T.switchCallRadiusWu, {
        sender: 'PITBORN SIDING', headline: 'STOP THE STRING?', detail: "Ansel's crate rides third.",
        choices: [{ id: 'useSiding', label: `THROW THE SIDING · ${T.sidingFeeCr} CR` }, { id: 'leave', label: 'LET IT ROLL', cancel: true }],
      });
      if (sw && sw.pos && dist(player.pos, sw.pos) <= T.switchBumpRadiusWu) {
        const playerSpeed = Math.hypot(player.vel ? player.vel.x || 0 : 0, player.vel ? player.vel.z || 0 : 0);
        if (playerSpeed >= 8) this._useSiding();
      }
    } else holdPlantOffer(this, 'freeLunch', false);

    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(crate.id) && String(att.ownerId) === String(state.playerId));

    if (!this._pulledFree) {
      // While riding the string the crate moves with it; a hard latch-yank separates it.
      if (!latched || this._stopped) {
        if (!latched) {
          crate.vel.x = stringSpeed;
          crate.pos.x += crate.vel.x * dt;
          if (crate.pos.x > T.anchor.x + 700) crate.pos.x = T.anchor.x - 260;
        }
      }
      if (latched) {
        const dx = player.pos.x - crate.pos.x;
        const dz = player.pos.z - crate.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        crate.vel.x = (dx / d) * 30;
        crate.vel.z = (dz / d) * 30;
        crate.pos.x += crate.vel.x * dt;
        crate.pos.z += crate.vel.z * dt;
        // Separation from the string's line: yanked free of the moving train.
        const separation = Math.hypot(crate.pos.x - (T.anchor.x + 120 + 2 * 46), crate.pos.z - T.anchor.z);
        if (this._stopped || separation >= T.pullFreeSeparationWu || Math.abs(crate.pos.z - T.anchor.z) >= 40) {
          this._pulledFree = true;
          crate.data.ridingString = false;
        }
      }
    } else {
      // Free: friction and the player's tow.
      if (latched) {
        const dx = player.pos.x - crate.pos.x;
        const dz = player.pos.z - crate.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        crate.vel.x = (dx / d) * 30;
        crate.vel.z = (dz / d) * 30;
      } else {
        crate.vel.x *= (1 - 0.4 * dt);
        crate.vel.z *= (1 - 0.4 * dt);
      }
      crate.pos.x += crate.vel.x * dt;
      crate.pos.z += crate.vel.z * dt;
    }

    if (this._pulledFree && dist(crate.pos, T.shutter) <= T.shutterRadiusWu) {
      this._serve(state, this._stopped ? 'siding' : 'pulled_live');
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
    this._crateId = null;
    this._switchId = null;
    this._carIds = [];
    this._stopped = false;
    this._pulledFree = false;
    this._done = false;
  },
};

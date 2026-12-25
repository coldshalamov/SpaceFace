// 13_JOBS_AND_HEISTS.md — Helios, Job: Borrowed, According to You.
// Mr. Tolliver's tug Kind Regards is towing a family's cradle off the crescent, hailing
// "Nothing personal. It's itemised." Pay the 600 the family owes and Tolliver hands the
// cradle back clean — or cut his line, take the theft heat, catch the cradle and tow it
// home for the better money. Let it drift into the Tower lane and it's impounded.
// Standalone plant discipline: deterministic, lazy-spawned far off the 47-A corridor,
// single-writer credits/heat, no job required.

import { distXZDefaulted } from '../../core/math.js';
import { holdPlantOffer, shortOfCredits } from './plantOffer.js';

export const J13_BORROWED_SETTLED = 'jobs13:borrowed:settled';

export const J13_BORROWED_TUNING = Object.freeze({
  anchor: { x: 1620, z: 1420 },
  crescent: { x: 1380, z: 1420 },
  towerLane: { x: 1860, z: 1420 },
  sector: 'sector_helios_prime',
  activationRadiusWu: 540,
  crescentRadiusWu: 90,
  towerLaneRadiusWu: 130,
  debtCr: 600,
  catchPayCr: 900,
  towSpeedWuS: 24,
  cutSeparationWu: 120,
});

export const jobBorrowedAccordingToYou = {
  modes: ['flight'],
  sectors: Object.freeze([J13_BORROWED_TUNING.sector]),
  name: 'jobBorrowedAccordingToYou',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._tugId = null;
    this._cradleId = null;
    this._hailed = false;
    this._lineCut = false;
    this._done = false;
    this._unsubs = [];
    const on = (ev, fn) => {
      if (!this.bus || typeof this.bus.on !== 'function') return;
      this._unsubs.push(this.bus.on(ev, fn));
    };
    on('jobs13:borrowed:payDebt', () => this._payDebt());
    // Only a line on the cradle or its tug is this job's line; other ropes are the pilot's business.
    const theirs = (p) => p?.targetId == null || p.targetId === this._cradleId || p.targetId === this._tugId;
    on('tether:cut', (p) => { if (theirs(p)) this._onLineCut(); });
    on('tether:broken', (p) => { if (theirs(p)) this._onLineCut(); });
  },

  // The cradle itself, or nothing: a lost body's number can be handed to another.
  _cradle() {
    const body = this._cradleId != null && this.state?.entities?.get(this._cradleId);
    return body && body.alive !== false && body.pos && body.data?.jobCradle ? body : null;
  },

  _payDebt() {
    const state = this.state;
    if (!state || this._done || !this._spawned || this._lineCut) return;
    const cradle = this._cradle();
    if (!cradle) return;
    if (shortOfCredits(this, state, J13_BORROWED_TUNING.debtCr)) return;
    state.world.cradleReturned = true;
    state.world.tolliverRemembers = 'paid';
    this._done = true;
    holdPlantOffer(this, 'borrowed', false);
    if (this.bus) {
      this.bus.emit('economy:chargeCredits', { amount: J13_BORROWED_TUNING.debtCr, reason: 'jobs13_borrowed_debt', label: 'ITEMISED DEBT' });
      this.bus.emit(J13_BORROWED_SETTLED, { method: 'paid', t: Number(state.simTime) || 0 });
      this.bus.emit('toast', { text: 'Debt settled. Cradle back on the crescent.', kind: 'good', ttl: 4 });
    }
    cradle.pos.x = J13_BORROWED_TUNING.crescent.x;
    cradle.pos.z = J13_BORROWED_TUNING.crescent.z;
    if (cradle.vel) { cradle.vel.x = 0; cradle.vel.z = 0; }
  },

  _onLineCut() {
    const state = this.state;
    if (!state || this._done || !this._spawned || this._lineCut) return;
    this._lineCut = true;
    if (this.bus) {
      this.bus.emit('heat:add', { delta: 1, reason: 'line_cut_theft' });
      this.bus.emit('jobs13:borrowed:lineCut', { t: Number(state.simTime) || 0 });
    }
    const cradle = this._cradleId != null && state.entities.get(this._cradleId);
    if (cradle && cradle.data) cradle.data.towedByTolliver = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== J13_BORROWED_TUNING.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = J13_BORROWED_TUNING;

    if (!this._spawned) {
      if (state.world.cradleReturned === true) return;
      if (distXZDefaulted(player.pos, T.anchor) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const tug = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 160, radius: 11,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { jobKindRegards: true, nonHostile: true, scanLabel: 'KIND REGARDS' },
      });
      if (tug && tug.id != null) this._tugId = tug.id;
      const cradle = this.helpers.spawnEntity({
        type: 'prop', mass: 90, radius: 9,
        pos: { x: T.anchor.x - 40, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: { jobCradle: true, tetherable: true, nonHostile: true, scanLabel: 'FAMILY CRADLE', towedByTolliver: true },
      });
      if (cradle && cradle.id != null) this._cradleId = cradle.id;
      return;
    }

    if (this._done) return;
    const tug = this._tugId != null && state.entities.get(this._tugId);
    const cradle = this._cradle();
    if (!cradle) { holdPlantOffer(this, 'borrowed', false); return; }
    if (!cradle.vel) cradle.vel = { x: 0, z: 0 };

    // The exact hail, once, when the player first comes close enough to hear it.
    if (!this._hailed && distXZDefaulted(player.pos, cradle.pos) <= 320) {
      this._hailed = true;
      if (this.bus) {
        this.bus.emit('jobs13:borrowed:hailed', { t: now });
        this.bus.emit('toast', { text: "Tolliver: 'Nothing personal. It's itemised.'", kind: 'info', ttl: 4 });
      }
    }

    holdPlantOffer(this, 'borrowed', !this._lineCut && distXZDefaulted(player.pos, cradle.pos) <= 320, {
      sender: 'MR. TOLLIVER', headline: 'ITEMISED DEBT', detail: 'Pay the family’s balance and the cradle goes back.',
      choices: [{ id: 'payDebt', label: `PAY THE DEBT · ${T.debtCr} CR` }, { id: 'leave', label: 'LEAVE IT', cancel: true }],
    });

    if (!this._lineCut) {
      // Tolliver tows the cradle away from the crescent, toward the Tower lane.
      if (tug && tug.alive !== false && tug.pos) {
        const dx = T.towerLane.x - tug.pos.x;
        const dz = T.towerLane.z - tug.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        if (!tug.vel) tug.vel = { x: 0, z: 0 };
        tug.vel.x = (dx / d) * T.towSpeedWuS;
        tug.vel.z = (dz / d) * T.towSpeedWuS;
        tug.pos.x += tug.vel.x * dt;
        tug.pos.z += tug.vel.z * dt;
        cradle.pos.x = tug.pos.x - 40;
        cradle.pos.z = tug.pos.z;
        cradle.vel.x = tug.vel.x;
        cradle.vel.z = tug.vel.z;
        // A hard player bump that separates tug and cradle breaks the line the violent way.
        if (distXZDefaulted(player.pos, cradle.pos) <= 30) {
          const playerSpeed = Math.hypot(player.vel ? player.vel.x || 0 : 0, player.vel ? player.vel.z || 0 : 0);
          if (playerSpeed >= 42) this._onLineCut();
        }
      }
      // Untouched, the cradle rides into the Tower lane and is impounded.
      if (distXZDefaulted(cradle.pos, T.towerLane) <= T.towerLaneRadiusWu * 0.4) {
        this._done = true;
        holdPlantOffer(this, 'borrowed', false);
        if (this.bus) {
          this.bus.emit(J13_BORROWED_SETTLED, { method: 'impounded', t: now });
          this.bus.emit('toast', { text: 'The cradle crosses into the Tower lane. Impounded.', kind: 'warn', ttl: 4 });
        }
      }
      return;
    }

    // Line cut: the cradle drifts free. The player catches and tows it home.
    cradle.pos.x += cradle.vel.x * dt;
    cradle.pos.z += cradle.vel.z * dt;
    cradle.vel.x *= (1 - 0.3 * dt);
    cradle.vel.z *= (1 - 0.3 * dt);
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(cradle.id) && String(att.ownerId) === String(state.playerId));
    if (latched) {
      const dx = player.pos.x - cradle.pos.x;
      const dz = player.pos.z - cradle.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      cradle.vel.x = (dx / d) * 26;
      cradle.vel.z = (dz / d) * 26;
    }
    if (distXZDefaulted(cradle.pos, T.crescent) <= T.crescentRadiusWu) {
      this._done = true;
      state.world.cradleReturned = true;
      state.world.tolliverRemembers = 'cut';
      if (this.bus) {
        this.bus.emit('economy:grantCredits', { amount: T.catchPayCr, reason: 'jobs13_borrowed_caught', label: 'CRADLE HOME' });
        this.bus.emit(J13_BORROWED_SETTLED, { method: 'cut_and_caught', t: now });
        this.bus.emit('toast', { text: 'Cradle caught and home. Tolliver remembers pleasantly.', kind: 'good', ttl: 4 });
      }
      return;
    }
    // Too late: drifting into the Tower lane untouched impounds it anyway.
    if (!latched && distXZDefaulted(cradle.pos, T.towerLane) <= T.towerLaneRadiusWu * 0.4) {
      this._done = true;
      if (this.bus) {
        this.bus.emit(J13_BORROWED_SETTLED, { method: 'impounded', t: now });
        this.bus.emit('toast', { text: 'The cradle crosses into the Tower lane. Impounded.', kind: 'warn', ttl: 4 });
      }
    }
  },

  destroy() {
    holdPlantOffer(this, 'borrowed', false);
    if (Array.isArray(this._unsubs)) {
      for (const off of this._unsubs) { try { if (typeof off === 'function') off(); } catch (_) {} }
    }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this.helpers = null;
    this._spawned = false;
    this._tugId = null;
    this._cradleId = null;
    this._hailed = false;
    this._lineCut = false;
    this._done = false;
  },
};

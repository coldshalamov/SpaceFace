// 13_JOBS_AND_HEISTS.md — Tethys, Job: Wrong Address.
// Nurse Ilse Park's blue-banded crate sits on the far dock across three live Noon Train
// tracks from her clinic. Throw the switch paddle and the next string carries it across
// clean — or rope it across the live tracks yourself for the better pay and the risk of
// a train strike. "Blue band. Cold to the touch. That's mine."
// Standalone plant discipline: deterministic, lazy-spawned, single-writer credits, no job required.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { distXZDefaulted } from '../../core/math.js';

export const J13_WRONG_DELIVERED = 'jobs13:wrongAddress:delivered';

export const J13_WRONG_TUNING = Object.freeze({
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1240, z: -980 }, 'sector_tethys_junction')),
  sector: 'sector_tethys_junction',
  activationRadiusWu: 580,
  crateDock: Object.freeze(sectorLocalToGlobalForSector({ x: 1440, z: -980 }, 'sector_tethys_junction')),
  clinic: Object.freeze(sectorLocalToGlobalForSector({ x: 1020, z: -980 }, 'sector_tethys_junction')),
  paddle: Object.freeze(sectorLocalToGlobalForSector({ x: 1240, z: -860 }, 'sector_tethys_junction')),
  clinicRadiusWu: 95,
  paddleBumpRadiusWu: 42,
  switchedPayCr: 1000,
  hauledPayCr: 1150,
  trainTrackZ: [-920, -980, -1040].map((z) => sectorLocalToGlobalForSector({ x: 0, z }, 'sector_tethys_junction').z),
  trainSpeedWuS: 55,
  carryDurationS: 8,
});

export const jobWrongAddress = {
  modes: ['flight'],
  sectors: Object.freeze([J13_WRONG_TUNING.sector]),
  name: 'jobWrongAddress',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._crateId = null;
    this._paddleId = null;
    this._trainIds = [];
    this._hailed = false;
    this._switched = false;
    this._switchAt = null;
    this._damaged = false;
    this._done = false;
  },

  _clinicLight(state, light) {
    state.world.tethysClinicLight = light;
  },

  _deliver(state, method) {
    if (this._done) return;
    this._done = true;
    this._clinicLight(state, 'green');
    const pay = method === 'switched' ? J13_WRONG_TUNING.switchedPayCr : J13_WRONG_TUNING.hauledPayCr;
    if (this.bus) {
      this.bus.emit(J13_WRONG_DELIVERED, { method, payCr: pay, t: Number(state.simTime) || 0 });
      this.bus.emit('economy:grantCredits', { amount: pay, reason: 'jobs13_wrong_address', label: 'CLINIC CRATE' });
      this.bus.emit('toast', { text: 'Clinic light turns green — Ilse\'s crate arrived intact.', kind: 'good', ttl: 4 });
    }
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== J13_WRONG_TUNING.sector) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = J13_WRONG_TUNING;

    if (!this._spawned) {
      if (state.world.tethysClinicLight === 'green') return;
      if (distXZDefaulted(player.pos, T.anchor) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const crate = this.helpers.spawnEntity({
        type: 'prop', mass: 60, radius: 8,
        pos: { ...T.crateDock }, vel: { x: 0, z: 0 },
        data: { jobBlueCrate: true, tetherable: true, nonHostile: true, scanLabel: 'BLUE-BAND CRATE', fragile: true },
      });
      if (crate && crate.id != null) this._crateId = crate.id;
      const paddle = this.helpers.spawnEntity({
        type: 'prop', mass: 40, radius: 6,
        pos: { ...T.paddle }, vel: { x: 0, z: 0 },
        data: { jobSwitchPaddle: true, nonHostile: true, scanLabel: 'TRACK SWITCH' },
      });
      if (paddle && paddle.id != null) this._paddleId = paddle.id;
      // The Noon Train: three live strings crossing between dock and clinic, deterministic.
      for (let i = 0; i < 3; i += 1) {
        const car = this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 260, radius: 12,
          pos: { x: T.crateDock.x + 160 + i * 220, z: T.trainTrackZ[i] },
          vel: { x: -T.trainSpeedWuS, z: 0 },
          data: { jobNoonTrain: true, nonHostile: true, scanLabel: 'NOON TRAIN STRING' },
        });
        if (car && car.id != null) this._trainIds.push(car.id);
      }
      return;
    }

    if (this._done) return;
    const crate = this._crateId != null && state.entities.get(this._crateId);
    if (!crate || crate.alive === false || !crate.pos) return;
    if (!crate.vel) crate.vel = { x: 0, z: 0 };

    if (!this._hailed && distXZDefaulted(player.pos, crate.pos) <= 360) {
      this._hailed = true;
      if (this.bus) {
        this.bus.emit('jobs13:wrongAddress:hailed', { t: now });
        this.bus.emit('toast', { text: "Ilse Park: 'Blue band. Cold to the touch. That's mine.'", kind: 'info', ttl: 4 });
      }
    }

    // The strings run their tracks; each loops deterministically off the west end.
    for (let i = 0; i < this._trainIds.length; i += 1) {
      const car = state.entities.get(this._trainIds[i]);
      if (!car || car.alive === false || !car.pos || !car.vel) continue;
      car.pos.x += car.vel.x * dt;
      if (car.pos.x < T.clinic.x - 260) car.pos.x = T.crateDock.x + 420 + i * 120;
      // A train strike on the crate: hard contact while the crate is on the tracks.
      if (!this._damaged && distXZDefaulted(car.pos, crate.pos) <= car.radius + (crate.radius || 8) + 6) {
        this._damaged = true;
        this._clinicLight(state, 'amber');
        if (this.bus) {
          this.bus.emit('jobs13:wrongAddress:damaged', { t: now });
          this.bus.emit('presentation:vfxCue', { id: 'plants.wrongAddress.trainStrike', lane: 'plants',
            pos: { x: crate.pos.x, z: crate.pos.z }, color: '#ffb35c', particles: 10, lights: 1, magnitude: 2 });
          this.bus.emit('toast', { text: 'A train string strikes the crate — the clinic light burns amber.', kind: 'warn', ttl: 4 });
        }
      }
    }

    // Way 1: the switch paddle. A bump nudges it; the next string carries the crate across.
    if (!this._switched) {
      const paddle = this._paddleId != null && state.entities.get(this._paddleId);
      if (paddle && paddle.pos && distXZDefaulted(player.pos, paddle.pos) <= T.paddleBumpRadiusWu) {
        const playerSpeed = Math.hypot(player.vel ? player.vel.x || 0 : 0, player.vel ? player.vel.z || 0 : 0);
        if (playerSpeed >= 8) {
          this._switched = true;
          this._switchAt = now;
          if (this.bus) {
            this.bus.emit('jobs13:wrongAddress:switchThrown', { t: now });
            this.bus.emit('toast', { text: 'The track switch throws — the next string carries the blue crate.', kind: 'info', ttl: 3.4 });
          }
        }
      }
    } else {
      // The string carries the crate smoothly toward the clinic over carryDurationS.
      const elapsed = now - this._switchAt;
      const frac = Math.min(1, elapsed / T.carryDurationS);
      crate.pos.x = T.crateDock.x + (T.clinic.x - T.crateDock.x) * frac;
      crate.pos.z = T.crateDock.z + (T.clinic.z - T.crateDock.z) * frac;
      crate.vel.x = 0;
      crate.vel.z = 0;
      if (frac >= 1) {
        this._deliver(state, 'switched');
        return;
      }
    }

    // Way 2: rope it across the live tracks yourself.
    if (!this._switched) {
      const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
        && Object.values(state.combat.attachments.byId).some((att) => att
          && String(att.targetId) === String(crate.id) && String(att.ownerId) === String(state.playerId));
      if (latched) {
        const dx = player.pos.x - crate.pos.x;
        const dz = player.pos.z - crate.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        crate.vel.x = (dx / d) * 26;
        crate.vel.z = (dz / d) * 26;
        crate.pos.x += crate.vel.x * dt;
        crate.pos.z += crate.vel.z * dt;
      }
      if (distXZDefaulted(crate.pos, T.clinic) <= T.clinicRadiusWu) {
        if (!this._damaged) {
          if (this.bus) {
            this.bus.emit('toast', { text: "Points Dunmore: 'The instruction was valid.'", kind: 'info', ttl: 4 });
          }
          this._deliver(state, 'hauled');
        } else {
          // It arrived, but struck: amber light, no pay, no completion fanfare.
          this._done = true;
          if (this.bus) this.bus.emit('jobs13:wrongAddress:arrivedDamaged', { t: now });
        }
        return;
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this.helpers = null;
    this._spawned = false;
    this._crateId = null;
    this._paddleId = null;
    this._trainIds = [];
    this._hailed = false;
    this._switched = false;
    this._switchAt = null;
    this._damaged = false;
    this._done = false;
  },
};

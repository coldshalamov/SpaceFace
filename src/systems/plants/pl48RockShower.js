// PL-48 The rock shower — a directional sweep of gravel crossing the lane in Pallas, and one
// hauler big enough to hide behind. Ride its lee, or send the shower home.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL48_SHELTERED_EVENT = 'plants:pl48:sheltered';
export const PL48_SENT_BACK_EVENT = 'plants:pl48:sentBack';

export const PL48_TUNING = Object.freeze({
  plId: 'pl48',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: 1060, z: 740 }, 'sector_pallas_drift')),
  activationRadiusWu: 640,
  rockCount: 5,
  showerDir: { x: -1, z: 0 },
  showerSpeedWuS: 70,
  rockSpreadWu: 60,
  leeRangeWu: 130,
  rockMaxAge: 16,
});

export const pl48RockShower = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_pallas_drift']),
  name: 'plants48',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._haulerId = null;
    this._rockIds = [];
    this._sheltered = false;
    this._sentBack = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_pallas_drift') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL48_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const hauler = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 160, radius: 16,
        pos: { ...T.anchor }, vel: { x: 12, z: 0 },
        data: { pl48Hauler: true, nonHostile: true, scanLabel: 'HEAVY HAULER' },
      });
      if (hauler && hauler.id != null) this._haulerId = hauler.id;
      for (let i = 0; i < T.rockCount; i++) {
        const rock = this.helpers.spawnEntity({
          type: 'debris', mass: 60, radius: 9, collides: true,
          pos: {
            x: T.anchor.x + 400 + i * 40,
            z: T.anchor.z - T.rockSpreadWu + i * (T.rockSpreadWu / 2),
          },
          vel: { x: T.showerDir.x * T.showerSpeedWuS, z: T.showerDir.z * T.showerSpeedWuS },
          data: { pl48ShowerRock: true, tetherable: true, bornAt: now, scanLabel: 'SHOWER ROCK' },
        });
        if (rock && rock.id != null) this._rockIds.push(rock.id);
      }
      return;
    }

    const hauler = this._haulerId != null && state.entities.get(this._haulerId);
    // The shower sweeps through.
    for (const id of [...this._rockIds]) {
      const rock = state.entities.get(id);
      if (!rock || rock.alive === false) continue;
      if (!rock.pos || !rock.vel) continue;
      rock.pos.x += rock.vel.x * dt;
      rock.pos.z += rock.vel.z * dt;
      if (now - (Number(rock.data && rock.data.bornAt) || 0) > T.rockMaxAge) rock.alive = false;

      // Sent back upstream: player-thrown rock moving against the shower.
      if (!this._sentBack && rock.alive !== false) {
        const playerThrew = Number(rock.data.thrownByPlayerUntil) > now
          || (rock.data.lastThrowerId != null && String(rock.data.lastThrowerId) === String(state.playerId));
        const upstream = (rock.vel.x * T.showerDir.x + rock.vel.z * T.showerDir.z) < -30;
        if (playerThrew && upstream) {
          this._sentBack = true;
          if (this.bus) {
            this.bus.emit(PL48_SENT_BACK_EVENT, { rockId: rock.id, t: now });
            this.bus.emit('toast', { text: 'Sent the shower right back where it came from.', kind: 'good', ttl: 3.4 });
          }
        }
      }
    }

    // Sheltering in the lee: downstream of the hauler relative to the shower, close in.
    if (!this._sheltered && hauler && hauler.alive !== false && hauler.pos) {
      const dx = player.pos.x - hauler.pos.x;
      const dz = player.pos.z - hauler.pos.z;
      const dist = Math.hypot(dx, dz);
      // In the lee means on the side the shower is travelling toward: dir is (-1,0),
      // so lee is hauler.x + positive x.
      const inLee = dx > 0 && Math.abs(dz) <= 60 && dist <= T.leeRangeWu + 40;
      const showerPresent = this._rockIds.some((id) => {
        const r = state.entities.get(id);
        return r && r.alive !== false && r.pos && Math.abs(r.pos.x - hauler.pos.x) <= 260;
      });
      if (inLee && showerPresent) {
        this._sheltered = true;
        if (this.bus) {
          this.bus.emit(PL48_SHELTERED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'Hauler takes the gravel while you ride its lee.', kind: 'good', ttl: 3.4 });
        }
      }
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._haulerId = null;
    this._rockIds = [];
    this._sheltered = false;
    this._sentBack = false;
  },
};

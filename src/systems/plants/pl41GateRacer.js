// PL-41 The gate racer — first to the next beacon, ropes allowed. Win it, lose it, or win it
// for them on a technicality.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { keep, kept } from '../plantSupport.js';

export const PL41_CHALLENGED_EVENT = 'plants:pl41:challenged';
export const PL41_PLAYER_WON_EVENT = 'plants:pl41:playerWon';
export const PL41_RACER_WON_EVENT = 'plants:pl41:racerWon';
export const PL41_SLUNG_EVENT = 'plants:pl41:slungIntoBeacon';

export const PL41_TUNING = Object.freeze({
  plId: 'pl41',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -820, z: -720 }, 'sector_dione_lane')),
  activationRadiusWu: 600,
  challengeRangeWu: 300,
  legLengthWu: 700,
  racerSpeedWuS: 92,
  beaconRangeWu: 60,
  slungRangeWu: 110,
  rewardCr: 600,
});

export const pl41GateRacer = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_dione_lane']),
  name: 'plants41',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._racerId = null;
    this._racing = false;
    this._decided = false;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_dione_lane') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL41_TUNING;
    const beacon = { x: T.anchor.x + T.legLengthWu, z: T.anchor.z };

    if (!this._spawned) {
      if (kept(this)) return;
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const racer = this.helpers.spawnEntity({
        type: 'ship', team: 0, mass: 30, radius: 7,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl41Racer: true, nonHostile: true, scanLabel: 'EAGER RACER' },
      });
      if (racer && racer.id != null) this._racerId = racer.id;
      return;
    }

    const racer = this._racerId != null && state.entities.get(this._racerId);
    if (!racer || racer.alive === false || !racer.pos || !racer.vel) return;
    if (this._decided) return;

    if (!this._racing) {
      if (Math.hypot(player.pos.x - racer.pos.x, player.pos.z - racer.pos.z) <= T.challengeRangeWu) {
        this._racing = true;
        racer.vel.x = T.racerSpeedWuS;
        if (this.bus) {
          this.bus.emit(PL41_CHALLENGED_EVENT, { t: now });
          this.bus.emit('toast', { text: 'First to the next beacon. Ropes allowed.', kind: 'info', ttl: 3.2 });
        }
      }
      return;
    }

    racer.pos.x += racer.vel.x * dt;
    racer.pos.z += racer.vel.z * dt;

    // The technicality: slung into the beacon on the player's Line.
    const playerThrew = Number(racer.data.thrownByPlayerUntil) > now
      || (racer.data.lastThrowerId != null && String(racer.data.lastThrowerId) === String(state.playerId));
    if (playerThrew && Math.hypot(racer.pos.x - beacon.x, racer.pos.z - beacon.z) <= T.slungRangeWu) {
      this._decided = true;
      if (this.bus) {
        this.bus.emit(PL41_SLUNG_EVENT, { racerId: racer.id, t: now });
        this.bus.emit('toast', { text: 'Technically they hit the beacon first.', kind: 'info', ttl: 3.4 });
      }
      return;
    }

    const racerThere = Math.hypot(racer.pos.x - beacon.x, racer.pos.z - beacon.z) <= T.beaconRangeWu;
    const playerThere = Math.hypot(player.pos.x - beacon.x, player.pos.z - beacon.z) <= T.beaconRangeWu;
    if (playerThere && !racerThere) {
      this._decided = keep(this);
      if (this.bus) {
        this.bus.emit(PL41_PLAYER_WON_EVENT, { t: now });
        this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl41_race_won', label: 'BEACON RACE' });
      }
    } else if (racerThere && !playerThere) {
      this._decided = true;
      if (this.bus) this.bus.emit(PL41_RACER_WON_EVENT, { t: now });
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._racerId = null;
    this._racing = false;
    this._decided = false;
  },
};

// PL-88 A crowd — fight within sight of a town and hulls drift out to watch from a
// safe ring. Win and the dock lamps flash. Lose and they are already eyeing your wreck.

import * as lifecycle from '../plantLifecycle.js';
import { isHostileToPlayer } from '../scannerReadModel.js';
export const PL88_GATHERED_EVENT = 'plants:pl88:gathered';
export const PL88_WIN_EVENT = 'plants:pl88:crowdWin';
export const PL88_LOSE_EVENT = 'plants:pl88:crowdLose';

export const PL88_TUNING = Object.freeze({
  plId: 'pl88',
  replayGuardS: 20,
  townRangeWu: 900,
  ringMinWu: 320,
  ringMaxWu: 420,
  spectators: 3,
});

function isStation(e) {
  return !!(e && e.data && (e.data.station === true || e.data.townStation === true)) || (e && e.type === 'station');
}

export const pl88Crowd = {
  modes: ['flight'],
  name: 'plants88',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._gathered = false;
    this._spectatorIds = [];
    this._outcome = null;
    this._town = null;
    this._atTown = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const off = this.bus.on('player:death', () => {
      if (!this._gathered || this._outcome || !this._atTown) return;
      this._outcome = 'lose';
      if (this.bus) {
        this.bus.emit(PL88_LOSE_EVENT, {});
        this.bus.emit('toast', { text: 'The spectators are already eyeing your wreck.', kind: 'warn', ttl: 4 });
      }
    });
    if (typeof off === 'function') this._unsubs.push(off);
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    if (now < PL88_TUNING.replayGuardS) return; // 47-A replay guard
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const T = PL88_TUNING;
    const list = state.entityList || [];
    // Team 2 is the neutral side: haulers and workers near a town are not a fight.
    const fights = (e) => e.type === 'ship' && isHostileToPlayer(e, player.team ?? 0, state);

    if (!this._gathered) {
      // A hostile active near a station, with the player in the same sightline.
      let station = null;
      let hostile = null;
      for (const e of list) {
        if (!e || e.alive === false || !e.pos) continue;
        if (!station && isStation(e)) station = e;
        if (!hostile && fights(e)) hostile = e;
      }
      if (!station || !hostile) return;
      if (Math.hypot(hostile.pos.x - station.pos.x, hostile.pos.z - station.pos.z) > T.townRangeWu) return;
      if (Math.hypot(player.pos.x - station.pos.x, player.pos.z - station.pos.z) > T.townRangeWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._gathered = true;
      this._town = { x: station.pos.x, z: station.pos.z };
      this._atTown = true;
      this._spectatorIds = [];
      for (let i = 0; i < T.spectators; i++) {
        const ang = (i / T.spectators) * Math.PI * 2 + 0.7;
        const r = T.ringMinWu + ((T.ringMaxWu - T.ringMinWu) / T.spectators) * i;
        const spec = this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 40, radius: 8,
          pos: { x: hostile.pos.x + Math.cos(ang) * r, z: hostile.pos.z + Math.sin(ang) * r },
          vel: { x: 0, z: 0 },
          data: { pl88Spectator: true, nonHostile: true, scanLabel: 'SPECTATOR' },
        });
        if (spec && spec.id != null) this._spectatorIds.push(spec.id);
      }
      if (this.bus) this.bus.emit(PL88_GATHERED_EVENT, { count: this._spectatorIds.length, t: now });
      return;
    }

    if (this._outcome) return;
    // The crowd judges only what it can see: the pilot and the hostiles around this town.
    const inSight = (e) => Math.hypot(e.pos.x - this._town.x, e.pos.z - this._town.z) <= T.townRangeWu;
    this._atTown = inSight(player);
    if (!this._atTown) return;
    // Win check: every hostile near the fight is gone.
    let anyHostile = false;
    for (const e of list) {
      if (!e || e.alive === false || !e.pos) continue;
      if (fights(e) && inSight(e)) { anyHostile = true; break; }
    }
    if (!anyHostile) {
      this._outcome = 'win';
      if (this.bus) {
        this.bus.emit(PL88_WIN_EVENT, { t: now });
        for (const id of this._spectatorIds) {
          const fan = state.entities.get(id);
          if (!fan || fan.alive === false || !fan.pos) continue;
          this.bus.emit('presentation:vfxCue', { id: 'plants.pl88.dockLamp', lane: 'plants',
            pos: { x: fan.pos.x, z: fan.pos.z }, color: '#fff0a8', particles: 3, lights: 1, magnitude: 1 });
        }
        this.bus.emit('toast', { text: 'Spectators cheer — dock lamps flash.', kind: 'good', ttl: 4 });
      }
    }
  },

  destroy() {
    if (this._unsubs) for (const off of this._unsubs) { try { off(); } catch { /* already gone */ } }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._gathered = false;
    this._spectatorIds = [];
    this._outcome = null;
    this._town = null;
    this._atTown = false;
  },
};

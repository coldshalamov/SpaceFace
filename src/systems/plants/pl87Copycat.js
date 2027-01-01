// PL-87 Copycat — a kid in a skiff sees your slingshot kill and tries it. First they
// spin right out. Later, somewhere else, they try again — and land it. Applaud.

import * as lifecycle from '../plantLifecycle.js';
import { haulKillTag, playerThrowKind } from '../../combat/killCausality.js';
import { clearFarPoint, sendOff, stepLeaving, dropLeaving, chaseIntent } from '../plantSupport.js';
import { requestTrafficReaction } from '../trafficReactionLease.js';
import { holdPlantOffer } from './plantOffer.js';

export const PL87_TRIED_EVENT = 'plants:pl87:triedAndFailed';
export const PL87_LANDED_EVENT = 'plants:pl87:landedIt';
export const PL87_APPLAUD_EVENT = 'plants:pl87:applauded';

export const PL87_TUNING = Object.freeze({
  plId: 'pl87',
  replayGuardS: 20,
  retryAfterS: 120,
  applaudRangeWu: 350,
  kidOffsetWu: 220,
});

function steerKid(plant, kid, player) {
  const dx = player.pos.x - kid.pos.x;
  const dz = player.pos.z - kid.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  requestTrafficReaction(plant, kid, chaseIntent(kid, player.pos, player.vel), 2);
  return d;
}

function isThrownKill(state, payload) {
  if (!payload || payload.killerId !== state.playerId) return false;
  if (playerThrowKind(payload, state.playerId) != null) return true;
  if (haulKillTag(payload) != null) return true;
  if (payload.cause === 'massline_whip') return true;
  if (payload.thrownByPlayer === true || payload.cause === 'tether:whipImpact' || payload.throwAttribute === 'player') return true;
  return false;
}

export const pl87Copycat = {
  modes: ['flight'],
  name: 'plants87',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._kidId = null;
    this._phase = 'idle'; // idle -> watching -> waiting -> landed
    this._sawAt = -1;
    this._sawSector = null;
    this._applauded = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    const tryApplaud = () => {
      const state = this.state;
      if (!state || this._applauded || this._phase !== 'landed') return;
      const kid = this._kidId != null && state.entities && state.entities.get(this._kidId);
      const player = state.entities && state.entities.get(state.playerId);
      if (!kid || !player || !kid.pos || !player.pos) return;
      if (Math.hypot(kid.pos.x - player.pos.x, kid.pos.z - player.pos.z) > PL87_TUNING.applaudRangeWu) return;
      this._applauded = true;
      holdPlantOffer(this, 'copycat', false);
      if (this.bus) {
        this.bus.emit(PL87_APPLAUD_EVENT, {});
        this.bus.emit('toast', { text: 'You flash your lamps. Somewhere, a kid is flying ten feet taller.', kind: 'good', ttl: 4 });
      }
      sendOff(this, kid.id);
      this._kidId = null;
    };
    on('entity:killed', (p) => {
      const state = this.state;
      if (!state || this._phase !== 'idle') return;
      const now = Number.isFinite(state.simTime) ? state.simTime : 0;
      if (now < PL87_TUNING.replayGuardS) return; // 47-A replay guard
      if (state.run && state.run.kind === 'survival') return;
      if (!isThrownKill(state, p)) return;
      this._phase = 'watching';
      this._sawAt = now;
      this._sawSector = (state.world && state.world.currentSectorId) || 'unknown';
    });
    on('plants:pl08:applause', () => {
      const state = this.state;
      if (!state || this._phase !== 'idle') return;
      const now = Number.isFinite(state.simTime) ? state.simTime : 0;
      if (now < PL87_TUNING.replayGuardS) return;
      this._phase = 'watching';
      this._sawAt = now;
      this._sawSector = (state.world && state.world.currentSectorId) || 'unknown';
    });
    on('plants:pl87:applaud', tryApplaud);
    // The kid belongs to the run that saw the trick: another run's ids name other ships.
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    stepLeaving(this);
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const sector = (state.world && state.world.currentSectorId) || 'unknown';
    const T = PL87_TUNING;

    if (this._phase === 'watching') {
      // The kid comes from out of sight to watch. They try it on arrival — and spin out.
      let kid = this._kidId != null && state.entities.get(this._kidId);
      if ((!kid || kid.alive === false) && typeof this.helpers?.spawnEntity === 'function') {
        const pos = clearFarPoint(state, player.pos, player.rot || 0);
        if (!pos) return;
        kid = this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 20, radius: 5,
          pos,
          vel: { x: 0, z: 0 },
          data: { pl87CopycatKid: true, nonHostile: true, transitCritical: true, scanLabel: 'KID IN A SKIFF' },
        });
        if (kid && kid.id != null) this._kidId = kid.id;
      }
      if (!kid || kid.alive === false || !kid.pos) return;
      if (steerKid(this, kid, player) > T.applaudRangeWu) return;
      // The tiny fling goes wrong: spin out, rock sailing wide.
      kid.data.spinningOut = true;
      kid.rotVel = 4.5;
      const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
      world.pl87SawTrick = true;
      if (this.bus) {
        this.bus.emit(PL87_TRIED_EVENT, { sector, t: now });
        this.bus.emit('toast', { text: 'A kid in a skiff tries your slingshot — spins right out.', kind: 'info', ttl: 4 });
      }
      this._phase = 'waiting';
      return;
    }

    if (this._phase === 'waiting') {
      // Later: a different sector, or a good while on. They try again — and land it.
      const waitedLongEnough = now - this._sawAt >= T.retryAfterS;
      const newSector = sector !== this._sawSector;
      if (!waitedLongEnough && !newSector) return;
      let kid = this._kidId != null && state.entities.get(this._kidId);
      if ((!kid || kid.alive === false) && typeof this.helpers?.spawnEntity === 'function') {
        const pos = clearFarPoint(state, player.pos, player.rot || 0);
        if (!pos) return;
        kid = this.helpers.spawnEntity({
          type: 'ship', team: 0, mass: 20, radius: 5,
          pos,
          vel: { x: 0, z: 0 },
          data: { pl87CopycatKid: true, nonHostile: true, transitCritical: true, scanLabel: 'KID IN A SKIFF' },
        });
        if (kid && kid.id != null) this._kidId = kid.id;
      }
      if (!kid || kid.alive === false || !kid.pos) return;
      if (steerKid(this, kid, player) > T.applaudRangeWu) return;
      kid.data.spinningOut = false;
      kid.rotVel = 0;
      kid.data.landedSlingshot = true;
      if (this.bus) {
        this.bus.emit(PL87_LANDED_EVENT, { sector, t: now });
        this.bus.emit('toast', { text: 'That kid from earlier just landed a clean slingshot.', kind: 'good', ttl: 4 });
      }
      this._phase = 'landed';
      return;
    }

    // The kid is on the glass, waiting to see whether you saw.
    if (this._phase === 'landed') {
      const kid = this._kidId != null && state.entities.get(this._kidId);
      if (kid && kid.alive !== false && kid.pos) steerKid(this, kid, player);
      holdPlantOffer(this, 'copycat', !this._applauded && !!(kid && kid.pos)
        && Math.hypot(kid.pos.x - player.pos.x, kid.pos.z - player.pos.z) <= T.applaudRangeWu, {
        sender: 'KID IN A SKIFF', headline: 'DID YOU SEE THAT?',
        choices: [{ id: 'applaud', label: 'FLASH YOUR LAMPS' }, { id: 'leave', label: 'FLY ON', cancel: true }],
      });
    }
  },

  destroy() {
    dropLeaving(this);
    if (this._unsubs) for (const off of this._unsubs) { try { off(); } catch { /* already gone */ } }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._kidId = null;
    this._phase = 'idle';
    this._sawAt = -1;
    this._sawSector = null;
    this._applauded = false;
  },
};

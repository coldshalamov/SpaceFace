// PL-38 The tug of war — two Io pirates pulling opposite ends of one crate on a shared rope.
// Cut the rope and it floats free; throw a third rope on it and haul it clear and it is yours.

import * as lifecycle from '../plantLifecycle.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL38_ROPE_CUT_EVENT = 'plants:pl38:ropeCut';
export const PL38_THIRD_ROPE_EVENT = 'plants:pl38:thirdRope';

export const PL38_TUNING = Object.freeze({
  plId: 'pl38',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -920, z: -780 }, 'sector_io_reach')),
  activationRadiusWu: 620,
  pirateOffsetWu: 90,
  cutMinClosingWuS: 26,
  custodyDistanceWu: 200,
  rewardCr: 800,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL38_SECTOR = 'sector_io_reach';

export const pl38TugOfWar = {
  modes: ['flight'],
  sectors: Object.freeze([PL38_SECTOR]),
  name: 'plants38',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._spawned = false;
    this._crateId = null;
    this._pirateIds = [];
    this._ropeCut = false;
    this._thirdRopeLatchPos = null;
    this._rewarded = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    on('tether:cut', (p) => this._onCut(p));
    on('tether:broken', (p) => this._onCut(p));
    on('physics:impact', (p) => this._onImpact(p));
    // A new or loaded game recycles ids: the ones held here would name other bodies.
    const forget = () => {
      this._spawned = false;
      this._crateId = null;
      this._pirateIds = [];
      this._ropeCut = false;
      this._thirdRopeLatchPos = null;
    };
    for (const event of ['game:new', 'game:newGame', 'save:loaded']) on(event, forget);
    // Loading is not a way to be paid twice: only another game opens the payout again.
    for (const event of ['game:new', 'game:newGame']) on(event, () => { this._rewarded = false; });
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL38_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL38_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const crate = this.helpers.spawnEntity({
        type: 'debris', mass: 55, radius: 10, collides: true,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl38Crate: true, tetherable: true, scanLabel: 'CONTESTED CRATE' },
      });
      if (crate && crate.id != null) this._crateId = crate.id;
      for (let i = 0; i < 2; i++) {
        const pirate = this.helpers.spawnEntity({
          type: 'ship', team: 2, mass: 50, radius: 9,
          pos: { x: T.anchor.x + (i === 0 ? -T.pirateOffsetWu : T.pirateOffsetWu), z: T.anchor.z },
          vel: { x: i === 0 ? -8 : 8, z: 0 },
          data: { pl38Pirate: true, scanLabel: 'CRATE PIRATE' },
        });
        if (pirate && pirate.id != null) this._pirateIds.push(pirate.id);
      }
      return;
    }

    const crate = this._crateId != null && state.entities.get(this._crateId);
    // Ids are recycled: after a jump the held one can name any body.
    if (!crate || crate.alive === false || !crate.pos || !crate.data?.pl38Crate) return;

    // Deadlock: the crate barely moves while only the pirates pull. Once the player's third
    // rope is on it, the pull is real and the deadlock breaks.
    const playerHauling = crate.data.playerHauling === true || (state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(crate.id) && String(att.ownerId) === String(state.playerId)));
    if (!crate.vel) {
      // no velocity body, nothing to integrate
    } else if (playerHauling || this._ropeCut) {
      crate.pos.x += crate.vel.x * dt;
      crate.pos.z += crate.vel.z * dt;
    } else {
      crate.pos.x += crate.vel.x * dt * 0.2;
      crate.pos.z += crate.vel.z * dt * 0.2;
    }

    // A third rope on it: latch while the pirates pull, then haul it clear.
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(crate.id) && String(att.ownerId) === String(state.playerId));
    if (latched && !this._thirdRopeLatchPos) {
      this._thirdRopeLatchPos = { x: crate.pos.x, z: crate.pos.z };
      if (this.bus) this.bus.emit(PL38_THIRD_ROPE_EVENT, { crateId: crate.id, t: now });
    }
    if (!this._rewarded && this._thirdRopeLatchPos && (latched || crate.data.playerHauling === true)) {
      crate.data.playerHauling = true;
      // The player's latch drags the crate toward the player.
      if (crate.vel) {
        const dx = player.pos.x - crate.pos.x;
        const dz = player.pos.z - crate.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        crate.vel.x += (dx / d) * 160 * dt;
        crate.vel.z += (dz / d) * 160 * dt;
      }
      const hauled = Math.hypot(crate.pos.x - this._thirdRopeLatchPos.x, crate.pos.z - this._thirdRopeLatchPos.z);
      if (hauled >= T.custodyDistanceWu) {
        this._rewarded = true;
        if (this.bus) {
          this.bus.emit('economy:grantCredits', { amount: T.rewardCr, reason: 'pl38_third_rope', label: 'CONTESTED CRATE' });
          this.bus.emit('toast', { text: 'Third rope wins. The crate is yours.', kind: 'good', ttl: 3.2 });
        }
      }
    }
  },

  _cutRope(now) {
    const s = this.state;
    if (!s || this._ropeCut || this._crateId == null) return;
    const crate = s.entities && s.entities.get(this._crateId);
    if (!crate?.data?.pl38Crate) return;
    this._ropeCut = true;
    crate.data.ropeCut = true;
    if (this.bus) this.bus.emit(PL38_ROPE_CUT_EVENT, { crateId: this._crateId, t: now });
  },

  // A held id still means the scene's own body: empty (just destroyed), or stamped by this plant.
  _ours(id) {
    if (id !== this._crateId && !this._pirateIds.includes(id)) return false;
    const e = this.state?.entities?.get(id);
    return !e || !!(e.data?.pl38Crate || e.data?.pl38Pirate);
  },

  _onCut(p) {
    const s = this.state;
    if (!s || !p || this._ropeCut || this._crateId == null) return;
    if (!this._ours(p.targetId) && !this._ours(p.ownerId) && !this._ours(p.actorId)) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    this._cutRope(now);
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p || this._ropeCut || this._crateId == null) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId == null || bId == null) return;
    // A fast strike right between them parts the rope.
    const closing = Number(p.preSolveClosingSpeed) || 0; // core/physics.js emitPhysicsImpact
    if (closing < PL38_TUNING.cutMinClosingWuS) return;
    if (String(aId) !== String(s.playerId) && String(bId) !== String(s.playerId)) return;
    if (!this._ours(aId) && !this._ours(bId)) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    this._cutRope(now);
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._crateId = null;
    this._pirateIds = [];
    this._ropeCut = false;
    this._thirdRopeLatchPos = null;
    this._rewarded = false;
  },
};

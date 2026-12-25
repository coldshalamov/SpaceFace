// PL-40 The tail in the rock — a ship's tail wedged in a big Pallas rock, and it weighs twice
// what it should. Put the Line on it and pull.

import * as lifecycle from '../plantLifecycle.js';
import { storyFlags } from '../plantSupport.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL40_FREED_EVENT = 'plants:pl40:pulledFree';

export const PL40_TUNING = Object.freeze({
  plId: 'pl40',
  anchor: Object.freeze(sectorLocalToGlobalForSector({ x: -1040, z: 860 }, 'sector_pallas_drift')),
  activationRadiusWu: 620,
  freeSeparationWu: 85,
  rewardCr: 1100,
});

export const pl40TailInRock = {
  modes: ['flight'],
  sectors: Object.freeze(['sector_pallas_drift']),
  name: 'plants40',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._spawned = false;
    this._rockId = null;
    this._tailId = null;
    this._freed = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    // A new or loaded world has discarded the wedge, so its latches go with it. Whether
    // this pilot was already paid is read from the save (story.flags.plantsPl40Freed).
    const startOver = () => {
      this._spawned = false;
      this._rockId = null;
      this._tailId = null;
      this._freed = false;
    };
    on('game:new', startOver);
    on('game:newGame', startOver);
    on('save:loaded', startOver);
    on('tether:releaseRated', (p) => this._onYank(p));
    on('tether:whipImpact', (p) => this._onYank(p));
  },

  _flags: storyFlags,

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== 'sector_pallas_drift') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL40_TUNING;

    if (!this._spawned) {
      if (this._freed || state.story?.flags?.plantsPl40Freed) return;
      if (Math.hypot(player.pos.x - T.anchor.x, player.pos.z - T.anchor.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      const rock = this.helpers.spawnEntity({
        type: 'rock', mass: 900, radius: 30, collides: true,
        pos: { ...T.anchor }, vel: { x: 0, z: 0 },
        data: { pl40Rock: true, nonHostile: true, scanLabel: 'CRACKED ROCK' },
      });
      if (rock && rock.id != null) this._rockId = rock.id;
      const tail = this.helpers.spawnEntity({
        type: 'debris', mass: 140, radius: 11, collides: true,
        pos: { x: T.anchor.x + 26, z: T.anchor.z }, vel: { x: 0, z: 0 },
        data: {
          pl40Tail: true, tetherable: true, nonHostile: true,
          scanLabel: "SHIP'S TAIL — WEDGED", wedged: true,
        },
      });
      if (tail && tail.id != null) this._tailId = tail.id;
      return;
    }
    if (this._freed) return;

    const rock = this._rockId != null && state.entities.get(this._rockId);
    const tail = this._tailId != null && state.entities.get(this._tailId);
    // Entity ids are recycled, so each id counts only while it still names its own prop.
    if (!rock?.data?.pl40Rock || !tail?.data?.pl40Tail || tail.alive === false || !tail.pos) return;

    // Wedged fast until the Line does its work.
    if (tail.data.wedged === true && tail.vel) {
      tail.vel.x *= 0.8;
      tail.vel.z *= 0.8;
      tail.pos.x += tail.vel.x * dt;
      tail.pos.z += tail.vel.z * dt;
    } else if (tail.vel) {
      tail.pos.x += tail.vel.x * dt;
      tail.pos.z += tail.vel.z * dt;
    }

    // Hauled far enough from the rock face while latched: it pops.
    const latched = state.combat && state.combat.attachments && state.combat.attachments.byId
      && Object.values(state.combat.attachments.byId).some((att) => att
        && String(att.targetId) === String(tail.id) && String(att.ownerId) === String(state.playerId));
    const separation = Math.hypot(tail.pos.x - rock.pos.x, tail.pos.z - rock.pos.z);
    if ((latched || tail.data.wedged !== true) && separation >= T.freeSeparationWu) {
      this._free(tail, now);
    }
  },

  _onYank(p) {
    const s = this.state;
    if (!s || !p || this._freed || this._tailId == null) return;
    const targetId = p.targetId != null ? p.targetId : p.entityId;
    if (targetId !== this._tailId) return;
    const actorId = p.sourceId != null ? p.sourceId : p.ownerId;
    if (actorId != null && String(actorId) !== String(s.playerId)) return;
    const tail = s.entities && s.entities.get(this._tailId);
    if (!tail?.data?.pl40Tail) return;
    // The rated yank cracks it out of the wedge.
    if (tail.data) tail.data.wedged = false;
    if (tail.vel) { tail.vel.x += 60; }
  },

  _free(tail, now) {
    if (this._freed) return;
    this._freed = true;
    const flags = this._flags();
    if (flags) flags.plantsPl40Freed = true;
    if (tail.data) {
      tail.data.wedged = false;
      tail.data.scanLabel = "SHIP'S TAIL";
    }
    if (this.bus) {
      this.bus.emit(PL40_FREED_EVENT, { tailId: tail.id, t: now });
      this.bus.emit('economy:grantCredits', { amount: PL40_TUNING.rewardCr, reason: 'pl40_tail_salvage', label: 'HEAVY TAIL' });
      this.bus.emit('toast', { text: "Tail pulls free. Ship's log says it weighed twice what it should.", kind: 'good', ttl: 3.8 });
    }
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._rockId = null;
    this._tailId = null;
    this._freed = false;
  },
};

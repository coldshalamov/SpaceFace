// PL-14 Do Not Tilt — a pod seeded off the Tethys Junction lane, scan label DO NOT TILT, and it
// means it. Knock it even once and whatever is inside rattles forever. Carry it like an egg all
// the way to Phoebe Echo and a bell rings by itself. Carry it rattled and Phoebe opens dust.
// Invariants: the pod is one real physical body; it crosses sectors only while the player is
// actually hauling it (close aboard at the transition, like the Fridge); the reward pays once
// through economy:grantCredits.

import * as lifecycle from '../plantLifecycle.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL14_TILTED_EVENT = 'plants:pl14:tilted';
export const PL14_BELL_EVENT = 'plants:pl14:bellRang';
export const PL14_TILTED_DELIVERY_EVENT = 'plants:pl14:deliveredTilted';

export const PL14_TUNING = Object.freeze({
  plId: 'pl14',
  homeSectorId: 'sector_tethys_junction',
  homePos: Object.freeze(sectorLocalToGlobalForSector({ x: -940, z: 620 }, 'sector_tethys_junction')),
  knockMinClosingWuS: 28,
  haulRangeWu: 400,
  deliveryRangeWu: 360,
  rewardCr: 2200,
});

function isPod(entity) {
  return !!(entity && entity.data && entity.data.pl14DoNotTilt === true);
}

function isWorldBody(entity) {
  return !!(entity && entity.alive !== false && entity.collides !== false
    && entity.data && entity.data.pl14DoNotTilt !== true
    && !(entity.data.nonHostile && entity.type === 'prop')
    && Number(entity.mass) > 0);
}

export const pl14DoNotTilt = {
  modes: ['flight'],
  name: 'plants14',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._podId = null;
    this._lastSector = null;
    this._delivered = false;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    on('physics:impact', (p) => this._onImpact(p));
    // A new or loaded game recycles ids: the ones held here would name other bodies.
    const forget = () => {
      this._podId = null;
      this._lastSector = null;
      // A pod already delivered this game is not seeded again by loading: it pays once.
      this._seeded = this._delivered;
    };
    for (const event of ['game:new', 'game:newGame', 'save:loaded']) on(event, forget);
    for (const event of ['game:new', 'game:newGame']) {
      on(event, () => { this._delivered = false; this._seeded = false; });
    }
    on('tether:whipImpact', (p) => {
      const s = this.state;
      if (!s || !p) return;
      // The live whip record names the player's own whip in sourceId; either end can be the pod.
      if ((p.sourceId ?? p.ownerId) !== s.playerId) return;
      const targetId = p.targetId != null ? p.targetId : p.entityId;
      const target = targetId != null && s.entities ? s.entities.get(targetId) : null;
      const victim = p.victimId != null && s.entities ? s.entities.get(p.victimId) : null;
      const pod = isPod(target) ? target : isPod(victim) ? victim : null;
      if (pod) this._markKnock(pod, 'tether:whipImpact');
    });
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const sectorId = state.world && state.world.currentSectorId;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;

    const sectorChanged = sectorId !== this._lastSector;
    this._lastSector = sectorId;

    // Seeded once at home. Never re-seeded from nothing anywhere else — if it is gone, it is gone.
    let pod = this._podId != null ? state.entities.get(this._podId) : null;
    if ((!pod || pod.alive === false) && sectorId === PL14_TUNING.homeSectorId && !this._seeded) {
      if (typeof this.helpers?.spawnEntity === 'function') {
        pod = this.helpers.spawnEntity({
          type: 'debris', mass: 30, radius: 9, collides: true,
          pos: { ...PL14_TUNING.homePos }, vel: { x: 0, z: 0 },
          data: {
            pl14DoNotTilt: true, scanLabel: 'DO NOT TILT', tetherable: true,
            nonHostile: true, knockCount: 0,
          },
        });
        if (pod && pod.id != null) { this._podId = pod.id; this._seeded = true; }
      }
    }

    // The gate handoff: hauled close aboard, the pod crosses with the player.
    if (sectorChanged && pod && pod.alive !== false && pod.pos
      && Math.hypot(player.pos.x - pod.pos.x, player.pos.z - pod.pos.z) <= PL14_TUNING.haulRangeWu) {
      pod.pos.x = player.pos.x + 14;
      pod.pos.z = player.pos.z + 14;
      if (pod.vel) { pod.vel.x = player.vel ? player.vel.x || 0 : 0; pod.vel.z = player.vel ? player.vel.z || 0 : 0; }
    }

    // Delivery: Phoebe opens it. What it sounds like depends entirely on the carry.
    if (sectorId === 'sector_phoebe_echo' && pod && pod.alive !== false && pod.pos
      && !pod.data.delivered
      && Math.hypot(player.pos.x - pod.pos.x, player.pos.z - pod.pos.z) <= PL14_TUNING.deliveryRangeWu) {
      pod.data.delivered = true;
      this._delivered = true;
      const knocks = pod.data.knockCount | 0;
      if (knocks === 0) {
        if (this.bus) {
          this.bus.emit(PL14_BELL_EVENT, { podId: pod.id, t: now });
          this.bus.emit('audio:cue', {
            id: 'world.toll',
            position: { x: pod.pos.x, z: pod.pos.z },
            gain: 0.6,
          });
          this.bus.emit('economy:grantCredits', {
            amount: PL14_TUNING.rewardCr, reason: 'pl14_gentle_delivery', label: 'DO NOT TILT',
          });
          this.bus.emit('toast', { text: 'A bell rings by itself across Phoebe dock.', kind: 'good', ttl: 4.0 });
        }
      } else if (this.bus) {
        this.bus.emit(PL14_TILTED_DELIVERY_EVENT, { podId: pod.id, knocks, t: now });
        this.bus.emit('toast', { text: 'Phoebe opens the pod: glass chimes, mostly dust.', kind: 'info', ttl: 4.0 });
      }
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId == null || bId == null) return;
    const a = s.entities && s.entities.get(aId);
    const b = s.entities && s.entities.get(bId);
    const pod = isPod(a) ? a : isPod(b) ? b : null;
    const other = pod === a ? b : a;
    if (!pod) return;
    const closing = Number(p.preSolveClosingSpeed) || 0; // core/physics.js emitPhysicsImpact
    if (closing < PL14_TUNING.knockMinClosingWuS) return;
    // Soft station furniture and non-physical scenery never rattle it; real knocks do.
    if (other && !isWorldBody(other) && other !== s.entities.get(s.playerId)) return;
    this._markKnock(pod, 'physics:impact');
  },

  _markKnock(pod, source) {
    const s = this.state;
    const now = s && Number.isFinite(s.simTime) ? s.simTime : 0;
    pod.data.knockCount = (pod.data.knockCount | 0) + 1;
    if (this.bus && !pod.data.tilted) {
      pod.data.tilted = true;
      this.bus.emit(PL14_TILTED_EVENT, { podId: pod.id, knocks: pod.data.knockCount, source, t: now });
      this.bus.emit('audio:cue', {
        id: 'combat.impact.ceramic',
        position: pod.pos ? { x: pod.pos.x, z: pod.pos.z } : null,
        gain: 0.65,
      });
      this.bus.emit('toast', { text: 'Something inside the DO NOT TILT pod rattles loudly.', kind: 'warn', ttl: 3.2 });
    }
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    this._podId = null;
    this._lastSector = null;
    this._seeded = false;
  },
};

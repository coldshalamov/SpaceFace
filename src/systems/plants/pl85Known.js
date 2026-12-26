// PL-85 Known — marks mean something in the lane. Vane's mark and civilians give you
// room. A Venn lamp lit and Helios traffic slows to let you through.

import { queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { lanternWardDialogueFacts } from '../../data/lanternWardHail.js';
import { isHostileToPlayer } from '../scannerReadModel.js';

export const PL85_VANE_EVENT = 'plants:pl85:vaneRoom';
export const PL85_VENN_EVENT = 'plants:pl85:vennYield';

export const PL85_TUNING = Object.freeze({
  plId: 'pl85',
  vaneRangeWu: 220,
  vennRangeWu: 240,
  avoidImpulse: 60,
  yieldSpeedFactor: 0.5,
});

function hasMark(state, key, worldKey) {
  const marks = state.player && state.player.marks;
  if (marks && marks[key]) return true;
  return !!(state.world && state.world[worldKey]);
}

function hasVennLamp(state) {
  if (hasMark(state, 'vennLamp', 'vennLampLit')) return true;
  if (state.missions?.lanternWardReward?.status === 'settled') return true;
  const ward = state.npcJobs?.lanternWard;
  if (ward?.firstCompletionReceipt?.committed === true && ward.firstCompletionReceipt.playerHelped === true) {
    return true;
  }
  const facts = lanternWardDialogueFacts(state);
  return !!(facts && facts.installed === true && facts.playerHelped === true);
}

export const pl85Known = {
  modes: ['flight'],
  name: 'plants85',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._vaneSector = null;
    this._vennSector = null;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const sector = (state.world && state.world.currentSectorId) || 'unknown';
    const T = PL85_TUNING;
    const list = state.entityList || [];

    const vane = hasMark(state, 'vane', 'vaneMark');
    const venn = sector === 'sector_helios_prime' && hasVennLamp(state);
    if (!vane && !venn) return;

    let vaneTouched = false;
    let vennTouched = false;
    const playerTeam = player.team ?? 0;
    for (const e of list) {
      if (!e || e.alive === false || e.id === state.playerId || !e.pos) continue;
      if (e.type !== 'ship') continue;
      if (isHostileToPlayer(e, playerTeam, state)) continue;
      const dist = Math.hypot(player.pos.x - e.pos.x, player.pos.z - e.pos.z);
      if (vane && dist <= T.vaneRangeWu && !(e.data && e.data.pl85GaveRoom)) {
        if (e.data) e.data.pl85GaveRoom = true;
        // Sideways room, never toward the player — a gentle lateral step.
        const dx = e.pos.x - player.pos.x;
        const dz = e.pos.z - player.pos.z;
        const len = Math.hypot(dx, dz) || 1;
        queuePhysicsImpulse(e, {
          x: (-dz / len) * T.avoidImpulse, z: (dx / len) * T.avoidImpulse,
        }, { source: 'plants:pl85:vaneRoom' });
        vaneTouched = true;
      }
      if (venn && dist <= T.vennRangeWu && !(e.data && e.data.pl85Yielded)) {
        if (e.data) e.data.pl85Yielded = true;
        if (e.vel) {
          e.vel.x = (e.vel.x || 0) * T.yieldSpeedFactor;
          e.vel.z = (e.vel.z || 0) * T.yieldSpeedFactor;
        }
        vennTouched = true;
      }
    }
    if (vaneTouched && this._vaneSector !== sector) {
      this._vaneSector = sector;
      if (this.bus) this.bus.emit(PL85_VANE_EVENT, { sector, t: now });
    }
    if (vennTouched && this._vennSector !== sector) {
      this._vennSector = sector;
      if (this.bus) this.bus.emit(PL85_VENN_EVENT, { sector, t: now });
    }
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._vaneSector = null;
    this._vennSector = null;
  },
};

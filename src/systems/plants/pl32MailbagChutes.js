// PL-32 The mailbag chutes — Io couriers sling bags at the chute from further and further back.
// Take a bag and try. The chute keeps score, and it remembers your best.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { queryTypes } from '../../core/entityQuery.js';
import { plantOwnsBody } from '../plantEntityViews.js';

export const PL32_SCORED_EVENT = 'plants:pl32:scored';

export const PL32_TUNING = Object.freeze({
  plId: 'pl32',
  chutePos: Object.freeze(sectorLocalToGlobalForSector({ x: -580, z: 640 }, 'sector_io_reach')),
  activationRadiusWu: 620,
  chuteRadiusWu: 75,
  bagSpawnIntervalS: 8,
  maxLooseBags: 3,
});

function thrownByPlayer(data, playerId, now) {
  if (!data) return false;
  if (Number(data.thrownByPlayerUntil) > now) return true;
  if (data.lastThrowerId != null && String(data.lastThrowerId) === String(playerId)) return true;
  if (data.pl32playerThrew === true) return true;
  return false;
}

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL32_SECTOR = 'sector_io_reach';

export const pl32MailbagChutes = {
  modes: ['flight'],
  sectors: Object.freeze([PL32_SECTOR]),
  name: 'plants32',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._spawned = false;
    this._bagIds = [];
    this._nextBagAt = 0;
    this._scoredIds = new Set();
    this._bagScratch = [];
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL32_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL32_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.chutePos.x, player.pos.z - T.chutePos.z) > T.activationRadiusWu) return;
      this._spawned = true;
      this._nextBagAt = now;
    }

    // Couriers keep a few loose bags in circulation.
    if (now >= this._nextBagAt && typeof this.helpers?.spawnEntity === 'function') {
      this._bagIds = this._bagIds.filter((id) => {
        const b = state.entities.get(id);
        return b && b.alive !== false && b.data?.pl32Mailbag === true;
      });
      if (this._bagIds.length < T.maxLooseBags) {
        const bag = this.helpers.spawnEntity({
          type: 'debris', mass: 6, radius: 4, collides: true,
          pos: { x: T.chutePos.x - 120 - this._bagIds.length * 60, z: T.chutePos.z + 90 },
          vel: { x: 0, z: 0 },
          data: { pl32Mailbag: true, tetherable: true, nonHostile: true, scanLabel: 'MAILBAG' },
        });
        if (bag && bag.id != null) this._bagIds.push(bag.id);
      }
      this._nextBagAt = now + T.bagSpawnIntervalS;
    }

    // The chute scores any player-thrown bag that lands in it — by where it left your hand.
    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
    const bags = queryTypes(state, 'debris', this._bagScratch || (this._bagScratch = []), 'map');
    for (let i = 0; i < bags.length; i++) {
      const e = bags[i];
      if (!e || e.alive === false || !e.pos || !e.data || !plantOwnsBody(state, e)) continue;
      if (e.data.pl32Mailbag !== true) continue;
      if (this._scoredIds.has(e.id)) continue;
      if (Math.hypot(e.pos.x - T.chutePos.x, e.pos.z - T.chutePos.z) > T.chuteRadiusWu) continue;
      if (!thrownByPlayer(e.data, state.playerId, now)) continue;
      this._scoredIds.add(e.id);
      e.alive = false;
      const releasePos = e.data.pl32releasePos || null;
      const dist = releasePos
        ? Math.round(Math.hypot(releasePos.x - T.chutePos.x, releasePos.z - T.chutePos.z))
        : Math.round(Math.hypot(e.pos.x - T.chutePos.x, e.pos.z - T.chutePos.z) + (Number(e.data.pl32releaseDistWu) || 120));
      const best = Math.max(Number(world.pl32BestDistanceWu) || 0, dist);
      const isBest = dist >= (Number(world.pl32BestDistanceWu) || 0);
      world.pl32BestDistanceWu = best;
      if (this.bus) {
        this.bus.emit('entity:retired', { id: e.id, cause: 'plants:pl32:scored', t: now });
        this.bus.emit(PL32_SCORED_EVENT, { bagId: e.id, distanceWu: dist, bestWu: best, personalBest: isBest, t: now });
        this.bus.emit('toast', { text: `Mailbag in — ${dist} m. Chute best: ${best} m.`, kind: 'good', ttl: 3.4 });
      }
    }
    bags.length = 0;
  },

  destroy() {
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._bagIds = [];
    if (this._scoredIds) this._scoredIds.clear();
  },
};

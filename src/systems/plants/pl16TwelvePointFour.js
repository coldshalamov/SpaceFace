// PL-16 12.4 — scratched into a bulkhead in every one of the five towns, the same number.
// Nobody talks about it. Find all five and Kessler tells you what it was, once.
// Invariants: plaques are real physical props well off every lane (the Helios one sits at
// (-1650, -1450), far outside the 47-A replay corridor); the found-ledger is a bounded plain
// object keyed by sector; Kessler speaks once, ever.

import * as lifecycle from '../plantLifecycle.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL16_FOUND_EVENT = 'plants:pl16:markFound';
export const PL16_KESSLER_EVENT = 'plants:pl16:kesslerLine';

export const PL16_MARKS = Object.freeze({
  sector_helios_prime: Object.freeze(sectorLocalToGlobalForSector({ x: -1650, z: -1450 }, 'sector_helios_prime')),
  sector_tethys_junction: Object.freeze(sectorLocalToGlobalForSector({ x: 1480, z: 1120 }, 'sector_tethys_junction')),
  sector_ceres_belt: Object.freeze(sectorLocalToGlobalForSector({ x: -1520, z: 1340 }, 'sector_ceres_belt')),
  sector_vesta_forge: Object.freeze(sectorLocalToGlobalForSector({ x: 1560, z: -1280 }, 'sector_vesta_forge')),
  sector_sker_haven: Object.freeze(sectorLocalToGlobalForSector({ x: -1380, z: -1520 }, 'sector_sker_haven')),
});

export const PL16_TUNING = Object.freeze({
  plId: 'pl16',
  findRangeWu: 180,
  total: 5,
});

export const pl16TwelvePointFour = {
  modes: ['flight'],
  name: 'plants16',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._markIds = new Map(); // sectorId -> entityId (session-only)
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    on('dock:docked', () => this._maybeKessler());
  },

  _world(state) {
    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
    if (!world.pl16Found || typeof world.pl16Found !== 'object') world.pl16Found = {};
    return world;
  },

  _foundCount(world) {
    return Object.keys(world.pl16Found).length;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const sectorId = state.world && state.world.currentSectorId;
    const pos = PL16_MARKS[sectorId];
    if (!pos) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const world = this._world(state);
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;

    // The plaque in this town.
    let mark = this._markIds.get(sectorId) != null ? state.entities.get(this._markIds.get(sectorId)) : null;
    // The mark goes when its sector does, and its id is then handed to something else.
    if (mark && (mark.data?.pl16Mark !== true || mark.homeSectorId !== sectorId)) mark = null;
    if (!mark || mark.alive === false) {
      mark = (state.entityList || []).find((e) => e?.alive !== false && e.data?.pl16Mark === true
        && e.pos && Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z) < 2) || null;
      if (mark && mark.id != null) this._markIds.set(sectorId, mark.id);
    }
    if ((!mark || mark.alive === false) && typeof this.helpers?.spawnEntity === 'function') {
      mark = this.helpers.spawnEntity({
        type: 'prop', mass: 0, radius: 6, collides: false, physicsBody: false, homeSectorId: sectorId,
        pos: { x: pos.x, z: pos.z }, vel: { x: 0, z: 0 },
        data: {
          pl16Mark: true, scanLabel: world.pl16KesslerTold === true ? '12.4' : '12.4',
          nonHostile: true,
        },
      });
      if (mark && mark.id != null) this._markIds.set(sectorId, mark.id);
    }
    if (!mark || !mark.pos) return;
    if (world.pl16Found[sectorId] === true) return;
    const d = Math.hypot(player.pos.x - mark.pos.x, player.pos.z - mark.pos.z);
    if (d > PL16_TUNING.findRangeWu) return;
    world.pl16Found[sectorId] = true;
    const count = this._foundCount(world);
    if (this.bus) {
      this.bus.emit(PL16_FOUND_EVENT, { sectorId, count, total: PL16_TUNING.total, t: now });
      this.bus.emit('toast', {
        text: `Scratched into the bulkhead: 12.4 (${count}/${PL16_TUNING.total}).`, kind: 'info', ttl: 3.4,
      });
    }
    // All five — if the pilot is already docked, Kessler does not wait for the next berth.
    if (count >= PL16_TUNING.total) this._maybeKessler();
  },

  _maybeKessler() {
    const s = this.state;
    if (!s || !this.bus) return;
    const world = this._world(s);
    if (world.pl16KesslerTold === true) return;
    if (this._foundCount(world) < PL16_TUNING.total) return;
    world.pl16KesslerTold = true;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    this.bus.emit(PL16_KESSLER_EVENT, { t: now });
    this.bus.emit('toast', {
      text: "Kessler: '12.4 was the keel draft before they raised the line.'", kind: 'info', ttl: 5.0,
    });
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    if (this._markIds) this._markIds.clear();
  },
};

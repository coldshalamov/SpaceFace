// PL-27 The rejected plates — a pile of tetherable rejects on the Vesta apron. Feed one to the
// furnace and the next pour runs bigger. Physical, countable, honest.

import * as lifecycle from '../plantLifecycle.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL27_MELTED_EVENT = 'plants:pl27:plateMelted';

export const PL27_TUNING = Object.freeze({
  plId: 'pl27',
  pilePos: Object.freeze(sectorLocalToGlobalForSector({ x: 540, z: 620 }, 'sector_vesta_forge')),
  furnacePos: Object.freeze(sectorLocalToGlobalForSector({ x: 760, z: 620 }, 'sector_vesta_forge')),
  furnaceRadiusWu: 110,
  activationRadiusWu: 620,
  plateCount: 3,
});

// The one sector this scene plays in: update()'s opening guard and the runtime's sector
// activation list both read it.
const PL27_SECTOR = 'sector_vesta_forge';

export const pl27RejectedPlates = {
  modes: ['flight'],
  sectors: Object.freeze([PL27_SECTOR]),
  name: 'plants27',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._spawned = false;
    this._plateIds = [];
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    // A new or loaded game recycles ids: the pile is stacked again, the old numbers forgotten.
    const restack = () => { this._spawned = false; this._plateIds = []; };
    for (const event of ['game:new', 'game:newGame', 'save:loaded']) on(event, restack);
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    if ((state.world && state.world.currentSectorId) !== PL27_SECTOR) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const T = PL27_TUNING;

    if (!this._spawned) {
      if (Math.hypot(player.pos.x - T.pilePos.x, player.pos.z - T.pilePos.z) > T.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      for (let i = 0; i < T.plateCount; i++) {
        const plate = this.helpers.spawnEntity({
          type: 'debris', mass: 40, radius: 9, collides: true,
          pos: { x: T.pilePos.x + (i % 2) * 20, z: T.pilePos.z + i * 16 },
          vel: { x: 0, z: 0 },
          data: { pl27Plate: true, scanLabel: 'REJECTED PLATE', tetherable: true, nonHostile: true },
        });
        if (plate && plate.id != null) this._plateIds.push(plate.id);
      }
      return;
    }

    // Any plate into the furnace mouth: flare, bonus, gone.
    for (const id of [...this._plateIds]) {
      const plate = state.entities.get(id);
      // The stamp too: a body id can come round again after a sector jump.
      if (!plate || plate.alive === false || !plate.pos || !plate.data?.pl27Plate) continue;
      if (Math.hypot(plate.pos.x - T.furnacePos.x, plate.pos.z - T.furnacePos.z) <= T.furnaceRadiusWu) {
        plate.alive = false;
        this._plateIds.splice(this._plateIds.indexOf(id), 1);
        const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
        world.pl27NextPourBonus = (Number(world.pl27NextPourBonus) || 0) + 1;
        if (this.bus) {
          this.bus.emit('entity:retired', { id, cause: 'plants:pl27:melted', t: now });
          this.bus.emit(PL27_MELTED_EVENT, { plateId: id, pourBonus: world.pl27NextPourBonus, t: now });
          this.bus.emit('presentation:vfxCue', {
            id: 'plants.pl27.furnaceFlare',
            lane: 'plants',
            pos: { x: T.furnacePos.x, z: T.furnacePos.z },
            particles: 16,
            lights: 1,
            magnitude: 1.5,
          });
          this.bus.emit('toast', { text: 'Plate hits the furnace — the next pour runs bigger.', kind: 'good', ttl: 3.4 });
        }
      }
    }
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    this._spawned = false;
    this._plateIds = [];
  },
};

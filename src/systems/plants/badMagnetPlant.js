// PL-137 Bad magnet — "A Magnet drop pulls every piece of Scrap on the floor to you — plus the
// nearest live barrel. Kiln: *'Tidy. Careful.'*" — Bank it all; or steer, quickly.
//
// The scrap vacuum itself is already owned: the swarm magnet drop opens mining's pull window
// (state.swarmDropMagnetUntil, written by swarmDrops). This plant adds the row's third fact:
// the pull also catches the nearest live barrel — one of the red barrels pl66RedBarrels sets out
// each round (pl65LooseContainer spills the same kind), marked data.volatileBarrel. With none on
// the floor the row stays silent. The barrel's velocity belongs to its owner, so this is a
// receipt + lamp stamp (once per drop collected), never a motion write.
//
// Invariants:
// - Deterministic: state.simTime only; no Math.random/Date.now.
// - Observes via bus events + polling; zero edits to swarm files; never writes state.run.
// - One pull receipt per magnet drop collected; bounded Maps (memoryCap).

import * as encounter from '../plantSupport.js';
import { finite } from '../plantSupport.js';
import { liveSwarmRunInProgress } from '../../core/runState.js';
import { plantMapOrder } from '../plantEntityViews.js';

export const PLANTS_BAD_MAGNET_EVENT = 'plants:badMagnet';

export const BAD_MAGNET_TUNING = Object.freeze({
  plId: 'pl137',
  magnetDropId: 'magnet',       // src/data/swarmDrops.js SWARM_DROP rows
  barrelRangeWu: 1200,          // "nearest live barrel" search radius around the player
  pullReceiptTtlS: 4,
  memoryCap: 16,                // handled drop ids
});

export const BAD_MAGNET_KILN_LINE = 'Tidy. Careful.';

/** Pure: does this entity read as a live floor barrel? (Red barrels are the hazard owner's body.) */
export function isLiveBarrel(entity) {
  return !!entity && entity.alive !== false && !!entity.pos && entity.data?.volatileBarrel === true;
}

/** Pure: nearest live barrel to a position within range. */
export function nearestBarrel(candidates, pos, rangeWu = BAD_MAGNET_TUNING.barrelRangeWu) {
  if (!pos || !Array.isArray(candidates)) return null;
  let best = null;
  let bestSq = rangeWu * rangeWu;
  for (const e of candidates) {
    if (!isLiveBarrel(e)) continue;
    const dx = e.pos.x - pos.x;
    const dz = e.pos.z - pos.z;
    const distSq = dx * dx + dz * dz;
    if (distSq <= bestSq) {
      best = e;
      bestSq = distSq;
    }
  }
  return best;
}

export const badMagnetPlant = {
  modes: ['swarm'],
  name: 'plants137',

  init(ctx) {
    encounter.beginEncounter(this, ctx, { nullableBus: true });
    this._handledDrops = new Map(); // drop id -> true (bounded)
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = encounter.listen(this);
    on('swarm:dropCollected', (p) => this._onDropCollected(p));
    on('run:ended', () => this._reset());
    on('save:loaded', () => this._reset());
  },

  update: encounter.eventOnly,

  destroy() {
    encounter.unsubscribe(this);
    if (this._handledDrops) this._handledDrops.clear();
  },

  // ---- internals ----

  _liveRun() {
    return liveSwarmRunInProgress(this.state);
  },

  _now: encounter.numericTime,
  _player: encounter.playerEntity,

  _reset() {
    if (this._handledDrops) this._handledDrops.clear();
  },

  _onDropCollected(payload) {
    const run = this._liveRun();
    if (!run) return;
    if (!payload || payload.dropId !== BAD_MAGNET_TUNING.magnetDropId) return;
    // One pull per magnet drop collected. The drop's id is recycled once it is gone, so the
    // moment of collection is part of which drop this was.
    const key = `${run.seed}:${payload.id != null ? payload.id : 'drop'}:${this._now()}`;
    if (this._handledDrops.has(key)) return;
    // The nearest live barrel joins the pull. No barrel body on the floor -> the row is silent.
    const player = this._player();
    const origin = (player && player.pos) || null;
    const barrel = nearestBarrel(plantMapOrder(this.state), origin);
    if (!barrel) return;
    this._handledDrops.set(key, true);
    while (this._handledDrops.size >= BAD_MAGNET_TUNING.memoryCap) {
      this._handledDrops.delete(this._handledDrops.keys().next().value);
    }
    const now = this._now();
    this.bus.emit('voice:say', {
      channel: 'comms', id: 'plants:pl137:kiln', text: BAD_MAGNET_KILN_LINE, ttl: 5,
    });
    barrel.data = barrel.data || {};
    barrel.data.lampsFlashing = true;
    barrel.data.lampFlashUntil = now + BAD_MAGNET_TUNING.pullReceiptTtlS;
    this.bus.emit('audio:cue', { id: 'confirm', position: origin, gain: 0.6, rate: 1 });
    this.bus.emit(PLANTS_BAD_MAGNET_EVENT, {
      kind: 'barrel_pulled',
      barrelId: barrel.id,
      playerPos: origin ? { x: origin.x, z: origin.z } : null,
      t: now, wave: run.wave,
    });
  },
};

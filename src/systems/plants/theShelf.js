// PL-139 The shelf — "Leave anything against the wall on the inhale; on the exhale it
// sits flush in the wall, kept. Leave it too long and it is part of the road."
// What the player can do: "Take it back on the exhale, on the Line; or start a row of
// things you meant to keep."
//
// Invariants:
// - Deterministic: state.simTime/state.tick only; the breathing seam is the Bolus iris
//   clock (bolusIrisOpen, src/data/theBolus.js) — no Math.random/Date.now; no Three.js.
// - All state on `this` (session-only); the shelf ledger is a bounded Map
//   (tuning.memoryCap); nothing here writes entity.vel — the flush-in is a position
//   settle onto the authored wall line.
// - Anchors sector_the_bolus / BOLUS_WALL_X (the Cartilage Road wall) — constants from
//   src/data/theBolus.js; the module spawns nothing until the player leaves something.
// - "Part of the road" converts a kept body to a dressing row via insertDressingRow —
//   the world's own dressing table contract (session-scope), never a src/data edit.

import { sectorScene, sceneDue } from '../plantLane.js';
import { BOLUS_SECTOR_ID, BOLUS_WALL_X, BOLUS_WALL_START_Z, BOLUS_WALL_END_Z, bolusIrisOpen } from '../../data/theBolus.js';
import { sectorGlobalOrigin } from '../../data/sectorCoordinates.js';
import { insertDressingRow } from '../../world/dressingTable.js';
import { queryTypes } from '../../core/entityQuery.js';
import { plantOwnsBody } from '../plantEntityViews.js';
import { looseBolusCargo } from './bolusCargo.js';

export const PLANTS_SHELF_EVENT = 'plants:theShelf';
const origin = sectorGlobalOrigin(BOLUS_SECTOR_ID);

export const SHELF_TUNING = Object.freeze({
  plId: 'pl139',
  sectorId: BOLUS_SECTOR_ID,
  wallX: origin.x + BOLUS_WALL_X,
  firstZ: origin.z + BOLUS_WALL_START_Z,
  lastZ: origin.z + BOLUS_WALL_END_Z,
  shelfWidthWu: 120,      // against the wall: this close to the wall line
  roadCycles: 3,          // kept through this many exhales = part of the road
  memoryCap: 8,           // items on the shelf ledger
});

/** Pure: is this body against the wall (on the shelf strip)? */
export function againstTheWall(pos, wallX = SHELF_TUNING.wallX, widthWu = SHELF_TUNING.shelfWidthWu) {
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
  return Math.abs(pos.x - wallX) <= widthWu;
}

function onShelf(state, body) {
  return againstTheWall(body?.pos)
    && body.pos.z >= SHELF_TUNING.firstZ && body.pos.z <= SHELF_TUNING.lastZ
    && plantOwnsBody(state, body) && looseBolusCargo(state, body);
}

function clearShelfLabel(body) {
  if (body?.data?.swarmFloorPad?.label === 'THE SHELF — KEPT') delete body.data.swarmFloorPad;
}

/** Pure: shelf verdict for a ledgered item this exhale edge. */
export function shelfEdgeVerdict(cycles, roadCycles = SHELF_TUNING.roadCycles) {
  return cycles + 1 >= roadCycles ? 'road' : 'kept';
}

export const theShelfPlant = sectorScene(SHELF_TUNING, {
  name: 'plants139',

  start(on) {
    this._ledger = new Map();     // entityId -> { leftAt, keptAt, cycles }
    this._wasExhale = false;
    on('pickup:collected', (p) => this._onTakenBack(p));
    on('tether:snapCatch', (p) => this._onTakenBack(p));
    on('sector:exit', () => { this._ledger = new Map(); this._wasExhale = false; });
  },

  turn(dt, s) {
    if (!sceneDue(this, dt, 1)) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    const exhale = bolusIrisOpen(now);

    if (!exhale) this._watchShelf(now);
    if (exhale && !this._wasExhale) this._onExhaleEdge(now);
    this._wasExhale = exhale;
  },

  _cleanup() {
    this._ledger = new Map();
  },

  _watchShelf(now) {
    const s = this.state;
    if (this._ledger.size >= SHELF_TUNING.memoryCap) return;
    const items = queryTypes(s, ['payload', 'pickup'], this._shelfScratch || (this._shelfScratch = []), 'map');
    for (let i = 0; i < items.length; i++) {
      if (this._ledger.size >= SHELF_TUNING.memoryCap) break;
      const e = items[i];
      if (!e || this._ledger.has(e.id) || !onShelf(s, e)) continue;
      this._ledger.set(e.id, { body: e, life: e.occupantGeneration, leftAt: now, keptAt: null, cycles: 0 });
      this.bus.emit(PLANTS_SHELF_EVENT, { kind: 'leftOnInhale', entityId: e.id, t: now });
    }
    items.length = 0;
  },

  _onExhaleEdge(now) {
    const s = this.state;
    let keptCount = 0;
    for (const [id, rec] of this._ledger) {
      const e = s.entities && s.entities.get(id);
      if (!e || rec.body !== e || rec.life !== e.occupantGeneration) { this._ledger.delete(id); continue; }
      if (!onShelf(s, e)) {
        clearShelfLabel(e);
        this._ledger.delete(id);
        continue;
      }
      if (rec.keptAt == null) {
        // On the exhale it sits flush in the wall, kept.
        e.pos.x = SHELF_TUNING.wallX;
        if (!e.data) e.data = {};
        e.data.swarmFloorPad = { label: 'THE SHELF — KEPT' };
        rec.keptAt = now;
        keptCount += 1;
      } else {
        rec.cycles += 1;
        if (shelfEdgeVerdict(rec.cycles, SHELF_TUNING.roadCycles) === 'road') {
          this._makeRoad(e, rec);
          continue;
        }
      }
    }
    if (keptCount > 0) {
      this.bus.emit('audio:cue', { id: 'confirm', position: null, gain: 0.6, rate: 0.7 });
      this.bus.emit(PLANTS_SHELF_EVENT, { kind: 'kept', count: keptCount, t: now });
    }
  },

  _makeRoad(e, rec) {
    this._ledger.delete(e.id);
    const removeEntity = this.helpers && this.helpers.removeEntity;
    if (typeof removeEntity === 'function') removeEntity(e.id);
    // Leave it too long and it is part of the road: a dressing row on the wall line.
    if (e.pos && typeof insertDressingRow === 'function') {
      try {
        insertDressingRow(this.state, {
          type: 'shelf_road',
          pos: { x: SHELF_TUNING.wallX, z: e.pos.z },
          rot: 0,
          radius: 10,
          data: {
            plants: { [SHELF_TUNING.plId]: { role: 'road' } },
            scanLabel: 'Part of the road — kept too long',
          },
        });
      } catch (err) { /* the road keeps its shape even if the table refuses a row */ }
    }
    this.bus.emit(PLANTS_SHELF_EVENT, { kind: 'road', entityId: e.id, t: this._now() });
  },

  _onTakenBack(p) {
    const s = this.state;
    if (!s || !p) return;
    const id = p.pickupId != null ? p.pickupId : (p.targetId != null ? p.targetId : p.id);
    if (id == null) return;
    const rec = this._ledger.get(id);
    if (!rec) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    const onExhale = bolusIrisOpen(now);
    this._ledger.delete(id);
    const e = s.entities && s.entities.get(id);
    // Ids are recycled: after a load this one may name a body that was never left here.
    if (e && (rec.body !== e || rec.life !== e.occupantGeneration)) return;
    clearShelfLabel(e);
    // Another hull scooping a shelved item ends its stay, but it is not the pilot taking it back.
    if (onExhale && (p.collectorId == null || p.collectorId === s.playerId)) {
      this.bus.emit('audio:cue', { id: 'confirm', position: null, gain: 0.6, rate: 1.0 });
      this.bus.emit(PLANTS_SHELF_EVENT, { kind: 'takenBack', entityId: id, t: now });
    }
  },

  _now() {
    return Number.isFinite(this.state && this.state.simTime) ? this.state.simTime : 0;
  },
});

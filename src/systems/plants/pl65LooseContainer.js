// PL-65 Loose container — every tenth freight string through the Pit carries one whose latch
// is already half-sprung. A hard bump, an energised hit or a Massline yank pops it, and what
// falls out is three live volatile barrels — the red ones, so they chain with PL-66.
// Invariants: deterministic string counting per run; barrels spawn through helpers.spawnEntity
// with the same volatile markers pl66RedBarrels arms, never a wallet or hull write.

import * as lifecycle from '../plantLifecycle.js';
import {
  entityQueryVerifyEnabled, queryTagged, queryVersion, registerEntityTag, syncEntityTags, tagVersionKey,
} from '../../core/entityQuery.js';
import { entityIndexVersion } from '../../core/entityIndexRead.js';
import { Masks } from '../../core/entity.js';
import { RED_BARREL } from '../../data/redBarrel.js';

export const PL65_FREED_EVENT = 'plants:pl65:freed';

export const PL65_TUNING = Object.freeze({
  plId: 'pl65',
  everyNthString: 10,
  popMinClosingWuS: 9,
  barrelCount: 3,
  barrelMass: 8,
  barrelRadius: 9,
  barrelScatterWu: 26,
});

// The scan predicate: an authored loose container, or a tenth-string freight body. The scan used
// to walk the whole entity list on every membership change (every bullet spawn); it now walks this
// tag lane, in list order. Writers of the markers the predicate reads, after spawn: this file only
// (looseContainer, synced below). Nothing in src writes stringIndex or freightContainer after
// spawn; spawn literals are tagged by the index append, and type flips re-sync in core.
function isLooseCandidate(e) {
  const d = e.data;
  if (!d) return false;
  const marked = d.looseContainer === true;
  if (!marked && d.stringIndex == null) return false;
  const stringIndex = Number(d.stringIndex);
  const tenthString = Number.isFinite(stringIndex) && stringIndex > 0
    && stringIndex % PL65_TUNING.everyNthString === 0;
  return (marked || tenthString)
    && (e.type === 'container' || e.type === 'cargo' || d.freightContainer === true || marked);
}

export const PL65_LOOSE_TAG = registerEntityTag('pl65LooseCandidate', isLooseCandidate);
const PL65_LOOSE_KEY = tagVersionKey(PL65_LOOSE_TAG);
const candidates = [];

export const pl65LooseContainer = {
  modes: ['swarm'],
  name: 'plants65',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    // Ids are recycled, so both maps hold the body itself: a new car on an old number is a new car.
    this._loose = new Map(); // containerId -> the car marked loose
    this._popped = new Map(); // containerId -> the car that has spilled
    this._lastIndexVersion = -1;
    this._lastQueryVersion = -1; // tag-lane version at the last scan (-1: no latch)
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    on('physics:impact', (p) => this._onImpact(p));
    on('tether:releaseRated', (p) => this._onYank(p));
    on('tether:whipImpact', (p) => this._onYank(p));
    on('run:ended', () => {
      this._loose.clear(); this._popped.clear(); this._lastIndexVersion = -1; this._lastQueryVersion = -1;
    });
  },

  update(dt, state) {
    if (!state || !state.run || state.run.kind !== 'survival') return;
    if (state.run.phase !== 'active') return;
    const indexVersion = entityIndexVersion(state) ?? -1;
    if (indexVersion >= 0 && indexVersion === this._lastIndexVersion) return;
    if (indexVersion >= 0) this._lastIndexVersion = indexVersion;
    // Latch: after a scan every live candidate is in _loose or _popped, and a body only leaves
    // them when another takes its id (which moves the lane) or at run:ended (which drops this
    // latch). So a re-scan over an unchanged candidate lane marks nothing. -1 (index not fresh) never latches: the query walks the list instead.
    const queryVer = queryVersion(state, PL65_LOOSE_KEY);
    if (queryVer >= 0 && queryVer === this._lastQueryVersion) {
      if (entityQueryVerifyEnabled()) this._verifySkip(state);
      return;
    }
    this._lastQueryVersion = queryVer;
    queryTagged(state, PL65_LOOSE_TAG, candidates);
    for (let i = 0; i < candidates.length; i++) {
      const e = candidates[i];
      if (this._loose.get(e.id) === e || this._popped.get(e.id) === e) continue;
      this._loose.set(e.id, e);
      if (e.data.looseContainer !== true) {
        e.data.looseContainer = true;
        syncEntityTags(state, e);
      }
    }
    candidates.length = 0;
  },

  // SF_QUERY_VERIFY: a latched skip must be a scan that would have marked nothing.
  _verifySkip(state) {
    const list = Array.isArray(state.entityList) ? state.entityList : [];
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || e.alive === false || !e.data || !isLooseCandidate(e)) continue;
      if (this._loose.get(e.id) === e || this._popped.get(e.id) === e) continue;
      throw new Error(`pl65 latch skipped a scan that would mark ${e.type}#${e.id} (tick ${state.tick})`);
    }
  },

  _pop(containerId) {
    const s = this.state;
    if (!s || !this.bus) return;
    const container = s.entities && s.entities.get(containerId);
    // A retired car's id may now name a ship: only the marked body itself spills.
    if (!container || this._loose.get(containerId) !== container || !container.pos) return;
    this._popped.set(containerId, container);
    this._loose.delete(containerId);
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    const barrelIds = [];
    if (typeof this.helpers?.spawnEntity === 'function') {
      for (let i = 0; i < PL65_TUNING.barrelCount; i++) {
        const angle = (i / PL65_TUNING.barrelCount) * Math.PI * 2;
        const barrel = this.helpers.spawnEntity({
          type: 'debris',
          mass: PL65_TUNING.barrelMass,
          radius: PL65_TUNING.barrelRadius,
          hull: RED_BARREL.hull, hullMax: RED_BARREL.hull, collisionMask: Masks.PROJECTILE,
          pos: {
            x: container.pos.x + Math.cos(angle) * PL65_TUNING.barrelScatterWu,
            z: container.pos.z + Math.sin(angle) * PL65_TUNING.barrelScatterWu,
          },
          vel: {
            x: Math.cos(angle) * 12,
            z: Math.sin(angle) * 12,
          },
          data: {
            pl66Barrel: true,
            volatileBarrel: true,
            name: 'Volatile Barrel',
            scanLabel: 'VOLATILE BARREL',
            tetherable: true,
          },
        });
        if (barrel && barrel.id != null) barrelIds.push(barrel.id);
      }
    }
    container.data.looseContainer = false;
    syncEntityTags(s, container);
    this.bus.emit(PL65_FREED_EVENT, { containerId, barrelIds, t: now });
    this.bus.emit('audio:sfx', { id: 'latch_pop' });
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId == null || bId == null) return;
    const closing = Number(p.preSolveClosingSpeed) || 0; // core/physics.js emitPhysicsImpact
    if (closing < PL65_TUNING.popMinClosingWuS) return;
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    for (const id of [aId, bId]) {
      if (!this._loose.has(id)) continue;
      const other = s.entities && s.entities.get(id === aId ? bId : aId);
      const playerDriven = (id === aId ? bId : aId) === s.playerId
        || !!(other && other.data && ((other.data.thrownByPlayerUntil || 0) >= now - 4
          || other.data.lastThrowerId === s.playerId || other.data.thrownBy === s.playerId
          || other.data.thrownBy === 'player' || (other.data.energisedUntil || 0) >= now));
      if (playerDriven) this._pop(id);
    }
  },

  _onYank(p) {
    if (!p || p.targetId == null) return;
    if (this._loose.has(p.targetId)) this._pop(p.targetId);
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    if (this._loose) this._loose.clear();
    if (this._popped) this._popped.clear();
    this._lastIndexVersion = -1;
    this._lastQueryVersion = -1;
  },
};

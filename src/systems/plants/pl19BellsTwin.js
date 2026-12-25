// PL-19 The Bell's twin — Ceres has a second bell, a little one, in a service mouth nobody
// uses. Ring them close enough together and the hidden mouth wakes up. And hit either bell
// hard enough — really hard — and the whole belt hears the difference (PL-135).
// Invariants: deterministic on state.simTime; the twin bell and the hidden cache are real
// physical bodies; the cache pays once through economy:grantCredits; the crack event feeds the
// already-authored Static composition `plants:radio:bellCracked` / `plants:pl135:bellCracked`.

import * as lifecycle from '../plantLifecycle.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';

export const PL19_RUNG_EVENT = 'plants:pl19:twinBellRung';
export const PL19_LIT_EVENT = 'plants:pl19:hiddenMouthLit';
export const PL135_CRACKED_EVENT = 'plants:pl135:bellCracked';

export const PL19_TUNING = Object.freeze({
  plId: 'pl19',
  twinBellPos: Object.freeze(sectorLocalToGlobalForSector({ x: 740, z: -860 }, 'sector_ceres_belt')),
  hiddenCachePos: Object.freeze(sectorLocalToGlobalForSector({ x: 820, z: -940 }, 'sector_ceres_belt')),
  ringMinClosingWuS: 22,
  crackMinClosingWuS: 90,
  dualRingWindowS: 5,
  cacheRangeWu: 130,
  rewardCr: 2000,
});

export const pl19BellsTwin = {
  modes: ['flight'],
  name: 'plants19',

  init(ctx) {
    lifecycle.beginEncounter(this, ctx, { nullableBus: true });
    this._bellId = null;
    this._cacheId = null;
    this._twinRungAt = -Infinity;
    this._mainRungAt = -Infinity;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = lifecycle.listen(this);
    // The main Bell's ring: pl245TheBellsHush emits plants:pl245:ring on the shift clock.
    on('plants:pl245:ring', () => { this._mainRungAt = this._now(); });
    on('physics:impact', (p) => this._onImpact(p));
    // A new or loaded world has discarded both props: a recycled id is not the bell or the cache.
    const startOver = () => {
      this._bellId = null;
      this._cacheId = null;
      this._twinRungAt = -Infinity;
      this._mainRungAt = -Infinity;
    };
    on('game:new', startOver);
    on('game:newGame', startOver);
    on('save:loaded', startOver);
  },

  _now() {
    return this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const sectorId = state.world && state.world.currentSectorId;
    if (sectorId !== 'sector_ceres_belt') { this._bellId = null; this._cacheId = null; return; }
    const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const now = this._now();

    // The twin bell in the service mouth.
    let bell = this._bellId != null && state.entities.get(this._bellId);
    if ((!bell || bell.alive === false) && typeof this.helpers?.spawnEntity === 'function') {
      bell = this.helpers.spawnEntity({
        type: 'prop', mass: 70, radius: 9, collides: true,
        pos: { ...PL19_TUNING.twinBellPos }, vel: { x: 0, z: 0 },
        data: { pl19TwinBell: true, scanLabel: 'SERVICE MOUTH BELL', nonHostile: true },
      });
      if (bell && bell.id != null) this._bellId = bell.id;
    }

    // The dual-ring reveal.
    if (world.pl19HiddenMouthLit !== true
      && this._twinRungAt > -Infinity && this._mainRungAt > -Infinity
      && Math.abs(this._twinRungAt - this._mainRungAt) <= PL19_TUNING.dualRingWindowS) {
      world.pl19HiddenMouthLit = true;
      if (this.bus) {
        this.bus.emit(PL19_LIT_EVENT, { t: now });
        this.bus.emit('toast', { text: "A hidden service mouth's lamp blinks on.", kind: 'info', ttl: 4.0 });
      }
    }

    // The hidden cache inside the lit mouth.
    if (world.pl19HiddenMouthLit === true && world.pl19CacheClaimed !== true) {
      let cache = this._cacheId != null && state.entities.get(this._cacheId);
      if ((!cache || cache.alive === false) && typeof this.helpers?.spawnEntity === 'function') {
        cache = this.helpers.spawnEntity({
          type: 'debris', mass: 50, radius: 11, collides: true,
          pos: { ...PL19_TUNING.hiddenCachePos }, vel: { x: 0, z: 0 },
          data: {
            pl19HiddenCache: true, scanLabel: 'RICH SALVAGE', tetherable: true, nonHostile: true,
          },
        });
        if (cache && cache.id != null) this._cacheId = cache.id;
      }
      if (cache && cache.pos
        && Math.hypot(player.pos.x - cache.pos.x, player.pos.z - cache.pos.z) <= PL19_TUNING.cacheRangeWu) {
        world.pl19CacheClaimed = true;
        cache.alive = false;
        if (this.bus) {
          this.bus.emit('entity:retired', { id: cache.id, cause: 'plants:pl19:claimed', t: now });
          this.bus.emit('economy:grantCredits', {
            amount: PL19_TUNING.rewardCr, reason: 'pl19_hidden_mouth', label: 'HIDDEN MOUTH',
          });
          this.bus.emit('toast', { text: 'The hidden mouth was worth the ringing.', kind: 'good', ttl: 3.6 });
        }
      }
    }
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !this.bus || !p) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId == null || bId == null) return;
    const closing = Number(p.preSolveClosingSpeed) || 0; // core/physics.js emitPhysicsImpact
    const now = this._now();

    const hitTwin = this._bellId != null && (aId === this._bellId || bId === this._bellId);
    // The main bell rides whatever id the bell plant's prop carries in this sector — accept the
    // real pl245TheBellsHush stamp (`plantsPl245Bell`) as well as legacy test stamps.
    let mainBellId = null;
    for (const id of [aId, bId]) {
      const e = s.entities && s.entities.get(id);
      if (e && e.data && (e.data.plantsPl245Bell === true || e.data.pl245Bell === true
        || e.data.ceresBell === true || e.data.isCeresBell === true)) {
        mainBellId = id;
        break;
      }
    }
    const hitMain = mainBellId != null;
    if (!hitTwin && !hitMain) return;
    if (closing < PL19_TUNING.ringMinClosingWuS) return;

    if (hitTwin) {
      const firstRing = this._twinRungAt === -Infinity || now - this._twinRungAt > 1;
      this._twinRungAt = now;
      if (firstRing) {
        const twin = s.entities && s.entities.get(this._bellId);
        this.bus.emit(PL19_RUNG_EVENT, { bellId: this._bellId, t: now });
        this.bus.emit('audio:cue', {
          id: 'world.toll',
          position: twin && twin.pos ? { x: twin.pos.x, z: twin.pos.z } : null,
          gain: 0.6,
        });
      }
    }
    if (hitMain) {
      this._mainRungAt = now;
    }

    // PL-135: an extreme strike cracks whichever bell took it. Once per bell, forever heard.
    if (closing >= PL19_TUNING.crackMinClosingWuS) {
      const world = (s.world = s.world && typeof s.world === 'object' ? s.world : {});
      const key = hitTwin ? 'pl19TwinCracked' : 'pl19MainCracked';
      if (world[key] !== true) {
        world[key] = true;
        const bellId = hitTwin ? this._bellId : mainBellId;
        const bell = bellId != null && s.entities ? s.entities.get(bellId) : null;
        if (bell && bell.data) bell.data.bellCracked = true;
        this.bus.emit(PL135_CRACKED_EVENT, { bellId, closingSpeed: closing, t: now });
      }
    }
  },

  destroy() {
    lifecycle.unsubscribe(this);
    this.state = null;
    this.bus = null;
    this._bellId = null;
    this._cacheId = null;
    this._twinRungAt = -Infinity;
    this._mainRungAt = -Infinity;
  },
};

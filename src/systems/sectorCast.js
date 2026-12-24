import { farActorTableRadius } from '../world/farActorTable.js';
import { deferSectorEnterMaterialization } from '../core/sectorEnterDefer.js';
import { queryVersion } from '../core/entityQuery.js';

// Both casts consist of persistent drones. The character owns its memory,
// dialogue, individual parts and reconstruction. The sector owns when to sync.
export function sectorCast(sectorId, belongs) {
  return {
    _get(id) {
      const e = this.state?.entities?.get(id);
      return e?.alive && belongs(e) ? e : null;
    },
    _player() { return this.state?.entities?.get(this.state.playerId); },
    _home() { return inSector(this.state, sectorId); },
    _live() {
      const p = this._player();
      return !this._restoring && this._home() && this.state.mode === 'flight' && this.state.timeScale > 0
        && p?.alive && !p.flags?.docked && Number.isFinite(p.pos?.x) && Number.isFinite(p.pos?.z);
    },
    _sync() { for (const _ of this._syncSteps()) { /* drain inline outside the cook */ } },
    _clear() {
      // removeEntity can swap the last body into the just-vacated slot.
      const parts = this.state?.entityList?.filter(belongs);
      if (parts) for (const part of parts) if (part.alive) this.helpers?.removeEntity?.(part.id);
      this._forgetParts();
    },
    _leave() {
      this._depart?.();
      this._capture();
      this._clear();
      this._reset();
    },
    _away() {
      if (this._home()) { this._awayVersion = -1; return false; }
      // After departure only a new drone or a rebuilt roster can leave another
      // member behind. Unindexed hosts keep the full reconciliation.
      const version = queryVersion(this.state, 'type:drone');
      if (version < 0 || version !== this._awayVersion) {
        this._leave();
        this._awayVersion = queryVersion(this.state, 'type:drone');
      }
      return true;
    },
    _bindSector(on) {
      const providers = this.helpers.sectorCookProviders ||= [];
      // The live-sector census and the enter listener must share provider identity.
      this._cookProvider = () => this._syncSteps();
      providers.push(this._cookProvider);
      on('sector:exit', () => this._leave());
      on('sector:enter', p => {
        this._capture(); this._reset();
        if (!deferSectorEnterMaterialization(this.state, p, this._cookProvider)) this._sync();
      });
      on('save:restoring', () => { this._restoring = true; this._clear(); this._reset(); });
      on('save:loaded', () => { this._restoring = false; this._reset(); this._sync(); });
      on('game:newGame', () => this.newGame());
    },
    destroy() {
      this._cancelWelcome?.();
      for (const off of this._unsubs || []) off();
      this._unsubs = [];
      releaseProvider(this);
      this._clear();
      if (this._notes) this._notes.length = 0;
    },
  };
}

// Set pieces can sleep between reconciliation deadlines. Travel, saves and
// damage listeners stay registered, including while a sector is streamed out.
function inSector(state, sectorId) {
  const kind = state?.run?.kind;
  return (!kind || kind === 'adventure' || kind === 'campaign')
    && state?.world?.currentSectorId === sectorId;
}

function releaseProvider(owner) {
  const provider = owner._cookProvider;
  if (!provider) return;
  const list = owner.helpers?.sectorCookProviders;
  const index = list?.indexOf(provider) ?? -1;
  if (index >= 0) list.splice(index, 1);
  const queue = owner.state?.render?.deferredEnterMaterializers;
  if (queue) for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i].provider === provider) queue.splice(i, 1);
  }
  owner._cookProvider = null;
}

// A single marked actor owns its hull and save row. Keep adoption and
// character-specific pose repair in the actor's resumable census.
export function sectorResident(name, sectorId, fresh, normalize) {
  return {
    name,
    init(ctx) {
      this.destroy();
      this.state = ctx.state;
      this.bus = ctx.bus;
      this.helpers = ctx.helpers || {};
      this.state[name] = normalize(this.state[name], this.state.simTime || 0);
      this._reset();
      const on = (event, fn) => {
        const off = this.bus?.on(event, fn);
        if (typeof off === 'function') this._unsubs.push(off);
      };
      on('scan:pulse', p => this._scan(p));
      on('combat:damage', p => this._damage(p));
      on('entity:killed', p => this._killed(p));
      on('game:newGame', () => this.newGame());
      on('save:restoring', () => this._reset());
      on('save:loaded', () => { this._reset(); this._syncEntity(); });
      on('sector:enter', p => {
        if (deferSectorEnterMaterialization(this.state, p, this._cookProvider)) return;
        this._scanSeq = 0;
        this._syncEntity();
      });
      this._cookProvider = () => { this._scanSeq = 0; return this._syncEntitySteps(); };
      (this.helpers.sectorCookProviders ||= []).push(this._cookProvider);
    },
    newGame() {
      this._removeOwned();
      this.state[name] = fresh();
      this._reset();
    },
    serialize() {
      const actor = this._entity(), memory = this.state[name];
      return normalize({ ...memory, hull: actor ? actor.hull : memory.hull }, this.state.simTime || 0);
    },
    deserialize(raw) {
      this._removeOwned();
      this.state[name] = normalize(raw, this.state.simTime || 0);
      this._reset();
    },
    destroy() {
      for (const off of this._unsubs || []) off();
      this._unsubs = [];
      if (this._notes) this._notes.length = 0;
      releaseProvider(this);
      this._removeOwned();
    },
    hasWork(state) { return this._id != null || (state.simTime || 0) >= this._nextSync; },
    _entity() {
      const e = this.state?.entities?.get(this._id);
      return e?.alive && e.data?.[name] === true ? e : null;
    },
    _player() { return this.state?.entities?.get(this.state.playerId); },
    _adventure() { return inSector(this.state, sectorId); },
    _removeOwned() {
      for (const e of this.state?.entityList || []) {
        if (e?.data?.[name] === true && e.alive) this.helpers?.removeEntity?.(e.id);
      }
      this._id = null;
    },
    _syncEntity() {
      for (const _ of this._syncEntitySteps()) { /* synchronous outside the cook */ }
    },
    *_findResident() {
      let found = null;
      for (const e of (this.state.entityList || []).slice()) {
        yield;
        if (!e?.alive || e.data?.[name] !== true) continue;
        if (found) this.helpers.removeEntity?.(e.id);
        else found = e;
      }
      return found;
    },
  };
}

const finiteXZ = p => !!p && Number.isFinite(p.x) && Number.isFinite(p.z);

// Multi-part casts share the same far-actor boundary and hysteresis. Leave
// room inside the exit radius for their servos before a part can be shelved.
export function streamedCast(config, anchor) {
  return {
    _initCast(ctx, normalize, interrupt) {
      this.destroy();
      this.state = ctx.state;
      this.bus = ctx.bus;
      this.helpers = ctx.helpers || {};
      this.state[this.name] = normalize(this.state[this.name]);
      this._restoring = false;
      this._reset();
      const on = (event, fn) => {
        const off = this.bus.on(event, fn);
        if (typeof off === 'function') this._unsubs.push(off);
      };
      on('scan:pulse', p => this._scan(p));
      if (this._surfaced) on('voice:surface', p => this._surfaced(p));
      on('combat:damage', p => this._damage(p));
      on('entity:killed', p => this._killed(p));
      on('game:newGame', () => this.newGame());
      on('save:restoring', () => { this._restoring = true; interrupt(); });
      on('save:loaded', () => { this._restoring = false; this._reset(); this._sync(); });
      on('sector:enter', p => {
        if (!deferSectorEnterMaterialization(this.state, p, this._cookProvider)) this._sync();
      });
      this._cookProvider = () => this._syncSteps();
      (this.helpers.sectorCookProviders ||= []).push(this._cookProvider);
    },
    _entity(ref) { return ref && this.state?.entities?.get(ref.id) === ref && ref.alive ? ref : null; },
    _sync() { for (const _ of this._syncSteps()) { /* synchronous outside the cook */ } },
    destroy() {
      for (const off of this._unsubs || []) off();
      this._unsubs = [];
      if (this.state) this._removeOwned();
      releaseProvider(this);
    },
    hasWork(state) { return this._streaming || (state.simTime || 0) >= this._syncAt; },
    _player() { return this.state?.entities?.get(this.state.playerId); },
    _adventure() { return inSector(this.state, config.sectorId); },
    _live() {
      const p = this._player();
      return !this._restoring && this._adventure() && this.state.mode === 'flight'
        && this.state.timeScale > 0 && p?.alive && !p.flags?.docked && finiteXZ(p.pos) && finiteXZ(p.vel);
    },
    _exitRadius() {
      try {
        const r = farActorTableRadius(this.state);
        if (Number.isFinite(r?.exit) && r.exit > 400) return r.exit;
      } catch { /* minimal hosts have no actor table */ }
      return config.farFallback;
    },
    _streamed() {
      const p = this._player();
      if (!finiteXZ(p?.pos)) return this._streaming;
      const exit = this._exitRadius();
      const distance = Math.hypot(p.pos.x - anchor.x, p.pos.z - anchor.z);
      const margin = this._streaming ? config.streamOutMargin : config.streamInMargin;
      return (this._streaming = distance <= Math.max(exit - margin, 250));
    },
  };
}

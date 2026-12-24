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
    _home() {
      const kind = this.state?.run?.kind;
      return (!kind || kind === 'adventure' || kind === 'campaign')
        && this.state?.world?.currentSectorId === sectorId;
    },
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
      const providers = this.helpers?.sectorCookProviders;
      const index = providers?.indexOf(this._cookProvider) ?? -1;
      if (index >= 0) providers.splice(index, 1);
      this._cookProvider = null;
      this._clear();
      if (this._notes) this._notes.length = 0;
    },
  };
}

// PL-65 Loose container — every tenth freight string through the Pit carries one whose latch
// is already half-sprung. A hard bump, an energised hit or a Massline yank pops it, and what
// falls out is three live volatile barrels — the red ones, so they chain with PL-66.
// Invariants: deterministic string counting per run; barrels spawn through helpers.spawnEntity
// with the same volatile markers pl66RedBarrels arms, never a wallet or hull write.

export const PL65_FREED_EVENT = 'plants:pl65:freed';

export const PL65_TUNING = Object.freeze({
  plId: 'pl65',
  everyNthString: 10,
  popMinClosingWuS: 9,
  barrelCount: 3,
  barrelMass: 8,
  barrelRadius: 7,
  barrelScatterWu: 26,
});

function isFreightStringLead(e) {
  if (!e || !e.data) return false;
  return e.data.freightStringLead === true || e.data.stringIndex != null || e.data.freightString === true;
}

export const pl65LooseContainer = {
  modes: ['swarm'],
  name: 'plants65',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._loose = new Map(); // containerId -> true once a loose container is marked
    this._popped = new Set();
    this._lastIndexVersion = -1;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onImpact(p));
    on('tether:releaseRated', (p) => this._onYank(p));
    on('tether:whipImpact', (p) => this._onYank(p));
    on('run:ended', () => { this._loose.clear(); this._popped.clear(); this._lastIndexVersion = -1; });
  },

  update(dt, state) {
    if (!state || !state.run || state.run.kind !== 'survival') return;
    if (state.run.phase !== 'active') return;
    const indexVersion = state.entityIndex && state.entityIndex.__spacefaceEntityIndexV1
      ? state.entityIndex.version : -1;
    if (indexVersion >= 0 && indexVersion === this._lastIndexVersion) return;
    if (indexVersion >= 0) this._lastIndexVersion = indexVersion;
    const list = Array.isArray(state.entityList) ? state.entityList : [];
    for (const e of list) {
      if (!e || e.alive === false || !e.data) continue;
      // Explicit authoring always wins; otherwise the deterministic tenth-string rule.
      const marked = e.data.looseContainer === true;
      const stringIndex = Number(e.data.stringIndex);
      const tenthString = Number.isFinite(stringIndex) && stringIndex > 0
        && stringIndex % PL65_TUNING.everyNthString === 0;
      if ((marked || tenthString) && !this._loose.has(e.id) && !this._popped.has(e.id)
        && (e.type === 'container' || e.type === 'cargo' || e.data.freightContainer === true || marked)) {
        this._loose.set(e.id, true);
        e.data.looseContainer = true;
      }
    }
  },

  _pop(containerId) {
    const s = this.state;
    if (!s || !this.bus) return;
    if (this._popped.has(containerId) || !this._loose.has(containerId)) return;
    const container = s.entities && s.entities.get(containerId);
    if (!container || !container.pos) return;
    this._popped.add(containerId);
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
    this.bus.emit(PL65_FREED_EVENT, { containerId, barrelIds, t: now });
    this.bus.emit('audio:sfx', { id: 'latch_pop' });
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !p) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId == null || bId == null) return;
    const closing = Number(p.closingSpeed != null ? p.closingSpeed : p.speed) || 0;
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
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    if (this._loose) this._loose.clear();
    if (this._popped) this._popped.clear();
  },
};

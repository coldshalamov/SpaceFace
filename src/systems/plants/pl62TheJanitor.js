// PL-62 The Janitor — between rounds a little sweeper crosses the floor picking up loose Scrap.
// Bump it and it spills everything it collected. Leave the staff alone.
// Invariants: deterministic (state.simTime / hash32); spawn through helpers.spawnEntity;
// scrap returns through the ordinary 'loot:drop' seam — never a wallet write.

import { hash32 } from '../../core/rng.js';
import { swarmArenaCenter } from '../foundryHallRuntime.js';

export const PL62_BUMPED_EVENT = 'plants:pl62:janitorBumped';

export const PL62_TUNING = Object.freeze({
  plId: 'pl62',
  sweepSpeedWuS: 40,
  collectRangeWu: 40,
  spillImpulseMinWuS: 6,
  botRadius: 8,
  botMass: 12,
  traverseWu: 700,
});

export function janitorLane(seed, arenaId) {
  const h = hash32(seed || 0, arenaId || '', 'pl62-janitor') >>> 0;
  return (h % 200) - 100; // z-offset of the sweep lane
}

export const pl62TheJanitor = {
  modes: ['swarm'],
  name: 'plants62',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._botId = null;
    this._carried = 0;
    this._progress = 0;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    const on = (event, fn) => {
      const off = this.bus.on(event, fn);
      if (typeof off === 'function') this._unsubs.push(off);
    };
    on('physics:impact', (p) => this._onImpact(p));
    on('run:ended', () => this._clear());
  },

  _clear() {
    this._botId = null;
    this._carried = 0;
    this._progress = 0;
  },

  update(dt, state) {
    if (!state || !state.run) return;
    const phase = state.run.phase;
    const breathing = phase === 'cleanup' || phase === 'intermission';
    if (!breathing) { return; }
    let bot = this._botId != null && state.entities ? state.entities.get(this._botId) : null;
    if (!bot || bot.alive === false) {
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      const laneZ = janitorLane(state.meta && state.meta.seed, state.run.arenaId);
      const center = swarmArenaCenter(state);
      bot = this.helpers.spawnEntity({
        type: 'prop', mass: PL62_TUNING.botMass, radius: PL62_TUNING.botRadius,
        pos: { x: center.x - PL62_TUNING.traverseWu / 2, z: center.z + laneZ }, vel: { x: 0, z: 0 },
        data: { isJanitorBot: true, name: 'Sweeper Bot', nonHostile: true },
      });
      if (!bot) return;
      this._botId = bot.id;
      this._progress = 0;
      this._carried = 0;
    }
    if (!bot.pos) return;
    // Sweep across the lane, collecting loose scrap chips.
    const dir = bot.data && bot.data.sweepDir === -1 ? -1 : 1;
    bot.pos.x += dir * PL62_TUNING.sweepSpeedWuS * dt;
    const across = bot.pos.x - swarmArenaCenter(state).x;
    if (Math.abs(across) > PL62_TUNING.traverseWu / 2) {
      bot.data = bot.data || {};
      bot.data.sweepDir = across > 0 ? -1 : 1;
    }
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const list = Array.isArray(state.entityList) ? state.entityList : [];
    for (const e of list) {
      if (!e || e.alive === false || e === bot || !e.pos) continue;
      if (!(e.data && (e.data.kind === 'scrap' || e.data.scrapChip === true || e.data.wallet === 'run' && e.type === 'pickup'))) continue;
      if (Math.hypot(e.pos.x - bot.pos.x, e.pos.z - bot.pos.z) > PL62_TUNING.collectRangeWu) continue;
      this._carried += Number(e.data.amount) || 1;
      e.alive = false;
      if (this.bus) this.bus.emit('entity:retired', { id: e.id, cause: 'plants:pl62:swept', t: now });
    }
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._clear();
  },

  _onImpact(p) {
    const s = this.state;
    if (!s || !this.bus || !p) return;
    const aId = p.aId != null ? p.aId : p.entityId;
    const bId = p.bId != null ? p.bId : p.otherId;
    if (aId == null || bId == null) return;
    const botId = this._botId;
    if (botId == null || (aId !== botId && bId !== botId)) return;
    if (aId !== s.playerId && bId !== s.playerId) return;
    const closing = Number(p.preSolveClosingSpeed) || 0; // core/physics.js emitPhysicsImpact
    if (closing < PL62_TUNING.spillImpulseMinWuS) return;
    const bot = s.entities && s.entities.get(botId);
    const now = Number.isFinite(s.simTime) ? s.simTime : 0;
    if (this._carried > 0 && bot && bot.pos) {
      this.bus.emit('loot:drop', {
        kind: 'scrap', amount: this._carried, wallet: 'run',
        pos: { x: bot.pos.x, z: bot.pos.z }, cause: 'plants:pl62:spill', t: now,
      });
    }
    const spilled = this._carried;
    this._carried = 0;
    this.bus.emit(PL62_BUMPED_EVENT, { botId, spilled, t: now });
    this.bus.emit('comms:popup', {
      id: `plants:pl62:hail:${Math.floor(now)}`, sender: 'ARENA STAFF', category: 'traffic',
      text: 'Leave the staff alone.', ttl: 5, persist: false,
    });
  },
};

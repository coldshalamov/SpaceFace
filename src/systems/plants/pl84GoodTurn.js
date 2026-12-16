// PL-84 A good turn — help three strangers in a sector and the lane remembers.
// The next time you are dead in the water there, a passing tug pushes you dockward.

import { queuePhysicsImpulse } from '../../core/physicsAuthority.js';

export const PL84_PUSHED_EVENT = 'plants:pl84:tugPushedToDock';

export const PL84_TUNING = Object.freeze({
  plId: 'pl84',
  helpedNeeded: 3,
  lowHullFraction: 0.12,
  lowSpeedWuS: 12,
  pushImpulse: 240,
  tugSpawnOffsetWu: 260,
});

const HELP_EVENTS = [
  'plants:pl36:rescued', 'plants:pl37:helped', 'plants:pl42:helpedTolliver', 'plants:pl42:helpedPilot',
  'plants:pl43:helpedAndSplit', 'plants:pl46:givenToSalvor', 'plants:pl50:returnedHome',
  'plants:pl71:saved', 'plants:pl72:returned', 'plants:pl75:freedGently', 'plants:pl78:heldOpen',
  'plants:pl80:cleared', 'plants:pl81:spareTowed', 'plants:pl82:relit', 'plants:pl84:strangerHelped',
];

export const pl84GoodTurn = {
  modes: ['flight'],
  name: 'plants84',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._pushedKey = null;
    this._tugId = null;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    for (const event of HELP_EVENTS) {
      const off = this.bus.on(event, () => {
        const state = this.state;
        if (!state) return;
        const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
        const bySector = (world.pl84HelpedBySector = world.pl84HelpedBySector && typeof world.pl84HelpedBySector === 'object' ? world.pl84HelpedBySector : {});
        const sector = world.currentSectorId || 'unknown';
        bySector[sector] = (bySector[sector] | 0) + 1;
      });
      if (typeof off === 'function') this._unsubs.push(off);
    }
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight') return;
    if (state.run && state.run.kind === 'survival') return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos || !player.vel) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const world = state.world || {};
    const sector = world.currentSectorId || 'unknown';
    const helped = (world.pl84HelpedBySector && world.pl84HelpedBySector[sector]) | 0;
    if (helped < PL84_TUNING.helpedNeeded) return;

    const hullMax = player.hullMax || player.hull || 100;
    const speed = Math.hypot(player.vel.x || 0, player.vel.z || 0);
    const disabled = player.data && player.data.driveDisabled === true
      || ((player.hull != null && player.hull <= hullMax * PL84_TUNING.lowHullFraction) && speed <= PL84_TUNING.lowSpeedWuS);
    if (!disabled) return;
    const key = `${sector}:${Math.floor(now / 60)}:${player.hull != null ? Math.round(player.hull) : 'x'}`;
    if (this._pushedKey) return; // once per disable; re-arms only after destroy or a full recovery below

    // The nearest station in this sector; with none, there is nowhere to push you.
    let dock = null;
    let best = Infinity;
    for (const station of world.activeSector?.stations || []) {
      const at = station?.pos;
      if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.z)) continue;
      const dist = Math.hypot(player.pos.x - at.x, player.pos.z - at.z);
      if (dist < best) { best = dist; dock = at; }
    }
    if (!dock) return;

    // A passing tug arrives and shoves you toward that dock.
    if (typeof this.helpers?.spawnEntity !== 'function') return;
    const T = PL84_TUNING;
    const tug = this.helpers.spawnEntity({
      type: 'ship', team: 0, mass: 90, radius: 10,
      pos: { x: player.pos.x + T.tugSpawnOffsetWu, z: player.pos.z + T.tugSpawnOffsetWu * 0.5 },
      vel: { x: 0, z: 0 },
      data: { pl84GoodTurnTug: true, nonHostile: true, scanLabel: 'PASSING TUG' },
    });
    if (tug && tug.id != null) this._tugId = tug.id;

    const dx = dock.x - player.pos.x;
    const dz = dock.z - player.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    queuePhysicsImpulse(player, {
      x: (dx / len) * T.pushImpulse, z: (dz / len) * T.pushImpulse,
    }, { source: 'plants:pl84:goodTurn' });
    this._pushedKey = key;
    if (this.bus) {
      this.bus.emit(PL84_PUSHED_EVENT, { sector, dock: { x: dock.x, z: dock.z }, t: now });
      this.bus.emit('toast', { text: 'Passing tug nudges you toward the dock — you earned it.', kind: 'good', ttl: 4 });
    }
  },

  destroy() {
    if (this._unsubs) for (const off of this._unsubs) { try { off(); } catch { /* already gone */ } }
    this._unsubs = [];
    this.state = null;
    this.bus = null;
    this._pushedKey = null;
    this._tugId = null;
  },
};

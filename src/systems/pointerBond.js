// How an Adventure pilot comes by the living pointer (render/targetReticle.js draws it). Until then the
// cursor is the ship's plain dot. A coil hums in the break of a dead corvette; Rope it, drag it out and
// it cracks, and what was in it comes up the line. Guns do nothing to it, so nobody spends the scene by
// accident. A pilot who never goes there has it by the second job: it is waiting at the berth. Sole writer of the saved `state.player.pointerBond`
// {awake, x, z, at, coilId}: x, z, at are where and when it woke, coilId the coil in the world.
// It says nothing, sets no course and touches no job.
import { POINTER_FIND as FIND } from '../data/pointerFind.js';
import { openingFirstJobAccepted } from '../onboarding/openingQuiet.js';

/** One job handed in and another taken off a board, or two handed in. */
export function pointerIsOwed(state) {
  let done = 0;
  for (const row of state?.missions?.completedLog || []) if (row && row.success > 0) done++;
  return done >= 2 || (done === 1 && openingFirstJobAccepted(state));
}

export function createPointerBond() {
  return {
    name: 'pointerBond',
    init(ctx) {
      this.destroy();
      this.state = ctx.state;
      this.bus = ctx.bus;
      this.registry = ctx.registry || null;
      this.helpers = ctx.helpers || {};
      this._coil = null;
      this._held = null; // where the Rope took hold of the coil
      this._dressed = null;
      this._unsubs = [];
      const on = (event, fn) => {
        const off = this.bus?.on?.(event, fn);
        if (typeof off === 'function') this._unsubs.push(off);
      };
      // Another world is coming: that coil is not ours any more.
      const forget = () => { this._coil = null; this._dressed = null; };
      for (const event of ['sector:enter', 'sector:exit', 'save:restoring', 'game:new', 'game:newGame']) on(event, forget);
      on('save:loaded', () => { forget(); this._adopt(); });
    },
    destroy() {
      for (const off of this._unsubs || []) off();
      this._unsubs = [];
      this._coil = null;
      this._dressed = null;
    },
    _bond() {
      const player = this.state.player;
      if (!player.pointerBond || typeof player.pointerBond !== 'object') player.pointerBond = { awake: false };
      return player.pointerBond;
    },
    _crack(pos) {
      const bond = this._bond();
      if (bond.awake) return;
      bond.awake = true;
      bond.x = pos.x; bond.z = pos.z;
      bond.at = this.state.simTime;
      bond.coilId = null;
      this.bus?.emit?.('audio:cue', { id: 'sfx_shield_break_crystal', position: { x: pos.x, z: pos.z }, gain: 0.7 });
    },
    _adopt() {
      if (this._bond().awake) return;
      for (const e of this.state.entityList || []) {
        if (e && e.alive !== false && e.data?.pointerCoil === true) { this._coil = e; break; }
      }
      const bond = this._bond();
      const coilId = this._coil ? this._coil.id : null;
      // A pilot who has never woken the pointer keeps the saved bare {awake:false} shape.
      if (coilId != null || Object.prototype.hasOwnProperty.call(bond, 'coilId')) bond.coilId = coilId;
    },
    _dress() {
      const active = this.state.world?.activeSector;
      if (!active || this._dressed === active) return;
      const world = this.registry?.get?.('world');
      const sector = this.state.world.sectors?.[FIND.sectorId];
      if (!world?._spawnPlaceProp || !Array.isArray(active.dressing) || !sector) return;
      this._dressed = active;
      for (const half of FIND.hull) {
        if (active.dressing.some((row) => row.environmentalMachineryId === half.id)) continue;
        const ent = world._spawnPlaceProp(active, sector, half.placeId, { ...half.pos },
          { rot: half.rot, name: half.name, radius: half.radius, worldOneOff: true });
        const row = ent && active.dressing.find((item) => item.id === ent.id);
        if (row) row.environmentalMachineryId = half.id;
      }
    },
    _spawnCoil() {
      const c = FIND.coil;
      return this.helpers.spawnEntity?.({
        type: 'payload', name: c.name,
        pos: { ...FIND.center }, vel: { x: 0, z: 0 },
        radius: c.radius, mass: c.mass, hull: 1, hullMax: 1, collides: true,
        homeSectorId: FIND.sectorId,
        physicsBody: { dynamic: true, radius: c.radius, mass: c.mass },
        flags: { invuln: true },
        data: {
          pointerCoil: true, masslineTetherable: true, physicalCustodyOnly: true,
          packagedPropFile: c.file, packagedPropSlot: 'place', packagedPropRadius: c.radius,
          runtimeOwner: 'pointerBond', homeSectorId: FIND.sectorId, scanLabel: c.name,
        },
      }) || null;
    },
    update(dt, state) {
      const s = state || this.state;
      if (s.mode !== 'flight' || s.ui?.docked) return;
      const ship = s.entities?.get?.(s.playerId);
      if (!ship || ship.alive === false || !ship.pos) return;
      const bond = this._bond();
      if (!bond.awake && pointerIsOwed(s)) { this._crack(ship.pos); return; }
      if (s.world?.currentSectorId !== FIND.sectorId) return;
      if (Math.hypot(ship.pos.x - FIND.center.x, ship.pos.z - FIND.center.z) > FIND.materializeRadius) return;
      this._dress();
      if (bond.awake) return;
      if (!this._coil || this._coil.alive === false || s.entities.get(this._coil.id) !== this._coil) {
        this._coil = null;
        this._adopt();
        if (!this._coil) this._coil = this._spawnCoil();
        bond.coilId = this._coil ? this._coil.id : null;
        return;
      }
      const at = this._coil.pos, line = s.player.tether;
      if (!line?.active || line.targetId !== this._coil.id) { this._held = null; return; }
      if (!this._held) this._held = { x: at.x, z: at.z };
      if (Math.hypot(at.x - FIND.center.x, at.z - FIND.center.z) > FIND.pullOut
        && Math.hypot(at.x - this._held.x, at.z - this._held.z) > FIND.pullOut / 2) this._crack(at);
    },
  };
}

export const pointerBond = createPointerBond();

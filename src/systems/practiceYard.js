// The Helios Practice Yard runtime — free throwables and a safe crusher beside the
// starter seam, placed from src/data/heliosPracticeYard.js. This system owns the
// rack (spawn / recall / respawn) and the crusher's reaction; it owns nothing else.
//
// What the pilot meets: fly ~800 WU south-east of the opening seat (the yard hail
// says so) into a bounded, charted yard. Five practice bodies wait on the rack —
// three stones, two empty crates — each a real dynamic body the Line can latch,
// swing and throw. The crusher (the ordinary place_crusher_module prop, spawned
// through the world dressing owner exactly as the environmental machinery spawns
// its mouths) eats any practice body released into its mouth and says so; a body
// still on the Line is never eaten, and the crusher carries no damage law at all —
// the yard is the one machine in Helios that cannot hurt you.
//
// Nothing here can enter cargo or the economy: stones carry yieldU 0 and crates
// carry no commodity and no salvage pool, so the mining collector passes over both
// (payloadHasCollectibleContent / _collectPayload in systems/mining.js). Lost,
// shot, crushed or drifted-away bodies are back on the rack after respawnDelayS.
//
// The yard materializes only when the pilot is approaching (materializeRadius),
// so sectors and replays that never come near spawn nothing and pay nothing. The
// hail reaches hailRadius — past the opening seat — so a new pilot hears where
// the yard is before the rack appears.
import { HELIOS_PRACTICE_YARD, practiceYardMouthCenter, practiceYardSlotPos } from '../data/heliosPracticeYard.js';
import { asteroidColliderRadius } from '../data/asteroidColliders.js';
import { deferSectorEnterMaterialization } from '../core/sectorEnterDefer.js';
import { occupantGenerationOf } from '../core/entity.js';

const YARD = HELIOS_PRACTICE_YARD;
const ROCK_TYPE_ID = 'ast_common_rock';
const ROCK_HULL = 500;
const CRATE_HULL = 260;

function finitePos(p) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.z);
}

/** One rack body, spawned fresh at its slot home. Real bodies, no fake hit volume. */
export function practiceYardThrowableSpec(slotDef) {
  const pos = practiceYardSlotPos(slotDef);
  if (slotDef.kind === 'crate') {
    return {
      type: 'payload',
      name: slotDef.name,
      pos: { ...pos }, vel: { x: 0, z: 0 },
      radius: slotDef.radius, mass: slotDef.mass,
      hull: CRATE_HULL, hullMax: CRATE_HULL, collides: true,
      homeSectorId: YARD.sectorId,
      physicsBody: { dynamic: true, radius: slotDef.radius, mass: slotDef.mass },
      data: {
        practiceYard: true, practiceYardSlot: slotDef.slot,
        masslineTetherable: true,
        // Custody-only physical body: no commodityId, no amount, no salvagePool —
        // the cargo collector's collectible-content gate refuses it outright.
        physicalCustodyOnly: true,
        authoredPayloadAssetId: 'pod_cargo_container',
        runtimeOwner: 'practiceYard',
        homeSectorId: YARD.sectorId,
        scanLabel: 'Practice crate · empty · free',
      },
    };
  }
  return {
    type: 'asteroid',
    name: slotDef.name,
    pos: { ...pos }, vel: { x: 0, z: 0 },
    radius: slotDef.radius, mass: slotDef.mass,
    hull: ROCK_HULL, hullMax: ROCK_HULL, collides: true,
    homeSectorId: YARD.sectorId,
    physicsBody: { dynamic: true, radius: asteroidColliderRadius(ROCK_TYPE_ID, slotDef.radius), mass: slotDef.mass },
    data: {
      typeId: ROCK_TYPE_ID, size: slotDef.radius, tier: 1, tierCap: 1,
      oreHP: ROCK_HULL, oreHPMax: ROCK_HULL,
      yieldU: 0, pctEjected: 0, respawnSec: 0,
      practiceYard: true, practiceYardSlot: slotDef.slot,
      masslineTetherable: true,
      runtimeOwner: 'practiceYard',
      homeSectorId: YARD.sectorId,
      scanLabel: 'Practice stone · free · latch, swing, release',
    },
  };
}

export function createPracticeYard() {
  return {
    name: 'practiceYard',
    init(ctx) {
      this.destroy();
      this.state = ctx.state;
      this.bus = ctx.bus;
      this.registry = ctx.registry || null;
      this.helpers = ctx.helpers || {};
      this._unsubs = [];
      this._slots = new Map();
      for (const def of YARD.throwables) {
        this._slots.set(def.slot, { def, entity: null, generation: null, respawnAtS: null, crushed: 0 });
      }
      this._materialized = false;
      this._hailed = false;
      this._arrived = false;
      this._crusherPropId = null;
      this._lastCrushSayS = -Infinity;
      const on = (event, fn) => {
        const off = this.bus?.on?.(event, fn);
        if (typeof off === 'function') this._unsubs.push(off);
      };
      const seam = () => {
        this._hailed = false;
        this._arrived = false;
        this._lastCrushSayS = -Infinity;
      };
      on('sector:enter', (p) => {
        seam();
        if (deferSectorEnterMaterialization(this.state, p, this._cookProvider)) return;
        this._sync();
      });
      this._cookProvider = () => { this._sync(); };
      (this.helpers.sectorCookProviders || (this.helpers.sectorCookProviders = [])).push(this._cookProvider);
      on('save:loaded', () => { seam(); this._rebind(); this._sync(); });
      on('game:newGame', () => { seam(); this._sync(); });
      on('game:new', () => { seam(); this._sync(); });
      on('sector:exit', () => { this._drop(); seam(); });
      on('save:restoring', () => { this._drop(); seam(); });
      this._sync();
    },
    destroy() {
      for (const off of this._unsubs || []) off();
      this._unsubs = [];
      const providers = this.helpers?.sectorCookProviders;
      if (Array.isArray(providers)) {
        const i = providers.indexOf(this._cookProvider);
        if (i >= 0) providers.splice(i, 1);
      }
      const queue = this.state?.render?.deferredEnterMaterializers;
      if (Array.isArray(queue)) {
        for (let i = queue.length - 1; i >= 0; i--) {
          if (queue[i] && queue[i].provider === this._cookProvider) queue.splice(i, 1);
        }
      }
      this._cookProvider = null;
      this._removeOwned();
      this._materialized = false;
      this._hailed = false;
      this._arrived = false;
    },
    _now(state) {
      const s = state || this.state;
      return Number.isFinite(s?.simTime) ? s.simTime : Math.max(0, Number(s?.tick) || 0) / 60;
    },
    _inScope(state) {
      const s = state || this.state;
      if (!s || s.mode !== 'flight') return false;
      if (s.world?.currentSectorId !== YARD.sectorId) return false;
      const run = s.run;
      return !run || !run.kind || run.kind === 'adventure' || run.kind === 'campaign';
    },
    _player(state) {
      const s = state || this.state;
      const p = s?.entities?.get?.(s.playerId);
      return p && p.alive !== false && finitePos(p.pos) ? p : null;
    },
    _nearYard(state) {
      const p = this._player(state);
      if (!p) return false;
      return Math.hypot(p.pos.x - YARD.center.x, p.pos.z - YARD.center.z) <= YARD.materializeRadius;
    },
    _withinHailRadius(state) {
      const p = this._player(state);
      if (!p) return false;
      return Math.hypot(p.pos.x - YARD.center.x, p.pos.z - YARD.center.z) <= YARD.hailRadius;
    },
    _fireHailOnce() {
      if (this._hailed) return;
      this._hailed = true;
      this._say('practiceYard_hail', YARD.hail.sender, YARD.hail.text, 12);
    },
    _hailIfInRange(state) {
      if (!this._hailed && this._withinHailRadius(state)) this._fireHailOnce();
    },
    _say(id, sender, text, ttl = 8) {
      this.bus?.emit?.('comms:popup', { id, sender, category: 'traffic', text, ttl, persist: false });
    },
    _live(slot) {
      const e = slot.entity;
      if (!e || e.alive === false || !finitePos(e.pos)) return null;
      const s = this.state;
      if (s?.entities && typeof s.entities.get === 'function' && s.entities.get(e.id) !== e) return null;
      if (slot.generation != null && occupantGenerationOf(e) !== slot.generation) return null;
      return e;
    },
    _removeEntity(e) {
      if (!e) return;
      if (typeof this.helpers?.removeEntity === 'function') this.helpers.removeEntity(e.id);
      else e.alive = false;
    },
    _removeOwned() {
      for (const slot of this._slots?.values() || []) {
        if (slot.entity) this._removeEntity(slot.entity);
        slot.entity = null;
        slot.generation = null;
        slot.respawnAtS = null;
      }
      // The crusher prop is a world dressing row: the world reaps it with the
      // sector visit (same lifetime as the environmental machinery mouths).
      this._crusherPropId = null;
    },
    _drop() {
      this._removeOwned();
      this._materialized = false;
    },
    /** Adopt any practice bodies a save restore brought back, by slot stamp. */
    _rebind() {
      const s = this.state;
      if (!s || !this._slots) return;
      for (const e of s.entityList || []) {
        if (!e || e.alive === false || e.data?.practiceYard !== true) continue;
        const slot = this._slots.get(e.data.practiceYardSlot);
        if (!slot || slot.entity) continue;
        if (s.entities && typeof s.entities.get === 'function' && s.entities.get(e.id) !== e) continue;
        slot.entity = e;
        slot.generation = occupantGenerationOf(e);
        slot.respawnAtS = null;
      }
    },
    _sync() {
      if (!this._inScope() || !this._nearYard()) {
        if (this._materialized) this._drop();
        return;
      }
      this._materialize();
    },
    _materialize() {
      const first = !this._materialized;
      this._materialized = true;
      this._ensureCrusherProp();
      this._housekeep(this._now());
      if (first) this._fireHailOnce();
    },
    _ensureCrusherProp() {
      if (this._crusherPropId != null) return;
      const world = this.registry && typeof this.registry.get === 'function'
        ? this.registry.get('world') : null;
      const active = this.state?.world?.activeSector;
      const sector = this.state?.world?.sectors?.[YARD.sectorId];
      if (!world || typeof world._spawnPlaceProp !== 'function' || !active || !sector) return;
      if (!Array.isArray(active.dressing)) return; // bare sector bag: no visit to dress
      const existing = active.dressing.find((row) => row.environmentalMachineryId === YARD.crusher.id);
      if (existing) { this._crusherPropId = existing.id; return; }
      const ent = world._spawnPlaceProp(active, sector, YARD.crusher.placeId, { ...YARD.crusher.pos }, {
        rot: YARD.crusher.rot,
        name: YARD.crusher.name,
        radius: YARD.crusher.visualRadius,
        worldOneOff: true,
      });
      if (ent && ent.id != null) {
        this._crusherPropId = ent.id;
        const row = active.dressing.find((item) => item.id === ent.id);
        if (row) row.environmentalMachineryId = YARD.crusher.id;
      }
    },
    _spawnSlot(slot) {
      const spawn = this.helpers?.spawnEntity;
      if (typeof spawn !== 'function') return;
      const ent = spawn(practiceYardThrowableSpec(slot.def));
      if (!ent || ent.id == null) return;
      slot.entity = ent;
      slot.generation = occupantGenerationOf(ent);
      slot.respawnAtS = null;
    },
    _housekeep(now) {
      for (const slot of this._slots.values()) {
        if (this._live(slot)) continue;
        if (slot.entity) { // died or vanished since last tick: schedule the rack return
          slot.entity = null;
          slot.generation = null;
          if (slot.respawnAtS == null) slot.respawnAtS = now + YARD.respawnDelayS;
        }
        if (slot.respawnAtS == null || now >= slot.respawnAtS) this._spawnSlot(slot);
      }
    },
    _heldByPlayer(state, body) {
      const tether = state?.player?.tether;
      return !!tether && tether.active === true && tether.targetId != null
        && String(tether.targetId) === String(body.id);
    },
    _retire(slot, now) {
      const e = slot.entity;
      slot.entity = null;
      slot.generation = null;
      slot.respawnAtS = now + YARD.respawnDelayS;
      if (e) this._removeEntity(e);
    },
    _crushCheck(state, now) {
      const mouth = practiceYardMouthCenter();
      const mr = YARD.crusher.mouthRadius;
      for (const slot of this._slots.values()) {
        const body = this._live(slot);
        if (!body) continue;
        if (this._heldByPlayer(state, body)) continue; // still on the Line: never eaten
        const dMouth = Math.hypot(body.pos.x - mouth.x, body.pos.z - mouth.z);
        if (dMouth <= mr) {
          const at = { x: body.pos.x, z: body.pos.z };
          this._retire(slot, now);
          slot.crushed += 1;
          this.bus?.emit?.('audio:cue', { id: 'crusher_bite', position: at, gain: 0.6 });
          if (now - this._lastCrushSayS >= 3) {
            this._lastCrushSayS = now;
            this._say(`practiceYard_crushed_${Math.round(now * 10)}`, YARD.crusher.name, YARD.crushedLine, 5);
          }
          continue;
        }
        const dYard = Math.hypot(body.pos.x - YARD.center.x, body.pos.z - YARD.center.z);
        if (dYard > YARD.recallRadius) this._retire(slot, now); // drifted out of the yard
      }
    },
    diagnostics() {
      let live = 0;
      let crushed = 0;
      for (const slot of this._slots?.values() || []) {
        if (this._live(slot)) live += 1;
        crushed += slot.crushed;
      }
      return Object.freeze({
        materialized: this._materialized === true,
        liveThrowables: live,
        crushed,
        crusherPropId: this._crusherPropId,
      });
    },
    update(dt, state) {
      const s = state || this.state;
      if (!s) return;
      if (!this._inScope(s)) {
        if (this._materialized) this._drop();
        return;
      }
      if (!this._nearYard(s)) {
        // Beyond the rack but within earshot (the opening seat sits here):
        // hail once, spawn nothing.
        this._hailIfInRange(s);
        if (this._materialized) this._drop();
        return;
      }
      const now = this._now(s);
      if (!this._materialized) this._materialize();
      else this._ensureCrusherProp();
      this._housekeep(now);
      this._crushCheck(s, now);
      if (!this._arrived) {
        const p = this._player(s);
        if (p && Math.hypot(p.pos.x - YARD.center.x, p.pos.z - YARD.center.z) <= YARD.radius) {
          this._arrived = true;
          this._say('practiceYard_arrival', YARD.name, YARD.arrivalLine, 9);
        }
      }
    },
  };
}

export const practiceYard = createPracticeYard();

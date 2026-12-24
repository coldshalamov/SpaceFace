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
      this._trial = null;
      this.state = ctx.state;
      this.bus = ctx.bus;
      this.registry = ctx.registry || null;
      this.helpers = ctx.helpers || {};
      this._unsubs = [];
      this._slots = new Map();
      for (const def of YARD.throwables) {
        this._slots.set(def.slot, { def, entity: null, generation: null, respawnAtS: null, crushed: 0 });
      }
      this._targets = new Map(YARD.drills.map(def => [def.id, { def, entity: null, start: null, hits: 0, respawnAt: 0 }]));
      this._boardPropId = null;
      this._boardNearby = false;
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
        this._trial = null;
        this._hailed = false;
        this._arrived = false;
        this._lastCrushSayS = -Infinity;
      };
      on('entity:killed', (p) => this._targetKilled(p));
      on('dock:undocked', p => {
        this._trial = null;
        if (!p?.committed || !Object.hasOwn(YARD.trials, p.practiceTrial)
          || this.state.world?.currentSectorId !== YARD.sectorId) return;
        this._trial = { layout: YARD.trials[p.practiceTrial], job: this.state.ui?.trackedMissionId, pending: true };
        this._arrived = false;
        this._hailed = true;
      });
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
      return !run || !run.kind || run.phase === 'inactive' || run.kind === 'adventure' || run.kind === 'campaign';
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
      for (const target of this._targets?.values() || []) {
        if (target.entity) this._removeEntity(target.entity);
        target.entity = null; target.start = null; target.hits = 0; target.respawnAt = 0;
      }
      this._boardPropId = null;
      this._boardNearby = false;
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
      this._ensureBoardProp();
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
    _ensureBoardProp() {
      if (this._boardPropId != null) return;
      const world = this.registry?.get?.('world');
      const active = this.state?.world?.activeSector;
      const sector = this.state?.world?.sectors?.[YARD.sectorId];
      if (!world?._spawnPlaceProp || !Array.isArray(active?.dressing) || !sector) return;
      const existing = active.dressing.find(row => row.environmentalMachineryId === 'practice_records_board');
      if (existing) { this._boardPropId = existing.id; return; }
      const pos = { x: YARD.center.x + YARD.board.offset.x, z: YARD.center.z + YARD.board.offset.z };
      const ent = world._spawnPlaceProp(active, sector, 'place_station_billboard', pos,
        { name: 'Practice Records Board', radius: 10, worldOneOff: true });
      if (ent?.id != null) {
        this._boardPropId = ent.id;
        const row = active.dressing.find(item => item.id === ent.id);
        if (row) row.environmentalMachineryId = 'practice_records_board';
      }
    },
    _finishTrial(hit = true) {
      const trial = this._trial;
      if (!trial || trial.done) return;
      trial.done = true;
      const s = this.state;
      const wp = s.nav?.waypoint;
      // Leave an unrelated chart selection untouched. Refresh the same job silently,
      // never re-accept or restart it through the player's retry action.
      if (trial.job && s.ui?.trackedMissionId === trial.job && (!wp || wp.label === YARD.name)) {
        this.registry?.get?.('missions')?.trackMission?.(trial.job, { silent: true });
      }
      if (hit) this._say('practiceYard_trial', YARD.name, 'That works. Stay for another shot or fly on.', 5);
    },
    _targetKilled(event) {
      for (const target of this._targets.values()) {
        if (!target.entity || target.entity.id !== event?.id) continue;
        target.entity = null;
        const now = this._now();
        target.respawnAt = now + 2;
        if (this._trial) { this._finishTrial(); return; }
        if (target.start == null) target.start = now;
        target.hits += 1;
        if (target.hits >= YARD.drillTargets) {
          const seconds = Math.round((now - target.start) * 10) / 10;
          const player = this.state.player;
          if (!player.practiceYard || typeof player.practiceYard !== 'object') player.practiceYard = { best: {} };
          const best = player.practiceYard.best || (player.practiceYard.best = {});
          const previous = best[target.def.id];
          if (!previous || seconds < previous.seconds) best[target.def.id] = { seconds, count: target.hits };
          this._say('practiceYard_result', 'Practice Records Board',
            `${target.def.name}: ${target.hits} targets in ${seconds.toFixed(1)}s. Best: ${best[target.def.id].seconds.toFixed(1)}s.`, 8);
          target.start = null; target.hits = 0;
        }
        return;
      }
    },
    _updateTargets(now, dt) {
      let i = 0;
      for (const target of this._targets.values()) {
        const def = target.def;
        const offset = this._trial?.layout.offsets[i++];
        let e = target.entity;
        if (e && (e.alive === false || this.state.entities?.get?.(e.id) !== e)) {
          target.entity = null; target.respawnAt = now + 2; e = null;
        }
        if (!e && now >= target.respawnAt) {
          const course = offset ? 'Free mass' : def.name;
          e = this.helpers?.spawnEntity?.({
            type: 'drone', team: 2, name: `Practice drone — ${course}`,
            pos: { x: YARD.center.x + (offset ? offset[0] : def.offset.x),
              z: YARD.center.z + (offset ? offset[1] : def.offset.z) },
            vel: { x: 0, z: 0 }, radius: 9, mass: 30, hull: 35, hullMax: 35,
            collides: true, physicsBody: { dynamic: true, radius: 9, mass: 30 },
            data: { kind: 'practice_target', practiceYardTarget: def.id, homeSectorId: YARD.sectorId,
              scanLabel: `Practice drone · ${course} · harmless` },
          });
          target.entity = e || null;
        }
        if (!e) continue;
        if (offset) {
          // Motors off. Momentum belongs to the shot or Line until this drone leaves the rack.
          const dx = e.pos.x - YARD.center.x - offset[0], dz = e.pos.z - YARD.center.z - offset[1];
          if (dx * dx + dz * dz >= 30 * 30) this._finishTrial();
          if (dx * dx + dz * dz > YARD.recallRadius * YARD.recallRadius) {
            this._removeEntity(e);
            target.entity = null;
            target.respawnAt = now + 2;
          }
          continue;
        }
        // Follow a circular course with bounded corrective thrust through the physics owner.
        const phase = now * def.speed / 55;
        const x = YARD.center.x + def.offset.x + Math.cos(phase) * 55;
        const z = YARD.center.z + def.offset.z + Math.sin(phase) * 55;
        const vx = -Math.sin(phase) * def.speed + (x - e.pos.x) * 0.8;
        const vz = Math.cos(phase) * def.speed + (z - e.pos.z) * 0.8;
        const physics = this.helpers?.combatPhysics;
        if (physics?.applyImpulse && dt > 0) {
          physics.applyImpulse({ entityId: e.id, impulse: { x: (vx - e.vel.x) * 30 * Math.min(1, dt * 3), z: (vz - e.vel.z) * 30 * Math.min(1, dt * 3) },
            reason: 'practice_course', tick: this.state.tick });
        }
      }
    },
    _readBoard(state) {
      const p = this._player(state);
      const x = YARD.center.x + YARD.board.offset.x, z = YARD.center.z + YARD.board.offset.z;
      const near = !!p && Math.hypot(p.pos.x - x, p.pos.z - z) <= YARD.board.readRadius;
      if (near && !this._boardNearby) {
        const best = state.player?.practiceYard?.best || {};
        const lines = YARD.drills.map(def => {
          const record = best[def.id];
          return record && Number.isFinite(record.seconds) ? `${def.name}: ${record.count} in ${record.seconds.toFixed(1)}s` : `${def.name}: no record`;
        });
        this._say('practiceYard_board', 'Practice Records Board', lines.join(' · '), 12);
      }
      this._boardNearby = near;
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
    hasWork(state) { return this._materialized || this._inScope(state); },
    update(dt, state) {
      const s = state || this.state;
      if (!s) return;
      if (!this._inScope(s)) {
        if (this._materialized) this._drop();
        return;
      }
      if (this._trial?.pending && !s.ui?.docked) {
        this._trial.pending = false;
        this.bus.emit('ui:setCourse', { pos: { ...YARD.center }, sectorId: YARD.sectorId,
          label: YARD.name, arrivalRadius: 150, autopilot: false });
      }
      if (!this._nearYard(s)) {
        if (this._materialized && this._trial) {
          this._finishTrial(false);
          this._trial = null;
        }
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
      this._ensureBoardProp();
      this._updateTargets(now, dt);
      this._readBoard(s);
      if (!this._arrived) {
        const p = this._player(s);
        if (p && Math.hypot(p.pos.x - YARD.center.x, p.pos.z - YARD.center.z) <= YARD.radius) {
          this._arrived = true;
          this._say('practiceYard_arrival', YARD.name, this._trial?.layout.cue || YARD.arrivalLine, 9);
        }
      }
    },
  };
}

export const practiceYard = createPracticeYard();

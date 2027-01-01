// SWARM-BOSSES-1 — the five late champions' authored tricks, run as one sim system.
//
// Doc 12 gives every late boss ONE trick and one physical answer. The rotation row names the
// champion and its score; src/data/swarmBossTricks.js holds the words and the pure numbers.
// This system is the only writer of the per-fight trick state:
//
//   10 Corsair Wing      stamps one squad id / 60 WU spacing / one focus on the five raiders;
//                        a tie between them or a body through the formation breaks every slot
//                        inside two seconds of sim clock, and the break holds four;
//                        a downed raider leaves heavy chunks.
//   15 Mirrorjaw Foreman stamps the 3x thrown-body collision response. The copy of the last
//                        GUN is recorded by the fight owner (capitalBossEncounters) because it
//                        owns the score record the mirror_echo beat asks at fire time.
//   20 The Yardmaster    stamps the timed core opening; a container arriving at 90 WU/s or more
//                        staggers the crane for exactly three seconds; the course's own
//                        freight reversals are answered as the crane's lane throws.
//   25 The Anvil         stamps the 8 % gun response and routes thrown-body momentum damage on
//                        contact, scaled by mass x closing speed.
//   30 The Forge Regent  feeds through two committed nozzles and opens the four-second overheat
//                        crack in stage three.
//
// Determinism: state.tick / state.simTime only; every body list walk is in entity-list order.
// Nothing here is persisted — a save mid-fight re-arms from the live wave and hull next tick.

import { finite } from '../core/math.js';
import { setEntityDoctrine } from '../ai/doctrine.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { occupantGenerationOf } from '../core/entity.js';
import { queryNearbyEntities } from '../core/spatialQuery.js';
import { readPlayerAssistChain } from '../combat/impulseKernel.js';
import { feedRegentNozzle } from '../combat/capitalBossScore.js';
import { wrapAngle } from '../combat/capitalBossGeometry.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import {
  SWARM_BOSS_TRICKS,
  CORSAIR_WING_BREAK_TICKS,
  CORSAIR_WING_LINEUP_TICKS,
  CORSAIR_WING_VOLLEY_TICKS,
  CORSAIR_WING_REFORM_TICKS,
  CORSAIR_WING_CHUNKS_PER_DEATH,
  CORSAIR_WING_CHUNK_MASS_T,
  CORSAIR_WING_CHUNK_RADIUS_WU,
  CORSAIR_WING_SCATTER_SPEED_WU_S,
  CORSAIR_WING_SPACING_WU,
  MIRRORJAW_COLLISION_MULT,
  YARDMASTER_CONTAINER_SPEED_WU_S,
  YARDMASTER_CORE_MULT,
  YARDMASTER_STAGGER_TICKS,
  ANVIL_CONTACT_REPEAT_TICKS,
  ANVIL_GUN_DAMAGE_MULT,
  ANVIL_SEAM_DAMAGE_MULT,
  ANVIL_SEAM_HALF_WIDTH_RAD,
  REGENT_CRACK_PERIOD_TICKS,
  REGENT_DRAG_INTERVAL_TICKS,
  REGENT_DRAG_RADIUS_WU,
  REGENT_FIRST_CRACK_DELAY_TICKS,
  REGENT_WEAK_SPOT_MULT,
  REGENT_RETURN_MIN_SPEED, REGENT_RETURN_FULL_SPEED, REGENT_RETURN_HULL_FRACTION,
  anvilThrownDamage,
  regentDragImpulse,
  regentStageFor,
  swarmBossTrickFor,
  weaponBurst,
  yardmasterStaggerTicks,
} from '../data/swarmBossTricks.js';
import { runBossFor } from './survivalCircuit.js';
import { isSwarmRuleset } from './survivalSwarm.js';

function simTimeOf(state) {
  return Number.isFinite(state && state.simTime)
    ? state.simTime
    : Math.max(0, Number(state && state.tick) || 0) / 60;
}

function tickOf(state) {
  return Number.isInteger(state && state.tick) ? state.tick : 0;
}

function liveSwarmRun(state) {
  const run = state && state.run;
  if (!run || typeof run !== 'object' || Array.isArray(run)) return null;
  if (run.kind !== 'survival') return null;
  if (run.phase === 'inactive' || run.phase === 'ended') return null;
  if (!isSwarmRuleset(run.ruleset)) return null;
  return run;
}

function entityAt(state, id) {
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  const entity = state.entities.get(id) || null;
  return entity && entity.alive !== false ? entity : null;
}

function cohortBody(entity) {
  return !!(entity && entity.alive !== false && entity.data
    && entity.data.runCohort === 'survival');
}

function isContainerBody(entity) {
  if (!entity || !entity.data) return false;
  return entity.type === 'container'
    || entity.data.freightString != null
    || entity.data.roomOwner === 'survival-freight';
}

const LOOSE_DRAG_TYPES = new Set([
  'asteroid', 'wreck', 'debris', 'payload', 'container', 'pickup', 'mine',
]);

// The opening extends to the hull, inside the blast's harmless inner radius. Resolve
// the nozzle against the current mouth and the locked bearings of the warning.
function intakeNozzle(cast, boss, pos) {
  const dx = pos.x - boss.pos.x, dz = pos.z - boss.pos.z;
  const heading = Math.atan2(dz, dx);
  for (let i = 0; i < cast.shapes.length; i++) {
    const s = cast.shapes[i];
    if (dx * dx + dz * dz <= s.outer * s.outer &&
      Math.abs(wrapAngle(heading - s.heading)) <= s.halfAngle + 1e-8) return i;
  }
  return -1;
}

function regentFeedBody(body, state) {
  if (!body?.pos || body.alive === false || body.id === state.playerId ||
      body.data?.boss || body.data?.missionTag === 'capital_boss' || body.physicsBody?.dynamic === false) return false;
  if (LOOSE_DRAG_TYPES.has(body.type)) return true;
  return body.type === 'ship' && cohortBody(body) && body.hull > 0 &&
    body.data.runWave === state.run.wave && !!readPlayerAssistChain(body, state, { observeOnly: true });
}

function relativeSpeed(a, b) {
  const ax = finite(a && a.vel && a.vel.x);
  const az = finite(a && a.vel && a.vel.z);
  const bx = finite(b && b.vel && b.vel.x);
  const bz = finite(b && b.vel && b.vel.z);
  return Math.hypot(ax - bx, az - bz);
}

/** The stage the Forge Regent is in, from its live fight record when one exists. */
/** The Anvil seam is open only inside the rivet_sweep recovery window (the fight
 *  record's own recovery clock, same read as the Iron Maw jaw) and only for a
 *  contact arriving in the stern quarter. Heading follows the capital-boss
 *  convention: forward is (cos rot, sin rot), so the stern bearing is rot + π. */
function anvilSeamOpen(state, boss, payload, body) {
  const fight = regentFightOf(state, boss.id);
  const recovery = fight?.recovery;
  if (!fight || fight.phase !== 'recovery' || !recovery || recovery.cancelled
    || recovery.beatId !== 'rivet_sweep') return false;
  const duration = Number.isFinite(recovery.durationTicks) && recovery.durationTicks > 0
    ? recovery.durationTicks : 180;
  if (!(Number.isFinite(fight.clock) && Number.isFinite(recovery.startedAt)
    && fight.clock - recovery.startedAt < duration)) return false;
  const at = payload?.pos && Number.isFinite(payload.pos.x) && Number.isFinite(payload.pos.z)
    ? payload.pos : body?.pos;
  if (!at || !boss?.pos) return false;
  const dx = at.x - boss.pos.x, dz = at.z - boss.pos.z;
  if (!(dx * dx + dz * dz > 0)) return false;
  let diff = Math.atan2(dz, dx) - (finite(boss.rot, 0) + Math.PI);
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  return Math.abs(diff) <= ANVIL_SEAM_HALF_WIDTH_RAD + 1e-9;
}

function regentFightOf(state, bossId) {
  const fights = state && state.capitalBossEncounters && state.capitalBossEncounters.fights;
  if (!fights || typeof fights !== 'object') return null;
  for (const key of Object.keys(fights)) {
    const fight = fights[key];
    if (fight && fight.bossId === bossId && fight.terminal == null) return fight;
  }
  return null;
}

export const swarmBossTricks = {
  name: 'swarmBossTricks',
  id: 'swarmBossTricks',

  init(ctx) {
    this.ctx = ctx;
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this._unsubs = [];
    this._reset();
    const on = (event, fn) => {
      if (this.bus && typeof this.bus.on === 'function') this._unsubs.push(this.bus.on(event, fn));
    };
    on('run:wavePlanned', (p) => this._onWavePlanned(p));
    on('run:waveStarted', (p) => this._onWaveStarted(p));
    on('run:waveCleared', p => {
      if (this._trick?.kind === 'formation' && this._wingScattered && p?.wave === this._wave) {
        this._emit('swarmBoss:wingCleared', { wave: this._wave, bossId: this._trick.id });
      }
      this._teardown();
    });
    on('run:ended', () => this._teardown());
    on('run:started', () => this._teardown());
    on('save:loaded', () => this._rearmFromRun());
    on('entity:spawned', (p) => this._onEntitySpawned(p));
    on('entity:killed', (p) => this._onEntityKilled(p));
    on('entity:destroyed', (p) => this._onEntityDestroyed(p));
    on('tether:latched', (p) => this._onTetherLatched(p));
    on('physics:impact', (p) => this._onPhysicsImpact(p));
    on('combat:damage', (p) => this._onCombatDamage(p));
    on('capitalBoss:actChanged', (p) => this._onActChanged(p));
    on('freight:reverseRequested', (p) => this._onFreightReverse(p));
  },

  destroy() {
    this._teardown();
    for (const off of this._unsubs || []) {
      if (typeof off === 'function') { try { off(); } catch { /* unsubscribe is best-effort */ } }
    }
    this._unsubs = [];
  },

  newGame() {
    this._teardown();
  },

  // ---- lifecycle ---------------------------------------------------------------------------

  _reset() {
    this._wave = 0;
    this._trick = null;
    this._boss = null;
    this._bossStamped = false;
    this._wing = [];
    this._wingIds = new Set();
    this._scanMissList = null;
    this._scanMissLength = -1;
    this._wingNextSlot = 0;
    this._wingPassEnd = 0;
    this._wingVolleyStarted = false;
    this._wingBrokenUntil = 0;
    this._wingBroken = false;
    this._wingScattered = false;
    this._chunkLedger = new Set();
    this._craneDir = 1;
    this._craneStaggerUntil = 0;
    this._craneStaggerOpen = false;
    this._regentStage = 0;
    this._regentLastDrag = -Infinity;
    this._intakeCandidates = [];
    this._regentCrackOpen = false;
    this._regentNextCrackAt = Infinity;
    this._regentLastCrackEnd = 0;
    this._returnedCrown = null;
    this._lastMirrorWeapon = null;
    this._anvilHitKey = null;
    this._anvilHitTick = -Infinity;
  },

  _teardown() {
    this._endWingPass();
    this._reset();
  },

  _onWavePlanned(payload) {
    const run = liveSwarmRun(this.state);
    if (!run) { this._reset(); return; }
    const wave = payload && Number.isInteger(payload.wave) ? payload.wave : run.wave;
    const boss = runBossFor(run, wave);
    const trick = boss ? swarmBossTrickFor(boss.id) : null;
    this._reset();
    if (!trick) return;
    this._wave = wave;
    this._trick = trick;
  },

  _onWaveStarted(payload) {
    const run = liveSwarmRun(this.state);
    const trick = this._trick;
    if (!run || !trick) return;
    const wave = payload && Number.isInteger(payload.wave) ? payload.wave : run.wave;
    // The trick follows the ROW, not the authored course number: corsair_wing returns at the
    // deep decade waves and still flies one formation. `trick.wave` is only its identity.
    if (wave !== this._wave) return;
    this._refreshBodies();
  },

  /** A save in a live boss round re-derives everything it can from the live bodies. */
  _rearmFromRun() {
    this._reset();
    const run = liveSwarmRun(this.state);
    if (!run) return;
    const wave = Number.isInteger(run.wave) ? run.wave : 0;
    const boss = runBossFor(run, wave);
    const trick = boss ? swarmBossTrickFor(boss.id) : null;
    if (!trick) return;
    this._wave = wave;
    this._trick = trick;
    this._refreshBodies();
  },

  update(_dt, state) {
    const st = state || this.state;
    if (!st || !this._trick) return;
    const run = liveSwarmRun(st);
    if (!run || run.wave !== this._wave) { this._teardown(); return; }
    this._refreshBodies();
    const trick = this._trick;
    if (trick.kind === 'formation') this._stepFormation(st);
    else if (trick.kind === 'crane') this._stepCrane(st);
    else if (trick.kind === 'regent') this._stepRegent(st);
  },

  // ---- body discovery / stamps -------------------------------------------------------------

  _refreshBodies() {
    const st = this.state;
    const trick = this._trick;
    if (!st || !trick) return;
    if (trick.kind === 'formation') {
      // A new member is stamped by its spawn receipt; the sweep only matters when a save or a
      // restore left the wing list empty. A sweep that found nobody is not repeated while the
      // entity list keeps its identity and length: a pushed body changes the length, and a
      // real spawn also arrives on its receipt, so neither is missed. A same-length swap
      // with no receipt would slip this memo; no live producer relies on the sweep catching
      // one — spawns stamp/adopt on receipt and _reset clears the memo on every arm.
      if (this._wingNextSlot === 0 && !this._scanMissCurrent(st)) this._refreshWing(st);
      return;
    }
    if (this._boss && this._boss.alive !== false) {
      this._stampBoss(this._boss);
      return;
    }
    this._boss = null;
    if (this._scanMissCurrent(st)) return;
    for (const entity of st.entityList || []) {
      if (!cohortBody(entity)) continue;
      if (!entity.data || entity.data.missionTag !== 'capital_boss') continue;
      if (!trick.enemyIds.includes(entity.data.lootTableId)) continue;
      this._boss = entity;
      this._stampBoss(entity);
      break;
    }
    if (this._boss) this._scanMissList = null;
    else this._markScanMiss(st);
  },

  _stampBoss(boss) {
    const trick = this._trick;
    if (!boss || !boss.data || !trick) return;
    boss.data.swarmBossTrick = trick.id;
    if (trick.kind === 'mirror') {
      boss.data.collisionDamageMult = MIRRORJAW_COLLISION_MULT;
    } else if (trick.kind === 'anvil') {
      boss.data.weaponDamageMult = ANVIL_GUN_DAMAGE_MULT;
    } else if (trick.kind === 'crane') {
      boss.data.swarmWeakSpotMult = YARDMASTER_CORE_MULT;
    } else if (trick.kind === 'regent') {
      boss.data.swarmWeakSpotMult = REGENT_WEAK_SPOT_MULT;
    }
    if (!this._bossStamped) {
      this._bossStamped = true;
      this._emit('swarmBoss:trickArmed', {
        bossId: trick.id, wave: this._wave, kind: trick.kind,
        entityId: boss.id, label: trick.label,
      });
    }
  },

  _refreshWing(st) {
    const trick = this._trick;
    if (!trick) return;
    let found = false;
    for (const entity of st.entityList || []) {
      if (!cohortBody(entity)) continue;
      if (!trick.enemyIds.includes(entity.data.lootTableId)) continue;
      if (Number.isInteger(entity.data.runWave) && entity.data.runWave !== this._wave) continue;
      found = true;
      if (entity.data.swarmBossWing !== trick.id) this._stampWingMember(entity);
    }
    this._collectWing(st);
    if (!found) this._markScanMiss(st);
  },

  _markScanMiss(st) {
    const list = st && st.entityList;
    if (!Array.isArray(list)) return;
    this._scanMissList = list;
    this._scanMissLength = list.length;
  },

  _scanMissCurrent(st) {
    const list = st && st.entityList;
    return Array.isArray(list) && this._scanMissList === list
      && this._scanMissLength === list.length;
  },

  _stampWingMember(entity) {
    const trick = this._trick;
    entity.data = entity.data || {};
    entity.data.swarmBossWing = trick.id;
    entity.data.swarmBossWingWave = this._wave;
    entity.data.swarmBossWingSlot = this._wingNextSlot++;
    entity.data.ai = entity.data.ai || {};
    const ai = entity.data.ai;
    // One squad, one mind: the AI's own squad commander keeps the five on one formation and
    // one focus target. 60 WU spacing is the authored hold distance; 90 is the bound that
    // keeps a member from trailing half a room behind its slot.
    ai.squadId = trick.squadId;
    ai.formation = 'wedge';
    ai.formationSpacing = CORSAIR_WING_SPACING_WU;
    ai.formationBound = 90;
    ai.focusTargetId = this.state && this.state.playerId != null ? this.state.playerId : null;
    entity.data.swarmBossWingBroken = false;
  },

  _collectWing(st) {
    const trick = this._trick;
    if (!trick) return;
    const wing = [];
    for (const entity of st.entityList || []) {
      if (cohortBody(entity) && entity.data.swarmBossWing === trick.id
        && entity.data.swarmBossWingWave === this._wave) wing.push(entity);
    }
    // Entity-list order is the deterministic order; a stable id sort makes two runs equal even
    // if the culling pass rebuilds the list.
    wing.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const entity of wing) {
      const data = entity.data;
      if (!Number.isInteger(data.swarmBossWingSlot)) data.swarmBossWingSlot = this._wingNextSlot;
      this._wingNextSlot = Math.max(this._wingNextSlot, data.swarmBossWingSlot + 1);
    }
    this._wing = wing;
    this._wingIds = new Set(wing.map((entity) => entity.id));
  },

  // Membership after the first collect moves only on spawn/kill receipts, so one
  // receipt admits or drops exactly that body — no entity-list sweep per receipt.
  // Order stays the id order _collectWing's sort produces; a recycled id replaces
  // its dead occupant in place instead of keeping the stale body.
  _admitWingMember(entity) {
    if (!entity || entity.alive === false || !entity.data) return;
    // Base _collectWing admitted only trick-id + current-wave stamps, and
    // _stampWingMember (the sole stamp writer) never re-stamps an id match,
    // so a stale-wave receipt is refused here — and a held member whose wave
    // stamp flipped is ejected — instead of being kept by receipt inertia.
    if (!this._trick || entity.data.swarmBossWing !== this._trick.id
      || entity.data.swarmBossWingWave !== this._wave) {
      this._removeWingMember(entity.id);
      return;
    }
    const data = entity.data;
    if (!Number.isInteger(data.swarmBossWingSlot)) data.swarmBossWingSlot = this._wingNextSlot;
    this._wingNextSlot = Math.max(this._wingNextSlot, data.swarmBossWingSlot + 1);
    const held = this._wing.findIndex((member) => member && member.id === entity.id);
    if (held >= 0) {
      this._wing[held] = entity;
      return;
    }
    let lo = 0, hi = this._wing.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this._wing[mid].id < entity.id) lo = mid + 1; else hi = mid;
    }
    this._wing.splice(lo, 0, entity);
    this._wingIds.add(entity.id);
  },

  _removeWingMember(id) {
    if (!this._wingIds.delete(id)) return false;
    const held = this._wing.findIndex((member) => member && member.id === id);
    if (held >= 0) this._wing.splice(held, 1);
    return true;
  },

  // ---- round 10 · Corsair Wing --------------------------------------------------------------

  _stepFormation(st) {
    if (!this._trick) return;
    if (this._wingPassEnd) {
      const now = tickOf(st);
      if (now >= this._wingPassEnd || this._wing.length < 2) this._endWingPass();
      else if (!this._wingVolleyStarted && this._wing.some(e =>
        e.data?.intent?.fire && now >= e.data.swarmWingPass?.opensAt)) {
        this._wingVolleyStarted = true;
        this._wingPassEnd = now + CORSAIR_WING_VOLLEY_TICKS;
      }
    }
    if (this._wingBroken && tickOf(st) >= this._wingBrokenUntil) this._reformWing();
    // A tie can complete without a fresh tether:latched receipt (a Coupler, a second latch on
    // the same tick). The scan is cheap at five bodies.
    if (!this._wingBroken) this._scanWingTies(st);
  },

  _scanWingTies(st) {
    const wing = this._wing;
    if (wing.length < 2) return false;
    const byId = st.combat && st.combat.attachments && st.combat.attachments.byId;
    if (!byId || typeof byId !== 'object') return false;
    let first;
    for (const key in byId) {
      const attachment = byId[key];
      if (!attachment || attachment.state !== 'active') continue;
      const owner = attachment.ownerId;
      const target = attachment.targetId;
      if (!wing.some(e => e.id === target && e.alive !== false)) continue;
      const tied = owner !== target && wing.some(e => e.id === owner && e.alive !== false);
      if (tied || (first != null && first !== target)) return this._breakWing('tied');
      first = target;
    }
    return false;
  },

  _breakWing(reason) {
    if (this._wingBroken) return false;
    this._endWingPass();
    const st = this.state;
    this._wingBroken = true;
    this._wingBrokenUntil = tickOf(st) + CORSAIR_WING_BREAK_TICKS;
    const ids = [];
    for (const entity of this._wing) {
      if (!entity || entity.alive === false) continue;
      entity.data = entity.data || {};
      entity.data.ai = entity.data.ai || {};
      // A unique squad id per member is the AI owner's own contract for "not a formation":
      // each hull becomes its own one-ship squad and flies its own pursuit.
      entity.data.ai.squadId = `${this._trick.squadId}:broken:${entity.id}`;
      entity.data.ai.formation = 'loose';
      entity.data.ai.formationSpacing = CORSAIR_WING_SPACING_WU;
      entity.data.swarmBossWingBroken = true;
      setEntityDoctrine(entity, {
        activity: { kind: 'attack_run', reason: 'swarm_boss_wing_broken',
          targetId: st && st.playerId != null ? st.playerId : null, anchor: null },
        roe: 'weapons_free',
      });
      ids.push(entity.id);
    }
    const first = !this._wingScattered;
    this._wingScattered = true;
    const center = this._wing.find(e => e.alive !== false)?.pos;
    this._emit('swarmBoss:formationBroken', {
      bossId: this._trick.id, wave: this._wave, reason,
      first, pos: center && { x: center.x, z: center.z },
      memberIds: ids, breakUntilTick: this._wingBrokenUntil,
    });
    this._say(first ? this._trick.breakLine : 'The wing breaks.', 'warn');
    return true;
  },

  _reformWing() {
    if (!this._trick) return;
    this._wingBroken = false;
    const st = this.state;
    for (const entity of this._wing) {
      if (!entity || entity.alive === false || !entity.data) continue;
      entity.data.ai = entity.data.ai || {};
      entity.data.ai.squadId = this._trick.squadId;
      entity.data.ai.formation = 'wedge';
      entity.data.ai.formationSpacing = CORSAIR_WING_SPACING_WU;
      entity.data.ai.formationBound = 90;
      entity.data.swarmBossWingBroken = false;
    }
    this._lineUpWing(st);
    this._emit('swarmBoss:formationReformed', {
      bossId: this._trick.id, wave: this._wave,
      memberIds: this._wing.filter((e) => e && e.alive !== false).map((e) => e.id),
      tick: tickOf(st),
    });
  },

  _endWingPass() {
    if (!this._wingPassEnd) return;
    for (const member of this._wing) if (member.data) delete member.data.swarmWingPass;
    this._wingPassEnd = 0;
    this._wingVolleyStarted = false;
  },

  _lineUpWing(st) {
    const pilot = entityAt(st, st.playerId);
    const survivors = this._wing.filter(e => e.alive !== false && e.pos);
    if (!pilot?.pos || survivors.length < 2) return;
    let x = 0, z = 0;
    for (const member of survivors) { x += member.pos.x; z += member.pos.z; }
    x /= survivors.length;
    z /= survivors.length;
    // Freeze the line perpendicular to the pilot's bearing. Never re-index a dead
    // member's neighbours or follow a pilot who dives through the hole.
    const angle = Math.atan2(pilot.pos.z - z, pilot.pos.x - x);
    const rightX = -Math.sin(angle), rightZ = Math.cos(angle);
    const now = tickOf(st);
    this._wingPassEnd = now + CORSAIR_WING_REFORM_TICKS;
    for (const member of survivors) {
      const offset = (member.data.swarmBossWingSlot - 2) * CORSAIR_WING_SPACING_WU;
      member.data.swarmWingPass = { x: x + offset * rightX, z: z + offset * rightZ,
        angle, rightX, rightZ, opensAt: now + CORSAIR_WING_LINEUP_TICKS, expiresAt: this._wingPassEnd };
    }
    if (survivors.length < 5) this._say('Slip into the gap. Rake either side.');
  },

  _onTetherLatched(payload) {
    if (!this._trick || this._trick.kind !== 'formation' || this._wingBroken) return;
    const targetId = payload && payload.targetId;
    if (targetId == null) return;
    if (!this._wing.some((entity) => entity && entity.id === targetId)) return;
    this._scanWingTies(this.state);
  },

  _spawnWingChunks(body) {
    const helpers = this.helpers || {};
    if (!body || !body.pos || typeof helpers.spawnEntity !== 'function') return [];
    const key = `${this._wave}:${body.id}`;
    if (this._chunkLedger.has(key)) return [];
    this._chunkLedger.add(key);
    const st = this.state;
    const rng = typeof (st && st.rng) === 'function' ? st.rng : null;
    const roll = (lo, hi) => lo + (rng ? rng() : 0.5) * (hi - lo);
    const ids = [];
    for (let i = 0; i < CORSAIR_WING_CHUNKS_PER_DEATH; i += 1) {
      const angle = roll(0, Math.PI * 2);
      const distance = roll(14, 44);
      const kick = roll(4, 12);
      const spec = {
        type: 'wreck',
        team: 2,
        pos: { x: finite(body.pos.x) + Math.cos(angle) * distance,
          z: finite(body.pos.z) + Math.sin(angle) * distance },
        vel: { x: finite(body.vel && body.vel.x) + Math.cos(angle) * kick,
          z: finite(body.vel && body.vel.z) + Math.sin(angle) * kick },
        radius: roll(CORSAIR_WING_CHUNK_RADIUS_WU[0], CORSAIR_WING_CHUNK_RADIUS_WU[1]),
        mass: roll(CORSAIR_WING_CHUNK_MASS_T[0], CORSAIR_WING_CHUNK_MASS_T[1]),
        hull: 260,
        hullMax: 260,
        collides: true,
        rot: finite(body.rot),
        data: {
          tetherable: true,
          masslineTetherable: true,
          physicalRole: 'throw_mass',
          swarmBossChunk: true,
          scanLabel: 'CORSAIR WRECKAGE',
        },
        flags: { persistent: true },
      };
      const spawned = helpers.spawnEntity(spec);
      if (spawned && spawned.id != null) ids.push(spawned.id);
    }
    if (ids.length > 0) {
      this._emit('swarmBoss:chunks', {
        bossId: this._trick ? this._trick.id : 'corsair_wing',
        wave: this._wave, sourceId: body.id, ids, count: ids.length,
      });
    }
    return ids;
  },

  // ---- round 20 · The Yardmaster ------------------------------------------------------------

  _stepCrane(st) {
    const boss = this._boss;
    if (!boss || boss.alive === false) return;
    const now = simTimeOf(st);
    if (this._craneStaggerOpen && now >= this._craneStaggerUntil) {
      this._craneStaggerOpen = false;
      boss.data.swarmWeakSpotUntil = 0;
      this._emit('swarmBoss:staggerEnded', { bossId: this._trick.id, wave: this._wave, tick: tickOf(st) });
    }
  },

  _onFreightReverse(payload) {
    if (!this._trick || this._trick.kind !== 'crane') return;
    if (payload && Number.isInteger(payload.wave) && payload.wave !== this._wave) return;
    this._craneDir = this._craneDir === 1 ? -1 : 1;
    this._emit('swarmBoss:craneDirection', {
      bossId: this._trick.id, wave: this._wave,
      direction: this._craneDir,
      reversal: payload && payload.reversal,
      tick: tickOf(this.state),
    });
    this._say('The crane throws the lane.', 'info');
  },

  _staggerCrane(byBody, speed) {
    const boss = this._boss;
    if (!boss || boss.alive === false || this._craneStaggerOpen) return false;
    const seconds = YARDMASTER_STAGGER_TICKS / 60;
    const now = simTimeOf(this.state);
    this._craneStaggerOpen = true;
    this._craneStaggerUntil = now + seconds;
    boss.data.swarmWeakSpotUntil = this._craneStaggerUntil;
    boss.data.swarmWeakSpotMult = YARDMASTER_CORE_MULT;
    this._emit('swarmBoss:stagger', {
      bossId: this._trick.id, wave: this._wave, cause: 'container',
      byId: byBody && byBody.id != null ? byBody.id : null,
      speedWu: speed, untilSim: this._craneStaggerUntil,
      durationTicks: YARDMASTER_STAGGER_TICKS,
    });
    this._say('The crane comes off its rail.', 'warn');
    return true;
  },

  // ---- round 25 · The Anvil ----------------------------------------------------------------

  _anvilContact(payload) {
    const boss = this._boss;
    if (!boss || boss.alive === false || !payload) return false;
    const bossIsA = payload.aId === boss.id;
    const bossIsB = payload.bId === boss.id;
    if (!bossIsA && !bossIsB) return false;
    const bodyId = bossIsA ? payload.bId : payload.aId;
    if (bodyId == null || bodyId === this.state.playerId) return false;
    // A small ship thrown hard enough to matter dies on this same contact, before this receipt
    // gets here. It still hit, so a dead body counts, as long as it is the one that struck.
    const body = this.state.entities.get(bodyId);
    if (!body || body.id === boss.id) return false;
    const struck = bossIsA ? payload.bGeneration : payload.aGeneration;
    if (struck != null && struck !== occupantGenerationOf(body)) return false;
    // Only a body that physics actually sent at the Anvil: the causal actor is the striker,
    // or the body is authored throw mass. An idle brush is not ammunition.
    const thrown = payload.causalActorId === body.id
      || body.data?.physicalRole === 'throw_mass';
    if (!thrown) return false;
    const speed = Number.isFinite(payload.preSolveClosingSpeed)
      ? payload.preSolveClosingSpeed : relativeSpeed(body, boss);
    const massT = Math.max(0, finite(body.mass, finite(body.physicsBody && body.physicsBody.mass)));
    const baseDamage = anvilThrownDamage({ massT, speedWu: speed, hullMax: boss.hullMax });
    if (!(baseDamage > 0)) return false;
    // The seam (fh2-main-event-anvil): during the rivet_sweep recovery the bow and
    // stern quarters stay open between its two flank sectors. A thrown contact whose
    // bearing on the hull sits within the stern half-width pays the seam multiplier
    // on the capped momentum damage (cap first, then multiply).
    const seam = anvilSeamOpen(this.state, boss, payload, body);
    const damage = seam ? baseDamage * ANVIL_SEAM_DAMAGE_MULT : baseDamage;
    const playerThrown = seam && !!readPlayerAssistChain(body, this.state, { observeOnly: true });
    const key = `${body.id}:${occupantGenerationOf(body)}`;
    const tick = tickOf(this.state);
    if (key === this._anvilHitKey && tick - this._anvilHitTick < ANVIL_CONTACT_REPEAT_TICKS) return false;
    this._anvilHitKey = key;
    this._anvilHitTick = tick;
    let routed = null;
    if (typeof this.helpers.routeCombatDamage === 'function') {
      routed = this.helpers.routeCombatDamage({
        attackerId: this.state.playerId,
        targetId: boss.id,
        packet: scalarHitToDamagePacket({
          damage,
          damageType: 'kinetic',
          pos: body.pos,
          source: { kind: 'thrown_mass', impulseProvenance: 'swarm_anvil_momentum' },
        }),
        origin: { kind: 'thrown_mass', id: body.id },
      });
    }
    this._emit('swarmBoss:anvilHit', {
      bossId: this._trick.id, wave: this._wave, bodyId: body.id,
      massT, speedWu: speed, damage, seam, playerThrown,
      applied: routed && Number.isFinite(routed.totalApplied) ? routed.totalApplied : null,
    });
    return true;
  },

  // ---- round 30 · The Forge Regent ----------------------------------------------------------

  _stepRegent(st) {
    const boss = this._boss;
    if (!boss || boss.alive === false) return;
    const fight = regentFightOf(st, boss.id);
    const hullMax = Math.max(1, finite(boss.hullMax, 1));
    const fraction = Math.max(0, finite(boss.hull, 0)) / hullMax;
    const stage = regentStageFor(fraction);
    if (stage !== this._regentStage) {
      let prior = this._regentStage;
      if (prior === 1 && stage === 3) {
        // Keep the skipped act in the stage receipts without interrupting
        // the actual fight to restart its skipped attack.
        this._emit('swarmBoss:stage', {
          bossId: this._trick.id, wave: this._wave, stage: 2, prior, skipped: true,
          hullFraction: fraction, actIndex: 1, tick: tickOf(st),
        });
        prior = 2;
      }
      this._regentStage = stage;
      if (prior > 0) {
        boss.data.swarmWeakSpotUntil = 0;
        this._regentCrackOpen = false;
        this._regentNextCrackAt = Infinity;
      }
      if (stage === 3) {
        this._regentNextCrackAt = simTimeOf(st) + REGENT_FIRST_CRACK_DELAY_TICKS / 60;
      }
      this._emit('swarmBoss:stage', {
        bossId: this._trick.id, wave: this._wave, stage, prior,
        hullFraction: fraction, actIndex: fight ? fight.actIndex : null,
        tick: tickOf(st),
      });
      if (stage === 2) this._say('The furnace pours back.', 'warn');
      if (stage === 3 && !fight) this._say('The Regent comes out.', 'warn');
    }
    if (fight?.phase === 'tell' && fight.cast?.beatId === 'feed_pull') {
      this._dragRoomToFurnace(st, boss, fight.cast);
    }
    if (stage === 3) this._stepRegentCrack(st, boss);
  },

  _dragRoomToFurnace(st, boss, cast) {
    const tick = tickOf(st);
    if (tick - this._regentLastDrag < REGENT_DRAG_INTERVAL_TICKS) return;
    this._regentLastDrag = tick;
    const ids = [];
    const nearby = queryNearbyEntities(st, boss.pos, REGENT_DRAG_RADIUS_WU, this._intakeCandidates);
    for (const entity of nearby) {
      if (!regentFeedBody(entity, st) || intakeNozzle(cast, boss, entity.pos) < 0) continue;
      const impulse = regentDragImpulse(entity, boss.pos, REGENT_DRAG_INTERVAL_TICKS / 60);
      if (!impulse) continue;
      if (queuePhysicsImpulse(entity, { x: impulse.x, z: impulse.z }, {
        actorId: boss.id, tag: 'forge_intake', appliedTick: tick,
      })) ids.push(entity.id);
    }
    if (ids.length > 0) {
      this._emit('swarmBoss:drag', {
        bossId: this._trick.id, wave: this._wave, stage: this._regentStage,
        ids, count: ids.length, toward: { x: finite(boss.pos.x), z: finite(boss.pos.z) },
        tick,
      });
    }
  },

  _feedRegent(boss, body, impact, bossIsA) {
    const state = this.state;
    if (impact.tick !== state.tick || !(impact.preSolveClosingSpeed > 0) ||
        !regentFeedBody(body, state)) return;
    if (impact.backend === 'rapier-dynamic' &&
      (boss.occupantGeneration !== (bossIsA ? impact.aGeneration : impact.bGeneration) ||
       body.occupantGeneration !== (bossIsA ? impact.bGeneration : impact.aGeneration))) return;
    const fight = regentFightOf(state, boss.id);
    const plate = body.data?.capitalPlate;
    if (fight?.actIndex === 2 && plate?.plateId === 'crown_plate' && plate.fightId === fight.fightId
        && plate.bossId === boss.id && plate.mode === 'swarm' && impact.contactAdmitted === true
        && impact.causalActorId === body.id && impact.preSolveClosingSpeed >= REGENT_RETURN_MIN_SPEED
        && this._returnedCrown !== body && readPlayerAssistChain(body, state, { observeOnly: true })) {
      this._returnedCrown = body;
      const damage = boss.hullMax * REGENT_RETURN_HULL_FRACTION
        * Math.min(1, impact.preSolveClosingSpeed / REGENT_RETURN_FULL_SPEED);
      this._emit('combat:routeDamage', {
        attackerId: state.playerId, targetId: boss.id,
        packet: scalarHitToDamagePacket({ damage, damageType: 'kinetic', pos: impact.pos || body.pos,
          source: { kind: 'thrown_mass', impulseProvenance: 'regent_crown' } }),
        origin: { kind: 'thrown_mass', id: body.id, crownReturn: true },
      });
      this._say('Keep the change.');
      return;
    }
    if (fight?.phase !== 'tell' || fight.cast?.beatId !== 'feed_pull') return;
    const nozzle = intakeNozzle(fight.cast, boss, impact.pos || body.pos);
    if (nozzle < 0) return;
    // This contact belongs to collisionConsequences. Never remove or damage the escort
    // again here, even when more than one solver receipt arrives for the same impact.
    const warning = feedRegentNozzle(fight, nozzle, body.type === 'ship');
    if (!warning) return;
    const jammed = warning.shapes.length === 1 && body.type === 'ship';
    this._emit('capitalBoss:telegraph', {
      type: 'telegraph', fightId: fight.fightId, encounterId: fight.encounterId,
      tick: state.tick, simTime: state.simTime, ...warning,
    });
    this._say(jammed ? 'Nozzle jammed. Cross on the dark side.' : 'Furnace armed. Clear the jets.', 'warn');
  },

  _stepRegentCrack(st, boss) {
    const now = simTimeOf(st);
    if (this._regentCrackOpen) {
      if (now < boss.data.swarmWeakSpotUntil) return;
      this._regentCrackOpen = false;
      boss.data.swarmWeakSpotUntil = 0;
      this._regentNextCrackAt = now + REGENT_CRACK_PERIOD_TICKS / 60;
      this._emit('swarmBoss:crackClosed', {
        bossId: this._trick.id, wave: this._wave, tick: tickOf(st),
      });
      return;
    }
    if (now < this._regentNextCrackAt) return;
    const until = now + 240 / 60;
    this._regentCrackOpen = true;
    boss.data.swarmWeakSpotUntil = until;
    boss.data.swarmWeakSpotMult = REGENT_WEAK_SPOT_MULT;
    this._emit('swarmBoss:crack', {
      bossId: this._trick.id, wave: this._wave,
      opensAtSim: now, untilSim: until, durationTicks: 240,
    });
    this._say('The crown cracks. Hit it.', 'warn');
  },

  // ---- shared receipts ---------------------------------------------------------------------

  _onEntitySpawned(payload) {
    if (!this._trick) return;
    const entity = (payload && payload.entity)
      || entityAt(this.state, payload && payload.id);
    if (!entity || !cohortBody(entity)) return;
    if (this._trick.kind !== 'formation') {
      // Stamp the capital hull on its spawn receipt, before the tick that can fire at it.
      if (!this._boss && entity.data && entity.data.missionTag === 'capital_boss'
        && this._trick.enemyIds.includes(entity.data.lootTableId)) {
        this._boss = entity;
        this._stampBoss(entity);
      }
      return;
    }
    if (!entity.data || !this._trick.enemyIds.includes(entity.data.lootTableId)) return;
    if (Number.isInteger(entity.data.runWave) && entity.data.runWave !== this._wave) return;
    if (entity.data.swarmBossWing !== this._trick.id) this._stampWingMember(entity);
    this._admitWingMember(entity);
  },

  _onEntityKilled(payload) {
    const id = payload && payload.id;
    if (id == null || !this._trick) return;
    if (this._trick.kind === 'formation') {
      if (!this._wing.some((entity) => entity && entity.id === id)) return;
      const body = this.state && this.state.entities && typeof this.state.entities.get === 'function'
        ? this.state.entities.get(id) : null;
      if (body) {
        if (body.data) delete body.data.swarmWingPass;
        this._spawnWingChunks(body);
      }
      this._removeWingMember(id);
    }
  },

  // A budget rollback removes a just-spawned wing raider via removeEntity /
  // _removeEntityAtIndex, which queues entity:destroyed and never emits
  // entity:killed. Membership must drop here too — membership only, no
  // chunks: a rollback is not a kill.
  _onEntityDestroyed(payload) {
    const id = payload && payload.id;
    if (id == null || !this._trick || this._trick.kind !== 'formation') return;
    const held = this._wing.find((entity) => entity && entity.id === id);
    if (!held) return;
    // The receipt queues and ids recycle before it flushes: a stale receipt
    // for a dead occupant must not eject the live replacement holding its id.
    if (payload.entity && held !== payload.entity) return;
    this._removeWingMember(id);
  },

  _onCombatDamage(payload) {
    if (!this._trick || this._trick.kind !== 'mirror') return;
    const boss = this._boss;
    if (!boss || !payload || payload.targetId !== boss.id) return;
    // Only announce a burst the Foreman's score can actually copy. A shield
    // hit must not consume the first warning for that gun's later hull hit.
    if (!(payload.hullDamage > 0) || payload.origin?.kind !== 'weapon') return;
    const weaponId = payload.weaponId || payload.origin.weaponId || payload.origin.id;
    if (typeof weaponId !== 'string' || !weaponId || weaponId === this._lastMirrorWeapon) return;
    const burst = weaponBurst(weaponId);
    if (!(burst?.damage > 0)) return;
    this._lastMirrorWeapon = weaponId;
    this._emit('swarmBoss:mirrorCopied', {
      bossId: this._trick.id, wave: this._wave, weaponId, name: burst.name,
    });
    this._say(`The Foreman mirrors your ${burst.name}.`, 'warn');
  },

  _onActChanged(payload) {
    if (!this._trick) return;
    const boss = this._boss;
    if (!boss || !payload || payload.bossId != null && payload.bossId !== boss.id) return;
    // The Regent reads its stages from the hull in update(); this only carries the authored
    // act title to any observer that wants both.
    if (this._trick.kind === 'regent') {
      this._emit('swarmBoss:act', {
        bossId: this._trick.id, wave: this._wave, actId: payload.actId,
        index: payload.index, title: payload.title, tick: tickOf(this.state),
      });
    }
  },

  _onPhysicsImpact(payload) {
    if (!this._trick || !payload) return;
    const trick = this._trick;
    if (trick.kind === 'formation') {
      if (this._wingBroken || this._wing.length < 2) return;
      const aWing = this._wing.some(e => e.id === payload.aId);
      const bWing = this._wing.some(e => e.id === payload.bId);
      if (!aWing && !bWing) return;
      const striker = aWing ? entityAt(this.state, payload.bId) : entityAt(this.state, payload.aId);
      const member = aWing ? entityAt(this.state, payload.aId) : entityAt(this.state, payload.bId);
      const speed = Number.isFinite(payload.preSolveClosingSpeed)
        ? payload.preSolveClosingSpeed
        : (striker && member ? relativeSpeed(striker, member) : 0);
      if (speed >= CORSAIR_WING_SCATTER_SPEED_WU_S) this._breakWing('impact');
      return;
    }
    const boss = this._boss;
    if (!boss || boss.alive === false) return;
    const bossIsA = payload.aId === boss.id;
    const bossIsB = payload.bId === boss.id;
    if (!bossIsA && !bossIsB) return;
    if (trick.kind === 'anvil') {
      this._anvilContact(payload);
      return;
    }
    const bodyId = bossIsA ? payload.bId : payload.aId;
    const body = entityAt(this.state, bodyId);
    if (!body || body.id === this.state.playerId) return;
    if (trick.kind === 'regent') {
      this._feedRegent(boss, body, payload, bossIsA);
      return;
    }
    if (trick.kind === 'crane') {
      if (!isContainerBody(body)) return;
      const speed = Number.isFinite(payload.preSolveClosingSpeed)
        ? payload.preSolveClosingSpeed : relativeSpeed(body, boss);
      if (yardmasterStaggerTicks(speed) > 0) this._staggerCrane(body, speed);
    }
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },

  _say(text, kind = 'info') {
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('toast', { text, kind, ttl: 3, channel: 'swarmBoss' });
    }
  },
};

/** Test + receipt surface: the armed trick, if any. */
export function activeSwarmBossTrick(system = swarmBossTricks) {
  return system && system._trick ? system._trick : null;
}

/** Test + receipt surface: the live champion body the trick is stamped on. */
export function activeSwarmBossBody(system = swarmBossTricks) {
  return system && system._boss ? system._boss : null;
}

export default swarmBossTricks;

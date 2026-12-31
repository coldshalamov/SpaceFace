// W03 mine-layer — owns physical mine entities (type 'mine').
//
// Placement intent comes from mine_layer doctrine / shape 325 ambush wiring.
// Proximity damage routes through combat commands (routeDamage / combat:routeDamage),
// never direct hull writes or direct Rapier body mutation. Mines carry hull and are
// shootable (counterplay: destroy before trigger). Telegraph uses cue 'wake_mines'.
// A Massline throw stamps playerThrown so the mine becomes a grenade against the
// pack that laid it. A mine the pilot's own field is moving turns the same way
// (inf-plow-turn: playerPushed, armed on the spot, the player's credit) — the fence
// the plow shoves into the pack does not stay loyal to the pack that laid it.
//
// inf-mine-strike — the fence answers the throw. A mine is a ghost to the contact solver
// (material 'projectile') and its proximity fuze senses only hulls its IFF admits, so a rock
// the pilot hurled through a fence used to pass straight through it, and so did the pilot's
// throw of the layer's own wingman. SF-041 names "throw a body through" as a fence answer:
// an armed mine now goes off on the mass the pilot hurls into it — a body carrying the
// pilot's fresh thrown-mass cause (the law card's own "you threw what hit them" tags), the
// body on the pilot's line, or the still-witnessed wreck of the pilot's own kill — when that
// body's swept path crosses the mine's contact disc at the throw floor or faster. One blast,
// one victim, exactly as the proximity fuze: the charge is spent on what struck it, the
// pilot's credit. Ambient drift, field piles and NPC throws stay what they were — the fuze
// reads custody, not every bump.
//
// Determinism: arm/trigger timers use state.simTime only; no Math.random / wall clock.
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { scalarHitToDamagePacket, npcCrossfireAdmits } from '../combat/damage.js';
import { readPlayerAssistChain, readRecentImpulseProvenance } from '../combat/impulseKernel.js';
import { currentChainWreckWitness, isThrownMassTag } from '../combat/killCausality.js';
import { Masks } from '../core/entity.js';
import { queryStepCandidates, STEP_MASK, syncStepSpatialQuery } from '../core/spatialQuery.js';
import { discEntryFraction } from './spawnClearance.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import { isSwarmSpecialistRun } from '../data/swarmSpecialists.js';
import { swarmMineMagnetRange } from './runModifierReads.js';
import { finiteOr } from '../core/math.js';
import { heightSweep } from '../core/physics/projectileSweep.js';
import { resolveCollisionProxyManifest } from '../data/collisionProxyManifests.js';
import { getDressingRow, isSolidDressingRow } from '../world/dressingTable.js';
import { mountedPassageRows } from '../world/flightPassageRun.js';

// A mine senses a hull through an opening, including below a suspended deck.
// Only check the current passage's small mounted set after a range hit.
const signalHit = {};
function screenedSignal(state, rows, from, to, range) {
  for (const ref of rows) {
    const row = getDressingRow(state, ref.id);
    if (!isSolidDressingRow(row) || row.physicsBody?.dynamic !== false
      || (row.data?.passageId || row.data?.vaultId) !== ref.passageId) continue;
    const dx = row.pos.x - from.x, dz = row.pos.z - from.z;
    const span = range + row.radius;
    if (dx * dx + dz * dz > span * span) continue;
    // Cast back from the hull so a mine resting on the face can sense
    // the open side. The opposite side meets the wall before the mine.
    if (heightSweep(signalHit, row, resolveCollisionProxyManifest(row), to, from, 0, row.radius, false)
      && signalHit.t < 1 - 1e-4) return true;
  }
  return false;
}

// Light ships fly at Y=0. Reject cover before rowIn chooses the nearest
// target, so a hidden ship cannot mask an exposed one. Outside passages
// keep the ordinary planar query and its original eligibility rule.
function lightMineFilter(state, mine, radius, eligible) {
  const rows = mountedPassageRows(state, mine.pos, radius);
  if (!rows) return eligible;
  const pos = { x: 0, y: 0, z: 0 };
  return (table, i) => {
    if (eligible && !eligible(table, i)) return false;
    pos.x = table.x(i);
    pos.z = table.z(i);
    const distance = Math.hypot(pos.x - mine.pos.x, mine.pos.y || 0, pos.z - mine.pos.z);
    return distance <= radius && !screenedSignal(state, rows, mine.pos, pos, distance);
  };
}

// A01-05 Magnet Hull: the lure's creep speed toward the pilot (WU/s). Slow enough
// to read as a drift, fast enough for the take to matter inside a lap.
export const MINE_LURE_SPEED = 26;
export const MINE_OWNER_CAP = 6;
export const MINE_ARM_DELAY_S = 2.0;
export const MINE_TRIGGER_RADIUS = 55;
export const MINE_HULL = 28;
export const MINE_BLAST_DAMAGE = 42;
export const MINE_TELEGRAPH_CUE = 'wake_mines';
export const MINE_TYPE = 'mine';
export const MINE_THROW_GRACE_S = 0.5;
export const MINE_HANDLING_FUSE_S = 1.5;
export const MINE_HANDLING_BLAST_WU = 80;

// inf-mine-strike. The strike floor is the repo's standing "that was a throw" bar
// (THROW_CREDIT_MIN_SPEED_WU in tumbleStates): a set-down below it is not a strike.
export const MINE_STRIKE_MIN_SPEED = 25;
const claimedRow = (t, i) => t.claimed(i);
const thrownRow = (t, i) => t.claimed(i) && t.world.body.FLUNG[i] > 0
  && Math.hypot(t.world.body.VX[i], t.world.body.VZ[i]) >= MINE_STRIKE_MIN_SPEED;
/** Sim seconds between strike band lines — one throw that clears a fence says it once. */
export const MINE_STRIKE_LINE_GAP_S = 6;

// The mine is spent on steel. A full mine and a light Jackal's mine give
// the same scrape, snap and blast. Neither sends a hit to a seated wreck.
export function tellMineSweep(bus, mineId, ownerId, pos, body, custody, speed, mineGeneration) {
  if (!bus) return;
  // A full mine can return its id to the pool before the next salvo.
  // A light mine already encodes its generation in its id.
  const mine = { mineId, ownerId, pos };
  if (mineGeneration != null) mine.mineGeneration = mineGeneration;
  bus.emit('mines:struck', {
    ...mine, bodyId: body.id, bodyType: body.type, custody, speed, sweptByHaul: true,
  });
  const snap = { ...mine, targetId: body.id, damage: 0, struck: true };
  bus.emit('mines:triggered', snap);
  bus.emit('mines:detonated', { ...snap });
}

/**
 * Rock, hulk and hull. Loose cargo stays outside this query. A crate carrying a
 * haul can sweep a mine separately, without fabricating cargo damage.
 */
const STRIKE_MASK = STEP_MASK.CRAFT | STEP_MASK.MASS | STEP_MASK.FOOTPRINT;
const STRIKE_LINES = Object.freeze({
  throw: 'Your throw set off that mine',
  line: 'The mass on your line set off that mine',
  wreck: 'The wreck you made set off that mine',
});

// SF-041 (PB-ORD-C) — the wake-corridor law: a seeded fence hugs ONE flank of the approach
// line, leaving the opposite flank an open, readable safe lane. Solutions are physical:
// thread the open flank, displace the fence with a field/blast, or throw a body through.
// Pure geometry from the two endpoints — no rng, so browser/Electron/probes seed the same
// corridor from the same standoff.
export const MINE_CORRIDOR_COUNT = 3;
export const MINE_CORRIDOR_FLANK_WU = 56;   // first hull's lateral offset: its trigger disc
                                            // (55 wu) just kisses the approach centreline
export const MINE_CORRIDOR_RISE_WU = 46;    // each next hull steps further across (overlapping
                                            // discs: the hugged flank is a wall, not a sieve)

/**
 * Seed positions for one corridor fence between two endpoints (e.g. jackal → player approach).
 * Deterministic in the endpoints; the caller places each through the ordinary placeMine law.
 * @returns {Array<{x:number,z:number}>}
 */
export function mineCorridorLayout(fromPos, toPos, count = MINE_CORRIDOR_COUNT) {
  if (!fromPos || !toPos || !(count > 0)) return [];
  const dx = (toPos.x || 0) - (fromPos.x || 0);
  const dz = (toPos.z || 0) - (fromPos.z || 0);
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len, uz = dz / len;
  const px = -uz, pz = ux; // perpendicular: the flank the fence hugs
  const depth0 = 80, depthStep = 70; // strung along the approach, as the wake always was
  const out = [];
  for (let i = 0; i < count; i++) {
    const along = depth0 + i * depthStep;
    const side = MINE_CORRIDOR_FLANK_WU + i * MINE_CORRIDOR_RISE_WU;
    out.push({
      x: (fromPos.x || 0) + ux * along + px * side,
      z: (fromPos.z || 0) + uz * along + pz * side,
    });
  }
  return out;
}

const TRIGGER_TYPES = new Set(['ship', 'drone']);
const OBSERVE_ONLY = Object.freeze({ observeOnly: true });

export const mines = {
  name: 'mines',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || (ctx.helpers = {});
    this.registry = ctx.registry || null;
    this._scratch = [];
    this._strikeScratch = [];
    this._triggerScratch = [];
    this._strikeLineAt = null;
    // Encounter scripts / mine-layer AI place through this helper (no direct entity writes).
    this.helpers.placeMine = (opts) => this.placeMine(opts || {});
    if (this.bus && typeof this.bus.on === 'function') {
      this.bus.on('mines:placeRequest', (p) => this.placeMine(p || {}));
      this.bus.on('massline:throw', (p) => this._onThrown(p || {}));
      this.bus.on('sector:exit', () => this.releaseAll('sector_exit'));
      this.bus.on('sector:enter', () => this.releaseAll('sector_enter'));
      this.bus.on('game:new', () => this.releaseAll('new_game'));
      this.bus.on('save:loaded', () => this.releaseAll('save_loaded'));
      this.bus.on('run:waveCleared', () => this.releaseSwarmSpecialistMines('wave_cleared'));
      this.bus.on('run:ended', () => this.releaseSwarmSpecialistMines('run_ended'));
      // Victory is a terminal phase reached by transition — no run:ended follows it, and the
      // wave owner may carry cohort bodies across run:started, so specialist mines release here.
      this.bus.on('run:transitioned', (p) => {
        if (p && (p.phase === 'victory' || p.phase === 'ended')) this.releaseSwarmSpecialistMines('run_transitioned');
      });
    }
  },

  /**
   * Place a physical mine. Enforces per-owner caps. Returns the entity or null.
   * VERB-32: a mine dropped at speed keeps the deploying ship's velocity at the
   * deploy tick, so laying a screen at cruise works. Explicit `opts.vel`
   * overrides; otherwise the owner's current velocity vector is copied.
   * @param {{ ownerId?: number|null, pos: {x:number,z:number}, vel?: {x:number,z:number}, team?: number, factionId?: string, armDelayS?: number, triggerRadius?: number, hull?: number, telegraph?: boolean }} opts
   */
  placeMine(opts = {}) {
    const state = this.state;
    const spawnEntity = this.helpers && this.helpers.spawnEntity;
    if (typeof spawnEntity !== 'function') return null;
    if (!opts.pos || !Number.isFinite(opts.pos.x) || !Number.isFinite(opts.pos.z)) return null;
    // Omitted ownership keeps the legacy player-placement intent. An explicit
    // null is environmental ordnance and must never invent player kill credit.
    const ownerId = opts.ownerId === null ? null
      : opts.ownerId != null ? opts.ownerId : (state && state.playerId != null ? state.playerId : null);
    if (ownerId != null && countOwnerMines(state, ownerId) >= MINE_OWNER_CAP) {
      if (this.bus) this.bus.emit('mines:capReached', { ownerId, cap: MINE_OWNER_CAP });
      // FIGHT-07 — the player's refused press speaks through the voice floor and names the
      // count; an NPC layer hitting its own cap stays silent (its verbs are not the player's UI).
      if (ownerId === state.playerId && this.bus) {
        this.bus.emit('voice:say', {
          channel: 'alert',
          id: 'mine-cap',
          text: `Mine bay full — ${MINE_OWNER_CAP} already deployed`,
          ttl: 2.5,
        });
      }
      return null;
    }

    const now = state.simTime || 0;
    const armDelay = Number.isFinite(opts.armDelayS) ? Math.max(0, opts.armDelayS) : MINE_ARM_DELAY_S;
    const triggerRadius = Number.isFinite(opts.triggerRadius) ? Math.max(0, opts.triggerRadius) : MINE_TRIGGER_RADIUS;
    const hull = Number.isFinite(opts.hull) ? Math.max(1, opts.hull) : MINE_HULL;
    const team = opts.team != null ? opts.team : teamOf(state, ownerId);
    const deployVel = resolveDeployVelocity(opts, state, ownerId);

    const ent = spawnEntity({
      type: MINE_TYPE,
      pos: { x: opts.pos.x, z: opts.pos.z },
      vel: { x: deployVel.x, z: deployVel.z },
      radius: 6,
      mass: 8,
      hull,
      hullMax: hull,
      collides: true,
      // Rapier solver contacts stay projectile-sweep plus ship hulls so a thrown mine is a
      // grenade, not scenery. Parked mines still arm on simTime; Massline latch is explicit.
      collisionMask: Masks.SHIP | Masks.PROJECTILE,
      physicsBody: {
        dynamic: true,
        ccd: true,
        material: 'projectile',
      },
      team,
      ownerId,
      factionId: opts.factionId || null,
      data: {
        kind: 'mine',
        mine: true,
        ownerId,
        armedAt: now + armDelay,
        armed: armDelay <= 0,
        triggerRadius,
        blastDamage: Number.isFinite(opts.blastDamage) ? opts.blastDamage : MINE_BLAST_DAMAGE,
        placedAt: now,
        sectorId: state.world && state.world.currentSectorId || null,
        triggered: false,
        masslineTetherable: true,
        ...(opts.swarmSpecialistMine === true && isSwarmSpecialistRun(state) ? {
          swarmSpecialistMine: true,
          swarmWave: Number.isInteger(opts.swarmWave) ? opts.swarmWave : state.run?.wave ?? null,
          expiresAt: now + (Number.isFinite(opts.lifetimeS) ? Math.max(0, opts.lifetimeS) : 12),
        } : {}),
      },
    });
    if (!ent) return null;

    if (opts.telegraph !== false && this.bus) {
      this.bus.emit('ai:telegraph', {
        entityId: ownerId,
        mineId: ent.id,
        kind: MINE_TELEGRAPH_CUE,
        cue: MINE_TELEGRAPH_CUE,
        pos: { x: ent.pos.x, z: ent.pos.z },
        tick: state.tick | 0,
      });
      this.bus.emit('mines:placed', {
        mineId: ent.id,
        ownerId,
        pos: { x: ent.pos.x, z: ent.pos.z },
        armedAt: ent.data.armedAt,
        cue: MINE_TELEGRAPH_CUE,
      });
    }
    return ent;
  },

  hasWork(state) { return liveMineList(state).length !== 0; },

  update(_dt, state) {
    if (state.mode !== 'flight') return;
    const list = liveMineList(state);
    if (!list.length) return;
    const now = state.simTime || 0;
    const stepS = Number.isFinite(_dt) && _dt > 0 ? _dt : 1 / 60;
    syncStepSpatialQuery(state, stepS);
    for (const mine of list) {
      if (!mine || !mine.alive || mine.type !== MINE_TYPE) continue;
      const data = mine.data || (mine.data = {});
      const handling = Number.isFinite(data.fuseAt);
      if (!handling && data.swarmSpecialistMine === true && Number.isFinite(data.expiresAt) && now >= data.expiresAt) {
        mine.alive = false;
        if (this.bus) this.bus.emit('mines:expired', { mineId: mine.id, ownerId: data.ownerId, reason: 'specialist_lifetime' });
        continue;
      }
      // Destroyed / hull-depleted mines never trigger (counterplay).
      if (!(mine.hull > 0)) {
        mine.alive = false;
        continue;
      }
      // The pilot's field may turn this mine before anything else reads its allegiance.
      this._turnPlayerPushedMine(state, mine, data, now);
      if (!data.armed) {
        if (now >= (data.armedAt || 0)) {
          data.armed = true;
          if (this.bus) this.bus.emit('mines:armed', { mineId: mine.id, ownerId: data.ownerId,
        pos: { x: mine.pos.x, z: mine.pos.z } });
        } else {
          continue;
        }
      }
      if (data.triggered) continue;
      if (handling) {
        const expired = now >= data.fuseAt;
        const contact = this._handledContact(state, mine, data, stepS, expired);
        if (contact || expired) {
          this._triggerMine(state, mine, data, contact, { expired });
          continue;
        }
        if (data.playerThrown) continue;
      }
      const victim = this._findTriggerVictim(state, mine, data) || this._rowVictim(state, mine, data);
      if (victim) {
        this._triggerMine(state, mine, data, victim);
        continue;
      }
      // The proximity fuze senses hulls its IFF admits; the strike fuze answers mass the
      // pilot hurled into a fence that is not on the pilot's side (inf-mine-strike).
      if (mineFightsForPilot(state, mine, data)) continue;
      // A01-05 Magnet Hull take: an enemy mine inside the hull's lure radius drifts
      // toward the pilot. The fuze above still owns what the drifted body meets.
      this._driftEnemyMineTowardPlayer(state, mine, data, stepS);
      const strike = this._findStrikingMass(state, mine, stepS) || this._strikingRow(mine);
      if (strike) this._strikeMine(state, mine, data, strike);
    }
  },

  /**
   * A01-05 — Magnet Hull's take. Enemy mines inside the ledger's lure radius lean
   * toward the player's hull: a slow position-and-velocity drift, deterministic on
   * sim time. Player-owned or pilot-turned mines exit before this runs.
   */
  _driftEnemyMineTowardPlayer(state, mine, data, stepS) {
    const reach = swarmMineMagnetRange(state);
    if (!(reach > 0) || data.ownerId === state.playerId) return;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    if (!player || !player.pos || !mine.pos) return;
    const dx = player.pos.x - mine.pos.x, dz = player.pos.z - mine.pos.z;
    const dist = Math.hypot(dx, dz);
    if (!(dist > 1e-3) || dist > reach) return;
    const pull = MINE_LURE_SPEED * stepS;
    mine.pos.x += (dx / dist) * pull;
    mine.pos.z += (dz / dist) * pull;
    if (!mine.vel) mine.vel = { x: 0, z: 0 };
    mine.vel.x += (dx / dist) * pull * 4;
    mine.vel.z += (dz / dist) * pull * 4;
  },

  /**
   * inf-plow-turn — the fence law's other half. The wake-corridor counterplay names
   * "displace the fence with a field/blast" as a physical solution; the Massline throw
   * already honors that custody (playerThrown → the mine trips on anyone and pays the
   * player's credit). A mine the PILOT'S OWN FIELD is moving now turns the same way: the
   * fields owner vouches for whose accepted force moved this body this tick, and when that
   * force is the player's, the mine becomes the player's grenade — stamped, armed on the
   * spot, one band line so the turn is readable. An NPC's field never turns an NPC's mine
   * against its own pack.
   */
  _turnPlayerPushedMine(state, mine, data, now) {
    if (data.playerThrown === true || data.playerPushed === true) return;
    const playerId = state.playerId;
    if (playerId == null || data.ownerId === playerId) return;
    const fieldsSys = this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('fields') : null;
    if (!fieldsSys || typeof fieldsSys.readAcceptedFieldOwnerIds !== 'function') return;
    const owners = fieldsSys.readAcceptedFieldOwnerIds(mine);
    if (!owners || !owners.some((owner) => String(owner) === String(playerId))) return;
    data.playerPushed = true;
    data.pushedAt = now;
    data.pushedBy = playerId;
    if (!data.armed) {
      data.armed = true;
      data.armedAt = now;
      if (this.bus) this.bus.emit('mines:armed', { mineId: mine.id, ownerId: data.ownerId, pushed: true,
        pos: { x: mine.pos.x, z: mine.pos.z } });
    }
    if (this.bus) {
      this.bus.emit('mines:turned', {
        mineId: mine.id,
        ownerId: data.ownerId,
        pushedBy: playerId,
        pos: { x: mine.pos.x, z: mine.pos.z },
      });
      if (!data.turnTold) {
        data.turnTold = true;
        this.bus.emit('voice:say', {
          channel: 'alert',
          id: 'mine-turned',
          text: 'Your field turned that mine — it trips on anyone now',
          ttl: 2.5,
        });
      }
    }
  },


  _onThrown(payload) {
    const id = payload && payload.payloadId;
    if (id == null || !this.state || !this.state.entities) return;
    const mine = this.state.entities.get(id);
    if (!mine || (payload.payloadGeneration != null && payload.payloadGeneration !== mine.occupantGeneration)
      || (payload.sourceId != null && payload.sourceId !== this.state.playerId)) return;
    this.handleMine(mine, true);
  },

  // Catching starts one irrevocable deadline. Every subsequent cut, re-grip,
  // TK release or Line throw shares it. Only a real redirect turns the IFF.
  handleMine(mine, thrown = false) {
    if (!mine?.alive || mine.type !== MINE_TYPE || !(mine.hull > 0) || !mine.data || mine.data.triggered
      || this.state.entities?.get(mine.id) !== mine || this.state.playerId == null) return false;
    const data = mine.data;
    const now = this.state.simTime || 0;
    if (!data.armed) {
      if (!thrown) return false;
      data.armed = true;
      data.armedAt = now;
      if (this.bus) this.bus.emit('mines:armed', { mineId: mine.id, ownerId: data.ownerId, thrown: true,
        pos: { x: mine.pos.x, z: mine.pos.z } });
    }
    if (!Number.isFinite(data.fuseAt)) {
      data.fuseAt = Math.min(now + MINE_HANDLING_FUSE_S, finiteOr(data.expiresAt, Infinity));
      const left = Math.max(0, data.fuseAt - now);
      if (this._fuseWarningAt !== now) {
        this._fuseWarningAt = now;
        this.bus?.emit('voice:say', { channel: 'alert', id: 'mine-live',
          text: 'Live mine! ' + left.toFixed(1) + ' s. Throw clear!', ttl: left });
      }
    }
    if (thrown && !data.playerThrown) {
      data.playerThrown = true;
      data.thrownAt = now;
      data.thrownBy = this.state.playerId;
    }
    return true;
  },

  // Mines are projectile sensors, so SG-02 gives them no solid contact. Sweep
  // the same local collider rows across their last step. Pick one first face,
  // independent of hash order. On timeout the blast reaches one nearby hull.
  _handledContact(state, mine, data, dt, expired) {
    const vx = finiteOr(mine.vel?.x, 0), vz = finiteOr(mine.vel?.z, 0);
    const travel = Math.hypot(vx, vz) * dt;
    const range = Math.max(finiteOr(data.triggerRadius, MINE_TRIGGER_RADIUS), expired ? MINE_HANDLING_BLAST_WU : 0);
    const rows = mountedPassageRows(state, mine.pos, range + travel);
    const mask = entityIndexMarked(state.entityIndex) ? STEP_MASK.COLLIDERS : STEP_MASK.ENTITIES;
    const nearby = queryStepCandidates(state, mine.pos, Math.max(range, mine.radius) + travel,
      this._triggerScratch, mask | STEP_MASK.FOOTPRINT, null, dt);
    let best = null, first = Infinity, nearest = Infinity;
    for (const body of nearby) {
      if (body === mine || body.alive === false || body.collides === false || !body.pos) continue;
      const hull = TRIGGER_TYPES.has(body.type);
      if (!hull && body.type !== 'station' && body.type !== 'asteroid' && body.type !== 'wreck') continue;
      const dx = (vx - finiteOr(body.vel?.x, 0)) * dt;
      const dz = (vz - finiteOr(body.vel?.z, 0)) * dt;
      const x = body.pos.x - mine.pos.x, z = body.pos.z - mine.pos.z;
      const physical = mine.radius + strikeBodyRadius(body);
      // An unturned mine still honours its layer's proximity IFF below.
      // Physical contact while handled and proximity to the pilot always count.
      const senseHull = hull && (data.playerThrown || expired || body.id === state.playerId);
      const radius = senseHull ? Math.max(physical, range) : physical;
      const dy = rows ? (body.pos.y || 0) - (mine.pos.y || 0) : 0;
      if (Math.abs(dy) > radius) continue;
      const flat = dy ? Math.sqrt(radius * radius - dy * dy) : radius;
      const t = discEntryFraction(x + dx, z + dz, dx, dz, flat);
      const d2 = x * x + z * z + dy * dy;
      if (!Number.isFinite(t) || t > first || (t === first &&
        (d2 > nearest || (d2 === nearest && best && compareStableIds(body.id, best.id) >= 0)))) continue;
      if (rows && screenedSignal(state, rows, mine.pos, body.pos, Math.sqrt(d2))) continue;
      best = body;
      first = t;
      nearest = d2;
    }
    nearby.length = 0;
    return best;
  },

  releaseSwarmSpecialistMines(reason = 'release') {
    const state = this.state;
    if (!state) return 0;
    let count = 0;
    for (const mine of liveMineList(state)) {
      if (!mine || mine.alive !== true || mine.type !== MINE_TYPE
        || mine.data?.swarmSpecialistMine !== true) continue;
      mine.alive = false;
      count++;
    }
    if (count && this.bus) this.bus.emit('mines:released', { count, reason, swarmSpecialist: true });
    return count;
  },

  _findTriggerVictim(state, mine, data) {
    const r = Number.isFinite(data.triggerRadius) ? Math.max(0, data.triggerRadius) : MINE_TRIGGER_RADIUS;
    const rows = mountedPassageRows(state, mine.pos, r);
    const mx = mine.pos.x;
    const mz = mine.pos.z;
    const ownerId = data.ownerId;
    const team = mine.team;
    // A field-turned mine alone gets the short plow grace. Handling it by
    // hand or Line starts the live fuse and immediately removes that grace.
    const playerOrdnance = data.playerThrown === true || data.playerPushed === true;
    const now = state.simTime || 0;
    const grace = playerOrdnance && !Number.isFinite(data.fuseAt)
      && (now - (Number(data.playerThrown === true ? data.thrownAt : data.pushedAt) || 0)) < MINE_THROW_GRACE_S;
    const playerId = state.playerId;
    const swarmArenaMine = !playerOrdnance && ownerId === 'survival-arena'
      && state.run && state.run.kind === 'survival' && state.run.ruleset === SWARM_RULESET;
    let best = null;
    let bestDistance = Infinity;
    const scratch = this._triggerScratch || (this._triggerScratch = []);
    const lane = state.entityIndex?.shipLike || state.entityList;
    // Exact ties consult lane order (below). The lane cannot change during this
    // synchronous search — no emits, spawns or removals in the loop — so its
    // first-index map is built once, on the first tie, not rescanned per hull.
    let lanePos = null;
    const laneIndexOf = (body) => {
      if (!lanePos) {
        lanePos = new Map();
        for (let i = 0; i < lane.length; i++) {
          if (!lanePos.has(lane[i])) lanePos.set(lane[i], i);
        }
      }
      const at = lanePos.get(body);
      return at === undefined ? -1 : at;
    };
    // Same-team admission reads the owner; it cannot change mid-search either.
    let ownerRead = false;
    let owner = null;
    queryStepCandidates(state, mine.pos, r, scratch, STEP_MASK.CRAFT);
    for (const e of scratch) {
      if (!e || !e.alive || e.id === mine.id || !e.pos) continue;
      if (playerOrdnance) {
        if (grace && e.id === playerId) continue;
      } else {
        if (e.id === ownerId) continue;
        // Pirate ordnance has IFF only as honest as its owner: a reckless owner's mine trips on a
        // same-team hull (the crossfire admission owns the lawful/civilian/player exclusions); a
        // disciplined owner's mine still ignores teammates.
        if (team != null && e.team != null && e.team === team) {
          if (!ownerRead) {
            ownerRead = true;
            owner = ownerId != null && state.entities && typeof state.entities.get === 'function'
              ? state.entities.get(ownerId) : null;
          }
          if (!npcCrossfireAdmits(state, owner, e, { kind: 'mine', id: mine.id })) continue;
        }
      }
      const dx = e.pos.x - mx;
      const dz = e.pos.z - mz;
      // Math.hypot scales before squaring, so finite 1e308-class coordinates retain
      // an ordered at/beyond comparison instead of collapsing both sides to Infinity.
      const dy = rows ? (e.pos.y || 0) - (mine.pos.y || 0) : 0;
      const distance = dy ? Math.hypot(dx, dy, dz) : Math.hypot(dx, dz);
      if (distance > r) continue;
      if (rows && screenedSignal(state, rows, mine.pos, e.pos, distance)) continue;
      // SWARM-TRUTH-1: Swarm arena mines (ownerId 'survival-arena') are lethal to enemy ships
      // ONLY when the player put the body there (thrown, rammed, roped, fielded, shot within
      // the assist-chain window), or threw/pushed/struck the mine itself. Read after the range
      // test so the mine loop pays the lookup only for bodies inside the trigger radius.
      if (swarmArenaMine && e.id !== playerId && !readPlayerAssistChain(e, state, OBSERVE_ONLY)) continue;
      // The old fuse kept the first hull in its lane. Consult that order only on an exact
      // tie, since recycled IDs and hash bucket order can disagree with lane order.
      if (distance < bestDistance
        || (distance === bestDistance && best && lane
          && laneIndexOf(e) < laneIndexOf(best))) {
        bestDistance = distance;
        best = e;
      }
    }
    scratch.length = 0;
    return best;
  },

  /** A light enemy inside the fuze of a mine on the pilot's side. An arena mine wants the pilot to have put it
   *  there, as it does for a hull. */
  _rowVictim(state, mine, data) {
    const pack = this.helpers?.pack;
    if (!pack?.any() || !mineFightsForPilot(state, mine, data)) return null;
    const arena = data.ownerId === 'survival-arena' && state.run?.ruleset === SWARM_RULESET
      && data.playerThrown !== true && data.playerPushed !== true;
    const r = Number.isFinite(data.triggerRadius) ? data.triggerRadius : MINE_TRIGGER_RADIUS;
    return pack.rowIn(mine.pos, r, lightMineFilter(state, mine, r, arena ? claimedRow : null));
  },

  /** A light enemy the pilot threw, crossing an enemy mine at the throw floor. */
  _strikingRow(mine) {
    const radius = (mine.radius > 0 ? mine.radius : 6) + 12;
    const pack = this.helpers?.pack;
    if (!pack?.any()) return null;
    const row = pack.rowIn(mine.pos, radius, lightMineFilter(this.state, mine, radius, thrownRow));
    return row ? { body: row, custody: 'throw', speed: Math.hypot(row.vel.x, row.vel.z) } : null;
  },

  /**
   * inf-mine-strike — the mass the pilot hurled into this mine during the last step, or null.
   * A strike is physical contact, not proximity: the body's swept path RELATIVE to the mine
   * (the last fixed step of both motions) must cross the mine's contact disc, at the throw
   * floor or faster. Custody is read from the owners that already keep it: the body's fresh
   * impulse record naming the pilot with a thrown-mass tag, the pilot's tether target, or the
   * chain witness the aftermath owner binds to the wreck of the pilot's own kill. The pilot's
   * hull never strike-fuzes — the proximity law and the custody grace govern the pilot. Ties
   * break on the closest approach, then the stable id, so the same step answers the same way.
   */
  _findStrikingMass(state, mine, stepS) {
    const playerId = state.playerId;
    if (playerId == null || !mine.pos) return null;
    const mx = mine.pos.x;
    const mz = mine.pos.z;
    const mvx = finiteOr(mine.vel && mine.vel.x, 0);
    const mvz = finiteOr(mine.vel && mine.vel.z, 0);
    const mineRadius = Number.isFinite(mine.radius) && mine.radius > 0 ? mine.radius : 6;
    const scratch = this._strikeScratch || (this._strikeScratch = []);
    const travel = Math.hypot(mvx, mvz) * stepS;
    const candidates = queryStepCandidates(state, mine.pos, mineRadius + travel, scratch, STRIKE_MASK, null, stepS);
    // A freight crate is a payload, outside the craft and mass index. Test only
    // the two possible cores, without admitting ordinary loose cargo or bolts.
    addPayloadCore(state, state.haul, candidates);
    addPayloadCore(state, state.haulFlying, candidates);
    let best = null;
    let bestGap = Infinity;
    let bestSpeed = 0;
    let bestCustody = null;
    for (let i = 0; i < candidates.length; i++) {
      const body = candidates[i];
      if (!body || body.alive === false || body === mine || body.id === mine.id || !body.pos) continue;
      if (body.id === playerId) continue;
      const rvx = finiteOr(body.vel && body.vel.x, 0) - mvx;
      const rvz = finiteOr(body.vel && body.vel.z, 0) - mvz;
      const speed = Math.hypot(rvx, rvz);
      if (!(speed >= MINE_STRIKE_MIN_SPEED)) continue;
      const ex = body.pos.x - mx;
      const ez = body.pos.z - mz;
      const gap = segmentGapToOrigin(ex - rvx * stepS, ez - rvz * stepS, ex, ez);
      if (!(gap <= mineRadius + strikeBodyRadius(body))) continue;
      if (best && (gap > bestGap || (gap === bestGap && compareStableIds(body.id, best.id) >= 0))) continue;
      const custody = strikeCustody(state, body, playerId);
      if (!custody) continue;
      best = body;
      bestGap = gap;
      bestSpeed = speed;
      bestCustody = custody;
    }
    scratch.length = 0;
    return best ? { body: best, custody: bestCustody, speed: bestSpeed } : null;
  },

  /** The mine goes off on what struck it — the ordinary trigger receipts, the pilot's credit. */
  _strikeMine(state, mine, data, strike) {
    const body = strike.body;
    if (body._haul === 'core' || body._haul === 'aboard') {
      if (data.triggered || mine.alive === false || !(mine.hull > 0)) return;
      data.triggered = true;
      const pos = { x: mine.pos.x, z: mine.pos.z };
      if (Number.isFinite(mine.pos.y)) pos.y = mine.pos.y;
      tellMineSweep(this.bus, mine.id, data.ownerId, pos, body, strike.custody, strike.speed, mine.occupantGeneration);
      mine.alive = false;
      this._tellStrike(state, strike.custody);
      return;
    }
    if (this.bus) {
      this.bus.emit('mines:struck', {
        mineId: mine.id,
        ownerId: data.ownerId,
        bodyId: body.id,
        bodyType: body.type,
        custody: strike.custody,
        speed: strike.speed,
        pos: { x: mine.pos.x, z: mine.pos.z },
      });
    }
    this._triggerMine(state, mine, data, body, { attackerId: state.playerId, struck: true });
    this._tellStrike(state, strike.custody);
  },

  /** One band line per throw: a single cast that clears a fence says so once, not per mine. */
  _tellStrike(state, custody) {
    if (!this.bus) return;
    const text = STRIKE_LINES[custody];
    if (!text) return;
    const now = state.simTime || 0;
    const last = this._strikeLineAt;
    if (Number.isFinite(last) && now >= last && now - last < MINE_STRIKE_LINE_GAP_S) return;
    this._strikeLineAt = now;
    this.bus.emit('voice:say', { channel: 'alert', id: 'mine-struck', text, ttl: 2.5 });
  },

  _triggerMine(state, mine, data, victim, opts = null) {
    if (data.triggered || mine.alive === false || !(mine.hull > 0)) return;
    data.triggered = true;
    const struck = !!(opts && opts.struck);
    const damage = victim ? data.blastDamage || MINE_BLAST_DAMAGE : 0;
    const targetId = victim?.id ?? null;
    const packet = damage && scalarHitToDamagePacket({
      damage,
      damageType: 'explosive',
      pos: { x: victim.pos.x, z: victim.pos.z },
      source: { kind: 'mine', id: mine.id, weaponId: 'mine_layer' },
    });
    // allowAnyTarget not required for ships; mines themselves use hull via projectile:hit path.
    const arenaPlayerAssisted = data.ownerId === 'survival-arena' && victim && victim.id !== state.playerId
      && state.playerId != null && readPlayerAssistChain(victim, state, { observeOnly: true }) != null;
    const request = packet && {
      // A mine in the player's custody (thrown or field-turned) or an arena mine tripped by a
      // body the player put there pays the player's credit; a loyal one stays its layer's ordnance.
      attackerId: opts && opts.attackerId != null ? opts.attackerId
        : (data.playerThrown === true || data.playerPushed === true || arenaPlayerAssisted) ? state.playerId
          : data.ownerId != null ? data.ownerId : mine.id,
      targetId,
      packet,
      origin: { kind: 'mine', id: mine.id },
    };
    const pos = { x: mine.pos.x, z: mine.pos.z };
    if (Number.isFinite(mine.pos.y)) pos.y = mine.pos.y;
    if (this.bus) {
      // The snap is the first receipt. Detonation follows on this same tick —
      // the fuse length does not change.
      this.bus.emit('mines:triggered', {
        mineId: mine.id,
        ownerId: data.ownerId,
        targetId,
        ...(opts?.expired ? { expired: true } : null),
        damage,
        pos,
        ...(struck ? { struck: true } : null),
      });
    }
    // A row is not an entity: its wound goes through the pack, on the same credit.
    if (request) {
      // A row the pilot put there is already claimed, so an arena mine's own name pays him only for those.
      if (victim.type === 'brood') this.helpers.pack.wound(victim.id, damage, request.attackerId);
      else this._routeDamage(request);
    }
    if (this.bus) {
      this.bus.emit('mines:detonated', {
        mineId: mine.id,
        ownerId: data.ownerId,
        targetId,
        ...(opts?.expired ? { expired: true } : null),
        damage,
        pos,
        ...(struck ? { struck: true } : null),
      });
    }
    mine.alive = false;
  },

  _routeDamage(request) {
    const helpers = this.helpers;
    if (helpers && typeof helpers.routeCombatDamage === 'function') {
      return helpers.routeCombatDamage(request);
    }
    const combatSys = this.registry && this.registry.get && this.registry.get('combat');
    if (combatSys && typeof combatSys.ensureKernel === 'function') {
      return combatSys.ensureKernel().routeDamage(request);
    }
    if (this.bus) this.bus.emit('combat:routeDamage', request);
    return null;
  },

  /** Release mines on sector exit / lifecycle (ownership lifecycle). */
  releaseAll(reason = 'release') {
    const state = this.state;
    if (!state) return 0;
    this._strikeLineAt = null;
    const list = liveMineList(state);
    let n = 0;
    for (const e of list) {
      if (!e || !e.alive || e.type !== MINE_TYPE) continue;
      e.alive = false;
      n++;
    }
    if (n && this.bus) this.bus.emit('mines:released', { count: n, reason });
    return n;
  },
};

export function countOwnerMines(state, ownerId) {
  if (!state || ownerId == null) return 0;
  let n = 0;
  for (const e of liveMineList(state)) {
    if (!e || !e.alive || e.type !== MINE_TYPE) continue;
    if (e.ownerId === ownerId || (e.data && e.data.ownerId === ownerId)) n++;
  }
  return n;
}

/**
 * FIGHT-11 — the screen the layer laid, as the halo counts it: live hulls only,
 * armed only. An unarmed mine is cargo in transit (still arming), not a threat the
 * halo can count; a spent hull (triggered / dead / hull-depleted) has left the screen.
 */
export function countArmedOwnerMines(state, ownerId) {
  if (!state || ownerId == null) return 0;
  let n = 0;
  for (const e of liveMineList(state)) {
    if (!e || e.alive !== true || e.type !== MINE_TYPE) continue;
    if (!(e.hull > 0)) continue;
    const data = e.data || {};
    if (e.ownerId !== ownerId && data.ownerId !== ownerId) continue;
    if (data.triggered === true) continue;
    if (data.armed !== true) continue;
    n++;
  }
  return n;
}

export function listMines(state) {
  const out = [];
  for (const e of liveMineList(state)) {
    if (e && e.alive && e.type === MINE_TYPE) out.push(e);
  }
  return out;
}

function liveMineList(state) {
  const index = state && state.entityIndex;
  if (entityIndexMarked(index) && Array.isArray(index.mines)) return index.mines;
  return (state && state.entityList) || [];
}

function teamOf(state, ownerId) {
  if (ownerId == null || !state || !state.entities) return 1;
  const owner = state.entities.get(ownerId);
  return owner && owner.team != null ? owner.team : 1;
}

// ── inf-mine-strike helpers ─────────────────────────────────────────────────────────────────

/** Distance from the origin to the segment A→B (the relative path of one fixed step). */
function segmentGapToOrigin(ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 1e-12 ? -(ax * dx + az * dz) / len2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return Math.hypot(ax + dx * t, az + dz * t);
}

function addPayloadCore(state, haul, candidates) {
  if (haul?.coreId == null) return;
  const core = state.entities.get(haul.coreId);
  if (core?.type === 'payload' && core._haul === 'core' && (core.occupantGeneration ?? null) === haul.coreGen) {
    candidates.push(core);
  }
}

function carriesBody(haul, body) {
  if (haul?.coreId == null) return false;
  const gen = body.occupantGeneration ?? null;
  if (body._haul === 'core') return haul.coreId === body.id && haul.coreGen === gen;
  return haul.ships.some(ship => ship.id === body.id && ship.gen === gen);
}

function strikeBodyRadius(body) {
  return Number.isFinite(body && body.radius) && body.radius > 0 ? body.radius : 0;
}

function compareStableIds(a, b) {
  if (Number.isFinite(a) && Number.isFinite(b)) return a - b;
  const x = String(a);
  const y = String(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * A mine on the pilot's side is not a fence the pilot's throws answer: their own mine, a mine
 * already in their custody (thrown or field-turned — their grenade now), or a fence flying the
 * pilot's colors (the Crucible room salts its lane mouths on the player's team so the pack
 * wading in pays). Spending one of those on a rock the pilot threw at the pack is a loss with
 * no answer in it, so the strike fuze reads only fences that stand against the pilot.
 */
function mineFightsForPilot(state, mine, data) {
  const playerId = state.playerId;
  if (playerId == null) return true;
  if (data.ownerId != null && data.ownerId === playerId) return true;
  if (data.playerThrown === true || data.playerPushed === true) return true;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(playerId) : null;
  return !!(player && player.team != null && mine.team != null && mine.team === player.team);
}

/**
 * Whose hurled mass this body is, in the owners' own words — or null. 'line': the pilot's
 * tether holds it now (the whip on the line). 'throw': its freshest impulse record names the
 * pilot with a thrown-mass tag (the release, the sling cut, the whip it struck, the hull a
 * thrown hull knocked loose). 'wreck': the aftermath owner still binds the pilot's own kill to
 * this exact wreck life. Anything else — drift, a field pile, an NPC throw — is not custody.
 */
function strikeCustody(state, body, playerId) {
  if (body._haul === 'core' || body._haul === 'aboard') {
    if (carriesBody(state.haul, body)) return 'line';
    if (carriesBody(state.haulFlying, body)) return 'throw';
    return null;
  }
  const tether = state.player && state.player.tether;
  if (tether && tether.active === true && tether.targetId != null
    && String(tether.targetId) === String(body.id)) return 'line';
  const tick = Number.isFinite(state.tick) ? state.tick | 0 : 0;
  const record = readRecentImpulseProvenance(body, tick);
  if (record && record.actorId === playerId && isThrownMassTag(record.tag)) return 'throw';
  if (body.type === 'wreck' && currentChainWreckWitness(state, body)) return 'wreck';
  return null;
}

// VERB-32 — mine spawn velocity is the deploying ship's velocity vector at the
// deploy tick. Explicit opts.vel wins; otherwise copy the owner's live vel.
// Anything non-finite falls back to rest. Values are copied, never aliased.
function resolveDeployVelocity(opts, state, ownerId) {
  const fromOpts = opts && opts.vel;
  if (fromOpts && Number.isFinite(fromOpts.x) && Number.isFinite(fromOpts.z)) {
    return { x: fromOpts.x, z: fromOpts.z };
  }
  const owner = ownerId != null && state && state.entities
    ? state.entities.get(ownerId)
    : null;
  const ov = owner && owner.vel;
  if (ov && Number.isFinite(ov.x) && Number.isFinite(ov.z)) {
    return { x: ov.x, z: ov.z };
  }
  return { x: 0, z: 0 };
}

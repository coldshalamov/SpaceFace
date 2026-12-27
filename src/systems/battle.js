// The light swarm. One table of rows in Blood memory, one pass per job, one list of what happened; this system
// feeds it the outside world and hands each event to the owner that exists today. Nothing here is saved or
// put in the replay snapshot, and with no row and nothing queued it does nothing at all.
import { createLightTable } from '../core/battle/lightTable.js';
import { createPackFront } from '../core/battle/packFront.js';
import * as L from '../core/battle/battleLayout.js';
import { bindLightGrab } from '../core/battle/lightGrab.js';
import { createLightBodies } from './lightBodies.js';
import { buildLightKinds } from '../data/lightKinds.js';
import { BROOD_LEECHER_BRAKE_ACCEL, BROOD_PLASMA_TYPE, BROOD_PLAYER_RAM_SPEED,
  BROOD_PLOW_MIN_MASS, BROOD_PLOW_MIN_SPEED, BROOD_CHARGER_SHOVE_DV, BROOD_CHARGER_SLAM_DAMAGE } from '../data/swarmBrood.js';
import { UNCAUSED_HULL_SHARE } from '../combat/impulseKernel.js';
import { STATUS_DEFS } from '../data/combatDefs.js';
import { modelTruthBoltRadius } from '../data/modelTruth.js';
import { TUG } from '../ai/kinds/tug.js';
import { LAGRANGE_HALF_X, LAGRANGE_HALF_Z, LAGRANGE_LEVEL_ID } from '../data/lagrangeLevel.js';
import { CRYO_HALF_X, CRYO_HALF_Z, CRYO_LEVEL_ID } from '../data/cryoLevel.js';
import { makeEnemySpawnSpec } from './enemySpawnSpec.js';
import { SWARM_RANK_FLAME_ID, swarmRunRank } from '../data/swarmRanks.js';
import { applySwarmFeelSpec } from './waveMaterialization.js';
import { MINE_ARM_DELAY_S, MINE_BLAST_DAMAGE, MINE_HULL, MINE_TRIGGER_RADIUS } from './mines.js';
import { activeSwarmSpaceLevel } from './swarmSpaceLevelRuntime.js';
import { swarmRamTakenScale } from './runModifierReads.js';
import { DOCTRINE_TIMINGS } from '../ai/combatDoctrine.js';
import { playerTowedLure } from '../ai/towedLure.js';
import { playerOwnsBody } from '../combat/playerOwnsBody.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { resolveArenaFloorLaw } from '../core/physics.js';
import { couplingScale, fieldAffectsBody, sampleFieldAcceleration } from '../core/fields/fieldKernel.js';
import { FIELD_COUPLING, FIELD_KINDS, FIELD_MAX_ACCEL } from '../data/fields.js';
import { BURNING_SPREAD, FLAME_RANK } from '../combat/statuses.js';
import { indexedShipLikeScan, indexedTypeScan } from '../world/livingWorldViews.js';
import { hash32 } from '../core/rng.js';
import { isSwarmRuleset } from './survivalSwarm.js';

/** Half the grid's width: bodies farther than this from the pilot cannot matter to a row. */
const WINDOW = L.CELL * 62;
const CAUSE_NAMES = Object.freeze(['direct', 'direct', 'explosive', 'terrain', 'fire', 'field', 'tether', 'self', 'clear']);
const RESETS = Object.freeze(['run:started', 'run:ended', 'sector:enter', 'sector:exit', 'save:restoring',
  'save:loaded', 'game:new', 'game:newGame']);
/** Type of an index lane, and how the table treats it. */
const LANES = Object.freeze([['asteroids', 'asteroid'], ['wrecks', 'wreck'], ['payloads', 'payload'], ['stations', 'station']]);
const RAM_ORIGIN = 'brood_charger';
/** Damage numbers: a crowd is told as a few totals, one per patch of ground, a few times a second. */
export const LIGHT_NUMBERS = Object.freeze({ everyS: 0.25, cellWu: 120, most: 4 });

/** Step settings. The first group is the game's own number; the rest have no source and are the owner's to judge. */
export const LIGHT_LAW = Object.freeze({
  bowl: BROOD_PLOW_MIN_SPEED,         // a thing out of control, or a hull, moving this fast hits like a ball
  shove: BROOD_LEECHER_BRAKE_ACCEL,   // the most speed per second a crowd can give the pilot or a full ship
  uncausedMax: UNCAUSED_HULL_SHARE,   // Adventure: a bump nobody caused takes at most this share, and never kills
  plough: BROOD_PLOW_MIN_SPEED,       // today's plough law: this speed (the pilot's below) kills a light body outright
  ploughPlayer: BROOD_PLAYER_RAM_SPEED,
  ploughMass: BROOD_PLOW_MIN_MASS,    // loose things nobody threw need this mass, or pebbles would shred a swarm
  ploughHull: 20,                     // only bodies with less hull than this
  tumble: 1.2, spread: 140, bleed: 420,
  fireWait: 0.4,                      // seconds a new flame waits before it jumps: how fast a fire crosses a crowd
  fireAsh: 6,                         // seconds a burnt-out body cannot catch from a neighbour again
  fireChance: 0.1,                    // chance per try and neighbour that the pilot's bombs and hazards spread
  fireChanceFlame: 0.35,              // the same from Flame rank 2, whose hulls light what they touch twice as often
});
const BURNING = STATUS_DEFS.find((d) => d.id === 'status_burning');

export const battle = {
  name: 'battle',

  init(ctx) {
    this.destroy();
    this.ctx = ctx;
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this.registry = ctx.registry || null;
    this._kinds = null;
    this._table = null;
    this._queue = [];
    this._outside = [];
    this._hurt = new Map();
    this._hurtAt = 0;
    this._unsubs = [];
    /** How a body grabbed out of the table died, for the kill row told at the next reap. */
    this._how = new Map();
    /** Rows the Rope or telekinesis hold as full bodies. */
    this.bodies = createLightBodies(this);
    bindLightGrab(ctx.state, this.bodies);
    this.pack = createPackFront({
      table: () => this._table,
      brood: () => this.helpers.brood || null,
      arena: () => this.registry?.get?.('swarmArena') || null,
      credited: (ownerId) => this._credited(ownerId),
      getEntity: (id) => this.state.entities?.get?.(id) || null,
      spawn: (request) => this._enqueue(request),
      queued: () => this._queue.length,
      held: () => this.bodies.heldEnemies(),
    });
    this.helpers.pack = this.pack;
    /** Lasting areas on the rows: each owner sets one source, asked every step that rows are alive. */
    this.helpers.lightAreas ||= new Map();
    /** For the picture: the table (world.* views, origin), or null while empty. */
    this.helpers.lightTable = () => this._table;
    if (typeof this.bus?.on !== 'function') return;
    for (const name of RESETS) this._unsubs.push(this.bus.on(name, () => this.reset()));
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    if (this.helpers && this.helpers.pack === this.pack) { delete this.helpers.pack; delete this.helpers.lightTable; }
  },

  newGame() { this.reset(); },

  reset() {
    this._queue.length = 0;
    this._outside.length = 0;
    this._hurt.clear();
    this._hurtAt = 0;
    this._epoch = (this._epoch || 0) + 1;
    this.bodies?.reset();
    this._how?.clear();
    this._table?.reset(this._seed());
    if (this.state?.battle) this._publish();
  },

  update(dt, state = this.state) {
    if (!this._queue.length && (!this._table || this._table.idle())) {
      if (state.battle && (state.battle.enemies || state.battle.queued)) this._publish();
      // The last kills of a wave still owe their number.
      this._tellHurt(state);
      return;
    }
    const player = state.entities?.get?.(state.playerId) || null;
    const lure = player ? playerTowedLure(state, state.player?.tether) : null;
    const signature = lure && lure.lure.hot === true ? lure.towed : player;
    if (!signature?.pos) return;
    const table = this._ensureTable();
    table.follow(signature.pos.x, signature.pos.z);
    table.begin();
    this.bodies.settle();
    this._writeSettings(table, dt, state, player, signature);
    this._writeOutside(table, state, player, signature);
    this._writeZones(table, state);
    this._birth(table, signature);
    table.run();
    this._drain(table);
    this._tellHurt(state);
    this._publish();
  },

  _publish() {
    const t = this._table;
    const out = this.state.battle ||= { enemies: 0, queued: 0, origin: { x: 0, z: 0 } };
    out.enemies = (t?.enemies() || 0) + (this.bodies?.heldEnemies() || 0);
    out.queued = this._queue.length;
    out.origin.x = t?.origin.x || 0;
    out.origin.z = t?.origin.z || 0;
    // The picture's filler (renderTable) reads the table through these three.
    out.world = t?.world || null;
    out.originX = out.origin.x;
    out.originZ = out.origin.z;
  },

  _seed() { return hash32(this.state?.meta?.seed || 1, this.state?.run?.seed || 0, 'light') || 1; },

  kinds() {
    return this._kinds ||= buildLightKinds({ makeSpec: makeEnemySpawnSpec, applyFeel: applySwarmFeelSpec,
      doctrine: DOCTRINE_TIMINGS, boltRadius: modelTruthBoltRadius, statuses: STATUS_DEFS,
      tug: { ...TUG, damage: BROOD_CHARGER_SLAM_DAMAGE, shoveDv: BROOD_CHARGER_SHOVE_DV },
      mine: { triggerRadius: MINE_TRIGGER_RADIUS, damage: MINE_BLAST_DAMAGE,
        hull: MINE_HULL, armS: MINE_ARM_DELAY_S } });
  },

  _ensureTable() {
    return this._table ||= createLightTable({ kinds: this.kinds(), seed: this._seed() });
  },

  _enqueue({ enemyId, x, z, vx = 0, vz = 0, hx = 0, hz = 0, swarm = isSwarmRuleset(this.state?.run?.ruleset) } = {}) {
    const kind = this.kinds().indexOf(enemyId, swarm);
    if (!kind || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    this._queue.push({ kind, x, z, vx, vz, hx, hz });
    return true;
  },

  _birth(table, signature) {
    for (const s of this._queue) {
      let { hx, hz } = s;
      if (!hx && !hz) {
        const d = Math.hypot(signature.pos.x - s.x, signature.pos.z - s.z) || 1;
        hx = (signature.pos.x - s.x) / d;
        hz = (signature.pos.z - s.z) / d;
      }
      table.spawn(s.kind, L.ENEMY, s.x, s.z, s.vx, s.vz, hx, hz);
    }
    this._queue.length = 0;
  },

  _writeSettings(table, dt, state, player, signature) {
    const f = table.F, o = table.origin;
    const px = signature.pos.x - o.x, pz = signature.pos.z - o.z;
    const half = L.CELL * table.world.caps.cols / 2;
    f[L.F_DT] = dt;
    f[L.F_GX] = Math.floor((px - half) / L.CELL) * L.CELL;
    f[L.F_GZ] = Math.floor((pz - half) / L.CELL) * L.CELL;
    f[L.F_AIMX] = px;
    f[L.F_AIMZ] = pz;
    f[L.F_AIMVX] = signature.vel?.x || 0;
    f[L.F_AIMVZ] = signature.vel?.z || 0;
    f[L.F_AIMR] = signature.radius || 6;
    f[L.F_HUNT] = state.mode === 'flight' && player.alive !== false ? 1 : 0;
    // In Swarm a bump nobody caused is free; elsewhere it wounds a little and never kills (impulseKernel's law).
    const swarm = state.run?.kind === 'survival' && isSwarmRuleset(state.run.ruleset);
    f[L.F_BOWL] = LIGHT_LAW.bowl;
    f[L.F_TUMBLE] = LIGHT_LAW.tumble;
    f[L.F_SHOVE] = LIGHT_LAW.shove;
    f[L.F_SPREAD] = LIGHT_LAW.spread;
    f[L.F_BLEED] = LIGHT_LAW.bleed;
    f[L.F_UNCAUSED] = swarm ? 0 : 1;
    f[L.F_UNCAUSEDMAX] = LIGHT_LAW.uncausedMax;
    // Fields: the kernel's own coupling numbers. Fire: the ship burn's own beat, heat and reach.
    f[L.F_FIELDREF] = FIELD_COUPLING.refMass;
    f[L.F_FIELDMIN] = FIELD_COUPLING.minShipCouple;
    f[L.F_FIELDMAX] = FIELD_MAX_ACCEL;
    f[L.F_ENVRADIUS] = 16;
    f[L.F_ENVMIN] = 0.55;
    f[L.F_ENVMAX] = 1.25;
    f[L.F_PICKCOUPLE] = FIELD_COUPLING.pickupCouple;
    f[L.F_ZONETICK] = 0.25;
    f[L.F_FIRESECONDS] = BURNING.durationTicks / 60;
    f[L.F_FIRETICK] = BURNING.periodic.everyTicks / 60;
    f[L.F_FIREHEAT] = BURNING.periodic.packet.channels.thermal / f[L.F_FIRETICK];
    f[L.F_FIREEDGE] = BURNING_SPREAD.hullEdgeWu;
    f[L.F_FIREBEAT] = BURNING_SPREAD.everyTicks / 60;
    f[L.F_FIREWAIT] = LIGHT_LAW.fireWait;
    f[L.F_FIREASH] = LIGHT_LAW.fireAsh;
    // Only the pilot's fire spreads, or detonators going off by themselves would eat his kills. Flame's ranks keep
    // their meaning: rank 1 lights only what it hits.
    f[L.F_FIRECHANCE] = 0;
    const flame = swarmRunRank(state.run, SWARM_RANK_FLAME_ID);
    f[L.F_FIREMINE] = flame === 1 ? 0 : flame >= FLAME_RANK.spreadRank ? LIGHT_LAW.fireChanceFlame : LIGHT_LAW.fireChance;
    const room = roomOf(state);
    f[L.F_MINX] = room ? room.x - room.halfX - o.x : 0;
    f[L.F_MAXX] = room ? room.x + room.halfX - o.x : 0;
    f[L.F_MINZ] = room ? room.z - room.halfZ - o.z : 0;
    f[L.F_MAXZ] = room ? room.z + room.halfZ - o.z : 0;
  },

  /** Player first, then what a row can hit: from the indexed lanes, never a walk of every entity. */
  _writeOutside(table, state, player, signature) {
    const { out, h, caps } = table.world;
    const o = table.origin, list = this._outside;
    list.length = 0;
    const add = (e, kind, fixed) => {
      const i = list.length;
      if (i >= caps.outside) return;
      const mass = Number(e.mass) > 0 ? e.mass : 1;
      out.O_X[i] = e.pos.x - o.x;
      out.O_Z[i] = e.pos.z - o.z;
      out.O_VX[i] = e.vel?.x || 0;
      out.O_VZ[i] = e.vel?.z || 0;
      out.O_R[i] = e.radius || 6;
      out.O_INVM[i] = fixed ? 0 : 1 / mass;
      out.O_KIND[i] = kind;
      out.O_TEAM[i] = e.team || 0;
      const owned = playerOwnsBody(state, e);
      out.O_CREDIT[i] = owned ? 1 : 0;
      // Cruising through a crowd only shoves it aside; the ram is a hull boosting or fitted for it, as it is for pay.
      const cruising = e === player && !owned;
      out.O_RAM[i] = cruising ? 0 : 1;
      out.O_PLOUGH[i] = cruising ? 0 : ploughSpeed(e, owned, state.playerId, player.team);
      out.O_PLOUGHHULL[i] = LIGHT_LAW.ploughHull;
      list.push(e);
    };
    const near = (e) => e && e !== signature && e.alive !== false && e.collides !== false && e.pos
      && Math.abs(e.pos.x - signature.pos.x) < WINDOW && Math.abs(e.pos.z - signature.pos.z) < WINDOW;
    // Index 0 is the pilot's mark: the hull, or the hot lure the swarm has been fooled by.
    add(signature, 1, false);
    if (signature !== player && player?.pos) add(player, 1, false);
    for (const e of indexedShipLikeScan(state)) {
      if (e !== player && (e?.type === 'ship' || e?.type === 'drone') && near(e)) add(e, 2, false);
    }
    for (const [bucket, type] of LANES) {
      for (const e of indexedTypeScan(state, bucket)) {
        if (e?.type !== type || !near(e)) continue;
        const fixed = type === 'station' || !isDynamicPhysicsBodyEntity(e);
        add(e, fixed ? 4 : 3, fixed);
      }
    }
    h[L.H_ON] = list.length;
  },

  /**
   * One row per lasting area: every live field that moves an enemy, then what the other owners add. A source is
   * `(put, putField, state)`; put takes {x, z, r} and any of pull, fall, swirl, pow, damp, hurt, slow, fire,
   * credit, or a cone as {dir, halfAngleRad, cone: true}.
   */
  _writeZones(table, state) {
    const { z, h, caps } = table.world;
    const o = table.origin;
    let n = 0;
    const put = (a) => {
      if (n >= caps.zones || !(a.r > 0)) return;
      const at = n++ * L.Z_W;
      z.fill(0, at, at + L.Z_W);
      z[at + L.Z_X] = a.x - o.x;
      z[at + L.Z_Z] = a.z - o.z;
      z[at + L.Z_R] = a.r;
      z[at + L.Z_PULL] = a.pull || 0;
      z[at + L.Z_FALL] = a.fall || 0;
      z[at + L.Z_SWIRL] = a.swirl || 0;
      z[at + L.Z_POW] = a.pow || 0;
      z[at + L.Z_DAMP] = a.damp || 0;
      z[at + L.Z_SOFT] = a.soft || 0;
      z[at + L.Z_HURT] = a.hurt || 0;
      z[at + L.Z_SLOW] = a.slow || 0;
      z[at + L.Z_FIRE] = a.fire || 0;
      z[at + L.Z_CREDIT] = a.credit ? 1 : 0;
      z[at + L.Z_SHAPE] = a.shape || 0;
      z[at + L.Z_HALF] = a.half || 0;
      if (a.cone || a.shape) { z[at + L.Z_CONEX] = a.dir.x; z[at + L.Z_CONEZ] = a.dir.z; }
      z[at + L.Z_CONEC] = a.cone ? Math.cos(a.halfAngleRad) : 0;
    };
    const putField = (field, credit = field.ownerId === state.playerId) => {
      const row = zoneOf(field, state.simTime || 0);
      if (row) put({ ...row, x: field.center.x, z: field.center.z, r: field.radius, dir: field.dir,
        halfAngleRad: field.halfAngleRad, credit });
    };
    for (const field of this.registry?.get?.('fields')?.kernelList?.() || []) putField(field);
    for (const source of this.helpers.lightAreas?.values() || []) source(put, putField, state);
    h[L.H_ZN] = n;
  },

  /** Read the step's news once, in order, and tell the owner of each. Kills are told together at the end. */
  _drain(table) {
    const world = table.world, state = this.state, origin = table.origin, list = this._outside;
    const meta = this.kinds().meta;
    const dead = [];
    const how = new Map();
    const epoch = this._epoch;
    const pilot = state.entities?.get?.(state.playerId);
    world.drain((type, slot, gen, x, z, a, b, c, kind, dx, dz, team) => {
      const wx = x + origin.x, wz = z + origin.z;
      // A listener ended the run while the list was being read: the rest belongs to a table that is gone.
      if (this._epoch !== epoch) return;
      // A row told this step may already be buried or reborn: who did it rides in the event, never in the row.
      const pattern = meta[kind]?.pattern || 'hit';
      const spares = (target) => target === pilot && team === pilot.team;
      if (type === L.E_STRIKE) {
        const target = list[a];
        if (target && !spares(target)) {
          const ram = pattern === 'RAM';
          this._hurtOutside(target, ram ? b * swarmRamTakenScale(state) : b, wx, wz,
            ram ? RAM_ORIGIN : `light_${pattern.toLowerCase()}`);
          this._shove(target, { x: dx, z: dz }, c);
        }
      } else if (type === L.E_SHOTHIT) {
        const target = list[a];
        if (target && !spares(target)) {
          this._hurtOutside(target, b, wx, wz, 'light_shot');
          this._shove(target, { x: dx, z: dz }, c);
        }
      } else if (type === L.E_CRASH) {
        // What it met: the pilot's hull, something of his making, or (-1) another row or a wall.
        const other = a >= 0 ? list[a] : null;
        how.set(`${slot}:${gen}`, other === pilot && pilot ? 'ram' : 'thrown');
      } else if (type === L.E_HURT) {
        // Only the pilot's own work is printed, as for ships in Swarm (dx carries that on a hurt row).
        if (dx > 0 && meta[kind]?.role !== 'none' && b !== L.C_SELF && b !== L.C_CLEAR && a > 0) this._addHurt(wx, wz, a);
      } else if (type === L.E_SHOVE) {
        if (list[a]) queuePhysicsImpulse(list[a], { x: b, z: c }, { tick: state.tick });
      } else if (type === L.E_BLAST) {
        for (const e of list) {
          if ((e.type !== 'ship' && e.type !== 'drone') || spares(e)) continue;
          if (Math.hypot(e.pos.x - wx, e.pos.z - wz) > a + (e.radius || 6)) continue;
          this._hurtOutside(e, b, wx, wz, 'light_blast');
          this._shove(e, away(wx, wz, e.pos), c);
        }
        this.bus?.emit('light:blast', { pos: { x: wx, z: wz }, radius: a });
      } else if (type === L.E_DIED) {
        // The row may already be reborn: take everything from the event.
        const died = meta[c];
        if (a !== L.C_CLEAR && died && died.role !== 'none') {
          dead.push({ kind: died.id, cause: CAUSE_NAMES[a] || 'direct', credited: b > 0, x: wx, z: wz,
            how: b > 0 && a === L.C_CRASH ? how.get(`${slot}:${gen}`) || this._how.get(`${slot}:${gen}`) || null : null,
            key: `light:${slot}:${gen}`, level: died.level, threat: died.threat, role: died.role,
            factionId: died.factionId, bountyCr: died.bountyCr, shipClass: died.shipClass, mass: died.mass });
        }
      }
    });
    this._how.clear();
    if (dead.length && this._epoch === epoch) this._tellKills(dead);
  },

  _addHurt(x, z, amount) {
    const key = `${Math.floor(x / LIGHT_NUMBERS.cellWu)}:${Math.floor(z / LIGHT_NUMBERS.cellWu)}`;
    const cell = this._hurt.get(key);
    if (!cell) { this._hurt.set(key, { x, z, amount }); return; }
    cell.x = x;
    cell.z = z;
    cell.amount += amount;
  },

  /** The biggest few totals; the rest are not printed. */
  _tellHurt(state) {
    if (!this._hurt.size || (state.simTime || 0) < this._hurtAt) return;
    this._hurtAt = (state.simTime || 0) + LIGHT_NUMBERS.everyS;
    const groups = [...this._hurt.values()].sort((p, q) => q.amount - p.amount).slice(0, LIGHT_NUMBERS.most);
    this._hurt.clear();
    this.bus?.emit('light:hurt', { groups });
  },

  /** One event for the whole step's dead. `batches` is the Brood's own receipt shape, one per cause. */
  _tellKills(rows) {
    const run = this.state.run;
    const wave = run?.wave || 0;
    const byCause = new Map();
    for (const row of rows) {
      let batch = byCause.get(row.cause);
      if (!batch) byCause.set(row.cause, batch = { count: 0, removedCount: 0, environmentalCount: 0,
        cause: row.cause, pos: { x: 0, z: 0 }, credits: 0, score: 0, wave });
      batch.removedCount++;
      batch.pos.x = row.x;
      batch.pos.z = row.z;
      if (row.credited) {
        batch.count++;
        batch.credits += row.threat.credits;
        batch.score += row.threat.baseScore;
      } else batch.environmentalCount++;
    }
    this.bus?.emit('light:killed', { wave, count: rows.reduce((n, r) => n + (r.credited ? 1 : 0), 0),
      removedCount: rows.length, rows, batches: [...byCause.values()] });
    // Domino shoves from where the paid dead fell; it already listens for this.
    const paid = rows.filter((r) => r.credited);
    if (paid.length && isSwarmRuleset(run?.ruleset) && run.phase === 'active') {
      this.bus?.emit('swarm:broodDeathPositions', { wave, deaths: paid.map((r) => ({ key: r.key, pos: { x: r.x, z: r.z } })) });
    }
  },

  _hurtOutside(target, damage, x, z, sourceId) {
    if (!target || !(damage > 0) || !(target.type === 'ship' || target.type === 'drone')) return;
    const request = { attackerId: null, targetId: target.id, origin: { kind: 'swarm_brood', id: sourceId },
      packet: scalarHitToDamagePacket({ damage, damageType: BROOD_PLASMA_TYPE, pos: { x, z },
        source: { kind: 'swarm_brood', id: sourceId } }) };
    if (typeof this.helpers.routeCombatDamage === 'function') this.helpers.routeCombatDamage(request);
    else this.registry?.get?.('combat')?.ensureKernel?.().routeDamage(request);
  },

  /** `speed` is the change the hit gives the body, so the impulse is that times its mass. */
  _shove(target, dir, speed) {
    if (!target || !(speed > 0)) return;
    const mass = Number(target.mass) > 0 ? target.mass : 1;
    queuePhysicsImpulse(target, { x: dir.x * speed * mass, z: dir.z * speed * mass }, { tick: this.state.tick });
  },

  /** The Brood's credit rule: the pilot, a living hull on his side, or whatever the arena vouches for. */
  _credited(ownerId) {
    const state = this.state;
    if (ownerId == null) return false;
    if (ownerId === state.playerId) return true;
    const owner = state.entities?.get?.(ownerId);
    if ((owner?.type === 'ship' || owner?.type === 'drone') && owner.alive !== false) {
      const team = state.entities.get(state.playerId)?.team;
      return team != null && owner.team === team;
    }
    return this.registry?.get?.('swarmArena')?.creditsBroodHit?.(ownerId) === true;
  },
};

/** Who ploughs (swarmBrood's rule): the pilot, anything he threw, and heavy loose things. An enemy ship under its
 *  own power never does, or the pirates would mow their own swarm. */
function ploughSpeed(e, owned, playerId, playerTeam) {
  if (e.id === playerId) return LIGHT_LAW.ploughPlayer;
  if (owned) return LIGHT_LAW.plough;
  const enemy = (e.type === 'ship' || e.type === 'drone') && e.team !== playerTeam;
  return !enemy && Number(e.mass) >= LIGHT_LAW.ploughMass ? LIGHT_LAW.plough : 0;
}

function away(x, z, pos) {
  const d = Math.hypot(pos.x - x, pos.z - z) || 1;
  return { x: (pos.x - x) / d, z: (pos.z - z) / d };
}

/** Walls rows must stay inside. Adventure's discs have none yet. */
function roomOf(state) {
  if (state.run?.kind !== 'survival') return null;
  const hall = resolveArenaFloorLaw(state);
  if (hall?.at) return { x: hall.at.x, z: hall.at.z, halfX: hall.halfX, halfZ: hall.halfZ };
  const level = activeSwarmSpaceLevel(state);
  if (!level?.at) return null;
  if (state.run.arenaId === LAGRANGE_LEVEL_ID) return { x: level.at.x, z: level.at.z, halfX: LAGRANGE_HALF_X, halfZ: LAGRANGE_HALF_Z };
  if (state.run.arenaId === CRYO_LEVEL_ID) return { x: level.at.x, z: level.at.z, halfX: CRYO_HALF_X, halfZ: CRYO_HALF_Z };
  return null;
}

const ZONE_BODY = Object.freeze({ mass: 16, type: 'drone', team: 1, fieldResponseMult: 1, id: null, dynamic: true });
const STILL = Object.freeze({ x: 0, z: 0 });

/** The zone row that stands for a field: exact for wells, repulsors, curls and cones (test/battle-core/fields.test.mjs).
 *  A ring-shaped well has no row of its own and is sampled near its core and rim. */
export function zoneOf(field, simTime) {
  if (!field?.center || !(field.radius > 0) || !fieldAffectsBody(field, ZONE_BODY)) return null;
  const row = { pull: 0, swirl: 0, fall: 0, pow: field.falloff, damp: field.damping || 0, soft: 0, cone: false };
  if (field.kind === FIELD_KINDS.CONE && field.dir) {
    const half = field.halfAngleRad;
    return { ...row, pull: -field.strength, damp: 0, cone: true, soft: Math.cos(half) - Math.cos(half + (field.edgeSoftRad || 0)) };
  }
  if (field.kind === FIELD_KINDS.SHEET) return { ...row, pull: field.strength, damp: 0, shape: L.SHAPE_SHEET, half: field.halfWidth };
  if (field.kind === FIELD_KINDS.LANE) return { ...row, pull: field.strength, damp: 0, shape: L.SHAPE_LANE, half: field.halfWidth };
  if (field.kind === FIELD_KINDS.PLANE) return { ...row, shape: L.SHAPE_PLANE };
  if (field.kind === FIELD_KINDS.CURL) return { ...row, swirl: field.strength, pow: 1, damp: 0 };
  if (field.kind === FIELD_KINDS.REPULSOR) return { ...row, pull: -field.strength };
  if (field.kind !== FIELD_KINDS.WELL) return null;
  if (!(field.innerRadius > 0)) return { ...row, pull: field.strength };
  const core = Math.max(field.innerRadius + (field.innerSoft || 0), field.radius * 0.25);
  const at = (r) => -sampleFieldAcceleration({ x: field.center.x + r, z: field.center.z }, STILL, [field], simTime, ZONE_BODY).ax;
  const near = at(core);
  if (Math.abs(near) < 1e-3) return null;
  // The table applies a body's own share (its mass), so the sample is taken back to the bare field.
  return { ...row, pull: near / couplingScale(ZONE_BODY), pow: 1, damp: 0,
    fall: Math.min(1, Math.max(0, at(Math.max(core, field.radius * 0.9)) / near)) };
}

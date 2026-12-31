// The light swarm. One table of rows in Blood memory, one pass per job, one list of what happened; this system
// feeds it the outside world and hands each event to the owner that exists today. Only Adventure light packs
// still in the fight ride the save (the lightPacks section, below); with no row and nothing queued it does nothing.
import { isTumbling } from '../combat/tumbleStatus.js';
import { lightKillWallet, openLightKillReceipt } from '../combat/rewardEligibility.js';
import { createLightTable } from '../core/battle/lightTable.js';
import { hasBlockingPanels } from '../combat/pylonShieldQuery.js';
import { createPanelShotPass } from '../combat/battleShieldShots.js';
import { createPackFront } from '../core/battle/packFront.js';
import * as L from '../core/battle/battleLayout.js';
import { stoneDeckOffset } from '../core/battle/stoneDeck.js';
import { currentSolidDressingRows } from '../core/physicalObstacleQuery.js';
import { bindLightGrab, unbindLightGrab } from '../core/battle/lightGrab.js';
import { releaseRowLock } from '../combat/targetSelect.js';
import { createLightBodies } from './lightBodies.js';
import { createLightPacks } from './lightPacks.js';
import { LIGHT_PACK } from '../data/lightPacks.js';
import { buildLightKinds } from '../data/lightKinds.js';
import { BROOD_LEECHER_BRAKE_ACCEL, BROOD_PLASMA_TYPE, BROOD_PLAYER_RAM_SPEED,
  BROOD_PLOW_MIN_MASS, BROOD_PLOW_MIN_SPEED, BROOD_CHARGER_SHOVE_DV, BROOD_CHARGER_SLAM_DAMAGE,
  SWARM_BROOD_KILL_CAUSES, BROOD_WHIP_BAT_SPEED, BROOD_WHIP_KILL_SPEED, BROOD_DRAG_PER_S } from '../data/swarmBrood.js';
import { broodPowerPass } from './powerVerbs.js';
import { buildBroodKinds, BROOD_FAMILIES, BROOD_SETTINGS, BROOD_AGGRESSION } from '../data/broodKinds.js';
import { borrowProxyWorldPrimitives, proxyScaleFor, resolveCollisionProxyManifest } from '../data/collisionProxyManifests.js';
import { dominoDeltaVelocity } from './swarmLegendaries.js';
import { swarmKillPayMultiplier } from './swarmChain.js';
import { killRewardOrigin } from '../combat/killPayout.js';
import { COLLISION_CONSEQUENCE_LIMITS, readKickStamp, UNCAUSED_HULL_SHARE } from '../combat/impulseKernel.js';
import { kickStampQualifies, pileDriverThrow, strikeHop, swingsWithCrane } from './collisionConsequences.js';
import { WHIP_IMPACT_SOLID } from './masslineImpacts.js';
import { pilotHas } from '../data/pilotRecord.js';
import { STATUS_DEFS } from '../data/combatDefs.js';
import { modelTruthBoltRadius } from '../data/modelTruth.js';
import { TUG } from '../ai/kinds/tug.js';
import { LAGRANGE_HALF_X, LAGRANGE_HALF_Z, LAGRANGE_LEVEL_ID } from '../data/lagrangeLevel.js';
import { CRYO_HALF_X, CRYO_HALF_Z, CRYO_LEVEL_ID } from '../data/cryoLevel.js';
import { makeEnemySpawnSpec } from './enemySpawnSpec.js';
import { SWARM_RANK_FLAME_ID, swarmRunRank, swarmPairLive } from '../data/swarmRanks.js';
import { applySwarmFeelSpec } from './waveMaterialization.js';
import { MINE_ARM_DELAY_S, MINE_BLAST_DAMAGE, MINE_HULL, MINE_STRIKE_MIN_SPEED, MINE_TRIGGER_RADIUS, tellMineSweep } from './mines.js';
import { activeSwarmSpaceLevel } from './swarmSpaceLevelRuntime.js';
import { swarmRamTakenScale } from './runModifierReads.js';
import { DOCTRINE_TIMINGS } from '../ai/combatDoctrine.js';
import { playerTowedLure } from '../ai/towedLure.js';
import { ordinaryBowArmed } from '../combat/ramBlade.js';
import { playerOwnsBody } from '../combat/playerOwnsBody.js';
import { haulCarriedBy, haulStrengthNow, haulVelocityBefore, readHaul } from '../combat/haulState.js';
import { HAUL } from '../data/haul.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { isDynamicPhysicsBodyEntity, physicsBodyMaterial, physicsBodyNativeReady, queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { resolveArenaFloorLaw } from './foundryHallRuntime.js';
import { couplingScale, fieldAffectsBody, sampleFieldAcceleration } from '../core/fields/fieldKernel.js';
import { FIELD_COUPLING, FIELD_KINDS, FIELD_MAX_ACCEL } from '../data/fields.js';
import { BURNING_SPREAD, FLAME_RANK } from '../combat/statuses.js';
import { indexedShipLikeScan, indexedTypeScan } from '../world/livingWorldViews.js';
import { hash32 } from '../core/rng.js';
import { isSwarmRuleset } from './survivalSwarm.js';
import { swarmDepthPay } from '../data/swarmScrap.js';

/** Half the grid's width: bodies farther than this from the pilot cannot matter to a row. */
const WINDOW = L.CELL * 62;
const CAUSE_NAMES = Object.freeze(['direct', 'direct', 'explosive', 'terrain', 'fire', 'field', 'tether', 'self', 'clear']);
const RESETS = Object.freeze(['run:started', 'run:ended', 'sector:enter', 'sector:exit', 'save:restoring',
  'save:loaded', 'game:new', 'game:newGame']);
/** Type of an index lane, and how the table treats it. */
const LANES = Object.freeze([['asteroids', 'asteroid'], ['wrecks', 'wreck'], ['payloads', 'payload'], ['stations', 'station']]);
const RAM_ORIGIN = 'brood_charger';
/** Base run XP for a Brood body the pilot is paid for; the live chain multiplier scales it. */
export const SWARM_BROOD_KILL_XP = 3;
const FAMILY = new Map(BROOD_FAMILIES.map((def) => [def.id, def]));
/** The names combat/damage.js reads for what hurt, by family. */
const BROOD_SOURCE = Object.freeze({ charger: 'brood_charger', spitter: 'brood_acid', formation_drone: 'machine_formation',
  sawblade: 'machine_sawblade', beam_turret: 'machine_beam', mite: 'brood_strain_volatile' });
/** Damage numbers: a crowd is told as a few totals, one per patch of ground, a few times a second. */
export const LIGHT_NUMBERS = Object.freeze({ everyS: 0.25, cellWu: 120, most: 4 });

/** Step settings. The first group is the game's own number; the rest have no source and are the owner's to judge. */
export const LIGHT_LAW = Object.freeze({
  bowl: BROOD_PLOW_MIN_SPEED,         // a thing out of control, or a hull, moving this fast hits like a ball
  shove: BROOD_LEECHER_BRAKE_ACCEL,   // the most speed per second a crowd can give the pilot or a full ship
  kick: BROOD_CHARGER_SHOVE_DV,       // the hardest a Brood attack kicks a ship: a charger's whole pass
  steady: 4,                          // how much of that a kicked ship is open to again each second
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

// The generation is 24 bits (layout.blood). Use arithmetic so slots above 255 keep their high bits.
const contactKey = (slot, gen) => slot * 0x1000000 + gen;

/** Settings that never change after boot, written once when the table is made: bt_reset clears h and g, never f,
 *  and the Blood passes only read these slots (engine/battle/table.blood reset; zones/move/status/brood reads). */
function writeConstantSettings(f, broodFirst) {
  for (const [name, value] of Object.entries(BROOD_SETTINGS)) f[L[`F_${name}`]] = value;
  f[L.F_BOWL] = LIGHT_LAW.bowl;
  f[L.F_HAULSPEED] = HAUL.breakSpeed;
  f[L.F_MINESWEEP] = MINE_STRIKE_MIN_SPEED;
  f[L.F_CRANEMIN] = WHIP_IMPACT_SOLID;
  f[L.F_TUMBLE] = LIGHT_LAW.tumble;
  f[L.F_SHOVE] = LIGHT_LAW.shove;
  f[L.F_SPREAD] = LIGHT_LAW.spread;
  f[L.F_BLEED] = LIGHT_LAW.bleed;
  f[L.F_UNCAUSEDMAX] = LIGHT_LAW.uncausedMax;
  f[L.F_FIELDREF] = FIELD_COUPLING.refMass;
  f[L.F_FIELDMIN] = FIELD_COUPLING.minShipCouple;
  f[L.F_FIELDMAX] = FIELD_MAX_ACCEL;
  f[L.F_ENVRADIUS] = 16;
  f[L.F_ENVMIN] = 0.55;
  f[L.F_ENVMAX] = 1.25;
  f[L.F_PICKCOUPLE] = FIELD_COUPLING.pickupCouple;
  f[L.F_ZONETICK] = 0.25;
  f[L.F_REPORTKIND] = broodFirst;
  f[L.F_FIRESECONDS] = BURNING.durationTicks / 60;
  f[L.F_FIRETICK] = BURNING.periodic.everyTicks / 60;
  f[L.F_FIREHEAT] = BURNING.periodic.packet.channels.thermal / f[L.F_FIRETICK];
  f[L.F_FIREEDGE] = BURNING_SPREAD.hullEdgeWu;
  f[L.F_FIREBEAT] = BURNING_SPREAD.everyTicks / 60;
  f[L.F_FIREWAIT] = LIGHT_LAW.fireWait;
  f[L.F_FIREASH] = LIGHT_LAW.fireAsh;
  // Only the pilot's fire spreads, or detonators going off by themselves would eat his kills.
  f[L.F_FIRECHANCE] = 0;
}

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
    this._cohort = null; // the round's birth ledger, while its bodies can still be asked for
    /** Validated saved packs waiting for the save:loaded reset to pass; consumed exactly once. */
    this._pendingPacks = null;
    this._outside = [];
    this._panelShots = createPanelShotPass(ctx.state);
    this._kicked = new WeakMap(); // ship -> the kick it is still open to, and when that was true
    this._hurt = new Map();
    this._hurtAt = 0;
    this._broodOwed = 0;
    this._lost = null;
    this._outsideLost = this._unseen = this._areasLost = 0;
    this._unsubs = [];
    /** How a grabbed body or a returned missile earned room credit at the next reap. */
    this._how = new Map();
    /** Blast centre by slot:gen for rows a pack blast killed this step, so their receipt samples the blast (row 53). */
    this._blastKills = new Map();
    /** Rows the Rope or telekinesis hold as full bodies. */
    this.bodies = createLightBodies(this);
    bindLightGrab(ctx.state, this.bodies);
    this.brood = this._broodRows();
    this.helpers.broodRows = this.brood;
    this.pack = createPackFront({
      table: () => this._table,
      broodCount: () => this._broodCount(),
      now: () => this.state.simTime || 0,
      // A paused Swarm round takes no blast: neither removal nor receipts (row 227). Adventure has no phase.
      paused: () => { const run = this.state?.run;
        return run?.kind === 'survival' && isSwarmRuleset(run.ruleset) && run.phase !== 'active'; },
      blastKill: (slot, gen, pos) => this._blastKills.set(`light:${slot}:${gen}`, pos),
      returnedKill: (slot, gen) => this._how.set(`${slot}:${gen}`, 'returned_missile'),
      credited: (ownerId) => this._credited(ownerId),
      getEntity: (id) => this.state.entities?.get?.(id) || null,
      spawn: (request) => this._enqueue(request),
      queued: () => this._queue.length,
      waiting: () => this._queue.length - this._queuedBroodCount(),
      held: () => this.bodies.heldEnemies(),
    });
    this.helpers.pack = this.pack;
    this.packs = createLightPacks(this);
    this.pack.takesShot = (ownerId) => this.packs.takesShot(ownerId);
    this.pack.defendAim = (e) => this.packs.defendAim(e);
    /** Lasting areas on the rows: each owner sets one source, asked every step that rows are alive. */
    if (!this.helpers.lightAreas) this.helpers.lightAreas = new Map();
    /** For the picture: the table (world.* views, origin), or null while empty. */
    this.helpers.lightTable = () => this._table;
    if (typeof this.bus?.on !== 'function') return;
    // Flying across a sector line is no new place: nothing on screen may vanish for it.
    this._unsubs.push(this.bus.on('combat:damage', p => this.bodies.struck(p?.targetId, p?.attackerId, p?.targetGeneration)));
    for (const name of RESETS) this._unsubs.push(this.bus.on(name, (p) => {
      if (p?.continuous || p?.noTeleport) return;
      // save:loaded resets first (it would clear the stash); the rows are placed right after, in this same handler.
      if (name === 'save:loaded') { const pending = this._pendingPacks; this.reset(); this._pendingPacks = pending; this.placePacks(); }
      else this.reset();
    }));
  },

  destroy() {
    unbindLightGrab(this.state, this.bodies);
    this.bodies?.reset();
    this._epoch = (this._epoch || 0) + 1;
    this._deadGenerations?.clear();
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    if (this.helpers && this.helpers.pack === this.pack) { delete this.helpers.pack; delete this.helpers.lightTable; delete this.helpers.broodRows; }
  },

  newGame() { this.reset(); },

  /** The lightPacks save section (absent when no pack has anything left). */
  serialize() { return this.packs?.serialize(); },

  /** Validate and stash: battle resets again on save:loaded, so rows are placed only after that reset. */
  deserialize(value) { this._pendingPacks = this.packs?.restoreData(value) || null; },

  placePacks() {
    const pending = this._pendingPacks;
    this._pendingPacks = null;
    if (pending?.length) this.packs.install(pending);
  },

  reset() {
    this._cancelBirths();
    this._pendingPacks = null;
    this._broodOwed = 0;
    this._deadGenerations?.clear();
    this._queue.length = 0;
    this._outside.length = 0;
    this._kicked = new WeakMap();
    this._hurt.clear();
    this._hurtAt = 0;
    this._lost = null;
    this._outsideLost = this._unseen = this._areasLost = 0;
    this._epoch = (this._epoch || 0) + 1;
    releaseRowLock(this.state);
    this.bodies?.reset();
    this.packs?.reset();
    this._how?.clear();
    this._blastKills?.clear();
    this._table?.reset(this._seed());
    if (this.state?.battle) this._publish();
  },

  update(dt, state = this.state) {
    // The casting tick's report is closed this step, whether or not there is a row to add to it.
    if (!this._table || this._table.idle()) broodPowerPass.get(state)?.finish();
    this.packs.update();
    if (!this._queue.length && (!this._table || this._table.idle())) {
      if (state.battle && (state.battle.enemies || state.battle.queued)) this._publish();
      // The last kills of a wave still owe their number.
      this._tellHurt(state);
      return;
    }
    const player = state.entities?.get?.(state.playerId) || null;
    const lure = player ? playerTowedLure(state, state.player?.tether, state.player?.strange?.lit) : null;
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
    this.packs.steer(table, this._outside);
    this._whip(table, state);
    // Take a cast receipt at the force step. The next contact can kill a
    // target and reuse its slot for a piece before the event list is read.
    const cast = broodPowerPass.get(state);
    table.run(cast ? () => this._castReport(table, cast, dt) : null,
      hasBlockingPanels(state) ? this._panelShots : null);
    this._drain(table);
    this._fieldReport(table, state, dt);
    this._tellHurt(state);
    this._countLost(table);
    this._publish();
  },

  /**
   * Nothing may vanish quietly: events, births or shots a full list refused, and solid bodies past the outside
   * list. The capacities are sized so this stays zero; tests assert it on state.battle.lost.
   */
  _countLost(table) {
    const h = table.world.h;
    this._outsideLost += this._unseen;
    const events = h[L.H_EDROP], births = h[L.H_REFUSED], shots = h[L.H_QDROP], outside = this._outsideLost, areas = this._areasLost;
    const total = events + births + shots + outside + areas;
    if (total > (this._lost?.total || 0)) {
      if (!this._lost) console.warn(`battle: the table lost things (events ${events}, births ${births}, shots ${shots}, outside ${outside}, areas ${areas})`);
      this._lost = { total, events, births, shots, outside, areas };
    }
  },

  /** The rope's own line, swung fast: it bats the Brood it crosses, and faster it kills them. */
  _whip(table, state) {
    const player = state.entities?.get?.(state.playerId), tether = state.player?.tether;
    if (!player?.pos || !tether?.active || tether.targetId == null) return;
    const load = state.entities.get(tether.targetId);
    if (!load?.pos || !load.vel || load.alive === false) return;
    const speed = Math.hypot(load.vel.x, load.vel.z);
    if (speed < BROOD_WHIP_BAT_SPEED) return;
    const ax = player.pos.x, az = player.pos.z, sx = load.pos.x - ax, sz = load.pos.z - az;
    const half = 2 * Math.max(1, load.data?.broodRemain?.whipMult || 1);
    table.whip(ax, az, sx, sz, half, load.vel.x * 0.55, load.vel.z * 0.55, speed >= BROOD_WHIP_KILL_SPEED);
  },

  /** Count every ship moved on the casting tick, with the life that took the push. */
  _castReport(table, cast, dt) {
    const { f, mark, body } = table.world;
    for (let n = 0; n < f[L.F_TOLDN]; n++) {
      const at = L.F_TOLD + n * L.TOLD_W;
      const field = this._reported[f[at]], i = f[at + 1];
      if (!field || !cast.pending.has(field.id) || mark.CLASS[i] !== L.ENEMY) continue;
      const brood = mark.KIND[i] >= this._kinds.broodFirst;
      const gen = brood ? mark.SERIAL[i] : mark.GEN[i];
      const id = brood ? `brood:${gen}` : `light:${i}:${gen}`;
      const scale = brood && !body.TUMBLE[i] ? dt * (1 - BROOD_DRAG_PER_S * dt) : dt;
      cast.add(field.id, id, gen, table.x(i), table.z(i), f[at + 2] * scale, f[at + 3] * scale);
    }
  },

  /** Ongoing Brood contact effects, sampled and bounded separately from the cast receipt. */
  _fieldReport(table, state, dt) {
    const cast = broodPowerPass.get(state);
    const { f, mark } = table.world;
    const keep = 1 - BROOD_DRAG_PER_S * dt;
    const told = f[L.F_TOLDN];
    const due = [];
    for (let n = 0; n < told; n++) {
      const at = L.F_TOLD + n * L.TOLD_W;
      const field = this._reported[f[at]], i = f[at + 1];
      if (!field || table.dead(i) || mark.KIND[i] < this._kinds.broodFirst) continue;
      const scale = table.world.body.TUMBLE[i] > 0 ? dt : dt * keep;
      const dx = f[at + 2] * scale, dz = f[at + 3] * scale;
      if ((i + state.tick) % 6 === 0) due.push({ i, zone: f[at], fieldId: field.id, kind: field.kind,
        targetId: `light:${i}:${mark.GEN[i]}`, generation: mark.GEN[i], dx, dz });
    }
    // The first two dozen by body, then field: the list is told in zone order.
    if (due.length) {
      const contacts = due.sort((a, b) => a.i - b.i || a.zone - b.zone).slice(0, 24)
        .map(({ i, zone, ...contact }) => contact);
      this.bus?.emit('fields:contacts', { tick: state.tick, contacts });
    }
    cast?.finish();
  },

  _publish() {
    const t = this._table;
    const out = this.state.battle ||= { enemies: 0, queued: 0, origin: { x: 0, z: 0 } };
    out.enemies = (t?.enemies() || 0) + (this.bodies?.heldEnemies() || 0);
    out.queued = this._queue.length;
    // Absent unless something was lost, so a healthy fight's state is unchanged.
    if (this._lost) out.lost = this._lost;
    else delete out.lost;
    out.origin.x = t?.origin.x || 0;
    out.origin.z = t?.origin.z || 0;
    // The mark's height beside the origin, for the drawing side (latched riders, H16); _outside[0] is the mark.
    out.hostY = heightOf(this._outside[0]);
    // The picture's filler (renderTable) reads the table through these three.
    out.world = t?.world || null;
    out.originX = out.origin.x;
    out.originZ = out.origin.z;
  },

  _seed() { return hash32(this.state?.meta?.seed || 1, this.state?.run?.seed || 0, 'light') || 1; },

  /** The light ships' rows and, after them, the Brood's. */
  kinds() {
    if (this._kinds) return this._kinds;
    const light = this._lightKinds();
    const brood = buildBroodKinds({ first: light.rows.length });
    // A wreck left behind stays the payload the rope can take (systems/combat.js), not a row.
    for (const row of brood.rows) row.REMAIN = 0;
    return this._kinds = { rows: [...light.rows, ...brood.rows], meta: [...light.meta, ...brood.meta],
      broodFirst: light.rows.length, indexOf: light.indexOf, broodIndexOf: brood.indexOf };
  },

  _lightKinds() {
    return buildLightKinds({ makeSpec: makeEnemySpawnSpec, applyFeel: applySwarmFeelSpec,
      doctrine: DOCTRINE_TIMINGS, boltRadius: modelTruthBoltRadius, statuses: STATUS_DEFS,
      tug: { ...TUG, damage: BROOD_CHARGER_SLAM_DAMAGE, shoveDv: BROOD_CHARGER_SHOVE_DV },
      mine: { triggerRadius: MINE_TRIGGER_RADIUS, damage: MINE_BLAST_DAMAGE,
        hull: MINE_HULL, armS: MINE_ARM_DELAY_S } });
  },

  _ensureTable() {
    if (this._table) return this._table;
    const table = createLightTable({ kinds: this.kinds(), seed: this._seed() });
    writeConstantSettings(table.F, this.kinds().broodFirst);
    return this._table = table;
  },

  /** False means this body can never be born. `cohort` is the asker's own ledger: {born, cancelled, withdrawn}. */
  _enqueue({ enemyId, x, z, vx = 0, vz = 0, hx = 0, hz = 0, swarm = isSwarmRuleset(this.state?.run?.ruleset), tag = null,
    hull, shield, burn, credit, cohort = null } = {}) {
    const kind = this.kinds().indexOf(enemyId, swarm);
    if (!kind || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    this._queue.push({ kind, x, z, vx, vz, hx, hz, tag, hull, shield, burn, credit, cohort });
    if (cohort) this._cohort = cohort;
    return true;
  },

  /** The table is about to be emptied: tell the round what it asked for and will not get, and what it loses alive. */
  _cancelBirths() {
    const cohort = this._cohort;
    this._cohort = null;
    if (!cohort) return;
    cohort.withdrawn += Math.min(cohort.born, this.pack?.living() || 0);
    for (const q of this._queue) if (q.cohort === cohort) cohort.cancelled++;
  },

  /** Take back the births a pack has not had yet. */
  dropQueued(tag) {
    for (let i = this._queue.length - 1; i >= 0; i--) if (this._queue[i].tag?.packId === tag.packId) this._queue.splice(i, 1);
  },

  /** What the wave planner holds of the Brood's rows. A ticket learns its row when the body is born. */
  _broodRows() {
    const row = (ticket) => (ticket && !ticket.gone && ticket.slot != null && this._table?.live(ticket.slot, ticket.gen)
      ? ticket.slot : -1);
    return {
      spawn: (kindId, x, z, member = null) => {
        const kind = this.kinds().broodIndexOf(kindId);
        if (!kind || !Number.isFinite(x) || !Number.isFinite(z)) return null;
        const ticket = { slot: null, gen: 0, gone: false };
        this._queue.push({ kind, x, z, vx: 0, vz: 0, hx: 0, hz: 0, ticket, member });
        return ticket;
      },
      phase: (ticket) => {
        if (ticket && !ticket.gone && ticket.slot == null) return L.IDLE;
        const i = row(ticket);
        return i < 0 ? -1 : this._table.world.mark.PHASE[i];
      },
      pos: (ticket) => {
        const i = row(ticket);
        return i < 0 ? null : { x: this._table.x(i), z: this._table.z(i) };
      },
      /** Move the warned landing place of an attack that is winding up. */
      aim: (ticket, dx, dz) => {
        const i = row(ticket);
        if (i < 0) return;
        this._table.world.body.TELEX[i] += dx;
        this._table.world.body.TELEZ[i] += dz;
      },
      // A body with a staged part to play keeps its beat: no kill or struck relay sends it off.
      steady: (ticket) => {
        const i = row(ticket);
        if (i < 0) return;
        const { PANIC, KNOT, AGGR, GRIEF } = this._table.world.body;
        PANIC[i] = KNOT[i] = AGGR[i] = GRIEF[i] = 0;
      },
      holdFire: (ticket) => {
        const i = row(ticket);
        if (i >= 0) this._table.world.body.COOL[i] = Math.max(this._table.world.body.COOL[i], 0.1);
      },
      live: () => {
        const out = [];
        const kinds = this.kinds();
        this._eachBrood((i, t) => out.push({ alive: true, pos: { x: t.x(i), z: t.z(i) },
          vel: { x: t.world.body.VX[i], z: t.world.body.VZ[i] }, radius: t.world.body.RAD[i] }));
        for (const q of this._queue) {
          if (q.kind >= kinds.broodFirst) out.push({ alive: true, pos: { x: q.x, z: q.z }, vel: { x: 0, z: 0 }, radius: kinds.rows[q.kind].RADIUS });
        }
        return out;
      },
      clear: () => this._clearBrood(),
      /** Tie a Tendril link behind another, or to a point. A link that broke off stays loose. */
      chain: (ticket, lead, tie = true) => {
        const i = row(ticket);
        if (i < 0) return;
        const t = this._table, body = t.world.body;
        if (lead.slot !== undefined) {
          const j = row(lead);
          if (j < 0) return;
          body.CHAN[i] = j + 1;
          body.CHANSER[i] = t.world.mark.SERIAL[j];
          return;
        }
        if (tie) body.CHAN[i] = -1;
        body.TELEX[i] = lead.x - t.origin.x;
        body.TELEZ[i] = lead.z - t.origin.z;
      },
      kill: (ticket) => {
        const i = row(ticket);
        if (i >= 0) this._table.crush(i, 2 * this._table.world.body.HULL[i], L.C_SHOT, true);
        else if (ticket) ticket.gone = true;
      },
      /** The saucer's surviving pack, including accepted births still waiting for a slot. */
      disc: (x, z, speed, share, wall, beyond = 0) =>
        (this._table?.saucer(x, z, speed, share, wall, beyond) ?? 0) + this._queuedBroodCount(),
      anger: (x, z) => this._table?.anger(x, z, BROOD_AGGRESSION.radius, BROOD_AGGRESSION.seconds),
      /** The Domino legendary's shove. Returns how many moved. */
      shove: (center) => {
        let moved = 0;
        this._eachBrood((i, t) => {
          const dv = dominoDeltaVelocity(center, { x: t.x(i), z: t.z(i) });
          if (!dv.x && !dv.z) return;
          t.push(i, dv.x, dv.z, 0, true);
          moved++;
        });
        return moved;
      },
      count: () => this._broodCount(),
      /** Bury and tell what has died since the last step, while its round is still the live one. */
      settle: () => this._settleDeaths(),
    };
  },

  /** Every living Brood body's slot. */
  _eachBrood(visit) {
    const t = this._table;
    if (!t || !t.rows()) return;
    const { mark, h } = t.world, first = this.kinds().broodFirst;
    for (let i = 0; i < h[L.H_BHIGH]; i++) {
      if (mark.CLASS[i] === L.ENEMY && mark.KIND[i] >= first && !t.dead(i)) visit(i, t);
    }
  },

  /** Alive or waiting to be born. The light ledger must not wait on these. */
  _broodCount() {
    let n = this._queuedBroodCount();
    this._eachBrood(() => n++);
    return n;
  },

  _queuedBroodCount() {
    if (!this._queue.length) return 0;
    const first = this.kinds().broodFirst;
    let n = 0;
    for (const q of this._queue) if (q.kind >= first) n++;
    return n;
  },

  /** A new plan sweeps the last round's Brood away: no bursts, no young, no wrecks, no pay. */
  _clearBrood() {
    // Like Resume, start each new wave without a previous wave's impact protection.
    this._kicked = new WeakMap();
    const first = this._queue.length || this._table ? this.kinds().broodFirst : 0;
    for (let i = this._queue.length - 1; i >= 0; i--) {
      if (this._queue[i].kind < first) continue;
      if (this._queue[i].ticket) this._queue[i].ticket.gone = true;
      this._queue.splice(i, 1);
    }
    const t = this._table;
    if (!t) return;
    const { mark, shot, h } = t.world;
    // Shots outlive the last body row: the row sweep waits for rows, the shot clearing below does not.
    if (t.rows()) for (let i = 0; i < h[L.H_BHIGH]; i++) if (mark.CLASS[i] && mark.KIND[i] >= first) t.free(i);
    // Pools, and lobs still in the air: they expire as nothing.
    for (let s = 0; s < h[L.H_QN]; s++) {
      if (shot.Q_STYLE[s] !== 3 && !(shot.Q_STYLE[s] === 2 && shot.Q_KIND[s] >= first)) continue;
      shot.Q_STYLE[s] = shot.Q_LIFE[s] = shot.Q_DAMAGE[s] = shot.Q_BLAST[s] = 0;
    }
  },

  /**
   * Bodies are born in the order they were asked for, while the table has a free row. The rest keep their place in
   * the queue and are born as rows come free: a full table makes a body late, never lost.
   */
  _birth(table, signature) {
    const { h, caps } = table.world;
    let done = 0;
    for (const s of this._queue) {
      if (h[L.H_BLIVE] >= caps.bodies) break;
      let { hx, hz } = s;
      if (!hx && !hz) {
        const d = Math.hypot(signature.pos.x - s.x, signature.pos.z - s.z) || 1;
        hx = (signature.pos.x - s.x) / d;
        hz = (signature.pos.z - s.z) / d;
      }
      const slot = table.spawn(s.kind, L.ENEMY, s.x, s.z, s.vx, s.vz, hx, hz);
      if (slot < 0) break; // counted by the table as refused (_countLost)
      done++;
      if (s.cohort) s.cohort.born++;
      if (s.hull !== undefined || s.shield !== undefined || s.burn || s.credit) {
        const body = table.world.body;
        if (Number.isFinite(s.hull)) body.HULL[slot] = Math.min(body.HULLMAX[slot], Math.max(0, s.hull));
        if (Number.isFinite(s.shield)) body.SHIELD[slot] = Math.max(0, s.shield);
        if (s.burn > 0) { body.BURN[slot] = s.burn; if (!(body.HEAT[slot] > 0)) body.HEAT[slot] = table.F[L.F_FIREHEAT]; }
        if (s.credit > 0) body.CREDIT[slot] = Math.max(body.CREDIT[slot] || 0, s.credit);
      }
      if (s.tag) this.packs.born(slot, table.world.mark.GEN[slot], s.tag);
      if (s.member != null) table.world.mark.SQUAD[slot] = s.member + 1;
      if (s.ticket) { s.ticket.slot = slot; s.ticket.gen = table.world.mark.GEN[slot]; }
    }
    this._queue.splice(0, done);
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
    f[L.F_UNCAUSED] = swarm ? 0 : 1;
    const landings = swarm && this.helpers.packLandings;
    // Row zero can be the lure. Only the real pilot gets through a pack.
    f[L.F_BOWROW] = ordinaryBowArmed(state) ? (signature === player ? 1 : 2) : 0;
    f[L.F_RAMMIN] = landings?.ram || 0;
    f[L.F_FIREMIN] = landings?.storm || 0;
    f[L.F_STRIKEMIN] = COLLISION_CONSEQUENCE_LIMITS.damageDeltaV;
    // Flame's ranks keep their meaning: rank 1 lights only what it hits.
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
    const meteorShower = pilotHas(state, 'evolution_meteor_shower');
    const strike = swarmPairLive(state.run, 'strike');
    const wreckingBall = pilotHas(state, 'evolution_wrecking_ball');
    const pileDriver = pilotHas(state, 'evolution_pile_driver');
    const carriers = this._haulRows ??= [];
    carriers.length = 0;
    let shapesBySlot = exportedShapes.get(out);
    if (!shapesBySlot) exportedShapes.set(out, shapesBySlot = []);
    this._unseen = 0;
    // Every row goes through here. `s` is one solid shape of a wall, or null for a disc; a split wall's `first` row alone
    // carries what the entity is counted or spent for.
    const put = (e, kind, invMass, s, first, credit, ram, plough, ploughHull, kick = false) => {
      const i = list.length;
      if (i >= caps.outside) { this._unseen++; return; }
      const body = e.physicsBody;
      out.O_X[i] = (s ? s.x : e.pos.x) - o.x;
      out.O_Z[i] = (s ? s.z : e.pos.z) - o.z;
      out.O_Y[i] = heightOf(e);
      out.O_VX[i] = e.vel?.x || 0;
      out.O_VZ[i] = e.vel?.z || 0;
      // The native body's radius where it has one: the table's one radius for every reader (row 106).
      out.O_R[i] = s ? s.r : body && Number.isFinite(body.radius) && body.radius > 0 ? body.radius : e.radius ?? 6;
      // Only stone and Foundry steel stop a light body's beam (row 115); JavaScript decides, Blood reads.
      let beam = 0;
      if (e.type === 'asteroid' || e.data?.foundryHallBox || e.dressingResident) {
        const material = physicsBodyMaterial(e);
        beam = material === 'sensor' || material === 'massline_sensor' ? 0 : 1;
      }
      out.O_BEAM[i] = beam;
      // Blood only reads these columns. A new wall shape or a change to/from a disc (null)
      // rewrites all seven. Position, radius, glue and ownership still change independently.
      if (shapesBySlot[i] !== s) {
        out.O_HX[i] = s ? s.hx : 0;
        out.O_HZ[i] = s ? s.hz : 0;
        out.O_COS[i] = s ? s.cos : 1;
        out.O_SIN[i] = s ? s.sin : 0;
        out.O_ROUND[i] = s?.round || 0;
        out.O_STONE[i] = s?.stone ? stoneDeckOffset(table.world, s.stone) : 0;
        out.O_SCALE[i] = s?.scale || 0;
        shapesBySlot[i] = s;
      }
      out.O_INVM[i] = invMass;
      out.O_KIND[i] = kind;
      out.O_HAUL[i] = 0;
      out.O_HAULMASS[i] = 0;
      out.O_STRIKE[i] = 0;
      out.O_TEAM[i] = e.team || 0;
      out.O_CREDIT[i] = credit;
      out.O_RAM[i] = ram;
      out.O_PLOUGH[i] = plough;
      out.O_PLOUGHHULL[i] = ploughHull;
      out.O_KICK[i] = kick ? COLLISION_CONSEQUENCE_LIMITS.damageDeltaV : 0;
      const remain = first && e.type === 'payload' ? e.data?.broodRemain : null;
      out.O_SALVAGE[i] = remain ? e.id : 0;
      // Set only while it is one of ours to spend; the table pins the first body it flies into.
      out.O_GLUE[i] = remain?.glueS > 0 ? remain.glueS : 0;
      list.push(e);
    };
    const add = (e, kind) => {
      // An ally the pilot brushed against is still flying itself: only out of control, or on his line, is it his ball.
      const owned = playerOwnsBody(state, e) && (e === player || !friendlyShip(e, player.team)
        || state.player?.tether?.targetId === e.id || isTumbling(state, e));
      // Cruising through a crowd only shoves it aside; the ram is a hull boosting or fitted for it, as it is for pay.
      const cruising = e === player && !owned;
      // Nor does an enemy ship under its own power run down the swarm it flies with; one the pilot threw does.
      // It is not shoved by them either (move.blood reads a ship's 0 here): it must hold still to wind up an attack.
      const ram = cruising || (!owned && enemyShip(e, player.team)) ? 0
        : kind === 2 && owned && swingsWithCrane(state, e) ? 2 : 1;
      const base = list.length;
      // Only the pilot's hull is the driver (never a lure), and only the
      // body that actually carries the kick can continue through a pack.
      const stamp = (meteorShower || wreckingBall || strike) && owned && kind !== 1 ? readKickStamp(e, state) : null;
      const kick = kind === 1 ? e === player && pileDriver : kickStampQualifies(stamp)
        && (wreckingBall || stamp.record.tag === 'plow_launch');
      // A cruising pilot still pops what is brittle (the Brood), unpaid; no hull is low enough to count.
      put(e, kind, 1 / (Number(e.mass) > 0 ? e.mass : 1), null, true, owned ? 1 : 0, ram,
        cruising ? LIGHT_LAW.ploughPlayer : ploughSpeed(e, owned, state.playerId, player.team),
        cruising ? 0 : LIGHT_LAW.ploughHull, kick);
      if (owned && kind !== 1 && base < list.length) {
        out.O_HAULMASS[base] = haulBreakMass(state, e);
        if (strike) out.O_STRIKE[base] = strikeHop(state, e, stamp);
      }
      if (e._haul === 'core' && base < list.length) {
        const carrier = haulCarriedBy(state, e.id, e.occupantGeneration ?? null);
        if (carrier?.shape?.manifest && carrier.shape.manifest === e.physicsBody.collisionProxyManifest) {
          carriers.push(base);
          // Signed one-based row. Held and flying hauls can coexist, each with one recoil budget.
          out.O_HAUL[base] = carrier === state.haulFlying ? -(base + 1) : base + 1;
        }
      }
    };
    // A body whose native replacement failed this life is not written at all: no ghost cover (row 117).
    const near = (e) => e && e !== signature && e.alive !== false && e.collides !== false && e.pos
      && physicsBodyNativeReady(e)
      && Math.abs(e.pos.x - signature.pos.x) < WINDOW && Math.abs(e.pos.z - signature.pos.z) < WINDOW;
    // Index 0 is the pilot's mark: the hull, or the hot lure the swarm has been fooled by.
    add(signature, 1);
    if (signature !== player && player?.pos) add(player, 1);
    for (const e of indexedShipLikeScan(state)) {
      if (e !== player && (e?.type === 'ship' || e?.type === 'drone') && near(e)) add(e, 2);
    }
    // A fixed wall enters as one row per solid primitive (a doorway stays open); everything else as one disc. No lane
    // holds the pilot or a ship, so of add()'s questions only "is it his" is open, asked once for the whole wall.
    const addFixed = (e) => {
      const owned = playerOwnsBody(state, e);
      const plough = ploughSpeed(e, owned, state.playerId, player.team);
      const shapes = wallShapes(e), credit = owned ? 1 : 0;
      if (!shapes.length) put(e, 4, 0, null, true, credit, 1, plough, LIGHT_LAW.ploughHull);
      for (let n = 0; n < shapes.length; n++) put(e, 4, 0, shapes[n], n === 0, credit, 1, plough, LIGHT_LAW.ploughHull);
    };
    for (const [bucket, type] of LANES) {
      for (const e of indexedTypeScan(state, bucket)) {
        if (e?.type !== type || !near(e)) continue;
        const fixed = type === 'station' || !isDynamicPhysicsBodyEntity(e);
        if (fixed) addFixed(e); else add(e, 3);
      }
    }
    // Solid scenery lives outside the entity index. Keep the same first
    // contact for enemy rounds, beams, steering and the pilot's weapons.
    for (const e of currentSolidDressingRows(state)) {
      if (!near(e)) continue;
      const material = physicsBodyMaterial(e);
      if (material !== 'sensor' && material !== 'massline_sensor') addFixed(e);
    }
    // The room's loose props (billet, crate, core) have no index lane of their own.
    for (const e of this.registry?.get?.('survivalArena')?.roomProps?.() || []) {
      // A billet on the crane hangs over the fight and touches nothing on the floor.
      if (e.data?.craneHeld || !near(e)) continue;
      const fixed = !isDynamicPhysicsBodyEntity(e);
      if (fixed) addFixed(e); else add(e, 3);
    }
    // Rapier has one body with the core disc first and a disc for each seated wreck.
    // Keep ordinary rows ahead of extra shapes so no carrier displaces another body.
    for (const base of carriers) {
      const core = list[base], spin = core.angVel || 0;
      const discs = borrowProxyWorldPrimitives(core, core.physicsBody.collisionProxyManifest);
      out.O_R[base] = discs[0].r;
      for (let n = 1; n < discs.length; n++) {
        const i = list.length, p = discs[n];
        if (i >= caps.outside) { this._unseen += discs.length - n; break; }
        // Solve the velocity at the seat, but return the contact and its credit to the carrier.
        put(core, 3, out.O_INVM[base], null, false, out.O_CREDIT[base], out.O_RAM[base],
          out.O_PLOUGH[base], out.O_PLOUGHHULL[base]);
        out.O_X[i] = p.x - o.x;
        out.O_Z[i] = p.z - o.z;
        out.O_R[i] = p.r;
        out.O_HAUL[i] = out.O_HAUL[base];
        out.O_VX[i] -= spin * (p.z - core.pos.z);
        out.O_VZ[i] += spin * (p.x - core.pos.x);
        out.O_BEAM[i] = 0; // a wreck, even on a stone core
      }
    }
    shapesBySlot.length = list.length;
    h[L.H_ON] = list.length;
  },

  /**
   * One row per lasting area: every live field that moves an enemy, then what the other owners add. A source is
   * `(put, putField, state)`; put takes {x, z, r} and any of pull, fall, swirl, pow, damp, hurt, slow, fire,
   * credit, or a cone as {dir, halfAngleRad, cone: true}.
   */
  _writeZones(table, state) {
    const { z, h, caps } = table.world;
    const cast = broodPowerPass.get(state);
    // Admit ordinary light ships to the report only on a manual cast.
    table.F[L.F_REPORTKIND] = cast ? 0 : this._kinds.broodFirst;
    const o = table.origin;
    let n = 0;
    const reported = this._reported = [];
    const put = (a) => {
      if (!(a.r > 0)) return;
      if (n >= caps.zones) { this._areasLost++; return; }
      reported[n] = a.report || null;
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
      z[at + L.Z_REPORT] = a.report ? 1 : 0;
      z[at + L.Z_SHAPE] = a.shape || 0;
      z[at + L.Z_HALF] = a.half || 0;
      if (a.cone || a.shape) { z[at + L.Z_CONEX] = a.dir.x; z[at + L.Z_CONEZ] = a.dir.z; }
      z[at + L.Z_CONEC] = a.cone ? Math.cos(a.halfAngleRad) : 0;
    };
    const putField = (field, credit = field.ownerId === state.playerId) => {
      // A heat recipe (the Kilnback's furnace) has no force: it is a cone that takes hull, rows' as ships'.
      if (field.thermal?.kind === 'burn') {
        put({ x: field.center.x, z: field.center.z, r: field.radius, dir: field.dir, halfAngleRad: field.halfAngleRad,
          cone: !!field.dir && field.halfAngleRad > 0, hurt: field.thermal.damagePerSecond, credit });
        return;
      }
      const row = zoneOf(field, state.simTime || 0);
      // The pilot is told what his own wells and repulsors did to the Brood (_fieldReport).
      const report = field.ownerId === state.playerId
        && (field.kind === FIELD_KINDS.WELL || field.kind === FIELD_KINDS.REPULSOR || cast?.pending.has(field.id)) ? field : null;
      if (row) put({ ...row, x: field.center.x, z: field.center.z, r: field.radius, dir: field.dir,
        halfAngleRad: field.halfAngleRad, credit, report });
    };
    for (const field of this.registry?.get?.('fields')?.kernelList?.() || []) putField(field);
    for (const source of this.helpers.lightAreas?.values() || []) source(put, putField, state);
    h[L.H_ZN] = n;
  },

  _settleDeaths() {
    const table = this._table;
    if (!table || table.idle()) return;
    // Damage listeners can kill another held ship during a receipt. Never
    // start a second reader at the beginning of the same native event list.
    if (this._draining) { this._reapPending = true; return; }
    table.world.call.reap();
    this._drain(table);
  },

  _drain(table) {
    const epoch = this._epoch;
    this._draining = true;
    try {
      for (;;) {
        this._reapPending = false;
        this._readEvents(table);
        if (!this._reapPending || epoch !== this._epoch) break;
        table.world.call.reap();
      }
    } finally { this._draining = false; }
  },

  /** Read the step's news once, in order, and tell the owner of each. Kills are told together at the end. */
  _readEvents(table) {
    const world = table.world, state = this.state, origin = table.origin, list = this._outside;
    const meta = this.kinds().meta;
    const dead = [];
    const generations = world.mark?.GEN;
    let met, spent, victims; // victims: the ships and drones a blast can hurt, found at the step's first blast
    let ramSlot = -1, ramGen = -1;
    const run = state.run;
    const inRound = run?.phase === 'active' && state.mode === 'flight';
    const first = this.kinds().broodFirst;
    const broodDead = [];
    const epoch = this._epoch;
    const sourceWorld = state.world, sectorId = sourceWorld?.currentSectorId;
    const rewardWallet = lightKillWallet(state);
    const pilot = state.entities?.get?.(state.playerId);
    // Adventure's rows are a raid's own: their blasts and bites pass its ships by, and land softer on the pilot.
    const raid = this.packs.adventure();
    const own = (target, team) => raid && target !== pilot && target.team === team;
    const spares = (target, team) => target === pilot && team === pilot.team;
    const toPilot = (target) => (raid && target === pilot ? LIGHT_PACK.damageToPilot : 1);
    world.drain((type, slot, gen, x, z, a, b, c, kind, dx, dz, team) => {
      // A listener ended the run while the list was being read: the rest belongs to a table that is gone.
      if (this._epoch !== epoch) return;
      if (type === L.E_SWEEP) {
        // Reap can already have reused this slot. The impact names both
        // the spent mine and the load that crossed it, in the step's frame.
        const core = list[a];
        if (core) tellMineSweep(this.bus, `light:${slot}:${gen}`, null,
          { x: x + origin.x, z: z + origin.z }, core, c < 0 ? 'throw' : 'line', b);
        return;
      }
      if (type === L.E_LANDING) {
        this.helpers.packLandings?.read(a < 0 ? null : list[a], slot, gen, x + origin.x, z + origin.z);
        return;
      }
      if (type === L.E_PILE || type === L.E_RELAY) {
        // A lethal hit names one of its own pieces (negative). Never substitute
        // a later occupant for the ship or piece that took the impact.
        const relay = type === L.E_RELAY, wreck = a < 0;
        if (!pilot || pilot.alive === false || !table.live(slot, gen) || table.dead(slot)
          || (wreck ? world.mark.CLASS[slot] !== L.PIECE : (!relay && list[a] !== pilot) || world.mark.CLASS[slot] !== L.ENEMY)) return;
        if (!wreck) table.tumble(slot, LIGHT_LAW.tumble);
        const target = this.bodies.take(`light:${slot}:${gen}`);
        if (!target) return;
        const launched = relay ? this.registry?.get?.('collisionConsequences')?.launchStrike(target, b, c,
          wreck ? -a : world.out.O_STRIKE[a], state.tick, wreck ? null : list[a])
          : pileDriverThrow(state, target, b, c, state.tick);
        if (!launched) this.bodies.giveBack(target.id);
        return;
      }
      if (type === L.E_CRASH) {
        const other = a >= 0 ? list[a] : null;
        // hurt() tells the exact hull loss before the matching crash names
        // its striker. Do not infer the victim's kind from a recycled row or
        // let a previous claim pay when somebody else drove this collision.
        if (slot === ramSlot && gen === ramGen && c > 0 && other && world.out.O_CREDIT[a] > 0)
          this.registry?.get?.('collisionConsequences')?.repairRamHull(pilot, c);
        ramSlot = -1;
        // Reap advances GEN after reporting a death. A still-current life needs no kill lookup,
        // but its contact can detonate a payload. Keep null for walls, distinct from a missing hit.
        if (generations?.[slot] !== gen) (met ??= new Map()).set(contactKey(slot, gen), other ?? null);
        if (other?.type === 'payload') this._thrownWreck(table, other, b, spent ??= new Set());
        return;
      }
      const wx = x + origin.x, wz = z + origin.z;
      // A row told this step may already be buried or reborn: who did it rides in the event, never in the row.
      const pattern = meta[kind]?.pattern || 'hit';
      // The old Brood only ran while a round was live: its rows hurt nobody between rounds.
      const brood = (type === L.E_STRIKE || type === L.E_BLAST) && kind >= first;
      if (brood && !inRound) return;
      // Warnings and shield refusals name their kind in c; hurt rows carry it after the three numbers.
      const teller = type === L.E_TELL || type === L.E_WARDED ? c : kind;
      const family = teller >= first ? meta[teller]?.id.split(':')[0] : null;
      if (type === L.E_STRIKE) {
        const target = list[a];
        if (target && !spares(target, team) && !own(target, team)) {
          const ram = pattern === 'RAM' || pattern === 'SAW';
          // Contact from a blade, a dash or the Tendril's body pays the run ledger's ram scale.
          const scaled = ram || family === 'tendril';
          let source = ram ? RAM_ORIGIN : `light_${pattern.toLowerCase()}`;
          // A pool's bite carries no row of its own (slot -1).
          if (family) source = slot < 0 ? 'brood_acid_pool' : BROOD_SOURCE[family] || `brood_${family}`;
          this._hurtOutside(target, (scaled ? b * swarmRamTakenScale(state) : b) * toPilot(target), wx, wz, source);
          this._shove(target, { x: dx, z: dz }, c, !!family);
        }
      } else if (type === L.E_SHOTHIT) {
        const target = list[a];
        if (target && !spares(target, team)) {
          // A bolt returned by Shove belongs to the pilot even if it lands
          // on a full hull. Blood already uses the same team for row hits.
          // Remember who fired without changing attribution for native fire.
          // A stale shooter never becomes the new occupant of its slot.
          const shooter = team === 1 && target === pilot && slot >= 0 && !raid && swarmPairLive(run, 'return_fire')
            && table.live(slot, gen) ? `light:${slot}:${gen}` : null;
          this._hurtOutside(target, b * toPilot(target), wx, wz, 'light_shot', team === 0 ? pilot?.id : null, shooter);
          this._shove(target, { x: dx, z: dz }, c);
        }
      } else if (type === L.E_HURT) {
        // Only the pilot's own work is printed, as for ships in Swarm (dx carries that on a hurt row).
        if (dx > 0 && meta[kind]?.role !== 'none' && meta[kind]?.role !== 'brood' && b !== L.C_SELF && b !== L.C_CLEAR && a > 0) {
          this._addHurt(wx, wz, a);
          if (b === L.C_CRASH && inRound && run.kind === 'survival' && isSwarmRuleset(run.ruleset) && team !== pilot?.team) {
            ramSlot = slot;
            ramGen = gen;
          }
        }
      } else if (type === L.E_SHOVE) {
        // Between rounds with no light ship left, only leftover Brood could be dragging: it does not.
        if (!inRound && run?.kind === 'survival' && !(this.pack.count() > 0)) return;
        if (list[a] && !list[a].dressingResident) queuePhysicsImpulse(list[a], { x: b, z: c }, { tick: state.tick });
      } else if (type === L.E_BLAST) {
        // A ship carrying several wrecks is still one blast victim.
        victims ??= list.filter((e, i) => (e.type === 'ship' || e.type === 'drone') && !(world.out?.O_KIND[i] > 2));
        for (const e of victims) {
          if (spares(e, team) || own(e, team)) continue;
          // A lobbed splash (no body of its own) is aimed at the pilot and takes nobody else.
          if (family && slot < 0 && e !== pilot) continue;
          const reach = a + (e.radius || 6);
          if ((e.pos.x - wx) ** 2 + (e.pos.z - wz) ** 2 + heightOf(e) ** 2 > reach * reach) continue;
          this._hurtOutside(e, b * toPilot(e), wx, wz, family ? BROOD_SOURCE[family] || `brood_${family}` : 'light_blast');
          this._shove(e, away(wx, wz, e.pos), c);
        }
        if (!family) this.bus?.emit('light:blast', { pos: { x: wx, z: wz }, radius: a });
        // A lobbed splash has no body of its own (slot -1); a burst is a body going off.
        else if (slot >= 0) this.bus?.emit('swarm:broodBurst', { familyId: family, pos: { x: wx, z: wz }, radius: a,
          strain: meta[kind].id.split(':')[1] });
      } else if (type === L.E_TELL) {
        const def = family ? FAMILY.get(family) : null;
        const tell = def?.telegraph;
        // A burrower's warning was the rock cracking open; its swelling afterwards says nothing new.
        if (tell?.line && inRound && !(a === L.TELL_SWELL && def.burrows)) this.bus?.emit('swarm:broodTelegraph', { familyId: family, bark: tell.bark, line: tell.line,
          cue: tell.cue, pos: { x: wx, z: wz } });
      } else if (type === L.E_WARDED) {
        if (family) this.bus?.emit('swarm:broodShielded', { wave: run?.wave || 0, targetId: `light:${slot}:${gen}`, pos: { x: wx, z: wz } });
      } else if (type === L.E_SPENT) {
        this.bus?.emit('swarm:broodRemainsSpent', { entityId: a });
      } else if (type === L.E_DIED) {
        // The event names the old life even if this slot is already reused.
        // Keep one generation per table slot, cleared with the table.
        const seen = this._deadGenerations ??= new Map();
        const last = seen.get(slot);
        // table.blood advances a 24-bit generation, including max -> zero.
        const advance = (gen - last) & 0xffffff;
        if (last != null && (!advance || advance >= 0x800000)) return;
        seen.set(slot, gen);
        // The row may already be reborn: take everything from the event.
        const died = meta[c];
        const tag = this.packs.died(slot, gen);
        const struck = a === L.C_CRASH ? met?.get(contactKey(slot, gen)) : undefined;
        if (a !== L.C_CLEAR && died?.role === 'brood') {
          let cause = a === L.C_ROPE ? 'collision' : CAUSE_NAMES[a] || 'direct';
          // Ploughed or hit by something moving is a collision; flung into something still is the terrain.
          if (a === L.C_CRASH && struck && Math.hypot(struck.vel?.x || 0, struck.vel?.z || 0) >= LIGHT_LAW.bowl) cause = 'collision';
          if (!SWARM_BROOD_KILL_CAUSES.includes(cause)) cause = 'direct';
          broodDead.push({ id: died.id.split(':')[0], cause, credited: b > 0, x: wx, z: wz, threat: died.threat,
            key: `light:${slot}:${gen}`, vel: { x: dx, z: dz }, blast: this._blastKills?.get(`light:${slot}:${gen}`) || null });
        } else if (a !== L.C_CLEAR && died && died.role !== 'none') {
          let how = null;
          if (b > 0 && a === L.C_CRASH) {
            if (struck === undefined) how = this._how.get(`${slot}:${gen}`) || null;
            else how = struck && struck === pilot ? 'ram' : 'thrown';
          }
          if (a === L.C_SHOT && b > 0 && this._how.size
            && this._how.get(`${slot}:${gen}`) === 'returned_missile') how = 'returned_missile';
          const cause = how === 'returned_missile' ? 'terrain' : CAUSE_NAMES[a] || 'direct';
          dead.push({ kind: died.id, cause, credited: b > 0, x: wx, z: wz, how,
            ...(struck?.type === 'asteroid' ? { hitRock: true } : null),
            key: `light:${slot}:${gen}`, level: died.level, threat: died.threat, role: died.role,
            factionId: died.factionId, bountyCr: died.bountyCr, shipClass: died.shipClass, mass: died.mass,
            // A pack row stands for its encounter's fighters: their faction, and a share of what they are worth.
            ...(tag ? { factionId: tag.factionId, share: tag.share, xp: tag.xp, cleared: tag.cleared,
              identity: tag.identity, turn: tag.turn } : null) });
        }
      }
    });
    this._how.clear();
    if (dead.length && this._epoch === epoch && state.world === sourceWorld && state.run === run) {
      // Only the Bomb that killed this life can plant a follow-up. Resolve
      // before the public kill receipt pays out and replaces the run.
      if (rewardWallet === 'run' && this._blastKills?.size) for (const row of dead) {
        if (!row.credited || row.cause !== 'explosive') continue;
        const gen = this._blastKills.get(row.key)?.daisyGen;
        if (gen) this.helpers?.onPackBombKill?.(row, gen);
      }
      this._tellKills(dead, sectorId, rewardWallet);
    }
    if (broodDead.length && this._epoch === epoch) this._tellBrood(broodDead);
    this._blastKills?.clear();
  },

  /** The one cause tally: per-cause counts and places, and every paid row in order. */
  _countDead(rows, keepPositions) {
    const byCause = new Map(), paid = [];
    for (const row of rows) {
      let b = byCause.get(row.cause);
      if (!b) byCause.set(row.cause, b = { count: 0, removedCount: 0, environmentalCount: 0, credits: 0, score: 0,
        cause: row.cause, first: row, last: row, blast: null, positions: keepPositions ? [] : null });
      b.removedCount++; b.last = row; b.positions?.push({ x: row.x, z: row.z });
      if (row.blast && !b.blast) b.blast = row.blast;
      if (row.credited) { b.count++; b.credits += row.threat.credits; b.score += row.threat.baseScore; b.firstPaid ??= row; paid.push(row); }
      else b.environmentalCount++;
    }
    return { byCause, paid };
  },

  _tellKills(dead, sectorId, rewardWallet) {
    const run = this.state.run, wave = run?.wave || 0;
    const { byCause, paid } = this._countDead(dead, false);
    const receipt = { wave, sectorId, rewardWallet, count: paid.length, removedCount: dead.length, rows: dead,
      batches: [...byCause.values()].map((b) => ({ count: b.count, removedCount: b.removedCount,
        environmentalCount: b.environmentalCount, cause: b.cause, pos: { x: b.last.x, z: b.last.z },
        credits: b.credits, score: b.score, wave })) };
    const close = openLightKillReceipt(this, receipt);
    try { this.bus?.emit('light:killed', receipt); } finally { close(); }
    if (paid.length && isSwarmRuleset(run?.ruleset) && run.phase === 'active')
      this.bus?.emit('swarm:broodDeathPositions', { wave, deaths: deadPositions(paid) });
  },

  _tellBrood(broodDead) {
    const broodRun = this.state.run, broodWave = broodRun?.wave || 0;
    const canPay = isSwarmRuleset(broodRun?.ruleset) && broodRun.phase === 'active' && this.state.mode === 'flight';
    const { byCause, paid } = this._countDead(broodDead, true);
    const depthPay = swarmDepthPay(broodRun);
    for (const cause of SWARM_BROOD_KILL_CAUSES) {
      const b = byCause.get(cause);
      if (!b) continue;
      const n = canPay ? b.count : 0, score = canPay ? b.score : 0;
      // A mite is worth a coin and a bit in a deep round: whole coins are paid, the rest is owed to the next kill.
      const owed = canPay ? this._broodOwed + b.credits * depthPay : 0, credits = Math.floor(owed + 1e-6);
      if (canPay) this._broodOwed = Math.max(0, owed - credits);
      // A blast's dead sample the blast centre (row 53); a chain of ordinary deaths keeps the first death's place.
      this.bus?.emit('swarm:broodKills', { count: n, removedCount: b.removedCount, environmentalCount: b.environmentalCount, cause,
        pos: b.blast ? { x: b.blast.x, z: b.blast.z } : { x: b.first.x, z: b.first.z }, positions: b.positions, credits, score, wave: broodWave });
      // Read after the kills: the chain has already counted them.
      const xp = Math.round(n * SWARM_BROOD_KILL_XP * swarmKillPayMultiplier(this.registry?.get?.('swarmChain')?.livePayMultiplier?.() ?? 1));
      if (credits > 0 || score > 0 || xp > 0)
        this.bus?.emit('run:awardRequested', { credits, score, xp, reason: 'brood', wave: broodWave,
          killReward: killRewardOrigin(null, { x: b.firstPaid.x, z: b.firstPaid.z }, n, 1) });
    }
    if (paid.length && canPay)
      this.bus?.emit('swarm:broodDeathPositions', { wave: broodWave, deaths: deadPositions(paid) });
    for (const r of broodDead) {
      const rem = FAMILY.get(r.id)?.remains;
      if (!rem) continue;
      this.bus?.emit('swarm:broodRemains', { familyId: r.id, kind: rem.kind, name: rem.name, mass: rem.mass, radius: rem.radius,
        splashRadius: rem.splashRadius || 0, glueS: rem.glueS || 0, whipMult: rem.whipMult || 1, pos: { x: r.x, z: r.z }, vel: r.vel, wave: broodWave });
    }
  },

  /** A thrown wreck that bursts takes the rows around it, on the pilot's account, and is used up. */
  _thrownWreck(table, wreck, speed, spent) {
    const remain = wreck.type === 'payload' && wreck.alive !== false ? wreck.data?.broodRemain : null;
    // The wreck itself must be flying: a body that dashes into a resting one leaves it lying, still the pilot's to throw.
    if (!(remain?.splashRadius > 0) || !(speed >= LIGHT_LAW.bowl)
      || !(Math.hypot(wreck.vel?.x || 0, wreck.vel?.z || 0) >= LIGHT_LAW.bowl) || spent.has(wreck.id)) return;
    spent.add(wreck.id);
    const credited = playerOwnsBody(this.state, wreck);
    for (const i of table.disc(wreck.pos.x, wreck.pos.z, remain.splashRadius)) {
      if (!table.dead(i)) table.crush(i, 2 * (table.world.body.HULL[i] + table.world.body.SHIELD[i]), L.C_BLAST, credited);
    }
    this.bus?.emit('swarm:broodRemainsSpent', { entityId: wreck.id });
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

  _hurtOutside(target, damage, x, z, sourceId, attackerId = null, lightShooter = null) {
    if (!target || !(damage > 0) || !(target.type === 'ship' || target.type === 'drone')) return;
    const request = { attackerId, targetId: target.id, origin: { kind: 'swarm_brood', id: sourceId },
      packet: scalarHitToDamagePacket({ damage, damageType: BROOD_PLASMA_TYPE, pos: { x, z },
        source: { kind: 'swarm_brood', id: sourceId } }) };
    if (lightShooter) request.origin.lightShooter = lightShooter;
    if (typeof this.helpers.routeCombatDamage === 'function') this.helpers.routeCombatDamage(request);
    else this.registry?.get?.('combat')?.ensureKernel?.().routeDamage(request);
  },

  /**
   * `speed` is the change the hit gives the body, so the impulse is that times its mass. Nothing rations how many Brood
   * may attack, so a ship they kicked is braced for a while: theirs land whole or not at all, and hurt either way.
   */
  _shove(target, dir, speed, brood = false) {
    // Fixed dressing has no dynamic step to drain queued impulses.
    if (!target || target.dressingResident || !(speed > 0)) return;
    if (brood) {
      const now = this.state.simTime || 0, last = this._kicked.get(target), { kick, steady } = LIGHT_LAW;
      const open = last ? Math.min(kick, last.open + Math.max(0, now - last.at) * steady) : kick;
      if (speed > open) return;
      this._kicked.set(target, { open: open - speed, at: now });
    }
    const mass = Number(target.mass) > 0 ? target.mass : 1;
    queuePhysicsImpulse(target, { x: dir.x * speed * mass, z: dir.z * speed * mass }, { tick: this.state.tick });
  },

  /** The Brood's credit rule: the pilot, a living hull on his side, or whatever the arena vouches for. */
  _credited(ownerId) {
    const state = this.state;
    if (ownerId == null) return false;
    if (ownerId === state.playerId) return true;
    // Adventure pays and judges the pilot's own kills only, as for full ships.
    if (this.packs.adventure()) return false;
    const owner = state.entities?.get?.(ownerId);
    if ((owner?.type === 'ship' || owner?.type === 'drone') && owner.alive !== false) {
      const team = state.entities.get(state.playerId)?.team;
      return team != null && owner.team === team;
    }
    return this.registry?.get?.('swarmArena')?.creditsBroodHit?.(ownerId) === true;
  },
};

/** Paid rows as the domino listener reads them: key and fall place. */
function deadPositions(paid) { return paid.map((r) => ({ key: r.key, pos: { x: r.x, z: r.z } })); }

function friendlyShip(e, playerTeam) {
  return (e.type === 'ship' || e.type === 'drone') && e.team === playerTeam;
}

function enemyShip(e, playerTeam) {
  return (e.type === 'ship' || e.type === 'drone') && e.team !== playerTeam;
}

/** Who ploughs (the Brood's old rule): the pilot, anything he threw, and heavy loose things. An enemy ship under its
 *  own power never does, or the pirates would mow their own swarm. */
function ploughSpeed(e, owned, playerId, playerTeam) {
  if (e.id === playerId) return LIGHT_LAW.ploughPlayer;
  if (owned) return LIGHT_LAW.plough;
  return !enemyShip(e, playerTeam) && Number(e.mass) >= LIGHT_LAW.ploughMass ? LIGHT_LAW.plough : 0;
}

// The same held, flying or bare thrown body and the same pre-impact speed as a full ship sees.
// The native pass reads this once from the core, including when an outboard wreck makes contact.
function haulBreakMass(state, body) {
  const haul = readHaul(state, body);
  if (!haul) return 0;
  const before = haulVelocityBefore(state, body, state.tick) || body.vel;
  if (!(Math.hypot(before?.x || 0, before?.z || 0) >= HAUL.breakSpeed)) return 0;
  const strength = haulStrengthNow(state, haul);
  // Round a positive limit down to f32. Rounding the furnace's strict limit up to the
  // excluded fighter's mass (e.g. 60 - 1e-6 to 60) would buy one more kill.
  const mass = Math.fround(strength);
  return mass > strength ? mass * (1 - 2 ** -24) : mass;
}

/** Finite height above the deck, or 0: the one reading of pos.y every touch in the table shares. */
function heightOf(e) {
  const y = e?.pos?.y;
  return Number.isFinite(y) ? y : 0;
}

/**
 * The wall rows of a fixed body with a foundryHallBox or levelSolidBox: one shape per solid primitive
 * of its resolved collision shape (borrowed world primitives, read at once). A circle stays a disc,
 * an obb and a capsule become boxes (a capsule as its tight box), a compact hull its tight box in the
 * body's own turn. No manifest primitives: the declared axis-aligned box. No box data: no shapes.
 */
const wallShapeCache = new WeakMap();
const exportedShapes = new WeakMap();
const noWallShapes = Object.freeze([]);

function wallShapes(e) {
  const data = e.data;
  const box = data?.foundryHallBox || data?.levelSolidBox || data?.vaultBulkhead || (e.dressingResident && data);
  if (!box) return noWallShapes;
  // Walls stand still for thousands of steps; resolving and borrowing primitives every step is the
  // waste. Keep dimensions by value since a room can resize an existing box.
  const hit = wallShapeCache.get(e);
  const rot = Number.isFinite(e.rot) ? e.rot : 0;
  if (hit && hit.x === e.pos.x && hit.z === e.pos.z && hit.rot === rot
    && hit.radius === e.radius && hit.own === e.physicsBody?.collisionProxyManifest
    && hit.named === data.collisionProxy && hit.box === box && hit.hx === box.hx && hit.hz === box.hz
    && hit.dockRadius === data.dockRadius && hit.bearing === data.corridorBearingDeg
    && hit.dressing === e.dressingResident && hit.place === data.placeId && hit.scale === data.passageStoneScale) return hit.shapes;
  const manifest = resolveCollisionProxyManifest(e) || e.physicsBody?.collisionProxyManifest || null;
  const remember = (shapes) => {
    wallShapeCache.set(e, { x: e.pos.x, z: e.pos.z, rot, radius: e.radius,
      own: e.physicsBody?.collisionProxyManifest, named: data.collisionProxy, box, hx: box.hx, hz: box.hz,
      dockRadius: data.dockRadius, bearing: data.corridorBearingDeg, dressing: e.dressingResident,
      place: data.placeId, scale: data.passageStoneScale, shapes });
    return shapes;
  };
  if (e.dressingResident && e.data.passageStoneScale) {
    // Positive extents opt into swept wall handling. The actual contact
    // surface comes from the mesh planes, never a bounding box.
    return remember([{ x: e.pos.x, z: e.pos.z, r: e.radius, hx: e.radius, hz: e.radius,
      cos: Math.cos(rot), sin: Math.sin(rot), stone: e.data.placeId, scale: e.data.passageStoneScale }]);
  }
  if (manifest?.compactHull?.length) {
    const scale = proxyScaleFor(e, manifest);
    let loX = Infinity, hiX = -Infinity, loZ = Infinity, hiZ = -Infinity;
    for (const p of manifest.compactHull) {
      loX = Math.min(loX, p.x * scale); hiX = Math.max(hiX, p.x * scale);
      loZ = Math.min(loZ, p.z * scale); hiZ = Math.max(hiZ, p.z * scale);
    }
    const hx = (hiX - loX) / 2, hz = (hiZ - loZ) / 2;
    const c = Math.cos(rot), s = Math.sin(rot);
    const mx = (loX + hiX) / 2, mz = (loZ + hiZ) / 2;
    return remember([{ x: e.pos.x + c * mx - s * mz, z: e.pos.z + s * mx + c * mz,
      hx, hz, r: Math.hypot(hx, hz), cos: c, sin: s }]);
  }
  const shapes = [];
  for (const p of manifest ? borrowProxyWorldPrimitives(e, manifest) : []) {
    if (p.kind === 'circle') {
      shapes.push({ x: p.x, z: p.z, hx: 0, hz: 0, r: p.r, cos: 1, sin: 0 });
    } else if (p.kind === 'capsule') {
      const dx = p.bx - p.ax, dz = p.bz - p.az, len = Math.hypot(dx, dz);
      if (e.dressingResident && len > 0) {
        shapes.push({ x: (p.ax + p.bx) / 2, z: (p.az + p.bz) / 2, hx: len / 2, hz: 0, round: p.r,
          r: len / 2 + p.r, cos: dx / len, sin: dz / len });
        continue;
      }
      const hx = len / 2 + p.r;
      shapes.push({ x: (p.ax + p.bx) / 2, z: (p.az + p.bz) / 2, hx, hz: p.r,
        r: Math.hypot(hx, p.r), cos: len ? dx / len : 1, sin: len ? dz / len : 0 });
    } else if (p.kind === 'obb') {
      shapes.push({ x: p.x, z: p.z, hx: p.hx, hz: p.hz, r: Math.hypot(p.hx, p.hz),
        cos: Math.cos(p.rot || 0), sin: Math.sin(p.rot || 0) });
    }
  }
  if (shapes.length) return remember(shapes);
  const hx = Number(box.hx) || 0, hz = Number(box.hz) || 0;
  return remember(hx || hz ? [{ x: e.pos.x, z: e.pos.z, hx, hz, r: Math.hypot(hx, hz), cos: 1, sin: 0 }] : []);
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
const ZONE_SHIP = Object.freeze({ ...ZONE_BODY, type: 'ship' });
const STILL = Object.freeze({ x: 0, z: 0 });

/** The zone row that stands for a field: exact for wells, repulsors, curls and cones (test/battle-core/fields.test.mjs).
 *  A ring-shaped well has no row of its own and is sampled near its core and rim. */
export function zoneOf(field, simTime) {
  if (!field?.center || !(field.radius > 0)) return null;
  const shipsOnly = field.kind === FIELD_KINDS.CONE && field.dir && field.filters?.types?.length === 1
    && field.filters.types[0] === 'ship';
  if (!fieldAffectsBody(field, shipsOnly ? ZONE_SHIP : ZONE_BODY)) return null;
  const row = { pull: 0, swirl: 0, fall: 0, pow: field.falloff, damp: field.damping || 0, soft: 0, cone: false };
  if (field.kind === FIELD_KINDS.CONE && field.dir) {
    const half = field.halfAngleRad;
    return { ...row, pull: -field.strength, damp: 0, cone: true, shape: shipsOnly ? L.SHAPE_SHIP_CONE : 0,
      soft: Math.cos(half) - Math.cos(half + (field.edgeSoftRad || 0)) };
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

// Verb stages for world stills (fh2-feel-verbs-verb-stills). A still entry may name a `stage`; the host applies it
// AFTER the replay has been stepped and its digests taken, and BEFORE the renderer attaches. A stage stages the
// moment the verb leaves behind: it writes presentation-facing state (the player's aim record, a victim's tumble
// intent, the pacing request) and spawns display-only bodies. It never writes a position, velocity, hull or rng of
// an existing body, and never touches state.tick/simTime. What the renderer would only learn from the bus (the
// tumble, the hero beat, the crystal burst) comes back as `events`; the host holds them and emits them inside
// capture(), after the settle loop, then steps `holdFrames` present frames and draws once — so the burst is at its
// peak in the photograph, not faded by four seconds of settle.
//
// Pure: no DOM, no three. The imports are authored nest data (its anchor), so the still photographs the real
// visit position instead of a hand-copied point, and the hazard owner's spawn spec for display totems.
import { nestPosition } from '../../../src/data/nestVisit.js';
import { hazardTotemSpawnSpec } from '../../../src/systems/hazardTotems.js';
import { makeEnemySpawnSpec } from '../../../src/systems/enemySpawnSpec.js';
import { queuePhysicsImpulse } from '../../../src/core/physicsAuthority.js';
import { stampPlayerThrow } from '../../../src/systems/collisionConsequences.js';
import { STRANGE_KINDS } from '../../../src/data/strangeCargo.js';
import { MOTION_STAGES } from './motionStages.mjs';
import { isIronMawEntity } from '../../../src/data/ironMawIdentity.js';
import { SWARM_MAW_OFFCUT } from '../../../src/data/swarmMawOffcut.js';

const dist2 = (a, b) => (a.pos.x - b.pos.x) ** 2 + (a.pos.z - b.pos.z) ** 2;

/** Live bodies of the given types nearest the player, nearest first. */
export function nearestBodies(state, types, count, { enemy = null } = {}) {
  const pl = state.entities.get(state.playerId);
  if (!pl) return [];
  const out = [];
  for (const e of state.entityList) {
    if (!e || e === pl || e.alive === false || !e.pos || !types.includes(e.type)) continue;
    if (enemy === true && !(e.team > 0 && e.team !== pl.team)) continue;
    out.push(e);
  }
  out.sort((a, b) => dist2(a, pl) - dist2(b, pl));
  return out.slice(0, count);
}

function slowtime(ctx) {
  const { state, timeEffects, consts } = ctx;
  const pl = state.entities.get(state.playerId);
  const tk = state.player && state.player.telekinesis;
  if (!pl || !tk) return { events: [], holdFrames: 3 };
  // Three hulls the box can fill the frame with; lesser bodies only top up a fight that has fewer.
  const hulls = nearestBodies(state, ['ship', 'drone'], 3);
  const bodies = hulls.length >= 3 ? hulls : [...hulls, ...nearestBodies(state, ['asteroid', 'chunk', 'debris', 'cargo'], 3 - hulls.length)];
  let box = null;
  if (bodies.length) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const b of bodies) {
      const r = (Number(b.radius) || 8) + 6;
      x0 = Math.min(x0, b.pos.x - r); x1 = Math.max(x1, b.pos.x + r);
      z0 = Math.min(z0, b.pos.z - r); z1 = Math.max(z1, b.pos.z + r);
    }
    box = { x0, z0, x1, z1 };
  }
  tk.phase = 'aim';
  tk.aimUntil = Number.MAX_SAFE_INTEGER;
  tk.boxes = box ? [box] : [];
  if (bodies.length) state.player.targetId = bodies[0].id; // the Tab target
  // The eased slow amount, forced to 1: a snapping request at the telekinesis scale on its own source.
  if (timeEffects) timeEffects.set(consts.timeSource, { scale: consts.scale, easeMs: 0, releaseEaseMs: 0 });
  return { events: [], holdFrames: 3, note: `${bodies.length} bodies boxed`,
    bodies: bodies.map((b) => ({ id: b.id, type: b.type, x: Math.round(b.pos.x), z: Math.round(b.pos.z) })),
    focus: box ? { x: (box.x0 + box.x1) / 2, z: (box.z0 + box.z1) / 2 } : null };
}

function tumble(ctx) {
  const { state } = ctx;
  const [victim] = nearestBodies(state, ['ship', 'drone'], 1, { enemy: true });
  if (!victim) return { events: [], holdFrames: 20 };
  const now = Number(state.simTime) || 0;
  const dirX = 0.8, dirZ = 0.6;
  const intent = {
    mode: 'tumbling', cause: 'throw', attackerId: state.playerId, startedAt: now, until: now + 1.6,
    spin: 9, flipSpin: 9, leverArm: 0.6, inDurationS: 0.133, dirX, dirZ, hitSide: 1,
  };
  victim.presentation = victim.presentation || {};
  victim.presentation.tumble = { ...intent };
  return { events: [['combat:tumbled', {
    victimId: victim.id, attackerId: state.playerId, cause: 'throw', source: 'collision',
    startedAt: now, until: now + 1.6, durationS: 1.6, time: now, tick: state.tick,
    spin: 9, flipSpin: 9, leverArm: 0.6, inDurationS: 0.133, dirX, dirZ, hitSide: 1, u: 0.9, deltaV: 60,
    provenance: { actorId: state.playerId, weaponId: null, tag: 'throw', appliedTick: state.tick },
  }]], holdFrames: 20, victimId: victim.id, focus: { x: victim.pos.x, z: victim.pos.z } };
}

function herobeat(ctx) {
  const { state } = ctx;
  const pl = state.entities.get(state.playerId);
  const [victim] = nearestBodies(state, ['ship', 'drone'], 1, { enemy: true });
  if (!victim) return { events: [], holdFrames: 8 };
  const pos = { x: victim.pos.x, z: victim.pos.z };
  const normal = { x: -0.8, z: -0.6 };
  const mass = Number(victim.mass) || 400;
  const hullDamage = Number(victim.hull) || 100;
  // The real receipt (collisionConsequences / impulseKernel resolveCollisionConsequence): the VFX
  // handler refuses anything without a real control or real damage, and sizes the flash from the
  // pre-solve closing speed (feelDeltaV), never from momentum alone. So the payload carries all three.
  const consequence = Object.freeze({
    schemaVersion: 1, tick: state.tick, targetId: victim.id, otherId: state.playerId, surface: 'craft',
    pos, normal, exchangedMomentum: 40000, deltaV: 40000 / mass, feelDeltaV: 150,
    control: 'tumble', staggerTicks: 24, impactDamage: hullDamage, debrisCount: 8,
    hard: true, hero: true, targetKilled: true, damageApplied: true, hullDamage,
    targetType: victim.type, otherType: 'ship', targetMass: mass, otherMass: Number(pl && pl.mass) || mass,
    provenance: { actorId: state.playerId, weaponId: null, tag: 'throw', appliedTick: state.tick },
  });
  return { events: [
    ['combat:collisionConsequence', consequence],
    ['hero:beat', { cause: 'throwKillHeavy', pos, impactNormal: normal, massClass: 'heavy' }],
  ], holdFrames: 8, victimId: victim.id, focus: { x: victim.pos.x, z: victim.pos.z } };
}

/** An ordinary gun hit on the nearest enemy hull: the settled damage receipt the router publishes
 *  (hull layer, measured contact on the struck flank, the round's travel). The photograph lands
 *  inside the 50 ms hold, so the struck-side light and the reflected sparks are both live. */
function gunhit({ state }) {
  const pl = state.entities.get(state.playerId);
  const [victim] = nearestBodies(state, ['ship', 'drone'], 1, { enemy: true });
  if (!victim || !pl) return { events: [], holdFrames: 2 };
  let ax = victim.pos.x - pl.pos.x, az = victim.pos.z - pl.pos.z;
  const len = Math.hypot(ax, az) || 1;
  ax /= len; az /= len;
  const r = Number(victim.radius) || 10;
  const pos = { x: victim.pos.x - ax * r * 0.8, y: 0.3, z: victim.pos.z - az * r * 0.8 };
  const hull = Number(victim.hull) || 60;
  return { events: [['combat:damage', {
    attackerId: state.playerId, targetId: victim.id, targetGeneration: victim.occupantGeneration,
    weaponId: 'wpn_pulse_laser_s', damageType: 'energy', origin: { kind: 'weapon', weaponId: 'wpn_pulse_laser_s' },
    pos, normal: { x: -ax, z: -az }, approach: { x: ax, z: az },
    amount: 12, applied: 12, shieldDamage: 0, armorDamage: 0, hullDamage: 12, hullHit: true,
    before: { hull }, after: { hull: Math.max(1, hull - 12) }, tick: state.tick,
  }]], holdFrames: 2, victimId: victim.id, focus: { x: victim.pos.x, z: victim.pos.z },
    note: `player ${Math.round(pl.pos.x)},${Math.round(pl.pos.z)} victim r${Math.round(r)} ${victim.data?.enemyTypeId || victim.data?.defId || ''}` };
}

function shatter({ state }) {
  const [body] = nearestBodies(state, ['ship', 'drone'], 1, { enemy: true });
  const holdFrames = 3;
  if (!body) return { events: [], holdFrames };
  const player = state.entities.get(state.playerId);
  // Stage the point where the hull was destroyed, clear of the live bodies in the replay.
  const offset = Math.min(0.5, 32 / Math.sqrt(dist2(body, player)));
  const pos = {
    x: body.pos.x + (player.pos.x - body.pos.x) * offset,
    z: body.pos.z + (player.pos.z - body.pos.z) * offset,
  };
  return { events: [['combat:shattered', { pos, count: 6 }]], holdFrames, focus: pos };
}

/** 400 player bolts and 60 enemy bolts through the entity feed the projectile draw reads. Display-only: short life,
 *  no collision, spawned after every digest was taken. */
function bolts(ctx) {
  const { state, spawn, consts } = ctx;
  const pl = state.entities.get(state.playerId);
  if (!pl || typeof spawn !== 'function') return { events: [], holdFrames: 3 };
  const weaponId = consts.weaponId;
  let n = 0;
  const make = (team, i, count, arcCenter, speed, spread, ring) => {
    const a = arcCenter + (((i * 0.6180339) % 1) - 0.5) * spread;
    const d = ring.near + ((i * 0.7548776) % 1) * (ring.far - ring.near);
    const x = pl.pos.x + Math.cos(a) * d, z = pl.pos.z + Math.sin(a) * d;
    const e = spawn({
      type: 'projectile', team, pos: { x, z }, vel: { x: Math.cos(a) * speed, z: Math.sin(a) * speed }, rot: a,
      // Top-level ownerId is what the presenter flags player-owned bolts by (fh2-feel-swarm-curve-08
      // rank width); the data copy stays for the readers that historically used it.
      ownerId: team === (pl.team | 0) ? pl.id : null,
      radius: 0.65, mass: 0.1, ttl: 5, collides: false,
      data: { weaponId, damageType: 'energy', kind: 'bullet', ownerId: team === (pl.team | 0) ? pl.id : null, spawnPos: { x, z } },
    });
    if (e) n++;
  };
  const heading = Number.isFinite(pl.rot) ? pl.rot : 0;
  for (let i = 0; i < 400; i++) make(pl.team | 0, i, 400, heading, 380, 2.4, { near: 40, far: 520 });
  for (let i = 0; i < 60; i++) make(1, i, 60, heading + Math.PI, 240, 3.0, { near: 120, far: 520 });
  return { events: [], holdFrames: 3, spawned: n };
}

// Rank bolt strips (fh2-feel-swarm-curve-08): the bolts storm staged at a total held-rank
// count. The stage writes the real rank record (run.pilot.nodes) the presenter reads through
// swarmRankTotal — after the digests, like every stage, and display-only bolts follow.
// Groups mirror the caps in src/data/swarmRanks.js (Bounce/Pierce/Flame/Knockback, 3 each = 12).
const RANK_STRIP_GROUPS = Object.freeze([
  ['gunner_bounce', 3], ['gunner_pierce', 3], ['gunner_flame', 3], ['bruiser_knockback', 3],
]);

function setStripRankNodes(state, total) {
  const run = state && state.run;
  if (!run || !run.pilot || typeof run.pilot !== 'object') return;
  const wanted = [];
  let remaining = Math.max(0, Math.floor(Number(total) || 0));
  for (const [id, cap] of RANK_STRIP_GROUPS) {
    const n = Math.min(cap, remaining);
    for (let i = 0; i < n; i++) wanted.push(id);
    remaining -= n;
    if (!remaining) break;
  }
  const ranked = new Set(RANK_STRIP_GROUPS.map(([id]) => id));
  const kept = (Array.isArray(run.pilot.nodes) ? run.pilot.nodes : []).filter((id) => !ranked.has(id));
  run.pilot.nodes = [...kept, ...wanted];
}

function boltsAtRanks(ctx, total) {
  const { state, consts } = ctx;
  setStripRankNodes(state, total);
  const out = bolts(ctx);
  const pl = state.entities.get(state.playerId);
  if (pl && pl.pos) {
    // One real projectile:bounced receipt (the sim event's exact fields, ny carrying the z
    // normal), so the strip also shows the bounce flash on its surface point: the nearest
    // rock's player-facing surface when one is in reach, else the point ahead of the pilot.
    const heading = Number.isFinite(pl.rot) ? pl.rot : 0;
    let bx = pl.pos.x + Math.cos(heading) * 55;
    let bz = pl.pos.z + Math.sin(heading) * 55;
    let bnx = -Math.cos(heading), bnz = -Math.sin(heading);
    const [rock] = nearestBodies(state, ['asteroid', 'chunk'], 1);
    if (rock && rock.pos) {
      const dx = pl.pos.x - rock.pos.x, dz = pl.pos.z - rock.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1 && d < 500) {
        bnx = dx / d; bnz = dz / d;
        const r = (Number(rock.radius) || 8) + 0.5;
        bx = rock.pos.x + bnx * r; bz = rock.pos.z + bnz * r;
      }
    }
    out.events = [[ 'projectile:bounced', {
      x: bx, z: bz, nx: bnx, ny: bnz,
      weaponId: consts.weaponId, rank: 1, projectileId: 'still-bounce', ownerId: pl.id, targetId: null,
    } ]];
    out.holdFrames = 4;
  }
  return out;
}

function boltsRank0(ctx) { return boltsAtRanks(ctx, 0); }
function boltsRank3(ctx) { return boltsAtRanks(ctx, 3); }
function boltsRank12(ctx) { return boltsAtRanks(ctx, 12); }

// God-rank ship stills (fh2-feel-swarm-curve-25): the same real rank record at 0, 6 and 12
// total held ranks, so the ship presentation reads trail length, barrel heat and running
// lights off swarmRankTotal like the live game does. Nothing else is staged.
function godshipAtRanks(ctx, total) {
  const { state } = ctx;
  setStripRankNodes(state, total);
  const pl = state.entities.get(state.playerId);
  return { events: [], holdFrames: 3, ranks: total,
    focus: pl && pl.pos ? { x: pl.pos.x, z: pl.pos.z } : null };
}

/** Wreck pile-up (fh2-engine-sim-49b): two hulls crushed together ahead of the pilot with a
 *  60-chip spray of tear-off debris (hullFracture's chip spec shape) bursting out of them. The
 *  chips and hulls are real wreck bodies through the entity feed; capture()'s hold frames step
 *  the live sim, so physics and the aftermath chip shedder work the pile while it is photographed.
 *  The point of the still: the capped per-tick fan-out still reads as a spray, not a gap. */
function wreckPileup(ctx) {
  const { state, spawn } = ctx;
  const pl = state.entities.get(state.playerId);
  if (!pl || !pl.pos || typeof spawn !== 'function') return { events: [], holdFrames: 18 };
  const heading = Number.isFinite(pl.rot) ? pl.rot : 0;
  const cx = pl.pos.x + Math.cos(heading) * 190;
  const cz = pl.pos.z + Math.sin(heading) * 190;
  const body = (mass, radius) => ({ schemaVersion: 1, shape: 'capsule', radius, mass,
    inertiaY: 0.5 * mass * radius * radius, dynamic: true, ccd: false, material: 'debris', revision: 0 });
  const wreckData = (label) => ({ parentType: 'ship', kind: 'wreck', label, scanLabel: label, name: label,
    wreckClass: 'battlefield', wreckClassLabel: 'Battlefield Wreck', collisionTearOff: true,
    collisionTearOffOf: null, persistenceOwner: 'collisionConsequences', loot: [], salvagePool: { cmdty_scrap_metal: 1 } });
  let n = 0;
  // The pile: two heavy hulls closing on each other so the live aftermath shedder fires on them too.
  for (const [dx, dz, vx, vz, radius, mass] of [
    [-17, -6, 26, 9, 15, 300],
    [17, 7, -24, -8, 11, 180],
  ]) {
    if (spawn({ type: 'wreck', pos: { x: cx + dx, z: cz + dz }, vel: { x: vx, z: vz },
      angVel: dx < 0 ? 0.7 : -0.9, radius, mass, hull: 1, hullMax: 1, collides: true,
      physicsBody: body(mass, radius), data: wreckData('Battlefield Wreck') })) n++;
  }
  const hulls = n;
  // Decorrelated deterministic scatter (hash fracs, no rng draw): a dense burst hugging the
  // pile with a thinning tail, so the spray reads around the hulls instead of ringing the frame.
  const hashFrac = (i, salt) => { const v = Math.sin((i + 1) * (127.1 + salt * 311.7)) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < 60; i++) {
    const a = hashFrac(i, 1) * Math.PI * 2;
    const dist = 14 + Math.pow(hashFrac(i, 2), 1.5) * 82;
    const speed = 16 + hashFrac(i, 3) * 75;
    const radius = 3.2 + (i % 3) * 1.2;
    const mass = 2 + (i % 5);
    if (spawn({ type: 'wreck',
      pos: { x: cx + Math.cos(a) * dist, z: cz + Math.sin(a) * dist },
      vel: { x: Math.cos(a) * speed, z: Math.sin(a) * speed },
      angVel: (i % 2 ? 1 : -1) * (1 + hashFrac(i, 4) * 3), radius, mass, hull: 1, hullMax: 1, collides: true,
      physicsBody: body(mass, radius), data: wreckData('Hull Debris') })) n++;
  }
  return { events: [], holdFrames: 18, spawned: n, hulls, chips: n - hulls, focus: { x: cx, z: cz } };
}

/** Hull Accretion (fh2-u-hull-accretion-round): rubble stuck on the pilot's nose —
 *  one grown core seated at the hull-fixed stick slot plus two pebbles on its skin,
 *  velocity-matched to the ship so the hold frames photograph the stuck load riding
 *  the hull, not a mid-flight collision. The run also carries the mutator, so the
 *  live gyre publish reads the accretion week. */
function hullAccretion(ctx) {
  const { state, spawn } = ctx;
  const pl = state.entities.get(state.playerId);
  if (!pl || !pl.pos || typeof spawn !== 'function') return { events: [], holdFrames: 6 };
  if (state.run && Array.isArray(state.run.arenaMutators)
    && !state.run.arenaMutators.includes('hull_accretion')) {
    state.run.arenaMutators = [...state.run.arenaMutators, 'hull_accretion'];
  }
  const heading = Number.isFinite(pl.rot) ? pl.rot : 0;
  const pr = Number.isFinite(pl.radius) && pl.radius > 0 ? pl.radius : 12;
  const vx = pl.vel && Number.isFinite(pl.vel.x) ? pl.vel.x : 0;
  const vz = pl.vel && Number.isFinite(pl.vel.z) ? pl.vel.z : 0;
  const body = (mass, radius) => ({ schemaVersion: 1, radius, mass,
    inertiaY: 0.5 * mass * radius * radius, dynamic: true, ccd: false, material: 'debris', revision: 0 });
  // Seat the core INTO the nose silhouette (centre distance pr+8 with an r11 core:
  // the rock's near edge sits inside the ship's nose line, so the frame reads
  // stuck-on rather than floating beside the hull — the earlier pr+13/r9 seat
  // photographed as a gap, which is the one read this still must not give).
  const slot = pr + 8;
  const cx = pl.pos.x + Math.cos(heading) * slot;
  const cz = pl.pos.z + Math.sin(heading) * slot;
  spawn({ type: 'asteroid', pos: { x: cx, z: cz }, vel: { x: vx, z: vz }, angVel: 0.3,
    radius: 11, mass: 90, hull: 40, hullMax: 40, collides: true, physicsBody: body(90, 11), data: {} });
  for (const [side, radius, mass] of [[-1, 5, 18], [1, 4, 10]]) {
    const a = heading + side * 0.9;
    spawn({ type: 'asteroid',
      pos: { x: cx + Math.cos(a) * 11, z: cz + Math.sin(a) * 11 }, vel: { x: vx, z: vz }, angVel: side * 0.5,
      radius, mass, hull: 40, hullMax: 40, collides: true, physicsBody: body(mass, radius), data: {} });
  }
  return { events: [], holdFrames: 6, focus: { x: cx, z: cz } };
}

function godshipRank0(ctx) { return godshipAtRanks(ctx, 0); }
function godshipRank6(ctx) { return godshipAtRanks(ctx, 6); }
function godshipRank12(ctx) { return godshipAtRanks(ctx, 12); }

/** Cryo look stages: the player is cold-locked for `coldTicks` of the hold, so the renderer's frost builds then melts
 *  (updateCryoFrost reads status_cryo_lock off the combat record). 'cryo-heatcore' frames the heat manifold with
 *  two display-only wrecks beside it to show the warm key light on hulls. */
function cryoCold(ctx, coldTicks, holdFrames) {
  const { state } = ctx;
  const id = state.playerId;
  const combat = state.combat || (state.combat = { entities: {} });
  const rec = combat.entities[id] || (combat.entities[id] = { statuses: {} });
  rec.statuses = rec.statuses || {};
  rec.statuses.status_cryo_lock = { expiresTick: (state.tick || 0) + coldTicks };
  return { events: [], holdFrames, coldTicks };
}
function cryoFrost(ctx) { return cryoCold(ctx, 100000, 220); }
function cryoMelt(ctx) { return cryoCold(ctx, 180, 215); }
/** A dose field in its room. Dormant: the source framed on a tick. Charged: the mode edge and a dosing tick, the
 *  events the hazard director sends, with hulls standing in the field for scale. The numbers mirror
 *  RADIATION_SOURCE (src/data/hazardTotems.js); this file stays import-free. */
function radiationRead(charged) {
  return ({ state, spawn }) => {
    const source = state.entityList.find((e) => e && e.alive !== false && e.data && e.data.hazardTotem === 'radiation');
    if (!source) return { events: [], holdFrames: 4, found: false };
    const reachWu = charged ? 240 : 120;
    const hits = [];
    const body = (mass, radius) => ({ schemaVersion: 1, shape: 'capsule', radius, mass,
      inertiaY: 0.5 * mass * radius * radius, dynamic: true, ccd: false, material: 'debris', revision: 0 });
    if (charged && typeof spawn === 'function') for (const [dx, dz, r] of [[reachWu * 0.2, 14, 14], [-reachWu * 0.45, 60, 12], [reachWu * 0.72, -70, 12]]) {
      const wreck = spawn({ type: 'wreck', pos: { x: source.pos.x + dx, z: source.pos.z + dz }, vel: { x: 0, z: 0 }, angVel: 0.2,
        radius: r, mass: 200, hull: 1, hullMax: 1, collides: true, physicsBody: body(200, r),
        data: { parentType: 'ship', kind: 'wreck', label: 'Hull', name: 'Hull', wreckClass: 'battlefield', loot: [], salvagePool: {} } });
      if (wreck) hits.push({ id: wreck.id, x: wreck.pos.x, z: wreck.pos.z, dose: 14, carrier: false, applied: 9 });
    }
    const events = charged
      ? [['hazard:totemMode', { coilId: source.id, kind: 'radiation', mode: 'charged', latched: true, reachWu }],
        ['hazard:doseTick', { coilId: source.id, kind: 'radiation', charged: true, reachWu, hits }]]
      : [['hazard:doseTick', { coilId: source.id, kind: 'radiation', charged: false, reachWu, hits: [] }]];
    return { events, holdFrames: charged ? 14 : 20, found: true, reach: reachWu, focus: { x: source.pos.x, z: source.pos.z } };
  };
}

/** A Shield Bell in its room. The hold steps the real sim, so the stage only sets the shot up: hostile
 *  rounds fly into the bubble, the real sweep stops them, and the sheet the player sees is drawn from the
 *  real contact receipt. The numbers mirror SHIELD_BELL (this file stays import-free). */
function shieldBellRead(charged) {
  return ({ state, spawn }) => {
    const bell = state.entityList.find((e) => e && e.alive !== false && e.data && e.data.hazardTotem === 'shield_bell');
    if (!bell) return { events: [], holdFrames: 4, found: false };
    const reachWu = charged ? 120 : 70;
    if (typeof spawn === 'function') {
      for (const dz of charged ? [0, -30, 30, -18] : [0, -26, 26]) {
        const speed = 34 * 15;   // reaches the charged surface in about 13 held frames
        spawn({ type: 'projectile', pos: { x: bell.pos.x + 200, z: bell.pos.z + dz }, vel: { x: -speed, z: 0 },
          rot: Math.PI, radius: 2, mass: 0.1, team: 1, ttl: 20, collides: true,
          data: { damage: 30, weaponId: 'wpn_test', damageType: 'kinetic' } });
      }
    }
    const events = charged ? [['hazard:totemMode', { coilId: bell.id, kind: 'shield_bell', mode: 'charged', latched: true, reachWu }]] : [];
    return { events, holdFrames: 19, found: true, reach: reachWu, focus: { x: bell.pos.x, z: bell.pos.z } };
  };
}

function cryoHeatcore(ctx) {
  const { state, spawn } = ctx;
  const core = state.entityList.find((e) => e && e.alive !== false && e.data && e.data.hazardTotem === 'heat');
  if (!core) return { events: [], holdFrames: 4, found: false };
  const reach = Number(core.data.hazardReach) || 0;
  let n = 0;
  const body = (mass, radius) => ({ schemaVersion: 1, shape: 'capsule', radius, mass,
    inertiaY: 0.5 * mass * radius * radius, dynamic: true, ccd: false, material: 'debris', revision: 0 });
  if (typeof spawn === 'function') for (const [dx, dz, r] of [[reach * 0.35, 0, 14], [-reach * 0.7, reach * 0.3, 12], [reach * 1.6, -reach * 0.2, 12]]) {
    if (spawn({ type: 'wreck', pos: { x: core.pos.x + dx, z: core.pos.z + dz }, vel: { x: 0, z: 0 }, angVel: 0.2,
      radius: r, mass: 200, hull: 1, hullMax: 1, collides: true, physicsBody: body(200, r),
      data: { parentType: 'ship', kind: 'wreck', label: 'Hull', name: 'Hull', wreckClass: 'battlefield', loot: [], salvagePool: {} } })) n++;
  }
  return { events: [], holdFrames: 12, found: true, reach, spawned: n, focus: { x: core.pos.x, z: core.pos.z } };
}

/**
 * The Induction Crucible at play zoom. The Foundry's own crucible stands in the far west wing, past
 * the still host's residency lanes, so the stage lays a display crucible (the hazard owner's own
 * spawn spec) ahead of the pilot. Charged, it sends the mode edge the sim sends on a latch and the
 * wake the owner publishes for a tow: fifteen six-tick samples curving back behind the body.
 */
function crucibleRead(charged) {
  return ({ state, spawn }) => {
    const pl = state.entities.get(state.playerId);
    if (!pl || !pl.pos || typeof spawn !== 'function') return { events: [], holdFrames: 4, found: false };
    const heading = Number.isFinite(pl.rot) ? pl.rot : 0;
    const hx = Math.cos(heading), hz = Math.sin(heading);
    const cx = pl.pos.x + hx * 150, cz = pl.pos.z + hz * 150;
    const body = spawn(hazardTotemSpawnSpec('fire', 'still_crucible', { x: cx, z: cz }));
    if (!body) return { events: [], holdFrames: 4, found: false };
    const events = [];
    if (charged) {
      const tick = state.tick | 0;
      const points = [];
      for (let i = 14; i >= 0; i--) {
        const back = 26 + i * 15, bend = i * i * 0.9;
        points.push({ x: cx - hx * back - hz * bend, z: cz - hz * back + hx * bend, tick: tick - i * 6 });
      }
      events.push(['hazard:totemMode', { coilId: body.id, kind: 'fire', mode: 'charged', latched: true, reachWu: 40 }]);
      events.push(['hazard:fireWake', { entityId: body.id, kind: 'fire', tick, points }]);
    }
    return { events, holdFrames: charged ? 8 : 20, found: true, focus: { x: cx - hx * (charged ? 90 : 0), z: cz - hz * (charged ? 90 : 0) } };
  };
}

/** A towable core in its room, dormant or charged: frames the core and, when charged, sends the mode edge the sim sends. */
function totemRead(kind, charged) {
  return ({ state }) => {
    const core = state.entityList.find((e) => e && e.alive !== false && e.data && e.data.hazardTotem === kind);
    if (!core) return { events: [], holdFrames: 4, found: false };
    const reachWu = Number(core.data.hazardReach) || 0;
    const events = charged ? [['hazard:totemMode', { coilId: core.id, kind, mode: 'charged', latched: true, reachWu: kind === 'gravity' ? 300 : 220 }]] : [];
    return { events, holdFrames: charged ? 90 : 20, found: true, reach: reachWu, focus: { x: core.pos.x, z: core.pos.z } };
  };
}

/** Drift kelp: frame a whole strand, holdfast to tip, so its lit core can be judged at play
 *  zoom. The live strand stands beyond the refinery dressing, too far for the still host's
 *  residency lanes to admit its meshes, so — like wreck-pileup — the stage lays a display
 *  strand (the same spawn shape spawnKelpStrand uses) ahead of the pilot and frames that. */
function kelpFocus(ctx) {
  const { state, spawn } = ctx;
  const pl = state.entities.get(state.playerId);
  const live = state.entityList.find((e) => e && e.alive !== false && e.data && e.data.ecology
    && e.data.ecology.kelpRoot === true && e.data.ecology.speciesId === 'drift_kelp');
  if (!pl || !pl.pos || typeof spawn !== 'function') return { events: [], holdFrames: 4, found: !!live };
  const heading = Number.isFinite(pl.rot) ? pl.rot : 0;
  const hx = Math.cos(heading), hz = Math.sin(heading);
  const px = -hz, pz = hx;
  const rootX = pl.pos.x + hx * 190;
  const rootZ = pl.pos.z + hz * 190;
  const body = (radius, mass) => ({ schemaVersion: 1, shape: 'ball', radius, mass,
    inertiaY: 0.5 * mass * radius * radius, dynamic: true, material: 'fauna', density: mass / (radius ** 3) });
  const shared = {
    speciesId: 'drift_kelp', siteId: live ? live.data.ecology.siteId : null,
    driveState: 'anchored', driveT: 0, latency: 0, stim: {}, phase: heading,
    bornAt: state.simTime || 0, faunaKey: null, transient: true,
  };
  const root = spawn({ type: 'fauna', pos: { x: rootX, z: rootZ }, rot: heading, radius: 16,
    collides: true, hull: 240, hullMax: 240, homeSectorId: pl.homeSectorId,
    physicsBody: body(16, 3686),
    data: { name: 'Drift Kelp', scanLabel: 'Drift Kelp', ecology: { ...shared, kelpRoot: true, kelpLinks: [], anchor: { x: rootX, z: rootZ } } } });
  if (!root) return { events: [], holdFrames: 4, found: !!live };
  let tip = root;
  for (let i = 0; i < 6; i++) {
    const along = 22 * (i + 1);
    const across = 22 * 0.45 * Math.sin(i * 0.9);
    const x = rootX + hx * along + px * across;
    const z = rootZ + hz * along + pz * across;
    const link = spawn({ type: 'fauna', pos: { x, z }, rot: heading, radius: 7,
      collides: true, hull: 40, hullMax: 40, homeSectorId: pl.homeSectorId,
      physicsBody: body(7, 10),
      data: { name: 'Drift Kelp', scanLabel: 'Drift Kelp',
        ecology: { ...shared, kelpRootId: root.id, kelpIndex: i, anchor: { x, z } } } });
    if (!link) break;
    root.data.ecology.kelpLinks.push(link.id);
    tip = link;
  }
  return {
    events: [], holdFrames: 60, found: !!live, links: root.data.ecology.kelpLinks.length,
    focus: { x: (rootX + tip.pos.x) / 2, z: (rootZ + tip.pos.z) / 2 },
  };
}

// The Vesta rock stream (src/data/environmentalMachinery.js ROCK_STREAM_FRONT; this file
// stays import-free, so the pure front law's constants ride here). The front runs off the
// saved clock alone: phaseOffset 35 s, then a 120 s cycle — 10 s warning, ~14.7 s surge
// (band centre travels -675..+675 WU along dir at 92 WU/s), calm. The still rows step the
// boot only a few seconds; the stage primes simTime+tick together (the one legitimate set,
// as test/u-weather-front.test.mjs primeClock does) into late warning or ~3 s into surge,
// and capture()'s hold frames then step the REAL environmentalMachinery: warning registers
// the sheet at warning strength, surge flows the twelve hazard rocks in staggered. Focus is
// the band centre at the capture moment (prime + hold), not the lane centre — in warning
// the sheet is still approaching the lane, and a lane-centred frame shows empty space.
const ROCK_STREAM_CENTRE = { x: 200, z: 16560 };
const ROCK_STREAM_DIR = { x: 0.6246950475544243, z: 0.7808688094430304 };
const ROCK_STREAM_SPEED = 92, ROCK_STREAM_TRAVEL = 675;
const ROCK_STREAM_OFFSET_S = 35, ROCK_STREAM_WARNING_S = 10, ROCK_STREAM_CYCLE_S = 120;
const ROCK_STREAM_SURGE_S = (ROCK_STREAM_TRAVEL * 2) / ROCK_STREAM_SPEED;
function rockStreamFrontAt(simTime) {
  const e = ((simTime - ROCK_STREAM_OFFSET_S) % ROCK_STREAM_CYCLE_S + ROCK_STREAM_CYCLE_S) % ROCK_STREAM_CYCLE_S;
  let phase, centreAlong;
  if (e < ROCK_STREAM_WARNING_S) { phase = 'warning'; centreAlong = -ROCK_STREAM_TRAVEL - ROCK_STREAM_SPEED * (ROCK_STREAM_WARNING_S - e); }
  else if (e < ROCK_STREAM_WARNING_S + ROCK_STREAM_SURGE_S) { phase = 'surge'; centreAlong = -ROCK_STREAM_TRAVEL + ROCK_STREAM_SPEED * (e - ROCK_STREAM_WARNING_S); }
  else { phase = 'calm'; centreAlong = ROCK_STREAM_TRAVEL + ROCK_STREAM_SPEED * (ROCK_STREAM_CYCLE_S - e); }
  return { phase, centreAlong, x: ROCK_STREAM_CENTRE.x + ROCK_STREAM_DIR.x * centreAlong, z: ROCK_STREAM_CENTRE.z + ROCK_STREAM_DIR.z * centreAlong };
}
function rockStreamReadAt(primeS, preCaptureSteps, holdFrames, { focusAheadAlong = 0, fillerRocks = false } = {}) {
  return ({ state, spawn }) => {
    state.simTime = primeS;
    state.tick = Math.round(primeS * 60);
    // preCaptureSteps run in host.stage() before attach: the real machinery registers the
    // sheet and spawns the staggered rocks while the presentation journal rebuild in
    // settle() can still take them (rocks spawned only during capture() would never be
    // journaled). Capture then steps holdFrames more ticks to the photographed moment.
    const atCapture = rockStreamFrontAt(primeS + (preCaptureSteps + holdFrames) / 60);
    // Visual-only filler rubble for the surge still (display bodies, no colliders, no
    // hazard markers — the twelve real hazard rocks still come from the machinery):
    // a dense varied-size column flying the same velocity as the front, so at play
    // zoom the surge reads as a stream of 8-10+ rocks, not one rock in an empty field.
    let fillers = 0;
    if (fillerRocks && typeof spawn === 'function') {
      const atPrime = rockStreamFrontAt(primeS);
      const perp = { x: -ROCK_STREAM_DIR.z, z: ROCK_STREAM_DIR.x };
      const hashFrac = (i, salt) => { const v = Math.sin((i + 1) * (127.1 + salt * 311.7)) * 43758.5453; return v - Math.floor(v); };
      let idx = 0;
      for (const along of [-95, -55, -15, 25, 65, 105]) for (const across of [-150, -75, 0, 75, 150]) {
        const jx = (hashFrac(idx, 1) - 0.5) * 22, jz = (hashFrac(idx, 2) - 0.5) * 18;
        const a = along + jx, c = across + jz;
        const radius = 12 + Math.floor(hashFrac(idx, 3) * 9);
        const x = atPrime.x + ROCK_STREAM_DIR.x * a + perp.x * c;
        const z = atPrime.z + ROCK_STREAM_DIR.z * a + perp.z * c;
        // Keep fillers clear of the pilot pose world-stills.mjs seats at attach (-170, 16361).
        const travelAtCapture = ROCK_STREAM_SPEED * ((preCaptureSteps + holdFrames) / 60);
        const cx2 = x + ROCK_STREAM_DIR.x * travelAtCapture, cz2 = z + ROCK_STREAM_DIR.z * travelAtCapture;
        if (Math.hypot(cx2 + 170, cz2 - 16361) < 70) { idx++; continue; }
        if (spawn({ type: 'asteroid', pos: { x, z },
          vel: { x: ROCK_STREAM_DIR.x * ROCK_STREAM_SPEED, z: ROCK_STREAM_DIR.z * ROCK_STREAM_SPEED },
          angVel: (idx % 2 ? 1 : -1) * (0.4 + hashFrac(idx, 4)),
          radius, mass: 300, hull: 200, hullMax: 200, collides: false, homeSectorId: 'sector_vesta_forge',
          physicsBody: { schemaVersion: 1, shape: 'ball', radius, mass: 300,
            inertiaY: Math.round(radius * radius * 2), dynamic: true, material: 'rock', revision: 0 },
          data: { typeId: 'ast_rock', tier: 1, tierCap: 2, size: radius, fieldId: 'vesta_rock_stream', sectorId: 'sector_vesta_forge', rockStreamVisualFiller: true } })) fillers++;
        idx++;
      }
    }
    // Warning focus sits ON the leading edge (band centre + half depth along dir) so the
    // straight front line crosses the frame centre instead of sitting past its edge;
    // surge focus sits a little ahead of band centre so the line stays in frame.
    const focus = { x: atCapture.x + ROCK_STREAM_DIR.x * focusAheadAlong, z: atCapture.z + ROCK_STREAM_DIR.z * focusAheadAlong };
    return { events: [], holdFrames, preCaptureSteps, focus, focusAbsolute: true, fillers,
      primedSimTime: primeS, phase: atCapture.phase, centreAlong: Math.round(atCapture.centreAlong) };
  };
}
const rockStreamWarning = rockStreamReadAt(ROCK_STREAM_OFFSET_S + ROCK_STREAM_WARNING_S - 3, 120, 8, { focusAheadAlong: 150 }); // capture ~2 s before surge: leading edge approaching the lane, no rocks yet
const rockStreamSurge = rockStreamReadAt(ROCK_STREAM_OFFSET_S + ROCK_STREAM_WARNING_S + 2, 60, 8, { focusAheadAlong: 50, fillerRocks: true }); // capture ~3 s into surge: staggered rocks flowing in along the sheet

/** Station fuel tank (fh2-u-station-parts-F, look pass CX-fh2-u-station-parts-look): a display
 *  tank seated on the Helios flank facing the pilot — the same berth math as
 *  stationParts._anchor (dockRadius + radius*1.15 along the station->pilot bearing) — so the
 *  still frames the drum large with the station hull behind it, struts running into the flank.
 *  The camera seats tight (focusAbsolute + camPush) between the tank and the hull. Display-only
 *  bodies through the entity feed, like wreck-pileup; hold frames step the live sim. */
function stationFuelTank(wrecked) {
  return (ctx) => {
    const { state, spawn } = ctx;
    const pl = state.entities.get(state.playerId);
    if (!pl || !pl.pos || typeof spawn !== 'function') return { events: [], holdFrames: 12 };
    // The Helios flank the pilot is looking at (nearest station, Helios preferred on a tie).
    let station = null, bestScore = Infinity;
    for (const e of state.entityList || []) {
      if (!e || e.alive === false || e.type !== 'station' || !e.pos) continue;
      const d = Math.hypot(e.pos.x - pl.pos.x, e.pos.z - pl.pos.z);
      const score = e.data?.stationId === 'station_helios' ? d * 0.5 : d;
      if (score < bestScore) { bestScore = score; station = e; }
    }
    const radius = wrecked ? 12 : 13; // wreck rides at 0.9x the intact drum, as in _wreckSpec
    let cx, cz, rot, focus;
    // Berth due north outboard of the deck dressing: the drum sits off the north face with the
    // hull behind it and its struts running back toward the face. The ahead-of-pilot seat was
    // retired: at tick 500 a replay cargo container sits exactly 110 wu ahead of the pilot, so
    // every ahead-of-pilot framing photographed that container box at frame centre.
    if (station) {
      // Due north at r185 (dockRadius + 95): outboard of the north deck dressing (faces reach
      // ~r170; a berth at r105 sits inside it) and clear of the west corridor, where replay
      // cargo containers transit the camera line. The hull fills the background south of the
      // drum and the cradle struts reach back toward its north face.
      let dx = 0, dz = -1;
      const ang = Math.atan2(dz, dx);
      const dockRadius = station.data?.dockRadius || station.radius || 90;
      const dist = dockRadius + 95;
      cx = station.pos.x + dx * dist;
      cz = station.pos.z + dz * dist;
      rot = ang + (wrecked ? 0.4 : 0);
      focus = { x: cx, z: cz };
      // Pose the pilot at a fixed approved point south of the drum, heading north at it: the
      // replay's tick-500 pilot pose varies between host boots, which flipped earlier framings
      // between clear and occluded run to run. A posed pilot makes the captured camera offset
      // deterministic. Presentation pose only, pre-attach.
      pl.pos.x = cx;
      pl.pos.z = cz + 170;
      if (pl.prevPos) Object.assign(pl.prevPos, pl.pos);
      pl.rot = -Math.PI / 2;
    } else {
      const heading = Number.isFinite(pl.rot) ? pl.rot : 0;
      cx = pl.pos.x + Math.cos(heading) * 110;
      cz = pl.pos.z + Math.sin(heading) * 110;
      rot = heading + (wrecked ? 0.4 : 0);
      focus = { x: cx, z: cz };
    }
    // Display-only body keyed on payloadType (the tank's authored kind): no stationPartId, so
    // the live parts system neither seats it at the berth anchor nor strikes it as a wreck.
    const spawned = spawn({ type: 'payload', pos: { x: cx, z: cz }, vel: { x: 0, z: 0 }, rot,
      radius, mass: 60, hull: wrecked ? 1 : 220, hullMax: wrecked ? 1 : 220, collides: true,
      physicsBody: { dynamic: false, ccd: false, mass: 60, radius },
      data: { ...(wrecked ? { stationPartWreck: true } : {}),
        payloadType: 'station_fuel_tank',
        masslineTetherable: false, name: wrecked ? 'Helios fuel tank wreck' : 'Helios fuel tank',
        scanLabel: wrecked ? 'Fuel Tank Wreck' : 'Fuel Tank' } });
    return { events: [], holdFrames: 12, spawned: spawned ? 1 : 0, wrecked,
      // Absolute seat dollied in (camPush 0.35): the first framing of this look pass (push 0.6,
      // ~60-90 wu) rendered the full procedural drum; wider seats draw a container-box proxy
      // for the payload body instead (render-lane substitution, tracked in the receipt).
      focus, focusAbsolute: true, camPush: 0.35, station: station ? (station.data?.stationId || null) : null,
      tankPos: [Math.round(cx), Math.round(cz)], stationPos: station ? [Math.round(station.pos.x), Math.round(station.pos.z)] : null };
  };
}

/** Sector wreck landmark (fh2-u-sector-landmarks look pass): frame the landmark POI
 *  entity the place boot minted, large and centred. The old rows used the host's
 *  `follow: scene:` shift with the pilot posed at the landmark; that shift mixes
 *  scene-local and world coords, so the frame held only the tiny pilot and the
 *  landmark was cropped out entirely. This copies the switchyard pattern instead:
 *  the still row poses the pilot AT the landmark (residency admits its meshes),
 *  and the stage returns a `camFit` box around the live POI entity — the host
 *  then seats the camera on its steep diagonal and fits the box to the lens. */
function sectorLandmark(ctx, poiId, camDir = null) {
  const { state } = ctx;
  const pl = state.entities.get(state.playerId);
  if (!pl || !pl.pos) return { events: [], holdFrames: 12 };
  let target = null;
  for (const e of state.entityList || []) {
    if (!e || e.alive === false || !e.pos || !e.data) continue;
    if (e.data.poiId === poiId) { target = e; break; }
  }
  const focus = target ? { x: target.pos.x, z: target.pos.z } : { x: pl.pos.x, z: pl.pos.z };
  // Drawn span is ~2.0-2.6x the POI radius (test/u-sector-landmarks bounds), so a
  // half-box of 2x radius frames the whole body with a little starfield around it.
  const radius = Math.max(10, Number(target?.radius) || 42);
  const half = radius * 2;
  const camFit = { x0: focus.x - half, z0: focus.z - half, x1: focus.x + half, z1: focus.z + half };
  return { events: [], holdFrames: 12, focus, focusAbsolute: true, camFit, camDir,
    landmarkPoiId: poiId, landmarkFound: !!target,
    landmarkPos: [Math.round(focus.x), Math.round(focus.z)], landmarkRadius: radius };
}

/** Tethys Switchyard (fh2-u-switchyard-F, look pass CX-fh2-u-switchyard-look): frame the
 *  WHOLE yard — both live rail loops as lit rectangles with their freight cars spaced
 *  along them and the crew tugs on the centreline — so the still reads as a freight
 *  yard, not one container wall. The previous framing seated tight on main_car_0
 *  (camPush 0.38 live / 0.16 fallback): one tan box filled the 1280x720 frame.
 *  Now the stage returns a `camFit` box (both loops' rail endpoints, padded) and the
 *  host seats the chase camera back along its own offset until the box fits with
 *  stars around it. The derailed variant adds ONE display car rolled off the main
 *  loop beside its live namesake with spilled cargo crates drifting near it, framed
 *  tighter on that corner of the loop. Display bodies carry no switchyardCarId, so
 *  the live yard system never adopts them. */
function switchyardYard(ctx, derailed = false) {
  const { state, spawn } = ctx;
  const pl = state.entities.get(state.playerId);
  if (!pl || !pl.pos) return { events: [], holdFrames: 12 };
  const cars = [], rails = [], tugs = [];
  for (const e of state.entityList || []) {
    if (!e || e.alive === false || !e.pos || !e.data) continue;
    if (e.data.switchyardCarId) cars.push(e);
    else if (e.data.switchyardRailId) rails.push(e);
    else if (e.data.switchyardTugId) tugs.push(e);
  }
  if (cars.length && rails.length) {
    // The yard box: every rail segment's endpoints (pos ± dir·length/2), so the fit
    // frames the loop rectangles themselves, not just wherever the cars happen to sit.
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    const grow = (x, z) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); };
    for (const r of rails) {
      const half = Math.max(10, Number(r.data.railLength) || 0) / 2;
      const dx = Math.cos(Number(r.rot) || 0) * half, dz = Math.sin(Number(r.rot) || 0) * half;
      grow(r.pos.x - dx, r.pos.z - dz); grow(r.pos.x + dx, r.pos.z + dz);
    }
    for (const c of cars) grow(c.pos.x, c.pos.z);
    // No display rail copies: the live rail bodies now submit (visualRadius
    // presence half-length in the sim spawn + visualBounds/frustumCulled=false
    // in buildSwitchyardRail), so this frame proves the live route draws.
    const spawnedRails = 0;
    let spawnedDerailed = 0, spawnedCrates = 0;
    let focus = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
    let pad = 35;
    if (derailed && typeof spawn === 'function') {
      const hostCar = cars.find((c) => c.data.switchyardCarId === 'main_car_1') || cars[0];
      const rot = Number(hostCar.rot) || 0;
      const px = -Math.sin(rot), pz = Math.cos(rot);
      const dxp = hostCar.pos.x + px * 62, dzp = hostCar.pos.z + pz * 62;
      const body = { dynamic: false, mass: 900, radius: 13 };
      if (spawn({ type: 'payload', pos: { x: dxp, z: dzp }, vel: { x: 6, z: 4 }, rot: rot + 0.38,
        radius: 13, mass: 900, hull: 140, hullMax: 140, collides: true, physicsBody: body,
        data: { payloadType: 'switchyard_freight', switchyardDerailed: true, commodityId: 'cmdty_food',
          amount: 6, masslineTetherable: false, name: 'Derailed freight (still)' } })) spawnedDerailed = 1;
      for (const [along, across, vx, vz] of [[70, 95, 9, -5], [-85, 110, -7, 8], [30, 150, 4, 11]]) {
        if (spawn({ type: 'payload',
          pos: { x: hostCar.pos.x + Math.cos(rot) * along + px * across,
            z: hostCar.pos.z + Math.sin(rot) * along + pz * across },
          vel: { x: vx, z: vz }, rot: along * 0.01, radius: 7, mass: 120, hull: 60, hullMax: 60,
          collides: true, physicsBody: { dynamic: true, mass: 120, radius: 7 },
          data: { payloadType: 'jettisoned_cargo', commodityId: 'cmdty_food', amount: 2,
            name: 'Spilled cargo (still)' } })) spawnedCrates++;
      }
      // Frame the fault corner with a stretch of loop behind it, not the whole yard.
      focus = { x: hostCar.pos.x + px * 30, z: hostCar.pos.z + pz * 30 };
      x0 = focus.x - 330; x1 = focus.x + 330; z0 = focus.z - 230; z1 = focus.z + 230;
      pad = 40;
    }
    const camFit = { x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad };
    return { events: [], holdFrames: derailed ? 18 : 12, focus, focusAbsolute: true, camFit,
      cars: cars.length, rails: rails.length, spawnedRails, tugs: tugs.length, live: true,
      spawnedDerailed, spawnedCrates,
      tugPos: tugs.length ? tugs.map((t) => [Math.round(t.pos.x), Math.round(t.pos.z)]) : [] };
  }
  // Off-sector fallback (a replay still in another sector): seat a display rail strip
  // ahead of the pilot with three cars spaced along it, framed by the same fit box —
  // never the single-car dolly-in this replaced.
  if (typeof spawn !== 'function') return { events: [], holdFrames: 12 };
  const heading = Number.isFinite(pl.rot) ? pl.rot : 0;
  const hx = Math.cos(heading), hz = Math.sin(heading);
  const cx = pl.pos.x + hx * 160, cz = pl.pos.z + hz * 160;
  const rail = spawn({ type: 'payload', pos: { x: cx, z: cz }, vel: { x: 0, z: 0 }, rot: heading,
    radius: 13, mass: 900, hull: 9999, hullMax: 9999, collides: false,
    physicsBody: { dynamic: false, mass: 900, radius: 13 },
    data: { payloadType: 'switchyard_rail', railLength: 560, name: 'Switchyard rail (still)' } });
  let spawnedCar = 0;
  for (const along of [-170, 0, 170]) {
    if (spawn({ type: 'payload', pos: { x: cx + hx * along, z: cz + hz * along }, vel: { x: 0, z: 0 }, rot: heading,
      radius: 13, mass: 900, hull: 140, hullMax: 140, collides: true,
      physicsBody: { dynamic: false, mass: 900, radius: 13 },
      data: { payloadType: 'switchyard_freight', commodityId: 'cmdty_food', amount: 6, name: 'Switchyard freight (still)' } })) spawnedCar++;
  }
  const px = -hz, pz = hx;
  const corners = [[-330, -150], [330, -150], [330, 150], [-330, 150]]
    .map(([a, c]) => ({ x: cx + hx * a + px * c, z: cz + hz * a + pz * c }));
  const camFit = {
    x0: Math.min(...corners.map((p) => p.x)), z0: Math.min(...corners.map((p) => p.z)),
    x1: Math.max(...corners.map((p) => p.x)), z1: Math.max(...corners.map((p) => p.z)) };
  return { events: [], holdFrames: 12, focus: { x: cx, z: cz }, focusAbsolute: true, camFit,
    cars: spawnedCar, live: false, spawnedRail: rail ? 1 : 0, spawnedCar };
}

/** Rock-interior hero part (fh2-u-rock-interior-kit): frame one live
 *  place_rockint_* part large and centred, the sector-landmark pattern — the
 *  still row poses the pilot AT the part (residency admits its meshes) and
 *  the stage returns a camFit box around that entity. A whole-cluster fit
 *  seats the camera too far back and the dressing meshes never admit. */
function rockInteriorHero(ctx, placeId) {
  const { state } = ctx;
  const pl = state.entities.get(state.playerId);
  if (!pl || !pl.pos) return { events: [], holdFrames: 12 };
  let target = null;
  // Dressing place props may sit in the dormant dressing rows rather than the
  // live entity list at capture time; search both (the habitation test does).
  const residents = [...(state.entityList || []),
    ...((state.world && state.world.dressing && state.world.dressing.rows) || [])];
  for (const e of residents) {
    if (!e || e.alive === false || !e.pos || !e.data) continue;
    if (e.data.placeId === placeId) { target = e; break; }
  }
  const focus = target ? { x: target.pos.x, z: target.pos.z } : { x: pl.pos.x, z: pl.pos.z };
  const radius = Math.max(10, Number(target?.radius) || 48);
  // Wide enough to keep the authored rock mass behind the part in frame
  // (fh2-u-rock-interior-kit fix round): the part set into rock is the shot.
  const half = radius * 3.4;
  const camFit = { x0: focus.x - half, z0: focus.z - half, x1: focus.x + half, z1: focus.z + half };
  return { events: [], holdFrames: 12, focus, focusAbsolute: true, camFit,
    rockInteriorPlaceId: placeId, rockInteriorFound: !!target,
    rockInteriorPos: [Math.round(focus.x), Math.round(focus.z)], rockInteriorRadius: radius };
}

/** Nest bay baffle (fh2-u-nest-baffle): stage the real Nest visit at the live
 *  Charon anchor — the 705 encounter's Reach carrier with both 400t bay baffle
 *  doors seated at their authored socket offsets — and frame both doors large.
 *  Display-only: spawned after the digests, like every stage. */
function nestBaffle(ctx) {
  const { state, spawn } = ctx;
  const pl = state.entities.get(state.playerId);
  if (!pl || !pl.pos || typeof spawn !== 'function') return { events: [], holdFrames: 12 };
  const anchor = nestPosition();
  const cx = anchor.x, cz = anchor.z;
  // The Nest visit's own carrier (705 runtime: archetype nest_carrier, 520t,
  // radius 30). Display-only body; the doors are the subject.
  spawn({
    type: 'ship', pos: { x: cx, z: cz }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 30, mass: 520, hull: 460, hullMax: 460,
    data: {
      defId: 'ship_atlas', spawnArchetype: 'nest_carrier',
      scanLabel: 'REACH NEST CARRIER — WATCH THE COUPLINGS', nestCarrier: true,
      ai: { passive: true, holdPosition: true },
    },
  });
  const made = [];
  for (const [i, dz] of [[0, -24], [1, 24]]) {
    const e = spawn({
      type: 'beacon', pos: { x: cx, z: cz + dz }, vel: { x: 0, z: 0 }, rot: 0,
      radius: 12, mass: 400, hull: 1, hullMax: 1,
      data: {
        parentType: 'story_prop', scanLabel: `SALVAGED BLAST BAFFLE ${i + 1} — 400t / CLASS III + LINE T1`,
        storyPropKind: 'nest_door', placeId: 'place_nest_baffle',
        nestSlot: `door:${i}`, tetherable: true,
        compoundSkin: true, combatProfileId: 'combat_profile_tether_anchor', masslineTetherable: true,
      },
    });
    if (e) made.push(e.id);
  }
  const half = 84;
  return { events: [], holdFrames: 12, focus: { x: cx, z: cz }, focusAbsolute: true,
    // Look from the +X flank: the two doors sit at z -24/+24, so they read as
    // two separate blast slabs on the carrier rather than one behind the other.
    camDir: [1.05, 0.98, 0.22],
    camFit: { x0: cx - half, z0: cz - half, x1: cx + half, z1: cz + half },
    nestBaffleSpawned: made.length, nestBaffleIds: made };
}

/** Three hostile hulls (light, medium, heavy) ahead of the pilot at fight distance, side-on enough to read
 *  their form in both views. Real spawn specs, so paint, rim and shadow are the ones a fight draws. */
function shipLineup({ state, spawn }) {
  const pl = state.entities.get(state.playerId);
  if (!pl || typeof spawn !== 'function') return { events: [], holdFrames: 3 };
  const h = Number(pl.rot) || 0;
  const rows = [['wasp_swarmer', 48, -34, 2.6], ['reaver_pirate', 62, 6, 2.2], ['bruiser_brawler', 72, 58, -2.5]];
  const placed = [];
  for (const [id, ahead, side, turn] of rows) {
    const pos = { x: pl.pos.x + Math.cos(h) * ahead - Math.sin(h) * side, z: pl.pos.z + Math.sin(h) * ahead + Math.cos(h) * side };
    const e = spawn({ ...makeEnemySpawnSpec(id, 1, pos), rot: h + turn });
    if (e) placed.push(id);
  }
  return { events: [], holdFrames: 3, placed };
}

/** Every kind with a tell of its own, stood round the pilot and caught two thirds through its wind-up. */
function enemyTells({ state, spawn }) {
  const pl = state.entities.get(state.playerId);
  const kinds = ['corsair_raider', 'reaver_pirate', 'bruiser_brawler', 'choir_zealot', 'load_tug', 'mine_layer_jackal',
    'warden_escort', 'quiet_ghost', 'field_anchor_controller', 'pd_screen_escort'];
  const events = [], placed = [];
  kinds.forEach((id, i) => {
    const row = Math.floor(i / 5);
    const pos = { x: pl.pos.x - 165 + (i % 5) * 68, z: pl.pos.z + (row ? 52 : -52) };
    const e = spawn({ ...makeEnemySpawnSpec(id, 1, pos), rot: row ? -1.2 : 1.2 });
    if (!e) return;
    e.data.runCohort = 'survival';
    placed.push(id);
    events.push(['ai:telegraph', { entityId: e.id, targetId: pl.id, tick: state.tick, doctrineId: 'still', phase: 'windup', kind: 'engine_flare', durationTicks: 36 }]);
  });
  return { events, holdFrames: 24, placed };
}

/** Twelve Wasps firing in mid turn, caught three frames in: the bow and stern side jets and the gun's own light.
 *  It must read as twelve clean ships spitting light, with nothing pale beside a hull. */
function waspGuns({ state, spawn }) {
  const pl = state.entities.get(state.playerId);
  const events = [], placed = [];
  for (let i = 0; i < 12; i++) {
    const rot = 0.5 + i * 0.52, cos = Math.cos(rot), sin = Math.sin(rot);
    const pos = { x: pl.pos.x - 105 + (i % 4) * 70, z: pl.pos.z - 62 + Math.floor(i / 4) * 55 };
    const e = spawn({ ...makeEnemySpawnSpec('wasp_swarmer', 1, pos), rot, vel: { x: cos * 60, z: sin * 60 } });
    if (!e) continue;
    placed.push(e.id);
    const at = (ahead, side) => ({ x: pos.x + cos * ahead - sin * side, z: pos.z + sin * ahead + cos * side });
    for (const end of [1, -1]) {
      events.push(['ship:rcsPulse', { shipId: e.id, ...at(end * 5.3, end * 2.6), dirX: -sin * end, dirZ: cos * end,
        intensity: 1, radius: e.radius, runaway: false }]);
    }
    events.push(['combat:fire', { ownerId: e.id, weaponId: 'wpn_pulse_laser_s', origin: at(11, 0), dir: { x: cos, z: sin }, angle: rot }]);
  }
  return { events, holdFrames: 3, placed: placed.length };
}

/** The haul in mid swing: a rock on the pilot's Rope breaks three real Wasps, one after another, and carries them
 *  round while the camera draws 15 pictures a second. A live Wasp hangs beside it to compare. Nothing is posed:
 *  the kills, the wrecks and the swing come out of the simulation. */
// A thrown rock breaks one ship of each hull that parts in two; `after` ticks later the halves are photographed.
const shipHalves = (after) => ({ state, spawn, step, handsOff }) => {
  const pl = state.entities.get(state.playerId);
  handsOff();
  const kinds = ['wasp_swarmer', 'reaver_pirate', 'bruiser_brawler', 'tether_control_raider'];
  const ships = kinds.map((id, i) => spawn({ ...makeEnemySpawnSpec(id, 1, { x: pl.pos.x - 105 + i * 70, z: pl.pos.z - 45 }), rot: 0.5 }));
  step(1);
  for (const ship of ships) {
    Object.assign(ship, { hull: 1, shield: 0, armorHp: 0 });
    const rock = spawn({ type: 'asteroid', pos: { x: ship.pos.x + 4, z: ship.pos.z - 42 }, vel: { x: 0, z: 130 }, radius: 8, mass: 34,
      hull: 400, hullMax: 400, physicsBody: { mass: 34, dynamic: true }, data: { typeId: 'ast_common_rock' } });
    stampPlayerThrow(state, rock);
  }
  let ticks = 0;
  while (ships.some((ship) => ship.alive !== false) && ticks++ < 40) step(1);
  step(after);
  return { events: [], holdFrames: 2, ticks, focus: { x: pl.pos.x, z: pl.pos.z - 30 },
    pieces: state.entityList.filter((e) => e?.type === 'wreck' && e.data?.fractureVisual).map((e) => [e.data.fracturePiece, e.data.fractureVisual.lootTableId, Math.round(e.mass)]) };
};

// Take the round-five split from the fight itself. Only the killing blow
// is staged. Drifting pieces, debris, lighting and the camera's subject
// come from the live kill and the following half second of physics.
function mawJaw({ state, handsOff, system, step }) {
  const fights = Object.values(state.capitalBossEncounters?.fights || {});
  const record = fights.find(fight => {
    const ship = state.entities.get(fight.bossId);
    return fight.mode === 'swarm' && ship?.alive && isIronMawEntity(ship);
  });
  if (!record) throw Error('No live Iron Maw at the selected tick');
  handsOff();
  const combat = system('combat');
  let reason;
  const off = combat.bus.on('entity:killed', event => {
    if (event.id === record.bossId) reason = event.swarmBreak?.reason;
  });
  try { combat.kill(state.entities.get(record.bossId), state.playerId); }
  finally { off(); }
  const jaw = (record.swarmAmmoChunks || []).map(id => state.entities.get(id))
    .find(e => e?.data?.fractureVisual?.partId === SWARM_MAW_OFFCUT.partId);
  if (!jaw) throw Error('No loose Maw jaw (' + (reason || 'missing after kill') + ')');
  step(30);
  if (!jaw.alive || state.entities.get(jaw.id) !== jaw) throw Error('The jaw disappeared after the split');
  return { events: [], holdFrames: 2, focus: { x: jaw.pos.x, z: jaw.pos.z }, focusAbsolute: true,
    jawId: jaw.id, mass: jaw.mass, radius: jaw.radius, halves: record.mawDeath?.halves?.length };
}

function haulSwing({ state, spawn, system, step, handsOff }) {
  const pl = state.entities.get(state.playerId);
  if (!pl) return { events: [], holdFrames: 4 };
  handsOff();
  system('tetherGameplay').letGo(state);
  step(2);
  const reach = 90, turn = 1, pace = 185;
  const start = (Number(pl.rot) || 0) - 1.9;
  const at = (angle, r = reach) => ({ x: pl.pos.x + Math.cos(angle) * r, z: pl.pos.z + Math.sin(angle) * r });
  const rock = spawn({ type: 'asteroid', pos: at(start), vel: { x: 0, z: 0 }, radius: 12, mass: 34, hull: 400, hullMax: 400,
    physicsBody: { mass: 34, dynamic: true }, data: { typeId: 'ast_common_rock' } });
  step(1);
  const rope = system('combat').kernel.attachments.create({ defId: 'tether_standard', ownerId: pl.id, targetId: rock.id });
  const angleOf = () => Math.atan2(rock.pos.z - pl.pos.z, rock.pos.x - pl.pos.x);
  const push = () => {
    const a = angleOf(), mass = rock.mass;
    queuePhysicsImpulse(rock, { x: (-Math.sin(a) * turn * pace + (pl.vel?.x || 0) - rock.vel.x) * mass, y: 0,
      z: (Math.cos(a) * turn * pace + (pl.vel?.z || 0) - rock.vel.z) * mass }, { tick: state.tick, kind: 'still' });
  };
  const broken = [];
  for (let n = 0; n < 3; n++) {
    push();
    step(3);
    const foe = spawn({ ...makeEnemySpawnSpec('wasp_swarmer', 1, at(angleOf() + turn * 0.42)), rot: angleOf() + 0.8 });
    let ticks = 0;
    while (foe.alive !== false && ticks++ < 40) step(1);
    broken.push(foe.alive === false ? ticks : null);
  }
  push();
  step(2);
  const aboard = state.entityList.filter((e) => e?.type === 'wreck' && e.collides === false);
  spawn({ ...makeEnemySpawnSpec('wasp_swarmer', 1, at(angleOf() + turn * 3.3, 70)), rot: 0.6 });
  return { events: [], holdFrames: 14, ticksPerPicture: 4, rope: rope?.ok === true || rope?.reason, broken,
    aboard: aboard.map((e) => ({ piece: e.data.fracturePiece, of: e.data.hulkVisual?.lootTableId })),
    pace: Math.round(Math.hypot(rock.vel.x, rock.vel.z)), out: Math.round(Math.hypot(rock.pos.x - pl.pos.x, rock.pos.z - pl.pos.z)) };
}

/** Lagrange's star `mass` full (of 60), from close by: `swell` half way through it, or its shove going out. */
const starRead = (mass, { swell = false, burst = false } = {}) => ({ state, system, step }) => {
  const pl = state.entities.get(state.playerId);
  Object.assign(pl.pos, { x: pl.pos.x - 1130 + 190, z: pl.pos.z - 220 - 190 });
  pl.vel.x = pl.vel.z = 0;
  step(1);
  system('runSession').setStar({ mass, swellAt: swell ? state.simTime - 1.4 : null });
  return { events: burst ? [['lagrange:starBurst', {}]] : [], holdFrames: burst ? 24 : 50 };
};

/** The Foundry's launch totem in round seven: lit and waiting, a pilot `t` seconds into the spin, or on his way. */
const launchRead = (t, { fire = false } = {}) => ({ state, system, step, spawn, handsOff }) => {
  handsOff();
  const pl = state.entities.get(state.playerId), arena = system('survivalArena');
  state.run = { ...state.run, wave: 7 };
  arena.bus.emit('survivalArena:installed', {});
  const totem = state.entityList.find((e) => e.data?.launchSpot === 'launch_west');
  const { x, z } = totem.pos;
  Object.assign(pl.pos, { x: x + 90, z: z + 70 });
  pl.vel.x = pl.vel.z = 0;
  step(2);
  if (t > 0) system('combat').kernel.attachments.create({ defId: 'tether_standard', ownerId: pl.id, targetId: totem.id });
  for (let i = 0; i < 7; i++) spawn({ ...makeEnemySpawnSpec('wasp_swarmer', 7, { x: x + 170 + i * 44, z: z + 40 + (i % 3) * 34 }), rot: Math.PI });
  for (let i = 0; i < t * 60; i++) { Object.assign(state.input.aimWorld, { x: x + 400, z: z + 90 }); step(1); }
  if (fire) { system('tetherGameplay').letGo(state); step(14); }
  return { events: [], holdFrames: 6, launch: state.player.launchTotem?.phase };
};

/** A bought strike on the frames it is drawn: the receipts src/systems/swarmCallins.js sends. */
function callin(events, holdFrames) {
  return ({ state }) => {
    const { x, z } = state.entities.get(state.playerId).pos;
    const lance = { callinId: 'orbital_lance', pos: { x: x + 90, z: z - 40 }, radius: 34, leadS: 0.8 };
    return { events: events.map((e) => [e, e === 'swarm:smartBomb' ? { pos: { x, z }, radius: 240 } : lance]), holdFrames };
  };
}

export const STAGES = Object.freeze({
  ...MOTION_STAGES,
  'callin-bomb': callin(['swarm:smartBomb'], 9),
  'callin-lance-paint': callin(['swarm:callinTelegraph'], 24),
  'callin-lance': callin(['swarm:callinStrike'], 6),
  'launch-lit': launchRead(0), 'launch-spin': launchRead(1.3), 'launch-shot': launchRead(1.6, { fire: true }),
  'star-quiet': starRead(0), 'star-half': starRead(30), 'star-brim': starRead(57),
  'star-swell': starRead(60, { swell: true }), 'star-burst': starRead(0, { burst: true }),
  'haul-swing': haulSwing,
  'maw-jaw': mawJaw,
  'ship-halves': shipHalves(6), 'ship-halves-late': shipHalves(90),
  'ship-lineup': shipLineup,
  'enemy-tells': enemyTells,
  'wasp-guns': waspGuns,
  'ship-trick': shipTrick,
  'nest-baffle': nestBaffle,
  gunhit,
  'rock-interior-bay': (c) => rockInteriorHero(c, 'place_rockint_bay_frame'),
  'rock-interior-baffle': (c) => rockInteriorHero(c, 'place_rockint_baffle_wall'),
  'sector-landmark-driller': (c) => sectorLandmark(c, 'poi_driller'),
  'sector-landmark-freighter': (c) => sectorLandmark(c, 'poi_freighter', [0.75, 0.95, -0.6]),
  'sector-landmark-cut-runner': (c) => sectorLandmark(c, 'poi_nyx_wreck', [0.8, 0.9, -0.55]),
  'sector-landmark-ice-hull': (c) => sectorLandmark(c, 'poi_nereid_wreck', [-0.45, 0.5, 0.9]),
  'tethys-switchyard': (c) => switchyardYard(c, false),
  'tethys-switchyard-derailed': (c) => switchyardYard(c, true),
  'station-fuel-tank': stationFuelTank(false),
  'station-fuel-tank-wreck': stationFuelTank(true),
  'kelp-focus': kelpFocus,
  'strange-cargo': strangeCargoRow,
  'totem-gravity': totemRead('gravity', false), 'totem-gravity-charged': totemRead('gravity', true),
  'totem-heat': totemRead('heat', false), 'totem-heat-charged': totemRead('heat', true),
  'totem-crucible': crucibleRead(false), 'totem-crucible-charged': crucibleRead(true),
  'rock-focus': (c) => { const [r] = nearestBodies(c.state, ['asteroid'], 1); return { events: [], holdFrames: 12, focus: r ? { x: r.pos.x, z: r.pos.z } : null, rock: r ? { id: r.id, typeId: r.data && r.data.typeId, radius: r.radius } : null }; },
  'rock-stream-warning': rockStreamWarning,
  'rock-stream': rockStreamSurge,
  'maw-feed': (c) => { const sw = c.state.swarm || (c.state.swarm = {}); sw.mawFedAt = (c.state.simTime || 0) - 0.02; return { events: [], holdFrames: 4 }; },
  'cryo-frost': cryoFrost, 'cryo-melt': cryoMelt, 'cryo-heatcore': cryoHeatcore,
  slowtime, tumble, herobeat, shatter, bolts,
  'bolts-rank0': boltsRank0, 'bolts-rank3': boltsRank3, 'bolts-rank12': boltsRank12,
  'godship-rank0': godshipRank0, 'godship-rank6': godshipRank6, 'godship-rank12': godshipRank12,
  'wreck-pileup': wreckPileup,
  'hull-accretion': hullAccretion,
  'totem-radiation': radiationRead(false), 'totem-radiation-charged': radiationRead(true),
  'totem-bell': shieldBellRead(false), 'totem-bell-charged': shieldBellRead(true),
});

/** The three pieces of strange cargo beside the pilot, each doing what it does before and after it is let go. */
function strangeCargoRow({ state, spawn }) {
  const pl = state.entities.get(state.playerId), bodies = [];
  const put = (kind, x, z, data = {}, vel = { x: 0, z: 0 }) => {
    const k = STRANGE_KINDS[kind];
    const e = spawn({ type: 'payload', name: k.name, team: 2, pos: { x: pl.pos.x + x, z: pl.pos.z + z }, vel, radius: k.radius, mass: k.mass,
      hull: 1, hullMax: 1, collides: true, physicsBody: { dynamic: true, radius: k.radius, mass: k.mass }, flags: { invuln: true },
      data: { strangeKind: kind, masslineTetherable: true, packagedPropFile: k.file, packagedPropSlot: 'place', packagedPropRadius: k.radius, ...data } });
    if (e) bodies.push(e.id);
  };
  put('heartstone', -72, -30); put('seed', -36, 38, {}, { x: 14, z: -6 }); put('seed', 30, 44, { strangeRooted: true });
  put('drum', 40, -34); put('drum', 88, 6, { strangeLit: true });
  state.player.strange = { ...state.player.strange, bodies };
  return { events: [], holdFrames: 40, focus: { x: pl.pos.x, z: pl.pos.z } };
}

/** The flown hull's own trick on the frame it lands, from the receipt the simulation publishes for it. */
function shipTrick({ state, spawn }) {
  const pl = state.entities.get(state.playerId);
  const h = Number(pl.rot) || 0, cos = Math.cos(h), sin = Math.sin(h);
  const at = (ahead, side) => ({ x: pl.pos.x + cos * ahead - sin * side, z: pl.pos.z + sin * ahead + cos * side });
  const foe = (ahead, side) => spawn({ ...makeEnemySpawnSpec('reaver_pirate', 1, at(ahead, side)), rot: h + 2.4 });
  const speed = 180, velocity = { x: cos * speed, z: sin * speed };
  const events = {
    ship_kestrel: () => [['tether:latched', { sourceId: pl.id, targetId: foe(0, 110).id, catchDv: 60 }]],
    ship_wasp: () => [['ship:boostStart', { shipId: pl.id, burnDir: h }]],
    ship_hornet: () => [['tether:cut', { targetId: null, launchDv: 70, velocity }]],
    ship_mule: () => [['blade:struck', { shipId: pl.id, targetId: foe(34, 10).id, stopped: false, side: 1, count: 1,
      speed: 300, mass: 40, pos: at(22, 4), tick: state.tick, impactNormal: { x: -cos, z: -sin } }]],
    ship_hawser: () => [40, 76, 112].map((side, i) => ['hull:trick', { shipId: pl.id, trick: 'trawl', targetId: foe(20, side).id,
      ...at(20, side), dx: cos, dz: sin, speed: 130, mass: 20, count: i + 1 }]),
    ship_ironback: () => [['hull:trick', { shipId: pl.id, trick: 'brace', targetId: null, ...at(0, 0), dx: cos, dz: sin, speed, whipTo: 0 }]],
    ship_atlas: () => [['hull:trick', { shipId: pl.id, trick: 'broadside', targetId: foe(-80, 30).id, ...at(0, 0),
      dx: -cos, dz: -sin, speed: 110, charge: 1, count: 1 }]],
    ship_ranger: () => [['hull:trick', { shipId: pl.id, trick: 'mark', fresh: true, targetId: foe(120, 40).id }]],
  }[pl.data.defId]();
  return { events, holdFrames: 4 };
}

/** Apply the named stage to a live run; returns { events, holdFrames, ... }. An unknown name throws, so a typo cannot ship a plain still. */
export function applyStage(name, ctx) {
  const fn = STAGES[name];
  if (!fn) throw new Error(`unknown still stage "${name}"`);
  // A replay stops at its checkpoint still holding the run-start loading pause (scale 0); with the world held the staged burst
  // would never advance a frame. A verb is photographed with the world running, as the player sees it.
  if (ctx.timeEffects && typeof ctx.timeEffects.clear === 'function') ctx.timeEffects.clear('runtime:loading', { easeMs: 0 });
  return fn(ctx);
}

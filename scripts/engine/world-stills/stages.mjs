// Verb stages for world stills (fh2-feel-verbs-verb-stills). A still entry may name a `stage`; the host applies it
// AFTER the replay has been stepped and its digests taken, and BEFORE the renderer attaches. A stage stages the
// moment the verb leaves behind: it writes presentation-facing state (the player's aim record, a victim's tumble
// intent, the pacing request) and spawns display-only bodies. It never writes a position, velocity, hull or rng of
// an existing body, and never touches state.tick/simTime. What the renderer would only learn from the bus (the
// tumble, the hero beat, the crystal burst) comes back as `events`; the host holds them and emits them inside
// capture(), after the settle loop, then steps `holdFrames` present frames and draws once — so the burst is at its
// peak in the photograph, not faded by four seconds of settle.
//
// Pure: no DOM, no three, no imports. The host injects { spawn, timeEffects, consts }.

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

function shatter(ctx) {
  const { state, spawn } = ctx;
  const pl = state.entities.get(state.playerId);
  const [rock] = nearestBodies(state, ['asteroid', 'chunk'], 1);
  // A rock near the player is the subject; with none in reach, spawn a display-only one 60 units ahead.
  let body = rock && pl && dist2(rock, pl) <= 250 * 250 ? rock : null;
  if (!body && pl && typeof spawn === 'function') {
    const heading = Number.isFinite(pl.rot) ? pl.rot : 0;
    body = spawn({
      type: 'asteroid', collides: false, ttl: 2,
      pos: { x: pl.pos.x + Math.cos(heading) * 60, z: pl.pos.z + Math.sin(heading) * 60 },
      vel: { x: 0, z: 0 }, rot: 0, radius: 18, mass: 500, hull: 240, hullMax: 240,
      data: { typeId: 'ast_rock', material: 'crystal' },
    });
  }
  if (!body) return { events: [], holdFrames: 10 };
  // The shatter handler reads the source body and the payload material/radius: force the crystal read
  // (cleavage planes, flash and fracture dust at a size that reads at 1280x720) whatever rock this is.
  return { events: [['asteroid:destroyed', {
    id: body.id, pos: { x: body.pos.x, z: body.pos.z }, material: 'crystal',
    typeId: (body.data && body.data.typeId) || 'crystal', radius: Math.max(14, Number(body.radius) || 14),
  }]], holdFrames: 10, victimId: body.id, focus: { x: body.pos.x, z: body.pos.z } };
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

export const STAGES = Object.freeze({ slowtime, tumble, herobeat, shatter, bolts });

/** Apply the named stage to a live run; returns { events, holdFrames, ... }. An unknown name throws, so a typo cannot ship a plain still. */
export function applyStage(name, ctx) {
  const fn = STAGES[name];
  if (!fn) throw new Error(`unknown still stage "${name}"`);
  // A replay stops at its checkpoint still holding the run-start loading pause (scale 0); with the world held the staged burst
  // would never advance a frame. A verb is photographed with the world running, as the player sees it.
  if (ctx.timeEffects && typeof ctx.timeEffects.clear === 'function') ctx.timeEffects.clear('runtime:loading', { easeMs: 0 });
  return fn(ctx);
}

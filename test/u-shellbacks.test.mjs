import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { combat } from '../src/systems/combat.js';
import { physics } from '../src/core/physics.js';
import { weapons } from '../src/systems/weapons.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { ALIEN_SITES } from '../src/data/alienEcology.js';
import { handleAlienEcologyEvent, materializeAlienEcology, tickAlienEcology } from '../src/systems/alienEcology.js';
import { buildFaunaMesh } from '../src/render/faunaVisuals.js';
import { WEAPONS } from '../src/data/weapons.js';
import { readRecentImpulseProvenance } from '../src/combat/impulseKernel.js';
import { resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { Masks } from '../src/core/entity.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { save } from '../src/save/saveSystem.js';
import { world as worldSystem } from '../src/systems/world.js';

const dt = 1 / 60;
const SITE_CENTRE = { x: ALIEN_SITES.empty_skin.center.x, z: ALIEN_SITES.empty_skin.center.z };
const SITE_RADIUS = ALIEN_SITES.empty_skin.arrivalBands.close;

// One shared harness: a real sim, a real gun, a real native body owner, and the real
// ecology materialize/tick/event functions on the Empty Skin site.
async function makeShellbackWorld({ clearLane = false } = {}) {
  const previousImpulse = COMBAT_FLAGS.weaponImpulseConsequences;
  COMBAT_FLAGS.weaponImpulseConsequences = true; // production runtime profile
  const sim = createSimulation({ seed: 47, systems: [weapons, physics, combat], updateOrder: [] });
  const state = sim.state;
  state.mode = 'flight'; state.simTime = 100;
  const site = ALIEN_SITES.empty_skin;
  state.world.currentSectorId = site.sectorId;
  const player = sim.helpers.spawnEntity({ type: 'ship', isPlayer: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, hull: 100, collides: true, data: {} });
  state.playerId = player.id;
  const native = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: dt });
  sim.helpers.combatPhysics = native;
  sim.registry.get('physics')._sg02 = native;
  const world = { state, bus: sim.bus, helpers: sim.helpers, registry: sim.registry,
    _toGlobal: p => ({ ...p }), _toLocal: p => ({ ...p }), active: { dressing: [], pois: [] } };
  sim.bus.on('combat:damage', p => handleAlienEcologyEvent(world, 'combat:damage', p));
  const consequences = Object.create(collisionConsequences);
  consequences.init(sim.registry.ctx);
  const cleanup = () => { consequences.destroy(); sim.dispose(); COMBAT_FLAGS.weaponImpulseConsequences = previousImpulse; };
  materializeAlienEcology(world, { id: site.sectorId }, world.active, [site]);
  const animal = state.entityList.find(e => e.data?.ecology?.speciesId === 'shellback');
  assert.ok(animal);
  if (clearLane) {
    // One grazer on an empty lane: flight-path assertions must not depend on cast luck.
    for (const e of [...state.entityList]) {
      if (e !== animal && e !== player && e.data?.ecology) sim.helpers.removeEntity(e.id, { immediate: true });
    }
  }
  const api = {
    sim, state, player, native, world, site, animal, cleanup,
    kernel: getCombatKernel(sim.registry.ctx),
    sync() { native.syncFromEntities(state.entityList); },
    step(ticks, { alien = false, contacts = false } = {}) {
      const physical = sim.registry.get('physics');
      for (let i = 0; i < ticks; i++) {
        state.tick++; state.simTime += dt;
        if (alien) tickAlienEcology(world, dt);
        native.step(dt, state.tick);
        if (contacts) physical._emitSg02ContactImpacts(state);
        native.syncFromEntities(state.entityList);
      }
    },
    shoot(target) {
      const gun = WEAPONS.find(w => w.id === 'wpn_railgun_m');
      player.pos.x = target.pos.x - 50; player.pos.z = target.pos.z;
      sim.registry.get('weapons')._spawnProjectile(player, { ...gun, defId: gun.id }, gun, 0, target, false, state);
      const shot = state.entityIndex.projectiles.at(-1);
      shot.prevPos.set(target.pos.x - 35, 0, target.pos.z);
      shot.pos.set(target.pos.x + 1, 0, target.pos.z);
      let hit;
      const off = sim.bus.on('projectile:hit', p => { if (p.targetId === target.id) hit = p; });
      state.spatialHash.rebuild(state.entityList);
      sim.registry.get('physics').sweepProjectiles(dt, state);
      off();
      assert.ok(hit, 'the real weapon bolt hits the shellback');
      return hit;
    },
    velocityOf(e) {
      api.sync();
      return { x: e.vel.x || 0, z: e.vel.z || 0 };
    },
  };
  return api;
}

test('a gun hit curls the grazer at a survivable hull, the ball flies long and credits the shooter, uncurls exact, and can fold again', async () => {
  const ctx = await makeShellbackWorld({ clearLane: true });
  const { sim, state, player, native, world, animal } = ctx;
  try {
    assert.equal(animal.data.ecology.shellbackUntil, undefined);
    // D6: the authored mask admits ships and the rest of the solid world, not only projectiles.
    for (const bit of [Masks.SHIP, Masks.ASTEROID, Masks.STATION, Masks.PROJECTILE]) {
      assert.ok(animal.collisionMask & bit, `shellback mask admits ${bit}`);
    }
    const mesh = buildFaunaMesh(animal);
    assert.ok(mesh && mesh.name === 'SF_Fauna_shellback');
    ctx.sync();
    const spawnSpec = resolvePhysicsBodySpec(animal);
    assert.equal(spawnSpec.mass, 34);
    assert.equal(spawnSpec.inertiaY, 3825);
    ctx.step(4);
    const before = { ...animal.pos };

    // First strike: folds, never below 30% of max hull, same flight hold as a Line throw.
    const hitTick = state.tick;
    ctx.shoot(animal);
    assert.equal(animal.alive, true, `hull after hit: ${animal.hull}`);
    assert.ok(animal.hull >= 0.3 * animal.hullMax, `heavy hit leaves >=30% hull, got ${animal.hull}`);
    assert.ok(animal.data.ecology.shellbackUntil > state.simTime);
    mesh.userData.updateAuthoredMotion(animal);
    assert.equal(mesh.userData.shellbackParts.curled.visible, true);
    ctx.sync();
    assert.ok(native.records.has(animal.id), `native body missing: ${JSON.stringify(animal.physicsBody)}`);
    assert.equal(resolvePhysicsBodySpec(animal).mass, 135, 'the curl is the dense ball');
    assert.equal(readRecentImpulseProvenance(animal, state.tick)?.actorId, player.id);
    // D1: the shooter's credit is held for the whole curl, past the raw 180-tick age-out.
    assert.equal(
      readRecentImpulseProvenance(animal, hitTick + 270)?.actorId, player.id,
      'provenance is still the shooter 4.5 s after the hit');

    // D1+D3 (heavier target): a mass-120 victim far down the lane is hit after >=4.5 s
    // through the real native step + contact path, credits the shooter, and the ball lives.
    ctx.step(3);
    const vel = ctx.velocityOf(animal);
    const speed = Math.hypot(vel.x, vel.z);
    assert.ok(speed > 10, `gun shove speed ${speed}`);
    const dirX = vel.x / speed; const dirZ = vel.z / speed;
    const victim = sim.helpers.spawnEntity({ type: 'ship', team: 1,
      pos: { x: animal.pos.x + dirX * (speed * 4.8 + animal.radius + 8), z: animal.pos.z + dirZ * (speed * 4.8 + animal.radius + 8) },
      vel: { x: 0, z: 0 }, radius: 8, mass: 120, hull: 100, hullMax: 100, collides: true, data: {} });
    let credit = null; let creditTick = null;
    const off = sim.bus.on('combat:damage', p => {
      if (p.targetId === victim.id && credit == null) { credit = p.attackerId; creditTick = state.tick; }
    });
    ctx.sync();
    ctx.step(360, { contacts: true });
    off();
    assert.equal(credit, player.id, 'collision damage follows the gun owner');
    assert.ok(creditTick != null && creditTick - hitTick >= 270,
      `contact landed ${creditTick == null ? 'never' : creditTick - hitTick} ticks after the hit`);
    assert.ok(creditTick - hitTick <= 360, 'contact landed inside the curl');
    assert.equal(animal.alive, true, 'the ball survives hitting the heavier target');
    sim.helpers.removeEntity(victim.id, { immediate: true });
    assert.ok(Math.hypot(animal.pos.x - before.x, animal.pos.z - before.z) > 1);

    // The Line can still rope the ball and pull it (unchanged real route).
    const tether = Object.create(tetherGameplay);
    tether.init(sim.registry.ctx);
    player.pos.x = animal.pos.x - 40; player.pos.z = animal.pos.z;
    Object.assign(state.input, { aimWorld: { x: animal.pos.x, z: animal.pos.z }, aimIntentActive: true,
      autoAim: null, pointerScreen: { x: 0, y: 0, active: true }, moveX: 0, moveZ: 0 });
    for (let i = 0; i < 8; i++) { state.tick++; state.simTime += dt; native.syncFromEntities(state.entityList);
      state.spatialHash.rebuild(state.entityList); tether.update(dt, state); native.step(dt, state.tick); }
    state.input.actions = { tetherFire: true, tetherCut: false, reelDelta: 0 };
    state.tick++; state.simTime += dt; tether.update(dt, state); native.step(dt, state.tick);
    state.input.actions.tetherFire = false;
    for (let i = 0; i < 2; i++) { state.tick++; state.simTime += dt; tether.update(dt, state); native.step(dt, state.tick); }
    assert.equal(state.player.tether.targetId, animal.id);
    native.records.get(animal.id).body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    animal.vel.set(0, 0, 0);
    const roped = { ...animal.pos };
    for (let i = 0; i < 90; i++) {
      state.tick++; state.simTime += dt;
      native.syncFromEntities(state.entityList);
      native.applyImpulse({ entityId: player.id, impulse: { x: -80, y: 0, z: 0 } });
      state.spatialHash.rebuild(state.entityList); tether.update(dt, state);
      native.step(dt, state.tick); ctx.kernel.attachments.updateTelemetryAndBreak();
    }
    assert.ok(Math.hypot(animal.pos.x - roped.x, animal.pos.z - roped.z) > 1, 'the Line pulls the body');

    // Uncurl: latch resets (D3) and the body is restored exactly (D5).
    state.simTime = animal.data.ecology.shellbackUntil + dt;
    tickAlienEcology(world, dt);
    assert.equal(animal.data.ecology.shellbackUntil, 0);
    assert.ok(!animal.data.ecology.shellbackStruck, 'uncurl resets the first-strike latch');
    const restored = resolvePhysicsBodySpec(animal);
    assert.equal(restored.mass, spawnSpec.mass, 'uncurl restores the spawn mass');
    assert.equal(restored.inertiaY, spawnSpec.inertiaY, 'uncurl restores the spawn inertia');

    // D3 again: a second heavy hit folds it again instead of killing it outright.
    const hullBeforeRefold = animal.hull;
    ctx.shoot(animal);
    assert.equal(animal.alive, true, 'the second heavy hit curls it again');
    assert.ok(animal.data.ecology.shellbackUntil > state.simTime);
    assert.ok(animal.hull >= 0.3 * hullBeforeRefold - 1e-9 && animal.hull > 0,
      `re-fold leaves >=30% of the hull it had (${animal.hull} of ${hullBeforeRefold})`);

    // D3 (wall): the re-thrown ball meets a static wall head-on and survives the contact.
    ctx.step(3);
    const vel2 = ctx.velocityOf(animal);
    const speed2 = Math.hypot(vel2.x, vel2.z);
    assert.ok(speed2 > 10, `second shove speed ${speed2}`);
    const wallRadius = 30;
    const wall = sim.helpers.spawnEntity({ type: 'station',
      pos: { x: animal.pos.x + (vel2.x / speed2) * (speed2 * 1.2 + animal.radius + wallRadius),
             z: animal.pos.z + (vel2.z / speed2) * (speed2 * 1.2 + animal.radius + wallRadius) },
      vel: { x: 0, z: 0 }, radius: wallRadius, hull: 100000, hullMax: 100000, collides: true,
      physicsBody: { dynamic: false, material: 'fauna' }, data: {} });
    ctx.sync();
    let contacted = false;
    for (let i = 0; i < 240 && !contacted; i++) {
      ctx.step(1, { contacts: true });
      contacted = Math.hypot(animal.pos.x - wall.pos.x, animal.pos.z - wall.pos.z) <= animal.radius + wallRadius + 0.5;
    }
    assert.ok(contacted, 'the ball reached the wall');
    assert.equal(animal.alive, true, 'the ball survives hitting the wall');
    assert.ok(Number.isFinite(animal.pos.x) && Number.isFinite(animal.vel.x));
    sim.helpers.removeEntity(wall.id, { immediate: true });
    ctx.sync();

    // A further hit while curled is ordinary lethal damage and retires the same body.
    ctx.shoot(animal);
    assert.equal(animal.alive, false, 'a later hit can kill the curled grazer');
    ctx.sync();
    assert.equal(native.records.has(animal.id), false, 'death retires the same body');
  } finally { ctx.cleanup(); }
});

test('the uncurled grazer wanders and turns over 20 s, stays at its site, steers home from outside, and a curled ball never steers', async () => {
  const ctx = await makeShellbackWorld({ clearLane: true });
  const { state, native, animal } = ctx;
  try {
    ctx.step(2);
    const startVel = ctx.velocityOf(animal);
    const heading0 = Math.atan2(startVel.z, startVel.x);
    let maxTurn = 0;
    let maxDist = 0;
    for (let i = 0; i < 1200; i++) {
      ctx.step(1, { alien: true });
      if (i % 60 === 59) {
        const v = ctx.velocityOf(animal);
        let d = Math.atan2(v.z, v.x) - heading0;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        maxTurn = Math.max(maxTurn, Math.abs(d));
        maxDist = Math.max(maxDist, Math.hypot(animal.pos.x - SITE_CENTRE.x, animal.pos.z - SITE_CENTRE.z));
      }
    }
    assert.ok(maxTurn > 0.4, `velocity direction changed over 20 s (max turn ${maxTurn.toFixed(2)} rad)`);
    assert.ok(maxDist <= SITE_RADIUS, `grazer stayed inside the site radius (max ${maxDist.toFixed(0)} of ${SITE_RADIUS})`);
    const endVel = ctx.velocityOf(animal);
    const endSpeed = Math.hypot(endVel.x, endVel.z);
    assert.ok(endSpeed > 3 && endSpeed < 13, `graze speed stays walking pace, got ${endSpeed.toFixed(1)}`);

    // Beyond the site radius it steers back toward the centre.
    animal.pos.set(SITE_CENTRE.x + 900, 0, SITE_CENTRE.z);
    native.records.get(animal.id).body.setTranslation({ x: animal.pos.x, y: 0, z: animal.pos.z }, true);
    ctx.step(90, { alien: true });
    const homeVel = ctx.velocityOf(animal);
    const toCentre = { x: SITE_CENTRE.x - animal.pos.x, z: SITE_CENTRE.z - animal.pos.z };
    const toCentreLen = Math.hypot(toCentre.x, toCentre.z);
    const homeDot = (homeVel.x * toCentre.x + homeVel.z * toCentre.z) / (Math.hypot(homeVel.x, homeVel.z) * toCentreLen);
    assert.ok(homeDot > 0.5, `outside the radius it heads home (dot ${homeDot.toFixed(2)})`);

    // Curled, it is a rigid ball: no steering impulse, no self-motion.
    ctx.shoot(animal);
    assert.ok(animal.data.ecology.shellbackUntil > state.simTime);
    native.records.get(animal.id).body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    animal.vel.set(0, 0, 0);
    ctx.sync();
    const held = { x: animal.pos.x, z: animal.pos.z };
    ctx.step(120, { alien: true });
    assert.ok(Math.hypot(animal.pos.x - held.x, animal.pos.z - held.z) < 0.5, 'curled ball does not steer itself');
    assert.ok(Math.hypot(animal.vel.x || 0, animal.vel.z || 0) < 0.5, 'curled ball stays at rest');
  } finally { ctx.cleanup(); }
});

test('a ball curled against a wall uncurls without NaN or a stuck overlap', async () => {
  const ctx = await makeShellbackWorld({ clearLane: true });
  const { state, sim, native, world, animal } = ctx;
  try {
    ctx.shoot(animal);
    ctx.sync();
    const wallRadius = 30;
    const wall = sim.helpers.spawnEntity({ type: 'station',
      pos: { x: animal.pos.x + animal.radius + wallRadius - 4, z: animal.pos.z },
      vel: { x: 0, z: 0 }, radius: wallRadius, hull: 100000, hullMax: 100000, collides: true,
      physicsBody: { dynamic: false, material: 'fauna' }, data: {} });
    native.records.get(animal.id).body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    animal.vel.set(0, 0, 0);
    ctx.sync();
    state.simTime = animal.data.ecology.shellbackUntil + dt;
    tickAlienEcology(world, dt);
    assert.equal(animal.data.ecology.shellbackUntil, 0, 'the ball uncurled on schedule');
    ctx.step(120);
    assert.ok(Number.isFinite(animal.pos.x) && Number.isFinite(animal.pos.z)
      && Number.isFinite(animal.vel.x) && Number.isFinite(animal.vel.z), 'no NaN after uncurling overlapped');
    const apart = Math.hypot(animal.pos.x - wall.pos.x, animal.pos.z - wall.pos.z);
    assert.ok(apart >= animal.radius + wallRadius - 0.5,
      `the overlap resolved instead of sticking (${apart.toFixed(1)} of ${animal.radius + wallRadius})`);
  } finally { ctx.cleanup(); }
});

test('fauna are not saved: a save taken while curled holds no shellback, and a fresh sector build rematerializes three fresh grazers', async () => {
  const ctx = await makeShellbackWorld();
  const { state, sim, native, animal } = ctx;
  let fresh = null;
  try {
    ctx.shoot(animal);
    assert.ok(animal.data.ecology.shellbackUntil > state.simTime, 'the ball is curled at save time');
    // By design fauna are skipped by the save gate: the curled ball contributes no row at all.
    const snapshot = Object.assign(Object.create(save), { state })._serializeEntities();
    assert.equal(snapshot.persistent.filter(row => row.id === animal.id).length, 0,
      'the curled ball is not in the save');
    assert.equal(snapshot.persistent.filter(row => row.data?.ecology?.speciesId === 'shellback').length, 0,
      'no shellback rows of any kind are saved');
    // And it never died, so the site cast is intact for the rebuild.
    const rec = state.world.alienEcology?.sites?.[ctx.site.siteId];
    assert.ok(!rec?.deadFauna?.[animal.data.ecology.faunaKey], 'the curled grazer is not marked dead');

    // Restore path: a fresh world builds the sector again and rematerializes the site.
    fresh = await makeShellbackWorld();
    const grazers = fresh.state.entityList.filter(e => e.alive && e.data?.ecology?.speciesId === 'shellback');
    assert.equal(grazers.length, 3, 'exactly three fresh shellbacks at the site');
    assert.equal(new Set(grazers.map(e => e.id)).size, 3, 'no duplicate shellback ids');
    for (const g of grazers) {
      assert.ok(!g.data.ecology.shellbackUntil && g.data.ecology.driveState !== 'shellback_curl',
        'each fresh grazer is uncurled');
    }
    fresh.sync();
    const bodies = grazers.filter(g => fresh.native.records.has(g.id));
    assert.equal(bodies.length, 3, 'each fresh grazer has exactly its own live body');
    // Sector departure still retires those bodies (the old world's ball left no orphan here).
    const residency = Object.assign(Object.create(worldSystem), { state: fresh.state, helpers: fresh.sim.helpers });
    residency._despawnEntitiesForSector(fresh.site.sectorId);
    fresh.sync();
    for (const g of grazers) assert.equal(fresh.native.records.has(g.id), false, 'sector departure retires the body');
  } finally {
    if (fresh) fresh.cleanup();
    ctx.cleanup();
    void sim; void native;
  }
});

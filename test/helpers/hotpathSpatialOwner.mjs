import assert from 'node:assert/strict';
import { deserialize, serialize } from 'node:v8';
import { createHotpathTrace, installHotpathReference } from './hotpathReference.mjs';

if (process.env.SF_HOTPATH_ARM === 'reference') {
  installHotpathReference(JSON.parse(process.env.SF_HOTPATH_REFERENCE));
}
const [coreModule, physicsModule, stateModule, busModule, entityModule, spatialModule,
  effectsModule, dressingModule, fieldModule] = await Promise.all([
  import('../../src/core/coreSystem.js'), import('../../src/core/physics.js'),
  import('../../src/core/gameState.js'), import('../../src/core/eventBus.js'),
  import('../../src/core/entity.js'), import('../../src/core/spatialHash.js'),
  import('../../src/combat/physicalEffects.js'), import('../../src/world/dressingTable.js'),
  import('../../src/world/asteroidField.js'),
]);
const backend = process.argv[2];
assert.ok(backend === 'custom' || backend === 'rapier-dynamic');
const dt = 1 / 60;
const ticks = Number(process.env.SF_HOTPATH_TICKS);
const trace = createHotpathTrace(process.env.SF_HOTPATH_TRACE);
const state = stateModule.createGameState(86420);
state.mode = 'flight';
state.settings.gameplay.physicsBackend = backend;
const bus = busModule.createBus();
const helpers = {};
const core = Object.create(coreModule.core);
const physics = Object.create(physicsModule.physics);
const context = { state, bus, helpers };
core.init(context);
physics.init(context);
const { Masks } = entityModule;
const events = [];
const coverage = { hits: 0, pickups: 0, lateHits: 0, lateMemberships: 0 };
const lateTargets = new Map();
const lateShots = new Map();

function spawn(type, x, z, extra = {}) {
  return helpers.spawnEntity({ type, alive: true, collides: true,
    pos: { x, z }, vel: { x: 0, z: 0 }, radius: 6, mass: 40,
    hull: 1000, hullMax: 1000, shield: 0, team: 2, ttl: Infinity,
    physicsBody: { dynamic: type !== 'station', shape: 'ball', useMeasuredSkin: false },
    data: {}, ...extra });
}
const player = spawn('ship', 0, 0, { team: 0, isPlayer: true, radius: 8,
  physicsBody: { dynamic: true, shape: 'ball', radius: 8, mass: 40, useMeasuredSkin: false } });
state.playerId = player.id;
const movers = [];
for (let i = 0; i < 18; i++) {
  movers.push(spawn(i % 3 === 0 ? 'asteroid' : 'ship',
    (i % 6) * 44 - 120, Math.trunc(i / 6) * 75 - 120, {
      radius: 4 + i % 7, vel: { x: (i % 3) - 1, z: (i % 5) - 2 },
    }));
}
spawn('station', 180, 0, { radius: 18 });
spawn('station', 180, 0, { radius: 18 });
spawn('asteroid', 22000, 0, { radius: 30, physicsBody: { dynamic: false, shape: 'ball', useMeasuredSkin: false } });
const dressing = dressingModule.insertDressingRow(state, {
  type: 'fx', pos: { x: 240, z: 240 }, radius: 16, collides: true,
  physicsBody: { dynamic: false, shape: 'ball', radius: 16, useMeasuredSkin: false },
});
fieldModule.insertAsteroidFieldRock(state, {
  pos: { x: 360, z: 300 }, radius: 12, mass: 300, hull: 1000,
  data: { oreHP: 1000, oreHPMax: 1000 },
});

function projectile(x, z, vx, vz, ttl = 2) {
  return spawn('projectile', x, z, { radius: 1, mass: 1, ownerId: player.id, team: 0,
    vel: { x: vx, z: vz }, collisionMask: Masks.SHIP | Masks.ASTEROID | Masks.STATION,
    ttl, physicsBody: { dynamic: true, shape: 'ball', radius: 1, mass: 1, useMeasuredSkin: false },
    data: { damage: 1, weaponId: 'hotpath-probe', range: 4000 } });
}
for (const event of ['physics:impact', 'projectile:hit', 'projectile:nearMiss', 'pickup:collected', 'dock:inRange']) {
  bus.on(event, payload => {
    events.push([event, deserialize(serialize(payload))]);
    if (event === 'projectile:hit') {
      coverage.hits++;
      const late = lateShots.get(payload.projectileId);
      if (late && state.entities.get(payload.projectileId) === late.shot) {
        assert.equal(payload.targetId, late.targetId);
        coverage.lateHits++;
      }
      lateShots.delete(payload.projectileId);
    }
  });
}
bus.on('pickup:collected', () => {
  coverage.pickups++;
  const x = 600 + (coverage.pickups % 3) * 180;
  const z = -500;
  const target = spawn('asteroid', x, z, { radius: 7, ttl: 0.8 });
  const shot = projectile(x + 40, z, 0, 0, 0.7);
  shot.prevPos.x = x - 40;
  shot.prevPos.z = z;
  lateShots.set(shot.id, { shot, targetId: target.id });
  lateTargets.set(target.id, state.tick);
});

function ids(entities) { return entities.map(entity => [entity.id, entity.occupantGeneration || 0]); }
function queryViews() {
  const out = {
    main: ids(state.spatialHash.queryRadius(0, 0, 3000, [])),
    sweep: physics._projectileBroadphase
      ? ids(physics._projectileBroadphase.queryRadius(0, 0, 3000, [])) : [],
    field: ids(effectsModule.queryPhysicalBodies(state, { x: 0, z: 0 }, 180, helpers, [])),
    compact: ids(effectsModule.queryPhysicalBodies(state, { x: 360, z: 300 }, 90, helpers, [])),
  };
  return out;
}
function ownedEntity(entity) {
  return {
    id: entity.id, life: entity.occupantGeneration, type: entity.type,
    alive: entity.alive, collides: entity.collides, radius: entity.radius,
    pos: { x: entity.pos.x, y: entity.pos.y, z: entity.pos.z },
    prevPos: { x: entity.prevPos.x, y: entity.prevPos.y, z: entity.prevPos.z },
    vel: { x: entity.vel.x, y: entity.vel.y, z: entity.vel.z },
    rot: entity.rot, angVel: entity.angVel, ttl: entity.ttl, physicsBody: entity.physicsBody,
    physicsCommands: entity.physicsCommands, physicsSleeping: entity.physicsSleeping,
    hull: entity.hull, shield: entity.shield, data: entity.data,
  };
}
function memberView(hash) {
  if (!hash) return null;
  const members = map => [...map.values()].map(rec => ({
    id: rec.entity.id, life: rec.entity.occupantGeneration, x0: rec.x0, x1: rec.x1,
    z0: rec.z0, z1: rec.z1, r: rec.r, lastX: rec.lastX, lastZ: rec.lastZ, lastR: rec.lastR,
    stamp: rec.stamp,
  }));
  return { dynamics: members(hash._dynamicMembers), statics: members(hash._staticMembers),
    diagnostics: { ...hash.diagnostics } };
}
try {
  if (backend === 'rapier-dynamic') assert.equal(await physics.prepareBackend(state), true);
  for (let ordinal = 1; ordinal <= ticks; ordinal++) {
    events.length = 0;
    core.preStep(dt, state);
    if (ordinal % 60 === 1) projectile(-280, 0, 420, 0);
    if (ordinal % 90 === 1) projectile(150, 240, 300, 0);
    if (ordinal % 150 === 1) spawn('pickup', player.pos.x, player.pos.z, {
      radius: 2, team: 0, ttl: 1, data: { kind: 'ore', amount: 1, playerCollectOnly: true },
      physicsBody: false,
    });
    if (ordinal % 97 === 0) movers[0].radius += 1 / 8192;
    if (ordinal % 173 === 0) {
      const mover = movers[1];
      mover.pos.x += 130; mover.prevPos.x = mover.pos.x;
    }
    if (ordinal % 191 === 0) {
      dressing.pos.z += 64;
      dressingModule.markDressingRowPoseDirty(state, dressing.id);
    }
    if (ordinal % 600 === 0) state.spatialHash = new spatialModule.SpatialHash(64);
    const before = queryViews();
    physics.update(dt, state);
    const after = queryViews();
    for (const [id, tick] of lateTargets) {
      if (tick !== state.tick || backend !== 'rapier-dynamic') continue;
      assert.equal(after.main.some(row => row[0] === id), false,
        'main publication must retain its earlier membership');
      assert.equal(after.sweep.some(row => row[0] === id), true,
        'projectile publication must include the collider born during pickup collection');
      coverage.lateMemberships++;
    }
    const diagnostics = {};
    for (const key of Object.keys(physics._diag)) if (key !== 'tickMs') diagnostics[key] = physics._diag[key];
    trace.write({ ordinal, tick: state.tick, simTime: state.simTime, before, after,
      entities: state.entityList.map(ownedEntity), events, coverage: { ...coverage },
      main: memberView(state.spatialHash), sweep: memberView(physics._projectileBroadphase), diagnostics,
      native: physics._sg02 ? physics._sg02.quantizedSnapshot({ liveOnly: true }) : null,
      compact: state.world.asteroidField.rocks.map(row => ({ id: row.id, alive: row.alive,
        liveEntityId: row.liveEntityId, pos: { ...row.pos }, vel: { ...row.vel } })),
    });
    core.lifetimeSweep(dt, state);
  }
  assert.ok(coverage.hits > 10, 'the fixture must exercise actual projectile hits');
  assert.ok(coverage.pickups > 10, 'the fixture must exercise pickup-triggered membership changes');
  if (backend === 'rapier-dynamic') {
    assert.ok(coverage.lateHits > 10, 'new colliders must receive same-tick hits');
    assert.ok(coverage.lateMemberships > 10, 'the two publication phases must differ');
  }
} finally {
  trace.close();
  physics._sg02?.dispose();
  physics.destroy();
  core.destroy();
  bus.clear();
}

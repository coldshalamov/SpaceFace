import assert from 'node:assert/strict';
import test from 'node:test';
import { makeEntity } from '../src/core/entity.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { consumePhysicsCommand, writePhysicsControl } from '../src/core/physicsAuthority.js';
import { createRunState } from '../src/core/runState.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { SWARM_ARCADE_SEEDS } from '../src/data/swarmLadder.js';
import { spaceDebrisPocketAt } from '../src/data/swarmSpaceLevels.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { lagrangeSheltered, lagrangeShoveAt, lagrangeStarFlee, LAGRANGE_STAR } from '../src/systems/lagrangeCrucible.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { SWARM_DEBRIS_TAG, swarmArena } from '../src/systems/swarmArena.js';
import { clearanceFootprint, findSpaceGateArrival } from '../src/systems/swarmSafety.js';
import { activeSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';

const ARENA = 'lagrange_crucible';
const DT = 1 / 60;

function openLagrange(t) {
  const seed = SWARM_ARCADE_SEEDS[ARENA];
  const state = createGameState(seed);
  state.mode = 'flight';
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  Object.assign(run, { arenaId: ARENA, wave: 1, phase: 'active' });
  state.run = run;
  const bus = createBus();
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity({ ...spec, id: spec.id ?? state.nextEntityId++ });
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
    removeEntity(id) { state.entities.get(id).alive = false; },
  };
  const room = Object.create(survivalArena);
  const terrain = Object.create(swarmArena);
  const ctx = { state, bus, helpers };
  room.init(ctx);
  terrain.init(ctx);
  t.after(() => { terrain.destroy(); room.destroy(); });
  const pilot = helpers.spawnEntity(makeShipEntitySpec('ship_kestrel', { isPlayer: true, pos: { x: 980, z: -410 } }));
  state.playerId = pilot.id;
  bus.emit('run:wavePlanned', { wave: run.wave, plan: planWave({ seed, arenaId: ARENA, wave: run.wave }), tick: state.tick });
  return { state, bus, helpers, pilot, room, terrain, level: activeSwarmSpaceLevel(state) };
}

test('the Swarm opener stocks six bodies in reach and only refills an empty launch pocket after the pilot leaves', (t) => {
  const { state, helpers, pilot, room, terrain, level } = openLagrange(t);
  const pocket = level.debrisPockets.find(p => p.id === 'crucible-cove-start');
  const loose = () => state.entityList.filter(e => e.alive && e.data?.[SWARM_DEBRIS_TAG]);
  const contents = () => loose().filter(e => spaceDebrisPocketAt(level, e.pos.x, e.pos.z, clearanceFootprint(e)) === pocket);
  function topUp() {
    state.simTime += 2;
    state.tick += 120;
    terrain.update(DT, state);
  }

  const firstStock = contents();
  const wasp = makeEnemySpawnSpec('wasp_swarmer', 1, pilot.pos);
  for (const gate of level.gates) {
    const seat = findSpaceGateArrival(state, level, clearanceFootprint(wasp), { gate: gate.gate });
    assert.equal(seat?.gateId, gate.id, `${gate.id} can take a Wasp through its own runway`);
  }
  assert.equal(firstStock.length, 6);
  assert.equal(loose().length, 14);
  assert.equal(firstStock.filter(e => e.type === 'wreck').length, 2);
  assert.equal(firstStock.filter(e => e.type === 'asteroid').length, 4);
  for (const body of firstStock) {
    assert.ok(Math.hypot(body.pos.x - pilot.pos.x, body.pos.z - pilot.pos.z) <= 350);
    assert.equal(Math.hypot(body.vel.x, body.vel.z), 0, 'loose mass waits until touched');
  }
  const rocks = firstStock.filter(e => e.type === 'asteroid');
  assert.ok(firstStock.filter(e => e.type === 'wreck').every(wreck => rocks.every(rock => wreck.mass > rock.mass)));

  pilot.pos.x = pocket.x + 601;
  pilot.pos.z = pocket.z;
  for (const body of firstStock.slice(1)) helpers.removeEntity(body.id);
  topUp();
  assert.deepEqual(contents().map(e => e.id), [firstStock[0].id], 'a partial pocket does not trickle in new rocks');
  helpers.removeEntity(firstStock[0].id);
  pilot.pos.x = pocket.x + 600;
  topUp();
  assert.equal(contents().length, 0, 'the empty pocket stays empty while the pilot is within 600 WU');
  pilot.pos.x = pocket.x + 601;
  topUp();
  assert.equal(contents().length, 6);
  assert.equal(loose().length, 14, 'the coves cannot spend the launch pocket’s reserved supply');

  const displaced = contents();
  for (const [i, body] of displaced.entries()) {
    body.pos.x = pocket.x - 350 - i * 50;
    body.pos.z = pocket.z;
  }
  helpers.removeEntity(displaced[0].id);
  topUp();
  assert.equal(contents().length, 0, 'one free room slot cannot start a partial batch');
  for (const body of displaced.slice(1)) helpers.removeEntity(body.id);
  topUp();
  assert.equal(contents().length, 6, 'the launch pocket refills when all six room slots free up');
  assert.equal(loose().length, 14);

  pilot.pos.x = level.at.x + 2115;
  pilot.pos.z = level.at.z + 134;
  room.update(DT, state);
  const command = consumePhysicsCommand(pilot);
  assert.ok(!command?.impulses?.some(impulse => impulse.kind === 'space_boundary_restore'),
    'there is no turn-back force before the exposed armor face');
});

const FREE_FLIGHT = { mode: 'tumbling', force: { x: 0, y: 0, z: 0 }, torque: { x: 0, y: 0, z: 0 }, source: 'hitstun_free' };
const HULLS = {
  Hitch: (pos, rot) => makeShipEntitySpec('ship_kestrel', { isPlayer: true, pos, rot }),
  Wasp: (pos, rot) => ({ ...makeEnemySpawnSpec('wasp_swarmer', 1, pos), rot }),
};

test('both jaw mouths take the star blast and both shoulders lead to shelter behind real steel', async t => {
  const { state, helpers, room, pilot, level } = openLagrange(t);
  const core = level.vortex;
  const steel = state.entityList.filter(e => e.data?.spaceSetpieceId);
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  const scout = helpers.spawnEntity(HULLS.Wasp(level.start, 0));
  owner.syncFromEntities([...steel, pilot, scout]);
  const still = { x: 0, y: 0, z: 0 };
  function blockers(a, b, actor = pilot) {
    const step = { x: b.x - a.x, y: 0, z: b.z - a.z };
    const hits = new Set();
    for (const h of owner.records.get(actor.id).colliders) {
      const pos = h.translation();
      pos.x += a.x - actor.pos.x;
      pos.z += a.z - actor.pos.z;
      for (const e of steel) {
        if (owner.records.get(e.id).colliders.some(c =>
          c.castShape(still, h.shape, pos, h.rotation(), step, 0, 1, true))) hits.add(e.data.roomToyId);
      }
    }
    return [...hits];
  }
  state.run.telemetry.star = { mass: LAGRANGE_STAR.full, swellAt: state.simTime };
  const samples = [];
  for (const sign of [-1, 1]) {
    const at = (x, z) => ({ x: core.x + x, z: core.z + sign * z });
    const mouth = at(0, 700), shelter = at(0, 1010);
    assert.deepEqual(blockers(mouth, shelter), [sign < 0 ? 'jaw-north-hull' : 'jaw-south-hull']);
    for (const side of [-1, 1]) {
      const path = [mouth, at(0, 515), at(side * 255, 515), at(side * 255, 1010), shelter];
      for (let i = 1; i < path.length; i++) assert.deepEqual(blockers(path[i - 1], path[i]), [],
        `clear way around the tip, jaw ${sign}, side ${side}, segment ${i}`);
      // An enemy that reads the swell gets there too. It must steer out of
      // the mouth before rounding the tip, then stop short of the rim.
      let from = at(side * 12, 700);
      for (let i = 0; i < 4 && !lagrangeSheltered(core, from, level.solids); i++) {
        const to = {};
        assert.ok(lagrangeStarFlee(state, level, from.x, from.z, to));
        assert.deepEqual(blockers(from, to, scout), []);
        from = to;
      }
      assert.ok(lagrangeSheltered(core, from, level.solids), 'the Wasp can reach cover');
    }
    for (const [pos, covered] of [[mouth, false], [shelter, true]]) {
      assert.equal(lagrangeSheltered(core, pos, level.solids), covered);
      samples.push({ body: helpers.spawnEntity(HULLS.Wasp(pos, 0)), covered });
    }
  }
  // Feed the last piece to a brim-full star and let its front pass both pairs.
  state.run.telemetry.star = { mass: LAGRANGE_STAR.brim, swellAt: null };
  const star = room._lagrangeStar();
  star.hullTaken(state, { pos: core, mass: 10 }, true);
  state.simTime += LAGRANGE_STAR.swellS;
  star.tick(state, level, LAGRANGE_STAR.reach / LAGRANGE_STAR.frontSpeed);
  const pushes = samples.map(({ body }) => {
    const impulse = consumePhysicsCommand(body).impulses[0];
    const distance = Math.hypot(body.pos.x - core.x, body.pos.z - core.z);
    return Math.hypot(impulse.x, impulse.z) / lagrangeShoveAt(distance);
  });
  for (const [i, sample] of samples.entries()) {
    const ratio = pushes[i] / pushes[0];
    assert.ok(Math.abs(ratio - (sample.covered ? 0.15 : 1)) < 1e-5);
  }
});

async function rimFlight(t) {
  const fixture = openLagrange(t);
  const { state, helpers, room, pilot } = fixture;
  const rim = state.entityList.filter(e => e.data?.roomToyId?.startsWith('crucible-rim-'));
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  owner.syncFromEntities(rim);

  function fly(name, point, outward, { start = -280, speed = 800, gate = false } = {}) {
    const hull = helpers.spawnEntity({
      ...HULLS[name]({ x: point.x + outward.x * start, z: point.z + outward.z * start },
        Math.atan2(outward.z, outward.x)),
      vel: { x: outward.x * speed, z: outward.z * speed },
    });
    if (name === 'Hitch') state.playerId = hull.id;
    owner.syncFromEntities([...rim, hull]);
    const { body } = owner.records.get(hull.id);
    const along = ({ x, z }) => x * outward.x + z * outward.z;
    const distance = () => along({ x: hull.pos.x - point.x, z: hull.pos.z - point.z });
    assert.ok(Math.abs(along(body.linvel()) - speed) < 0.01, `${name} enters at ${speed} WU/s`);
    let furthest = start;
    let rebounded = false;
    for (let step = 0; step < 65; step++) {
      state.tick++;
      state.simTime += DT;
      if (gate) room.update(DT, state);
      writePhysicsControl(hull, FREE_FLIGHT);
      owner.step(DT, state.tick);
      furthest = Math.max(furthest, distance());
      if (along(body.linvel()) < -1) rebounded = true;
    }
    const final = distance();
    helpers.removeEntity(hull.id);
    state.playerId = pilot.id;
    return { furthest, final, rebounded };
  }
  return { ...fixture, owner, rim, fly };
}

test('the native Hitch and Wasp stay inside every physical seam at 800 WU/s', async (t) => {
  const { owner, rim, fly } = await rimFlight(t);
  const plate = rim[0];
  const face = fly('Wasp', plate.pos, { x: Math.cos(plate.rot), z: Math.sin(plate.rot) });
  assert.ok(face.furthest > 35 && face.furthest < 90 && face.rebounded, 'the exposed plate face rebounds a Wasp');
  const slot = plate => Number(plate.data.roomToyId.split('-')[2]);
  let seams = 0;
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i];
    const b = rim[(i + 1) % rim.length];
    if ((slot(b) - slot(a) + 22) % 22 !== 1) continue; // Jump-Ring mouths are tested below.
    seams++;
    const label = `seam ${slot(a)}–${slot(b)}`;
    let closest;
    for (const ca of owner.records.get(a.id).colliders) {
      for (const cb of owner.records.get(b.id).colliders) {
        const contact = ca.contactShape(cb.shape, cb.translation(), cb.rotation(), 220);
        if (contact && (!closest || contact.distance < closest.distance)) closest = contact;
      }
    }
    assert.ok(closest && closest.distance <= 0, `${label} must overlap (${closest?.distance} WU gap)`);
    const point = { x: (closest.point1.x + closest.point2.x) / 2, z: (closest.point1.z + closest.point2.z) / 2 };
    const dx = b.pos.x - a.pos.x;
    const dz = b.pos.z - a.pos.z;
    const length = Math.hypot(dx, dz);
    const outward = { x: dz / length, z: -dx / length };
    for (const name of Object.keys(HULLS)) {
      const { furthest, final } = fly(name, point, outward);
      assert.ok(furthest <= 2 && final < 0, `${name} escaped through ${label} (${furthest} WU past the join)`);
    }
  }
  assert.equal(seams, 14);
});

test('every Jump-Ring turns the native Hitch and Wasp back at 800 WU/s and admits an inbound Wasp', async (t) => {
  const { bus, level, fly } = await rimFlight(t);
  const alerts = [];
  bus.on('alert', alert => { if (alert.key === 'space-boundary') alerts.push(alert); });
  for (const gate of level.gates) {
    const length = Math.hypot(gate.dir.x, gate.dir.z);
    const outward = { x: -gate.dir.x / length, z: -gate.dir.z / length };
    for (const name of Object.keys(HULLS)) {
      const { furthest, final, rebounded } = fly(name, gate.pos, outward, { gate: true });
      assert.ok(furthest <= 1 && final < -60 && rebounded,
        `${name} escaped ${gate.id} (${furthest} WU past the line, ended at ${final} WU)`);
    }
    const recovery = fly('Wasp', gate.pos, outward, { gate: true, start: 40 });
    assert.ok(recovery.furthest <= 41 && recovery.final < 0, `${gate.id} restores a Wasp already past the line`);
    const { final } = fly('Wasp', gate.pos, outward, { gate: true, start: 80, speed: -800 });
    assert.ok(final < -260, `${gate.id} must keep its inbound runway clear`);
  }
  assert.equal(alerts.filter(alert => alert.sev === 'warn').length, level.gates.length);
  assert.equal(alerts.filter(alert => alert.action === 'clear').length, level.gates.length);
});

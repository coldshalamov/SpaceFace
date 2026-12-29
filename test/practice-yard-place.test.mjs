// The Helios Practice Yard: a charted, bounded place beside the starter seam where
// a new pilot can latch, swing and throw free stones and crates into a crusher that
// cannot hurt them. Driven through the real practiceYard system tick with the real
// spawn/remove helpers' shapes — the yard spawns, throwables respawn, and nothing
// the yard spawns carries anything the cargo collector could take.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { surfaceContactFromBodies } from '../src/core/surfaceContact.js';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { createLineage } from '../src/combat/attackLineage.js';
import { resolveLiveAttackHit } from '../src/combat/attackHit.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import {
  HELIOS_PRACTICE_YARD as YARD,
  practiceYardMouthCenter,
} from '../src/data/heliosPracticeYard.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { SECTORS } from '../src/data/sectors.js';
import { RANGE_RAIL_ROWS, HELIOS_PRACTICE_YARD } from '../src/ui/screens/range.js';
import { createPracticeYard } from '../src/systems/practiceYard.js';

function fixture({ sector = YARD.sectorId, runKind = 'adventure', playerPos = null } = {}) {
  const bus = createBus();
  const popups = [];
  const cues = [];
  bus.on('comms:popup', (p) => popups.push(p));
  bus.on('audio:cue', (p) => cues.push(p));
  const player = {
    id: 7, occupantGeneration: 1, alive: true, isPlayer: true, type: 'ship',
    pos: { ...(playerPos || { x: YARD.center.x - 550, z: YARD.center.z }) },
    vel: { x: 0, z: 0 }, radius: 14,
  };
  const state = {
    mode: 'flight',
    run: { kind: runKind },
    world: {
      currentSectorId: sector,
      activeSector: { dressing: [] },
      sectors: { [YARD.sectorId]: { id: YARD.sectorId } },
    },
    simTime: 100, tick: 6000,
    playerId: player.id,
    player: { tether: null },
    entityList: [player],
    entities: new Map([[player.id, player]]),
  };
  let nextId = 900;
  const helpers = {
    spawnEntity(spec) {
      const e = {
        ...spec,
        id: nextId, occupantGeneration: nextId + 5000, alive: true,
        pos: { ...spec.pos }, vel: { ...(spec.vel || { x: 0, z: 0 }) },
        data: { ...(spec.data || {}) },
      };
      nextId += 1;
      state.entityList.push(e);
      state.entities.set(e.id, e);
      return e;
    },
    removeEntity(id) {
      const e = state.entities.get(id);
      if (e) { e.alive = false; state.entities.delete(id); }
    },
  };
  const propCalls = [];
  const registry = {
    get(name) {
      if (name !== 'world') return null;
      return {
        _spawnPlaceProp(active, sectorRow, placeId, pos, opts) {
          propCalls.push({ placeId, pos: { ...pos }, opts: { ...opts } });
          const e = helpers.spawnEntity({
            type: 'fx', pos, radius: opts.radius || 18, collides: true,
            data: { placeId, name: opts.name },
          });
          active.dressing.push({ id: e.id });
          return e;
        },
      };
    },
  };
  const sys = createPracticeYard();
  sys.init({ state, bus, helpers, registry });
  const tick = (advanceS = 0) => {
    state.simTime += advanceS;
    state.tick = Math.round(state.simTime * 60);
    sys.update(1 / 60, state);
  };
  const bodies = () => state.entityList.filter((e) => e.alive && e.data?.practiceYard === true);
  const bodyOf = (slot) => bodies().find((e) => e.data.practiceYardSlot === slot) || null;
  const popupsFrom = (sender) => popups.filter((p) => p.sender === sender);
  return { state, bus, sys, player, bodies, bodyOf, tick, popups, cues, propCalls, popupsFrom };
}

test('every lap and fitting lane clears the pilot, crusher intake, rack and other drones', () => {
  const mouth = practiceYardMouthCenter();
  const obstacles = [
    { x: 0, z: 0, radius: 14 },
    { x: mouth.x - YARD.center.x, z: mouth.z - YARD.center.z, radius: YARD.crusher.mouthRadius },
    { ...YARD.board.offset, radius: 18 },
    ...YARD.throwables.map(slot => ({ ...slot.offset, radius: slot.radius })),
  ];
  function checkLayout(name, points, radius) {
    for (const [i, { x, z }] of points.entries()) {
      assert.ok(Math.hypot(x, z) + radius < YARD.radius, name);
      for (const other of obstacles) {
        assert.ok(Math.hypot(other.x - x, other.z - z) > radius + other.radius, name);
      }
      for (const other of points.slice(0, i)) {
        assert.ok(Math.hypot(other.x - x, other.z - z) > radius * 2, name);
      }
    }
  }
  // Bounded corrective thrust allows the faster targets to run wide.
  checkLayout('courses', YARD.drills.map(d => d.offset), YARD.orbitRadius + YARD.droneRadius + 12);
  for (const [name, trial] of Object.entries(YARD.trials)) {
    checkLayout(name, trial.offsets.map(([x, z]) => ({ x, z })), YARD.droneRadius);
  }
});

test('the three bank lanes reflect a fitted bolt at the drone behind the pilot', () => {
  const f = fixture({ playerPos: YARD.center });
  f.bus.emit('dock:undocked', { committed: true, practiceTrial: 'bank' });
  f.tick();
  const drones = f.state.entityList.filter(e => e.data?.practiceYardTarget);
  assert.equal(drones.length, 3);
  const weapon = WEAPON_BY_ID.get('wpn_pulse_laser_s');
  const { spec } = compileAttackSpec({ weaponId: weapon.id, modifiers: [['mod_bank_shot', 1]] });
  for (const [i, slot] of ['rock_a', 'rock_b', 'rock_c'].entries()) {
    const rock = f.bodyOf(slot);
    const drone = drones[i];
    const x = rock.pos.x + rock.physicsBody.radius;
    const gap = drone.pos.x - x;
    assert.ok(gap / 2 > f.player.radius + drone.radius);
    assert.ok(gap * 1.5 < Math.min(weapon.range, WEAPON_BY_ID.get('unique_mirrorjaw_pulse').range));
    const projectile = { id: i + 1, vel: { x: -weapon.projSpeed, z: 0 }, pos: { x, z: rock.pos.z } };
    const receipt = surfaceContactFromBodies(projectile, rock, { normal: { x: 1, z: 0 } }, f.state.tick);
    const runtime = createLineage({ spec, createdTick: f.state.tick - 1, sourceEntityId: f.player.id });
    const hit = resolveLiveAttackHit({ spec, runtime, projectile, target: rock, tick: f.state.tick, payload: { receipt } });
    assert.equal(hit.consume, false, hit.reason);
    assert.equal(runtime.remaining.bounces, 0);
    assert.ok(projectile.vel.x > 0);
    assert.ok(Math.abs(projectile.pos.z + gap * projectile.vel.z / projectile.vel.x - drone.pos.z) < drone.radius);
  }
  assert.equal(f.bodyOf('crate_a').data.surfaceMaterial, undefined);
});

test('saved practice stones regain the bank surface without replacing the moved stone', () => {
  const f = fixture();
  f.tick();
  const rock = f.bodyOf('rock_b');
  f.bus.emit('save:restoring');
  delete rock.data.surfaceMaterial;
  rock.alive = true;
  rock.pos.x += 50;
  f.state.entities.set(rock.id, rock);
  f.bus.emit('save:loaded');
  f.tick();
  assert.equal(f.bodyOf('rock_b'), rock);
  assert.equal(rock.data.surfaceMaterial, 'bank_stone');
  assert.equal(f.bodies().length, YARD.throwables.length);
});

test('the yard materializes charted beside Helios with free throwables, a crusher, and one hail', () => {
  const f = fixture();
  f.tick();
  f.tick();

  // Charted on the ordinary routes: zone disc + POI with the anchor position merged in.
  const zone = zonesForSector(YARD.sectorId).find((z) => z.id === YARD.zoneId);
  assert.ok(zone, 'practice yard zone is charted');
  assert.deepEqual(zone.center, { ...YARD.centerLocal });
  const sector = Object.values(SECTORS).find((s) => s.id === YARD.sectorId);
  const poi = sector.pois.find((p) => p.id === YARD.poiId);
  assert.ok(poi, 'practice yard POI exists');
  assert.deepEqual(poi.pos, { ...YARD.centerLocal });

  // The rack: every authored throwable live, at its slot home, carrying nothing sellable.
  assert.equal(f.bodies().length, YARD.throwables.length);
  for (const def of YARD.throwables) {
    const body = f.bodyOf(def.slot);
    assert.ok(body, `${def.slot} spawned`);
    assert.equal(body.data.practiceYard, true);
    assert.equal(body.data.masslineTetherable, true);
    assert.deepEqual(body.pos, { x: YARD.center.x + def.offset.x, z: YARD.center.z + def.offset.z });
    // Nothing enters cargo: no commodity, no salvage pool, zero yield.
    assert.equal(body.data.commodityId, undefined, `${def.slot} carries no commodity`);
    assert.equal(body.data.salvagePool, undefined, `${def.slot} carries no salvage pool`);
    if (def.kind === 'rock') {
      assert.equal(body.type, 'asteroid');
      assert.equal(body.data.yieldU, 0, 'practice stones yield nothing to mine');
    } else {
      assert.equal(body.type, 'payload');
      assert.equal(body.data.amount, undefined, 'practice crates are empty');
      assert.equal(body.data.physicalCustodyOnly, true);
    }
  }

  // The crusher is a real world prop, placed once per visit.
  assert.equal(f.propCalls.length, 2, 'crusher and records board are placed');
  assert.equal(f.propCalls[0].placeId, YARD.crusher.placeId);
  assert.deepEqual(f.propCalls[0].pos, { ...YARD.crusher.pos });
  assert.ok(f.sys.diagnostics().crusherPropId != null);

  // One Helios hail points the way; flying into the yard earns the arrival line once.
  assert.equal(f.popupsFrom(YARD.hail.sender).length, 1, 'hail spoken once');
  assert.match(f.popupsFrom(YARD.hail.sender)[0].text, /south-east of the starter seam/);
  f.player.pos = { x: YARD.center.x, z: YARD.center.z };
  f.tick();
  f.tick();
  assert.equal(f.popupsFrom(YARD.name).length, 1, 'arrival line spoken once');

  // The Range folds in: its throw rung names the yard, and the screen re-exports the placing data.
  const tractor = RANGE_RAIL_ROWS.find((row) => row.id === 'tractor_throw');
  assert.match(tractor.instruction, /Practice Yard/);
  assert.equal(HELIOS_PRACTICE_YARD, YARD);
});

test('a new pilot at the Helios opening seat hears the hail once, before the yard materializes', () => {
  // The real Adventure opening seat, read from the sector data the new-game boot uses.
  const helios = Object.values(SECTORS).find((s) => s.id === YARD.sectorId);
  assert.ok(helios.openingSeat, 'Helios has an authored departure point');
  const seatDistance = Math.hypot(helios.openingSeat.x - YARD.center.x, helios.openingSeat.z - YARD.center.z);
  assert.ok(seatDistance > YARD.materializeRadius, 'the seat sits outside the rack scope');
  assert.ok(seatDistance <= YARD.hailRadius, 'the seat sits inside hail range');

  const f = fixture({ playerPos: { ...helios.openingSeat } });
  assert.equal(f.popupsFrom(YARD.hail.sender).length, 0, 'no hail before the tick speaks');
  f.tick();
  f.tick();
  f.tick();
  assert.equal(f.popupsFrom(YARD.hail.sender).length, 1, 'hail spoken once at the opening seat');
  assert.match(f.popupsFrom(YARD.hail.sender)[0].text, /south-east of the starter seam/);
  assert.equal(f.bodies().length, 0, 'nothing spawns at the seat');
  assert.equal(f.sys.diagnostics().materialized, false);

  // Flying in materializes the rack, but the hail does not repeat.
  f.player.pos = { x: YARD.center.x - 550, z: YARD.center.z };
  f.tick();
  assert.equal(f.bodies().length, YARD.throwables.length, 'the rack appears on approach');
  assert.equal(f.popupsFrom(YARD.hail.sender).length, 1, 'still one hail');
});

test('the crusher eats released throwables, spares held ones, and the rack refills', () => {
  const f = fixture();
  f.tick();
  const mouth = practiceYardMouthCenter();

  // Fed to the crusher: gone, bitten aloud, back on the rack after the delay — not before.
  const rockA = f.bodyOf('rock_a');
  rockA.pos = { ...mouth };
  f.tick();
  assert.equal(f.bodyOf('rock_a'), null, 'crusher ate the released stone');
  assert.equal(f.sys.diagnostics().crushed, 1);
  assert.ok(f.cues.some((c) => c.id === 'crusher_bite'), 'the bite sounds');
  assert.ok(f.popups.some((p) => /Crusher took it/.test(p.text)), 'the yard says so');
  f.tick(YARD.respawnDelayS - 1);
  assert.equal(f.bodyOf('rock_a'), null, 'not respawned early');
  f.tick(2);
  const rockA2 = f.bodyOf('rock_a');
  assert.ok(rockA2, 'stone respawned on the rack');
  assert.deepEqual(rockA2.pos, { x: YARD.center.x - 170, z: YARD.center.z + 80 });

  // Still on the Line inside the mouth: never eaten. Let go: eaten.
  const rockB = f.bodyOf('rock_b');
  rockB.pos = { ...mouth };
  f.state.player.tether = { active: true, targetId: rockB.id };
  f.tick();
  assert.equal(f.bodyOf('rock_b'), rockB, 'a held body is safe in the mouth');
  f.state.player.tether = null;
  f.tick();
  assert.equal(f.bodyOf('rock_b'), null, 'released into the mouth, it is eaten');

  // Drifted out of the bounded yard: recalled, then respawned at home.
  const crateA = f.bodyOf('crate_a');
  crateA.pos = { x: YARD.center.x + YARD.recallRadius + 300, z: YARD.center.z };
  f.tick();
  assert.equal(f.bodyOf('crate_a'), null, 'lost crate recalled');
  f.tick(YARD.respawnDelayS + 1);
  assert.ok(f.bodyOf('crate_a'), 'crate back on the rack');

  // Shot to pieces: the rack refills it too.
  const rockC = f.bodyOf('rock_c');
  rockC.alive = false;
  f.tick();
  f.tick(YARD.respawnDelayS + 1);
  assert.ok(f.bodyOf('rock_c'), 'destroyed stone respawned');

  // Wrong sector or a Swarm run: no yard, no spawns, no hail.
  const ceres = fixture({ sector: 'sector_ceres_belt' });
  ceres.tick();
  assert.equal(ceres.bodies().length, 0);
  assert.equal(ceres.popups.length, 0);
  const swarm = fixture({ runKind: 'survival' });
  swarm.tick();
  assert.equal(swarm.bodies().length, 0);
});

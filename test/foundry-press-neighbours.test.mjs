import assert from 'node:assert/strict';
import test from 'node:test';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { crusherPhase, stepCrusher } from '../src/data/arenaModuleLibrary.js';
import { foundryShopPresses, FOUNDRY_SHOP_PRESS_IDS } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_BAYS, foundryHallDefinition } from '../src/data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { compileSwarmOptic } from '../src/data/swarmOpticArenas.js';
import { planOrdinarySwarmRound } from '../src/runtime/survivalRoundPlan.js';
import { fields } from '../src/systems/fields.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { SWARM_OPTIC_TAG, swarmArena } from '../src/systems/swarmArena.js';

const DT = 1 / 60;
const SEED = 4242;
const PRESS_ID = 'foundry_start_press_ram';
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('Foundry shop presses follow the four clockwise beats even when a corner is missing', () => {
  const hall = foundryHallDefinition();
  const presses = foundryShopPresses(hall);
  const expected = [];
  for (const bay of FOUNDRY_BAYS.filter(b => b.stamp === 'P')) {
    for (const [dx, dz, offsetS] of [[-150, -100, 0], [150, -100, 2], [150, 100, 4], [-150, 100, 6]]) {
      const press = hall.presses.find(p => p.local.x === bay.x + dx && p.local.z === bay.z + dz);
      if (press) expected.push({ id: press.id, offsetS });
    }
  }
  assert.equal(expected.length, 20);
  assert.deepEqual(presses, expected.sort((a, b) => a.id < b.id ? -1 : 1));
  assert.deepEqual(FOUNDRY_SHOP_PRESS_IDS, presses.map(p => p.id));
});

async function installFoundryRound(t, wave) {
  // Keep enemy AI out of the room so these trajectories test the authored machinery.
  // This is the same arena -> fields -> physics order the authoritative host uses.
  const sim = createSimulation({ seed: SEED, systems: [survivalArena, fields, physics] });
  t.after(() => sim.dispose());
  const { state, bus, helpers, registry } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED }),
    { arenaId: FOUNDRY_ARENA_ID, wave, phase: 'active' });
  const start = { x: -1900, z: -2200 };
  const pilot = sim.spawn(makeShipEntitySpec('ship_hornet', {
    pos: start, isPlayer: true, factionId: 'faction_free', player: state.player,
  }));
  state.playerId = pilot.id;
  assert.equal(distance(pilot.vel, { x: 0, z: 0 }), 0);
  const native = registry.get('physics');
  assert.equal(await native.prepareBackend(state), true);
  assert.ok(native._sg02, 'Rapier owns the tested bodies');

  let install;
  let machineStartedAt;
  const machineClocks = [];
  bus.on('survivalArena:installed', receipt => { install = receipt; });
  bus.on('foundry:machineClock', receipt => {
    machineStartedAt = receipt.startedAt;
    machineClocks.push(receipt.startedAt);
  });
  const plan = planOrdinarySwarmRound(state.run, wave);
  assert.ok(plan && plan.ok !== false, `ordinary Round ${wave} produces a plan`);
  bus.emit('run:wavePlanned', { wave, plan });
  const press = install?.toySpecs.find(toy => toy.id === PRESS_ID);
  assert.ok(press?.ram, `Round ${wave} installs the start press`);
  assert.deepEqual(activeFoundryHall(state).start, start);

  const pocket = Object.assign(Object.create(swarmArena), { state, bus, helpers, registry, _ids: [], _opticIds: [] });
  if (wave === 1) {
    pocket._syncOpticLattice(state.run);
    pocket._installOpeningPocket(state.run);
  }

  function advance(seconds, observe) {
    let sawSurge = false;
    for (let frame = 0; frame < seconds * 60; frame++) {
      sim.step(DT);
      if (Number.isFinite(machineStartedAt)) {
        sawSurge ||= crusherPhase(press, state.simTime - machineStartedAt).phase === 'surge';
      }
      observe();
    }
    assert.ok(state.simTime >= seconds - 1e-6, `the simulation advanced ${seconds} seconds`);
    assert.ok(sawSurge, 'the installed press actually reached a surge');
  }
  return { sim, state, bus, pilot, press, install, start, advance, machineClocks };
}

function offBed(pos, press) {
  return Math.abs(pos.x - press.anvil.x) > press.trap.bedHalfX ||
    Math.abs(pos.z - press.anvil.z) > press.trap.bedHalfZ;
}

for (const wave of [2, 5]) {
  test(`the ordinary Round ${wave} machinery cannot carry a resting pilot into the start press`, async t => {
    const { pilot, press, install, start, advance } = await installFoundryRound(t, wave);
    if (wave === 5) {
      assert.ok(install.fieldSpecs.some(field => field.strength > 0), 'the ordinary room installed a force field');
    }
    if (wave === 2) {
      assert.equal(install.fieldSpecs.filter(field => field.strength > 0).length, 0,
        'Round 2 is the idle room: no force field carries the pilot');
    }
    let closest = distance(pilot.pos, press.anvil);
    let moved = 0;
    advance(30, () => {
      assert.ok(offBed(pilot.pos, press), 'the resting pilot stays clear of the whole bed');
      closest = Math.min(closest, distance(pilot.pos, press.anvil));
      moved = Math.max(moved, distance(pilot.pos, start));
    });
    assert.ok(moved > 1, 'the live room displaced the untouched pilot');
    assert.ok(pilot.alive && closest > press.anvilRadius,
      `Round ${wave} pilot came within ${closest.toFixed(2)} WU of the ${press.anvilRadius} WU anvil`);
    const roomFields = install.fieldSpecs.map(field => `${field.kind}/${field.radius} WU`).join(', ');
    t.diagnostic(`${roomFields}. Closest approach ${closest.toFixed(2)} WU, travel ${moved.toFixed(2)} WU.`);
  });
}

test('the admitted optic fuse is outside the press pull and opening rocks stay outside its anvil', async t => {
  const { state, press, advance } = await installFoundryRound(t, 1);
  const fuse = state.entityList.filter(entity => entity.alive && entity.data?.[SWARM_OPTIC_TAG]);
  assert.equal(fuse.length, compileSwarmOptic(FOUNDRY_ARENA_ID).bodies.length, 'the full optic fuse was admitted');
  const surge = press.firstWarningDelayS + press.cycle.warningS + press.cycle.surgeS / 2;
  const still = { x: 0, z: 0 };
  const insideCone = {
    x: press.pos.x + press.dir.x * press.radius / 2,
    z: press.pos.z + press.dir.z * press.radius / 2,
  };
  assert.ok(distance(stepCrusher(press, { pos: insideCone, vel: still, mass: 50 }, surge, DT).vel, still) > 0,
    'the real pull is active during the sampled surge');
  for (const cell of fuse) {
    const body = { pos: cell.pos, vel: still, mass: resolvePhysicsBodySpec(cell).mass };
    const sample = stepCrusher(press, body, surge, DT);
    assert.equal(distance(sample.vel, still), 0, `fuse cell ${cell.data.opticCell} receives press pull`);
  }

  const rocks = state.entityList.filter(entity => entity.alive && entity.data?.openingPocket);
  assert.ok(rocks.length > 0, 'the normal opening pocket admitted loose rocks');
  advance(60, () => {});
  let closest = Infinity;
  for (const rock of rocks) {
    const range = distance(rock.pos, press.anvil);
    assert.ok(rock.alive && range > press.anvilRadius && offBed(rock.pos, press),
      `opening rock ${rock.id} ended ${range.toFixed(2)} WU from the anvil, alive=${rock.alive}`);
    closest = Math.min(closest, range);
  }
  t.diagnostic(`${fuse.length} fuse cells clear of pull, ${rocks.length} opening rocks alive. Nearest rock at 60 s ${closest.toFixed(2)} WU.`);
});

test('rearming a later Foundry round restarts the press machine clock', async t => {
  const { sim, state, bus, machineClocks } = await installFoundryRound(t, 1);
  sim.step(DT);
  assert.equal(machineClocks.length, 1, 'round 1 starts the press clock when it goes live');
  const first = machineClocks[0];

  state.run.wave = 4;
  state.run.phase = 'active';
  const plan = planOrdinarySwarmRound(state.run, 4);
  assert.ok(plan && plan.ok !== false, 'ordinary Round 4 produces a plan');
  let install4 = null;
  bus.on('survivalArena:installed', receipt => { if (receipt.wave === 4) install4 = receipt; });
  bus.emit('run:wavePlanned', { wave: 4, plan });

  assert.equal(machineClocks.length, 1, 'rearming does not reuse the round 1 clock');
  sim.step(DT);
  assert.equal(machineClocks.length, 2, 'round 4 starts a fresh press clock when it goes live');
  assert.ok(machineClocks[1] > first, 'the round 4 clock is later than round 1');
  assert.ok(Math.abs(machineClocks[1] - state.simTime) <= DT * 2,
    `round 4 clock starts at activation (${machineClocks[1]} vs ${state.simTime})`);
  const press4 = install4?.toySpecs.find(toy => toy.id === PRESS_ID);
  assert.equal(install4?.foundryMachineStartedAt, null, 'the round 4 install cannot inherit the round 1 clock');
  assert.equal(press4?.firstWarningDelayS, 9.5, 'round 4 keeps its authored press warmup');
  assert.equal(crusherPhase(press4, 18.5).phase, 'surge', 'round-relative 18.5 s is inside the second press surge');
});

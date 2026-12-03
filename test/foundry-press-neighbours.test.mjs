import assert from 'node:assert/strict';
import test from 'node:test';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { crusherPhase, stepCrusher } from '../src/data/arenaModuleLibrary.js';
import { applyFeatureConfigToMaps, restoreFeatureMaps, snapshotFeatureMaps } from '../src/data/featureFlags.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { compileSwarmOptic } from '../src/data/swarmOpticArenas.js';
import { PRODUCTION_FEATURES } from '../src/runtime/runtimeProfiles.js';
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

async function installFoundryRound(t, wave) {
  const priorFeatures = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  t.after(() => restoreFeatureMaps(priorFeatures));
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
  bus.on('survivalArena:installed', receipt => { install = receipt; });
  bus.on('foundry:machineClock', receipt => { machineStartedAt = receipt.startedAt; });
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
  return { state, pilot, press, install, start, advance };
}

for (const wave of [2, 5]) {
  test(`the ordinary Round ${wave} machinery cannot carry a resting pilot into the start press`, async t => {
    const { pilot, press, install, start, advance } = await installFoundryRound(t, wave);
    assert.ok(install.fieldSpecs.some(field => field.strength > 0), 'the ordinary room installed a force field');
    if (wave === 2) {
      assert.ok(install.fieldSpecs.some(field => field.kind === 'repulsor' && field.radius === 430),
        'Round 2 has the authored furnace push');
    }
    let closest = distance(pilot.pos, press.anvil);
    let moved = 0;
    advance(30, () => {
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
    assert.ok(rock.alive && range > press.anvilRadius,
      `opening rock ${rock.id} ended ${range.toFixed(2)} WU from the anvil, alive=${rock.alive}`);
    closest = Math.min(closest, range);
  }
  t.diagnostic(`${fuse.length} fuse cells clear of pull, ${rocks.length} opening rocks alive. Nearest rock at 60 s ${closest.toFixed(2)} WU.`);
});

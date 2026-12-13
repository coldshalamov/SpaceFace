import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { physics } from '../src/core/physics.js';
import { FOUNDRY_FLOOR_LAW } from '../src/data/arenaFloorLaw.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { FOUNDRY_BILLET, FOUNDRY_CRANE } from '../src/data/foundryArenaPlan.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { planOrdinarySwarmRound } from '../src/runtime/survivalRoundPlan.js';
import { combat } from '../src/systems/combat.js';
import { fields } from '../src/systems/fields.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { survivalArena } from '../src/systems/survivalArena.js';

const dt = 1 / 60;
function runFor(wave) {
  return Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 }),
    { arenaId: FOUNDRY_ARENA_ID, phase: 'wave_intro', wave });
}

// fh2-x-foundry-works: the bridge is hall furniture that runs from round one (test/foundry-works.test.mjs
// drives round one); no round of the course carries it as one of its two room machines any more.
test('the bridge crane is the hall\'s own machine, never one of a round\'s room machines', () => {
  for (let wave = 1; wave <= 30; wave++) {
    const plan = planOrdinarySwarmRound(runFor(wave), wave);
    assert.ok(plan.roomMachines.length <= 2);
    assert.equal(plan.roomMachines.includes('crane'), false, `round ${wave}`);
  }
});

async function room(wave, set = null) {
  const sim = createSimulation({ seed: 4242, systems: [survivalArena, fields, physics, combat] });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.run = runFor(wave);
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    pos: { x: -130, z: 470 }, isPlayer: true, factionId: 'faction_free', player: state.player,
  }));
  state.playerId = pilot.id;
  const arena = registry.get('survivalArena');
  const warnings = [], releases = [], landings = [];
  const installed = {};
  const bridge = (name, fn) => bus.on(name, raw => {
    const event = projectBridgeEvent(name, raw);
    assert.equal(event.dropped, false, name);
    fn(structuredClone(event.flat));
  });
  bridge('survivalArena:installed', p => Object.assign(installed, p));
  bridge('foundry:craneWarning', p => { warnings.push(p); set?.warnCrane(p); });
  bridge('foundry:craneRelease', p => { releases.push(p); set?.releaseCrane(p); });
  bridge('foundry:craneDrop', p => landings.push(p));
  bus.emit('run:wavePlanned', { wave, plan: planOrdinarySwarmRound(state.run, wave) });
  const hall = activeFoundryHall(state);
  set?.anchorHall(hall.at);
  set?.installArenaToys(installed.toySpecs, installed.installedAtSim, null, installed.fieldSpecs);
  const at = t => {
    state.simTime = t;
    state.tick = Math.round(t * 60);
    arena.update(dt, state);
  };
  const live = () => state.entityList.filter(e => e.alive && e.data?.propRole === 'billet');
  at(10);
  assert.equal(live().length, 0, 'intro time cannot arm the hoist');
  state.run.phase = 'active';
  at(12);
  at(17.99);
  assert.equal(warnings.length, 0);
  assert.equal(live().length, 0);
  at(18);
  const [load] = live();
  assert.ok(load, 'the trolley brings the load six seconds into the live round');
  // The trolley carries it in; the stencil lights for the last 2 s of the 5 s hold.
  at(20.99);
  assert.equal(warnings.length, 0);
  at(21);
  assert.equal(warnings.length, 1);
  assert.equal(load.id, warnings[0].entityId);
  assert.equal(load.mass, 55);
  assert.equal(load.data.masslineTetherable, true);
  assert.ok(Math.hypot(load.pos.x - pilot.pos.x, load.pos.z - pilot.pos.z) > load.radius * 2);
  assert.equal(load.pos.x, hall.at.x + FOUNDRY_CRANE.x);
  assert.equal(load.pos.z, hall.at.z + FOUNDRY_CRANE.z);
  assert.equal(warnings[0].releaseAt, 23);
  return { sim, state, pilot, load, hall, at, live, warnings, releases, landings };
}

async function naturalDrop(set) {
  const r = await room(11, set);
  const { sim, state, at, live, load, hall, warnings, releases, landings } = r;
  try {
    const light = set?.root.getObjectByName('Foundry billet drop zone');
    if (set) {
      const beam = set.root.getObjectByName('Foundry bridge crane');
      assert.equal(beam.visible, true);
      assert.equal(beam.position.x + hall.at.x, load.pos.x);
      assert.equal(beam.position.z + hall.at.z, load.pos.z);
      assert.ok(light);
      assert.equal(light.visible, true);
      assert.equal(light.position.x + hall.at.x, load.pos.x);
      assert.equal(light.position.z + hall.at.z, load.pos.z);
      assert.equal(light.scale.x, FOUNDRY_BILLET.radius);
    }
    assert.equal(await sim.registry.get('physics').prepareBackend(state), true);
    for (let i = 0; i < 4; i++) sim.step(dt);
    at(22.96);
    sim.step(dt);
    assert.equal(releases.length, 0);
    assert.equal(landings.length, 0);
    assert.ok(Math.abs(load.pos.y - (FOUNDRY_FLOOR_LAW.floorTopY + .8 * load.radius + 60)) < .1);
    at(23);
    assert.equal(releases.length, 1);
    assert.equal(releases[0].stolen, false);
    if (light) assert.equal(light.visible, false);
    assert.equal(landings.length, 0, 'the thud waits for the floor contact');
    for (let i = 0; i < 75; i++) sim.step(dt);
    assert.equal(landings.length, 1);
    const drop = landings[0];
    assert.ok(drop.speed >= FOUNDRY_FLOOR_LAW.landingMinSpeed);
    // The round's own sag may lean on the falling load; it still lands on its stencil.
    assert.ok(Math.hypot(drop.x - warnings[0].x, drop.z - warnings[0].z) < 2, JSON.stringify([drop, warnings[0]]));
    // The next load comes 15 s after the drop and its stencil 3 s later: one drop every 20 s.
    at(37.99);
    assert.equal(live().length, 1);
    assert.equal(load.alive, true);
    at(38);
    assert.equal(warnings.length, 1);
    at(41);
    assert.equal(warnings.length, 2);
    assert.equal(live().length, 1);
    assert.equal(load.alive, false);
    assert.notEqual(live()[0].id, load.id);
    sim.bus.emit('run:waveCleared', { wave: 11 });
    assert.equal(live().length, 0);
    if (light) assert.equal(light.visible, false);
    at(100);
    assert.equal(warnings.length, 2);
    return { warnings, releases, landings };
  } finally { sim.dispose(); }
}

test('the installed stencil, two-second warning and Rapier landing share one pose and repeat every 20 seconds', async () => {
  const set = createFoundrySet(new Scene());
  try {
    await set.ready;
    assert.deepEqual(await naturalDrop(set), await naturalDrop());
  } finally { set.dispose(); }
});

test('a Hitch can hang on a slack line, steal the load by reeling, and keep it past the next fetch', async () => {
  const { sim, state, at, live, load, pilot, warnings, releases } = await room(24);
  try {
    pilot.pos.x = load.pos.x - 170;
    pilot.pos.z = load.pos.z;
    assert.equal(await sim.registry.get('physics').prepareBackend(state), true);
    sim.step(dt);
    const lines = sim.registry.get('combat').kernel.attachments;
    const result = lines.create({
      ownerId: pilot.id, targetId: load.id, defId: 'tether_standard',
      sourceWorld: pilot.pos, targetWorld: load.pos,
    });
    assert.equal(result.ok, true, result.reason);
    const line = result.attachment;
    assert.equal(lines.reel(line.id, 20).ok, true);
    sim.step(dt);
    assert.equal(releases.length, 0);
    assert.equal(lines.reel(line.id, -110).ok, true);
    for (let i = 0; i < 15 && !releases.length; i++) {
      sim.step(dt);
      lines.updateTelemetryAndBreak();
    }
    assert.equal(releases.length, 1);
    assert.equal(releases[0].stolen, true);
    assert.ok(state.simTime < warnings[0].releaseAt);
    assert.equal(line.state, 'active');
    for (let i = 0; i < 10; i++) sim.step(dt);
    assert.ok(load.pos.x < warnings[0].x);
    at(45);
    assert.equal(warnings.length, 1, 'a stolen load cannot be overwritten while still on the line');
    sim.bus.emit('run:waveCleared', { wave: 24 });
    assert.equal(live().length, 0);
    assert.notEqual(line.state, 'active');
  } finally { sim.dispose(); }
});

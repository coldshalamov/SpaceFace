// fh2-x-foundry-works — the Foundry is a working machine from the first second of Swarm. Round one
// of the ordinary course (planOrdinarySwarmRound, installed through run:wavePlanned exactly as the
// live run plans it) runs the hall's bridge crane and its Escapement: a hanging steel billet the
// rope can take off the hook, a 2 s floor stencil before the drop, Kiln's line once, and a toothed
// wheel whose CLACK crushes the hull the pilot threw onto it and bites the pilot who sits on it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { physics } from '../src/core/physics.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { KILN_CRANE_LINE } from '../src/data/barks.js';
import { FOUNDRY_ESCAPEMENT } from '../src/data/environmentalMachinery.js';
import { FOUNDRY_BILLET, FOUNDRY_CRANE } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { planOrdinarySwarmRound } from '../src/runtime/survivalRoundPlan.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { combat } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { fields } from '../src/systems/fields.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { Color, Scene } from 'three';
import { crusherPhase } from '../src/data/arenaModuleLibrary.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { createVisualFactory } from '../src/render/visualFactory.js';

const dt = 1 / 60;

function roundOne() {
  const sim = createSimulation({ seed: 4242, systems: [survivalArena, fields, physics, combat] });
  const { state, registry, bus } = sim;
  state.mode = 'flight';
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 }),
    { arenaId: FOUNDRY_ARENA_ID, phase: 'wave_intro', wave: 1 });
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    pos: { x: -130, z: 470 }, isPlayer: true, factionId: 'faction_free', player: state.player,
  }));
  state.playerId = pilot.id;
  const arena = registry.get('survivalArena');
  const seen = { installed: null, warnings: [], releases: [], voice: [], crushed: [] };
  const bridge = (name, fn) => bus.on(name, raw => {
    const event = projectBridgeEvent(name, raw);
    assert.equal(event.dropped, false, name);
    fn(structuredClone(event.flat));
  });
  bridge('survivalArena:installed', p => { seen.installed = p; });
  bridge('foundry:craneWarning', p => seen.warnings.push(p));
  bridge('foundry:craneRelease', p => seen.releases.push(p));
  bridge('voice:say', p => seen.voice.push(p));
  bus.on('combat:crushed', p => seen.crushed.push(p));
  const plan = planOrdinarySwarmRound(state.run, 1);
  assert.equal(plan.roomMachines.includes('crane'), false, 'the crane is the hall\'s, not a round machine');
  bus.emit('run:wavePlanned', { wave: 1, plan });
  const hall = activeFoundryHall(state);
  const at = t => {
    state.simTime = t;
    state.tick = Math.round(t * 60);
    arena.update(dt, state);
  };
  const billets = () => state.entityList.filter(e => e.alive && e.data?.propRole === 'billet');
  return { sim, state, bus, arena, pilot, hall, seen, at, billets };
}

test('the ordinary Swarm course arms the crane and the Escapement in every Foundry round', () => {
  const { sim, seen, hall } = roundOne();
  try {
    const kinds = seen.installed.toySpecs.map(toy => toy.kind);
    assert.ok(kinds.includes('crane'), 'round one runs the bridge crane');
    assert.ok(kinds.includes('escapement'), 'round one has its kill machine');
    const crane = seen.installed.toySpecs.find(toy => toy.kind === 'crane');
    // The rail runs up the first screen: the fight camera is about 650 x 400 WU round the start.
    assert.ok(Math.abs(crane.x - (hall.start.x - hall.at.x)) < 325 && Math.abs(crane.z - (hall.start.z - hall.at.z)) < 200);
    for (let wave = 2; wave <= 30; wave++) {
      const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 }),
        { arenaId: FOUNDRY_ARENA_ID, phase: 'wave_intro', wave });
      assert.equal(planOrdinarySwarmRound(run, wave).roomMachines.includes('crane'), false, `round ${wave}`);
    }
  } finally { sim.dispose(); }
});

test('round one: the trolley hangs a steel billet, the stencil lights 2 s before the drop, Kiln speaks once, and the rope takes the load', async () => {
  const { sim, state, at, billets, pilot, hall, seen } = roundOne();
  try {
    at(10);
    assert.equal(billets().length, 0, 'the intro cannot arm the hoist');
    state.run.phase = 'active';
    at(12);
    at(17.99);
    assert.equal(billets().length, 0);
    at(18);
    const [load] = billets();
    assert.ok(load, 'six seconds into the live round the trolley brings the first load');
    assert.equal(load.data.craneHeld, true);
    assert.equal(load.data.masslineTetherable, true, 'a body the rope can grab');
    assert.equal(load.mass, FOUNDRY_BILLET.mass);
    assert.ok(load.mass > 40 && load.mass < 60, 'heavier than a crate, lighter than a hull');
    assert.equal(load.data.packagedPropFile, undefined, 'a steel billet, not the cargo pod');
    assert.equal(load.pos.x, hall.at.x + FOUNDRY_CRANE.x);
    assert.equal(load.pos.z, hall.at.z + FOUNDRY_CRANE.z);
    at(20.99);
    assert.equal(seen.warnings.length, 0, 'no stencil while the trolley is still carrying it');
    at(21);
    assert.equal(seen.warnings.length, 1);
    assert.equal(seen.warnings[0].entityId, load.id);
    assert.equal(seen.warnings[0].releaseAt - 21, FOUNDRY_CRANE.warnS);
    assert.equal(FOUNDRY_CRANE.warnS, 2);
    assert.deepEqual(seen.voice.map(line => line.text), [KILN_CRANE_LINE]);
    assert.equal(seen.voice[0].speakerName, 'Kiln');

    // Rope it off the hook before it falls.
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
    assert.equal(lines.reel(result.attachment.id, -110).ok, true);
    for (let i = 0; i < 15 && !seen.releases.length; i++) {
      sim.step(dt);
      lines.updateTelemetryAndBreak();
    }
    assert.equal(seen.releases.length, 1);
    assert.equal(seen.releases[0].stolen, true, 'the pilot took the billet off the trolley');
    assert.ok(state.simTime < seen.warnings[0].releaseAt);

    // The next load, 15 s after the hook let go: a second stencil, and Kiln stays quiet.
    lines.breakAttachment(result.attachment, 'test');
    const next = state.simTime + FOUNDRY_CRANE.restS;
    at(next + 0.01);
    at(next + FOUNDRY_CRANE.holdS - FOUNDRY_CRANE.warnS + 0.02);
    assert.equal(seen.warnings.length, 2);
    assert.equal(seen.voice.length, 1, 'Kiln says it once a run');

    // Round two in the same hall: the crane keeps working and Kiln stays quiet.
    const { bus } = sim;
    bus.emit('run:waveCleared', { wave: 1 });
    Object.assign(state.run, { wave: 2, phase: 'wave_intro' });
    bus.emit('run:wavePlanned', { wave: 2, plan: planOrdinarySwarmRound(state.run, 2) });
    state.run.phase = 'active';
    const from = state.simTime;
    for (let t = from + 1; t <= from + 41; t += 0.5) at(t);
    assert.ok(seen.warnings.length >= 3, 'the next round hangs loads too');
    assert.equal(seen.voice.length, 1, 'Kiln says it once a run, not once a round');
  } finally { sim.dispose(); }
});

test('the Escapement crushes the hull the pilot threw onto its teeth on the CLACK, and bites the pilot on it', () => {
  const { sim, state, bus, arena, pilot, seen, at } = roundOne();
  try {
    state.run.phase = 'active';
    const wheel = arena._toys.find(toy => toy.id === FOUNDRY_ESCAPEMENT.id);
    assert.ok(wheel, 'the Escapement is installed in round one');
    const installedAt = seen.installed.installedAtSim;
    const period = FOUNDRY_ESCAPEMENT.cycle.warningS + FOUNDRY_ESCAPEMENT.cycle.surgeS + FOUNDRY_ESCAPEMENT.cycle.calmS;
    const clack = n => installedAt + n * period + FOUNDRY_ESCAPEMENT.cycle.warningS + 0.05;

    const wasp = sim.spawn({ ...makeEnemySpawnSpec('wasp_swarmer', 1, { x: wheel.pos.x + 20, z: wheel.pos.z - 10 }) });
    Object.assign(wasp.data, { runCohort: 'survival', runWave: 1 });
    pilot.pos.x = wheel.pos.x - 400;
    pilot.pos.z = wheel.pos.z;
    // Between bites the wheel only clicks: a hull resting on it is not taken.
    at(installedAt + 4 * period + 0.5);
    assert.equal(wasp.alive, true);
    // A Wasp that drifted onto the wheel on its own is not the pilot's kill, so the wheel spares it (R11).
    at(clack(4));
    assert.equal(wasp.alive, true, 'the machines kill only what the pilot put there');
    // The pilot throws it onto the teeth; the next CLACK takes it, credited to the pilot.
    const t = clack(5);
    state.tick = Math.round(t * 60);
    noteSwarmPilotAction(state);
    recordImpulseProvenance(wasp, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });
    at(t);
    const bite = seen.crushed.find(row => row.entityId === wasp.id);
    assert.ok(bite, 'the CLACK bit the thrown hull');
    assert.equal(bite.toyId, FOUNDRY_ESCAPEMENT.id);
    assert.equal(bite.attackerId, pilot.id, 'the kill is the pilot\'s');
    assert.equal(bite.lethal, true);

    // The pilot who sits on the wheel takes the bite: heavy, not a free pass.
    pilot.pos.x = wheel.pos.x;
    pilot.pos.z = wheel.pos.z + 20;
    const life = (pilot.hull || 0) + (pilot.shield || 0);
    at(clack(7));
    const own = seen.crushed.find(row => row.entityId === pilot.id);
    assert.ok(own, 'the teeth bite the pilot too');
    assert.ok(own.damage >= life * 0.4, `heavy damage: ${own.damage} of ${life}`);
    void bus;
  } finally { sim.dispose(); }
});

test('the player sees them: the live billet builds as a glowing steel ingot, and the set turns the Escapement a tooth a beat with its pit flaring on the bite', async t => {
  const { sim, state, at, billets, seen } = roundOne();
  let toys;
  try {
    state.run.phase = 'active';
    at(12);
    at(18);
    const [load] = billets();
    const visual = createVisualFactory().build(load);
    assert.equal(visual.userData.roomToy, 'billet', 'the crane hangs the steel billet, not an invisible fallback');
    const meshes = [];
    visual.traverse(node => { if (node.isMesh) meshes.push(node); });
    assert.equal(meshes.length, 5, 'the ingot and its four hot top edges');
    assert.ok(Math.abs(meshes[0].scale.x - 2 * 0.78 * load.radius) < 1e-6, 'the ingot is its collider');
    toys = structuredClone(seen.installed.toySpecs);
  } finally { sim.dispose(); }

  const set = createFoundrySet(new Scene());
  t.after(() => set.dispose());
  await set.ready;
  const wheel = set.root.getObjectByName('Foundry escapement wheel');
  const pit = set.root.getObjectByName('Foundry escapement pit');
  assert.equal(wheel.visible, false, 'no wheel before a room installs one');
  set.installArenaToys(toys, 20, 20);
  const toy = toys.find(row => row.kind === 'escapement');
  assert.equal(wheel.visible, true);
  assert.deepEqual([wheel.position.x, wheel.position.z], [FOUNDRY_ESCAPEMENT.x, FOUNDRY_ESCAPEMENT.z]);
  assert.deepEqual([pit.position.x, pit.position.z], [toy.x, toy.z], 'the pit sits under the wheel the sim bites with');
  const frameAt = simTime => set.frame(1 / 60, null, { simTime });
  const pitHex = () => { const c = new Color(); pit.getColorAt(0, c); return c.getHex(); };
  frameAt(20 + 0.5);
  const settled = wheel.rotation.y;
  frameAt(20 + 1.5);
  assert.ok(Math.abs(Math.abs(wheel.rotation.y - settled) - Math.PI * 2 / FOUNDRY_ESCAPEMENT.teeth) < 1e-6, 'one tooth a beat');
  const period = FOUNDRY_ESCAPEMENT.cycle.warningS + FOUNDRY_ESCAPEMENT.cycle.surgeS + FOUNDRY_ESCAPEMENT.cycle.calmS;
  const biteAt = 20 + period + FOUNDRY_ESCAPEMENT.cycle.warningS + 0.1;
  assert.equal(crusherPhase(toy, biteAt - 20).phase, 'surge');
  frameAt(biteAt);
  const bite = pitHex();
  frameAt(biteAt + FOUNDRY_ESCAPEMENT.cycle.surgeS + 0.1);
  assert.notEqual(pitHex(), bite, 'the pit flares only on the CLACK');
  assert.ok(new Color(bite).getHSL({}).l > new Color(pitHex()).getHSL({}).l, 'white-hot on the bite');
});

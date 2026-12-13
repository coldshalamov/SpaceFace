// fh2-x-foundry-works — the Foundry is a working machine from the first second of Swarm. Round one
// of the ordinary course (planOrdinarySwarmRound, installed through run:wavePlanned exactly as the
// live run plans it) runs the hall's bridge crane and its Escapement: a steel billet the trolley
// carries out of its hoist house and down the rail, which the rope can take off the clamp, a 2 s floor
// stencil before the drop, Kiln's line once, and a toothed
// wheel whose CLACK crushes the hull the pilot threw onto it and bites the pilot who sits on it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { physics } from '../src/core/physics.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { KILN_CRANE_LINE } from '../src/data/barks.js';
import { FOUNDRY_ESCAPEMENT } from '../src/data/environmentalMachinery.js';
import { FOUNDRY_BILLET, FOUNDRY_CRANE, foundryEscapementToy } from '../src/data/foundryArenaPlan.js';
import { entityOverLineClass, lineClassForIndex } from '../src/data/lineProgression.js';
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
  const seen = { installed: null, released: [], clocks: [], loads: [], warnings: [], releases: [], voice: [], crushed: [] };
  const bridge = (name, fn) => bus.on(name, raw => {
    const event = projectBridgeEvent(name, raw);
    assert.equal(event.dropped, false, name);
    fn(structuredClone(event.flat));
  });
  bridge('survivalArena:installed', p => { seen.installed = p; });
  bridge('survivalArena:released', p => seen.released.push(p));
  bridge('foundry:machineClock', p => seen.clocks.push(p));
  bridge('foundry:craneLoad', p => seen.loads.push(p));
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

test('round one: the trolley carries a steel billet down the rail, the stencil lights 2 s before the drop, Kiln speaks once, and the rope takes the load', async () => {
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
    assert.ok(load, 'six seconds into the live round the trolley sets off with the first load');
    assert.equal(load.data.craneHeld, true);
    // It leaves the hoist house at the rail's far end, clamped under the trolley.
    assert.equal(load.pos.x, hall.at.x + FOUNDRY_CRANE.x);
    assert.equal(load.pos.z, hall.at.z + FOUNDRY_CRANE.z + FOUNDRY_CRANE.stockZ);
    assert.deepEqual(seen.loads, [{ entityId: load.id, x: load.pos.x, z: load.pos.z,
      dropX: hall.at.x + FOUNDRY_CRANE.x, dropZ: hall.at.z + FOUNDRY_CRANE.z,
      departAt: 18, arriveAt: 18 + FOUNDRY_CRANE.travelS, wave: 1 }]);
    assert.equal(load.data.masslineTetherable, true, 'a body the rope can grab');
    assert.equal(load.mass, FOUNDRY_BILLET.mass);
    // fh2-x-foundry-billet-hammer: a hammer, never a trap. It weighs what the starting line holds.
    assert.equal(load.physicsBody.mass, lineClassForIndex(1).fullControlMassT,
      'as heavy as the class-I line carries in full control');
    assert.equal(entityOverLineClass(state, load), false, 'the round-one aim tag never reads TOO HEAVY on it');
    assert.equal(load.data.packagedPropFile, undefined, 'a steel billet, not the cargo pod');
    // Down the rail: halfway at half the run, on the drop when the run ends.
    at(18 + FOUNDRY_CRANE.travelS / 2);
    assert.ok(Math.abs(load.pos.z - (hall.at.z + FOUNDRY_CRANE.z + FOUNDRY_CRANE.stockZ / 2)) < 1e-9);
    assert.equal(load.pos.x, hall.at.x + FOUNDRY_CRANE.x);
    assert.equal(load.data.craneHeld, true);
    at(18 + FOUNDRY_CRANE.travelS);
    assert.equal(load.pos.z, hall.at.z + FOUNDRY_CRANE.z);
    at(21.49);
    assert.equal(seen.warnings.length, 0, 'no stencil while the trolley is still carrying it');
    at(21.5);
    assert.equal(seen.warnings.length, 1);
    assert.equal(seen.warnings[0].entityId, load.id);
    assert.equal(seen.warnings[0].releaseAt - 21.5, FOUNDRY_CRANE.warnS);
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
    // No winch, no tug-of-war: the line on the clamped load opens the jaws on the next tick.
    sim.step(dt);
    assert.equal(seen.releases.length, 1);
    assert.equal(seen.releases[0].stolen, true, 'the pilot took the billet off the trolley');
    assert.equal(load.data.craneHeld, false, 'the jaws are open');
    assert.ok(state.simTime < seen.warnings[0].releaseAt);

    // The next load leaves the house 14.5 s after the clamp let go: a second stencil, and Kiln stays quiet.
    lines.breakAttachment(result.attachment, 'test');
    const next = state.simTime + FOUNDRY_CRANE.restS;
    at(next + 0.01);
    assert.equal(seen.loads.length, 2);
    at(next + FOUNDRY_CRANE.travelS + FOUNDRY_CRANE.holdS - FOUNDRY_CRANE.warnS + 0.02);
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

const ESCAPEMENT_PERIOD = FOUNDRY_ESCAPEMENT.cycle.warningS + FOUNDRY_ESCAPEMENT.cycle.surgeS
  + FOUNDRY_ESCAPEMENT.cycle.calmS;
// The n-th CLACK of a round whose machine clock started at `live` (just inside the bite).
const clackAt = (live, n) => live + FOUNDRY_ESCAPEMENT.firstWarningDelayS + n * ESCAPEMENT_PERIOD
  + FOUNDRY_ESCAPEMENT.cycle.warningS + 0.05;

test('the Escapement crushes the hull the pilot threw onto its teeth on the CLACK, and bites the pilot on it', () => {
  const { sim, state, bus, arena, pilot, seen, at } = roundOne();
  try {
    const wheel = arena._toys.find(toy => toy.id === FOUNDRY_ESCAPEMENT.id);
    assert.ok(wheel, 'the Escapement is installed in round one');
    // The wheel runs on the hall's machine clock: from the moment the round is live, not the install.
    at(seen.installed.installedAtSim + 7);
    state.run.phase = 'active';
    const live = seen.installed.installedAtSim + 9;
    at(live);
    assert.deepEqual(seen.clocks.map(row => row.startedAt), [live]);
    const clack = n => clackAt(live, n);

    const wasp = sim.spawn({ ...makeEnemySpawnSpec('wasp_swarmer', 1, { x: wheel.pos.x + 20, z: wheel.pos.z - 10 }) });
    Object.assign(wasp.data, { runCohort: 'survival', runWave: 1 });
    pilot.pos.x = wheel.pos.x - 400;
    pilot.pos.z = wheel.pos.z;
    // Between bites the wheel only clicks: a hull resting on it is not taken.
    at(live + FOUNDRY_ESCAPEMENT.firstWarningDelayS + 4 * ESCAPEMENT_PERIOD + 0.5);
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

test('a pilot parked on the Escapement through a round clear gets three clicks and the glowing tell before the next round\'s first bite', () => {
  const { sim, state, bus, arena, pilot, seen, at } = roundOne();
  try {
    state.run.phase = 'active';
    at(20);
    const wheel = arena._toys.find(toy => toy.id === FOUNDRY_ESCAPEMENT.id);
    at(clackAt(20, 2) + 0.5);
    // The round clears with the pilot sitting on the teeth.
    pilot.pos.x = wheel.pos.x;
    pilot.pos.z = wheel.pos.z + 10;
    bus.emit('run:waveCleared', { wave: 1 });
    assert.ok(seen.released.length >= 1, 'the room released its round');
    const bitten = () => seen.crushed.filter(row => row.entityId === pilot.id);
    for (let t = 31; t <= 45; t += 0.25) at(t);
    assert.equal(bitten().length, 0, 'between rounds the wheel rests');
    Object.assign(state.run, { wave: 2, phase: 'wave_intro' });
    bus.emit('run:wavePlanned', { wave: 2, plan: planOrdinarySwarmRound(state.run, 2) });
    for (let t = 46; t <= 50; t += 0.25) at(t);
    assert.equal(bitten().length, 0, 'the next round\'s intro cannot start the wheel');
    state.run.phase = 'active';
    at(51);
    assert.equal(seen.clocks.at(-1).startedAt, 51);
    const first = clackAt(51, 0);
    const clock = foundryEscapementToy({ x: 0, z: 0 });
    assert.equal(crusherPhase(clock, FOUNDRY_ESCAPEMENT.firstWarningDelayS - 0.1).phase, 'calm',
      'three silent clicks open the round');
    assert.equal(crusherPhase(clock, FOUNDRY_ESCAPEMENT.firstWarningDelayS + 0.1).phase, 'warning');
    for (let t = 51.05; t < first - 0.06; t += 1 / 60) at(t);
    assert.equal(bitten().length, 0, 'no bite before the tell has run');
    at(first);
    assert.equal(bitten().length, 1, 'the CLACK lands five seconds into the live round');
    assert.equal(bitten()[0].toyId, FOUNDRY_ESCAPEMENT.id);
  } finally { sim.dispose(); }
});

test('the player sees them: the live billet builds as a glowing steel ingot, and the set turns the Escapement a tooth a beat with its pit flaring on the bite', async t => {
  const { sim, state, at, billets, seen } = roundOne();
  let installed;
  let clock;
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
    installed = structuredClone(seen.installed);
    [clock] = seen.clocks;
  } finally { sim.dispose(); }

  const set = createFoundrySet(new Scene());
  t.after(() => set.dispose());
  await set.ready;
  const wheel = set.root.getObjectByName('Foundry escapement wheel');
  const pit = set.root.getObjectByName('Foundry escapement pit');
  const rail = set.root.getObjectByName('Foundry bridge crane');
  // Hall furniture: drawn on its seat before any round installs, through every round and between them.
  assert.equal(wheel.visible, true, 'the hall\'s wheel is drawn before a round installs');
  assert.equal(rail.visible, true, 'the crane rail is drawn before a round installs');
  const toy = installed.toySpecs.find(row => row.kind === 'escapement');
  assert.deepEqual([wheel.position.x, wheel.position.z], [FOUNDRY_ESCAPEMENT.x, FOUNDRY_ESCAPEMENT.z]);
  assert.deepEqual([pit.position.x, pit.position.z], [toy.x, toy.z], 'the pit sits under the wheel the sim bites with');
  const frameAt = simTime => set.frame(1 / 60, null, { simTime });
  const pitHex = () => { const c = new Color(); pit.getColorAt(0, c); return c.getHex(); };
  const calmHex = pitHex();
  // The round installs as the live sim sends it (no machine clock yet): the wheel waits, still and calm.
  set.installArenaToys(installed.toySpecs, installed.installedAtSim, installed.foundryMachineStartedAt, installed.fieldSpecs);
  frameAt(installed.installedAtSim + 1);
  frameAt(installed.installedAtSim + 3.2);
  assert.equal(wheel.rotation.y, 0, 'the wheel does not turn before the round is live');
  assert.equal(pitHex(), calmHex);
  // The bridged machine clock starts it, as the renderer's _onFoundryMachineClock does.
  const live = clock.startedAt;
  set.startMachines(live);
  const tooth = Math.PI * 2 / FOUNDRY_ESCAPEMENT.teeth;
  frameAt(live + 0.5);
  const settled = wheel.rotation.y;
  frameAt(live + 1.5);
  assert.ok(Math.abs(Math.abs(wheel.rotation.y - settled) - tooth) < 1e-6, 'one tooth a beat');
  const biteAt = live + FOUNDRY_ESCAPEMENT.firstWarningDelayS + FOUNDRY_ESCAPEMENT.cycle.warningS + 0.1;
  assert.equal(crusherPhase(toy, biteAt - live).phase, 'surge');
  frameAt(biteAt - 0.2);
  assert.notEqual(pitHex(), calmHex, 'the pit glows through the tell');
  frameAt(biteAt);
  const bite = pitHex();
  frameAt(biteAt + FOUNDRY_ESCAPEMENT.cycle.surgeS + 0.1);
  assert.notEqual(pitHex(), bite, 'the pit flares only on the CLACK');
  assert.ok(new Color(bite).getHSL({}).l > new Color(pitHex()).getHSL({}).l, 'white-hot on the bite');
  // The round clears (survivalArena:released clears the room's toys): the wheel and rail stay drawn
  // and the wheel rests where it stopped.
  frameAt(live + 20.3);
  set.installArenaToys([], null);
  const rest = wheel.rotation.y;
  frameAt(live + 24);
  frameAt(live + 29.5);
  assert.equal(wheel.visible, true, 'no blink between rounds');
  assert.equal(rail.visible, true, 'no blink between rounds');
  assert.equal(wheel.rotation.y, rest, 'the wheel rests between rounds');
  assert.equal(pitHex(), calmHex);
  // The next round's clock turns it on from where it rested: no snap.
  set.installArenaToys(installed.toySpecs, live + 30, null, installed.fieldSpecs);
  set.startMachines(live + 40);
  frameAt(live + 40);
  assert.ok(Math.abs(wheel.rotation.y - rest) < 1e-9, 'the next round starts from the resting angle');
  frameAt(live + 40.5);
  assert.ok(Math.abs(wheel.rotation.y - (rest - tooth)) < 1e-6, 'and clicks on from there');
});

// fh2-x-foundry-billet-hammer — the billet through the live producer: the production sim host boots
// a Swarm run, the pilot's F press goes through the input bridge, and the Line, the crane, the
// floor law and the landing verdict answer exactly as they do in play.
async function swarmHall(wave) {
  const [{ bootSimHost }, { swarmLaunchConfig, BotInputBridge }, { placeEntity }] = await Promise.all([
    import('../scripts/test-kit/simHost.mjs'),
    import('../src/testing/bots/harness.js'),
    import('../src/sim/runtime/simScenarioDriver.js'),
  ]);
  const seed = 73311;
  const host = await bootSimHost({ seed, boot: { kind: 'swarm',
    opts: { seed, crucibleLaunch: true, crucibleSetup: swarmLaunchConfig({ seed, wave }) } } });
  await host.enterFlight({ steps: 0 });
  const { state, bus } = host;
  const bridge = new BotInputBridge({ state, getSystem: (name) => host.registry.get(name) });
  const step = async (n, intent) => {
    for (let i = 0; i < n; i++) {
      bridge.apply(typeof intent === 'function' ? intent() : intent);
      bridge.frame++;
      await host.step(1);
    }
  };
  let billet = null;
  while (!billet && state.tick < 1200) {
    await host.step(1);
    billet = state.entityList.find((e) => e.alive && e.data?.propRole === 'billet');
  }
  assert.ok(billet, 'the crane brings its first billet');
  const player = state.entities.get(state.playerId);
  const aimAt = (body) => () => ({ keys: new Set(), fire: false, aim: { x: body.pos.x, z: body.pos.z } });
  // The pilot sits on the deck 150 wu off the clamped load, aims, and presses F once the Line marks it.
  const latchBillet = async () => {
    placeEntity(player, billet.pos.x - 150, billet.pos.z, 0);
    for (let i = 0; i < 60; i++) {
      await step(1, aimAt(billet));
      const mark = state.masslineAcquisition?.selected;
      if (mark?.targetId === billet.id && mark.status === 'ready') break;
    }
    bridge.pressOneShot('KeyF', 2);
  };
  const boss = () => state.entityList.find((e) => e.alive && e.data?.boss != null);
  return { host, state, bus, bridge, step, billet, player, aimAt, latchBillet, boss, placeEntity };
}

test('a round-one pilot ropes the clamped billet: the jaws open at once, it never reads TOO HEAVY, and the class-I line holds it', async () => {
  const hall = await swarmHall(1);
  const { host, state, bus, step, billet, player, aimAt, latchBillet } = hall;
  try {
    const latched = [], releases = [], broken = [];
    bus.on('tether:latched', (p) => latched.push({ ...p }));
    bus.on('foundry:craneRelease', (p) => releases.push({ ...p }));
    bus.on('tether:broken', (p) => broken.push({ ...p }));
    assert.equal(billet.data.craneHeld, true, 'on the trolley\'s clamp');
    assert.equal(state.lineProgression.classIndex, 1, 'the starting line');
    assert.equal(entityOverLineClass(state, billet), false, 'never TOO HEAVY on the class-I line');
    await latchBillet();
    await step(4, aimAt(billet));
    assert.equal(latched.length, 1);
    assert.equal(latched[0].targetId, billet.id);
    assert.equal(releases.length, 1, 'the pull opens the jaws; there is no tug-of-war');
    assert.equal(releases[0].stolen, true);
    assert.equal(billet.data.craneHeld, false);
    // Two seconds flying away from the rail with the billet in tow: the line holds it.
    await step(120, () => ({ keys: new Set(['KeyS']), fire: false, aim: { x: billet.pos.x, z: billet.pos.z } }));
    assert.equal(broken.filter((p) => p.targetId === billet.id).length, 0, 'the line never parts for the billet\'s weight');
    assert.equal(state.player.tether?.active, true);
    assert.equal(state.player.tether?.targetId, billet.id);
    assert.ok(billet.pos.x < releases[0].x - 20, 'the billet came off the rail after the pilot');
    assert.ok(player.alive !== false);
  } finally { host.dispose(); }
});

test('a billet the pilot lets go over a boss lands on it: a heavy share of its hull, and the boss fights on', async () => {
  const hall = await swarmHall(5);
  const { host, bus, bridge, step, billet, aimAt, latchBillet, boss, placeEntity } = hall;
  try {
    const maw = boss();
    assert.ok(maw, 'round five is a boss round');
    const hits = [];
    // The damage payload is pooled: keep the fields, not the object.
    bus.on('combat:damage', (p) => {
      if (p.targetId === maw.id) hits.push({ origin: { ...p.origin }, amount: p.amount, applied: p.applied });
    });
    await latchBillet();
    await step(20, aimAt(billet));
    assert.equal(billet.data.craneHeld, false, 'snatched off the clamp');
    placeEntity(maw, billet.pos.x, billet.pos.z, 0);
    bridge.pressOneShot('KeyF', 2);
    await step(90, aimAt(billet));
    const blow = hits.filter((p) => p.origin?.kind === 'foundry_machine' && p.origin.id === String(billet.id));
    assert.equal(blow.length, 1, 'the falling billet lands on the boss once');
    assert.ok(Math.abs(blow[0].amount - maw.hullMax * FOUNDRY_BILLET.bossHullShare) < 1e-6, JSON.stringify(blow[0].amount));
    assert.ok(blow[0].applied > 0, 'it hurts');
    assert.equal(maw.alive, true, 'one drop never ends the boss fight');
  } finally { host.dispose(); }
});

test('the pilot bot ropes the billet only with a hostile in throw reach, then throws it at that hostile', async () => {
  const [{ createPilotBot, createBotWorldSnapshot }] = await Promise.all([import('../src/testing/bots/pilotBot.js')]);
  const hall = await swarmHall(5);
  const { host, state, bus, bridge, billet, player, boss, placeEntity } = hall;
  try {
    const maw = boss();
    const latched = [], released = [];
    bus.on('tether:latched', (p) => latched.push({ ...p }));
    bus.on('tether:releaseRated', (p) => released.push({ ...p }));
    const bot = createPilotBot({ persona: 'bruiser:ordinary', seed: 73311 });
    const drive = async (n) => {
      const verbs = [];
      for (let i = 0; i < n; i++) {
        // The behaviour-lock driver's own loop: decide, press the verb, apply the held keys and aim.
        const intent = bot.decide(createBotWorldSnapshot(state));
        if (intent.verbPress) bridge.pressOneShot(intent.verbPress, 2);
        if (intent.verb) verbs.push({ tick: state.tick, verb: intent.verb, aim: intent.aim });
        bridge.apply(intent);
        bridge.frame++;
        await host.step(1);
      }
      return verbs;
    };
    // Out of reach of every hostile, the billet is not a reason to stop fighting.
    placeEntity(player, billet.pos.x - 150, billet.pos.z, 0);
    placeEntity(maw, billet.pos.x - 1400, billet.pos.z - 900, 0);
    for (const e of state.entityList) {
      if (e.alive && e !== maw && e.type === 'ship' && e.id !== state.playerId) placeEntity(e, e.pos.x - 2000, e.pos.z - 2000, 0);
    }
    await drive(40);
    assert.equal(latched.filter((p) => p.targetId === billet.id).length, 0, 'no hostile in reach: the bot leaves the billet');
    // The boss comes inside throw reach: the bot ropes the billet and throws it at the boss.
    placeEntity(player, billet.pos.x - 150, billet.pos.z, 0);
    placeEntity(maw, billet.pos.x, billet.pos.z - 260, 0);
    const verbs = await drive(320);
    const story = JSON.stringify(verbs.filter((v, i, a) => v.verb !== a[i - 1]?.verb).map((v) => `${v.tick} ${v.verb}`));
    assert.equal(latched.filter((p) => p.targetId === billet.id).length, 1, 'the bot ropes the billet ' + story);
    const thrown = verbs.find((v) => v.verb === 'throw');
    assert.ok(thrown, story);
    assert.ok(Math.hypot(thrown.aim.x - maw.pos.x, thrown.aim.z - maw.pos.z) < 80, 'aimed at the boss');
    assert.equal(released.filter((p) => p.targetId === billet.id).length, 1, 'and lets it fly');
  } finally { host.dispose(); }
});

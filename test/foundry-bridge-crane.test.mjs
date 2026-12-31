import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { physics } from '../src/core/physics.js';
import { FOUNDRY_FLOOR_LAW } from '../src/data/arenaFloorLaw.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { FOUNDRY_BILLET, FOUNDRY_CRANE, foundryCraneTrolleyZ } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_HOT_CRANE } from '../src/data/foundryStages.js';
import { lineClassForIndex } from '../src/data/lineProgression.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { buildFoundryBillet } from '../src/render/foundryBillet.js';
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

// The trolley's seat over the hall-local rail, against a sim body's world z.
function trolleyMatches(set, hall, z) {
  const trolley = set.root.getObjectByName('Foundry crane trolley');
  return Math.abs(trolley.position.z + hall.at.z - z) < 1e-9;
}
// The world x of one of the trolley's two jaws (rows 5 and 6 of its instanced boxes).
function jawX(set, row) {
  const pose = new Matrix4();
  set.root.getObjectByName('Foundry crane trolley').getMatrixAt(row, pose);
  return pose.elements[12];
}

test('the crane clears the pilot underneath it and restores the full trolley and rails after passing', async () => {
  const set = createFoundrySet(new Scene());
  try {
    await set.ready;
    set.root.updateMatrixWorld(true);
    const trolley = set.root.getObjectByName('Foundry crane trolley');
    const rail = set.root.getObjectByName('Foundry bridge crane');
    const before = trolley.instanceMatrix.array.slice();
    const rails = rail.instanceMatrix.array.slice();
    const pilot = trolley.localToWorld(new Vector3(46, 0, 0));
    const camera = new PerspectiveCamera();
    camera.position.copy(pilot);
    camera.position.y += 350;
    camera.updateMatrixWorld(true);
    set.applyStaticSectorVisibility(camera, pilot);
    assert.ok(trolley.instanceMatrix.array[0] < 0.001, 'the girder top face clears the view');
    assert.equal(rail.userData.sightlineCutawayCount, 2);
    assert.deepEqual([...rail.userData.sightlineHidden], [0, 1, 0, 1, 0, 0, 0, 0],
      'only the starboard rail and hoist roof cross the pilot sightline');
    pilot.x -= 46;
    camera.position.x -= 46;
    camera.updateMatrixWorld(true);
    set.applyStaticSectorVisibility(camera, pilot);
    assert.deepEqual([...rail.userData.sightlineHidden], [0, 0, 0, 1, 0, 0, 0, 0],
      'the rail returns while the roof stays cut away');
    pilot.x += 300;
    camera.position.x += 300;
    camera.updateMatrixWorld(true);
    set.applyStaticSectorVisibility(camera, pilot);
    assert.deepEqual(trolley.instanceMatrix.array, before);
    assert.deepEqual(rail.instanceMatrix.array, rails);
    const load = buildFoundryBillet(FOUNDRY_BILLET);
    load.position.copy(pilot).add(new Vector3(-46, 80, 0));
    load.updateMatrixWorld(true);
    const meshes = new Map([[42, load]]);
    set.craneLoad({ entityId: 42, departAt: 6 });
    set.applyStaticSectorVisibility(camera, pilot, meshes);
    assert.equal(load.children[0].visible, false, 'the plate clears the firing lane beside the ship');
    assert.equal(load.children[1].visible, true, 'the hot clamp shoes still identify the load');
    set.releaseCrane({ entityId: 42, at: 7, stolen: true });
    assert.equal(load.children[0].visible, true, 'a stolen load is solid on the release frame');
  } finally { set.dispose(); }
});

test('the trolley of a near drop holds its white-hot load at the hoist house, where the room has it', async () => {
  const set = createFoundrySet(new Scene());
  try {
    await set.ready;
    const at = { x: 40, z: -70 };
    set.anchorHall(at);
    const house = at.z + FOUNDRY_CRANE.z + FOUNDRY_CRANE.stockZ;
    const event = projectBridgeEvent('foundry:craneLoad', { entityId: 42, x: at.x + FOUNDRY_CRANE.x, z: house,
      dropX: at.x + FOUNDRY_CRANE.x, dropZ: at.z + FOUNDRY_HOT_CRANE.nearDropZ, departAt: 10, arriveAt: 10, wave: 4, whiteHot: true });
    assert.equal(event.dropped, false);
    assert.equal(event.flat.whiteHot, true, 'the renderer is told it is white-hot');
    set.craneLoad(event.flat);
    for (const t of [10, 11, 13]) {
      set.frame(1 / 60, null, { simTime: t });
      assert.ok(trolleyMatches(set, { at }, house), `at ${t}`);
    }
  } finally { set.dispose(); }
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
  const loads = [], warnings = [], releases = [], landings = [], reclaimed = [];
  const installed = {};
  const bridge = (name, fn) => bus.on(name, raw => {
    const event = projectBridgeEvent(name, raw);
    assert.equal(event.dropped, false, name);
    fn(structuredClone(event.flat));
  });
  // The renderer's own wiring: every crane event the room sends reaches the Foundry set.
  bridge('survivalArena:installed', p => Object.assign(installed, p));
  bridge('foundry:craneLoad', p => { loads.push(p); set?.craneLoad(p); });
  bridge('foundry:craneWarning', p => { warnings.push(p); set?.warnCrane(p); });
  bridge('foundry:craneRelease', p => { releases.push(p); set?.releaseCrane(p); });
  bridge('foundry:craneDrop', p => landings.push(p));
  bridge('foundry:billetReclaimed', p => { reclaimed.push(p); set?.reclaimBillet(p); });
  bus.emit('run:wavePlanned', { wave, plan: planOrdinarySwarmRound(state.run, wave) });
  const hall = activeFoundryHall(state);
  set?.anchorHall(hall.at);
  set?.installArenaToys(installed.toySpecs, installed.installedAtSim, null, installed.fieldSpecs);
  const at = t => {
    state.simTime = t;
    state.tick = Math.round(t * 60);
    arena.update(dt, state);
    set?.frame(dt, null, { simTime: t });
  };
  const live = () => state.entityList.filter(e => e.alive && e.data?.propRole === 'billet');
  const dropX = hall.at.x + FOUNDRY_CRANE.x;
  const dropZ = hall.at.z + FOUNDRY_CRANE.z;
  at(10);
  assert.equal(live().length, 0, 'intro time cannot arm the hoist');
  state.run.phase = 'active';
  at(12);
  at(17.99);
  assert.equal(warnings.length, 0);
  assert.equal(live().length, 0);
  at(18);
  const [load] = live();
  assert.ok(load, 'the trolley sets off with the load six seconds into the live round');
  // It leaves the hoist house at the rail's far end and rides the rail down to the drop.
  assert.equal(load.pos.x, dropX);
  assert.equal(load.pos.z, dropZ + FOUNDRY_CRANE.stockZ);
  assert.deepEqual(loads, [{ entityId: load.id, x: dropX, z: dropZ + FOUNDRY_CRANE.stockZ, dropX, dropZ,
    departAt: 18, arriveAt: 18 + FOUNDRY_CRANE.travelS, wave }]);
  if (set) assert.ok(trolleyMatches(set, hall, load.pos.z), 'the trolley is drawn over its load');
  let lastZ = load.pos.z;
  for (const t of [18.5, 19.25, 20]) {
    at(t);
    assert.ok(load.pos.z < lastZ && load.pos.z > dropZ, `on the rail at ${t}`);
    assert.equal(load.pos.x, dropX);
    assert.equal(load.data.craneHeld, true);
    if (set) assert.ok(trolleyMatches(set, hall, load.pos.z), `the trolley carries it at ${t}`);
    lastZ = load.pos.z;
  }
  if (set) {
    // The renderer draws a frame's bodies a little behind the newest tick (the snapshot fence's
    // presented time); the trolley is drawn on that same clock, so it never runs ahead of its load.
    const trolley = set.root.getObjectByName('Foundry crane trolley');
    set.frame(dt, null, { simTime: 20, presentedTimeS: 20 - dt / 2 });
    assert.ok(Math.abs(trolley.position.z - FOUNDRY_CRANE.z - foundryCraneTrolleyZ(2 - dt / 2)) < 1e-9);
    set.frame(dt, null, { simTime: 20 });
  }
  at(18 + FOUNDRY_CRANE.travelS);
  assert.equal(load.pos.z, dropZ, 'the run ends over the drop');
  // It hangs there; the stencil lights for the last 2 s of the 3 s hold.
  at(21.49);
  assert.equal(warnings.length, 0);
  at(21.5);
  assert.equal(warnings.length, 1);
  assert.equal(load.id, warnings[0].entityId);
  assert.equal(load.mass, lineClassForIndex(1).fullControlMassT, 'the class-I line\'s full-control mass');
  assert.equal(load.data.masslineTetherable, true);
  assert.ok(Math.hypot(load.pos.x - pilot.pos.x, load.pos.z - pilot.pos.z) > load.radius * 2);
  assert.equal(load.pos.x, dropX);
  assert.equal(load.pos.z, dropZ);
  assert.equal(warnings[0].releaseAt, 23.5);
  return { sim, state, pilot, load, hall, at, live, dropX, dropZ, loads, warnings, releases, landings, reclaimed };
}

async function naturalDrop(set) {
  const r = await room(11, set);
  const { sim, state, at, live, load, hall, dropX, dropZ, loads, warnings, releases, landings, reclaimed } = r;
  try {
    const light = set?.root.getObjectByName('Foundry billet drop zone');
    const proxy = set?.root.getObjectByName('Foundry crane load');
    let closedJaw = 0;
    if (set) {
      const rail = set.root.getObjectByName('Foundry bridge crane');
      assert.equal(rail.visible, true);
      assert.equal(rail.count, 8, 'one runway batch includes all five hoist house pieces');
      const roof = new Matrix4();
      rail.getMatrixAt(3, roof);
      assert.equal(roof.elements[14], FOUNDRY_CRANE.stockZ, 'the house sits over the stock end');
      assert.ok(rail.boundingSphere.containsPoint(new Vector3(78, 128, FOUNDRY_CRANE.stockZ + 46)));
      assert.equal(rail.position.x + hall.at.x, load.pos.x);
      assert.equal(rail.position.z + hall.at.z, dropZ);
      assert.ok(trolleyMatches(set, hall, load.pos.z));
      assert.equal(proxy.visible, false, 'the live billet is the one on the clamp');
      assert.ok(light);
      assert.equal(light.visible, true);
      assert.equal(light.position.x + hall.at.x, load.pos.x);
      assert.equal(light.position.z + hall.at.z, load.pos.z);
      assert.equal(light.scale.x, FOUNDRY_BILLET.radius);
      closedJaw = jawX(set, 6);
    }
    assert.equal(await sim.registry.get('physics').prepareBackend(state), true);
    for (let i = 0; i < 4; i++) sim.step(dt);
    at(23.46);
    sim.step(dt);
    assert.equal(releases.length, 0);
    assert.equal(landings.length, 0);
    assert.ok(Math.abs(load.pos.y - (FOUNDRY_FLOOR_LAW.floorTopY + .8 * load.radius + 60)) < .1);
    assert.ok(Math.abs(load.pos.z - dropZ) < 1e-6, 'the body hangs where the trolley put it');
    at(23.5);
    assert.equal(releases.length, 1);
    assert.equal(releases[0].stolen, false);
    assert.equal(releases[0].at, 23.5);
    if (light) assert.equal(light.visible, false);
    if (set) assert.ok(jawX(set, 6) - closedJaw > 10, 'the jaws swing open on the drop');
    assert.equal(landings.length, 0, 'the thud waits for the floor contact');
    for (let i = 0; i < 75; i++) sim.step(dt);
    assert.equal(landings.length, 1);
    const drop = landings[0];
    assert.ok(drop.speed >= FOUNDRY_FLOOR_LAW.landingMinSpeed);
    // The round's own sag may lean on the falling load; it still lands on its stencil, within a
    // tenth of its own radius. (The old 2 WU pin held only while the start Arc Coil stood under the
    // drop and caught the billet short of the floor; fh2-x-billet-one-blow moved the coil off it.)
    assert.ok(Math.hypot(drop.x - warnings[0].x, drop.z - warnings[0].z) < FOUNDRY_BILLET.radius / 10,
      JSON.stringify([drop, warnings[0]]));
    // The trolley runs home empty and the next load leaves the house 14.5 s after the drop: one
    // drop every 20 s. As it sets off, the crane melts the billet still lying on its drop.
    at(37.99);
    if (set) assert.ok(trolleyMatches(set, hall, dropZ + FOUNDRY_CRANE.stockZ), 'the trolley went home');
    assert.equal(live().length, 1);
    assert.equal(load.alive, true, 'the dropped billet stays on the deck until the next load');
    assert.equal(reclaimed.length, 0);
    at(38);
    assert.equal(loads.length, 2);
    assert.equal(load.alive, false);
    assert.equal(reclaimed.length, 1);
    assert.equal(reclaimed[0].entityId, load.id);
    assert.equal(reclaimed[0].radius, FOUNDRY_BILLET.radius);
    assert.ok(Math.hypot(reclaimed[0].x - dropX, reclaimed[0].z - dropZ) < FOUNDRY_BILLET.radius,
      'melted where it lay on the drop');
    assert.equal(live().length, 1);
    const [next] = live();
    assert.notEqual(next.id, load.id);
    if (set) {
      assert.ok(Math.abs(jawX(set, 6) - closedJaw) < 1e-9, 'the jaws close on the next billet');
      // The melted billet sinks glowing into the deck where it lay, then is gone.
      const [melt] = set.root.children.filter(node => node.name === 'Foundry billet melt' && node.visible);
      assert.ok(melt, 'the melt is drawn');
      assert.ok(Math.abs(melt.position.x + hall.at.x - reclaimed[0].x) < 1e-9);
      assert.ok(Math.abs(melt.position.z + hall.at.z - reclaimed[0].z) < 1e-9);
      const top = melt.position.y;
      set.frame(0.45, null, { simTime: 38 });
      assert.ok(melt.position.y < top - 10, 'sinking');
      set.frame(0.5, null, { simTime: 38 });
      assert.equal(melt.visible, false, 'under the deck and gone');
    }
    at(41.49);
    assert.equal(warnings.length, 1);
    at(41.5);
    assert.equal(warnings.length, 2);
    // The round clears with the load on the clamp: the room takes it, the trolley takes it home.
    sim.bus.emit('run:waveCleared', { wave: 11 });
    assert.equal(live().length, 0);
    assert.equal(releases.length, 2);
    assert.equal(releases[1].cancelled, true);
    assert.equal(releases[1].at, 41.5);
    if (light) assert.equal(light.visible, false);
    if (set) {
      assert.equal(proxy.visible, true, 'the round\'s load stays in the jaws');
      set.frame(dt, null, { simTime: 41.5 + FOUNDRY_CRANE.travelS / 2 });
      assert.equal(proxy.visible, true);
      assert.ok(Math.abs(proxy.position.z - (FOUNDRY_CRANE.z + FOUNDRY_CRANE.stockZ / 2)) < 1e-9, 'riding home');
      assert.ok(trolleyMatches(set, hall, proxy.position.z + hall.at.z));
    }
    at(100);
    if (set) {
      assert.equal(proxy.visible, false, 'put away inside the house');
      assert.ok(trolleyMatches(set, hall, dropZ + FOUNDRY_CRANE.stockZ));
    }
    assert.equal(warnings.length, 2);
    return { loads, warnings, releases, landings, reclaimed };
  } finally { sim.dispose(); }
}

test('the trolley, the stencil, the two-second warning and the Rapier landing share one pose and repeat every 20 seconds', async () => {
  const set = createFoundrySet(new Scene());
  try {
    await set.ready;
    assert.deepEqual(await naturalDrop(set), await naturalDrop());
  } finally { set.dispose(); }
});

test('a Hitch\'s line on the clamped load opens the jaws at once, slack or reeling, and the Hitch keeps it while the crane brings the next one', async () => {
  const { sim, state, at, live, load, pilot, warnings, releases, landings, reclaimed } = await room(24);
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
    // fh2-x-foundry-billet-hammer: a snatch, never a tug-of-war. Even a slack line paying out opens
    // the jaws on the next tick; the pilot never has to out-pull the trolley.
    assert.equal(lines.reel(line.id, 20).ok, true);
    sim.step(dt);
    assert.equal(releases.length, 1);
    assert.equal(releases[0].stolen, true);
    assert.equal(load.data.craneHeld, false);
    assert.ok(state.simTime < warnings[0].releaseAt);
    assert.equal(line.state, 'active');
    assert.equal(lines.reel(line.id, -110).ok, true);
    for (let i = 0; i < 30; i++) {
      sim.step(dt);
      lines.updateTelemetryAndBreak();
    }
    assert.equal(line.state, 'active', 'the line holds the billet it reels in');
    assert.ok(load.pos.x < warnings[0].x, 'the billet comes off the rail toward the Hitch');
    // fh2-x-billet-on-the-line: the clearance belongs to the clamp. Off the jaws the billet drops onto
    // whatever lies under the rail (here the Arc Coil parked by the drop), is never pinned there by the
    // line, and comes down to the ships' plane, just clear of the deck, as the line drags it off.
    const ride = () => load.pos.y - (FOUNDRY_FLOOR_LAW.floorTopY + .8 * load.radius);
    for (let i = 0; i < 240 && !(ride() < 3); i++) {
      sim.step(dt);
      lines.updateTelemetryAndBreak();
    }
    assert.ok(ride() > 0 && ride() < 3, `on the line it rides just clear of the deck: ${ride()}`);
    assert.equal(line.state, 'active');
    assert.equal(load.data.craneClearance, undefined, 'no longer the crane\'s drop');
    assert.equal(landings.length, 0, 'a snatched load never lands as the crane\'s drop');
    // The stolen load is the pilot's: the crane never melts a billet on a line, and keeps delivering.
    at(45);
    assert.equal(load.alive, true, 'a load on the line is never taken back');
    assert.equal(reclaimed.length, 0);
    assert.equal(live().length, 2, 'the trolley brings the next load anyway');
    at(45 + FOUNDRY_CRANE.travelS + FOUNDRY_CRANE.holdS - FOUNDRY_CRANE.warnS);
    assert.equal(warnings.length, 2);
    sim.bus.emit('run:waveCleared', { wave: 24 });
    assert.equal(live().length, 0);
    assert.notEqual(line.state, 'active');
  } finally { sim.dispose(); }
});

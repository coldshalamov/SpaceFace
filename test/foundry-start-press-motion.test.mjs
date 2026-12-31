import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial, Ray, Scene, Vector3 } from 'three';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { crusherPhase } from '../src/data/arenaModuleLibrary.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { planArenaFurnitureFrame, planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { createFoundrySet, FOUNDRY_DECK_Y } from '../src/render/arenaSets/foundrySet.js';
import { createFoundryStartPressMotion, sampleFoundryStartPressMotion } from '../src/render/arenaSets/foundryStartPressMotion.js';
import { render } from '../src/render/renderer.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';

const hall = planFoundryHall({ at: { x: 540, z: -300 } });
const toy = planFoundryToys({ phase: 'idle', at: hall.at, lane: { x: 1, z: 0 },
  across: { x: 0, z: 1 }, spin: 0, wave: 1, seed: 4242, hall }).find(row => row.ram);

test('press spill follows the installed lamp across late samples, shortened trips and steady warnings', () => {
  const frame = {};
  for (const clock of [null, { originS: 17, tellS: .35, surgeS: .6 }]) {
    const start = clock?.originS ?? toy.firstWarningDelayS;
    const at = (age, options) => sampleFoundryStartPressMotion(toy, start + age, options, frame, clock);
    assert.equal(at(.22).lamp, 'off');
    assert.equal(frame.warningLight, 0);
    assert.ok(at(.08).warningLight > .45);
    assert.equal(at(.22).warningLight, 0);
    assert.equal(at(.22, { motionReduce: true }).warningLight, .85);
    assert.equal(at(.22, { flashReduce: true }).warningLight, .85);
    assert.equal(at((clock?.tellS ?? toy.cycle.warningS) + .1).warningLight, 0);
  }
  assert.equal(sampleFoundryStartPressMotion(null, 0, null, frame).warningLight, 0);
});

test('the ram shares the opening delay and surge with the installed crusher and supports steady warnings', () => {
  const scratch = {};
  const at = (time, options) => sampleFoundryStartPressMotion(toy, time, options, scratch);
  const dropAt = (time, expected, why = `ram drop at ${time}s`) => {
    const drop = at(time).dropWu;
    assert.ok(Math.abs(drop - expected) < 1e-6, `${why}: ${drop}, expected ${expected}`);
  };

  assert.equal(at(11.99).phase, 'calm');
  assert.equal(at(11.99).lamp, 'amber');
  assert.equal(at(12).phase, 'warning');
  assert.equal(at(12).lamp, 'red');
  assert.equal(at(12.2).lamp, 'off');
  assert.equal(at(12.2, { flashReduce: true }).lamp, 'red');
  assert.equal(at(12.2, { motionReduce: true }).lamp, 'red');
  assert.equal(at(12.2, { motionReduce: true }).dropWu, 0);

  // Through the warning the ram cocks up a tooth at 0, 1/3 and 2/3, and holds.
  dropAt(12.2, -1);
  dropAt(12.6, -2);
  dropAt(13.4, -3);
  // Then it drops from the top tooth under gravity in 50 ms and bounces once off the die.
  dropAt(13.5, -3);
  dropAt(13.525, 5.25);
  dropAt(13.56, 29.4);
  dropAt(13.58, 28.8);
  dropAt(13.62, 30);
  dropAt(13.9, 30);
  dropAt(14.2, 30);
  dropAt(14.5, 30);
  assert.equal(at(14.5).lamp, 'off');
  dropAt(14.6, 22.5, 'the ratchet holds its first tooth; a straight lift would still be at 25');
  dropAt(14.65, 22.5);
  dropAt(14.75, 15, 'the ratchet holds its second tooth; a straight lift would still be at 17.5');
  dropAt(14.8, 15);
  dropAt(15.1, 0);
  assert.equal(at(15.11).lamp, 'amber');
  assert.equal(at(13.5, { motionReduce: true }).dropWu, 30, 'seeking back uses the current simulation phase');
  assert.equal(sampleFoundryStartPressMotion(null, 14.2, null, scratch).lamp, 'off');
});

test('the visible tell follows the trap clock: the lamp and ram read the same short stroke', () => {
  // R13-6: the sim's trap receipt restarted the cycle at machine-elapsed 20 with the trap's
  // 0.35 s tell and 0.6 s surge. The visual sampler must read that same clock, not the ambient
  // metronome, or the room kills before the player ever sees the press move.
  const clock = { originS: 20, tellS: 0.35, surgeS: 0.6 };
  const scratch = {};
  const at = (elapsed, clk = clock) => sampleFoundryStartPressMotion(toy, elapsed, null, scratch, clk);
  assert.equal(at(19.99).phase, 'calm', 'before the trap stamp the press rests');
  assert.equal(at(20.0).phase, 'warning', 'the tell opens at the trap stamp');
  assert.equal(at(20.0).lamp, 'red', 'the warning lamp lights on the tell');
  assert.equal(at(20.2).phase, 'warning', 'still warning inside 0.35 s');
  assert.equal(at(20.36).phase, 'surge', 'the visible surge starts at 0.35 s, not the ambient 1.5 s');
  assert.ok(at(20.4).dropWu > 0, 'the ram travels on the trap stroke');
  assert.ok(Math.abs(at(20.47).dropWu - 30) < 1e-6,
    'the compressed short stroke still meets the bed before it rises');
  assert.equal(at(20.9).phase, 'surge');
  assert.equal(at(20.96).phase, 'calm', 'the visible stroke ends at 0.35 + 0.6 s');
  // Without the clock the same instant reads the ambient cycle — the pre-trap behaviour.
  const plain = {};
  assert.equal(sampleFoundryStartPressMotion(toy, 20.36, null, plain).phase, 'warning',
    'the ambient cycle is still in its long tell at the same instant');
});

test('the renderer machine-clock receipt routes a trap stroke without moving the hall epoch', () => {
  const calls = [];
  const owner = {
    _foundryArenaToyInstall: { foundryMachineStartedAt: null },
    _foundrySet: {
      startMachines(startedAt) { calls.push(['start', startedAt]); },
      trapMachineClock(...args) { calls.push(['trap', ...args]); },
    },
  };
  assert.equal(render._onFoundryMachineClock.call(owner, { startedAt: 10 }), true);
  assert.equal(owner._foundryArenaToyInstall.foundryMachineStartedAt, 10);
  const trapReceipt = { startedAt: 30, trapTellS: 0.35, trapSurgeS: 0.6, machineStartedAt: 10, pressId: 'foundry_start_press' };
  const projected = projectBridgeEvent('foundry:machineClock', trapReceipt);
  assert.equal(projected.dropped, false, projected.hits?.path);
  assert.deepEqual(projected.flat, trapReceipt, 'the worker bridge carries the whole trap clock receipt');
  assert.equal(render._onFoundryMachineClock.call(owner, projected.flat), true);
  assert.deepEqual(calls, [
    ['start', 10],
    ['trap', 30, 0.35, 0.6, 10, 'foundry_start_press'],
  ], 'the trap receipt reaches only the press clock; it never restarts the hall machines');
  assert.equal(owner._foundryArenaToyInstall.foundryMachineStartedAt, 10,
    'the install keeps the untouched machine epoch for any later set rebind');
  assert.equal(render._onFoundryMachineClock.call(owner, { startedAt: Number.NaN }), false);
  assert.equal(calls.length, 2);
});

test('the slot binding lowers only the authored anvil instance and drives its two lamps', () => {
  const geometry = new BoxGeometry();
  const material = new MeshBasicMaterial();
  const ramMesh = new InstancedMesh(geometry, material, 2);
  const lampMesh = new InstancedMesh(geometry, material, 3);
  try {
    const raised = new Matrix4().makeRotationY(Math.PI / 2).scale(new Vector3(92, 6, 24));
    raised.setPosition(toy.anvil.x - hall.at.x, 36, toy.anvil.z - hall.at.z);
    ramMesh.setMatrixAt(1, raised);
    const motion = createFoundryStartPressMotion({ ramMesh, ramIndex: 1, lampMesh, firstLampIndex: 1 });
    const matrix = new Matrix4();
    const color = new Color();
    motion.update(toy, 13.7, { motionReduce: true });
    ramMesh.getMatrixAt(1, matrix);
    assert.deepEqual(new Vector3().setFromMatrixPosition(matrix).toArray(),
      [toy.anvil.x - hall.at.x, 6, toy.anvil.z - hall.at.z]);
    assert.deepEqual(new Vector3().setFromMatrixScale(matrix).toArray(), [92, 6, 24]);
    for (const i of [1, 2]) {
      lampMesh.getColorAt(i, color);
      assert.equal(color.getHex(), 0xff3025);
    }
    motion.update(null, 14.5);
    ramMesh.getMatrixAt(1, matrix);
    assert.equal(matrix.elements[13], 36);
    lampMesh.getColorAt(1, color);
    assert.equal(color.getHex(), 0);
  } finally {
    ramMesh.dispose();
    lampMesh.dispose();
    geometry.dispose();
    material.dispose();
  }
});

function captureFoundryInstall(wave) {
  const seed = 4242;
  const ruleset = 'swarm';
  const arenaId = FOUNDRY_ARENA_ID;
  const state = createGameState(seed);
  state.mode = 'flight';
  state.simTime = 40;
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset, seed }), { arenaId, wave, phase: 'wave_intro' });
  const helpers = {
    spawnEntity(spec) {
      const entity = { ...spec, id: state.nextEntityId++, alive: true, pos: { ...spec.pos } };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  state.playerId = helpers.spawnEntity({ type: 'ship', team: 0, pos: hall.start, radius: 6 }).id;
  const bus = createBus();
  const arena = Object.create(survivalArena);
  let payload;
  let hallBuilt;
  let hallReleased;
  bus.on('survivalArena:installed', receipt => { payload = receipt; });
  bus.on('survivalArena:hallBuilt', receipt => { hallBuilt = receipt; });
  bus.on('survivalArena:hallReleased', receipt => { hallReleased = receipt; });
  arena.init({ state, bus, helpers, registry: { get: () => null } });
  const plan = planWave({ seed, ruleset, arenaId, wave });
  assert.notEqual(plan.ok, false);
  bus.emit('run:wavePlanned', { wave, plan, tick: 2400 });
  arena.destroy();

  assert.ok(payload);
  const projected = projectBridgeEvent('survivalArena:installed', payload);
  assert.equal(projected.dropped, false, projected.hits?.path);
  const install = structuredClone(projected.flat);
  assert.equal(install.installedAtSim, state.simTime);
  assert.deepEqual(install.roomSpec.at, hall.at);
  assert.deepEqual(structuredClone(projectBridgeEvent('survivalArena:hallBuilt', hallBuilt).flat)?.at, hall.at);
  assert.ok(structuredClone(projectBridgeEvent('survivalArena:hallReleased', hallReleased).flat)?.solids > 0);
  return { state, payload, install };
}

test('the Round 4 press warns before the measured approach and keeps its seven-second cycle', () => {
  const { payload, install } = captureFoundryInstall(4);
  const authority = payload.toySpecs.find(row => row.id === 'foundry_start_press_ram');
  const picture = install.toySpecs.find(row => row.id === authority.id);
  const motion = {};
  for (const [elapsed, phase] of [[16.49, 'calm'], [16.5, 'warning'], [17.99, 'warning'],
    [18, 'surge'], [18.65, 'surge'], [19, 'calm'], [23.5, 'warning']]) {
    assert.equal(crusherPhase(authority, elapsed).phase, phase, `authority at ${elapsed}s`);
    assert.equal(sampleFoundryStartPressMotion(picture, elapsed, null, motion).phase, phase, `lamps at ${elapsed}s`);
  }
});

/** An open press parks its strike face at zero size and shows the four rim boxes instead (row 22 on for the start press). */
function faceParked(ram, index) {
  const pose = new Matrix4();
  ram.getMatrixAt(index, pose);
  return pose.elements[0] === 0;
}

test('the ordinary Foundry round-one install drives the ram and warning lamps across the event bridge', async () => {
  const { install } = captureFoundryInstall(1);
  const ramToy = install.toySpecs.find(row => row.id === 'foundry_start_press_ram');
  assert.deepEqual(ramToy, toy);

  const set = createFoundrySet(new Scene());
  try {
    await set.ready;
    const ram = set.root.getObjectByName('Foundry press rams');
    const lamps = set.root.getObjectByName('Foundry press lamps');
    const open = () => faceParked(ram, 0);
    const fixedLamps = set.root.getObjectByName('Foundry work-lamp lenses');
    assert.equal(open(), true, 'the open frame and adjacent crusher share the existing instanced draw');
    assert.equal(lamps.count, 44);
    const matrix = new Matrix4();
    const color = new Color();
    const seat = (mesh, index) => {
      mesh.getMatrixAt(index, matrix);
      return new Vector3().setFromMatrixPosition(matrix);
    };
    const lampSeats = [0, 1, 2, 3].map(i => seat(lamps, i));
    for (let i = 0; i < fixedLamps.count; i++) {
      assert.ok(lampSeats.every(lamp => !lamp.equals(seat(fixedLamps, i))), 'existing fixed lenses do not double the warning lamps');
    }
    lamps.getColorAt(0, color);
    assert.equal(color.getHex(), 0, 'an uninstalled press starts dark');
    set.center.x = hall.at.x;
    set.center.z = hall.at.z;
    set.installArenaToys(install.toySpecs, install.installedAtSim);
    // A pilot-height sightline through the press throat. The press moved from hall-local
    // (250, 260) quarter-turned to (0, 430) throat-up (CX-181 §1), so the captured line is
    // rebuilt against the new seat: it passes through the open frame's centre hole and is
    // filled by the raised full strike face.
    const eye = new Vector3(hall.at.x - 10, 20, hall.at.z + 386);
    const ship = new Vector3(hall.at.x, 0, hall.at.z + 466);
    const sightline = new Ray(eye, ship.sub(eye).normalize());
    const rayHitsRam = () => {
      ram.updateWorldMatrix(true, false);
      for (let i = 0; i < ram.count; i++) {
        ram.getMatrixAt(i, matrix);
        const bounds = ram.geometry.boundingBox.clone().applyMatrix4(matrix.premultiply(ram.matrixWorld));
        if (sightline.intersectsBox(bounds)) return true;
      }
      return false;
    };
    set.frame(30, null, { simTime: 51.99, motionReduce: true, flashReduce: true });
    assert.equal(seat(ram, 22).y - FOUNDRY_DECK_Y, 33, 'wall elapsed time cannot advance a paused ram');
    assert.equal(rayHitsRam(), false, 'the raised frame leaves the captured pilot sightline open');
    set.frame(0, null, { simTime: 53.2, motionReduce: true, flashReduce: true });
    assert.equal(rayHitsRam(), false, 'the same fly-through stays readable through the main warning');
    set.frame(0, null, { simTime: 53.4, motionReduce: true, flashReduce: true });
    assert.equal(open(), false, 'the full slab restores before the stroke, in the same draw');
    assert.equal(rayHitsRam(), true, 'the unchanged full strike face fills the formerly obstructed ray');
    set.frame(0, null, { simTime: 53.5, motionReduce: true, flashReduce: true });
    assert.deepEqual(ram.localToWorld(seat(ram, 0)).toArray(), [ramToy.anvil.x, FOUNDRY_DECK_Y + 3, ramToy.anvil.z]);
    ram.getMatrixAt(0, matrix);
    assert.deepEqual(new Vector3().setFromMatrixScale(matrix).toArray(), [92, 6, 38], 'the strike keeps the original full footprint');
    lamps.getColorAt(1, color);
    assert.equal(color.getHex(), 0xff3025);
    set.frame(0, null, { simTime: 54.5, motionReduce: true, flashReduce: true });
    assert.equal(open(), true);
    assert.equal(rayHitsRam(), false, 'the calm reopens the captured sightline');
    set.installArenaToys([], null);
    assert.equal(seat(ram, 22).y - FOUNDRY_DECK_Y, 33);
    lamps.getColorAt(1, color);
    assert.equal(color.getHex(), 0);
  } finally { set.dispose(); }
});

test('the installed Foundry set renders the trap tell and compressed drop in the ordinary press batch', async () => {
  const { install } = captureFoundryInstall(1);
  const set = createFoundrySet(new Scene());
  try {
    await set.ready;
    set.center.x = hall.at.x;
    set.center.z = hall.at.z;
    const machineEpoch = install.installedAtSim;
    set.installArenaToys(install.toySpecs, install.installedAtSim, machineEpoch);
    set.trapMachineClock(machineEpoch + 20, 0.35, 0.6, machineEpoch);

    const ram = set.root.getObjectByName('Foundry press rams');
    const lamps = set.root.getObjectByName('Foundry press lamps');
    const open = () => faceParked(ram, 0);
    const matrix = new Matrix4();
    const color = new Color();
    const frameAt = machineElapsed => set.frame(0, null, {
      simTime: machineEpoch + machineElapsed, flashReduce: true,
    });
    const yOf = index => { ram.getMatrixAt(index, matrix); return matrix.elements[13]; };
    const lampHex = index => { lamps.getColorAt(index, color); return color.getHex(); };

    frameAt(20.2);
    assert.equal(lampHex(0), 0xff3025, 'the short tell lights the press lamps');
    assert.equal(open(), true, 'the throat stays open through the readable part of the tell');
    assert.ok(Math.abs((yOf(22) - FOUNDRY_DECK_Y) - 35) < 1e-4,
      `the drawn ram has ratcheted up two teeth (height above deck ${(yOf(22) - FOUNDRY_DECK_Y).toFixed(3)})`);
    frameAt(20.3);
    assert.equal(open(), false, 'the strike face closes in the last beat before the drop');
    frameAt(20.47);
    assert.equal(open(), false, 'the strike face stays down into the trap surge');
    assert.ok(Math.abs((yOf(0) - FOUNDRY_DECK_Y) - 3) < 1e-4,
      `the 0.6 s trap stroke meets the bed (height above deck ${(yOf(0) - FOUNDRY_DECK_Y).toFixed(3)})`);
    assert.equal(lampHex(0), 0xff3025, 'the lamps hold red through the drop');
    assert.equal(lampHex(3), 0, 'the trap clock is not leaked into the central press');
    frameAt(20.96);
    assert.equal(lampHex(0), 0, 'safe return begins with the danger lamps off');
    frameAt(21.56);
    assert.equal(open(), true, 'the frame reopens after the safe return');
    assert.ok(Math.abs((yOf(22) - FOUNDRY_DECK_Y) - 33) < 1e-4, 'the ram is raised again in calm');
    assert.equal(lampHex(0), 0xffa13b, 'calm returns to the amber standby lamp');

    // A second trap can trip while the ram is still climbing out of the stroke before it.
    set.trapMachineClock(machineEpoch + 30, 0.35, 0.6, machineEpoch);
    const heightAt = elapsed => { frameAt(elapsed); return yOf(open() ? 22 : 0) - FOUNDRY_DECK_Y; };
    heightAt(30.5);
    const climbing = heightAt(31.05);
    assert.ok(climbing > 3 && climbing < 33, `the ram is part way up (${climbing.toFixed(3)})`);
    set.trapMachineClock(machineEpoch + 31.06, 0.35, 0.6, machineEpoch);
    const tripped = heightAt(31.06);
    assert.ok(Math.abs(tripped - climbing) < 1e-4,
      `a new trap does not jump the ram to the top (${climbing.toFixed(3)} to ${tripped.toFixed(3)})`);
    assert.equal(open(), false, 'the face stays closed while the ram is still below its seat');
    const hauling = heightAt(31.09);
    assert.ok(hauling > tripped && hauling < 34, `the first tooth hauls it up (${hauling.toFixed(3)})`);
    assert.ok(Math.abs(heightAt(31.06 + 0.35 / 3) - 34) < 0.01, 'it arrives on the first tooth and ratchets on from there');
    assert.equal(open(), true, 'the throat opens once the ram is up');
  } finally { set.dispose(); }
});

test('all twenty shop throats show a ship below the raised ram until the face closes for the stroke', async t => {
  const { install } = captureFoundryInstall(1);
  const shop = install.toySpecs.filter(row => row.shop);
  assert.equal(shop.length, 20);
  const set = createFoundrySet(new Scene());
  t.after(() => set.dispose());
  await set.ready;
  Object.assign(set.center, hall.at);
  set.installArenaToys(install.toySpecs, install.installedAtSim);
  const rams = set.root.getObjectByName('Foundry press rams');
  const pose = new Matrix4();
  // Trace through actual instance bounds. The underside of a raised ram is
  // above the flight plane. A hit on a rim beside the hull is the control.
  const bounds = () => {
    rams.updateWorldMatrix(true, false);
    const boxes = [];
    for (let i = 0; i < rams.count; i++) {
      rams.getMatrixAt(i, pose);
      if (pose.elements[0] !== 0) boxes.push(rams.geometry.boundingBox.clone().applyMatrix4(pose.premultiply(rams.matrixWorld)));
    }
    return boxes;
  };
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0));
  for (const first of new Set(shop.map(row => row.firstWarningDelayS))) {
    const beat = shop.filter(row => row.firstWarningDelayS === first);
    const { warningS, surgeS } = beat[0].cycle;
    for (const [dt, closed] of [[-0.1, false], [warningS * 0.75, false],
      [warningS - 0.08, true], [warningS + 0.3, true], [warningS + surgeS + 0.7, false]]) {
      set.frame(0, null, { simTime: install.installedAtSim + first + dt, motionReduce: true });
      const boxes = bounds();
      for (const { pressId, anvil, dir } of beat) {
        const hit = (along, across) => {
          ray.origin.set(anvil.x + along * dir.x - across * dir.z, 120, anvil.z + along * dir.z + across * dir.x);
          return boxes.some(box => ray.intersectsBox(box));
        };
        for (const offset of [-6, 0, 6]) assert.equal(hit(offset, offset), closed, pressId + ' at ' + dt);
        assert.ok(hit(16, 0) && hit(0, 43), pressId + ' keeps both sides of the casting');
      }
    }
  }
});

test('the permanent central press reserves its two columns and throat from all three bank plates', () => {
  const press = hall.presses.find(row => row.id === 'foundry_crusher_press');
  assert.deepEqual(press.local, { x: 348, z: 0 });
  assert.equal(press.yaw, 1);
  const columns = hall.solids.filter(row => row.pressId === press.id);
  assert.equal(columns.length, 2);
  const minX = Math.min(...columns.map(row => row.pos.x - row.halfX));
  const maxX = Math.max(...columns.map(row => row.pos.x + row.halfX));
  const minZ = Math.min(...columns.map(row => row.pos.z - row.halfZ));
  const maxZ = Math.max(...columns.map(row => row.pos.z + row.halfZ));
  for (const wave of [1, 10]) {
    for (let seed = 1; seed <= 200; seed++) {
      const { lane, across, spin } = planArenaFurnitureFrame({ seed, wave, laneGate: 'front' });
      const plates = planFoundryToys({ phase: 'idle', at: hall.at, lane, across, spin, seed, wave, hall })
        .filter(row => row.kind === 'plate');
      assert.equal(plates.length, 3);
      for (const plate of plates) {
        const dx = Math.max(0, minX - plate.pos.x, plate.pos.x - maxX);
        const dz = Math.max(0, minZ - plate.pos.z, plate.pos.z - maxZ);
        assert.ok(Math.hypot(dx, dz) >= plate.radius, `round ${wave}, seed ${seed}, ${plate.id} clears the press`);
      }
    }
  }
});

test('round ten binds the central press to its own crusher cycle in the shared batches', async () => {
  const { install } = captureFoundryInstall(10);
  const crusher = install.toySpecs.find(row => row.id === 'foundry_crusher');
  assert.equal(crusher.pressId, 'foundry_crusher_press');
  assert.deepEqual(crusher.pos, { x: hall.at.x + 330, z: hall.at.z });
  assert.deepEqual(crusher.anvil, { x: hall.at.x + 366, z: hall.at.z });
  assert.deepEqual(crusher.cycle, { warningS: 2, surgeS: 3.5, calmS: 6.5 });
  assert.equal(crusher.strength, 720);
  const previous = captureFoundryInstall(9).install;
  assert.equal(previous.toySpecs.some(row => row.pressId === crusher.pressId), false);

  const set = createFoundrySet(new Scene());
  try {
    await set.ready;
    set.center.x = hall.at.x;
    set.center.z = hall.at.z;
    const rams = set.root.getObjectByName('Foundry press rams');
    const lamps = set.root.getObjectByName('Foundry press lamps');
    const matrix = new Matrix4();
    const color = new Color();
    const elapsed = relative => set.frame(0, null, { simTime: install.installedAtSim + relative, motionReduce: true });
    const yOf = index => { rams.getMatrixAt(index, matrix); return matrix.elements[13]; };

    set.installArenaToys(install.toySpecs, install.installedAtSim, install.installedAtSim - 12);
    set.pressSpoke(crusher.pressId); // the sim has run it: it no longer waits for the room to open
    elapsed(1.75);
    assert.equal(yOf(0), FOUNDRY_DECK_Y + 3, 'the start press is already down');
    assert.equal(yOf(1), FOUNDRY_DECK_Y + 33, 'the central press is still warning');
    elapsed(2.75);
    assert.equal(yOf(22), FOUNDRY_DECK_Y + 33, 'the start press is already calm');
    rams.getMatrixAt(1, matrix);
    assert.deepEqual(rams.localToWorld(new Vector3().setFromMatrixPosition(matrix)).toArray(),
      [crusher.anvil.x, FOUNDRY_DECK_Y + 3, crusher.anvil.z]);
    lamps.getColorAt(3, color);
    assert.equal(color.getHex(), 0xff3025);

    set.installArenaToys(previous.toySpecs, previous.installedAtSim);
    assert.equal(yOf(1), FOUNDRY_DECK_Y + 33);
    lamps.getColorAt(3, color);
    assert.equal(color.getHex(), 0, 'the central press immediately goes dark on a round without its toy');
  } finally { set.dispose(); }
});

test('only the press about to fire heats its bed: static beds stay cold, the start press climbs red through its warning, goes white on the stroke and cools as the ram lifts', async () => {
  const { install } = captureFoundryInstall(1);
  const set = createFoundrySet(new Scene());
  try {
    await set.ready;
    set.center.x = hall.at.x;
    set.center.z = hall.at.z;
    const machineEpoch = install.installedAtSim;
    set.installArenaToys(install.toySpecs, install.installedAtSim, machineEpoch);
    const heat = set.root.getObjectByName('Foundry live hearth and mouths');
    const { position, color: painted } = heat.geometry.attributes;
    const frameAt = machineElapsed => set.frame(0, null, { simTime: machineEpoch + machineElapsed, flashReduce: true });
    // The heat under each press bed: the thin glow slab across the bed's open slats, just over the deck.
    // A bed row's vertices carry baked gains (near-zero at the grate edges), so the first vertex in
    // the box is not representative; pick each bed's vertex by its colour change between a cold
    // frame and the start press's stroke frame. Static baked colours in the box never change.
    const inBox = (press, i) => Math.abs(position.getX(i) - press.local.x) < 62
      && Math.abs(position.getZ(i) - press.local.z) < 62 && position.getY(i) < FOUNDRY_DECK_Y + 0.3;
    const bedRow = new Map();
    const snaps = [6, 12.2, 13.3, 13.9, 14.7, 15.5, 18, 21].map(t => { frameAt(t); return painted.array.slice(); });
    for (const press of hall.presses) {
      let best = -1, bestRange = -1;
      for (let i = 0; i < position.count; i++) {
        if (!inBox(press, i)) continue;
        let range = 0;
        for (let c = 0; c < 3; c++) {
          let lo = Infinity, hi = -Infinity;
          for (const s of snaps) { const v = s[i * 3 + c]; if (v < lo) lo = v; if (v > hi) hi = v; }
          range += hi - lo;
        }
        if (range > bestRange) { bestRange = range; best = i; }
      }
      if (best >= 0) bedRow.set(press.id, best);
    }
    assert.equal(bedRow.size, 30, 'every one of the 30 press beds has its heat row');
    const glowOf = id => new Color().fromBufferAttribute(painted, bedRow.get(id));
    const idle = [...bedRow.keys()].filter(id => id !== 'foundry_start_press');
    frameAt(6);
    const cold = glowOf('foundry_start_press');
    assert.ok(cold.r < 0.03 && cold.g < 0.01 && cold.b < 0.01, 'a press at rest is cold steel: at most a faint seam in its gaps');
    // Press-shop presses run their own cycles (d4ed58c186: a press bed "heats only on its
    // own stroke"), so another press may sit in its own faint warning while the start press
    // warns. What must never happen is an idle bed hotter than the firing press's own bed
    // at that instant, or white-hot while the start press is only warning.
    const othersFaint = (firing) => idle.every(id => {
      const g = glowOf(id);
      return g.getHex() !== 0xffefd2 && g.r <= firing.r;
    });

    frameAt(6);
    assert.ok(glowOf('foundry_start_press').equals(cold), 'the start press waits cold between strokes');
    frameAt(12.2);
    const early = glowOf('foundry_start_press');
    assert.ok(early.r > 10 * cold.r, 'its warning heats the bed red');
    frameAt(13.3);
    const late = glowOf('foundry_start_press');
    assert.ok(late.r > early.r && late.g > early.g, 'the heat climbs through the warning');
    assert.ok(othersFaint(late), 'no idle bed is hotter than the firing press’s own warning bed, and none is white-hot');
    frameAt(13.9);
    // The surge colour is GRATE_GLOW_HEX.surge scaled by the vertex's baked gain (which the
    // range pick maximises, and which can exceed 1), so assert the white-hot channels, not
    // the unscaled hex.
    const white = glowOf('foundry_start_press');
    assert.ok(white.r > 0.9 && white.g > 0.75 && white.b > 0.45, 'white-hot on the stroke');
    frameAt(14.7);
    const cooling = glowOf('foundry_start_press');
    assert.ok(cooling.r > 4 * cold.r && cooling.r < late.r, 'the bed cools as the ram lifts off it');
    frameAt(15.5);
    assert.ok(glowOf('foundry_start_press').equals(cold), 'and is cold again once the ram is home');
    // No idle-bed assertion here: at 15.5s other press-shop presses are mid-stroke on their
    // own cycles (foundry_obstacle_130/142 are white-hot then), which is their own firing.
  } finally { set.dispose(); }
});

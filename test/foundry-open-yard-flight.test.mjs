import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { physics } from '../src/core/physics.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { foundryFurnitureShape } from '../src/data/foundryFurniture.js';
import { foundryPlateShape } from '../src/data/foundryPlate.js';
import { POWERED_CONVEYOR_RULESET, POWERED_CONVEYOR_DEMO_TICKS } from '../src/data/survivalMutators.js';
import { input } from '../src/systems/input.js';
import { fields } from '../src/systems/fields.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { combat } from '../src/systems/combat.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { runSession } from '../src/systems/runSession.js';
import { BLOCK_RULESET, survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { dominantGate, planArenaInstall, survivalArena } from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';

const seed = 4242, arenaId = 'helios_core';
const systems = [input, physics, fields, flightV3, tetherGameplay, combat, masslineThrow, collisionConsequences,
  masslineImpacts, spawnBudget, runSession, survivalRun, survivalWave, survivalArena];

function prepare(t, { block = false, rot = -Math.PI / 2, hull = 'ship_kestrel', chase = false } = {}) {
  const sim = createSimulation({ seed, systems: block ? [survivalArena, fields, physics] : systems });
  const { state, bus } = sim;
  const native = sim.registry.get('physics');
  t.after(() => { native._disableSg02DynamicAuthority(); sim.dispose(); });
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.steeringView = chase ? 'racing' : 'overhead';
  state.mode = 'loading';
  state.ui.screenStack = [];
  const pilot = sim.spawn(makeShipEntitySpec(hull, {
    isPlayer: true, player: state.player, team: 0, pos: { x: 0, z: 0 }, rot,
    fittings: fittingsFromDefaultModules(hull, ['wpn_pulse_laser_s']),
  }));
  state.playerId = pilot.id;
  const hits = [], messages = [];
  bus.on('physics:impact', e => hits.push({ ...e }));
  bus.on('toast', e => { if (e.text?.startsWith('Conveyor')) messages.push(e.text); });
  return { state, bus, sim, native, pilot, hits, messages };
}

async function conveyor(t, opts) {
  const rig = prepare(t, opts);
  const { state, bus, sim, native } = rig;
  bus.emit('run:beginRequested', { kind: 'survival', seed, arenaId, ruleset: POWERED_CONVEYOR_RULESET });
  bus.emit('run:loadoutReady', {});
  bus.emit('run:openingPrepareRequested', {});
  state.mode = 'flight';
  bus.emit('run:waveIntroComplete', {});
  assert.equal(state.run.phase, 'wave_intro');
  assert.ok(await native.prepareBackend(state));
  const stone = state.entityList.find(e => e.data?.conveyorWorkpiece);
  const bank = state.entityList.find(e => e.data?.roomToyId === 'foundry_plate_1');
  const send = event => sim.registry.get('input').ingestLaneDomEvent(event);
  send({ type: 'viewport', width: 1280, height: 720 });
  const down = (code, point) => send(flightKeyDownDescriptor(state, { code }, () => point));
  const up = code => send(flightKeyUpDescriptor({ code }));
  const step = (n = 1) => sim.runTicks(n);
  return { ...rig, stone, bank, send, down, up, step };
}

function between(a, b) {
  return e => e.aId === a.id && e.bId === b.id || e.aId === b.id && e.bId === a.id;
}

test('the first surge demonstrates a bank across the fight without shoving the watching pilot', async t => {
  const { state, pilot, hits, messages, bank, stone, step } = await conveyor(t);
  step(POWERED_CONVEYOR_DEMO_TICKS);
  assert.ok(messages.some(s => s.includes('F to rope the stone')));
  assert.equal(state.run.phase, 'active');
  assert.ok(stone.pos.z < 0 && stone.pos.z > bank.pos.z);
  assert.equal(hits.find(between(stone, bank)), undefined);
  step(380);
  const hit = hits.find(between(stone, bank));
  assert.ok(hit?.preSolveClosingSpeed > 15);
  assert.ok(stone.pos.x < 45 && stone.vel.x < -20, 'the deflection reaches the combat lane');
  assert.deepEqual(hits.filter(e => e.playerInvolved), []);
  assert.ok(Math.hypot(pilot.pos.x, pilot.pos.z) < .1);
});

test('the starter can bank the workpiece into an inbound pirate and back clear of the rebound', async t => {
  const { state, bus, sim, stone, pilot, send, down, up, step, bank, hits } = await conveyor(t);
  const damage = [], throws = [];
  bus.on('combat:damage', e => damage.push({ ...e }));
  bus.on('massline:throw', e => throws.push(e.payloadId));
  // Burn beside the stream during the warning. Once the stone passes
  // the start, pull from ahead and cut while backing out of its return.
  step(157);
  down('KeyW'); step(58); up('KeyW');
  down('KeyX'); step(27);
  const pt = { ...stone.pos, active: true,
    screenX: 640 + stone.pos.x - pilot.pos.x, screenY: 360 + stone.pos.z - pilot.pos.z };
  send({ type: 'pointermove', clientX: pt.screenX, clientY: pt.screenY, overFlightCanvas: true });
  send({ type: 'cursorProjection', ...stone.pos, tetherPointer: pt });
  step();
  down('KeyF', pt); step(); up('KeyF');
  down('BracketLeft'); step(12);
  assert.equal(state.player.tether.targetId, stone.id);
  up('KeyX'); up('BracketLeft'); down('KeyS');
  down('KeyF', pt); step(); up('KeyF'); step();
  assert.deepEqual(throws, [stone.id]);
  // The extra hull crosses the shot under its own momentum. From release
  // to impact the native solver and the room's field own both paths.
  const foe = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    team: 1, factionId: 'faction_pirates', pos: { x: 0, z: -210 }, rot: Math.PI / 2,
  }));
  foe.data.ai = { hostileTeams: [0] };
  foe.vel.z = 50;
  step(32); up('KeyS'); step(105);
  const bankHit = hits.find(between(stone, bank)), shipHit = hits.find(between(stone, foe));
  assert.ok(bankHit?.preSolveClosingSpeed > 45 && shipHit?.tick > bankHit.tick);
  assert.ok(damage.some(e => e.targetId === foe.id && e.impactorId === stone.id
    && e.attackerId === pilot.id && e.applied > 0 && e.origin.kind === 'collision'));
  assert.deepEqual(hits.filter(e => e.playerInvolved), []);
});

test('a Mule can leave by the quiet side while the conveyor powers up', async t => {
  const { pilot, hits, down, step } = await conveyor(t, { hull: 'ship_mule', rot: Math.PI });
  step(4); down('KeyW'); step(170);
  assert.ok(pilot.pos.x < -250 && Math.abs(pilot.pos.z) < .1);
  assert.deepEqual(hits.filter(e => e.playerInvolved), []);
});

for (const chase of [false, true]) {
  test('direct flight at the bank ' + (chase ? 'clears it on a Chase climb' : 'meets its face at level'), async t => {
    const { pilot, bank, hits, down, step } = await conveyor(t, { rot: Math.atan2(-128, 114), chase });
    step(4); down(chase ? 'KeyS' : 'KeyW'); step(170);
    if (chase) {
      assert.ok(pilot.pos.x > bank.pos.x + 25 && pilot.pos.z < bank.pos.z - 25 && pilot.pos.y > 60);
      assert.deepEqual(hits.filter(e => e.playerInvolved), []);
    } else assert.ok(hits.some(between(pilot, bank)));
  });
}

test('Block keeps its seeded banks and clears the shutter corners across waves and bearings', () => {
  let moved = 0;
  for (const s of [1, 9, 47, 1234, seed, 91026]) {
    for (let wave = 1; wave <= 10; wave++) {
      const plan = planWave({ seed: s, arenaId, ruleset: BLOCK_RULESET, wave });
      const args = { seed: s, wave, arenaId, arenaPhase: plan.arenaPhase, laneGate: dominantGate(plan) };
      const baseline = planArenaInstall({ ...args, ruleset: 'scored' });
      const block = planArenaInstall({ ...args, ruleset: BLOCK_RULESET });
      const doors = block.toys.filter(toy => toy.kind === 'shutter');
      for (const [i, toy] of block.toys.entries()) {
        const prior = baseline.toys[i];
        if (toy.kind !== 'plate' || !doors.length) {
          assert.deepEqual(toy, prior);
          continue;
        }
        const bank = foundryPlateShape(toy), n = toy.normal;
        for (const door of doors) {
          const dx = door.pos.x - toy.pos.x, dz = door.pos.z - toy.pos.z;
          const { body, scale } = foundryFurnitureShape(door);
          const clearance = Math.hypot(
            Math.max(0, Math.abs(dx * n.x + dz * n.z) - bank.halfDepth),
            Math.max(0, Math.abs(dx * n.z - dz * n.x) - bank.halfWidth),
          );
          assert.ok(clearance > Math.hypot(body.width, body.depth) * scale / 2);
        }
        assert.deepEqual({ ...toy, pos: prior.pos }, prior);
        if (toy.pos.x !== prior.pos.x || toy.pos.z !== prior.pos.z) moved++;
      }
    }
  }
  assert.equal(moved, 1, 'only the intersecting seed 4242 plate is adjusted');
});

test('the wave seven Block shutter opens and returns with no contact kick from the bank', async t => {
  const { state, bus, native, sim, hits } = prepare(t, { block: true });
  state.mode = 'flight';
  const wave = 7, ruleset = BLOCK_RULESET;
  state.run = createRunState({ kind: 'survival', ruleset, seed });
  Object.assign(state.run, { phase: 'wave_intro', arenaId, wave });
  bus.emit('run:wavePlanned', { wave, plan: planWave({ seed, arenaId, wave, ruleset }) });
  assert.ok(await native.prepareBackend(state));
  const door = state.entityList.find(e => e.data?.roomToyId === 'foundry_shutter_a');
  const bank = state.entityList.find(e => e.data?.roomToyId === 'foundry_plate_3');
  const start = { ...door.pos }, travel = () => Math.hypot(door.pos.x - start.x, door.pos.z - start.z);
  sim.runTicks(60);
  assert.ok(travel() < .1);
  state.run.phase = 'active';
  sim.runTicks(270);
  assert.ok(travel() > 90);
  sim.runTicks(470);
  assert.ok(travel() < 2 && Math.abs(door.rot) < .05);
  assert.equal(hits.find(between(door, bank)), undefined);
});

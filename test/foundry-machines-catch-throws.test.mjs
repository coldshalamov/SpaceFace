// fh2 foundry-machines-catch-throws, built on the CX-181 §2 A — one law for the Foundry's killing machine: the start press is a crusher toy
// with a body. A surge and a body centre inside `anvilRadius` is the verdict; the bite is
// `_crushBody`, the same terrain-crumple reading the tenth-round crusher uses, credited to
// whoever set the body moving. The withdrawn draft (a stageKillers stamp on every press plus
// hearth/smelter thermal fields) is gone; these tests pin the law that replaced it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { physics } from '../src/core/physics.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { masslineImpactDamage } from '../src/systems/masslineImpactDamage.js';
import { createRunState } from '../src/core/runState.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { stepCrusher } from '../src/data/arenaModuleLibrary.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { combat } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { SWARM_ROOM_KILL_PAY, killXpFor, survivalRewards } from '../src/systems/survivalRewards.js';

import { InstancedMesh, Matrix4 } from 'three';
import { createFoundryStartPressMotion } from '../src/render/arenaSets/foundryStartPressMotion.js';
import { DT, boot, enterSurge } from './helpers/foundrySurge.mjs';

function reaver(state, id, pos, vel) {
  const enemy = { ...makeEnemySpawnSpec('reaver_pirate', 1, pos), id, alive: true };
  Object.assign(enemy.data, { runCohort: 'survival', runWave: 1 });
  enemy.vel = { x: vel.x, z: vel.z };
  state.entities.set(id, enemy);
  return enemy;
}

test('a moving Foundry Reaver keeps its exit vector and earns one pilot kill after F catches the next body', async t => {
  const sim = createSimulation({ seed: 4, systems: [input, actions, tumbleStates, collisionConsequences,
    physics, combat, tetherGameplay, masslineImpacts, masslineThrow, masslineImpactDamage, survivalRewards] });
  const { state, registry, bus } = sim;
  const system = registry.get('physics');
  t.after(() => { system._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const { start } = planFoundryHall({ at: { x: 700, z: -650 } });
  const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: start, player: state.player }));
  state.playerId = pilot.id;
  const enemy = (kind, x, z, speed) => {
    const spec = makeEnemySpawnSpec(kind, 1, { x: start.x + x, z: start.z + z });
    Object.assign(spec.data, { runCohort: 'survival', runWave: 1 });
    return sim.spawn({ ...spec, vel: { x: speed, z: 0 } });
  };
  const club = enemy('reaver_pirate', -190, 80, 245);
  const victim = enemy('wasp_swarmer', -65, 80, 0);
  const next = enemy('wasp_swarmer', 130, -70, 0);
  const hits = [], whips = [], kills = [], awards = [], releases = [], sounds = [];
  bus.on('physics:impact', p => {
    if ([p.aId, p.bId].includes(club.id) && [p.aId, p.bId].includes(victim.id)) hits.push(p.preSolveClosingSpeed);
  });
  bus.on('tether:whipImpact', p => whips.push(p));
  bus.on('massline:throw', p => releases.push(p));
  bus.on('audio:cue', p => { if (p.id === 'massline.throw') sounds.push(p); });
  bus.on('entity:killed', p => kills.push({ id: p.id, killerId: p.killerId }));
  bus.on('run:awardRequested', p => { if (p.reason === 'kill') awards.push(p); });
  assert.ok(await system.prepareBackend(state, { reset: true }));
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const step = () => sim.step(SIM_DT);
  function tap(body) {
    const point = { ...body.pos, active: true, screenX: 750, screenY: 320 };
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    step();
  }
  step();
  tap(club);
  assert.equal(state.player.tether.targetId, club.id);
  tap(next);
  assert.equal(state.player.tether.active, false);
  assert.equal(releases.length, 1);
  assert.equal(releases[0].payloadId, club.id);
  assert.deepEqual(releases[0].impulses, []);
  assert.ok(Math.abs(releases[0].exitAngle) < 0.01, 'the mouse points away from the Reaver’s actual path');
  assert.equal(sounds.length, 1);
  tap(next);
  assert.equal(state.player.tether.targetId, next.id);
  for (let i = 0; i < 50 && !hits.length; i++) step();
  assert.equal(hits.length, 1);
  assert.equal(whips.length, 1);
  const impact = whips[0];
  assert.equal(impact.targetId, club.id);
  assert.equal(impact.victimId, victim.id);
  assert.equal(impact.slung, true);
  assert.equal(impact.relSpeed, hits[0]);
  assert.equal(impact.momentum, club.physicsBody.mass * hits[0]);
  assert.equal(state.player.masslineImpacts.latest, impact);
  assert.deepEqual(kills, [{ id: victim.id, killerId: pilot.id }]);
  assert.equal(awards.length, 1);
  assert.equal(state.player.tether.targetId, next.id);
});

const STARTS = [
  ['flying in at 700 WU/s', 700, 0],
  ['skidding in at 150 WU/s after a landing', 150, 0],
  ['resting just inside the footprint after a throw', 0, 0],
  ['resting inside the footprint at a different height', 0, 14],
];

for (const [label, speed, height] of STARTS) {
  test(`the press catches a Reaver ${label} and the room pays 2.5x`, (t) => {
    const { state, pilot, room, ram, awards, kills, rewards } = boot();
    t.after(() => rewards.destroy());
    pilot.pos = { x: ram.anvil.x, z: ram.anvil.z - 200 };
    const start = { x: ram.anvil.x, y: height, z: ram.anvil.z - (speed > 0 ? 8 : 0) };
    start.x += ram.anvilRadius * 0.5;
    const body = reaver(state, 7, start, { x: 0, z: speed });
    enterSurge(state, ram);
    recordImpulseProvenance(body, { actorId: pilot.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 900 });
    room._tickToys(DT, state);
    assert.equal(body.alive, false, 'the machine takes him');
    const ramMesh = new InstancedMesh(undefined, undefined, 1);
    const lampMesh = new InstancedMesh(undefined, undefined, 2);
    const seat = new Matrix4().makeTranslation(ram.anvil.x, 30, ram.anvil.z);
    ramMesh.setMatrixAt(0, seat);
    const press = createFoundryStartPressMotion({ ramMesh, lampMesh });
    assert.equal(press.update(ram, 0).heat, 0);
    const strike = press.update(ram, state.simTime);
    assert.equal(strike.lamp, 'red');
    assert.equal(strike.heat, 1);
    const down = new Matrix4();
    ramMesh.getMatrixAt(0, down);
    assert.deepEqual(down.elements.slice(12, 15), [Math.fround(ram.anvil.x), 0, Math.fround(ram.anvil.z)]);
    const version = ramMesh.instanceMatrix.version;
    press.update(ram, state.simTime);
    assert.equal(ramMesh.instanceMatrix.version, version);
    assert.equal(kills[0]?.killerId, pilot.id);
    
    assert.ok(['The arena', 'Thrown mass'].includes(awards[0]?.causePhrase), `a room phrase: ${awards[0]?.causePhrase}`);
    assert.deepEqual(awards.map(row => row.xp), [Math.round(killXpFor(1) * SWARM_ROOM_KILL_PAY)]);
  });
}

test('a Reaver nobody has moved is not killed by the press (R11)', (t) => {
  const { state, pilot, room, ram, kills, rewards } = boot();
  t.after(() => rewards.destroy());
  pilot.pos = { x: ram.anvil.x, z: ram.anvil.z - 200 };
  const idle = reaver(state, 8, ram.anvil, { x: 0, z: 0 });
  enterSurge(state, ram);
  room._tickToys(DT, state);
  assert.equal(idle.alive, true, 'an idle hull is never a free kill');
  assert.equal(kills.length, 0);
});

test('a cone crusher bites a body that rests inside its reach, whatever its height', () => {
  const toy = { id: 'crusher_cone', kind: 'crusher', pos: { x: 0, z: 0 }, anvil: { x: 0, z: -40 },
    radius: 120, strength: 240, dir: { x: 0, z: -1 }, cycle: { warningS: 1, surgeS: 3, calmS: 1 } };
  for (const y of [0, 14]) {
    let body = { pos: { x: 0, y, z: -10 }, vel: { x: 0, z: 0 }, mass: 60, radius: 18 };
    let crushed = false;
    for (let i = 0; i < 180 && !crushed; i++) {
      const next = stepCrusher(toy, body, 1.2 + i * DT, DT);
      body = { ...body, pos: { ...next.pos, y }, vel: next.vel };
      crushed = next.crushed;
    }
    assert.ok(crushed, `a rested hull at height ${y} is carried into the anvil and bitten`);
  }
});

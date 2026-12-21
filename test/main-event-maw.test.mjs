import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { combat } from '../src/systems/combat.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { stampAssistChain } from '../src/combat/impulseKernel.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import * as THREE from 'three';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';
import { ironMawShotLoad, ironMawSlack, updateIronMawFirebox } from '../src/render/ironMawFirebox.js';

const DT = 1 / 60;
function fight(t, arenaId) {
  const sim = createSimulation({ seed: 42, systems: [combat] });
  const { state, bus, helpers } = sim;
  state.mode = 'flight';
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 42 }), phase: 'active', arenaId, wave: 5 };
  const ship = (team, x, z) => sim.spawn({ type: 'ship', team, hull: 680, hullMax: 680, shield: 0,
    radius: team ? 28 : 5, mass: 100, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, data: {} });
  const player = ship(0, 30, 155), boss = ship(1, 0, 0);
  state.playerId = player.id;
  noteSwarmPilotAction(state);
  const owner = createProductionCapitalBossEncounters();
  owner.init({ state, bus, helpers, registry: sim.registry });
  t.after(() => { owner.destroy(); sim.dispose(); });
  const warnings = [], attacks = [];
  const acts = [], callouts = [];
  bus.on('capitalBoss:actChanged', c => acts.push(c));
  bus.on('swarm:announce', c => { if (c.kind === 'bossact') callouts.push(c); });
  bus.on('capitalBoss:telegraph', c => warnings.push(c));
  bus.on('capitalBoss:attack', c => attacks.push(c));
  const plan = planWave({ seed: 42, mode: 'swarm', wave: 5, arenaId });
  bus.emit('capitalBoss:start', { fightId: 'swarm:w5', mode: 'swarm', wave: 5,
    bossId: boss.id, targetId: player.id, encounterId: plan.swarm.bossScoreId });
  const view = { frame: null };
  function until(done) {
    for (let i = 0; i < 600 && !done(); i++) {
      state.tick++; state.simTime += DT;
      owner.update(DT);
      view.frame?.();
    }
    assert.ok(done());
  }
  until(() => warnings.length > 0);
  assert.equal(warnings[0].beatId, 'sounding_shot');
  const rock = sim.spawn({ type: 'asteroid', radius: 6, mass: 16, pos: { x: -12, z: 39 }, vel: { x: 0, z: -600 } });
  rock.prevPos = { x: -12, z: 75 };
  owner.scanSwarmMawIntake(DT);
  assert.equal(warnings.length, 1, 'a drifting offcut does not answer for the pilot');
  stampAssistChain(rock, { rootActorId: player.id, rootVerb: 'tether_throw', startedAt: state.simTime, startedTick: state.tick, hops: 0 });
  owner.scanSwarmMawIntake(DT);
  owner.scanSwarmMawIntake(DT);
  const shot = () => helpers.routeCombatDamage({ attackerId: player.id, targetId: boss.id, origin: { kind: 'weapon' },
    packet: scalarHitToDamagePacket({ damage: 10, damageType: 'kinetic' }) }).rawTotal;
  const plain = shot();
  until(() => attacks.length === 1);
  const record = state.capitalBossEncounters.fights['swarm:w5'];
  until(() => record.phase === 'recovery');
  return { warnings, attacks, player, plain, shot, until, record, bus, acts, callouts, state, boss, view };
}

/** The live jaw driver on a body carrying the published node names. */
function jaw({ state, boss }) {
  const root = new THREE.Group();
  const node = (name) => { const o = new THREE.Object3D(); o.name = name; root.add(o); return o; };
  const left = node('MOTION_MANDIBLE_L');
  const right = node('MOTION_MANDIBLE_R');
  node('SOCKET_Maw_Throat');
  const throat = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ name: 'Material_Emissive_Throat' }));
  root.add(throat);
  const scene = new THREE.Scene();
  bindNocturneScene(scene, { createLight: (id, type, opts) => ({ name: id, position: new THREE.Vector3(),
    intensity: 0, distance: opts.range, dispose() {} }) });
  const host = { scene, state, _meshes: new Map([[boss.id, root]]) };
  const rest = new THREE.Quaternion();
  return { host, frame: () => updateIronMawFirebox(host, DT), fx: () => host._ironMawFirebox,
    open: () => Math.max(left.quaternion.angleTo(rest), right.quaternion.angleTo(rest)),
    glow: () => throat.material.emissiveIntensity };
}

test('the Maw loads over its real warning, slams to fire, and marks a new act once without covering a shot', t => {
  const live = fight(t, 'helios_core');
  const { record, shot, until, view } = live;
  const body = jaw(live);
  view.frame = body.frame;
  until(() => record.phase === 'tell');
  const loads = [];
  until(() => {
    if (record.phase === 'tell') loads.push([body.fx().load, body.open(), body.glow()]);
    return record.phase === 'active';
  });
  assert.ok(loads.length > 60, 'the whole authored warning was drawn');
  for (let i = 1; i < loads.length; i++) assert.ok(loads[i][0] >= loads[i - 1][0], 'the load only builds');
  assert.ok(loads.at(-1)[0] > 0.95, 'fully loaded on the last warned tick');
  assert.ok(loads.at(-1)[2] > loads[Math.floor(loads.length / 2)][2], 'the firebox stokes');
  assert.ok(loads.at(-1)[1] > 0.08 && loads.at(-1)[1] < 0.2, 'cracked, never mistaken for the open mouth');
  until(() => record.phase === 'recovery');
  assert.equal(body.fx().load, 0, 'nothing stays loaded after the shot');

  let accents = 0, before = 0;
  view.frame = () => {
    body.frame();
    const now = body.fx().accent;
    if (now > before) accents++;
    before = now;
    if (record.cast) assert.equal(now, 0, 'a live attack owns the jaw');
  };
  const first = record.actIndex;
  for (let i = 0; i < 64 && record.actIndex === first; i++) {
    shot();
    const tick = record.lastTick;
    until(() => record.lastTick > tick);
  }
  assert.ok(record.actIndex > first);
  assert.equal(accents, 1);
  until(() => record.cast);
  assert.equal(accents, 1, 'the same act never celebrates twice');
  assert.equal(body.fx().accent, 0);
});

test('a countered Maw shot drops the jaw slack and cold', () => {
  const countered = { phase: 'recovery', clock: 300, recovery: { beatId: 'keelbreaker', startedAt: 300, durationTicks: 150, cancelled: true } };
  assert.equal(ironMawSlack(countered), 1);
  assert.equal(ironMawShotLoad(countered), 0, 'no load, so no discharge to imply');
  assert.equal(ironMawSlack({ ...countered, clock: 360 }), 0, 'shut again inside a second');
  assert.equal(ironMawSlack({ ...countered, recovery: { ...countered.recovery, cancelled: false } }), 0);
});

test('the live Maw announces a changed act once and ignores other fights at the same index', t => {
  const { bus, acts, callouts, record, shot, until } = fight(t, 'helios_core');
  assert.equal(callouts.length, 1);
  bus.emit('capitalBoss:actChanged', acts[0]);
  assert.equal(callouts.length, 1);
  const first = record.actIndex;
  for (let i = 0; i < 64 && record.actIndex === first; i++) {
    shot();
    const tick = record.lastTick;
    until(() => record.lastTick > tick);
  }
  assert.ok(record.actIndex > first);
  assert.equal(callouts.length, 2);
  assert.equal(callouts[1].fightId, record.fightId);
  assert.equal(callouts[1].actIndex, record.actIndex);
  const transition = acts.at(-1);
  bus.emit('capitalBoss:actChanged', { ...transition, fightId: 'mission:other' });
  bus.emit('capitalBoss:actChanged', { ...transition });
  assert.equal(callouts.length, 2);
});

test('the Foundry firing seam jams one side only and exposes the hot battery during recovery', t => {
  const { warnings, attacks, player, plain, shot, until, record } = fight(t, 'helios_core');
  assert.equal(warnings.length, 2);
  assert.equal(warnings[1].shapes[0].halfAngle, warnings[0].shapes[0].halfAngle / 2);
  assert.deepEqual(attacks[0].shapes, warnings[1].shapes);
  assert.ok(player.hull < player.hullMax, 'the live half still hits');
  assert.ok(plain > 0);
  assert.equal(shot(), plain * 1.5);
  until(() => record.phase !== 'recovery');
  assert.equal(shot(), plain);
});

for (const arena of ['lagrange_crucible', 'cryo_drift']) test(arena + ' keeps its own champion rules', t => {
  const { warnings, attacks, plain, shot } = fight(t, arena);
  assert.equal(warnings.length, 1);
  assert.deepEqual(attacks[0].shapes, warnings[0].shapes);
  assert.equal(shot(), plain);
});

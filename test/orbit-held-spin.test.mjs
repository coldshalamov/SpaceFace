import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { stepAnchorRelativeOrbitAssist } from '../src/core/flight/orbitAssist.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { physics } from '../src/core/physics.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

function wrap(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

async function flightFixture(t, { direction = 1, aimPilot = false, tethered = true, helmControls = aimPilot, speed = 76 } = {}) {
  const sim = createSimulation({ seed: 47, systems: [input, actions, flightV3, physics, combat, tetherGameplay] });
  const { state, registry } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.controlScheme = helmControls ? 'helm-assist' : 'pilot';
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    team: 0, isPlayer: true, player: state.player, pos: { x: 120, z: 0 },
    rot: direction * Math.PI / 2,
  }));
  const anchor = sim.spawn({
    type: 'payload', pos: { x: 0, z: 0 }, radius: 6, mass: 5000, collides: true,
    physicsBody: { schemaVersion: 1, radius: 6, mass: 5000, inertiaY: 40000,
      dynamic: true, ccd: false, material: 'payload', revision: 0 },
  });
  player.vel.z = direction * speed;
  state.playerId = player.id;
  const physicsSystem = registry.get('physics');
  t.after(() => {
    physicsSystem._disableSg02DynamicAuthority();
    sim.dispose();
  });
  assert.equal(await physicsSystem.prepareBackend(state, {}), true);
  if (tethered) {
    const result = registry.get('actions').kernel.attachments.create({
      defId: 'tether_standard', ownerId: player.id, targetId: anchor.id,
      sourceWorld: { ...player.pos, y: 0 }, targetWorld: { ...anchor.pos, y: 0 },
    });
    assert.equal(result.ok, true, result.reason);
  }
  const helm = registry.get('input');
  const key = (code, pressed) => helm.ingestLaneDomEvent({ type: pressed ? 'keydown' : 'keyup', code, pressed });
  const aim = (angle) => helm.ingestLaneDomEvent({ type: 'cursorProjection',
    x: player.pos.x + Math.cos(angle) * 160, z: player.pos.z + Math.sin(angle) * 160 });
  return { sim, player, anchor, key, helm, aim };
}

for (const direction of [-1, 1]) {
  for (const aimPilot of [false, true]) {
    test(`a held ${direction < 0 ? 'clockwise' : 'counterclockwise'} turn keeps its orbit for 12 seconds (${aimPilot ? 'aim helm' : 'direct turn'})`, async (t) => {
      const { sim, player, anchor, key, helm, aim } = await flightFixture(t, { direction, aimPilot });
      const turn = direction > 0 ? 'ArrowRight' : 'ArrowLeft';
      let parkedAim;
      if (aimPilot) helm.ingestLaneDomEvent({ type: 'pointermove', clientX: 800, clientY: 400 });
      else key(turn, true);
      const samples = [];
      for (let tick = 0; tick < 1080; tick++) {
        if (aimPilot) aim(parkedAim ?? (player.rot + direction * 0.4));
        sim.step(SIM_DT);
        const assist = player._flightFrame.orbitAssist;
        if (assist.targetRadius != null) {
          parkedAim ??= player.rot + direction * 0.4;
          const x = player.pos.x - anchor.pos.x;
          const z = player.pos.z - anchor.pos.z;
          const vx = player.vel.x - anchor.vel.x;
          const vz = player.vel.z - anchor.vel.z;
          const radius = Math.hypot(x, z);
          samples.push({
            tick, radius, targetRadius: assist.targetRadius, rate: (x * vz - z * vx) / (radius * radius),
            targetRate: assist.targetAngularRate, headingError: wrap(player.rot - Math.atan2(direction * x, -direction * z)),
          });
        }
      }
      assert.ok(samples.length >= 960, `held on ${samples.length}/1080 ticks; last result ${JSON.stringify(player._flightFrame.orbitAssist)}`);
      assert.equal(sim.state.input.turnIntentFromAim, aimPilot);
      const settled = samples.slice(-720);
      const first = settled[0];
      assert.equal(settled.at(-1).tick - first.tick, 719, 'hold stays engaged for 12 consecutive seconds');
      assert.equal(Math.sign(first.targetRate), direction);
      assert.equal(sim.state.player.tether.active, true);
      const radiusError = Math.max(...settled.map(s => Math.abs(s.radius / first.targetRadius - 1)));
      const rateError = Math.max(...settled.map(s => Math.abs(s.rate / first.targetRate - 1)));
      const headingError = Math.max(...settled.map(s => Math.abs(s.headingError)));
      assert.ok(radiusError < 0.04, `radius error ${radiusError}`);
      assert.ok(rateError < 0.04, `angular rate error ${rateError}`);
      assert.ok(headingError < 0.08, `tangent error ${headingError} rad`);
      assert.ok(Math.abs(settled.at(-1).headingError - first.headingError) < 0.025, `heading error does not accumulate: ${first.headingError} to ${settled.at(-1).headingError}`);
      t.diagnostic(`12 s hold: radius ${(100 * radiusError).toFixed(2)}%, rate ${(100 * rateError).toFixed(2)}%, tangent ${(headingError * 180 / Math.PI).toFixed(2)} degrees`);
      if (aimPilot) key('KeyX', true);
      else key(turn, false);
      sim.step(SIM_DT);
      assert.equal(player._flightFrame.orbitAssist.targetRadius, undefined, 'release or brake clears the held radius');
    });
  }
}

test('a slow orbit carries its hold through a parked aim bearing', () => {
  const radius = 120;
  const rate = 0.08;
  const aimAngle = Math.PI / 2 + 0.30;
  const anchor = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const tether = { active: true, targetId: 2, attachmentId: 'line', phase: 'loaded', restLength: radius };
  let engage;
  let neutralTicks = 0;
  let capturedRate;
  for (let tick = 0; tick < 480; tick++) {
    const angle = tick * SIM_DT * rate;
    const rot = angle + Math.PI / 2;
    const host = { pos: { x: radius * Math.cos(angle), z: radius * Math.sin(angle) },
      vel: { x: -rate * radius * Math.sin(angle), z: rate * radius * Math.cos(angle) }, rot };
    const error = wrap(aimAngle - rot);
    const lateral = Math.abs(error) < 0.012 ? 0 : error / 0.55;
    const step = stepAnchorRelativeOrbitAssist({ dt: SIM_DT, host, anchor, tether, engage,
      flightIntent: { forward: 1, lateral, lateralFromAim: true, aimAngle }, input: { throttle: 1, turn: lateral } });
    engage = step.telemetry.engage;
    if (lateral === 0) neutralTicks++;
    if (capturedRate != null) assert.equal(step.telemetry.targetAngularRate, capturedRate, `tick ${tick}`);
    capturedRate ??= step.telemetry.targetAngularRate;
  }
  assert.ok(neutralTicks * SIM_DT > 0.25, 'the parked aim stayed in the helm deadband for over a quarter second');
  assert.ok(capturedRate > 0);
});

for (const [name, code, axis, sign] of [
  ['reverse', 'KeyS', 'moveZ', -1],
  ['strafe', 'KeyD', 'moveX', 1],
]) {
  test(`${name} takes the thrusters back while the direct turn key stays held`, async (t) => {
    const { sim, player, key } = await flightFixture(t, { helmControls: true, speed: name === 'reverse' ? 18 : 76 });
    key('ArrowRight', true);
    for (let tick = 0; tick < 300; tick++) sim.step(SIM_DT);
    assert.ok(player._flightFrame.orbitAssist.targetRadius > 0, 'the orbit was held');
    key(code, true);
    for (let tick = 0; tick < 30; tick++) {
      sim.step(SIM_DT);
      assert.equal(Math.sign(sim.state.input[axis]), sign, 'the input reducer publishes the manual translation');
      assert.equal(player._flightFrame.orbitAssist.active, false, 'the orbit stopped commanding the thrusters');
      assert.equal(player._flightFrame.orbitAssist.reason, 'manual-override');
    }
  });
}

test('untethered flight replay keeps the pre-change trajectory', async (t) => {
  const { sim, player, key } = await flightFixture(t, { tethered: false });
  const trace = [];
  for (let tick = 0; tick < 180; tick++) {
    if (tick === 0) key('KeyW', true);
    if (tick === 15) key('ArrowRight', true);
    if (tick === 70) key('KeyW', false);
    if (tick === 95) key('ArrowRight', false);
    if (tick === 130) key('ArrowLeft', true);
    sim.step(SIM_DT);
    assert.equal(player._flightFrame.orbitAssist.active, false);
    trace.push([player.pos.x, player.pos.z, player.vel.x, player.vel.z, player.rot, player.angVel]);
  }
  assert.equal(createHash('sha256').update(JSON.stringify(trace)).digest('hex'), 'c0a5be30face8165f39d29610cffcfdcc6e9cbd1cb908691927bb4fec300811e');
});

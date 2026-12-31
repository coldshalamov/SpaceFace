import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { PROPULSION_PROFILES } from '../src/core/flight/propulsionCatalog.js';
import { stepPropulsion } from '../src/core/flight/propulsionKernel.js';
import { input } from '../src/systems/input.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const deg = rad => rad * 180 / Math.PI;
async function fly(hull, sample, tow = 0) {
  const seed = 52;
  const sim = createSimulation({ seed, systems: [input, collisionConsequences, actions, flightV3, physics, combat, tetherGameplay] });
  const { state, registry } = sim;
  const solver = registry.get('physics');
  try {
    state.mode = 'flight';
    state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }), { phase: 'active', wave: 2 });
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    const ship = sim.spawn(makeShipEntitySpec(hull, { team: 0, isPlayer: true, player: state.player, pos: { x: 0, z: 0 }, rot: 0 }));
    state.playerId = ship.id;
    const payload = tow && sim.spawn({ type: 'payload', pos: { x: -100, z: 0 }, radius: 8, mass: tow, collides: true,
      physicsBody: { schemaVersion: 1, radius: 8, mass: tow, inertiaY: tow * 10, dynamic: true, ccd: false, material: 'payload' } });
    registry.get('combat').ensureKernel();
    assert.ok(await solver.prepareBackend(state, { reset: true }));
    if (payload) {
      const result = registry.get('actions').kernel.attachments.create({ defId: 'tether_standard', ownerId: ship.id,
        targetId: payload.id, sourceWorld: { ...ship.pos, y: 0 }, targetWorld: { ...payload.pos, y: 0 } });
      assert.ok(result.ok, result.reason);
    }
    const host = registry.get('input');
    const press = code => host.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code }, () => null));
    const release = code => host.ingestLaneDomEvent(flightKeyUpDescriptor({ code }));
    const aim = (x, z) => host.ingestLaneDomEvent({ type: 'cursorProjection', x, z, active: true });
    const speed = () => Math.hypot(ship.vel.x, ship.vel.z);
    const step = (n = 1) => sim.runTicks(n);
    const kick = (x, z) => queuePhysicsImpulse(ship, { x: ship.physicsBody.mass * x, y: 0, z: ship.physicsBody.mass * z }, { tick: state.tick });
    step();
    return sample({ ship, state, press, release, step, speed, kick, aim, payload });
  } finally { solver._disableSg02DynamicAuthority(); sim.dispose(); }
}

const ahead = ship => ship.vel.x * Math.cos(ship.rot) + ship.vel.z * Math.sin(ship.rot);

for (const hull of ['ship_kestrel', 'ship_mule']) {
  for (const key of ['KeyS', 'KeyW']) test(`${hull}: ${key} steers a sideways hit without creating or braking earned speed`, async () => {
    await fly(hull, ({ ship, press, release, step, speed, kick }) => {
      kick(0, 260);
      step();
      assert.equal(ship.vel.x, 0);
      const earned = speed();
      assert.ok(earned > 250);
      const reverse = key === 'KeyS';
      press(key);
      step();
      assert.ok((reverse ? -1 : 1) * ship.vel.x > 0.5, 'the requested direction answers on the next tick');
      for (let n = 0; n < 119; n++) {
        step();
        assert.ok(Math.abs(speed() - earned) < 0.01, 'no free speed or hidden brake');
      }
      if (reverse) {
        assert.ok(ship.vel.x < -35 && ship.vel.x > -70, 'the rear component stays governed');
        assert.ok(ship.vel.z > 240);
      } else assert.ok(ship.vel.x > 240, 'main thrust vectors the entire drift forward');
      const drift = { ...ship.vel };
      release(key);
      step(45);
      assert.ok(Math.hypot(ship.vel.x - drift.x, ship.vel.z - drift.z) < 0.01, 'released overspeed coasts');
      press('KeyX');
      step(60);
      assert.ok(speed() < earned * 0.6, 'the dedicated brake can still spend it');
    });
  });
  for (const tow of [0, 38]) test(`${hull}: reverse after a coasting quarter-turn ${tow ? 'towing 38 t' : 'solo'}`, async () => {
    await fly(hull, ({ ship, state, press, release, step, speed, aim, payload }) => {
      aim(317, -66);
      press('KeyW');
      step(150);
      const cruise = speed();
      assert.ok(cruise > 110);
      release('KeyW');
      press('KeyD');
      for (let n = 0; n < 120 && deg(ship.rot) < 85; n++) step();
      release('KeyD');
      step(20);
      const prior = ahead(ship);
      assert.ok(deg(ship.rot) > 85 && deg(ship.rot) < 105);
      assert.ok(ship.vel.x > 95, 'the hull turned before its momentum did');
      if (payload) assert.ok(state.player.tether.active && payload.vel.x > 75);
      aim(-180, 413);
      press('KeyS');
      step(42);
      assert.ok(ahead(ship) < prior - 25, 'actual rearward thrust, even on a fast slide');
      assert.ok(speed() < cruise + 0.01 && ship.vel.x > 85, 'momentum still carries the ship across the turn');
      if (payload) assert.ok(state.player.tether.active);
      assert.equal(state.input.aimWorld.x, -180);
      assert.equal(state.input.aimWorld.z, 413);
    }, tow);
  });
}

test('the reverse correction respects side jet damage and leaves diagonal commands alone', () => {
  const profile = PROPULSION_PROFILES.drive_reaction_s;
  const body = { vel: { x: -21, z: 250 }, rot: 0, mass: 24, inertia: 48, radius: 6 };
  const step = (strafe, authority) => stepPropulsion({ dt: SIM_DT, profile, body, authority,
    input: { throttle: -1, strafe, assistMode: 'assisted', manualReverse: true } });
  const full = step(0);
  const damaged = step(0, { strafe: 0.01 });
  const broken = step(0, { strafe: 0 });
  assert.ok(full.force.x < damaged.force.x && damaged.force.x < 0);
  assert.ok(Math.abs(damaged.force.z) < Math.abs(full.force.z));
  assert.ok(Math.hypot(broken.force.x, broken.force.z) < 1e-8);
  for (const { force } of [full, damaged]) {
    const speed = Math.hypot(body.vel.x + force.x * SIM_DT / body.mass, body.vel.z + force.z * SIM_DT / body.mass);
    assert.ok(speed <= Math.hypot(body.vel.x, body.vel.z) + 1e-8);
  }
  for (const side of [-1, 1]) {
    const diagonal = step(side);
    assert.ok(side * diagonal.force.z > 0);
    assert.equal(diagonal.maxSpeed, full.maxSpeed);
  }
});

test('chase retains its manual bank and cruise on release', async () => {
  await fly('ship_kestrel', ({ ship, state, press, release, step, speed }) => {
    state.settings.gameplay.steeringView = 'racing';
    press('KeyS');
    step(6);
    release('KeyS');
    press('KeyD');
    step(36);
    const midturn = speed();
    assert.ok(ship.rot > 0.5 && ship.bank > 0.5);
    release('KeyD');
    step(36);
    assert.ok(Math.abs(ship.bank) < 0.01);
    assert.ok(speed() > midturn && ahead(ship) > 50, 'the released stick keeps chase cruise');
  });
});

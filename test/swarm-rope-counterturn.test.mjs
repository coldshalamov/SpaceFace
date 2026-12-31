import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { physics } from '../src/core/physics.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { swarmDoorFittings } from '../src/ui/swarmDoorTraits.js';

async function tow(t, hull, mass, range) {
  const seed = 771;
  const sim = createSimulation({ seed, systems: [input, actions, flightV3, physics, combat, tetherGameplay, masslineThrow] });
  const { registry, state } = sim;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { phase: 'active', wave: 3, pilot: { nodes: [] } });
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.player.combatProfile = 'crucible';
  const starter = NEW_GAME_STARTERS.find(s => s.shipId === hull);
  const ship = sim.spawn(makeShipEntitySpec(hull, { isPlayer: true, team: 0, player: state.player,
    pos: { x: range, z: 0 }, rot: 0, fittings: swarmDoorFittings(starter) }));
  state.playerId = ship.id;
  const stone = sim.spawn({ type: 'payload', team: 0, hull: 100, hullMax: 100, mass,
    radius: 7, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    physicsBody: { schemaVersion: 1, radius: 7, mass, inertiaY: 24.5 * mass, material: 'payload', dynamic: true, ccd: true, revision: 0 },
    data: { payloadType: 'freight' } });
  assert.ok(await solver.prepareBackend(state, { reset: true }));
  const helm = registry.get('input');
  const key = (code, pressed) => helm.ingestLaneDomEvent({ type: pressed ? 'keydown' : 'keyup', code, pressed });
  const cut = [];
  sim.bus.on('tether:cut', e => cut.push({ x: stone.vel.x, z: stone.vel.z, launch: e.launchDv }));
  const press = () => {
    key('KeyF', true);
    sim.step();
    key('KeyF', false);
    sim.step();
  };
  helm.ingestLaneDomEvent({ type: 'cursorProjection', x: 0, z: 0 });
  press();
  const line = state.player.tether;
  assert.equal(line.targetId, stone.id);
  function turnRate() {
    const x = ship.pos.x - stone.pos.x, z = ship.pos.z - stone.pos.z;
    const vx = ship.vel.x - stone.vel.x, vz = ship.vel.z - stone.vel.z;
    return (x * vz - z * vx) / (x * x + z * z);
  }
  return { sim, ship, stone, line, key, press, turnRate, cut };
}

// Real door fits, real F catch. A tap can point the nose against the swing;
// keeping the key down must wind the *load* the other way, not just turn the ship.
for (const [hull, load, slack, direction, vectoring] of [
  ['ship_mule', 130, true, 1, true], ['ship_kestrel', 86, true, 1, true],
  ['ship_mule', 12, false, -1, false], ['ship_wasp', 180, false, -1, true],
]) {
  test(`${hull} reverses its ${load} t swing from a ${slack ? 'slack' : 'taut'} start and lets go on the tangent`, async t => {
    const { sim, ship, stone, key, line, turnRate, press, cut } = await tow(t, hull, load, slack ? 135 : 95);
    sim.state.settings.gameplay.velocityVectoring = vectoring;
    const [first, opposite] = direction > 0 ? ['KeyD', 'KeyA'] : ['KeyA', 'KeyD'];
    if (slack) {
      key('BracketRight', true);
      sim.runTicks(22);
      key('BracketRight', false);
      assert.equal(line.phase, 'slack');
      assert.ok(line.restLength > 135);
    } else {
      key('KeyW', true);
      sim.runTicks(40);
      assert.equal(line.phase, 'loaded');
    }
    key('KeyW', true);
    key(first, true);
    sim.runTicks(300);
    const before = direction * turnRate();
    assert.ok(before > 1.8);
    key(first, false);
    key(opposite, true);
    sim.step();
    assert.equal(ship._flightFrame.orbitAssist.reason, 'manual-override');
    assert.ok(direction * turnRate() > before * 0.9, 'no instant flip of stored momentum');
    let recaught = null, reversed = null;
    for (let i = 1; i < 360; i++) {
      sim.step();
      if (ship._flightFrame.orbitAssist.active) recaught ??= i;
      if (direction * turnRate() < 0) reversed ??= i;
    }
    t.diagnostic(`steering reengaged at step ${recaught}, spin reversed at ${reversed}`);
    assert.ok(recaught != null && recaught < 60, 'the ship can turn across the old trail');
    assert.ok(reversed != null && reversed < 210, 'the load follows under sustained thrust');
    assert.ok(direction * turnRate() < -before * 0.85);
    press();
    assert.equal(line.active, false);
    assert.equal(cut.length, 1);
    assert.ok(cut[0].launch > 0);
    assert.ok(Math.hypot(stone.vel.x - cut[0].x, stone.vel.z - cut[0].z) < 0.01,
      'a cut adds no velocity to the released load');
  });
}

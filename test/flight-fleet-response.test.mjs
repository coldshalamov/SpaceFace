// A stock, undamaged hull, public control axes and a single native body. No
// weapons, travel drive or idealised integration of the propulsion request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { projectSaucerControls } from '../src/core/flight/saucerControl.js';
import { projectPilotFlightControls } from '../src/systems/input.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { SHIPS } from '../src/data/ships.js';
import { isPlayerSaucer } from '../src/data/saucer.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';

const speed = body => Math.hypot(body.vel.x, body.vel.z);
const ahead = body => body.vel.x * Math.cos(body.rot) + body.vel.z * Math.sin(body.rot);
const across = body => body.vel.z * Math.cos(body.rot) - body.vel.x * Math.sin(body.rot);

async function fly(hull, swarm, sample) {
  const sim = createSimulation({ seed: 13502, systems: [flightV3] });
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: SIM_DT });
  try {
    const { state } = sim;
    state.mode = 'flight';
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    state.run = swarm ? { kind: 'survival', ruleset: SWARM_RULESET, phase: 'active',
      pilot: { nodes: [] } } : null;
    const body = sim.spawn(makeShipEntitySpec(hull.id, { isPlayer: true, player: state.player }));
    state.playerId = body.id;
    const label = hull.name + (swarm ? ' Swarm' : ' Adventure');
    assert.equal(body.data.defId, hull.id, label);
    owner.syncFromEntities(state.entityList);
    const flight = sim.registry.get(flightV3.name);
    const saucer = isPlayerSaucer(body);
    const step = (frames, keys) => {
      const axes = saucer ? projectSaucerControls({ up: keys.forward, down: keys.reverse,
        right: keys.yawRight, left: keys.yawLeft }) : projectPilotFlightControls(keys);
      Object.assign(state.input, axes);
      let yaw = 0;
      for (let i = 0; i < frames; i++) {
        state.tick++;
        state.simTime = state.tick * SIM_DT;
        flight.update(SIM_DT, state);
        const from = body.rot;
        owner.step(SIM_DT, state.tick);
        const change = body.rot - from;
        yaw += Math.atan2(Math.sin(change), Math.cos(change));
      }
      return yaw;
    };
    return sample({ body, step, label, saucer, state });
  } finally {
    owner.dispose();
    sim.dispose();
  }
}

function maneuver({ body, step, label, saucer }) {
  step(45, { forward: true });
  const thrust = saucer ? body.vel.z : ahead(body);
  assert.ok(thrust > 0, label + ' must accelerate forwards');
  const turn = step(30, { forward: true, yawRight: true });
  const lateral = Math.abs(saucer ? body.vel.x : across(body));
  const x = body.pos.x, z = body.pos.z;
  const turning = body.angVel;
  step(1, {});
  const coast = speed(body);
  step(29, {});
  const drift = Math.hypot(body.pos.x - x, body.pos.z - z);
  if (saucer) {
    assert.ok(Math.abs(turn) < 1e-5 && lateral > 0, label + ' moves sideways without yaw');
    assert.ok(drift < 1e-4 && coast < 1e-4, label + ' stops when released');
  } else {
    assert.ok(turn * turning > 0 && lateral > 0, label + ' must turn under thrust');
    assert.ok(drift > 0 && coast > 0, label + ' release keeps momentum');
    assert.ok(Math.abs(body.angVel) < Math.abs(turning), label + ' release settles the helm');
  }
  step(180, { reverse: true });
  assert.ok((saucer ? body.vel.z : ahead(body)) < 0, label + ' reverse crosses zero');
  const counter = step(30, { yawLeft: true });
  assert.ok(saucer ? body.vel.x < 0 : turn * counter < 0, label + ' opposite steer takes control');
  return [thrust, Math.abs(turn) * 180 / Math.PI, lateral, drift].map(n => n.toFixed(1)).join(' ');
}

test('the whole fleet responds to thrust, a powered turn, release and reversal in both modes', async t => {
  t.diagnostic('Stock hull | forward speed at 0.75s | turn degrees in 0.5s | side speed | drift WU over 0.5s');
  for (const hull of SHIPS) {
    const adventure = await fly(hull, false, maneuver);
    const swarm = await fly(hull, true, maneuver);
    t.diagnostic(hull.name + ' ' + (adventure === swarm ? adventure : 'Adventure ' + adventure + ' Swarm ' + swarm));
  }
});

test('a field sail can make headway against the field and gains speed with it', async () => {
  const ranger = SHIPS.find(hull => hull.id === 'ship_ranger');
  const run = x => fly(ranger, false, ({ body, state, step }) => {
    state.flightEnvironment = { fieldDirection: { x, z: 0 }, fieldStrength: 1 };
    step(165, { forward: true });
    return ahead(body);
  });
  const against = await run(-1);
  const withField = await run(1);
  assert.ok(against > 0 && withField > against, 'a deployed sail adds to available thrust');
});

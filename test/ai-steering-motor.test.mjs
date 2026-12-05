// LEAN-SIM A2: the steering motor. A plan leaves a frozen goal on its request; between plans the
// maneuver port's motor re-runs the planner's own control law from the live pose.
import test from 'node:test';
import assert from 'node:assert/strict';

import { ManeuverKind, wrapAngle } from '../src/ai/contracts.js';
import {
  ManeuverPlanner,
  STEERING_GOAL_FLAG,
  measureYawRate,
  steerGoalControls,
} from '../src/ai/maneuver.js';
import { steer, steerManeuverRequest } from '../src/ai/steeringMotor.js';
import { physics } from '../src/core/physics.js';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { shapeSteeredManeuver } from '../src/systems/tacticalAI.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';

const SELF_ID = 2;

function selfFrame(ship, extra = {}) {
  return {
    id: SELF_ID, team: 1, occupantGeneration: 1, radius: 12, energyFraction: 1, heatFraction: 0,
    pos: { x: ship.pos.x, z: ship.pos.z }, vel: { x: ship.vel.x, z: ship.vel.z }, rot: wrapAngle(ship.rot),
    ...extra,
  };
}

function shipContact(body, extra = {}) {
  return {
    kind: 'ship', alive: true, radius: 12, tags: [], confidence: 1, threat: 1, visible: true,
    id: body.id, team: body.team, hostile: body.team !== 1,
    pos: { x: body.pos.x, z: body.pos.z }, vel: { x: body.vel.x, z: body.vel.z },
    ...extra,
  };
}

// Simple rigid-body stand-in: forward/strafe thrust, yaw torque with angular drag.
function integrate(ship, control, dt = 1 / 60, angAccel = 6, angDrag = 6) {
  const f = control.forceLocal.forward * 90;
  const r = control.forceLocal.right * 0.75 * 60;
  const c = Math.cos(ship.rot);
  const s = Math.sin(ship.rot);
  ship.vel.x += (c * f - s * r) * dt;
  ship.vel.z += (s * f + c * r) * dt;
  if (control.brake) { ship.vel.x *= 0.97; ship.vel.z *= 0.97; }
  ship.wy += (control.torqueYaw * angAccel - ship.wy * angDrag) * dt;
  ship.rot = wrapAngle(ship.rot + ship.wy * dt);
  ship.pos.x += ship.vel.x * dt;
  ship.pos.z += ship.vel.z * dt;
}

function moveBody(body, dt = 1 / 60) {
  body.pos.x += body.vel.x * dt;
  body.pos.z += body.vel.z * dt;
}

const SCENARIOS = [
  {
    name: 'intercept with a faceTarget nose on a crossing target',
    ship: { pos: { x: 0, z: 0 }, vel: { x: 20, z: 0 }, rot: 0.3 },
    bodies: [{ id: 9, team: 2, pos: { x: 300, z: 380 }, vel: { x: 45, z: -10 } }],
    behavior: { maneuver: { kind: ManeuverKind.INTERCEPT, targetId: 9, faceTarget: true, breakFormation: true, formationBound: 170 } },
  },
  {
    name: 'orbit on a committed side',
    ship: { pos: { x: -120, z: 40 }, vel: { x: 0, z: 30 }, rot: 1.2 },
    bodies: [{ id: 9, team: 2, pos: { x: 160, z: 60 }, vel: { x: -8, z: 12 } }],
    behavior: { maneuver: { kind: ManeuverKind.ORBIT, targetId: 9, lateralSign: 1, preferredRange: 220, faceTarget: true, breakFormation: true, formationBound: 170 } },
  },
  {
    name: 'formation hold beside a wingmate',
    ship: { pos: { x: 40, z: -30 }, vel: { x: 10, z: 5 }, rot: -0.4 },
    bodies: [{ id: 5, team: 1, pos: { x: 70, z: -10 }, vel: { x: 0, z: 0 } }],
    behavior: { maneuver: { kind: ManeuverKind.HOLD, formationSlot: { x: 120, z: 40 }, formationVelocity: { x: 6, z: 0 }, formationBound: 300 } },
  },
  {
    name: 'a tracked run with a rock in the corridor',
    ship: { pos: { x: 0, z: 0 }, vel: { x: 70, z: 0 }, rot: 0 },
    bodies: [],
    rock: { id: 90, kind: 'hazard', pos: { x: 110, z: 6 }, vel: { x: 0, z: 0 }, radius: 30, tags: ['solid'], confidence: 1 },
    behavior: { maneuver: { kind: ManeuverKind.INTERCEPT, flightPoint: { x: 600, z: 0 }, formationSlot: { x: 600, z: 0 }, formationBound: 170, breakFormation: true } },
  },
  {
    name: 'retreat from a hostile',
    ship: { pos: { x: 0, z: 0 }, vel: { x: -10, z: 0 }, rot: 0 },
    bodies: [{ id: 9, team: 2, pos: { x: 90, z: 20 }, vel: { x: 20, z: 0 } }],
    behavior: { maneuver: { kind: ManeuverKind.RETREAT, targetId: null, breakFormation: true, formationBound: 170 } },
  },
  {
    name: 'a hunt order closing on a far target',
    ship: { pos: { x: 0, z: 0 }, vel: { x: 30, z: 0 }, rot: 0.1 },
    bodies: [{ id: 9, team: 2, pos: { x: 900, z: 200 }, vel: { x: 10, z: 0 } }],
    behavior: { maneuver: { kind: ManeuverKind.INTERCEPT, targetId: 9, hunt: true, huntRange: 140, faceTarget: true, breakFormation: true, formationBound: 170 } },
  },
];

function scenarioPerception(sc, ship, bodies, tick) {
  const contacts = bodies.map((body) => shipContact(body));
  if (sc.rock) contacts.push({ ...sc.rock });
  return { tick, self: selfFrame(ship), contacts };
}

function directiveFor() {
  return { squadId: 'sq', tactic: 'press', formation: { kind: 'wedge', slot: { x: 0, z: 0 }, velocity: { x: 0, z: 0 }, bound: 170, breakFormation: true } };
}

const CONTROL_FIELDS = (r) => [r.kind, r.forceLocal.forward, r.forceLocal.right, r.torqueYaw, r.boost, r.brake, r.targetHeading, r.reason];

test('on the plan tick the goal law reproduces the shipped plan tail bit for bit', () => {
  for (const sc of SCENARIOS) {
    const shipped = new ManeuverPlanner({ seed: 7, config: { squadFrames: false } });
    const lean = new ManeuverPlanner({ seed: 7, config: { squadFrames: false, steeringGoals: true } });
    const ship = { ...structuredClone(sc.ship), wy: 0 };
    const bodies = structuredClone(sc.bodies);
    for (let tick = 1; tick <= 90; tick++) {
      const perception = scenarioPerception(sc, ship, bodies, tick);
      const args = { tick, entityId: SELF_ID, perception, behavior: sc.behavior, directive: directiveFor() };
      const a = shipped.plan(structuredClone(args));
      const b = lean.plan(structuredClone(args));
      const av = CONTROL_FIELDS(a);
      const bv = CONTROL_FIELDS(b);
      for (let i = 0; i < av.length; i++) {
        assert.ok(Object.is(av[i], bv[i]), `${sc.name} tick ${tick} field ${i}: shipped ${av[i]} vs lean ${bv[i]}`);
      }
      assert.deepEqual(a.trajectory, b.trajectory, `${sc.name} tick ${tick}: trajectory`);
      assert.equal('goal' in a, false, 'flag off: the request has the shipped shape, no goal');
      assert.ok(b.goal && Object.isFrozen(b.goal), 'lean: a frozen goal rides the request');
      assert.equal(b.goal.planTick, tick);
      assert.deepEqual(Object.keys(a), Object.keys(b).filter((key) => key !== 'goal'));
      integrate(ship, a);
      for (const body of bodies) moveBody(body);
    }
  }
});

test('the motor run on the plan pose returns exactly the plan\'s own controls', () => {
  for (const sc of SCENARIOS) {
    const planner = new ManeuverPlanner({ seed: 7, config: { squadFrames: false, steeringGoals: true } });
    const ship = { ...structuredClone(sc.ship), wy: 0 };
    const bodies = structuredClone(sc.bodies);
    for (let tick = 1; tick <= 40; tick++) {
      const perception = scenarioPerception(sc, ship, bodies, tick);
      const runtime = planner.byEntity.get(SELF_ID);
      const before = runtime ? { ...runtime } : null;
      const request = planner.plan({ tick, entityId: SELF_ID, perception, behavior: sc.behavior, directive: directiveFor() });
      if (before) {
        const live = planner.byEntity.get(SELF_ID);
        Object.assign(live, before);
        const target = request.goal.targetId == null ? null
          : perception.contacts.find((contact) => contact.id === request.goal.targetId);
        const wy = measureYawRate(live, perception.self.rot, tick);
        const out = steerGoalControls(request.goal, request.kind, live, planner.config, perception.self, target, tick, wy);
        assert.ok(Object.is(out.forward, request.forceLocal.forward), `${sc.name} ${tick}: forward`);
        assert.ok(Object.is(out.right, request.forceLocal.right), `${sc.name} ${tick}: right`);
        assert.ok(Object.is(out.torqueYaw, request.torqueYaw), `${sc.name} ${tick}: torque`);
        assert.equal(out.boost, request.boost, `${sc.name} ${tick}: boost`);
        assert.equal(out.brake, request.brake, `${sc.name} ${tick}: brake`);
        assert.ok(Object.is(wrapAngle(out.heading), request.targetHeading), `${sc.name} ${tick}: heading`);
      }
      integrate(ship, request);
      for (const body of bodies) moveBody(body);
    }
  }
});

function chase({ motor, ticks = 240, interval = 6, targetVel = { x: 40, z: 0 } }) {
  const planner = new ManeuverPlanner({ seed: 7, config: { squadFrames: false, steeringGoals: true } });
  const ship = { id: SELF_ID, occupantGeneration: 1, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, wy: 0 };
  const target = { id: 9, team: 2, alive: true, pos: { x: 300, z: 400 }, vel: { ...targetVel } };
  const state = { tick: 0, entities: new Map([[SELF_ID, ship], [9, target]]) };
  const behavior = { maneuver: { kind: ManeuverKind.INTERCEPT, targetId: 9, faceTarget: true, breakFormation: true, formationBound: 170 } };
  let request = null;
  let steered = 0;
  const errors = [];
  for (let tick = 0; tick < ticks; tick++) {
    state.tick = tick;
    if (tick % interval === 0) {
      const perception = { tick, self: selfFrame(ship), contacts: [shipContact(target)] };
      request = planner.plan({ tick, entityId: SELF_ID, perception, behavior, directive: directiveFor() });
    }
    let control = request;
    if (motor && request.goal.planTick < tick) {
      const live = steer(state, ship, { ...request, tick }, planner.byEntity.get(SELF_ID), planner.config);
      assert.ok(live, `the motor flies tick ${tick}`);
      control = live;
      steered++;
    }
    integrate(ship, control);
    moveBody(target);
    errors.push(wrapAngle(Math.atan2(target.pos.z - ship.pos.z, target.pos.x - ship.pos.x) - ship.rot));
  }
  return { errors, steered };
}

test('in a chase of a moving target the motor closes the heading error monotonically, no overshoot', () => {
  const flown = chase({ motor: true });
  const stale = chase({ motor: false });
  assert.equal(flown.steered, 240 - 40, 'five of every six ticks are flown by the motor');
  const e = flown.errors;
  const side = Math.sign(e[0]);
  for (let i = 1; i < e.length; i++) {
    assert.ok(Math.abs(e[i]) <= Math.abs(e[i - 1]) + 1e-9,
      `heading error must not grow: tick ${i} ${Math.abs(e[i])} after ${Math.abs(e[i - 1])}`);
    assert.ok(Math.sign(e[i]) === side || Math.abs(e[i]) < 0.005, `no overshoot past the bearing at tick ${i}: ${e[i]}`);
  }
  assert.ok(Math.abs(e.at(-1)) < 0.02, `the nose settles on the target: ${e.at(-1)}`);
  // The replayed stale controls of the same 6-tick plans do worse on the same chase.
  assert.ok(Math.abs(e[60]) < Math.abs(stale.errors[60]), 'the motor turns onto the target faster than the stale replay');
  let staleOvershoot = false;
  for (let i = 1; i < stale.errors.length; i++) {
    if (Math.sign(stale.errors[i]) !== side && Math.abs(stale.errors[i]) >= 0.005) staleOvershoot = true;
  }
  assert.ok(staleOvershoot, 'the stale replay overshoots the bearing (the defect the motor removes)');
});

test('the motor follows the live target from the plan offset and reads its live bearing', () => {
  const planner = new ManeuverPlanner({ seed: 7, config: { squadFrames: false, steeringGoals: true } });
  const ship = { id: SELF_ID, occupantGeneration: 1, alive: true, pos: { x: 0, z: 0 }, vel: { x: 40, z: 0 }, rot: 0 };
  const target = { id: 9, team: 2, alive: true, pos: { x: 400, z: 0 }, vel: { x: 0, z: 0 } };
  const state = { tick: 10, entities: new Map([[SELF_ID, ship], [9, target]]) };
  const behavior = { maneuver: { kind: ManeuverKind.INTERCEPT, targetId: 9, faceTarget: true, breakFormation: true, formationBound: 170 } };
  const request = planner.plan({ tick: 10, entityId: SELF_ID, perception: { tick: 10, self: selfFrame(ship), contacts: [shipContact(target)] }, behavior, directive: directiveFor() });
  const flags = request.goal.flags;
  assert.ok(flags & STEERING_GOAL_FLAG.TRACKED);
  assert.ok(flags & STEERING_GOAL_FLAG.FOLLOW_TARGET, 'an intercept lead rides its target');
  assert.ok(flags & STEERING_GOAL_FLAG.FACE_TARGET);
  // The target jinks hard sideways before the next plan.
  target.pos.z = 300;
  state.tick = 11;
  const runtime = planner.byEntity.get(SELF_ID);
  const out = steer(state, ship, { ...request, tick: 11 }, runtime, planner.config);
  assert.ok(out, 'the motor flies the off-plan tick');
  assert.ok(runtime.lastHeading > 0.5, `the nose command follows the live bearing (${runtime.lastHeading})`);
  assert.ok(out.torqueYaw > request.torqueYaw, 'the turn toward the jink starts this step, not at the next plan');
});

test('the motor stands down when it cannot prove the request is still the plan\'s own', () => {
  const planner = new ManeuverPlanner({ seed: 7, config: { squadFrames: false, steeringGoals: true } });
  const ship = { id: SELF_ID, occupantGeneration: 1, alive: true, pos: { x: 0, z: 0 }, vel: { x: 40, z: 0 }, rot: 0.2 };
  const target = { id: 9, team: 2, alive: true, pos: { x: 400, z: 100 }, vel: { x: 0, z: 0 } };
  const state = { tick: 20, entities: new Map([[SELF_ID, ship], [9, target]]) };
  const behavior = { maneuver: { kind: ManeuverKind.INTERCEPT, targetId: 9, faceTarget: true, breakFormation: true, formationBound: 170 } };
  const request = planner.plan({ tick: 20, entityId: SELF_ID, perception: { tick: 20, self: selfFrame(ship), contacts: [shipContact(target)] }, behavior, directive: directiveFor() });
  assert.equal(steerManeuverRequest(state, ship, request), null, 'the plan tick writes the plan itself');
  state.tick = 21;
  const runtime = planner.byEntity.get(SELF_ID);
  const snapshot = { ...runtime };
  const shaped = { ...request, tick: 21, forceLocal: { ...request.forceLocal, forward: 0.9 } };
  assert.equal(steer(state, ship, shaped, runtime, planner.config), null, 'a shaper rewrote the forward channel');
  const turned = { ...request, tick: 21, targetHeading: request.targetHeading + 0.4 };
  assert.equal(steer(state, ship, turned, runtime, planner.config), null, 'a shaper rewrote the heading');
  const otherHull = { ...ship, id: SELF_ID + 1 };
  assert.equal(steer(state, otherHull, { ...request, tick: 21 }, runtime, planner.config), null, 'another hull');
  // A recycled id is handled by the stack forgetting the runtime (entity:spawned/destroyed), so
  // the goal carries no occupant generation: a warm run and its cold Continue hold the same record.
  assert.equal('occupantGeneration' in request.goal, false, 'no life token rides the saved goal');
  assert.deepEqual({ ...runtime }, snapshot, 'standing down never touches the runtime');
  assert.ok(steerManeuverRequest(state, ship, { ...request, tick: 21 }), 'the bound planner flies the unshaped request');
  assert.equal(steer(state, ship, { ...request, tick: 21 }, runtime, planner.config), null, 'one motor step per hull per tick');
  planner.forget(SELF_ID);
  state.tick = 22;
  assert.equal(steerManeuverRequest(state, ship, { ...request, tick: 22 }), null, 'a forgotten hull has no runtime to fly');
});

test('the target is followed only when the plan saw it live', () => {
  const planner = new ManeuverPlanner({ seed: 7, config: { squadFrames: false, steeringGoals: true } });
  const ship = { pos: { x: 0, z: 0 }, vel: { x: 40, z: 0 }, rot: 0 };
  const target = { id: 9, team: 2, pos: { x: 400, z: 0 }, vel: { x: 0, z: 0 } };
  const behavior = { maneuver: { kind: ManeuverKind.INTERCEPT, targetId: 9, faceTarget: true, breakFormation: true, formationBound: 170 } };
  const ghost = planner.plan({ tick: 5, entityId: SELF_ID,
    perception: { tick: 5, self: selfFrame(ship), contacts: [shipContact(target, { visible: false, confidence: 0.3 })] },
    behavior, directive: directiveFor() });
  assert.equal(ghost.goal.flags & STEERING_GOAL_FLAG.TARGET_LIVE, 0, 'a remembered ghost is never read live');
  assert.equal(ghost.goal.flags & STEERING_GOAL_FLAG.FOLLOW_TARGET, 0);
});

test('through the real maneuver port the motor flies every off-plan step of a lean request', async () => {
  const sim = createSimulation({ seed: 7, systems: [aiPorts, physics] });
  const state = sim.state;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  try {
    const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: 0, z: 0 });
    spec.vel = { x: 20, z: 0 };
    spec.rot = 0;
    const craft = sim.spawn(spec);
    const physicsSystem = sim.registry.get('physics');
    assert.equal(await physicsSystem.prepareBackend(state), true);
    const helpers = sim.registry.ctx.helpers;
    const lean = new ManeuverPlanner({ seed: 7, config: { steeringGoals: true } });
    const slot = { x: 0, z: 600 };
    const maneuver = { kind: ManeuverKind.INTERCEPT, flightPoint: slot, formationSlot: slot, formationBound: 170, breakFormation: true };
    const directive = { squadId: String(craft.id), formation: { slot, bound: 170, breakFormation: true } };
    let request = null;
    const shaperSaw = [];
    helpers.aiManeuver.setSteeringShaper((view, shaperState) => {
      assert.equal(shaperState, state);
      shaperSaw.push(view.targetHeading);
      return view;
    });
    for (let i = 0; i < 12; i++) {
      // The step about to run is tick + 1 (the core system advances the clock first), the tick the
      // tactical slot would plan on in the same step.
      const tick = state.tick + 1;
      if (i % 6 === 0) {
        const perception = helpers.aiSensors.frameFor(craft.id, tick);
        request = lean.plan({ entityId: craft.id, tick, perception, behavior: { maneuver }, directive });
      } else {
        // The stack's off-slot lane: the cached request, reticked.
        request = Object.freeze({ ...request, tick });
      }
      assert.equal(helpers.aiManeuver.request(request), true);
      sim.step(1 / 60);
    }
    const diag = helpers.inspectAIPorts();
    assert.equal(diag.steeredManeuvers, 10, 'ten off-plan steps were flown by the motor');
    assert.equal(diag.steeringStoodDown | 0, 0);
    assert.equal(shaperSaw.length, 10, 'the post-steer shaper sees every motor step');
    assert.ok(shaperSaw.every(Number.isFinite), 'with the live heading on the view');
    helpers.aiManeuver.setSteeringShaper(() => null);
    request = lean.plan({ entityId: craft.id, tick: state.tick + 1, perception: helpers.aiSensors.frameFor(craft.id, state.tick + 1), behavior: { maneuver }, directive });
    assert.equal(helpers.aiManeuver.request(request), true);
    sim.step(1 / 60);
    assert.equal(helpers.aiManeuver.request(Object.freeze({ ...request, tick: state.tick + 1 })), true);
    sim.step(1 / 60);
    assert.equal(helpers.inspectAIPorts().steeringStoodDown, 1, 'a shaper that owns the hull stands the motor down');
    helpers.aiManeuver.setSteeringShaper(null);
    assert.ok(Math.abs(craft.rot) > 0.05, 'the hull is turning onto its flight point');

    // Flag off: the same port never steers and never grows the counter.
    const shipped = new ManeuverPlanner({ seed: 7 });
    const perception = helpers.aiSensors.frameFor(craft.id, state.tick + 1);
    const plain = shipped.plan({ entityId: craft.id, tick: state.tick + 1, perception, behavior: { maneuver }, directive });
    assert.equal('goal' in plain, false);
    assert.equal(helpers.aiManeuver.request(plain), true);
    sim.step(1 / 60);
    assert.equal(helpers.aiManeuver.request({ ...plain, tick: state.tick + 1 }), true);
    sim.step(1 / 60);
    assert.equal(helpers.inspectAIPorts().steeredManeuvers, 10);
  } finally {
    sim.dispose();
  }
});

test('a heavy hull keeps its turn-carry momentum when the live turn from the motor opens past the gate', () => {
  const planner = new ManeuverPlanner({ seed: 7, config: { squadFrames: false, steeringGoals: true } });
  // A 400 t hull flying fast with its nose on the target's line: at plan time the heavy rule has
  // nothing to do (forward is well above the carry floor).
  const ship = { id: SELF_ID, alive: true, mass: 400, pos: { x: 0, z: 0 }, vel: { x: 30, z: 0 }, rot: 0, wy: 0 };
  const target = { id: 9, team: 2, alive: true, pos: { x: 1500, z: 0 }, vel: { x: 0, z: 0 } };
  const state = { tick: 30, entities: new Map([[SELF_ID, ship], [9, target]]) };
  const behavior = { maneuver: { kind: ManeuverKind.INTERCEPT, targetId: 9, faceTarget: true, breakFormation: true, formationBound: 170 } };
  let request = null;
  for (let tick = 1; tick <= 30; tick++) {
    request = planner.plan({ tick, entityId: SELF_ID,
      perception: { tick, self: selfFrame(ship), contacts: [shipContact(target)] }, behavior, directive: directiveFor() });
    if (tick < 30) integrate(ship, request);
  }
  assert.ok(request.forceLocal.forward >= 0.12, `plan: nose on, burning (${request.forceLocal.forward})`);
  assert.equal(shapeSteeredManeuver({ ...request, forceLocal: { ...request.forceLocal } }, state).forceLocal.forward,
    request.forceLocal.forward, 'the heavy rule leaves a nose-on burn alone');
  // The target breaks hard behind the hull's beam before the next plan.
  target.pos.x = ship.pos.x - 100;
  target.pos.z = ship.pos.z + 420;
  // The motor flies the five off-plan ticks of the slot; its smoothing walks forward down as
  // the live turn opens past the gate. The heavy rule holds the carry floor every step.
  let live = null;
  let motorMin = Infinity;
  for (let tick = 31; tick <= 35; tick++) {
    state.tick = tick;
    live = steer(state, ship, { ...request, tick }, planner.byEntity.get(SELF_ID), planner.config);
    assert.ok(live, `the motor flies tick ${tick}`);
    assert.ok(Math.abs(wrapAngle(live.targetHeading - ship.rot)) > 0.68, `tick ${tick}: the live turn is past the heavy start angle`);
    motorMin = Math.min(motorMin, live.forceLocal.forward);
    const shaped = shapeSteeredManeuver(live, state);
    assert.equal(shaped, live, 'the shaper works on the motor view in place (no allocation)');
    assert.ok(shaped.forceLocal.forward >= 0.12,
      `tick ${tick}: the heavy keeps carrying through the turn instead of stopping dead (${shaped.forceLocal.forward})`);
    integrate(ship, shaped);
  }
  // When the motor's own law has cut the burn under the floor (a slower plan, a longer turn), the
  // shaper sees the live turn through the view's targetHeading and restores the carry.
  live.forceLocal.forward = 0.02;
  assert.equal(shapeSteeredManeuver(live, state).forceLocal.forward, 0.12, 'a cut burn is lifted to the carry floor');
  assert.ok(motorMin < request.forceLocal.forward, 'the motor really is easing the burn through the turn');
  // A light hull on the same turn is not shaped.
  const light = { ...ship, mass: 20 };
  state.entities.set(SELF_ID, light);
  const view = { ...live, forceLocal: { forward: 0.01, right: 0 } };
  assert.equal(shapeSteeredManeuver(view, state).forceLocal.forward, 0.01, 'only heavies carry');
});

test('a capital boss whose score owns its attacks is never steered by the motor', () => {
  const state = {
    tick: 5,
    entities: new Map([[SELF_ID, { id: SELF_ID, alive: true, mass: 900, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 }]]),
    capitalBossEncounters: { orders: { [`number:${SELF_ID}`]: { scoreOwnsAttacks: true, forward: 0, brake: false } } },
  };
  const view = { kind: ManeuverKind.HOLD, entityId: SELF_ID, forceLocal: { forward: 0, right: 0 }, torqueYaw: 0.3, boost: false, brake: false, targetHeading: 0 };
  assert.equal(shapeSteeredManeuver(view, state), null, 'the port writes the score-owned request as it stands');
  state.capitalBossEncounters.orders[`number:${SELF_ID}`].scoreOwnsAttacks = false;
  assert.equal(shapeSteeredManeuver(view, state), view, 'a wing keeps the motor');
});

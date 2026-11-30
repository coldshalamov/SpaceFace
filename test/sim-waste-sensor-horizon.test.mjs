// SIM-WASTE-1: sensor contacts keep the hull's avoidance horizon for inert hazards, while
// ships, shots and objectives keep the full sensor range. A hazard that a maneuver cannot reach
// before it re-plans must not build a contact record for every AI hull in every batch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { resetSimCoreFlags, setSimCoreFlags } from '../src/core/simCoreFlags.js';

function fixture(observerSpeed = 70) {
  const sim = createSimulation({ seed: 2011, systems: [aiPorts] });
  sim.state.mode = 'flight';
  const player = sim.spawn({
    type: 'ship', alive: true, team: 0, pos: { x: 400, z: 0 },
    radius: 18, mass: 70, hull: 100, collides: true, data: {},
  });
  sim.state.playerId = player.id;
  const actor = sim.spawn({
    type: 'ship', alive: true, team: 2, pos: { x: 0, z: 0 }, vel: { x: observerSpeed, z: 0 },
    radius: 18, mass: 70, hull: 100, collides: true,
    data: { ai: { passive: true, roe: 'hold_fire', squadId: 'horizon' }, intent: {} },
  });
  return { sim, actor };
}

function spawn(sim, spec) {
  return sim.spawn({
    alive: true, team: 0, vel: { x: 0, z: 0 }, radius: 8, mass: 100, collides: true,
    data: {}, ...spec,
  });
}

function contact(sim, actor, id) {
  return sim.helpers.aiSensors.frameFor(actor.id, 1).contacts.find((c) => c.id === id);
}

function withFlags(flags, fn) {
  const previous = globalThis.__SF_SIM_CORE_FLAGS__;
  setSimCoreFlags({ ...(previous || {}), ...flags });
  try {
    return fn();
  } finally {
    if (previous === undefined) delete globalThis.__SF_SIM_CORE_FLAGS__;
    else globalThis.__SF_SIM_CORE_FLAGS__ = previous;
    resetSimCoreFlags();
  }
}

test('a hazard outside speed * 1.5 s + hull radius + 360 WU is not a contact', () => {
  withFlags({ sensorHazardHorizon: true }, () => {
    const { sim, actor } = fixture(70);
    try {
      const near = spawn(sim, { type: 'asteroid', pos: { x: 400, z: 0 } });
      const far = spawn(sim, { type: 'asteroid', pos: { x: 900, z: 0 } });
      // 70 * 1.5 + 18 + 360 = 483 WU: the 400 WU wall is still cover, the 900 WU one cannot
      // be reached before the next plan.
      assert.ok(contact(sim, actor, near.id), 'a wall inside the avoidance horizon stays');
      assert.equal(contact(sim, actor, far.id), undefined, 'a far wall is not a contact');
    } finally {
      sim.dispose();
    }
  });
});

test('ships, projectiles and objectives keep the full sensor range', () => {
  withFlags({ sensorHazardHorizon: true }, () => {
    const { sim, actor } = fixture(70);
    try {
      const ship = spawn(sim, { type: 'ship', pos: { x: 900, z: 0 }, data: { ai: { passive: true } } });
      const shot = spawn(sim, { type: 'projectile', pos: { x: 900, z: 0 } });
      const objective = spawn(sim, {
        type: 'payload', pos: { x: 900, z: 0 },
        data: { kind: 'cargo', commodityId: 'cmdty_scrap_metal', amount: 1 },
      });
      assert.ok(contact(sim, actor, ship.id), 'a distant ship is still perceived');
      assert.ok(contact(sim, actor, shot.id), 'a distant shot is still perceived');
      assert.ok(contact(sim, actor, objective.id), 'a distant cargo objective is still perceived');
    } finally {
      sim.dispose();
    }
  });
});

test('a fast hull carries the horizon forward with its closing speed', () => {
  withFlags({ sensorHazardHorizon: true }, () => {
    const { sim, actor } = fixture(300);
    try {
      const wall = spawn(sim, { type: 'asteroid', pos: { x: 780, z: 0 } });
      // 300 * 1.5 + 18 + 360 = 828 WU: the wall enters the horizon at attack speed.
      assert.ok(contact(sim, actor, wall.id));
    } finally {
      sim.dispose();
    }
  });
});

test('the legacy full-range read is restored with the flag off', () => {
  withFlags({ sensorHazardHorizon: false }, () => {
    const { sim, actor } = fixture(70);
    try {
      const far = spawn(sim, { type: 'asteroid', pos: { x: 900, z: 0 } });
      assert.ok(contact(sim, actor, far.id), 'the legacy arm still sees the far wall');
    } finally {
      sim.dispose();
    }
  });
});

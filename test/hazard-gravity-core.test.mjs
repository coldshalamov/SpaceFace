import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { runSession } from '../src/systems/runSession.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { activeSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';
import { spaceFieldPullAt } from '../src/data/swarmSpaceLevels.js';
import { GRAVITY_CORE } from '../src/data/hazardTotems.js';

const fields = { name: 'fields', init() { this.rows = new Map(); },
  registerEnvironmental(s) { this.rows.set(s.id, { ...s }); return this.rows.get(s.id); },
  registerExternal(s) { return this.registerEnvironmental(s); },
  updateExternal(id, patch) { const row = this.rows.get(id); if (row) Object.assign(row, patch); return row; },
  unregisterExternal(id) { return this.rows.delete(id); }, hasExternal(id) { return this.rows.has(id); } };

function fixture(t) {
  const sim = createSimulation({ seed: 11, systems: [fields, runSession, survivalArena] });
  t.after(() => sim.dispose());
  const { state, bus, helpers } = sim;
  helpers.combatPhysics = { createAttachment: () => ({ id: 'joint' }), cutAttachment: () => true };
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, radius: 14, mass: 36, hull: 300, hullMax: 300 });
  state.playerId = pilot.id;
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 11 }),
    arenaId: 'lagrange_crucible', phase: 'wave_intro', wave: 1 };
  const arena = sim.registry.get('survivalArena');
  const events = [];
  for (const name of ['swarm:teach', 'hazard:totemMode', 'hazard:totemHum']) bus.on(name, p => events.push({ name, ...p }));
  bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed: 11, arenaId: 'lagrange_crucible', wave: 1 }), tick: state.tick });
  state.run.phase = 'active';
  const core = state.entityList.find(e => e.data?.hazardTotem === 'gravity');
  const kernel = getCombatKernel(sim.registry.ctx);
  const step = () => { state.tick++; state.simTime += SIM_DT; arena.update(SIM_DT, state); };
  const body = (type, team, x, data = {}) => sim.spawn({ type, team, pos: { x: core.pos.x + x, z: core.pos.z },
    vel: { x: 0, z: 0 }, radius: 8, mass: 25, hull: 5000, hullMax: 5000,
    data: { ai: { huntPlayer: true }, ...data } });
  return { state, pilot, core, kernel, step, body, events };
}

test('Lagrange installs a field-free core; pull strengthens on the real line and never moves friendlies', t => {
  const h = fixture(t);
  assert.ok(h.core);
  assert.equal(h.core.mass, 90);
  const level = activeSwarmSpaceLevel(h.state);
  assert.deepEqual({ x: h.core.pos.x - level.at.x, z: h.core.pos.z - level.at.z }, { x: 150, z: 60 });
  assert.ok(level.fieldSpot(h.core.pos.x, h.core.pos.z, GRAVITY_CORE.radius));
  assert.equal(spaceFieldPullAt([level.ambient.core, level.ambient.planet], { x: 150, z: 60 }).magnitude, 0);
  const foe = h.body('drone', 1, 100);
  const loose = h.body('wreck', 1, 120);
  const ally = h.body('ship', 0, 80);
  h.step();
  const dormant = consumePhysicsCommand(foe).impulses[0].x;
  assert.ok(dormant < 0);
  assert.ok(consumePhysicsCommand(loose).impulses[0].x < 0);
  assert.equal(consumePhysicsCommand(ally), null);
  assert.equal(consumePhysicsCommand(h.pilot), null);
  assert.ok(h.events.some(e => e.name === 'swarm:teach' && e.id === GRAVITY_CORE.hint.id));
  const line = h.kernel.attachments.create({ defId: 'tether_standard', ownerId: h.pilot.id, targetId: h.core.id });
  assert.equal(line.ok, true, line.reason);
  h.step();
  const charged = consumePhysicsCommand(foe).impulses[0].x;
  assert.ok(Math.abs(charged / dormant - 3) < 1e-6);
  assert.ok(h.events.some(e => e.name === 'hazard:totemMode' && e.mode === 'charged'));
  assert.ok(h.events.some(e => e.name === 'hazard:totemHum' && e.on));
  h.kernel.attachments.cut(line.attachment.id, h.pilot.id, 'pilot');
  h.step();
  assert.ok(Math.abs(consumePhysicsCommand(foe).impulses[0].x / dormant - 3) < 1e-6);
});

test('charged throat damages hostile hull and identical director runs produce the same impulses', t => {
  function run() {
    const h = fixture(t);
    const foe = h.body('ship', 1, 35);
    const line = h.kernel.attachments.create({ defId: 'tether_standard', ownerId: h.pilot.id, targetId: h.core.id });
    assert.equal(line.ok, true, line.reason);
    const digest = [];
    for (let i = 0; i < 60; i++) {
      h.step();
      const command = consumePhysicsCommand(foe);
      digest.push([command?.impulses[0]?.x, foe.hull]);
    }
    assert.ok(foe.hull < foe.hullMax, 'the live damage route receives throat damage');
    return digest;
  }
  assert.deepEqual(run(), run());
});

test('a latched core collides with the Lagrange rim on the native body owner deterministically', async t => {
  const { createSg02DynamicBodyOwner } = await import('../src/core/sg02DynamicBodyOwner.js');
  async function run() {
    const h = fixture(t);
    const line = h.kernel.attachments.create({ defId: 'tether_standard', ownerId: h.pilot.id, targetId: h.core.id });
    assert.equal(line.ok, true, line.reason);
    const rim = h.state.entityList.filter(e => e.data?.roomToyId?.startsWith('crucible-rim-'));
    assert.ok(rim.length);
    const plate = rim[0];
    const direction = { x: Math.cos(plate.rot), z: Math.sin(plate.rot) };
    h.core.pos.x = plate.pos.x - direction.x * 280;
    h.core.pos.z = plate.pos.z - direction.z * 280;
    h.core.vel.x = direction.x * 800;
    h.core.vel.z = direction.z * 800;
    const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
    try {
      owner.syncFromEntities([...rim, h.core]);
      const body = owner.records.get(h.core.id).body;
      const digest = [];
      let reversed = false;
      for (let i = 0; i < 65; i++) {
        owner.step(SIM_DT, i + 1);
        const velocity = body.linvel();
        if (velocity.x * direction.x + velocity.z * direction.z < -1) reversed = true;
        if (i % 10 === 0) digest.push([h.core.pos.x, h.core.pos.z].map(v => v.toFixed(3)));
      }
      assert.ok(reversed, 'the 90 t body rebounds from the physical rim');
      return digest;
    } finally { owner.dispose(); }
  }
  assert.deepEqual(await run(), await run());
});

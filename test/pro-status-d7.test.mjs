import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { ensureCombatant } from '../src/combat/runtime.js';
import { createLineage, lineageMetrics, PROC_COSTS, tryConsumeProc } from '../src/combat/attackLineage.js';
import { SHIPS } from '../src/data/ships.js';
import {
  ARC_COIL, FIRE_BRAZIER, FOUNDRY_HAZARD_SPOTS, HAZARD_TOTEMS_DEFAULT_ON,
} from '../src/data/hazardTotems.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import {
  createHazardTotemDirector, HAZARD_FIRE_WAKE_EVENT, HAZARD_MODE_EVENT, HAZARD_HUM_EVENT,
  walkHazardFire,
} from '../src/systems/hazardTotems.js';

function fixture(t, { enabled = true, attached = true } = {}) {
  const sim = createSimulation({ seed: 4701, systems: [] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.settings.gameplay.hazardTotems = enabled;
  const player = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
    radius: 14, mass: 18, hull: 10000, hullMax: 10000 });
  state.playerId = player.id;
  state.run = { kind: 'survival', ruleset: 'swarm', arenaId: 'helios_core', phase: 'active',
    seed: 4701, retireToken: 1 };
  const hall = ensureFoundryHall(state);
  const kernel = getCombatKernel(sim.registry.ctx);
  const director = createHazardTotemDirector(sim.registry.ctx);
  const events = [];
  for (const event of [HAZARD_FIRE_WAKE_EVENT, HAZARD_MODE_EVENT, HAZARD_HUM_EVENT]) {
    bus.on(event, (payload) => events.push({ event, payload }));
  }
  if (attached) director.init();
  bus.emit('survivalArena:installed', {});
  const hazards = () => state.entityList.filter((e) => e.alive !== false && e.data?.hazardTotem);
  const brazier = hazards().find((e) => e.data.hazardTotem === 'fire');
  const hostile = (x, z, extra = {}) => sim.spawn({
    type: 'drone', team: 1, radius: 8, mass: 20, hull: 10000, hullMax: 10000,
    pos: { x, z }, ...extra,
    data: { ai: { huntPlayer: true }, ...(extra.data || {}) },
  });
  const step = (count = 1, beforeTick = null) => {
    for (let i = 0; i < count; i++) {
      state.tick++;
      state.simTime = state.tick / 60;
      if (beforeTick) beforeTick(state.tick);
      director.update(SIM_DT, state);
    }
  };
  const toTick = (tick, beforeTick = null) => step(tick - state.tick, beforeTick);
  const latch = (active = true) => {
    state.combat.attachments.byId.testLine = {
      id: 'testLine', state: active ? 'active' : 'cut', ownerId: player.id, targetId: brazier.id,
    };
  };
  const scheduled = (targetId = null) => (state.combat.trace?.events || []).filter((event) =>
    event.kind === 'status.scheduled' && event.statusId === 'status_burning'
    && (targetId == null || event.targetId === targetId));
  const wakes = () => events.filter((event) => event.event === HAZARD_FIRE_WAKE_EVENT).map((event) => event.payload);
  t.after(() => { director.destroy(); kernel.dispose(); sim.dispose(); });
  return { sim, state, bus, player, hall, kernel, director, events, hazards, brazier,
    hostile, step, toTick, latch, scheduled, wakes };
}

test('D7: the fire body uses 1.5 times the actual starter mass, radius 24, and the flag stays off', () => {
  assert.equal(HAZARD_TOTEMS_DEFAULT_ON, false);
  assert.equal(FIRE_BRAZIER.id, 'fire');
  assert.equal(FIRE_BRAZIER.mass, SHIPS.find((ship) => ship.id === 'ship_kestrel').mass * 1.5);
  assert.equal(FIRE_BRAZIER.mass, 27);
  assert.equal(FIRE_BRAZIER.radius, 24);
  assert.equal(FIRE_BRAZIER.procBudget, ARC_COIL.procBudget);
});

test('D7: flag OFF creates no hazard, consumes no entity id, and draws no random number', (t) => {
  const off = fixture(t, { enabled: false });
  const absent = fixture(t, { enabled: false, attached: false });
  assert.deepEqual(off.hazards(), []);
  off.step(240);
  absent.step(240);
  assert.deepEqual([...off.state.entities.keys()], [...absent.state.entities.keys()]);
  assert.equal(off.state.rng(), absent.state.rng());
  assert.equal(off.sim.spawn({ type: 'prop' }).id, absent.sim.spawn({ type: 'prop' }).id);
  assert.deepEqual(off.events, []);
});

test('D7: flag ON adds one brazier 160 WU east of the second coil and retains all three coils', (t) => {
  const h = fixture(t);
  const arcs = h.hazards().filter((body) => body.data.hazardTotem === 'arc');
  assert.deepEqual(arcs.map((body) => body.data.hazardTotemSpot), ['arc_start', 'arc_wing_west', 'arc_wing_east']);
  assert.equal(h.hazards().filter((body) => body.data.hazardTotem === 'fire').length, 1);
  const second = arcs.find((body) => body.data.hazardTotemSpot === 'arc_wing_west');
  assert.equal(h.brazier.pos.x, second.pos.x + 160);
  assert.equal(h.brazier.pos.z, second.pos.z);
  assert.deepEqual(FOUNDRY_HAZARD_SPOTS.find((spot) => spot.kind === 'fire'),
    { id: 'fire_wing_west', kind: 'fire', x: -1365, z: -60 });
  assert.equal(h.brazier.physicsBody.mass, 27);
  assert.equal(h.brazier.physicsBody.radius, 24);
  assert.equal(h.brazier.physicsBody.dynamic, true);
  assert.equal(h.brazier.data.masslineTetherable, true);
  assert.equal(h.brazier.data.throwable, true);
  const ids = h.hazards().map((body) => body.id);
  h.bus.emit('survivalArena:installed', {});
  assert.deepEqual(h.hazards().map((body) => body.id), ids, 'another round keeps the existing bodies');
});

test('D7: dormant fire first paints at tick 120, then every 120, including 90 WU but excluding 91', (t) => {
  const h = fixture(t);
  const { x, z } = h.brazier.pos;
  const inside = [h.hostile(x + 90, z), h.hostile(x + 50, z + 20),
    h.hostile(x + 60, z - 10), h.hostile(x + 20, z + 60)];
  const outside = h.hostile(x + 91, z);
  const crate = h.hostile(x, z + 20, { type: 'prop', data: { kind: 'crate', ai: { huntPlayer: true } } });
  const coldRock = h.hostile(x + 30, z, { type: 'asteroid' });
  h.toTick(119);
  assert.equal(h.scheduled().length, 0);
  h.step();
  const expected = [...inside, crate].map((body) => body.id).sort((a, b) => a - b);
  assert.deepEqual(h.scheduled().map((event) => event.targetId).sort((a, b) => a - b), expected);
  assert.equal(h.scheduled(outside.id).length, 0);
  assert.equal(h.scheduled(coldRock.id).length, 0);
  for (const body of [...inside, crate]) {
    const pending = h.state.combat.entities[body.id].pendingStatuses.filter((status) => status.id === 'status_burning');
    assert.deepEqual(pending.map((status) => [status.stacks, status.applyTick, status.attackerId]), [[1, 121, h.brazier.id]]);
  }
  h.toTick(239);
  assert.equal(h.scheduled().length, expected.length);
  h.step();
  assert.equal(h.scheduled().length, expected.length * 2);
  assert.ok(h.scheduled().every((event) => event.tick === 120 || event.tick === 240));
});

test('D7: an empty dormant pulse still waits 120 ticks before a newly arrived hostile can burn', (t) => {
  const h = fixture(t);
  h.toTick(120);
  const target = h.hostile(h.brazier.pos.x, h.brazier.pos.z);
  h.toTick(239);
  assert.equal(h.scheduled(target.id).length, 0);
  h.step();
  assert.deepEqual(h.scheduled(target.id).map((event) => event.tick), [240]);
});

test('D7: dormant paint reuses flammability, including an already burning asteroid', (t) => {
  const h = fixture(t);
  const rock = h.hostile(h.brazier.pos.x + 20, h.brazier.pos.z, { type: 'asteroid' });
  const runtime = ensureCombatant(h.state, rock, h.kernel.catalog);
  h.kernel.statuses.schedule(rock, runtime, { id: 'status_burning', stacks: 1, durationTicks: 600, applyTick: 0 });
  h.kernel.statuses.advance(rock, runtime, () => ({ ok: true }));
  h.toTick(120);
  assert.deepEqual(h.scheduled(rock.id).map((event) => event.tick), [0, 120]);
});

test('D7: wake checks every recorded point, admits 40 WU not 41, and waits 30 ticks per hostile', (t) => {
  const h = fixture(t);
  const origin = { ...h.brazier.pos };
  const at40 = h.hostile(origin.x, origin.z + 40);
  const at41 = h.hostile(origin.x, origin.z + 41);
  h.latch();
  h.toTick(5);
  assert.equal(h.scheduled().length, 0);
  h.step();
  assert.deepEqual(h.scheduled(at40.id).map((event) => event.tick), [6]);
  assert.equal(h.scheduled(at41.id).length, 0);
  // The fixture moves the body as physics would. The old point remains behind it.
  h.brazier.pos.x += 300;
  const behind = h.hostile(origin.x + 20, origin.z);
  h.step();
  assert.deepEqual(h.scheduled(behind.id).map((event) => event.tick), [7]);
  h.toTick(35);
  assert.equal(h.scheduled(at40.id).length, 1);
  h.step();
  assert.deepEqual(h.scheduled(at40.id).map((event) => event.tick), [6, 36]);
  h.toTick(95);
  assert.deepEqual(h.scheduled(at40.id).map((event) => event.tick), [6, 36, 66]);
  const afterExpiry = h.hostile(origin.x + 10, origin.z);
  h.step();
  assert.equal(h.scheduled(afterExpiry.id).length, 0, 'a point expires exactly 90 ticks after recording');
  assert.deepEqual(h.scheduled(at40.id).map((event) => event.tick), [6, 36, 66]);
});

test('D7: the wake has 15 six-tick samples, sends defensive snapshots, and fades fully after release', (t) => {
  const h = fixture(t);
  const origin = { ...h.brazier.pos };
  h.latch();
  h.toTick(90, (tick) => { h.brazier.pos.x = origin.x + tick * 5; });
  const first = h.wakes().at(-1);
  assert.equal(first.entityId, h.brazier.id);
  assert.equal(first.kind, 'fire');
  assert.equal(first.tick, 90);
  assert.deepEqual(first.points.map((point) => point.tick), Array.from({ length: 15 }, (_, i) => (i + 1) * 6));
  assert.equal(first.points.length, 15);
  const nearNewest = h.hostile(h.brazier.pos.x, h.brazier.pos.z);
  for (const point of first.points) { point.x = 999999; point.tick = 999999; }
  h.step();
  assert.deepEqual(h.scheduled(nearNewest.id).map((event) => event.tick), [91], 'presentation cannot move the actual wake');
  h.toTick(96);
  const second = h.wakes().at(-1);
  assert.equal(second.points.length, 15);
  assert.equal(second.points[0].tick, 12);
  assert.ok(second.points.every((point) => point.x !== 999999 && point.tick <= 96));
  h.latch(false);
  h.step();
  const mode = h.events.filter((event) => event.event === HAZARD_MODE_EVENT && event.payload.kind === 'fire').at(-1).payload;
  assert.equal(mode.mode, 'dormant');
  assert.equal(mode.latched, false);
  h.toTick(185);
  assert.equal(h.wakes().at(-1).points.length, 1);
  h.step();
  assert.deepEqual(h.wakes().at(-1), { entityId: h.brazier.id, kind: 'fire', tick: 186, points: [] });
  assert.equal(h.events.filter((event) => event.event === HAZARD_HUM_EVENT && event.payload.kind === 'fire').length, 0);
});

test('D7: dormant and towed fire never target the pilot, allies or neutrals', (t) => {
  const h = fixture(t);
  const { x, z } = h.brazier.pos;
  h.player.pos.x = x; h.player.pos.z = z;
  const ally = h.hostile(x + 10, z, { team: h.player.team });
  const neutral = h.hostile(x + 20, z, { team: 2 });
  const target = h.hostile(x + 30, z);
  h.toTick(120);
  assert.equal(h.scheduled(target.id).length, 1);
  h.latch();
  h.toTick(126);
  assert.equal(h.scheduled(target.id).length, 2);
  for (const body of [h.player, ally, neutral]) assert.equal(h.scheduled(body.id).length, 0);
  const pending = h.state.combat.entities[target.id].pendingStatuses.filter((status) => status.id === 'status_burning');
  assert.deepEqual(pending.map((status) => status.attackerId), [h.brazier.id, h.player.id]);
});

test('D7: a wake can ignite any hostile body, including one that cannot catch dormant fire', (t) => {
  const h = fixture(t);
  const rock = h.hostile(h.brazier.pos.x, h.brazier.pos.z, { type: 'asteroid' });
  h.latch();
  h.toTick(6);
  assert.equal(h.scheduled(rock.id).length, 1);
  assert.ok(h.state.combat.markedEnvironment.includes(rock.id), 'the status owner enrolls burning matter');
});

test('D7: a refused burn does not consume that hostile\'s wake cooldown', (t) => {
  const h = fixture(t);
  const target = h.hostile(h.brazier.pos.x, h.brazier.pos.z);
  const runtime = ensureCombatant(h.state, target, h.kernel.catalog);
  runtime.immunityTags = ['thermal_immune'];
  h.latch();
  h.toTick(6);
  assert.equal(h.scheduled(target.id).length, 0);
  runtime.immunityTags = [];
  h.step();
  assert.deepEqual(h.scheduled(target.id).map((event) => event.tick), [7]);
});

test('D7: one paint action pays the Arc shared proc budget; all direct recipients share it', () => {
  const lineage = createLineage({ spec: { digest: 'hazard_fire_test', constraints: {
    lineageProcBudget: FIRE_BRAZIER.procBudget, sameTargetCooldownTicks: 0,
  } }, lineageId: 'fire:test', createdTick: 120 });
  const crowd = Array.from({ length: 8 }, (_, index) => ({ id: index + 1, valid: true }));
  const first = walkHazardFire([...crowd].reverse(), lineage, { tick: 120 });
  assert.deepEqual(first.hits.map((hit) => hit.id), crowd.map((hit) => hit.id));
  assert.equal(lineageMetrics(lineage).consumed, PROC_COSTS.statusReactionChild);
  assert.equal(walkHazardFire(crowd, lineage, { tick: 120 }).hits.length, 0, 'one action does not revisit bodies');
  assert.equal(lineageMetrics(lineage).consumed, PROC_COSTS.statusReactionChild, 'an empty repeat costs nothing');
  assert.equal(tryConsumeProc(lineage, PROC_COSTS.chain * 2, 'chain').ok, true);
  const denied = walkHazardFire([{ id: 99, valid: true }], lineage, { tick: 120 });
  assert.deepEqual(denied.hits, []);
  assert.deepEqual(denied.suppressed, [{ id: 99, reason: 'proc_budget' }]);
  assert.equal(lineageMetrics(lineage).remaining, 0);
  assert.equal(lineageMetrics(lineage).suppressed, 1);
});

test('D7: retiring the Foundry clears the published wake and removes the hazard bodies', (t) => {
  const h = fixture(t);
  h.latch();
  h.toTick(12);
  assert.equal(h.wakes().at(-1).points.length, 2);
  h.state.run.phase = 'inactive';
  h.step();
  assert.deepEqual(h.wakes().at(-1).points, []);
  assert.deepEqual(h.hazards(), []);
});

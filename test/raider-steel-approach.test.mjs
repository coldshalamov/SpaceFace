import assert from 'node:assert/strict';
import test from 'node:test';
import { raiderRoundsSteel, raiderSteelApproach } from '../src/ai/raiderApproach.js';
import { primitiveBlocksSegment } from '../src/combat/lineOfSight.js';
import { createSimulation } from '../src/core/sim.js';
import { DOCTRINE_TELEGRAPH_TICKS } from '../src/data/aiPhaseTable.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';

const RAIDER = 'tether_control_raider';
// A lone ingot stack in the start court, 60 by 48. Every pose below is measured from its middle.
const STACK = 'foundry_start_ingots_5';
const BEHIND = { x: 10, z: -66 };
const PILOT = { x: -5, z: 55 };

const blocks = (a, b, piece, pad = 0) => primitiveBlocksSegment(a, b, { kind: 'obb', ...piece.pos, rot: 0,
  hx: piece.halfX + pad, hz: piece.halfZ + pad });

// Only the planner and its ports tick. Ships stay where the test puts them.
function fight(t, { wave = 9, kind = RAIDER, ship: at = BEHIND, pilot: pilotAt = PILOT, others = [] } = {}) {
  const sim = createSimulation({ seed: 47, systems: [createTacticalAISystem(), aiPorts] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: 280, z: 0 }, mass: 38, hull: 408, radius: 12 });
  state.playerId = pilot.id;
  state.run = { kind: 'survival', arenaId: FOUNDRY_ARENA_ID, ruleset: 'swarm', phase: 'active', wave };
  const hall = ensureFoundryHall(state);
  const stack = hall.solids.find(s => s.id === STACK);
  const from = ({ x, z }) => ({ x: stack.pos.x + x, z: stack.pos.z + z });
  for (const s of hall.solids) {
    if (Math.hypot(s.pos.x - stack.pos.x, s.pos.z - stack.pos.z) > 420) continue;
    sim.spawn({ type: 'station', pos: { ...s.pos }, radius: s.radius, collides: true, fixedBody: true,
      data: { foundryHallPiece: s.hallPiece, roomDynamic: false, foundryHallBox: { hx: s.halfX, hz: s.halfZ } } });
  }
  Object.assign(pilot.pos, from(pilotAt));
  const enter = (id, pos) => {
    const spec = makeEnemySpawnSpec(id, 2, from(pos), { startedTick: state.tick });
    const e = sim.spawn(applySwarmFeelSpec(spec, id, swarmFeel(state)));
    e.data.runCohort = 'survival';
    Object.assign(e.data.ai, { hostileTeams: [0],
      activity: { kind: 'attack_run', reason: 'survival_pursuit', targetId: pilot.id } });
    return e;
  };
  const ship = enter(kind, at);
  const rest = others.map(([id, pos]) => enter(id, pos));
  const tactics = () => sim.registry.get('tacticalAI').brain;
  return {
    sim, state, hall, stack, pilot, ship, rest, from,
    /** True when this point (from the stack's middle) is off the near-side corner with room for the hull. */
    offCorner: (g, side) => g.x * side > stack.halfX + ship.radius && g.z < -stack.halfZ - ship.radius,
    place: (e, pos) => Object.assign(e.pos, from(pos)),
    record: (e = ship) => tactics()?.combatDoctrine.byEntity.get(e.id),
    goal: (e = ship) => {
      const g = tactics().maneuver.inspect(e.id).lastRequest.goal;
      return { x: g.pointX - stack.pos.x, z: g.pointZ - stack.pos.z };
    },
    /** Steps, and the first tick count at which the Raider left its quiet approach (or null). */
    step(n, e = ship) {
      let left = null;
      for (let i = 1; i <= n; i++) {
        sim.step();
        if (left === null && tactics().combatDoctrine.byEntity.get(e.id)?.phase === 'spool_cue') left = i;
      }
      return left;
    },
  };
}

const plug = (f, x, z) => f.hall.solids.push({ id: `plug_${x}_${z}`, hallPiece: 'obstacle', pos: f.from({ x, z }), halfX: 10, halfZ: 10 });

test('a round nine Raider behind a machine stays quiet and flies for its corner', t => {
  const f = fight(t);
  assert.ok(blocks(f.ship.pos, f.pilot.pos, f.stack));
  assert.ok(Math.hypot(f.ship.pos.x - f.pilot.pos.x, f.ship.pos.z - f.pilot.pos.z) < 140, 'inside the warning range');
  assert.equal(f.step(60), null);
  assert.equal(f.record().phase, 'flank');
  assert.equal(f.record().telegraph, null);
  const goal = f.goal();
  assert.ok(f.offCorner(goal, 1), JSON.stringify(goal));
  assert.ok(f.hall.solids.every(s => !blocks(f.ship.pos, f.from(goal), s, f.ship.radius)), 'the hull fits the whole leg');
});

// The cause, and the fence: the same pose in any other round still warns through the steel.
for (const wave of [8, 10, 22, 28]) {
  test(`round ${wave} is unchanged`, t => {
    const f = fight(t, { wave });
    assert.ok(f.step(30) !== null);
  });
}

test('it warns on the next decision once the line opens', t => {
  const f = fight(t);
  assert.equal(f.step(40), null);
  f.place(f.ship, { x: 75, z: 0 });
  assert.ok(!blocks(f.ship.pos, f.pilot.pos, f.stack));
  const left = f.step(12);
  assert.ok(left !== null);
  assert.equal(f.record().telegraph.kind, 'attach_spool');
});

test('a pilot hugging the steel with a clear line gets no free quiet', t => {
  const f = fight(t, { ship: { x: 100, z: 60 }, pilot: { x: 0, z: 37 } });
  assert.ok(!blocks(f.ship.pos, f.pilot.pos, f.stack) && blocks(f.ship.pos, f.pilot.pos, f.stack, 18));
  assert.ok(f.step(30) !== null);
});

test('a pilot hugging the far face is still behind steel', t => {
  const f = fight(t, { pilot: { x: 0, z: 37 } });
  assert.equal(f.step(60), null);
  assert.ok(f.offCorner(f.goal(), 1), JSON.stringify(f.goal()));
});

test('an announced rope neither bends nor cancels when the pilot ducks', t => {
  const f = fight(t, { ship: { x: 75, z: 0 } });
  for (let i = 0; i < 30 && f.record()?.phase !== 'spool_cue'; i++) f.sim.step();
  assert.equal(f.record().phase, 'spool_cue');
  const { startedTick } = f.record().telegraph;
  f.place(f.pilot, { x: -60, z: 0 });
  assert.ok(blocks(f.ship.pos, f.pilot.pos, f.stack));
  const phases = new Set();
  // A ship decides once on sight, then every sixth tick on its own slot. A warning that began on
  // sight can therefore end up to five ticks late, but never early.
  while (f.state.tick < startedTick + DOCTRINE_TELEGRAPH_TICKS + 6) {
    f.sim.step();
    phases.add(f.record().phase);
    if (f.record().phase === 'spool_cue') assert.equal(f.record().telegraph.startedTick, startedTick);
    else assert.ok(f.state.tick - startedTick >= DOCTRINE_TELEGRAPH_TICKS, `cut short at ${f.state.tick - startedTick}`);
  }
  assert.deepEqual([...phases], ['spool_cue', 'attach_window']);
});

test('a sealed corner sends it round the other end, and two sealed corners leave today\'s attack', t => {
  const one = fight(t);
  plug(one, 75, -69);
  assert.equal(one.step(60), null);
  assert.ok(one.offCorner(one.goal(), -1), JSON.stringify(one.goal()));
  const both = fight(t);
  plug(both, 75, -69);
  plug(both, -75, -69);
  assert.ok(both.step(30) !== null);
});

test('circling behind one machine buys five seconds and no more', t => {
  const f = fight(t);
  const left = f.step(360);
  assert.ok(left >= 290 && left <= 345, `warned at ${left}`);
});

test('a broken machine stops counting at once', t => {
  const f = fight(t);
  assert.equal(f.step(30), null);
  f.hall.solids.splice(f.hall.solids.indexOf(f.stack), 1);
  assert.ok(f.step(12) !== null);
});

test('a last Raider pressing in also rounds the steel, in round nine only', t => {
  for (const wave of [9, 8]) {
    // A pack ship only presses inside 200, so the two stand about 180 apart with the stack between.
    const f = fight(t, { wave, ship: { x: 10, z: -90 }, pilot: { x: -5, z: 90 } });
    assert.ok(blocks(f.ship.pos, f.pilot.pos, f.stack));
    Object.assign(f.ship.data.ai, { combatDoctrineId: 'pack_pursuit', swarmLastStand: true });
    f.step(60);
    assert.equal(f.record().phase, 'press');
    const { x, z } = f.goal();
    // The corner stands off by the hull, its 3 WU skirt and 24 more.
    const off = f.ship.radius + 27;
    const atCorner = Math.hypot(x - f.stack.halfX - off, z + f.stack.halfZ + off) < 1;
    assert.equal(atCorner, wave === 9, `round ${wave}: ${x}, ${z}`);
  }
});

// A choreographed ship skips the planner's detour, and would only sit there quiet.
test('the round\'s mixed squad stays quiet too, and no formation takes its Raiders\' helm', t => {
  const raiders = [{ x: -10, z: -62 }, { x: 24, z: -75 }, { x: -22, z: -80 }];
  const f = fight(t, { others: [...raiders.map(p => [RAIDER, p]),
    ['bruiser_brawler', { x: 150, z: -160 }], ['bruiser_brawler', { x: -160, z: -150 }], ['bruiser_brawler', { x: 0, z: -190 }]] });
  for (const e of [f.ship, ...f.rest]) Object.assign(e.data.ai, { squadId: 'r9_escort', wingId: 'r9_escort' });
  f.step(60);
  const four = [f.ship, ...f.rest.slice(0, 3)];
  // The squad may keep some in reserve, and those carry no attack of their own.
  const attacking = four.map(e => f.record(e)).filter(Boolean);
  assert.ok(attacking.length > 0);
  for (const row of attacking) assert.equal(row.phase, 'flank');
  for (const e of four) assert.equal(e.data.ai.squadRecipe, undefined);
});

test('other ships, other orders and other places never ask', t => {
  const f = fight(t);
  const self = (combatDoctrineId, id = f.ship.id) => ({ id, combatDoctrineId });
  assert.equal(raiderRoundsSteel(f.state, self(RAIDER)), f.ship);
  for (const id of ['brawler_commit', 'scissorwake', 'interceptor_flyby', null]) {
    assert.equal(raiderRoundsSteel(f.state, self(id)), null, String(id));
  }
  assert.equal(raiderRoundsSteel(f.state, self(RAIDER, -1)), null, 'a ship that is gone');
  const corsair = fight(t, { kind: 'corsair_raider' });
  for (const id of [RAIDER, 'pack_pursuit']) {
    assert.equal(raiderRoundsSteel(corsair.state, self(id, corsair.ship.id)), null);
  }
  f.state.run.wave = undefined;
  assert.equal(raiderRoundsSteel(f.state, self(RAIDER)), null, 'Adventure has no round');
  assert.equal(raiderSteelApproach(null, {}, { pos: { x: 0, z: 0 } }, { pos: { x: 9, z: 9 } }, 0, {}), false);
});

const plain = () => planFoundryHall({ at: { x: 0, z: 0 } });
const ask = (hall, hull, a, b, tick, out = {}) =>
  (raiderSteelApproach(hall, hull, { pos: a, radius: 18 }, { pos: b }, tick, out) ? out : null);

test('a pilot weaving past the edge of the machine cannot swing it from corner to corner', () => {
  const hall = plain(), { pos } = hall.solids.find(s => s.id === STACK);
  const a = { x: pos.x - 10, z: pos.z - 60 };
  const inside = { x: pos.x + 28, z: pos.z + 55 }, outside = { x: pos.x + 32, z: pos.z + 55 };
  // Asked fresh, the two pilots want opposite ends.
  assert.ok(ask(hall, {}, a, inside, 0).x < pos.x && ask(hall, {}, a, outside, 0).x > pos.x);
  const hull = {}, first = { ...ask(hall, hull, a, inside, 0) };
  for (let tick = 6; tick < 180; tick += 6) {
    assert.deepEqual(ask(hall, hull, a, (tick / 6) % 2 ? outside : inside, tick), first);
  }
  assert.ok(ask(hall, hull, a, outside, 186).x > pos.x, 'and it is free to think again later');
});

test('a wall between two rooms stays with the level\'s own route', () => {
  const hall = plain();
  const a = { x: 1060, z: 400 }, b = { x: 1240, z: 400 };
  hall.solids.push({ id: 'crate', hallPiece: 'obstacle', pos: { x: 1095, z: 400 }, halfX: 8, halfZ: 8 });
  assert.ok(blocks(a, b, hall.solids.at(-1)));
  assert.equal(ask(hall, {}, a, b, 0), null);
});

test('far ships keep their ordinary approach', () => {
  const hall = plain(), { pos } = hall.solids.find(s => s.id === STACK);
  const a = { x: pos.x, z: pos.z - 220 }, b = { x: pos.x, z: pos.z + 210 };
  assert.equal(ask(hall, {}, a, b, 0), null);
  assert.ok(ask(hall, {}, { x: a.x, z: a.z + 30 }, b, 0));
});

// Follow the corners round every fixed machine in the hall. No leg may cross steel. A tight bay can
// seal both ends and hand back to today's attack, but most chases have to end with a clear line.
test('no machine in the hall sends a Raider through steel, and most chases open the line', t => {
  const hall = plain();
  let opened = 0, asked = 0;
  for (const piece of hall.solids.filter(s => s.hallPiece === 'obstacle')) {
    for (let side = 0; side < 8; side++) {
      const a = side * Math.PI / 4, rx = piece.halfX + 32, rz = piece.halfZ + 32;
      let p = { x: piece.pos.x + Math.cos(a) * rx, z: piece.pos.z + Math.sin(a) * rz };
      const b = { x: piece.pos.x - Math.cos(a) * rx, z: piece.pos.z - Math.sin(a) * rz };
      const inSteel = (q, pad) => hall.solids.some(s => Math.abs(q.x - s.pos.x) < s.halfX + pad && Math.abs(q.z - s.pos.z) < s.halfZ + pad);
      if (inSteel(p, 18) || inSteel(b, 12)) continue;
      const hull = {};
      let goal = ask(hall, hull, p, b, 0);
      if (!goal) continue;
      asked++;
      let tick = 0;
      for (; goal && tick < 600; tick += 6) {
        const length = Math.hypot(goal.x - p.x, goal.z - p.z), step = Math.min(1, 13 / length);
        const next = { x: p.x + (goal.x - p.x) * step, z: p.z + (goal.z - p.z) * step };
        assert.ok(hall.solids.every(s => !blocks(p, next, s)), `${piece.id} side ${side}`);
        p = next;
        goal = ask(hall, hull, p, b, tick + 6);
      }
      if (hall.solids.every(s => !blocks(p, b, s))) opened++;
    }
  }
  t.diagnostic(`${opened} of ${asked} chases opened the line`);
  assert.ok(asked > 50, `only ${asked} chases`);
  assert.ok(opened > asked * 0.75, `${opened} of ${asked} ended with a clear line`);
});

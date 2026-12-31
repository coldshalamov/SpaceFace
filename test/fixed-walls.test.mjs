// A room's walls are kept, not asked. This runs a real Foundry fight in the production sim host with every
// reader of the kept walls also asking the slow way (SF_FIXED_VERIFY) and stopping on the first difference:
// a wall is born, doors slide, a panel is broken and springs, walls go, and a wall is resized.
// The last test changes a wall without telling anyone, and must be caught.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.SF_FIXED_VERIFY = '1';
process.env.SF_CLASSIFY_VERIFY = '1';
const { bootSimHost } = await import('../scripts/test-kit/simHost.mjs');
const { createBus } = await import('../src/core/eventBus.js');
const { CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID, crucibleSetupFor, requestCrucibleRun } = await import('../src/ui/crucibleLaunch.js');
const { SWARM_RULESET } = await import('../src/data/swarmMode.js');
const { swarmStartAtRound } = await import('../src/data/swarmLadder.js');
const { queuePhysicsImpulse } = await import('../src/core/physicsAuthority.js');
const { isWallAtRest, markFixedWall, FIXED_VERIFY } = await import('../src/core/fixedWalls.js');
const { stampAssistChain } = await import('../src/combat/impulseKernel.js');
const { appendEntityIndex, ensureEntityIndex, removeEntityIndex } = await import('../src/core/entityIndex.js');
const { stationsNear } = await import('../src/core/entityQuery.js');
const L = await import('../src/core/battle/battleLayout.js');

function swarmOptions() {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET, seed: 73311, startWave: swarmStartAtRound('12').startWave });
  assert.ok(setup?.ok && requestCrucibleRun(bus, setup, SWARM_RULESET));
  return opts;
}

let h, state, arena, battle;
const player = () => state.entities.get(state.playerId);
const run = async (n) => { for (let i = 0; i < n; i++) { player().flags.invuln = true; await h.send(1); } };
const walls = () => state.entityList.filter((e) => e.type === 'station' && e.alive);
const row = (e) => battle._outside.indexOf(e);
const column = (name, e) => battle._table.world.out[name][row(e)];

before(async () => {
  assert.equal(FIXED_VERIFY, true);
  h = await bootSimHost({ seed: 73311, initExtra: { bridgeAll: true }, boot: { kind: 'swarm', opts: swarmOptions(),
    beforeCommands: [{ kind: 'settings', key: 'settings.gameplay.lightSwarm', value: true }] } });
  state = h.state;
  arena = h.registry.get('survivalArena');
  battle = h.registry.get('battle');
  await h.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  await h.enterFlight({ steps: 1 });
  for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await h.send(1); }
  for (let i = 0; i < 900 && !(state.run.phase === 'active' && state.battle?.enemies > 0); i++) await run(1);
  h.registry.get('survivalRun')._onWaveCleared = () => {};
});
after(() => h?.dispose());

test('a fight among walls at rest reads the same as asking every wall', async () => {
  assert.ok(walls().filter(isWallAtRest).length > 200, `walls at rest: ${walls().filter(isWallAtRest).length}`);
  assert.ok(battle._table.world.h[L.H_ON] > 200);
  await h.send(0, { kind: 'domEvent', d: { type: 'keydown', code: 'KeyW', key: 'w', pressed: true } });
  // Round 12's shutters slide through the physics step: walls that are awake.
  const doors = walls().filter((e) => e.data.roomDynamic), from = doors.map((e) => [e.pos.x, e.pos.z]);
  assert.ok(doors.length > 0 && !doors.some(isWallAtRest));
  const slid = () => doors.some((e, i) => Math.hypot(e.pos.x - from[i][0], e.pos.z - from[i][1]) > 5);
  await run(60);
  for (let i = 0; i < 900 && !slid(); i++) await run(1);
  assert.ok(slid(), 'a door slid');
});

test('the level\'s walls are born, a door comes down and goes up, and a wall opens', async () => {
  const level = arena.foundryLevel, plain = walls().length;
  state.run.telemetry.foundryLevel = { through: 6 };
  level.startStage(1);
  await run(3);
  const inner = walls().length;
  assert.ok(inner > plain, `the level's walls were born: ${plain}, ${inner}`);
  level.setShutter(true);
  await run(3);
  assert.ok(walls().length > inner, 'the door came down');
  level.setShutter(false);
  await run(3);
  assert.equal(walls().length, inner);
  assert.ok(level.openWall('fuel_wall', 'stage'));
  await run(3);
  assert.ok(walls().length < inner);
});

test('a struck panel springs and rests again, then breaks', async () => {
  const p = player();
  const panels = [...arena._hall.patches.values()].filter((e) => e.alive && isWallAtRest(e));
  const near = (e) => Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
  const panel = panels.sort((a, b) => near(a) - near(b))[0], x = panel.pos.x;
  queuePhysicsImpulse(panel, { x: panel.mass * 6, y: 0, z: 0 });
  await run(4);
  assert.notEqual(panel.pos.x, x);
  assert.equal(isWallAtRest(panel), false);
  for (let i = 0; i < 400 && !isWallAtRest(panel); i++) await run(1);
  assert.equal(panel.pos.x, x);
  await run(2);
  assert.equal(arena.breakCover(panel, state.playerId, null), true);
  await run(1);
  assert.equal(row(panel), -1);
  await run(5);
});

test('a claimed wall is the pilot\'s until the claim runs out', async () => {
  const wall = battle._outside.find((e) => e.type === 'station' && isWallAtRest(e));
  assert.equal(column('O_CREDIT', wall), 0);
  stampAssistChain(wall, { rootActorId: state.playerId, rootVerb: 'weapon_hit',
    startedAt: state.simTime - 3.8, startedTick: state.tick - 228, hops: 0 });
  await run(2);
  assert.equal(column('O_CREDIT', wall), 1);
  await run(20);
  assert.equal(column('O_CREDIT', wall), 0);
});

test('a room that changes size moves and resizes its marked walls', async () => {
  const wall = battle._outside.find((e) => e.type === 'station' && isWallAtRest(e));
  const box = wall.data.foundryHallBox || wall.data.levelSolidBox;
  wall.pos.x += 40; box.hx += 10; wall.team = 3;
  markFixedWall(wall);
  await run(1);
  assert.equal(column('O_TEAM', wall), 3);
  await run(10);
});

test('a reader of the steel near it hears a wall come, move in, slide off and go', () => {
  const steel = (id, x) => ({ id, type: 'station', alive: true, radius: 10, pos: { x, z: 0 },
    data: { roomSolidId: `room-${id}`, roomDynamic: false } });
  const here = steel(1, 0), far = steel(2, 5000), dock = { id: 3, type: 'station', alive: true, radius: 10, pos: { x: 9000, z: 0 }, data: {} };
  const scene = { tick: 1, entityList: [], entities: new Map() };
  const index = ensureEntityIndex(scene);
  const keeps = new WeakMap(), near = () => stationsNear(keeps, scene, -50, -50, 50, 50).map((e) => e.id);
  const stand = (e) => { scene.entityList.push(e); scene.entities.set(e.id, e); appendEntityIndex(index, e); index._sourceLength = scene.entityList.length; };
  index._sourceList = scene.entityList;
  index.ready = true;
  for (const e of [here, far, dock]) stand(e);
  assert.deepEqual(near(), [1, 3], 'steel far away is left out; a loose station never is');
  const born = steel(4, 30);
  stand(born);
  assert.deepEqual(near(), [1, 3, 4]);
  far.pos.x = 40;
  markFixedWall(far);
  assert.deepEqual(near(), [1, 2, 3, 4], 'moved in, with a mark');
  far.pos.x = 5000; far.radius = 5000;
  markFixedWall(far);
  assert.deepEqual(near(), [1, 2, 3, 4], 'and a resized one still reaches');
  removeEntityIndex(index, born);
  assert.deepEqual(near(), [1, 2, 3], 'gone with its lane');
  const lost = steel(5, 5000);
  stand(lost);
  assert.deepEqual(near(), [1, 2, 3]);
  lost.pos.x = 0;
  assert.throws(near, /SF_FIXED_VERIFY\] stations near.*5 is not among them/, 'moved in without a mark');
});

test('a wall changed without a mark stops the test build', async () => {
  const wall = battle._outside.findLast((e) => e.type === 'station' && isWallAtRest(e));
  wall.team += 4;
  await assert.rejects(async () => { await run(1); }, /SF_FIXED_VERIFY/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { createRunState } from '../src/core/runState.js';
import { physics } from '../src/core/physics.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { fields } from '../src/systems/fields.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { swarmPilotHasActed, swarmPilotHasEngaged } from '../src/systems/swarmSafety.js';

async function pit(t) {
  const seed = 465;
  const sim = createSimulation({ seed, systems: [input, actions, flightV3, collisionConsequences, fields, physics, combat, tetherGameplay] });
  const { state, registry, bus } = sim;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: { x: 0, z: 0 }, rot: 0, player: state.player }));
  state.playerId = pilot.id;
  ensureFoundryHall(state);
  const wasp = (x, z) => {
    const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x, z });
    Object.assign(spec.data, { runCohort: 'survival', runWave: 1 });
    Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
    return sim.spawn(applySwarmFeelSpec(spec, 'wasp_swarmer', swarmFeel(state)));
  };
  const rock = (x, z, r = 6) => sim.spawn({ type: 'asteroid', pos: { x, z }, vel: { x: 0, z: 0 },
    radius: r, mass: 30, hull: 100, hullMax: 100, physicsBody: { mass: 30, dynamic: true, ccd: true },
    data: { typeId: 'ast_common_rock' } });
  const send = e => registry.get('input').ingestLaneDomEvent(e);
  const down = (code, aim) => {
    if (aim) send({ type: 'cursorProjection', ...aim, tetherPointer: aim });
    send(flightKeyDownDescriptor(state, { code }, () => aim || null));
  };
  const up = code => send(flightKeyUpDescriptor({ code }));
  const tap = (code, aim) => { down(code, aim); up(code); };
  const step = (n = 1) => { for (let i = 0; i < n; i++) sim.step(SIM_DT); };
  const prepare = async () => {
    registry.get('combat').ensureKernel();
    assert.ok(await solver.prepareBackend(state, { reset: true }));
    assert.ok(solver._sg02._floorLaw);
    step(10);
  };
  const hits = [], kills = [], fired = [], denied = [];
  bus.on('audio:cue', e => { if (e.id === 'ui_deny') denied.push(state.tick); });
  bus.on('combat:collisionConsequence', e => {
    if (e.damageApplied) hits.push([e.provenance.actorId, e.targetId, e.provenance.tag, e.otherId]);
  });
  bus.on('entity:killed', e => kills.push([e.killerId, e.id]));
  bus.on('fields:plowLaunched', e => fired.push(e.ids));
  return { state, pilot, wasp, rock, prepare, step, tap, down, up, hits, kills, fired, denied };
}

test('launching a full Plow does not play a refusal', async t => {
  const p = await pit(t);
  const rock = p.rock(80, 0);
  await p.prepare();
  p.tap('Digit5'); p.step(5);
  p.tap('Digit5'); p.step();
  assert.deepEqual(p.fired, [[rock.id]]);
  assert.deepEqual(p.denied, []);
});

test('the manual Plow press starts the fight, previewing a power and carrying a field into the next round do not', async t => {
  const p = await pit(t);
  p.state.settings.gameplay.powerFire = 'aim';
  await p.prepare();
  p.down('Digit1'); p.step(12);
  assert.equal(swarmPilotHasActed(p.state), false);
  assert.equal(swarmPilotHasEngaged(p.state), false);
  p.down('Digit5'); p.step();
  assert.equal(swarmPilotHasActed(p.state), true);
  assert.equal(swarmPilotHasEngaged(p.state), true);
  p.state.run.wave++;
  p.up('Digit5'); p.step(4);
  assert.ok(p.state.fields.coneActive);
  assert.equal(swarmPilotHasActed(p.state), false);
  assert.equal(swarmPilotHasEngaged(p.state), false);
});

for (const offset of [0, 56, 95]) test(`opening Plow against two rows of Wasps, lane offset ${offset}`, async t => {
  const p = await pit(t);
  const zs = [-28, 0, 28];
  const front = zs.map(z => p.rock(75, z));
  const guards = [175, 270].flatMap(x => zs.map(z => p.wasp(x, z + offset)));
  await p.prepare();
  assert.ok(front.every(r => r.pos.y < -15));
  p.tap('Digit5'); p.step(45);
  assert.ok(front.every(r => Math.abs(r.pos.y) < 1));
  assert.equal(p.state.fields.plow.held.length, 3);
  assert.deepEqual(p.kills, []);
  p.tap('Digit5'); p.step(54);
  // The same wall catches both ranks, only their near edge, or nothing.
  // Derive which stone can hit which ship from their launch lines.
  const expected = [];
  guards.forEach((g, i) => {
    const stone = front[zs.indexOf(zs[i % zs.length] + offset)];
    if (stone) expected.push([p.pilot.id, g.id, 'plow_launch', stone.id]);
    else assert.ok(g.alive && g.hull === g.hullMax);
  });
  const byTarget = (a, b) => a[1] - b[1];
  assert.deepEqual(p.hits.sort(byTarget), expected);
  assert.deepEqual(p.kills.sort(byTarget), expected.map(([actor, id]) => [actor, id]));
  if (offset === 0) {
    assert.ok(front.every(r => r.vel.x > 0 && r.vel.x < 250), 'both hits cost speed');
    const hull = p.pilot.hull;
    p.down('KeyW'); p.step(155);
    assert.ok(p.pilot.pos.x > 300, 'the starting ship fits through both former rows');
    assert.equal(p.pilot.hull, hull);
  } else if (offset === 95) {
    assert.ok(front.every(r => r.vel.x > 320), 'no impact tax on a miss');
    p.step(60);
    assert.ok(front.every(r => r.pos.y < -15), 'the load falls back to the floor after a miss');
  }
});

test('the Plow leaves a bare cargo tow alone', async t => {
  const p = await pit(t);
  const tow = p.rock(80, 0);
  const stone = p.rock(95, 30);
  await p.prepare();
  p.tap('KeyF', { ...tow.pos, pickId: tow.id, pickGeneration: tow.occupantGeneration, active: true, screenX: 750, screenY: 320 });
  p.step(2);
  assert.equal(p.state.player.tether.targetId, tow.id);
  p.tap('Digit5'); p.step(4);
  assert.deepEqual(p.state.fields.plow.held.map(r => r.id), [stone.id]);
  p.tap('Digit5'); p.step();
  assert.deepEqual(p.fired, [[stone.id]]);
  assert.equal(p.state.player.tether.targetId, tow.id);
});

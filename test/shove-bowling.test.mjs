import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { input, applyFlightKeyEvent } from '../src/systems/input.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';
import { fields } from '../src/systems/fields.js';
import { battle } from '../src/systems/battle.js';
import { survivalRewards, SWARM_ROOM_KILL_PAY } from '../src/systems/survivalRewards.js';
import { physics } from '../src/core/physics.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { combat } from '../src/systems/combat.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { isTumbling } from '../src/combat/tumbleStatus.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { actions } from '../src/systems/actions.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';
import * as L from '../src/core/battle/battleLayout.js';

await preloadBattleCore();

function fullFight(t, chasing = true) {
  const seed = 486;
  const pilots = chasing ? [createTacticalAISystem(), aiPorts] : [];
  const sim = createSimulation({ seed, systems: [input, ...pilots, tumbleStates,
    collisionConsequences, actions, flightV3, fields, physics, combat] });
  const { state, registry, bus } = sim;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { phase: 'active', wave: 3 });
  Object.assign(state.settings.gameplay, { powerFire: 'press', controlScheme: 'pilot', physicsBackend: 'rapier-dynamic' });
  const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0,
    pos: { x: 0, z: 0 }, rot: 0, player: state.player }));
  state.playerId = pilot.id;
  const wasp = (x, z, vx = 0, vz = 0) => {
    const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x, z });
    spec.vel = { x: vx, z: vz };
    Object.assign(spec.data, { runCohort: 'survival', runWave: 3 });
    Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
    return sim.spawn(applySwarmFeelSpec(spec, 'wasp_swarmer', swarmFeel(state)));
  };
  const cast = async () => {
    registry.get('combat').ensureKernel();
    assert.ok(await solver.prepareBackend(state, { reset: true }));
    sim.step();
    applyFlightKeyEvent(registry.get('input'), { code: 'Digit2', pressed: true });
    applyFlightKeyEvent(registry.get('input'), { code: 'Digit2', pressed: false });
  };
  return { sim, state, pilot, bus, wasp, cast };
}

test('a Kestrel can bowl one pursuing Swarm Wasp into another outside Shove range', async t => {
  const { sim, state, pilot, bus, wasp, cast } = fullFight(t);
  const a = wasp(143, 0), b = wasp(230, 0);
  const hits = [], kills = [];
  bus.on('combat:collisionConsequence', p => {
    if (p.damageApplied) hits.push([p.targetId, p.otherId, p.provenance.actorId, p.provenance.tag]);
  });
  bus.on('entity:killed', p => kills.push([p.id, p.killerId]));
  await cast();
  sim.runTicks(13);
  assert.ok(a.vel.x < -20 && !isTumbling(state, a));
  sim.runTicks(8);
  assert.ok(isTumbling(state, a) && a.vel.x > 80 && a.vel.x < 130);
  assert.ok(!isTumbling(state, b) && b.vel.x < 0 && b.pos.x > 170);
  sim.runTicks(36);
  assert.deepEqual(hits.sort(), [[a.id, b.id, pilot.id, 'field_repulsor'], [b.id, a.id, pilot.id, 'field_repulsor']]);
  assert.deepEqual(kills.sort(), [[a.id, pilot.id], [b.id, pilot.id]]);
});

for (const vx of [-85, 0, 65]) test(`a Shove respects the approach, sideways drift and Unmoored response at vx=${vx}`, async t => {
  const { sim, state, bus, wasp, cast } = fullFight(t, false);
  const hull = wasp(83, 0, vx, 23);
  let hit;
  bus.on('combat:tumbled', p => {
    if (p.victimId !== hull.id || hit) return;
    const len = Math.hypot(p.dirX, p.dirZ);
    const x = p.dirX / len, z = p.dirZ / len;
    const along = () => hull.vel.x * x + hull.vel.z * z;
    const across = () => hull.vel.z * x - hull.vel.x * z;
    hit = { x, z, along, across, before: along(), drift: across(), dv: p.deltaV, spin: p.spin };
  });
  await cast();
  for (let i = 0; i < 24 && !hit; i++) sim.step();
  assert.ok(hit && isTumbling(state, hull));
  const response = state.combat.entities[hull.id].physicsResponse;
  assert.ok(response.massScale < 1, 'the front hits an Unmoored body');
  assert.ok(vx < 0 ? hit.before < -20 : hit.before > 20, 'the approach survived to the pressure front');
  const steady = sim.registry.get('fields').readAcceptedFieldAcceleration(hull);
  const extra = (steady.ax * hit.x + steady.az * hit.z) * SIM_DT;
  const expected = Math.max(0, hit.before) + hit.dv + extra;
  assert.ok(Math.abs(hit.along() - expected) < 0.2, `expected ${expected}, got ${hit.along()}`);
  assert.ok(Math.abs(hit.across() - hit.drift) < 0.2, 'sideways drift survives the hit');
  assert.ok(Math.abs(Math.abs(hull.angVel) - hit.spin) < 0.05, 'the announced spin is what the ship takes');
  // A separate physical kick still gets the advantage of the lighter hull.
  const cross = hit.across(), push = 6 * hull.physicsBody.mass;
  queuePhysicsImpulse(hull, { x: -hit.z * push, y: 0, z: hit.x * push }, { tick: state.tick });
  sim.step();
  assert.ok(Math.abs(hit.across() - cross - 6 / response.massScale) < 0.2);
});

function fight(t, ships) {
  const sim = createSimulation({ seed: 486, systems: [input, fields, battle, survivalRewards] });
  const { state, helpers, bus } = sim;
  t.after(() => sim.dispose());
  state.mode = 'flight';
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 486 }),
    { phase: 'active', wave: 3 });
  Object.assign(state.settings.gameplay, { lightSwarm: true, powerFire: 'press', controlScheme: 'pilot' });
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0, hull: 200, hullMax: 200, mass: 35, flags: {}, cap: 70,
    capMax: 70, data: { combatProfileId: 'combat_profile_standard_ship' } });
  state.playerId = player.id;
  const killed = [], outcomes = [], awards = [];
  bus.on('light:killed', (p) => killed.push(...p.rows));
  bus.on('run:awardRequested', p => { if (p.reason === 'kill') awards.push(p); });
  bus.on('presentation:powerOutcome', p => outcomes.push(p));
  for (const [x, z, enemyId = 'wasp_swarmer'] of ships) {
    assert.ok(helpers.pack.spawn({ enemyId, swarm: true, x, z }));
  }
  sim.step();
  const table = helpers.lightTable();
  const { body, mark } = table.world;
  function cast(code = 'Digit2', aim) {
    const host = sim.registry.get('input');
    if (aim) {
      host.ingestLaneDomEvent({ type: 'cursorProjection', ...aim });
      host.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code }, () => ({ ...aim, active: true })));
    } else applyFlightKeyEvent(host, { code, pressed: true });
    applyFlightKeyEvent(host, { code, pressed: false });
    sim.step();
  }
  return { sim, state, player, table, body, mark, killed, outcomes, awards, cast };
}

test('Shove bowls an approaching Wasp into a second one outside the ring, then releases both pilots', t => {
  const { sim, table, body, mark, outcomes, cast } = fight(t, [[143, 0], [230, 0]]);
  const first = `light:0:${mark.GEN[0]}`;
  cast();
  assert.equal(outcomes[0].result, 'hit');
  assert.equal(outcomes[0].count, 1);
  assert.equal(outcomes[0].targetId, first);
  assert.equal(outcomes[0].targetGeneration, mark.GEN[0]);
  sim.runTicks(12);
  assert.ok(body.VX[0] < 0 && !body.TUMBLE[0], 'the ring has not reached the first Wasp yet');
  sim.runTicks(8);
  assert.ok(body.VX[0] > 75 && body.VX[0] < 115, 'one shove reverses its approach');
  assert.ok(body.TUMBLE[0] && Math.abs(body.SPIN[0]) > 0.3);
  assert.equal(body.THRUST[0], 0);
  assert.equal(body.CREDIT[1], 0);
  sim.runTicks(19);
  assert.ok(table.x(0) > 170 && body.VX[0] > 75, 'no engine braking while it rolls');
  assert.ok(!body.TUMBLE[1] && body.HULL[1] === body.HULLMAX[1], 'nothing hit the second ship at range');
  sim.runTicks(6);
  assert.ok(body.VX[1] > 0 && body.TUMBLE[1] > 0 && body.THRUST[1] === 0);
  assert.ok(body.HULL[1] < body.HULLMAX[1] && table.claimed(1), 'a hit and a player claim');
  assert.ok(body.VZ[0] < 0 && body.VZ[1] > 0, 'a glancing hit sends them to opposite sides');
  sim.runTicks(200);
  for (const i of [0, 1]) {
    assert.equal(mark.CLASS[i], L.ENEMY);
    assert.equal(body.TUMBLE[i], 0);
    assert.ok(body.THRUST[i] > 0, 'a surviving ship resumes the chase');
  }
});

test('a run-up can kill through the first Wasp but a near miss never pays', t => {
  const { sim, player, mark, body, killed, awards, cast } = fight(t, [[143, 0], [230, 0], [230, 102]]);
  const target = `light:1:${mark.GEN[1]}`;
  player.vel.x = 140;
  cast();
  sim.runTicks(48);
  assert.equal(killed.length, 2);
  assert.equal(killed.filter(k => k.key === target).length, 1);
  // Light rewards count a ship, wreck, rock or wall under the same room multiplier.
  assert.ok(killed.every(k => k.credited && k.cause === 'terrain' && k.how === 'thrown'));
  assert.equal(awards.length, 1);
  assert.equal(awards[0].roomPay, SWARM_ROOM_KILL_PAY);
  assert.ok(awards[0].credits > 0);
  assert.equal(body.HULL[2], body.HULLMAX[2]);
  assert.equal(body.CREDIT[2], 0);
});

test('the same front makes a light Wasp roll but a heavy Reaver resists it', t => {
  const { sim, body, cast } = fight(t, [[145, 0], [-145, 0, 'reaver_pirate']]);
  cast();
  sim.runTicks(21);
  assert.ok(body.VX[0] > 0 && body.TUMBLE[0] > 0);
  assert.ok(body.VX[1] < 0 && -body.VX[1] < body.VX[0] / 2);
  assert.ok(body.TUMBLE[1] < body.TUMBLE[0]);
});

test('taking a rolling Wasp out of the crowd does not let the same Shove hit it twice', t => {
  const { sim, body, mark, cast } = fight(t, [[80, 0], [-145, 0]]);
  cast();
  sim.runTicks(12);
  assert.ok(body.TUMBLE[0] > 0 && body.TUMBLE[1] === 0);
  const grab = sim.registry.get('battle').bodies;
  const first = grab.take(`light:0:${mark.GEN[0]}`);
  const next = grab.take(`light:1:${mark.GEN[1]}`);
  assert.ok(first && next);
  const hits = [];
  sim.bus.on('combat:hitstunImpulse', h => { if (h.provenance?.fieldId) hits.push(h.victimId); });
  sim.runTicks(12);
  assert.deepEqual(hits, [next.id], 'only the hull ahead of the front should be struck');
});

test('a new life in the same slot can still take the travelling hit', t => {
  const { sim, table, body, mark, cast } = fight(t, [[80, 0]]);
  cast();
  sim.runTicks(12);
  assert.ok(body.TUMBLE[0] > 0);
  const gen = mark.GEN[0], kind = mark.KIND[0];
  table.free(0);
  assert.equal(table.spawn(kind, L.ENEMY, 140, 0), 0);
  assert.notEqual(mark.GEN[0], gen);
  sim.runTicks(10);
  assert.ok(body.TUMBLE[0] > 0 && body.VX[0] > 75);
});

test('a second front redirects a rolling ship without restarting its recovery clock', t => {
  const { sim, body, cast } = fight(t, [[75, 0]]);
  cast();
  sim.runTicks(12);
  const seconds = body.TUMBLE[0], vx = body.VX[0];
  assert.ok(seconds > 0);
  assert.ok(sim.registry.get('fields').deployOneOffShove(170));
  sim.runTicks(21);
  assert.ok(body.VX[0] > vx + 20);
  assert.ok(Math.abs(body.TUMBLE[0] - seconds + 21 / 60) < 0.001);
});

test('Pull gets one contact per actual light ship, and no phantom hit outside its radius', t => {
  const { sim, body, outcomes, cast } = fight(t, [[80, 0], [420, 0]]);
  cast('Digit1', { x: 170, z: 0 });
  assert.equal(outcomes[0].count, 1);
  assert.equal(outcomes[0].result, 'hit');
  sim.runTicks(5);
  assert.ok(body.VX[0] > 0 && body.CREDIT[0] > 0);
  assert.equal(body.CREDIT[1], 0);
});

test('the casting tick remembers the pushed Wasp even if the pilot rams it before the frame ends', t => {
  const { player, table, mark, outcomes, killed, cast } = fight(t, [[80, 0]]);
  const life = `light:0:${mark.GEN[0]}`;
  player.pos.x = table.x(0) - 12;
  player.pos.z = table.z(0);
  player.vel.x = 55;
  player.flags.boosting = true;
  cast();
  assert.equal(killed[0]?.key, life);
  assert.equal(killed[0].how, 'ram');
  assert.equal(outcomes[0].targetId, life);
  assert.equal(outcomes[0].count, 1);
});

test('one mixed cast keeps the Brood serial and the light ship generation distinct', t => {
  const { sim, mark, outcomes, cast } = fight(t, [[80, 0]]);
  const mite = sim.helpers.broodRows.spawn('mite', -110, 0);
  cast();
  assert.equal(outcomes[0].count, 2);
  assert.deepEqual(outcomes[0].contacts.map(c => c.targetId).sort(),
    [`brood:${mark.SERIAL[mite.slot]}`, `light:0:${mark.GEN[0]}`]);
});

test('Plow pushes only light hulls inside its bow, leaving loose pieces to the capture rule', t => {
  const { sim, table, body, mark, outcomes, cast } = fight(t, [[52, 0], [-52, 0]]);
  const kinds = sim.registry.get('battle').kinds();
  const piece = table.spawn(kinds.rows[mark.KIND[0]].PIECEKIND, L.PIECE, 88, 0);
  const mine = table.spawn(kinds.rows[kinds.indexOf('mine_layer_jackal', true)].MINEKIND, L.MINE, 116, 0);
  const brood = sim.helpers.broodRows.spawn('mite', 140, 0);
  cast('Digit5');
  assert.equal(mark.CLASS[piece], L.PIECE);
  assert.equal(mark.CLASS[mine], L.MINE);
  assert.equal(mark.CLASS[brood.slot], L.ENEMY);
  assert.equal(outcomes[0].count, 1);
  assert.equal(outcomes[0].result, 'hit');
  assert.ok(table.claimed(0) && body.VX[0] > 0);
  assert.ok(!table.claimed(1) && !table.claimed(piece) && !table.claimed(mine) && !table.claimed(brood.slot));
  assert.equal(body.VX[piece], 0);
  assert.equal(body.VX[mine], 0);
});

test('a real miss stays a miss, and a second press on cooldown creates no second field', t => {
  const { sim, state, outcomes, cast, body } = fight(t, [[335, 0]]);
  cast();
  cast();
  assert.deepEqual(outcomes.map(o => o.result), ['miss', 'cooldown']);
  assert.equal(Object.keys(state.fields.deployed).length, 1);
  sim.runTicks(21);
  assert.equal(body.TUMBLE[0], 0);
  assert.equal(body.CREDIT[0], 0);
});

// The boot job's staged pictures, without a browser: the same stages on a real simulation host.
import assert from 'node:assert/strict';
import test from 'node:test';
import { swarmLaunchConfig } from '../src/testing/bots/harness.js';
import { handsOff, kick, killPilot, letSling, primeBomb, readFight, readTrick, readyKick, runUpAtlas, setRow, stageFight, stageMarks, timeKills, windSling } from '../scripts/ci/evidence/live-stage.mjs';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';

test('the staged fight is made of live bodies the game itself armed, stuck, warned and marked, and the death is the real one', async () => {
  const h = await bootSimHost({ seed: 4242 });
  try {
    await h.enterFlight({ steps: 30 });
    const { state, bus } = h, pilot = state.entities.get(state.playerId);
    // On the page the fight follows a sling. Set down around a ship still doing 200, it was never once in the picture.
    readyKick(h.host);
    await h.step(5);
    kick(h.host);
    await h.step(8);
    assert.ok(Math.hypot(pilot.vel.x, pilot.vel.z) > 50, 'flying');
    stageMarks(h.host);
    await h.step(30);
    const { ids, hostile, haulerHostile } = stageFight(h.host);
    assert.equal(hostile, true);
    assert.equal(haulerHostile, false);
    await h.step(3);
    assert.deepEqual(readFight(h.host), { bomb: 'drift', primed: 'drift', mineArmed: true, chargeOn: true, chargeArmed: true, kills: 3, scars: 1 });
    assert.ok(Math.hypot(pilot.vel.x, pilot.vel.z) < 5, 'the scene stays in front of the pilot');
    assert.equal(primeBomb(h.host), true);
    await h.step(1);
    assert.equal(readFight(h.host).primed, 'warning');
    assert.equal(state.entities.get(ids.hauler).data.lampsFlashing, true);
    const over = [];
    bus.on('game:over', e => over.push(e.receipt));
    const blasts = [];
    for (const name of ['bombs:detonated', 'mines:detonated', 'charge:detonated']) bus.on(name, e => blasts.push(e));
    assert.equal(killPilot(h.host).down, true);
    await h.step(5);
    assert.equal(over.length, 1);
    assert.equal(blasts.length, 0);
  } finally { await h.dispose(); }
});

test('the same death ends a Swarm run', async () => {
  const launch = swarmLaunchConfig({ seed: 73311, hullId: 'ship_hornet', loadout: null, wave: 1 });
  const h = await bootSimHost({ seed: 73311, boot: { kind: 'swarm', opts: { seed: 73311, crucibleLaunch: true, crucibleSetup: launch } } });
  try {
    await h.enterFlight({ steps: 120 });
    let results = 0;
    h.bus.on('run:resultsReady', () => results++);
    assert.equal(killPilot(h.host).down, true);
    await h.step(120);
    assert.equal(h.state.run.phase, 'ended');
    assert.equal(results, 1);
  } finally { await h.dispose(); }
});

test('timed first rams and kills on a live Swarm host: contact happened, four pilot kills, still flying', async () => {
  const launch = swarmLaunchConfig({ seed: 73311, hullId: 'ship_hornet', loadout: null, wave: 1 });
  const h = await bootSimHost({ seed: 73311, boot: { kind: 'swarm', opts: { seed: 73311, crucibleLaunch: true, crucibleSetup: launch } },
    initExtra: { combatDrawTransport: 'transfer', bridgeAll: true, shipInputSnapshots: false },
    hostOptions: { onFlightCommit: () => true, poseTableOwnsTransforms: () => true } });
  try {
    await h.enterFlight({ steps: 120 });
    const { state, bus } = h;
    const pilot = state.entities.get(state.playerId);
    const pilotKills = [];
    bus.on('entity:killed', e => { if (e.killerId === state.playerId && e.type === 'ship') pilotKills.push(e); });
    const times = await timeKills(h.host, { wait: () => h.step(1) });
    assert.ok(Number.isFinite(times.step), 'the quiet median step was timed');
    assert.ok(Number.isFinite(times.quietWorst), 'the quiet worst step was timed');
    assert.ok(Number.isFinite(times.ram1), 'the first ram really made contact');
    assert.ok(Number.isFinite(times.ram2), 'the second ram really made contact');
    for (const key of ['kill1', 'kill2', 'kill4']) assert.match(times[key], /^\d+(\.\d)?\+\d+(\.\d)?$/, `${key} is a kill call plus the worst step after it`);
    assert.equal(pilotKills.length, 4);
    assert.equal(pilot.alive, true);
    assert.notEqual(state.run.phase, 'ended');
  } finally { await h.dispose(); }
});

test('the staged kick, sling and ram are flown on real keys and really happen', async () => {
  const h = await bootSimHost({ seed: 4242 });
  try {
    await h.enterFlight({ steps: 30 });
    const { state } = h, wait = () => h.step(1), pilot = state.entities.get(state.playerId);
    readyKick(h.host);
    await h.step(5);
    const before = Math.atan2(pilot.vel.z, pilot.vel.x);
    kick(h.host);
    await h.step(8);
    const seen = readTrick(h.host).kick;
    assert.ok(seen?.power > 0.5, JSON.stringify(seen));
    const now = Math.atan2(pilot.vel.z, pilot.vel.x);
    assert.ok(Math.abs(Math.atan2(Math.sin(now - before), Math.cos(now - before))) > 0.3, 'thrown to the side');
    handsOff(h.host);
    await h.step(60);

    assert.deepEqual(await windSling(h.host, { wait }), { roped: true });
    await h.step(4);
    letSling(h.host);
    await h.step(3);
    const sling = readTrick(h.host).sling;
    assert.equal(sling?.grade, 1, JSON.stringify(readTrick(h.host)));
    assert.ok(sling.loadDv > 20, 'the load goes too');
    handsOff(h.host);
    await h.step(60);

    const { speed } = await runUpAtlas(h.host, { wait });
    assert.equal(pilot.data.defId, 'ship_atlas');
    assert.ok(speed > 250, String(speed));
    const { ids } = setRow(h.host);
    await h.step(45);
    assert.ok(readTrick(h.host).ram?.speed > 150, JSON.stringify(readTrick(h.host)));
    // A broken ship stays on as its own wreck, under the same id.
    const flying = ids.filter(id => state.entities.get(id)?.alive && state.entities.get(id).type === 'ship');
    assert.ok(flying.length <= 2, 'the row breaks');
    assert.ok(readTrick(h.host).speed > 150, 'and the ship keeps coming');
    handsOff(h.host);
  } finally { await h.dispose(); }
});

test('a sling that ran out of time does not leave its rock on the Atlas', async () => {
  const h = await bootSimHost({ seed: 4242 });
  try {
    await h.enterFlight({ steps: 30 });
    const { state } = h, wait = () => h.step(1);
    await assert.rejects(windSling(h.host, { wait, ticks: 60 }), /rad round/);
    assert.equal(state.player.tether.active, true);
    await runUpAtlas(h.host, { wait, ticks: 60 });
    assert.equal(state.player.tether.active, false, 'the rock is let go first');
  } finally { await h.dispose(); }
});

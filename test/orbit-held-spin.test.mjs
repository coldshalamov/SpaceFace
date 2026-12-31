import { readFileSync } from 'node:fs';
import { winchMouth } from '../src/runtime/combatLineFrames.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { ORBIT_LINE_YAW_LOCK, orbitDriveHeadroom, orbitSwingThrottleScale } from '../src/core/flight/orbitAssist.js';
import { resolvePropulsionProfile } from '../src/core/flight/propulsionCatalog.js';
import { applyFeelEnvelope, hullIdFromEntity } from '../src/data/flightFeelEnvelopes.js';
import { swingOf } from '../src/core/flight/swingCommand.js';
import { hullFeelOf } from '../src/data/hullFeel.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { physics } from '../src/core/physics.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

function wrap(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

async function flightFixture(t, { direction = 1, tethered = true, error = 0, speed = 76, radius = 120, enemy = false, ship = 'ship_kestrel', load = 5000, fitted = [] } = {}) {
  const sim = createSimulation({ seed: 47, systems: [input, actions, flightV3, physics, combat, tetherGameplay] });
  const { state, registry } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  // Stored 'helm-assist' resolves to Pilot (the scheme is deleted); set it here so the
  // fixture also proves a legacy stored value flies the keyboard scheme.
  state.settings.gameplay.controlScheme = 'helm-assist';
  const player = sim.spawn(makeShipEntitySpec(ship, {
    team: 0, isPlayer: true, player: state.player, pos: { x: radius, z: 0 },
    rot: direction * (Math.PI / 2 - error), fittings: fittingsFromDefaultModules(ship, fitted),
  }));
  const anchor = enemy ? sim.spawn(makeShipEntitySpec('ship_wasp', {
    team: 1, pos: { x: 0, z: 0 },
  })) : sim.spawn({
    type: 'payload', pos: { x: 0, z: 0 }, radius: 6, mass: load, collides: true,
    physicsBody: { schemaVersion: 1, radius: 6, mass: load, inertiaY: 8 * load,
      dynamic: true, ccd: false, material: 'payload', revision: 0 },
  });
  player.vel.z = direction * speed;
  state.playerId = player.id;
  const physicsSystem = registry.get('physics');
  t.after(() => {
    physicsSystem._disableSg02DynamicAuthority();
    sim.dispose();
  });
  assert.equal(await physicsSystem.prepareBackend(state, {}), true);
  if (tethered) {
    const result = registry.get('actions').kernel.attachments.create({
      defId: 'tether_standard', ownerId: player.id, targetId: anchor.id,
      sourceWorld: { ...player.pos, y: 0 }, targetWorld: { ...anchor.pos, y: 0 },
    });
    assert.equal(result.ok, true, result.reason);
  }
  const helm = registry.get('input');
  const key = (code, pressed) => helm.ingestLaneDomEvent({ type: pressed ? 'keydown' : 'keyup', code, pressed });
  const profile = applyFeelEnvelope(resolvePropulsionProfile(player, state), hullIdFromEntity(player), player.flightClass);
  return { sim, player, anchor, key, helm, profile };
}

for (const ship of ['ship_kestrel', 'ship_wasp']) {
  test(`${ship} cruise and boost swing demand at ordinary radii`, async (t) => {
    const { profile } = await flightFixture(t, { ship });
    for (const boost of [false, true]) {
      const speed = profile.combatSpeed * (boost ? profile.boostSpeedMult : 1);
      const rates = [60, 90, 120].map(radius => speed / radius);
      t.diagnostic(`${ship} ${boost ? 'boost' : 'cruise'} ${speed} m/s, yaw ${profile.maxYawRate} rad/s, `
        + `60/90/120 m demand ${rates.map(rate => rate.toFixed(3)).join('/')}`);
      const yawCeiling = Math.min(profile.maxYawRate, ORBIT_LINE_YAW_LOCK.absoluteYawCap);
      for (const radius of [60, 90, 120]) {
        const scale = orbitSwingThrottleScale({ yawCeiling, radius, tangentialSpeed: 76 }, speed);
        assert.ok(speed * scale / radius < yawCeiling);
        if (speed / radius > yawCeiling) assert.ok(scale < 1, 'a swing the nose cannot follow is held back');
      }
    }
  });
}

const DEG = Math.PI / 180;
for (const direction of [-1, 1]) {
  for (const degrees of [30, 90, 150]) {
    test(`a held turn catches a taut swing from ${degrees}° off tangent and W holds it (sign ${direction})`, async t => {
      const { sim, player, anchor, key, profile } = await flightFixture(t, { direction, error: degrees * DEG });
      const ceiling = Math.min(Math.max(profile.maxYawRate * ORBIT_LINE_YAW_LOCK.hullShare, ORBIT_LINE_YAW_LOCK.floor),
        ORBIT_LINE_YAW_LOCK.absoluteYawCap);
      const turnKey = direction > 0 ? 'KeyD' : 'KeyA';
      key('KeyW', true);
      key(turnKey, true);
      let deadline, initialRate, rate, start, lastOutside = 0, peak = 0;
      for (let tick = 0; tick < 360; tick++) {
        sim.step(SIM_DT);
        const assist = player._flightFrame.orbitAssist;
        if (start == null && !assist.active) continue;
        if (start == null) { start = tick; key(turnKey, false); }
        assert.ok(assist.active, `tick ${tick}: ${assist.reason}`);
        const x = player.pos.x - anchor.pos.x, z = player.pos.z - anchor.pos.z;
        const vx = player.vel.x - anchor.vel.x, vz = player.vel.z - anchor.vel.z;
        rate = direction * (x * vz - z * vx) / (x * x + z * z);
        initialRate ??= rate;
        const offset = Math.abs(wrap(player.rot - Math.atan2(direction * x, -direction * z))) / DEG;
        deadline ??= offset * DEG / ceiling + 0.4;
        const elapsed = (tick - start + 1) * SIM_DT;
        if (offset >= 5) lastOutside = elapsed;
        if (elapsed >= deadline) peak = Math.max(peak, offset);
        assert.ok(Math.abs(player._flightFrame.targetYawRate) <= ceiling);
      }
      assert.ok(start < 30, 'the attachment took load and the held turn started a swing');
      t.diagnostic(`settled by ${(lastOutside + SIM_DT).toFixed(3)} s / ${deadline.toFixed(3)} s, `
        + `peak after deadline ${peak.toFixed(2)}°, spin ${initialRate.toFixed(3)} → ${rate.toFixed(3)} rad/s`);
      assert.ok(lastOutside + SIM_DT <= deadline && peak < 5);
      assert.ok(rate > initialRate);
    });
  }
}

for (const [ship, radius, direction, code, speed] of [
  ['ship_kestrel', 90, -1, 'KeyA', 0],
  ['ship_wasp', 150, 1, 'KeyD', -30],
]) {
  test(`${ship} W+${code} holds the tangent around an enemy at ${radius} m`, async t => {
    const { sim, player, anchor, key } = await flightFixture(t, {
      ship, radius, direction, enemy: true, speed, error: 30 * DEG,
    });
    key('KeyW', true);
    key(code, true);
    let angle = 0, previous = 0;
    for (let tick = 0; tick < 360; tick++) {
      sim.step(SIM_DT);
      const x = player.pos.x - anchor.pos.x, z = player.pos.z - anchor.pos.z;
      const bearing = Math.atan2(z, x);
      angle += wrap(bearing - previous);
      previous = bearing;
      if (tick < 90) continue;
      const assist = player._flightFrame.orbitAssist;
      const error = wrap(player.rot - Math.atan2(direction * x, -direction * z));
      assert.ok(assist.active, `tick ${tick}: ${assist.reason}`);
      assert.ok(Math.abs(error) < 10 * DEG, `tick ${tick}: ${error / DEG}° off tangent`);
    }
    assert.ok(direction * angle > Math.PI, `swept ${angle / DEG}°`);
  });
}

test('countersteering overrides W immediately and releasing it resumes steering', async t => {
  const { sim, player, key } = await flightFixture(t);
  key('KeyW', true);
  for (let i = 0; i < 20; i++) sim.step(SIM_DT); // the rope is tight by now
  key('KeyD', true);
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  key('KeyD', false);
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.equal(player._flightFrame.orbitAssist.active, true);
  key('KeyA', true);
  sim.step(SIM_DT);
  assert.equal(player._flightFrame.orbitAssist.reason, 'manual-override');
  key('KeyA', false);
  sim.step(SIM_DT);
  assert.equal(player._flightFrame.orbitAssist.active, true);
  key('KeyW', false);
  sim.step(SIM_DT);
  assert.equal(player._flightFrame.orbitAssist.active, false);
});

test('untethered flight replay keeps the pre-change trajectory', async (t) => {
  const { sim, player, key } = await flightFixture(t, { tethered: false });
  const trace = [];
  for (let tick = 0; tick < 180; tick++) {
    if (tick === 0) key('KeyW', true);
    if (tick === 15) key('ArrowRight', true);
    if (tick === 70) key('KeyW', false);
    if (tick === 95) key('ArrowRight', false);
    if (tick === 130) key('ArrowLeft', true);
    sim.step(SIM_DT);
    assert.equal(player._flightFrame.orbitAssist.active, false);
    trace.push([player.pos.x, player.pos.z, player.vel.x, player.vel.z, player.rot, player.angVel]);
  }
  // The value first pinned here (c0a5be30...) does not reproduce even at its own commit (Node 24.22.3).
  // The source at 267fdd02b7, at its parent, around 40315e2406 and d9108210a5, and at 4d51acf178
  // all replayed to b58c5ed5..., so none of those moved it. 654635cb3c moved it on purpose:
  // a turn's path bends only as hard as the drive can push. The hull cards moved it on purpose again:
  // the Hitch's engine builds over five steps and its nose carries past the key.
  assert.equal(createHash('sha256').update(JSON.stringify(trace)).digest('hex'), 'c0e7f9fa50317f17e69f46ef9699bcddb2f3fee15e9551c5e8554899d35e1056');
});

test('every fitted hull pays the visible player line out from inside its own plating', () => {
  const census = JSON.parse(readFileSync(new URL('../src/data/modelTruthCensus.json', import.meta.url)));
  const hulls = Object.values(census.rows).filter(row => row.family?.endsWith('-hull'));
  assert.ok(hulls.length >= 89);
  for (const row of hulls) {
    const point = winchMouth(row, { radius: 10 });
    assert.ok(Math.hypot(point.x, point.z) < 10 && Math.abs(point.z) < 1 && Number.isFinite(point.y),
      row.id + JSON.stringify(point));
  }
});

for (const radius of [60, 120]) test('boost winds up and F launches along the flight path at ' + radius + ' m', async t => {
  const { sim, player, key } = await flightFixture(t, { radius });
  const speed = () => Math.hypot(player.vel.x, player.vel.z);
  key('KeyW', true);
  key('KeyD', true);
  for (let i = 0; i < 240; i++) sim.step(SIM_DT);
  const cruise = speed();
  key('ShiftLeft', true);
  for (let i = 0; i < 90; i++) sim.step(SIM_DT);
  const boosted = speed();
  const v = { ...player.vel };
  for (const code of ['KeyW','KeyD','ShiftLeft']) key(code, false);
  key('KeyF', true);
  for (let i = 0; i < 3; i++) sim.step(SIM_DT);
  t.diagnostic('cruise, boost, launch (m/s) ' + [cruise, boosted, speed()].map(Math.round).join(' → '));
  assert.equal(sim.state.player.tether.active, false);
  assert.ok(boosted > cruise * 1.1);
  assert.ok(speed() > boosted + 10);
  assert.ok((v.x * player.vel.x + v.z * player.vel.z) / (boosted * speed()) > .98);
});

test('a heavier load goes round slower, from 1.5 seconds a lap to 2', async t => {
  for (const [load, lap] of [[5, 1.51], [35, 1.72], [150, 1.93], [400, 2.01]]) {
    const { sim, player, anchor, key } = await flightFixture(t, { load, fitted: NEW_GAME.fittedModules, radius: 95, speed: 0 });
    assert.equal(player.physicsBody.mass, 35);
    key('KeyW', true); key('KeyD', true);
    for (let i = 0; i < 480; i++) sim.step(SIM_DT);
    const x = player.pos.x - anchor.pos.x, z = player.pos.z - anchor.pos.z;
    const turning = Math.abs(x * (player.vel.z - anchor.vel.z) - z * (player.vel.x - anchor.vel.x)) / (x * x + z * z);
    const took = 2 * Math.PI / turning;
    t.diagnostic(`${load} t: ${took.toFixed(2)} s a lap`);
    assert.ok(Math.abs(took - lap) < 0.04 * lap, `${load} t: ${took.toFixed(2)} s, wanted ${lap}`);
  }
});

// These two push on manoeuvring jets, not a main engine. A tow has to turn into a swing on them like on any other hull.
for (const ship of ['ship_ironback', 'ship_ranger']) {
  test(`${ship} winds a tow up into a swing, slower round a heavier load, and Shift never makes it climb`, async t => {
    const laps = [];
    for (const load of [10, 35, 150, 400]) {
      const { sim, player, anchor, key } = await flightFixture(t, { ship, load, radius: 90, error: Math.PI / 2, speed: 0 });
      const relative = () => Math.hypot(player.vel.x - anchor.vel.x, player.vel.z - anchor.vel.z);
      const run = (steps, peak = 0) => {
        for (let i = 0; i < steps; i++) { sim.step(SIM_DT); peak = Math.max(peak, relative()); }
        return peak;
      };
      key('KeyW', true);
      run(120);
      key('KeyD', true);
      run(20);
      key('KeyD', false);
      run(400);
      assert.equal(swingOf(player).swinging, true, `${load} t: W keeps it`);
      const distance = Math.hypot(player.pos.x - anchor.pos.x, player.pos.z - anchor.pos.z);
      laps.push(2 * Math.PI * distance / relative());
      if (load !== 35) continue;
      const steady = relative(), peaks = [];
      for (const hold of [40, 40, 120, 120, 120]) {
        Object.assign(player.boost, { energy: player.boost.max });
        key('ShiftLeft', true);
        const peak = run(hold);
        key('ShiftLeft', false);
        peaks.push(run(40, peak));
      }
      assert.ok(peaks[0] > steady * 1.05, `Shift still pushes the swing: ${steady} to ${peaks[0]}`);
      assert.ok(Math.max(...peaks) < peaks[0] * 1.05, `and settles: ${peaks.map(Math.round)}`);
    }
    t.diagnostic(`${ship} laps at 10 / 35 / 150 / 400 t: ${laps.map(lap => lap.toFixed(2)).join(' / ')} s`);
    assert.ok(laps[0] > 1.5 && laps[3] < 3, `laps ${laps}`);
    for (let i = 1; i < 4; i++) assert.ok(laps[i] > laps[i - 1] * 1.03, `heavier is slower: ${laps}`);
  });
}

// Shift has no wait any more, so a pilot can beat on it in a swing. Every press answers and none refuses, and the
// tank, not the rhythm, says how much speed is in it.
for (const fitted of [[], ['mod_swing_drive_m']]) for (const ship of ['ship_kestrel', 'ship_hornet']) {
  test(`${ship}${fitted.length ? ' with a Swing Drive' : ''}: beating on Shift in a swing is no better than holding it`, async t => {
    const peaks = {};
    for (const how of ['held', 'beaten']) {
      const { sim, player, anchor, key } = await flightFixture(t, { ship, load: 150, radius: 90, speed: 120, fitted });
      const said = [];
      sim.bus.on('toast', line => said.push(line.text));
      key('KeyW', true); key('KeyD', true);
      let peak = 0;
      for (let i = 0; i < 900; i++) {
        if (i >= 300) key('ShiftLeft', how === 'held' || i % 12 < 6);
        sim.step(SIM_DT);
        const round = Math.hypot(player.vel.x - anchor.vel.x, player.vel.z - anchor.vel.z);
        if (i === 299) peaks.before = round;
        if (i >= 300) peak = Math.max(peak, round);
      }
      peaks[how] = peak;
      assert.deepEqual(said, [], how);
    }
    t.diagnostic(`before ${Math.round(peaks.before)}, held ${Math.round(peaks.held)}, beaten ${Math.round(peaks.beaten)}`);
    assert.ok(peaks.beaten < 1.1 * peaks.held, `held ${peaks.held}, beaten ${peaks.beaten}`);
  });
}

test('the weight of the load counts on a long line too', () => {
  const top = (radius, armShare) => orbitDriveHeadroom({ yawCeiling: 6, radius, armShare, direction: 1, orbitalYawRate: 0 }, { combatSpeed: 195 }, false);
  for (const radius of [60, 110, 200]) assert.ok(Math.abs(top(radius, 1) / top(radius, 0) - 0.7) < 1e-9, `${radius} out`);
});

// The Hornet, the Warden and the Hawser each have another kind of drive. Held thrust winds a swing up in all of them.
// The rock outweighs them all, so it goes round at seven tenths of what a light load would.
for (const [ship, cruise] of [['ship_hornet', 168], ['ship_warden', 139], ['ship_hawser', 200], ['ship_kestrel', 195]]) for (const enemy of [false, true]) {
  test(`${ship} winds ${enemy ? 'a Wasp' : 'a great rock'} up past its own cruise and holds it there`, async t => {
    const { sim, player, anchor, key } = await flightFixture(t, { ship, enemy, radius: 90, speed: 40 });
    const round = () => Math.hypot(player.vel.x - anchor.vel.x, player.vel.z - anchor.vel.z);
    key('KeyW', true); key('KeyD', true);
    const seen = [];
    // Seven seconds: the first pass can brush a free Wasp and start the swing again.
    for (let i = 1; i <= 420; i++) { sim.step(SIM_DT); if (i % 60 === 0) seen.push(round()); }
    t.diagnostic(seen.map(Math.round).join(' → '));
    assert.ok(seen[6] > cruise * (enemy ? 1.4 : 1), `${seen[6]} against a cruise of ${cruise}`);
    assert.ok(Math.abs(seen[6] - seen[5]) < 0.05 * seen[6], 'and it holds');
    assert.ok(Math.hypot(player.pos.x - anchor.pos.x, player.pos.z - anchor.pos.z) < 100, 'on a line that does not stretch');
  });
}

test('a kick lifts a fast ship past its rated speed at once, and held boost keeps it there', async t => {
  const { sim, player, key, profile } = await flightFixture(t, { tethered: false, speed: 400 });
  key('KeyW', true);
  key('ShiftLeft', true);
  for (let i = 0; i < 5; i++) sim.step(SIM_DT);
  const initial = player.vel.z;
  for (let i = 0; i < 47; i++) sim.step(SIM_DT);
  assert.ok(initial > profile.combatSpeed * profile.boostSpeedMult && initial > 400 + 0.95 * player.boost.dashImpulse, `${initial}`);
  assert.ok(player.vel.z >= initial - 1, `${player.vel.z} from ${initial}`);
});

for (const ship of ['ship_kestrel', 'ship_mule', 'ship_ironback']) {
  test(`${ship} Shift from a stop gives one paid push and keeps driving with the stick centred`, async t => {
    const { sim, player, key } = await flightFixture(t, { ship, tethered: false, speed: 0 });
    const boost = player.boost;
    const start = boost.energy;
    let dashes = 0;
    sim.bus.on('ship:dash', () => dashes++);
    key('ShiftLeft', true);
    sim.step(SIM_DT);
    const first = player.vel.z;
    const steps = hullFeelOf(ship).boostPushSteps;
    assert.ok(first > boost.dashImpulse * 0.15, 'the push answers on the keydown tick');
    for (let i = 1; i < steps; i++) sim.step(SIM_DT);
    const pushed = player.vel.z;
    assert.ok(pushed >= boost.dashImpulse, `the whole push is in after ${steps} steps`);
    for (let i = steps; i < 60; i++) sim.step(SIM_DT);
    assert.ok(player.vel.z > pushed + 40, 'held boost must add sustained forward thrust');
    assert.equal(sim.state.input.moveZ, 0, 'the drive does not latch the raw throttle');
    assert.equal(dashes, 1);
    assert.ok(Math.abs(boost.energy - (start - boost.max / hullFeelOf(ship).kicks - boost.drainRate)) < 1e-5);
  });
}

test('a short Shift tap pays out its whole push, and a second press kicks again and pays again', async t => {
  const { sim, player, key, profile } = await flightFixture(t, { tethered: false, speed: 0 });
  let dashes = 0;
  sim.bus.on('ship:dash', () => dashes++);
  key('ShiftLeft', true);
  for (let i = 0; i < 4; i++) sim.step(SIM_DT);
  key('ShiftLeft', false);
  for (let i = 0; i < 4; i++) sim.step(SIM_DT);
  const tap = player.vel.z;
  assert.ok(tap >= player.boost.dashImpulse && tap < profile.combatSpeed + 1, 'a 67 ms tap pays the whole push after the key is up');
  for (let i = 0; i < 15; i++) sim.step(SIM_DT);
  assert.ok(player.vel.z <= tap + 0.1 && player.vel.z > tap * 0.95);
  const coasting = player.vel.z, tank = player.boost.energy;
  key('ShiftLeft', true);
  sim.step(SIM_DT);
  assert.equal(dashes, 2, 'Shift is never a dead key');
  assert.ok(player.vel.z > coasting + 60, `the second is a slap too: ${coasting} to ${player.vel.z}`);
  assert.ok(player.boost.energy < tank - 0.9 * player.boost.max / hullFeelOf('ship_kestrel').kicks);
  key('KeyX', true);
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.ok(player.vel.z < tap * 0.8, 'the brake wins over held boost');
});

test('Shift keeps yaw live and respects commanded strafe and reverse', async t => {
  const { sim, player, key } = await flightFixture(t, { tethered: false, speed: 195 });
  key('ShiftLeft', true);
  key('KeyD', true);
  for (let i = 0; i < 15; i++) sim.step(SIM_DT);
  assert.ok(Math.hypot(player.vel.x, player.vel.z) > 370 && player.rot > Math.PI / 2 + 0.1);
  key('KeyD', false);
  key('Period', true);
  sim.step(SIM_DT);
  assert.ok(player._flightFrame.manualLocal.lateral > 0);
  assert.equal(player._flightFrame.manualLocal.forward, 0);
  key('Period', false);
  key('KeyS', true);
  sim.step(SIM_DT);
  assert.equal(player._flightFrame.assistReason, 'pilot-brake', 'S brakes at speed');
  for (let i = 0; i < 240 && sim.state.input.brake; i++) sim.step(SIM_DT);
  assert.ok(sim.state.input.moveZ < 0, 'S takes reverse as the hull slows');
  assert.equal(player.flags.boosting, false, 'reverse is an exit: held Shift does not power it');
  assert.ok(player._flightFrame.manualLocal.forward < 0);
});

test('holding Shift on an empty tank cannot start the main engine on recharge', async t => {
  const { sim, player, key } = await flightFixture(t, { tethered: false, speed: 0 });
  player.boost.energy = 0;
  key('ShiftLeft', true);
  for (let i = 0; i < 90; i++) sim.step(SIM_DT);
  assert.ok(player.boost.energy > 20, 'the tank filled under the held key');
  assert.equal(player.flags.boosting, false);
  assert.ok(Math.hypot(player.vel.x, player.vel.z) < 0.01);
});

test('F catches at the centre, cuts and immediately catches the same enemy again', async t => {
  const { sim, player, anchor, key } = await flightFixture(t, { tethered: false, enemy: true, speed: 0 });
  const press = () => {
    key('KeyF', true);
    sim.step(SIM_DT);
    key('KeyF', false);
    sim.step(SIM_DT);
  };
  press();
  const line = sim.state.player.tether;
  assert.equal(line.targetId, anchor.id);
  const joint = sim.registry.get('actions').kernel.attachments.get(line.attachmentId);
  assert.equal(Math.hypot(joint.sourceAnchorLocal.x, joint.sourceAnchorLocal.z), 0);
  press();
  assert.equal(line.active, false);
  assert.ok(Math.hypot(player.vel.x, player.vel.z) < 1);
  press();
  assert.equal(line.targetId, anchor.id);
});

// PLAY-SWING (director 12-20, "the Rope is larger than life"): through the real
// F press on a heavy rock, a Wasp and a light crate — the latch kicks the pilot
// along the swing tangent, a held thrust holds a round orbit on the line, and
// release grows with turns held up to the ceiling. F stays an instant detach
// in every state (mid-reel, slow time, after a pause). Mass decides who moves.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ORBIT_ON_LINE_ACCEL_MULT, stepAnchorRelativeOrbitAssist } from '../src/core/flight/orbitAssist.js';
import { PROPULSION_PROFILES } from '../src/core/flight/propulsionCatalog.js';
import { createPropulsionRuntime, stepPropulsion } from '../src/core/flight/propulsionKernel.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { physics } from '../src/core/physics.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const speedOf = (e) => Math.hypot(e.vel.x, e.vel.z);
// Signed tangential speed of the pilot about the anchor (positive = CCW here).
function tangentialSpeed(player, anchor) {
  const x = player.pos.x - anchor.pos.x, z = player.pos.z - anchor.pos.z;
  const r = Math.hypot(x, z);
  return r > 0 ? (x * (player.vel.z - anchor.vel.z) - z * (player.vel.x - anchor.vel.x)) / r : 0;
}

async function flightFixture(t, { anchorKind = 'heavy', speed = 100, radius = 120, tethered = false } = {}) {
  const sim = createSimulation({ seed: 47, systems: [input, actions, flightV3, physics, combat, tetherGameplay] });
  const { state, registry } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.controlScheme = 'helm-assist';
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    team: 0, isPlayer: true, player: state.player, pos: { x: radius, z: 0 }, rot: Math.PI / 2,
  }));
  const anchor = anchorKind === 'wasp'
    ? sim.spawn(makeShipEntitySpec('ship_wasp', { team: 1, pos: { x: 0, z: 0 } }))
    : sim.spawn({
        type: 'payload', pos: { x: 0, z: 0 }, radius: 6, mass: anchorKind === 'crate' ? 0.5 : 5000, collides: true,
        physicsBody: { schemaVersion: 1, radius: 6, mass: anchorKind === 'crate' ? 0.5 : 5000,
          inertiaY: 40000, dynamic: true, ccd: false, material: 'payload', revision: 0 },
      });
  player.vel.z = speed;
  state.playerId = player.id;
  const physicsSystem = registry.get('physics');
  t.after(() => { physicsSystem._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await physicsSystem.prepareBackend(state, {}), true);
  if (tethered) {
    const result = registry.get('actions').kernel.attachments.create({
      defId: 'tether_standard', ownerId: player.id, targetId: anchor.id,
      sourceWorld: { ...player.pos, y: 0 }, targetWorld: { ...anchor.pos, y: 0 },
    });
    assert.equal(result.ok, true, result.reason);
  }
  const key = (code, pressed) => registry.get('input').ingestLaneDomEvent({ type: pressed ? 'keydown' : 'keyup', code, pressed });
  const pressF = () => { key('KeyF', true); sim.step(SIM_DT); key('KeyF', false); sim.step(SIM_DT); };
  return { sim, state, player, anchor, key, pressF };
}

test('F latch on a heavy rock kicks the pilot along the swing tangent (12% clamped [8,30])', async (t) => {
  for (const [speed, expected] of [[100, 12], [30, 8], [300, 30]]) {
    const f = await flightFixture(t, { anchorKind: 'heavy', speed });
    const before = tangentialSpeed(f.player, f.anchor);
    f.pressF();
    f.sim.step(SIM_DT);
    assert.equal(f.state.player.tether.active, true, `speed ${speed}: F latched the rock`);
    const after = tangentialSpeed(f.player, f.anchor);
    t.diagnostic(`speed ${speed}: tangential ${before.toFixed(1)} -> ${after.toFixed(1)} (kick ${(after - before).toFixed(1)}, expected ~${expected})`);
    assert.ok(Math.abs(after) > Math.abs(before), 'the kick adds speed in the direction of travel');
    assert.ok(Math.abs(after - before - expected * Math.sign(before)) < 4,
      `kick ~${expected} m/s, got ${after - before}`);
  }
});

test('no contact kick at relative rest, on a lighter anchor, or on a Wasp (mass decides)', async (t) => {
  const rest = await flightFixture(t, { anchorKind: 'heavy', speed: 0 });
  rest.pressF();
  rest.sim.step(SIM_DT);
  assert.equal(rest.state.player.tether.active, true);
  assert.ok(Math.abs(tangentialSpeed(rest.player, rest.anchor)) < 2, 'rest latch gives no kick');

  for (const anchorKind of ['crate', 'wasp']) {
    const f = await flightFixture(t, { anchorKind, speed: 100 });
    const before = tangentialSpeed(f.player, f.anchor);
    f.pressF();
    f.sim.step(SIM_DT);
    assert.equal(f.state.player.tether.active, true, `F latched the ${anchorKind}`);
    const after = tangentialSpeed(f.player, f.anchor);
    t.diagnostic(`${anchorKind}: tangential ${before.toFixed(1)} -> ${after.toFixed(1)}`);
    assert.ok(Math.abs(after - before) < 3, `no kick when the ${anchorKind} is the lighter body (arm share < 0.5)`);
  }
});

test('held plain thrust holds a round orbit on the loaded line (no feathering)', async (t) => {
  const f = await flightFixture(t, { anchorKind: 'heavy', speed: 76, tethered: true });
  f.key('KeyW', true);
  let swept = 0, previous = Math.atan2(f.player.pos.z, f.player.pos.x), engaged = 0, sampled = 0;
  for (let tick = 0; tick < 360; tick++) {
    f.sim.step(SIM_DT);
    const bearing = Math.atan2(f.player.pos.z - f.anchor.pos.z, f.player.pos.x - f.anchor.pos.x);
    swept += wrap(bearing - previous);
    previous = bearing;
    if (tick < 60) continue;
    sampled++;
    const radius = Math.hypot(f.player.pos.x - f.anchor.pos.x, f.player.pos.z - f.anchor.pos.z);
    assert.ok(radius > 70 && radius < 180, `tick ${tick}: round orbit radius ${radius.toFixed(0)}`);
    if (f.player._flightFrame?.orbitAssist?.active) engaged++;
  }
  t.diagnostic(`orbit assist engaged ${engaged}/${sampled} settled ticks, swept ${(swept / Math.PI).toFixed(2)} half-turns`);
  assert.ok(engaged >= sampled * 0.9, 'assist stays engaged on plain held thrust');
  assert.ok(Math.abs(swept) > Math.PI, 'the ship really goes around');
  assert.ok(speedOf(f.player) > 40, `held thrust keeps orbit speed (${speedOf(f.player).toFixed(0)} m/s)`);
});

test('on-line forward accel is +15% in the kernel, under the unchanged ceiling', () => {
  assert.equal(ORBIT_ON_LINE_ACCEL_MULT, 1.15);
  const profile = PROPULSION_PROFILES.drive_reaction_m;
  const body = { pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 }, rot: Math.PI / 2, angVel: 0, mass: 28, inertia: 900 };
  const base = { dt: SIM_DT, body, profile, runtime: createPropulsionRuntime(profile) };
  const free = stepPropulsion({ ...base, runtime: createPropulsionRuntime(profile), input: { throttle: 1, assistMode: 'assisted' } });
  const orbit = { yawCeiling: 2.6, radius: 120, direction: 1, orbitalYawRate: 0, headingError: 0, tangent: Math.PI / 2, radialSpeed: 0 };
  const onLine = stepPropulsion({ ...base, runtime: createPropulsionRuntime(profile), input: { throttle: 1, assistMode: 'assisted', orbitDrive: orbit } });
  const accelOf = (r) => Math.hypot(r.telemetry.acceleration.x, r.telemetry.acceleration.z);
  const freeAccel = accelOf(free);
  const lineAccel = accelOf(onLine);
  assert.ok(freeAccel > 0 && lineAccel > freeAccel, `on-line accel ${lineAccel} vs free ${freeAccel}`);
  assert.ok(Math.abs(lineAccel / freeAccel - 1.15) < 0.02, `ratio ${(lineAccel / freeAccel).toFixed(3)}`);
  // Ceiling kept: at the headroom limit the bonus spends nothing past it.
  const spent = stepPropulsion({ ...base, runtime: createPropulsionRuntime(profile),
    input: { throttle: 1, assistMode: 'assisted', orbitDrive: { ...orbit, orbitalYawRate: 3 } } });
  assert.ok(accelOf(spent) < 1, 'no drive past the headroom ceiling');
  // Brake hands control back upstream: the assist itself disengages.
  const braked = stepAnchorRelativeOrbitAssist({
    host: { pos: { x: 120, z: 0 }, vel: { x: 0, z: 76 }, rot: Math.PI / 2, mass: 18 },
    anchor: { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, mass: 5000, alive: true },
    tether: { active: true, targetId: 'a', restLength: 120, phase: 'loaded' },
    flightIntent: { forward: 1, lateral: 0 }, input: { throttle: 1, brake: true },
    profile: { maxYawRate: 2.646 },
  });
  assert.equal(braked.active, false, 'brake disengages the assist, bonus included');
});

async function releaseDv(t, wound) {
  const f = await flightFixture(t, { anchorKind: 'heavy', speed: 76, radius: 90, tethered: true });
  f.key('KeyW', true);
  f.key('KeyD', true);
  for (let i = 0; i < (wound ? 240 : 45); i++) f.sim.step(SIM_DT);
  if (wound) {
    f.key('ShiftLeft', true);
    for (let i = 0; i < 90; i++) f.sim.step(SIM_DT);
  }
  for (const code of ['KeyW', 'KeyD', 'ShiftLeft']) f.key(code, false);
  const before = speedOf(f.player);
  f.pressF();
  for (let i = 0; i < 2; i++) f.sim.step(SIM_DT);
  assert.equal(f.state.player.tether.active, false, 'F released the line');
  return { before, after: speedOf(f.player), dv: speedOf(f.player) - before };
}

test('release launch grows with turns held, up to the new ceiling', async (t) => {
  const lazy = await releaseDv(t, false);
  const wound = await releaseDv(t, true);
  t.diagnostic(`lazy ${lazy.before.toFixed(0)} -> ${lazy.after.toFixed(0)} (dv ${lazy.dv.toFixed(1)}); `
    + `wound ${wound.before.toFixed(0)} -> ${wound.after.toFixed(0)} (dv ${wound.dv.toFixed(1)})`);
  assert.ok(wound.dv > lazy.dv + 15, 'a wound orbit releases clearly harder than a lazy one');
  assert.ok(wound.dv <= 135, `release stays under the 130 ceiling (dv ${wound.dv.toFixed(1)})`);
  assert.ok(wound.dv <= wound.before * 0.45 + 10, 'release stays within the 45% share');
});

test('F detaches at once mid-reel, in slow time, and after a pause', async (t) => {
  // Mid-reel: reel-in held through the context wheel lane, line shortening.
  const reel = await flightFixture(t, { anchorKind: 'heavy', speed: 76, tethered: true });
  reel.key('KeyW', true);
  for (let i = 0; i < 30; i++) reel.sim.step(SIM_DT);
  reel.sim.registry.get('input').ingestLaneDomEvent({ type: 'wheelVerb', action: 'reelIn', phase: 'toggle' });
  for (let i = 0; i < 20; i++) reel.sim.step(SIM_DT);
  assert.equal(reel.state.player.tether.reeling, true, 'the line is reeling in');
  reel.pressF();
  assert.equal(reel.state.player.tether.active, false, 'F detaches mid-reel, on the press');

  // Slow time: published timeScale at slow-time value, steps at quarter dt as
  // the production clock paces them.
  const slow = await flightFixture(t, { anchorKind: 'heavy', speed: 76, tethered: true });
  slow.key('KeyW', true);
  for (let i = 0; i < 30; i++) slow.sim.step(SIM_DT);
  slow.state.timeScale = 0.25;
  for (let i = 0; i < 8; i++) slow.sim.step(SIM_DT / 4);
  slow.key('KeyF', true);
  slow.sim.step(SIM_DT / 4);
  assert.equal(slow.state.player.tether.active, false, 'F detaches in slow time, on the press');

  // After a pause: screen stack holds pause, then clears; the next F lets go.
  const paused = await flightFixture(t, { anchorKind: 'heavy', speed: 76, tethered: true });
  paused.key('KeyW', true);
  for (let i = 0; i < 30; i++) paused.sim.step(SIM_DT);
  paused.state.ui.screenStack = ['pause'];
  for (let i = 0; i < 30; i++) paused.sim.step(SIM_DT);
  assert.equal(paused.state.player.tether.active, true, 'the line survives the pause');
  paused.state.ui.screenStack = [];
  paused.pressF();
  assert.equal(paused.state.player.tether.active, false, 'F detaches at once after the pause');
});


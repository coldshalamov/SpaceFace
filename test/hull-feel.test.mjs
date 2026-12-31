// How each hull feels in the pilot's hands, flown through the real keys, helm and Rapier solve.
// The targets are laws 1 to 3 of the feel plan. The cards are in src/data/hullFeel.js.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { applyFeelEnvelope, deriveEnemyMotionScale, hullIdFromEntity } from '../src/data/flightFeelEnvelopes.js';
import { HULL_FEEL, hullFeelOf } from '../src/data/hullFeel.js';
import { NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SHIPS } from '../src/data/ships.js';
import { resolveGovernedCombatSpeed, resolvePropulsionProfile } from '../src/core/flight/propulsionCatalog.js';
import { pushShare, startPush, stepPush } from '../src/core/flight/shapedPush.js';
import { swingOf } from '../src/core/flight/swingCommand.js';
import { normalizePlayerEntitySave } from '../src/save/sanitize.js';
import { COMMODITY_BY_ID } from '../src/data/commodities.js';
import { save } from '../src/save/saveSystem.js';
import { entityInfoBlock } from '../src/runtime/laneSimulationService.js';
import { applySpawnInfos, createReadModel } from '../src/sim/runtime/simReadModel.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const DEG = 180 / Math.PI;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const speedOf = (e) => Math.hypot(e.vel.x, e.vel.z);
const slipOf = (e) => Math.abs(wrap(e.rot - Math.atan2(e.vel.z, e.vel.x))) * DEG;
const KEYS = { W: 'KeyW', S: 'KeyS', D: 'KeyD', PERIOD: 'Period', X: 'KeyX', SHIFT: 'ShiftLeft' };

const TARGETS = {
  ship_kestrel: { cruise: 195, t90: 0.95, stop: 1.08, turnMoving: 1.62, turnRest: 0.63, back: 1.15, top: 390, slip: 19, carry: [3, 9], first: 100 },
  ship_mule: { cruise: 169, t90: 1.70, stop: 1.75, turnMoving: 2.58, turnRest: 1.35, back: 1.38, top: 304, slip: 25, carry: [5, 11], first: 45 },
  ship_wasp: { cruise: 224, t90: 0.62, stop: 0.77, turnMoving: 1.12, turnRest: 0.55, back: 1.03, top: 403, slip: 10, carry: [0, 1], first: 120 },
};

async function rig(t, hull, { speed = 0, body = null, modules = null } = {}) {
  const sim = createSimulation({ seed: 47, systems: [input, actions, flightV3, physics, combat, tetherGameplay] });
  const { state, registry } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const kit = modules ?? NEW_GAME_STARTERS.find((s) => s.shipId === hull)?.fittedModules ?? [];
  const player = sim.spawn(makeShipEntitySpec(hull, { team: 0, isPlayer: true, player: state.player,
    pos: { x: 0, z: 0 }, rot: 0, fittings: fittingsFromDefaultModules(hull, kit) }));
  const other = body && sim.spawn({ type: 'payload', pos: body, radius: 6, mass: 5000, collides: true, data: {},
    physicsBody: { schemaVersion: 1, radius: 6, mass: 5000, inertiaY: 40000, dynamic: true, ccd: false, material: 'payload', revision: 0 } });
  player.vel.x = speed;
  state.bounds = null; // no sector fence to brake a long run
  state.playerId = player.id;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  assert.equal(await solver.prepareBackend(state, {}), true);
  const down = new Set();
  const keys = (...names) => {
    for (const name of new Set([...down, ...names])) {
      if (down.has(name) === names.includes(name)) continue;
      if (down.has(name)) down.delete(name); else down.add(name);
      registry.get('input').ingestLaneDomEvent({ type: down.has(name) ? 'keydown' : 'keyup', code: KEYS[name], pressed: down.has(name) });
    }
  };
  /** Steps the game; stops early when `until` says so, and returns the seconds flown. */
  const run = (steps, until = null) => {
    for (let i = 1; i <= steps; i++) { sim.step(SIM_DT); if (until?.(i)) return i * SIM_DT; }
    return steps * SIM_DT;
  };
  const halfTurn = () => {
    let last = player.rot, turned = 0;
    return run(600, () => { turned += wrap(player.rot - last); last = player.rot; return Math.abs(turned) >= Math.PI; });
  };
  const hookOn = () => {
    const made = registry.get('actions').kernel.attachments.create({ defId: 'tether_standard', ownerId: player.id, targetId: other.id,
      sourceWorld: { ...player.pos, y: 0 }, targetWorld: { ...other.pos, y: 0 } });
    assert.equal(made.ok, true, made.reason);
  };
  const profile = applyFeelEnvelope(resolvePropulsionProfile(player, state), hullIdFromEntity(player), player.flightClass);
  return { sim, state, player, keys, run, halfTurn, hookOn, cruise: profile.combatSpeed, profile };
}

const near = (got, want, share, what) => assert.ok(Math.abs(got - want) <= want * share, `${what}: ${got.toFixed(2)} against ${want}`);

for (const [hull, want] of Object.entries(TARGETS)) {
  test(`${hull} flies by its own card`, async (t) => {
    const f = await rig(t, hull), p = f.player, got = {};
    f.keys('W');
    got.t90 = f.run(480, () => speedOf(p) >= 0.9 * want.cruise);
    f.run(400);
    got.cruise = speedOf(p);
    f.keys('W', 'SHIFT');
    f.run(1);
    got.first = speedOf(p) - got.cruise;
    got.top = 0;
    f.run(59, () => { got.top = Math.max(got.top, speedOf(p)); });
    f.keys('W');
    got.back = f.run(300, () => speedOf(p) <= 1.05 * f.cruise);
    f.run(120);
    f.keys('W', 'D');
    got.slip = 0;
    got.turnMoving = f.halfTurn();
    f.run(120, () => { got.slip = Math.max(got.slip, slipOf(p)); });
    f.keys('W');
    f.run(180);
    f.keys('X');
    got.stop = f.run(300, () => speedOf(p) < 1.2);
    f.keys();
    f.run(60);
    f.keys('D');
    got.turnRest = f.halfTurn();
    f.keys();
    const heading = p.rot;
    f.run(60);
    got.carry = Math.abs(wrap(p.rot - heading)) * DEG;
    t.diagnostic(JSON.stringify(got, (_, v) => typeof v === 'number' ? Number(v.toFixed(2)) : v));

    near(got.cruise, want.cruise, 0.02, 'cruise');
    near(got.top, want.top, 0.03, 'boost top');
    near(got.t90, want.t90, 0.1, 'seconds to 90% of cruise');
    near(got.stop, want.stop, 0.1, 'seconds to stop on X');
    near(got.turnMoving, want.turnMoving, 0.1, 'half turn at cruise, W held');
    near(got.turnRest, want.turnRest, 0.1, 'half turn from rest');
    near(got.back, want.back, 0.1, 'seconds from boost back to cruise');
    assert.ok(Math.abs(got.slip - want.slip) <= 3, `path trails the nose by ${got.slip.toFixed(1)} degrees`);
    assert.ok(got.carry >= want.carry[0] && got.carry <= want.carry[1], `nose carries ${got.carry.toFixed(1)} degrees`);
    assert.ok(got.first >= want.first, `Shift is a slap: first step ${got.first.toFixed(1)}, wanted ${want.first} or more`);
    // The page and the shop read the same cruise the ship flies.
    near(resolveGovernedCombatSpeed(p, f.state), got.cruise, 0.01, 'governed speed');
    const page = createReadModel();
    applySpawnInfos(page, structuredClone([entityInfoBlock(f.state, p.id, { state: f.state })]));
    near(resolveGovernedCombatSpeed(page.entities.get(p.id), { playerId: p.id }), got.cruise, 0.01, "the page's own copy of the ship");
    near(p.data.derived.pilotSpeed, got.cruise, 0.01, 'the speed on the hull card');
  });
}

// The default Swarm ship's free flight. Cross the real boost boundary with the keys up, or
// keep carving with thrust on. In either case the motor has finished lending speed.
for (const id of ['ship_hornet', 'ship_bastion', 'ship_warden']) {
  test(`${id} goes back to its ordinary coast after a boost ends`, async (t) => {
    const f = await rig(t, id);
    f.keys('W');
    f.run(235);
    const cruise = speedOf(f.player);
    f.keys('W', 'SHIFT');
    f.run(96);
    assert.ok(speedOf(f.player) > 1.4 * cruise);
    f.keys();
    f.run(180);
    const coasting = speedOf(f.player);
    assert.ok(coasting < cruise * 0.7, `coast after three seconds: ${coasting} vs ${cruise}`);
    f.run(420);
    assert.ok(speedOf(f.player) < 1, 'a released ship eventually settles');
  });
}

test('a powered Hornet corner after boost gives back the loan and keeps cutting a tight arc', async (t) => {
  const f = await rig(t, 'ship_hornet');
  f.keys('W');
  f.run(235);
  const cruise = speedOf(f.player);
  f.keys('W', 'SHIFT');
  f.run(96);
  f.keys('W', 'D');
  f.run(180);
  let min = Infinity, max = 0, turns = 0, last = f.player.rot;
  f.run(480, () => {
    const speed = speedOf(f.player);
    min = Math.min(speed, min);
    max = Math.max(speed, max);
    turns += wrap(f.player.rot - last);
    last = f.player.rot;
  });
  assert.ok(min > 0.87 * cruise && max <= cruise + 0.1, `powered turn ${min}..${max} vs ${cruise}`);
  assert.ok(turns > 4 * Math.PI, 'still steers through two complete laps');
});

test('a heavy field drive carves a wide boosted turn without thrusting backwards into a stop', async (t) => {
  for (const id of ['ship_bastion', 'ship_warden']) {
    for (const velocityVectoring of [true, false]) {
      const f = await rig(t, id);
      f.state.settings.gameplay.velocityVectoring = velocityVectoring;
      f.keys('W');
      f.run(235);
      const cruise = speedOf(f.player);
      let min = Infinity, slip = 0, turned = 0, last = f.player.rot;
      const watch = () => {
        slip = Math.max(slip, slipOf(f.player));
        min = Math.min(min, speedOf(f.player));
        turned += wrap(f.player.rot - last);
        last = f.player.rot;
      };
      f.keys('W', 'SHIFT', 'D');
      f.run(200, watch);
      f.keys('W', 'D');
      f.run(300, watch);
      assert.ok(slip > 25 && slip < 80, `${id} carries ${slip} degrees of slip`);
      assert.ok(min > cruise * (velocityVectoring ? 0.62 : 0.5), `${id} kept ${min} of ${cruise}`);
      assert.ok(turned > 2 * Math.PI, 'the heavy hull completes the turn');
    }
  }
});

test('a Hornet bends a real overspeed without gaining or spending it until the pilot brakes', async (t) => {
  const f = await rig(t, 'ship_hornet', { speed: 260 });
  f.run(60);
  f.keys('W', 'D');
  f.run(300);
  near(speedOf(f.player), 260, 0.001, 'earned speed after the turn');
  f.keys();
  f.run(120);
  near(speedOf(f.player), 260, 0.001, 'earned speed hands off');
  f.keys('X');
  f.run(150);
  assert.ok(speedOf(f.player) < 1, 'X can still spend the speed');
});

test('a fitted burner changes the Hornet ceiling on the drive, and gives that speed back', async (t) => {
  const id = 'ship_hornet';
  const plain = await rig(t, id);
  const fitted = await rig(t, id, { modules: ['mod_battering_ram_s'] });
  assert.equal(fitted.player.boost.topSpeedPct, 0.4);
  for (const f of [plain, fitted]) {
    f.keys('W');
    f.run(180);
    const cruise = speedOf(f.player);
    f.keys('W', 'SHIFT');
    f.run(150);
    const top = cruise * hullFeelOf(id).boostTop * (1 + (f.player.boost.topSpeedPct || 0));
    near(speedOf(f.player), top, 0.01, 'boosted speed');
    f.keys('W');
    f.run(180);
    near(speedOf(f.player), cruise, 0.01, 'back at cruise');
  }
});

test('a Hornet keeps steering after a boosted turn then coasts when the hand comes off', async (t) => {
  const f = await rig(t, 'ship_hornet');
  f.keys('W');
  f.run(325);
  const cruise = speedOf(f.player);
  f.keys('W', 'SHIFT', 'D');
  f.run(200);
  f.keys('W', 'D');
  f.run(180);
  assert.ok(speedOf(f.player) > 0.8 * cruise, 'can still steer under power');
  f.keys();
  f.run(240);
  assert.ok(speedOf(f.player) < 0.2 * cruise, `settles after the bend: ${speedOf(f.player)}`);
});

test('boost from rest reaches the card ceiling on each gravimetric hull', async (t) => {
  for (const id of ['ship_hornet', 'ship_bastion', 'ship_warden']) {
    const f = await rig(t, id);
    const top = f.profile.maxSpeed * hullFeelOf(id).boostTop;
    f.keys('W', 'SHIFT');
    f.run(200);
    near(speedOf(f.player), top, 0.02, id);
  }
});

test('boost lends speed over what the pilot earned, and only the loan goes back', async (t) => {
  const f = await rig(t, 'ship_kestrel', { speed: 420 });
  f.keys('W');
  f.run(30);
  f.keys('W', 'SHIFT');
  let peak = 0;
  f.run(60, () => { peak = Math.max(peak, speedOf(f.player)); });
  f.keys('W');
  f.run(240);
  t.diagnostic(`420 to ${peak.toFixed(0)} and back to ${speedOf(f.player).toFixed(1)}`);
  assert.ok(peak > 580 && peak <= 420 + 195 + 1, `peak ${peak}`);
  assert.ok(speedOf(f.player) > 415 && speedOf(f.player) < 425, `left with ${speedOf(f.player)}`);
  for (let i = 0; i < 4; i++) { f.keys('W', 'SHIFT'); f.run(50); f.keys('W'); f.run(100); }
  f.run(180);
  assert.ok(speedOf(f.player) < 425, `pressing it over and over never ratchets: ${speedOf(f.player)}`);
});

test('boosting round corners or sideways over and over never leaves speed behind', async (t) => {
  // Sideways is straight across the path for the Shiv, whose burn locks on the stick; the others push along the nose.
  for (const [hull, want] of Object.entries(TARGETS)) for (const way of [['W', 'D'], ['PERIOD']]) {
    const f = await rig(t, hull);
    f.keys('W');
    f.run(400);
    for (let i = 0; i < 5; i++) {
      Object.assign(f.player.boost, { energy: f.player.boost.max, _burnCdT: 0 });
      f.keys(...way, 'SHIFT');
      f.run(45);
      f.keys('W');
      f.run(120);
    }
    near(speedOf(f.player), want.cruise, 0.02, `${hull} after five boosts on ${way.join('+')}`);
  }
});

test('the pulse a plate drive fires when Shift comes up is lent too, and X refuses it', async (t) => {
  const f = await rig(t, 'ship_ironback');
  f.keys('W');
  f.run(900);
  const cruise = speedOf(f.player);
  let top = 0, pulses = 0;
  const watch = () => { top = Math.max(top, speedOf(f.player)); if (f.player._flightFrame.firedDeltaV > 0) pulses++; };
  for (let i = 0; i < 4; i++) { f.keys('W', 'SHIFT'); f.run(25, watch); f.keys('W'); f.run(120, watch); }
  assert.ok(pulses >= 4, `${pulses} pulses fired`);
  assert.ok(top > cruise * 1.5 && top <= cruise * 1.81, `${top} over ${cruise}`);
  near(speedOf(f.player), cruise, 0.05, 'back to cruise');
  f.keys('W', 'SHIFT');
  f.run(60);
  const before = speedOf(f.player);
  f.keys('X');
  f.run(10, () => assert.ok(speedOf(f.player) <= before + 1e-6, 'letting go of Shift onto the brake never kicks the ship on'));
});

test('X refuses boost: X and Shift together never speed the ship up or spend the push', async (t) => {
  for (const hull of Object.keys(TARGETS)) {
    const f = await rig(t, hull);
    f.keys('W');
    f.run(200);
    f.keys('X');
    f.run(20);
    let last = speedOf(f.player), dashes = 0;
    f.sim.bus.on('ship:dash', () => dashes++);
    f.keys('X', 'SHIFT');
    f.run(30, () => { assert.ok(speedOf(f.player) <= last + 1e-6, `${hull} gained`); last = speedOf(f.player); });
    assert.equal(f.player.flags.boosting, false);
    f.keys('SHIFT');
    f.run(30);
    assert.equal(dashes, 0, 'letting go of X with Shift down is not a new press');
  }
});

test('S and Shift kick the ship back once, and holding both is only reverse', async (t) => {
  const f = await rig(t, 'ship_wasp');
  f.keys('W');
  f.run(300);
  let dashes = 0;
  f.sim.bus.on('ship:dash', () => dashes++);
  f.keys('S', 'SHIFT');
  f.run(3);
  assert.ok(f.player.vel.x < -200, `thrown back at ${f.player.vel.x.toFixed(0)}`);
  f.run(197);
  assert.equal(dashes, 1);
  assert.ok(f.player.vel.x < -50 && f.player.vel.x > -100, `backing up at ${f.player.vel.x.toFixed(0)}`);
});

test('a swing that starts on borrowed speed keeps it', async (t) => {
  const f = await rig(t, 'ship_kestrel', { body: { x: 700, z: 110 } });
  f.keys('W');
  f.run(150);
  f.keys('W', 'SHIFT');
  f.run(200, () => f.player.pos.x > 690);
  const boosted = speedOf(f.player);
  f.hookOn();
  f.keys('W', 'D');
  f.run(30); // the rope takes what was not going round the rock
  assert.ok(swingOf(f.player).swinging, 'the held turn started a swing');
  const caught = speedOf(f.player);
  f.run(150);
  assert.ok(boosted > 330 && caught > 1.5 * f.cruise, `it went in boosted: ${boosted} to ${caught}`);
  assert.ok(speedOf(f.player) > caught * 0.98, `two and a half seconds later it still has it: ${speedOf(f.player).toFixed(0)} of ${caught.toFixed(0)}`);
});

test('held boost in a swing with the assist off settles instead of climbing for ever', async (t) => {
  const f = await rig(t, 'ship_kestrel', { body: { x: 0, z: 120 } });
  f.state.settings.gameplay.orbitAssistStrength = 'off';
  f.player.boost.regenRate = f.player.boost.drainRate = 0;
  f.hookOn();
  f.keys('W', 'D', 'SHIFT');
  const peaks = [0, 0, 0];
  f.run(1800, (i) => { const n = Math.floor((i - 1) / 600); peaks[n] = Math.max(peaks[n], speedOf(f.player)); });
  t.diagnostic(`fastest in each ten seconds: ${peaks.map(Math.round).join(', ')}`);
  assert.ok(peaks[2] <= peaks[1] * 1.02 && Math.max(...peaks) < 760, `it kept climbing: ${peaks}`);
});

test('an upgrade to the push or the ceiling still multiplies', async (t) => {
  const press = async (dash, top) => {
    const f = await rig(t, 'ship_kestrel');
    f.player.boost.dashImpulse *= dash;
    f.player.boost.topSpeedPct = top;
    f.keys('SHIFT');
    f.run(8);
    const pushed = speedOf(f.player);
    f.keys('W', 'SHIFT');
    f.run(170);
    return { pushed, top: speedOf(f.player) };
  };
  const stock = await press(1, 0), fitted = await press(1.4, 0.4);
  near(fitted.pushed - stock.pushed, 0.4 * hullFeelOf('ship_kestrel').boostPush, 0.05, 'a kick fitted 1.4 times stronger');
  near(fitted.top, stock.top * 1.4, 0.03, 'a ceiling raised 1.4 times');
});

// Cruise as each flew it before it had a card, and the seconds to 90% of it with the class build-up on top.
const FLEET = {
  ship_hornet: [168, 0.47], ship_pelican: [176.4, 1.63], ship_drifter: [178.5, 1.58], ship_ranger: [165, 2.18],
  ship_ironback: [185, 3.48], ship_hawser: [200, 2.43], ship_bastion: [150, 1.25], ship_atlas: [139, 2.28],
  ship_warden: [138.5, 1.32], ship_colossus: [140, 4.30], ship_leviathan: [128.4, 4.42],
};

test('every hull has its own card, but for the saucer', () => {
  const carded = SHIPS.map((ship) => ship.id).filter((id) => id !== 'ship_saucer');
  assert.deepEqual(Object.keys(HULL_FEEL).sort(), carded.sort());
  assert.equal(hullFeelOf('ship_saucer'), null);
  assert.deepEqual([...Object.keys(TARGETS), ...Object.keys(FLEET)].sort(), carded);
});

for (const [hull, [cruise, t90]] of Object.entries(FLEET)) {
  test(`${hull} keeps its cruise, and boost lands at once and goes back`, async (t) => {
    const f = await rig(t, hull), p = f.player, got = {}, card = hullFeelOf(hull);
    f.keys('W');
    got.t90 = f.run(480, () => speedOf(p) >= 0.9 * cruise);
    f.run(900);
    got.cruise = speedOf(p);
    got.top = got.step = 0;
    let last = got.cruise;
    const watch = () => {
      const speed = speedOf(p);
      got.top = Math.max(got.top, speed / got.cruise);
      got.step = Math.max(got.step, speed - last);
      last = speed;
      return speed <= 1.05 * got.cruise;
    };
    f.keys('W', 'SHIFT');
    f.run(1, watch);
    got.first = got.step;
    f.run(card.boostPushSteps - 1, () => { watch(); });
    got.kick = last - got.cruise;
    got.hardest = got.step;
    f.run(120 - card.boostPushSteps, () => { watch(); });
    f.keys('W');
    got.back = f.run(300, watch);
    // A short press builds no more than a long one, and goes back as soon.
    f.run(240);
    p.boost.energy = p.boost.max;
    f.keys('W', 'SHIFT');
    f.run(45, () => { watch(); });
    f.keys('W');
    got.shortBack = f.run(300, watch);
    f.run(180);
    got.after = speedOf(p);
    t.diagnostic(JSON.stringify(got, (_, v) => typeof v === 'number' ? Number(v.toFixed(2)) : v));

    near(got.cruise, cruise, 0.01, 'cruise');
    near(got.t90, t90, 0.05, 'seconds to 90% of cruise');
    // A runway hull is still climbing after two seconds. The rest of it is in runway.test.mjs.
    if (card.runway) assert.ok(got.top > 1.9 && got.top < card.runway.top, `boost has built to ${got.top.toFixed(2)} of cruise`);
    else assert.ok(got.top >= 1.6 && got.top <= 1.9, `boost tops out at ${got.top.toFixed(2)} of cruise`);
    // A kick is a slap on every hull: all of it in five steps or fewer, the first the hardest.
    const whole = Math.min(card.boostPush, ((card.runway?.start ?? card.boostTop) - 1) * got.cruise);
    assert.ok(card.boostPushSteps <= 5 && got.kick > 0.95 * whole, `${got.kick.toFixed(1)} of ${whole.toFixed(1)} in ${card.boostPushSteps} steps`);
    assert.ok(got.first === got.hardest && got.first > 0.25 * whole, `Shift answers with ${got.first.toFixed(1)}, hardest step ${got.hardest.toFixed(1)}`);
    // Two seconds of a runway is worth more than a boost, and takes longer to lose.
    assert.ok(got.back <= (card.runway ? 2.5 : 1.6) && got.shortBack <= 1.6, `back at cruise in ${got.back.toFixed(2)} and ${got.shortBack.toFixed(2)} s`);
    near(got.after, cruise, 0.01, 'nothing is left behind');
  });
}

test('the saucer answers its own field, with no loan to fade', async (t) => {
  const saucer = await rig(t, 'ship_saucer');
  saucer.keys('W', 'SHIFT');
  saucer.run(60);
  const boosted = speedOf(saucer.player);
  saucer.keys('W');
  saucer.run(2);
  assert.ok(speedOf(saucer.player) < boosted * 0.7);
});

test('enemies move by the frozen rows, whatever the pilot cards say', () => {
  const rows = {
    ship_kestrel: { speed: 0.8072916666666667, closing: 1.0151642628205129, yaw: 0.9310344827586208, yawAccel: 0.880597014925373,
      yawBrake: 0.8987341772151898, strafe: 0.7261904761904762, slew: 0.880597014925373, turnBeforeBurn: 0.880597014925373,
      track: 0.8333333333333334, damp: 1.2692307692307692, accel: 0.8072916666666667 },
    ship_atlas: { speed: 0.6354166666666666, closing: 1.2, yaw: 0.7068965517241379, yawAccel: 0.5522388059701492,
      yawBrake: 0.6582278481012658, strafe: 0.4642857142857143, slew: 0.5522388059701492, turnBeforeBurn: 0.5522388059701492,
      track: 0.5172413793103449, damp: 2.269230769230769, accel: 0.6354166666666666 },
  };
  for (const [hull, row] of Object.entries(rows)) {
    const scale = deriveEnemyMotionScale(hull, hull === 'ship_atlas' ? 'capital' : 'fighter');
    for (const [key, value] of Object.entries(row)) assert.equal(scale[key], value, `${hull} ${key}`);
  }
  for (const [key, value] of Object.entries(deriveEnemyMotionScale('ship_wasp', 'fighter'))) {
    if (typeof value === 'number') assert.equal(value, 1, `the Shiv is the reference: ${key}`);
  }
  // An enemy flying a Mule frame cruises at the frame's own speed, not at the pilot card's.
  const enemy = { id: 9, type: 'ship', ...makeShipEntitySpec('ship_mule', { team: 1, pos: { x: 0, z: 0 } }) };
  const drive = resolvePropulsionProfile(enemy, { playerId: 1 });
  near(drive.combatSpeed, enemy.data.derived.pilotSpeed / 0.8, 0.001, 'enemy cruise');
});

test('a push answers on its first step and adds up to exactly what was asked', () => {
  for (const steps of [1, 5, 8, 14]) {
    const ship = {};
    startPush(ship, 'launch', { dv: 130, x: 1, z: 0, steps });
    const first = stepPush(ship, 'launch').dv;
    let sum = first, part, count = 1;
    while ((part = stepPush(ship, 'launch'))) { sum += part.dv; count++; }
    assert.ok(first > 0 && Math.abs(sum - 130) < 1e-9 && count === steps, `${steps} steps: ${first} then ${sum}`);
  }
  assert.equal(pushShare(1, 1), 1);
});

test('a loaded ship weighs and boosts as its hull does now, whatever the save says', async (t) => {
  const f = await rig(t, 'ship_mule');
  f.keys('W', 'SHIFT');
  f.run(60);
  save.state = f.state;
  save.registry = { get: () => null };
  const now = structuredClone(save.serializeData().entities.player);
  // It used to be left out, and a save made while the loan faded handed the pilot that speed for good.
  assert.ok(now.boost._lent > 50 && now.boost._lent < 169, `the save says what is owed: ${now.boost._lent}`);
  const old = structuredClone(now);
  old.mass = 999;
  old.physicsBody && Object.assign(old.physicsBody, { mass: 999, inertiaY: 9 });
  Object.assign(old.boost, { dashImpulse: 360, drainRate: 1, dashCd: 9, dashCdT: 4, dashCost: 28, _burnBleed: 40 });
  Object.assign(old.data.derived, { operationalMass: 999, pilotSpeed: 211 });
  old.data.derived.boost.dashImpulse = 360;
  const owner = { ownedShips: [{ defId: 'ship_mule', fittings: f.player.data.fittings.slice() }], activeShipIndex: 0 };
  const loaded = normalizePlayerEntitySave(old, owner);
  assert.equal(loaded.mass, f.player.mass);
  const liened = normalizePlayerEntitySave({ ...old, data: { ...old.data, lienMass: 40 } }, owner);
  assert.equal(liened.mass, f.player.mass + 40, 'a clamped lien is still there for the Vael desk to take off');
  const laden = normalizePlayerEntitySave(structuredClone(old), owner, { items: { cmdty_scrap_metal: 3 } });
  assert.equal(laden.mass, f.player.mass + 3 * COMMODITY_BY_ID.get('cmdty_scrap_metal').massPerU, 'what is in the hold is weighed as well');
  assert.equal(loaded.boost.dashImpulse, hullFeelOf('ship_mule').boostPush);
  assert.equal(loaded.boost.drainRate, f.player.boost.drainRate);
  assert.deepEqual(Object.keys(loaded.boost).filter((key) => /^dashC/.test(key)), [], 'the old wait and price are dropped');
  assert.equal(loaded.boost.energy, now.boost.energy, 'the charge is the save\'s own');
  assert.equal('_burnBleed' in loaded.boost, false);
  assert.equal(loaded.data.derived.operationalMass, f.player.data.derived.operationalMass);
  near(loaded.data.derived.pilotSpeed, 169, 0.01, 'cruise');
  if (loaded.physicsBody) assert.equal(loaded.physicsBody.mass, loaded.mass);

  // Loaded in the middle of a boost with nothing held, the ship goes back to its cruise.
  const back = await rig(t, 'ship_mule');
  Object.assign(back.player, { vel: loaded.vel, rot: loaded.rot, boost: loaded.boost, flags: loaded.flags });
  back.sim.bus.emit('save:loaded', {});
  assert.ok(speedOf(back.player) > 250);
  back.keys('W');
  back.run(150);
  near(speedOf(back.player), 169, 0.05, 'the loan went back');
});

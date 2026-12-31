// The haul comes along into the next round. The whole headless game on real physics: round one is fought
// and cleared, a card is picked, and round two is planned and started by the owners that do it for a player.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootFoundrySwarm, DT } from './helpers/foundryHallRuntime.mjs';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { HAUL } from '../src/data/haul.js';
import { SURVIVAL_WAVE_INTRO_TICKS } from '../src/systems/survivalRun.js';
import { CRYO_ARENA_ID, cryoZoneAt } from '../src/systems/cryoDriftArena.js';
import { FOUNDRY_SHOP_PRESS_IDS } from '../src/data/foundryArenaPlan.js';

const speed = body => Math.hypot(body.vel.x, body.vel.z);
// Just too slow for a wall to knock a ship off the haul.
const PACE = 0.95 * HAUL.knockSpeed;
const HEARD = ['run:waveCleared', 'run:wavePlanned', 'run:waveStarted', 'haul:launched', 'haul:dropped', 'haul:burst',
  'swarmArena:debrisCarried', 'wreck:settled', 'alert'];

async function boot(t, options = {}) {
  const { runtime, state, bus, player } = await bootFoundrySwarm({ hullId: 'ship_kestrel', ...options });
  t.after(() => runtime.dispose());
  player.hull = player.hullMax = 1e6;
  const heard = Object.fromEntries(HEARD.map(name => [name, []]));
  for (const name of HEARD) bus.on(name, p => heard[name].push({ ...p, tick: state.tick }));
  const step = (ticks = 1) => { for (let i = 0; i < ticks; i++) runtime.step(DT); };
  const fire = () => { state.input.actions.tetherFire = true; step(); state.input.actions.tetherFire = false; step(); };
  const rope = body => {
    // A ship flying past can take it first: let that go and press again.
    for (let i = 0; i < 10 && state.player.tether.targetId !== body.id; i++) {
      if (state.player.tether.active) { fire(); step(10); }
      state.input.tetherPointer = { x: body.pos.x, z: body.pos.z, active: true, screenX: 545, screenY: 348 };
      fire();
      state.input.tetherPointer = null;
    }
    assert.equal(state.player.tether.active && state.player.tether.targetId, body.id, 'F puts it on the Rope');
  };
  const push = (body, x, z) => queuePhysicsImpulse(body, { x: (x - body.vel.x) * body.mass, z: (z - body.vel.z) * body.mass });
  const rock = (x, z, mass, { dynamic = true, vel = { x: 0, z: 0 } } = {}) => runtime.spawn({ type: 'asteroid',
    pos: { x: player.pos.x + x, z: player.pos.z + z }, vel, radius: 9, mass, hull: 1e6, hullMax: 1e6,
    physicsBody: { mass, dynamic }, data: { typeId: 'ast_common_rock' } });
  const ships = () => state.entityList.filter(e => e.alive !== false && e.type === 'ship' && e.id !== player.id && e.data?.runCohort === 'survival');
  /** Swing the thing on the Rope into one ship after another until `count` are aboard, or one more if two break at once. */
  const gather = (core, count) => {
    for (let i = 0; i < 1500 && state.haul.ships.length < count; i++) {
      const far = ship => Math.hypot(ship.pos.x - core.pos.x, ship.pos.z - core.pos.z);
      const next = ships().sort((a, b) => far(a) - far(b))[0];
      if (next && i % 10 === 0) push(core, PACE * (next.pos.x - core.pos.x) / far(next), PACE * (next.pos.z - core.pos.z) / far(next));
      step();
    }
    assert.ok(state.haul.ships.length >= count, `${state.haul.ships.length} of ${count} are aboard`);
  };
  const shoot = ship => runtime.getSystem('combat').kernel.routeDamage({ attackerId: player.id, targetId: ship.id,
    packet: scalarHitToDamagePacket({ damage: 400, damageType: 'kinetic', pos: { ...ship.pos } }), origin: { kind: 'weapon', id: 'wpn_autocannon_m' } });
  /** Shoot the rest of round one, pick a card once `mayPick` says so, and go on until round two has started. */
  const nextRound = (each, mayPick = () => true) => {
    for (let i = 0; i < 3000 && heard['run:waveStarted'].length === 0; i++) {
      const { run } = state;
      if (run.phase === 'active') for (const ship of ships()) shoot(ship);
      if (run.phase === 'draft' && mayPick()) {
        if (run.pilot?.offer) bus.emit('run:pilotCardRequested', { index: 0 });
        else bus.emit('run:breathEndRequested', { wave: run.wave, runToken: run.retireToken });
      }
      step();
      each?.();
    }
    assert.deepEqual(['run:waveCleared', 'run:wavePlanned', 'run:waveStarted'].map(name => heard[name].length), [1, 1, 1]);
    assert.equal(state.run.wave, 2);
  };
  /** Plan a round in `arenaId` as the run does. Is the Rope still up after it? */
  const plan = (wave, arenaId) => {
    state.run.arenaId = arenaId;
    bus.emit('run:wavePlanned', { wave, plan: planWave({ seed: state.run.seed, arenaId, wave, ruleset: 'swarm' }) });
    step(2);
    return state.player.tether.active;
  };
  const crate = state.entityList.find(e => e.alive !== false && e.data?.propRole === 'spill_crate');
  step(30);
  return { runtime, state, bus, player, heard, step, fire, rope, push, rock, ships, shoot, gather, nextRound, plan, crate };
}

/** The pilot swings `core` round himself. Each call is one push. */
function swinging({ player, push }, core) {
  let way = 1;
  return () => {
    if (speed(core) < 45) way = -way; // a wall in the way: swing it back
    const x = core.pos.x - player.pos.x, z = core.pos.z - player.pos.z, d = Math.hypot(x, z) / way;
    push(core, -PACE * z / d, PACE * x / d);
  };
}

/** Cross into round two swinging `core`, and hold its speed up against each of the two stops a round makes. */
function crossSwinging(t, h, core) {
  const { state, heard } = h, motion = new Map(), swing = swinging(h, core);
  const { stops, restore } = watchSettles(h, [core]);
  const impacts = new Map();
  const off = h.bus.on('physics:impact', p => {
    if ((p.aId === core.id || p.bId === core.id) && p.impulse > (impacts.get(state.tick)?.impulse ?? 0)) {
      impacts.set(state.tick, { impulse: p.impulse, x: p.normal.x, z: p.normal.z });
    }
  });
  const sample = () => motion.set(state.tick, { x: core.vel.x, z: core.vel.z });
  h.nextRound(() => {
    sample();
    // The pilot goes on swinging it through the break, and leaves it alone as each stop comes.
    const planned = heard['run:wavePlanned'][0]?.tick;
    if (state.run.phase !== 'cleanup' && !(state.tick > planned + 2 && state.tick < planned + SURVIVAL_WAVE_INTRO_TICKS - 3)) return;
    // Change direction once per blocked swing. A stuck partner needs time to
    // clear the obstruction before reversing again.
    if (planned != null && speed(core) < 45 && (state.tick - planned) % 5 !== 0) return;
    swing();
  });
  h.step();
  sample();
  off();
  restore();
  for (const name of ['run:wavePlanned', 'run:waveStarted']) {
    const { tick } = heard[name][0], stop = stops.get(tick);
    assert.ok(stop?.before.has(core), `${name} settles the room with the original core`);
    assert.deepEqual(stop.after.get(core), stop.before.get(core), `${name} preserved both velocity components`);
    const prior = motion.get(tick - 1), next = motion.get(tick + 1);
    const before = Math.hypot(prior.x, prior.z), after = Math.hypot(next.x, next.z);
    t.diagnostic(`${name}: ${before.toFixed(1)} WU/s the tick before, ${after.toFixed(1)} the tick after`);
    assert.ok(before > 20, `${name} meets it moving (${before})`);
    // A real wall contact, on the stop's own step or the next, can take away normal speed.
    // The rock must still carry its motion along that wall through the card.
    const [x, z] = stop.after.get(core), settled = { x, z };
    for (const [from, to, hit] of [[prior, settled, impacts.get(tick)], [settled, next, impacts.get(tick + 1)]]) {
      const kept = v => hit ? Math.abs(v.x * hit.z - v.z * hit.x) / Math.hypot(hit.x, hit.z) : Math.hypot(v.x, v.z);
      assert.ok(Math.abs(kept(to) - kept(from)) < 0.05 * kept(from),
        `${name}${hit ? ' along the wall' : ''}: ${kept(from)} to ${kept(to)}`);
    }
  }
}

test('three ships on the Rope come along into round two, and one press throws them there', async t => {
  const h = await boot(t), { state, heard, crate } = h;
  h.rope(crate);
  h.gather(crate, 3);
  const line = state.player.tether.attachmentId, aboard = state.haul.ships.map(ship => ship.id);
  assert.equal(crate.data.roomOwner, 'survival-arena', 'in round one the crate is the room\'s');
  crossSwinging(t, h, crate);
  assert.equal(state.player.tether.active && state.player.tether.attachmentId, line, 'the same line');
  // Swung through the break it also sweeps up wrecks of the ships he shot, and nothing else.
  const now = state.haul.ships.map(ship => ship.id), swept = now.slice(aboard.length);
  const shot = heard['wreck:settled'].filter(p => p.sticks && p.coreId == null).flatMap(p => p.pieceIds);
  t.diagnostic(`${swept.length} more swept up in the break`);
  assert.deepEqual([now.slice(0, aboard.length), swept.filter(id => !shot.includes(id))], [aboard, []]);
  assert.ok(now.every(id => state.entities.get(id)?.alive && state.entities.get(id)._haul === 'aboard'));
  assert.deepEqual([crate.alive, crate.data.roomOwner, crate.data.roomSolidId], [true, undefined, undefined], 'the crate is nobody\'s but his');
  assert.deepEqual(heard.alert.filter(p => p.key === 'swarm-throw-carried'), [], 'nobody has to tell him what is on his own Rope');
  assert.deepEqual([heard['haul:dropped'], heard['haul:burst']], [[], []]);
  h.fire();
  assert.deepEqual(heard['haul:launched'].map(p => p.count), [now.length], 'round two opens with all of them in the air');
});

test('a crate with nothing aboard comes along too', async t => {
  const h = await boot(t), { state, crate } = h;
  h.rope(crate);
  const line = state.player.tether.attachmentId;
  crossSwinging(t, h, crate);
  assert.equal(state.player.tether.active && state.player.tether.attachmentId, line);
  assert.deepEqual([crate.alive, crate.data.roomOwner, state.haul.ships.length], [true, undefined, 0]);
});

test('a rock on the Rope keeps its speed as well, and only the one he threw is announced', async t => {
  const h = await boot(t), { state, player, heard } = h;
  const held = h.rock(120, 0, 30);
  h.step();
  h.rope(held);
  h.gather(held, 2);
  const aboard = state.haul.ships.map(ship => ship.id);
  // Throw once inside the active room, with enough speed to coast across
  // the Foundry floor through both stops. Planning can run synchronously
  // inside run:transitioned, before a new impulse would reach the solver.
  // Placed in the room, not beside the pilot: where the gather leaves him decides which fixed rock is in the way.
  const thrown = h.rock(-140 - player.pos.x, 220 - player.pos.z, 30);
  const launchSpeed = 145;
  h.push(thrown, launchSpeed, 0);
  recordImpulseProvenance(thrown, { actorId: player.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: launchSpeed });
  h.step();
  assert.ok(speed(thrown) > 0.9 * launchSpeed, 'physics has applied the throw before the break');
  crossSwinging(t, h, held);
  assert.equal(state.player.tether.active && state.player.tether.targetId, held.id);
  assert.deepEqual(state.haul.ships.slice(0, 2).map(ship => ship.id), aboard);
  assert.deepEqual(heard['swarmArena:debrisCarried'].map(p => p.tick),
    [heard['run:wavePlanned'][0].tick, heard['run:waveStarted'][0].tick]);
  assert.ok(speed(thrown) > 0, 'the separate throw is still moving in round two');
  for (const p of heard['swarmArena:debrisCarried']) assert.deepEqual([p.count, p.ids], [1, [thrown.id]]);
  assert.ok(heard.alert.some(p => p.key === 'swarm-throw-carried'));
});

// Physics can take speed off on either side of a card. Isolate the room's own
// settle, too, so even a small change in either velocity component is visible.
function watchSettles(h, bodies) {
  const arena = h.runtime.getSystem('swarmArena'), settle = arena._settleRoom;
  const snapshot = () => new Map(bodies.filter(e => e.alive).map(e => [e, [e.vel.x, e.vel.z]]));
  const stops = new Map();
  arena._settleRoom = function (...args) {
    const before = snapshot();
    const result = settle.apply(this, args);
    stops.set(h.state.tick, { before, after: snapshot() });
    return result;
  };
  return { stops, restore() { arena._settleRoom = settle; } };
}

// The room takes its own crates away and stops the loose rocks, so either could end a throw.
for (const kind of ['crate', 'rock']) test(`a haul on a ${kind}, in the air as the round ends, flies on until it bursts`, async t => {
  const h = await boot(t), { state, player, heard } = h;
  const core = kind === 'crate' ? h.crate : h.rock(120, 0, 30);
  // Catch the room's crate at the same beat as the across-round swing above.
  // Only the newly spawned rock needs a step to enter the spatial query.
  if (kind === 'rock') h.step();
  h.rope(core);
  h.gather(core, 3);
  // He lets go down the length of the hall, where no wall ends the throw before the next round is planned.
  const swing = swinging(h, core);
  for (let i = 0; i < 600 && core.pos.x - player.pos.x < 60; i++) {
    if (i % 10 === 0) swing();
    h.step();
  }
  h.push(core, PACE, 0);
  h.step();
  h.fire();
  const [launch] = heard['haul:launched'], { count, radius } = launch, speeds = new Map();
  t.diagnostic(`${kind} cut at ${launch.tick}, ${Math.round(core.pos.x - player.pos.x)},${Math.round(core.pos.z - player.pos.z)} from the pilot`);
  const { stops, restore } = watchSettles(h, [core]);
  assert.ok(count >= 3);
  let flew = 0;
  const watch = () => {
    if (!state.haulFlying || heard['run:waveCleared'].length === 0) return;
    flew++;
    speeds.set(state.tick, speed(core));
  };
  // Planning stops ordinary rocks, including one coasting beside the haul.
  // Take the card clear of them so the following step measures free flight.
  const clearOfRocks = () => state.entityList.every(e => e === core || e.type !== 'asteroid'
    || e.alive === false || e.collides === false
    || Math.hypot(e.pos.x - core.pos.x, e.pos.z - core.pos.z) > radius + e.radius + speed(core) * DT);
  watch();
  h.nextRound(watch, () => {
    const burst = heard['haul:burst'].at(-1);
    assert.ok(state.haulFlying, 'the throw reaches open space before it bursts ' +
      JSON.stringify({ cut: launch.tick, cleared: heard['run:waveCleared'][0]?.tick, burst: burst?.tick, reason: burst?.reason }));
    return flew >= 2 && clearOfRocks();
  });
  restore();
  assert.deepEqual([core.alive, core.data.roomOwner], [true, undefined]);
  // It may still be up as round two starts.
  for (let i = 0; i < HAUL.flightTicks && state.haulFlying; i++) { h.step(); watch(); }
  const { tick } = heard['run:wavePlanned'][0], [before, after] = [tick - 1, tick + 1].map(at => speeds.get(at));
  const settled = stops.get(tick);
  assert.ok(settled?.before.has(core), 'planning settles the room with the haul in flight');
  assert.deepEqual(settled.after.get(core), settled.before.get(core), 'planning preserved both velocity components');
  t.diagnostic(`in the air for ${flew} ticks after the round was cleared, ${before?.toFixed(0)} to ${after?.toFixed(0)} WU/s as the next is planned`);
  assert.ok(flew > 10, 'the end of the round does not take it out of the air');
  assert.ok(before > 20 && Math.abs(after - before) < 0.05 * before, `nor does the next one stop it: ${before} to ${after}`);
  assert.deepEqual(heard['haul:burst'].map(p => p.count), [count], 'it bursts once, with all of them');
});

// Dispose one full game before starting the next.
for (const [name, stop] of [['thrown after the card', 'run:waveStarted'], ['thrown before it', 'run:wavePlanned']]) {
  test(`a haul that bursts just before a round is stopped nowhere (${name})`, async t => {
    const h = await boot(t), { state, player, heard, crate } = h;
    h.rope(crate);
    h.gather(crate, 7);
    // The bodies, not their ids: one that breaks on a wall gives its number to the next ship in.
    const ships = state.haul.ships.map(ship => state.entities.get(ship.id));
    const { stops, restore } = watchSettles(h, ships);
    // Gather can leave the crate at different distances from the machine bed.
    // After the card, put a fixed rock in its path. Before it, throw away from the pilot.
    const out = v => {
      if (stop === 'run:waveStarted') return h.push(crate, crate.pos.x < 0 ? -v : v, 0);
      const x = crate.pos.x - player.pos.x, z = crate.pos.z - player.pos.z, d = Math.hypot(x, z);
      h.push(crate, v * x / d, v * z / d);
    };
    // None of them about to knock another: that takes speed too, and it is the room which must not.
    const apart = () => ships.every((a, i) => ships.every((b, j) => j <= i || a.alive === false || b.alive === false
      || Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) > a.radius + b.radius + 10));
    const ready = () => (stop === 'run:waveStarted'
      ? state.tick >= heard['run:wavePlanned'][0]?.tick + SURVIVAL_WAVE_INTRO_TICKS - 16
      : state.run.phase === 'draft');
    h.nextRound(() => {
      if (heard['haul:launched'].length > 0) { if (state.haulFlying) out(200); return; }
      // Held still through the break, and then let go.
      if (!ready()) { h.push(crate, 0, 0); return; }
      if (stop === 'run:waveStarted') {
        const gap = 4 * 200 * DT;
        const offset = (crate.pos.x < 0 ? -1 : 1) * (crate.radius + 9 + gap);
        h.rock(crate.pos.x - player.pos.x + offset, crate.pos.z - player.pos.z, 30, { dynamic: false });
      }
      out(200);
      h.step();
      h.fire();
    }, () => stop === 'run:waveStarted' || (state.tick >= heard['haul:burst'][0]?.tick + 8 && apart())
      // Or soon all the same, before the pieces have had time to pile into a wall or a wreck.
      || state.tick >= heard['haul:burst'][0]?.tick + 16);
    restore();
    const { tick } = heard[stop][0];
    const { before, after } = stops.get(tick);
    assert.ok(heard['haul:burst'].length === 1 && heard['haul:burst'][0].tick < tick, `${name}: it bursts first`);
    const moving = [...before.keys()].filter(e => Math.hypot(...before.get(e)) > 6);
    assert.ok(moving.length > 3, `${name}: ${moving.length} of them are flying, more than the few the room lets a pilot's rocks keep`);
    for (const e of moving) assert.deepEqual(after.get(e), before.get(e), `${name}: room moved ship ${e.id}`);
    const told = heard['swarmArena:debrisCarried'].find(p => p.tick === tick);
    assert.ok(moving.every(e => told?.ids.includes(e.id)), 'and the room says all of them are still in here');
  });
}

test('a bare crate thrown into the last ship outlives it, and one left lying goes with its round', async t => {
  for (const thrown of [true, false]) {
    const h = await boot(t), { state, heard, crate } = h;
    h.rope(crate);
    if (!thrown) { h.fire(); h.step(300); }
    let released = false, alone = 0;
    for (let i = 0; i < 2400 && heard['run:waveCleared'].length === 0; i++) {
      const [last, ...rest] = h.ships();
      // The last ship of the round, not of the first group: give the reserves time to come in.
      alone = rest.length ? 0 : alone + 1;
      // A neighbour's cook-off must not end the round before he has thrown.
      if (thrown && last) last.hull = released ? Math.min(last.hull, last.hullMax) : 1e6;
      if (thrown) rest.forEach(h.shoot);
      else h.ships().forEach(h.shoot);
      if (thrown && last && alone > 240) {
        // It stands off to one side of the line, so what is judged is one clean throw.
        const rx = crate.pos.x - h.player.pos.x, rz = crate.pos.z - h.player.pos.z, r = Math.hypot(rx, rz);
        if (!released) Object.assign(last.pos, { x: crate.pos.x - 70 * rz / r, z: crate.pos.z + 70 * rx / r });
        h.push(last, 0, 0);
        const x = last.pos.x - crate.pos.x, z = last.pos.z - crate.pos.z, d = Math.hypot(x, z);
        h.push(crate, 90 * x / d, 90 * z / d);
        if (!released) { h.step(); h.fire(); released = true; }
      }
      h.step();
    }
    assert.deepEqual([heard['run:waveCleared'].length, state.haul.ships.length], [1, 0]);
    h.step(2);
    assert.equal(crate.alive, thrown);
    if (!thrown) continue;
    t.diagnostic(`it flies on at ${speed(crate).toFixed(0)} WU/s`);
    assert.ok(speed(crate) > 40);
    assert.equal(crate.data.roomOwner, undefined);
  }
});

test('Cryo has one Heat Core, and the one the pilot brings along is it', async t => {
  const h = await boot(t, { arenaId: CRYO_ARENA_ID }), { state, player } = h;
  const arena = h.runtime.getSystem('survivalArena');
  const cores = () => state.entityList.filter(e => e.alive !== false && e.data?.propRole === 'heat');
  const [core] = cores();
  h.rope(core);
  const line = state.player.tether.attachmentId;
  crossSwinging(t, h, core);
  h.step(5);
  const isTheRooms = wave => {
    assert.deepEqual(cores().map(e => e.id), [core.id], 'there is one of it');
    assert.equal(core.data.roomOwner, 'survival-arena');
    const room = arena.cryoRoomForWave(wave), [heat] = room.props.heat;
    assert.ok(Math.hypot(heat.x - core.pos.x, heat.z - core.pos.z) < 8, 'the room is warm where it is');
    return room;
  };
  const room = isTheRooms(2);
  assert.equal(state.player.tether.active && state.player.tether.attachmentId, line);
  assert.equal(room.props.heat[0].radius, 220, 'as far out as in round one');
  assert.equal(cryoZoneAt(room, { x: core.pos.x + 30, z: core.pos.z }, true), 'insulated');
  // Thrown as the round ends it flies on, and is still the only one.
  h.fire();
  assert.equal(state.player.tether.active, false);
  h.bus.emit('run:waveCleared', { wave: 2 });
  h.step(2);
  assert.deepEqual([core.alive, core.data.roomOwner], [true, undefined]);
  h.plan(3, CRYO_ARENA_ID);
  isTheRooms(3);
  h.rope(core);
  // Thrown out of sight, it is replaced at its dock by one that F takes.
  h.fire();
  h.bus.emit('run:waveCleared', { wave: 3 });
  core.pos.x = player.pos.x + 1000;
  h.plan(4, CRYO_ARENA_ID);
  const [fresh, ...more] = cores();
  assert.deepEqual([core.alive, more.length], [false, 0]);
  h.rope(fresh);
  h.step(5);
  assert.equal(arena.cryoRoomForWave(4).props.heat[0].radius, 220);
});

test('the Rope lets go at a new round only of what would hold the pilot still, or is in the room he left', async t => {
  const h = await boot(t), { state, player, heard, plan } = h;
  const light = HAUL.roundMassRatio * player.mass - 1;
  for (const [name, mass, options, stays] of [['a rock he can just swing', light, {}, true],
    ['one five times his weight', 5 * player.mass, {}, false], ['a fixed one', 30, { dynamic: false }, false]]) {
    const rock = h.rock(110, 40, mass, options);
    h.step();
    h.rope(rock);
    assert.equal(plan(2, 'helios_core'), stays, name);
    if (stays) h.fire();
    assert.equal(state.player.tether.active, false);
    rock.alive = false;
    h.step(30);
  }
  const core = h.rock(110, 40, 30);
  h.step();
  h.rope(core);
  h.gather(core, 1);
  assert.equal(plan(2, CRYO_ARENA_ID), false, 'the old room is behind him');
  assert.deepEqual([heard['haul:dropped'].map(p => p.count), heard['haul:burst'], heard['haul:launched']], [[1], [], []]);
});

test('what a dead ship left behind goes with its round, but not off the Rope', async t => {
  const h = await boot(t), { state, player } = h;
  for (const x of [110, -140]) h.bus.emit('swarm:broodRemains', { wave: 1, familyId: 'swarm_sprat', kind: 'splash', mass: 10, radius: 6,
    pos: { x: player.pos.x + x, z: player.pos.z + 40 }, vel: { x: 0, z: 0 } });
  const [held, loose] = state.entityList.filter(e => e.alive !== false && e.data?.payloadType === 'brood_remains');
  h.step();
  h.rope(held);
  assert.equal(h.plan(2, 'helios_core'), true);
  assert.deepEqual([held.alive, loose.alive, state.player.tether.targetId], [true, false, held.id]);
});

test('the crane\'s billet goes with its round, on the Rope or not', async t => {
  const h = await boot(t, { startWave: 11 }), { state, player } = h;
  const billets = () => state.entityList.filter(e => e.alive !== false && e.data?.propRole === 'billet');
  let billet = null;
  // Bring one to the pilot. A billet the crane lands on the Brood is spent there, so take the next it drops.
  const far = () => Math.hypot(player.pos.x - billet.pos.x, player.pos.z - billet.pos.z);
  for (let i = 0; i < 4000; i++) {
    if (!billet?.alive) billet = billets().find(e => !e.data.craneHeld);
    if (billet) {
      if (far() <= 150) break;
      h.push(billet, 150 * (player.pos.x - billet.pos.x) / far(), 150 * (player.pos.z - billet.pos.z) / far());
    }
    h.step();
  }
  assert.ok(billet?.alive, 'the crane has dropped one');
  t.diagnostic(`a billet of ${billet.mass} beside a pilot of ${player.mass}, ${far().toFixed(0)} WU away`);
  h.rope(billet);
  h.bus.emit('run:waveCleared', { wave: 11 });
  h.step(2);
  assert.deepEqual([billet.alive, billets().length, state.player.tether.active], [false, 0, false]);
});

test('round one stands with every shop jaw live and the spilled crate on the floor', async t => {
  const h = await boot(t);
  const { toyIds } = h.runtime.getSystem('survivalArena').diagnostics();
  assert.equal(FOUNDRY_SHOP_PRESS_IDS.length, 20);
  // A jaw the room does not carry still clamps on screen and crushes nothing.
  assert.deepEqual(toyIds.filter(id => id.startsWith('foundry_shop_press_ram_')).sort(),
    FOUNDRY_SHOP_PRESS_IDS.map(id => 'foundry_shop_press_ram_' + id).sort());
  assert.ok(h.crate, 'the crate the first lesson ropes');
});

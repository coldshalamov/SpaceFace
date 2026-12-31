// Every card rank and every pair that promises a thing you can see: hold the cards in a real Swarm
// round, do the thing a pilot does, and look at what happened to a hull and to a mite.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createBus } from '../src/core/eventBus.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { HAUL } from '../src/data/haul.js';
import { swarmStartAtRound } from '../src/data/swarmLadder.js';
import { crucibleSetupFor, requestCrucibleRun, CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID } from '../src/ui/crucibleLaunch.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { queuePhysicsImpulse, resolvePhysicsBodySpec } from '../src/core/physicsAuthority.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { stampPlayerThrow } from '../src/systems/collisionConsequences.js';
import { combatantRuntimeForEntity } from '../src/combat/runtime.js';
import { SWARM_PAIRS, swarmRankCardIds, swarmRankCapFor, SWARM_RANK_STEPS } from '../src/data/swarmRanks.js';
import { withBankStone } from '../src/core/surfaceContact.js';
import { plateTakesIt } from '../src/combat/ramBlade.js';
import { CARD_TRICKS } from '../src/systems/swarmCardTricks.js';
import { runPilotCardPool } from '../src/data/pilotTree.js';
import { pilotPowerCooldownScale } from '../src/systems/powerVerbs.js';
import { broodRows } from './helpers/broodRows.mjs';

const SHOT = 'gunner_plus_shot', BOUNCE = 'gunner_bounce', PIERCE = 'gunner_pierce', FLAME = 'gunner_flame',
  KNOCK = 'bruiser_knockback', PLATING = 'juggernaut_plating', SHIELD = 'juggernaut_shield', RAPID = 'gunner_rapid_fire',
  MIND = 'conjurer_strong_mind', REEL = 'rigger_long_reel_rank', WIRE = 'rigger_cheese_wire',
  PULL = 'conjurer_pull_rank', SHOVE = 'conjurer_shove_rank', CHAIN = 'chain_reactor';

let h, state, bus, brood, helpers, seat, words = [];
const pilot = () => state.entities.get(state.playerId);
const pack = () => brood.census().body;
const cursor = (p) => ({ kind: 'domEvent', d: { type: 'cursorProjection', x: p.x, z: p.z } });
const mouse = (type, button = 0) => ({ kind: 'domEvent', d: { type, button } });
const key = (type, code) => ({ kind: 'domEvent', d: type === 'keydown' ? flightKeyDownDescriptor(state, { code }, () => null) : flightKeyUpDescriptor({ code }) });
const massOf = (body) => resolvePhysicsBodySpec(body).mass;
const push = (body, x, z) => queuePhysicsImpulse(body, { x: x * massOf(body), y: 0, z: z * massOf(body) }, { tick: state.tick, kind: 'test' });
const life = (e) => (e.alive === false ? 0 : (e.hull || 0) + (e.armorHp || 0) + (e.shield || 0));
const speed = (e) => Math.hypot(e.vel.x, e.vel.z);
const burning = (e) => !!combatantRuntimeForEntity(state, e)?.statuses?.status_burning;

function place(entity, x, z) {
  helpers.combatPhysics?.resetBody?.(entity.id);
  entity.pos.x = x; entity.pos.z = z;
  entity.prevPos?.copy?.(entity.pos);
  if (entity.vel) { entity.vel.x = 0; entity.vel.z = 0; }
}

/** The round goes on sending ships: everything but these leaves. */
function emptyRoom(...keep) {
  for (const e of [...state.entityList]) {
    if (e.id !== state.playerId && !keep.includes(e) && ['ship', 'drone', 'projectile', 'payload', 'wreck'].includes(e.type)) e.alive = false;
  }
  const body = pack();
  for (let i = 0; i < body.alive.length; i++) if (body.alive[i]) { body.px[i] = seat.x + 4000 + i * 40; body.pz[i] = seat.z + 4000; body.vx[i] = body.vz[i] = 0; }
}

/** An empty room, the pilot at his seat with these cards in hand. */
async function scene(...cards) {
  const p = pilot();
  emptyRoom();
  await h.send(0, mouse('mouseup'), mouse('mouseup', 2));
  state.run.pilot.nodes = cards;
  p.flags.invuln = true; p.hull = p.hullMax;
  place(p, seat.x, seat.z);
  await h.send(2);
  await h.send(CARD_TRICKS.wordGapTicks);  // the last name has left the wall
  place(p, seat.x, seat.z);
  await h.send(1);
  words = [];
}

function hull(dx, dz = 0, hp = 4000, shipId = 'ship_wasp') {
  const e = helpers.spawnEntity(makeShipEntitySpec(shipId, { team: 1, hostile: true, pos: { x: seat.x + dx, z: seat.z + dz } }));
  e.hull = e.hullMax = hp; e.shield = e.shieldMax = 0; e.armorHp = 0;
  if (e.data.ai) e.data.ai = null;
  e.data.encounter = 'test';   // an enemy that sits still
  return e;
}

function mite(dx, dz = 0, hp = 4000, skip = -1) {
  const body = pack();
  const slot = body.alive.findIndex((v, i) => v === 1 && i > skip);
  assert.ok(slot >= 0, 'the round still has mites');
  const plain = body.liveFamilyId.indexOf('mite');
  if (plain >= 0) body.family[slot] = plain;
  body.affix[slot] = 0; body.shielded[slot] = 0; body.hp[slot] = hp;
  body.px[slot] = seat.x + dx; body.pz[slot] = seat.z + dz; body.vx[slot] = body.vz[slot] = 0;
  return { slot, hp: () => (body.alive[slot] === 1 ? body.hp[slot] : 0),
    hold: () => { body.px[slot] = seat.x + dx; body.pz[slot] = seat.z + dz; body.vx[slot] = body.vz[slot] = 0; } };
}

/** The pilot kills the one mite that sits at dx. */
const popMite = (dx) => helpers.pack.strike({ pos: { x: seat.x + dx, z: seat.z }, radius: 14, damage: 1e6, cause: 'explosive', ownerId: state.playerId });

async function until(limit, done, each) {
  for (let i = 0; i < limit; i++) { if (done()) return i; await h.send(1, ...(each?.(i) || [])); }
  return done() ? limit : -1;
}
const fireAt = (point, ticks, done = () => false, each) => until(ticks, done, (i) => {
  each?.(i);
  return i === 0 ? [cursor(point), mouse('mousedown')] : [cursor(point)];
});
/** The best speed away from the pilot a body reaches in the next second. */
async function fastest(body) {
  let best = 0;
  await until(60, () => false, () => { best = Math.max(best, body.vel.x); return []; });
  return best;
}
const said = (id) => words.some((row) => row.id === id);
const PIN = 'conjurer_pin_rank', BOMB = 'conjurer_bomb_rank', LASSO = 'rigger_lasso';

before(async () => {
  const boot = createBus();
  let opts = null;
  boot.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET, seed: 73311, startWave: swarmStartAtRound('6').startWave });
  assert.ok(setup?.ok && requestCrucibleRun(boot, setup, SWARM_RULESET));
  h = await bootSimHost({ seed: 73311, boot: { kind: 'swarm', opts, beforeCommands: [] } });
  state = h.state;
  helpers = h.runtime.getHelpers();
  await h.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  await h.enterFlight({ steps: 1 });
  for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await h.send(1); }
  await h.send(0, key('keydown', 'KeyW'));
  brood = broodRows(h.runtime);
  for (let i = 0; i < 400 && !(state.run.phase === 'active' && brood.census().alive > 6); i++) await h.send(4);
  await h.send(1, key('keyup', 'KeyW'), { kind: 'domEvent', d: { type: 'mousemove', x: 900, y: 500, clientX: 900, clientY: 500 } });
  assert.equal(state.run.phase, 'active');
  h.registry.get('survivalRun')._onWaveCleared = () => {};
  seat = { x: pilot().pos.x, z: pilot().pos.z };
  // The round waits for a hand on the ship before anything hurts the pilot.
  await h.send(2, cursor({ x: seat.x + 300, z: seat.z }), mouse('mousedown'));
  await h.send(2, mouse('mouseup'));
  bus = h.registry.get('survivalArena').bus;
  bus.on('run:comboSeen', (p) => words.push(p));
});
after(() => h?.dispose());

test('the hand: every rank has one short line, and every pair is two different cards', () => {
  for (const id of swarmRankCardIds()) {
    assert.equal(SWARM_RANK_STEPS[id].length, swarmRankCapFor(id), id);
    for (const line of SWARM_RANK_STEPS[id]) assert.ok(line.length <= 58 && line.endsWith('.'), line);
  }
  const ids = new Set(swarmRankCardIds());
  for (const row of SWARM_PAIRS) assert.ok(row.needs.length === 2 && row.needs[0] !== row.needs[1] && row.needs.every((id) => ids.has(id)), row.id);
});

test('Shield 3: the shield breaking blows the room back, hull and mite, and only once until it refills', async () => {
  await scene(SHIELD, SHIELD, SHIELD);
  const p = pilot();
  const near = hull(70), bug = mite(0, 70, 5);
  p.shield = p.shieldMax;
  await h.send(1);
  p.flags.invuln = false;
  const breakIt = () => { for (let i = 0; i < 200 && p.shield > 0; i++) helpers.routeCombatDamage({ attackerId: near.id, targetId: p.id,
    packet: { channels: { kinetic: 40 }, hit: { pos: p.pos } }, origin: { kind: 'weapon', id: 'test' } }); };
  breakIt();
  assert.ok(p.shield <= 0, `shield ${p.shield}`);
  await h.send(3);
  assert.ok(near.vel.x > 40, `the hull is thrown clear (${near.vel.x})`);
  assert.ok(near.hull < 4000, 'and hurt');
  assert.equal(bug.hp(), 0, 'the mite is gone');
  let again = 0;
  const off = bus.on('charge:detonated', (row) => { if (row.trigger === 'shield_break') again++; });
  p.shield = 2; breakIt(); await h.send(3);
  assert.equal(again, 0, 'a shield that never filled cannot go off again');
  off?.();
});

test('Shield 2: a kill puts shield back, from a ship and from a mite', async () => {
  await scene(SHIELD, SHIELD);
  const p = pilot();
  const prey = hull(70, 0, 10);
  p.shield = 0;
  helpers.routeCombatDamage({ attackerId: p.id, targetId: prey.id, packet: { channels: { kinetic: 9999 }, hit: { pos: prey.pos } }, origin: { kind: 'weapon', id: 'test' } });
  await h.send(2);
  assert.equal(prey.alive, false);
  assert.ok(p.shield >= CARD_TRICKS.shieldPerKill, `shield ${p.shield}`);
  p.shield = 0;
  mite(60, 0, 1);
  popMite(60);
  await h.send(2); // the table tells its dead at the next step
  assert.ok(p.shield >= CARD_TRICKS.shieldPerMite, `shield ${p.shield}`);
});

test('Plating 3: boosting through a ship throws it, keeps your speed and costs you nothing', async () => {
  const ram = async (...cards) => {
    await scene(...cards);
    const p = pilot(), x = Math.cos(p.rot), z = Math.sin(p.rot);
    const prey = hull(x * 70, z * 70);
    p.flags.invuln = false;
    const whole = p.hull + p.shield;
    push(p, x * 150, z * 150);
    await h.send(0, key('keydown', 'KeyW'), key('keydown', 'ShiftLeft'));
    let thrown = 0, slowest = Infinity;
    for (let i = 0; i < 40; i++) {
      await h.send(1);
      thrown = Math.max(thrown, speed(prey));
      if (thrown > 20) slowest = Math.min(slowest, p.vel.x * x + p.vel.z * z);
    }
    await h.send(1, key('keyup', 'KeyW'), key('keyup', 'ShiftLeft'));
    p.flags.invuln = true;
    return { thrown, slowest, cost: whole - p.hull - p.shield };
  };
  const plain = await ram(PLATING, PLATING), bladed = await ram(PLATING, PLATING, PLATING);
  const read = JSON.stringify({ plain, bladed });
  assert.ok(bladed.thrown > 150 && bladed.thrown > plain.thrown, read);
  assert.ok(bladed.slowest > 150, read);
  assert.ok(bladed.cost <= 0, read);
});

test('Plating 3: a wall costs a boosting pilot nothing, and a coasting one the usual', async () => {
  const slam = async (boosting, ...cards) => {
    await scene(...cards);
    const p = pilot(), arena = h.registry.get('survivalArena');
    p.flags.invuln = false;
    p.flags.boosting = boosting;
    p.data.arenaSlamAt = undefined;
    const whole = p.hull + p.shield;
    arena._applyPlayerSlam(state, state.run, p, 'wall', 320, { x: p.pos.x, z: p.pos.z }, { x: 1, z: 0 });
    const cost = whole - p.hull - p.shield;
    p.flags.boosting = false;
    p.flags.invuln = true;
    return cost;
  };
  assert.equal(await slam(true, PLATING, PLATING, PLATING), 0);
  assert.ok(await slam(false, PLATING, PLATING, PLATING) > 0, 'coasting');
  assert.ok(await slam(true, PLATING, PLATING) > 0, 'rank 2');
  await scene(PLATING, PLATING, PLATING);
  const p = pilot(), x = Math.cos(p.rot), z = Math.sin(p.rot);
  const bow = hull(x * 60, z * 60), stern = hull(-x * 60, -z * 60);
  p.flags.boosting = true;
  assert.equal(plateTakesIt(state, bow), true, 'the blade covers the bow');
  assert.equal(plateTakesIt(state, stern), false, 'and nothing else');
  p.flags.boosting = false;
});

test('Rapid Fire: a kill opens the guns up, and a held trigger winds them up', async () => {
  await scene(RAPID, RAPID);
  state.run.telemetry.overclockUntil = 0;
  mite(60, 0, 1);
  popMite(60);
  await h.send(2);
  assert.ok(state.run.telemetry.overclockUntil > state.simTime, 'a mite is a kill too');
  await scene(RAPID, RAPID, RAPID);
  let shots = 0;
  const off = bus.on('combat:fire', (row) => { if (row.ownerId === state.playerId) shots++; });
  await fireAt({ x: seat.x + 400, z: seat.z }, 60);
  const first = shots; shots = 0;
  await fireAt({ x: seat.x + 400, z: seat.z }, 90);
  shots = 0;
  await fireAt({ x: seat.x + 400, z: seat.z }, 60);
  off?.();
  assert.ok(shots >= first * 1.3, `${first} shots in the first second, ${shots} in the fourth`);
});

for (const [name, cards, mark, floor] of [
  ['Knockback 3: a shoved ship knocks the next one flying', [KNOCK, KNOCK, KNOCK], 'kick', 80],
  ['STRIKE: a thrown ship sends the next one flying', [KNOCK, MIND], 'throw', 130],
]) test(name, async () => {
  const run = async (...hand) => {
    await scene(...hand);
    const cue = hull(50), next = hull(84);
    push(cue, 110, 0);
    if (mark === 'throw') stampPlayerThrow(state, cue);
    else recordImpulseProvenance(cue, { actorId: state.playerId, weaponId: null, tag: 'gun', appliedTick: state.tick,
      magnitude: 60, by: state.playerId, at: state.simTime, impulse: { x: 60, z: 0 }, kickHops: 0 });
    return fastest(next);
  };
  const plain = await run(), carded = await run(...cards);
  assert.ok(carded >= floor && carded > plain + 25, `${plain} -> ${carded}`);
  if (mark === 'throw') assert.ok(said('strike'));
});

test('Pin and Bomb appear immediately, Lasso after five Rope picks, all once', async () => {
  await scene();
  const offered = (...nodes) => runPilotCardPool(state, { ...state.run,
    pilot: { ...state.run.pilot, nodes, points: { rigger: nodes.filter(id => id.startsWith('rigger_')).length } },
  }).map(card => card.id);
  assert.ok(offered().includes(PIN) && offered().includes(BOMB) && !offered().includes(LASSO));
  const rope = [REEL, REEL, REEL, 'rigger_crane', WIRE];
  assert.ok(offered(...rope).includes(LASSO));
  assert.ok(!offered(...rope, PIN, BOMB, LASSO).some(id => [PIN, BOMB, LASSO].includes(id)));
});

test('Lasso sweeps ships inside a full orbit into the load, once per cooldown', async () => {
  await scene(LASSO);
  const trick = h.registry.get('survivalArena')._cardTricks;
  const p = pilot(), load = hull(140), inside = hull(45, 35), outside = hull(45, 175);
  await h.send(1); // The new bodies must be registered in physics before the swing.
  const old = state.player.tether;
  state.player.tether = { active: true, targetId: load.id, phase: 'loaded', restLength: 140 };
  try {
    for (let i = 0; i <= 32; ++i) {
      const a = Math.PI * i / 8;
      place(load, p.pos.x + 140 * Math.cos(a), p.pos.z + 140 * Math.sin(a));
      trick.update();
      if (i < 16) assert.ok(!said(LASSO));
    }
  } finally { state.player.tether = old; }
  assert.equal(words.filter(row => row.id === LASSO).length, 1);
  await h.send(2);
  const { validateRunState } = await import('../src/core/runState.js');
  assert.deepEqual(validateRunState(state.run).issues, []);
  assert.ok(inside.vel.x > 100 && inside.vel.z < -30, JSON.stringify(inside.vel));
  assert.ok(speed(outside) < 5 && speed(load) < 5);
});

test('Pin conducts a gun hit into the nearest three ships without recursing', async () => {
  await scene(PIN);
  assert.equal(pilotPowerCooldownScale(state, 'pin'), 0.75);
  assert.equal(pilotPowerCooldownScale(state, 'bomb'), 1);
  const anchor = hull(200), far = hull(200, 125);
  const nearby = [hull(235), hull(200, -55), hull(200, 78)];
  h.registry.get('massSeed')._beginStake(state, pilot(), anchor, state.simTime, state.player.massSeed ??= {});
  await until(90, () => state.massSeedStakes.list[0]?.started);
  const jumps = [];
  const off = bus.on('combat:damage', hit => {
    if (hit.origin?.kind === 'cardset_pin_arc') jumps.push([hit.attackerId, hit.targetId]);
  });
  helpers.routeCombatDamage({ attackerId: state.playerId, targetId: anchor.id,
    packet: { channels: { kinetic: 60 }, hit: { pos: anchor.pos } }, origin: { kind: 'weapon', id: 'test' } });
  assert.equal(jumps.length, 0);
  await h.send(3);
  off();
  assert.deepEqual(jumps, nearby.map(e => [state.playerId, e.id]));
  assert.ok(nearby.every(e => e.hull < 4000) && far.hull === 4000);
});

test('Bomb plants a delayed blast at each kill and stops after generation three', async () => {
  await scene(BOMB);
  assert.equal(pilotPowerCooldownScale(state, 'charge'), 0.75);
  assert.equal(pilotPowerCooldownScale(state, 'bomb'), 0.75);
  const charges = h.registry.get('impulseCharges');
  const victim = hull(270, 0, 1), pos = { ...victim.pos };
  let blasts = 0;
  const off = bus.on('charge:detonated', e => { if (e.trigger === 'daisy_chain') blasts++; });
  charges._detonateOne({ id: -77, pos: { x: pos.x - 5, z: pos.z } },
    { chargeId: 'charge_standard', ownerId: state.playerId }, state.playerId, state);
  await h.send(3);
  assert.ok(victim.hull === 0 || !victim.alive);
  for (let i = 1; i <= 2; i++) {
    const next = hull(270 + i * 10, 0, 1);
    await h.send(28);
    assert.equal(blasts, i - 1);
    await h.send(8);
    assert.equal(blasts, i);
    assert.ok(next.hull === 0 || !next.alive);
  }
  await h.send(40);
  off();
  assert.equal(blasts, 2);
});

test('FIRESTORM: a burning ship you send flying blows up where it lands', async () => {
  await scene(FLAME, KNOCK);
  const cue = hull(50), wall = hull(84), by = hull(94, 45), bug = mite(84, -50, 3);
  helpers.routeCombatDamage({ attackerId: state.playerId, targetId: cue.id,
    packet: { channels: { thermal: 1 }, statuses: [{ id: 'status_burning', stacks: 1 }], hit: { pos: cue.pos } }, origin: { kind: 'weapon', id: 'test' } });
  await h.send(2);
  assert.ok(burning(cue), 'it burns');
  push(cue, 120, 0); stampPlayerThrow(state, cue);
  await until(60, () => said('firestorm'), () => { bug.hold(); return []; });
  await h.send(3);
  assert.ok(said('firestorm'));
  assert.ok(burning(by) && by.hull < 4000, 'a ship beside the landing burns');
  assert.equal(bug.hp(), 0, 'and so does the pack');
  assert.ok(wall.alive);
});

test('BURN THROUGH: fire out of the back of what the shot hits', async () => {
  await scene(FLAME, PIERCE);
  const front = hull(80), behind = hull(150, 22), bug = mite(150, -22, 400);
  await fireAt(front.pos, 120, () => burning(behind) && bug.hp() < 400, () => { bug.hold(); place(front, seat.x + 80, seat.z); });
  assert.ok(burning(behind), 'the ship off to one side behind it catches');
  assert.ok(bug.hp() < 400, 'so does the mite');
  assert.ok(said('burn_through'));
});

test('Pierce 3: the spent round bursts', async () => {
  let bursts = 0;
  const off = bus.on('charge:detonated', (row) => { if (row.trigger === 'pierce_spent') bursts++; });
  const beside = async (...cards) => {
    await scene(...cards);
    bursts = 0;
    const row = [...cards, 'last'].map((_, i) => hull(70 + i * 40)), side = hull(70 + cards.length * 40, 38);
    await fireAt({ x: seat.x + 300, z: seat.z }, 90, () => bursts > 0 && side.hull < 4000,
      () => row.forEach((e, i) => place(e, seat.x + 70 + i * 40, seat.z)));
    return 4000 - side.hull;
  };
  await beside(PIERCE, PIERCE);
  assert.equal(bursts, 0);
  const hurt = await beside(PIERCE, PIERCE, PIERCE);
  off?.();
  assert.ok(bursts > 0 && hurt > 0, `${bursts} bursts, ${hurt} damage beside`);
});

test('Gold Thread sends the killing bolt through the next ship and stops on a survivor', async () => {
  await scene('gunner_gold_thread');
  const first = hull(85, 0, 1), next = hull(140), behind = hull(195);
  const kills = new Set();
  let gold = false;
  const off = bus.on('projectile:hit', hit => {
    if (hit.ownerId !== state.playerId) return;
    if (hit.targetId === first.id) kills.add(hit.projectileId);
    if (hit.targetId === next.id && kills.has(hit.projectileId)) {
      gold = state.entities.get(hit.projectileId)?.data?.goldThread === true;
    }
  });
  await fireAt(next.pos, 100, () => gold);
  await h.send(12, mouse('mouseup'));
  off();
  assert.ok(gold && next.hull < 4000, 'the bolt that killed the first ship hits the second in gold');
  assert.equal(behind.hull, 4000);
});

test('LANCE WALL: two lanes of one volley land a third impact and tumble the target', async () => {
  await scene(SHOT, SHOT, PIERCE);
  const broadside = hull(165, 0, 4000, 'ship_leviathan');
  let bonus = 0;
  const off = bus.on('combat:damage', hit => {
    if (hit.origin?.kind === 'pair_lance_wall' && hit.targetId === broadside.id && hit.attackerId === state.playerId) {
      bonus += hit.applied;
    }
  });
  await fireAt(broadside.pos, 100, () => bonus > 0);
  await h.send(2, mouse('mouseup'));
  off();
  assert.ok(bonus > 0 && said('lance_wall'));
  assert.ok(combatantRuntimeForEntity(state, broadside)?.statuses?.status_tumbling);
});

test('PINBALL: a shot returns along its path through the first ship', async () => {
  await scene(BOUNCE, PIERCE);
  const one = hull(70), two = hull(110);
  let returned = false;
  const off = bus.on('projectile:hit', hit => {
    if (hit.targetId === one.id && hit.ownerId === state.playerId && hit.projectileVelocity.x < 0) returned = true;
  });
  await fireAt(two.pos, 120, () => returned, () => { place(one, seat.x + 70, seat.z); place(two, seat.x + 110, seat.z); });
  off();
  assert.ok(said('pinball') && returned);
});

test('RICOCHET: a bounce makes two', async () => {
  await scene(SHOT, BOUNCE);
  let twins = 0;
  const off = bus.on('entity:spawned', (row) => { const e = state.entities.get(row.id); if (e?.type === 'projectile' && e.data?.splitOnce) twins++; });
  const rock = helpers.spawnEntity({ type: 'asteroid', pos: { x: seat.x + 90, z: seat.z }, vel: { x: 0, z: 0 }, radius: 24, mass: 4000, collides: true, data: withBankStone({}) });
  await fireAt({ x: seat.x + 90, z: seat.z + 6 }, 120, () => said('ricochet') && twins > 0);
  await h.send(1);
  off?.();
  rock.alive = false;
  assert.ok(said('ricochet'));
  assert.ok(twins > 0, 'the second bolt is really in the air');
});

test('Chain Reactor: a mite\'s death sets off the next, and one mite does not clear the room', async () => {
  await scene(CHAIN);
  const near = hull(160);
  const bugs = [];
  for (let i = 0, skip = -1; i < 4; i++) { const b = mite(60 + i * 5, 200 + i * 60, 5, skip); skip = b.slot; bugs.push(b); }
  const first = mite(60, 0, 1, bugs.at(-1).slot);
  assert.ok(first);
  popMite(60);
  await h.send(3);
  assert.ok(near.hull < 4000, 'the nearest ship is hit');
  assert.ok(bugs.filter((b) => b.hp() > 0).length >= 3, 'the blast does not feed itself');
});

/** Rope a hull at dx the way a pilot does, and wait for the latch. */
async function rope(body) {
  const point = () => ({ x: body.pos.x, z: body.pos.z, active: true, screenX: 750, screenY: 320 });
  const at = () => ({ kind: 'domEvent', d: { type: 'cursorProjection', ...point(), tetherPointer: point() } });
  await h.send(1, at());
  await h.send(1, at(), { kind: 'domEvent', d: flightKeyDownDescriptor(state, { code: 'KeyF' }, point) });
  await until(90, () => state.player.tether?.active && state.player.tether.targetId === body.id, () => [at()]);
  await h.send(1, { kind: 'domEvent', d: flightKeyUpDescriptor({ code: 'KeyF' }) });
  assert.equal(state.player.tether?.targetId, body.id, 'roped');
}

test('Long Reel 3: a light ship comes in flying the moment it is roped and stops at swinging length', async () => {
  const catchShip = async (...cards) => {
    await scene(...cards);
    const prey = hull(150), p = pilot();
    await rope(prey);
    // Compare the first tug before the ordinary motor has time to wind up.
    const first = -prey.vel.x;
    const net = massOf(prey) * prey.vel.x + massOf(p) * p.vel.x;
    assert.ok(Math.abs(net) < 1 + 0.02 * massOf(prey) * Math.abs(first), `two ends of one tug: ${net}`);
    const gap = () => Math.hypot(prey.pos.x - p.pos.x, prey.pos.z - p.pos.z);
    let nearest = Infinity;
    await until(72, () => false, () => {
      assert.equal(state.player.tether.targetId, prey.id);
      nearest = Math.min(nearest, gap());
      return [];
    });
    assert.ok(nearest > HAUL.swingLength - 5 && Math.abs(gap() - HAUL.swingLength) < 3, `${nearest} to ${gap()}`);
    assert.ok(Math.hypot(prey.vel.x - p.vel.x, prey.vel.z - p.vel.z) < 5, 'the load hangs beside the ship');
    return first;
  };
  const plain = await catchShip(REEL, REEL), yanked = await catchShip(REEL, REEL, REEL);
  assert.ok(yanked > 90 && yanked > plain + 50, `${plain} -> ${yanked}`);
});

test('Long Reel 3: a close catch stays clear and the brake only takes back the card’s tug', async () => {
  const catchAt = async distance => {
    await scene(REEL, REEL, REEL);
    const prey = hull(distance);
    await rope(prey);
    return prey;
  };
  const gap = prey => prey.pos.x - pilot().pos.x;
  const close = await catchAt(60);
  await h.send(18);
  assert.ok(gap(close) > 55, 'a close catch pays out without yanking the load into the pilot');

  const held = await catchAt(150);
  const before = state.player.tether.restLength;
  await h.send(6, key('keydown', 'BracketLeft'));
  const chosen = state.player.tether.restLength;
  assert.ok(chosen < before && chosen > HAUL.swingLength + 20, `reeled to ${chosen}`);
  await h.send(60, key('keyup', 'BracketLeft'));
  assert.equal(state.player.tether.targetId, held.id);
  assert.equal(state.player.tether.restLength, chosen, 'the manual reel keeps the chosen length');
  assert.ok(Math.abs(gap(held) - HAUL.swingLength) < 4, 'the card stops pulling even on a slack line');

  const ahead = await catchAt(150);
  push(pilot(), 70, 0);
  await h.send(40);
  assert.equal(state.player.tether.targetId, ahead.id);
  assert.ok(gap(ahead) < HAUL.swingLength - 5 && pilot().vel.x - ahead.vel.x > 35,
    'the pilot can still fly into the load under their own power');
});

test('Cheese Wire cuts on a sweep; FUSE burns on a touch', async () => {
  for (const cards of [[WIRE], [REEL, FLAME]]) {
    await scene(...cards);
    const load = hull(150);
    await rope(load);
    const crossed = hull(75, 40), bug = mite(60, 0, 300);
    crossed.hull = 4000;
    await until(90, () => (cards[0] === WIRE ? crossed.hull < 4000 : burning(crossed)) && bug.hp() < 300, () => {
      bug.hold();
      if (speed(crossed) < 70) push(crossed, 0, -40);
      if (crossed.pos.z < seat.z - 40) place(crossed, seat.x + 75, seat.z + 40);
      return [];
    });
    assert.ok(cards[0] === WIRE ? crossed.hull < 4000 : burning(crossed), `${cards}: hull`);
    if (cards[0] !== WIRE) { assert.ok(bug.hp() < 300, 'mite'); assert.ok(said('fuse')); }
    if (state.player.tether?.active) await h.send(2, key('keydown', 'BracketRight'), key('keyup', 'BracketRight'));
  }
});

test('BATTERING RAM: ramming with the shield up spends it in one blast', async () => {
  await scene(PLATING, SHIELD);
  const p = pilot();
  p.shield = p.shieldMax;
  const prey = hull(60), beside = hull(80, 50), bug = mite(80, -50, 3);
  push(p, 150, 0);
  await until(60, () => said('battering_ram'), () => { bug.hold(); return []; });
  await h.send(2);
  assert.ok(said('battering_ram'));
  assert.ok(p.shield < p.shieldMax * 0.2, `spent (${p.shield})`);
  assert.ok(speed(beside) > 25 && beside.hull < 4000, 'a ship beside the ram is thrown');
  assert.equal(bug.hp(), 0);
  assert.ok(prey);
});

function enemyShot(from, dx, dz) {
  const e = helpers.spawnEntity({ type: 'projectile', pos: { x: seat.x + dx, z: seat.z + dz }, vel: { x: -120, z: 0 }, rot: Math.PI,
    radius: 0.7, mass: 0.1, team: 1, ownerId: from.id, ttl: 6, collides: true,
    data: { kind: 'bolt', weaponId: 'wpn_pulse_laser_s', damage: 5, damageType: 'kinetic',
      damagePacket: { channels: { kinetic: 5 }, statuses: [] }, attackSource: { id: from.id, team: 1 }, maxDistance: 900,
      spawnPos: { x: seat.x + dx, z: seat.z + dz }, flightDistance: 900 } });
  return e;
}
const field = (kind, dx) => {
  const emitter = helpers.spawnEntity({ type: 'prop', pos: { x: seat.x + dx, z: seat.z + 300 }, radius: 1, mass: 1, ownerId: state.playerId, team: 0, data: {} });
  bus.emit('fields:deployed', { fieldId: `t${state.tick}`, kind, sourceId: emitter.id, center: { x: seat.x + dx, z: seat.z }, radius: 120, expireAt: state.simTime + 1.5 });
};

test('Pull swallows enemy shots; Shove bats them back; SPIT BACK keeps them and fires them', async () => {
  await scene(PULL);
  let gun = hull(400);
  let shot = enemyShot(gun, 160, 60);
  field('well', 100);
  await until(120, () => shot.alive === false);
  assert.equal(shot.alive, false, 'eaten');

  await scene(SHOVE);
  gun = hull(300);
  shot = enemyShot(gun, 120, 0);
  await h.send(1);
  field('repulsor', 60);
  await h.send(3);
  assert.equal(shot.ownerId, state.playerId);
  assert.ok(shot.vel.x > 200, `going home (${shot.vel.x})`);
  await until(90, () => gun.hull < 4000);
  assert.ok(gun.hull < 4000, 'and it lands on the ship that fired it');

  await scene(PULL, SHOVE);
  gun = hull(330);
  const shots = [0, 1, 2, 3].map((i) => enemyShot(gun, 150 + i * 12, 20 - i * 12));
  field('well', 100);
  const tricks = h.registry.get('survivalArena')._cardTricks;
  await until(150, () => tricks.inspect().held === 4);
  assert.equal(tricks.inspect().held, 4, 'kept, not eaten');
  await h.send(40);
  assert.ok(shots.every((s) => s.alive && Math.hypot(s.pos.x - seat.x - 100, s.pos.z - seat.z) < 70), 'still circling');
  emptyRoom(gun, ...shots);
  place(gun, seat.x + 230, seat.z);   // short of whatever the crane is carrying across the hall
  await h.send(1, cursor(gun.pos));
  field('repulsor', 60);
  await h.send(2);
  assert.ok(shots.every((s) => s.vel.x > 200), 'off to the pointer');
  assert.ok(said('spit_back'));
  await until(60, () => gun.hull < 4000);
  assert.ok(gun.hull < 4000, 'and they land');
});

test('Pull swallows mite spit and Shove sends it back to where it was spat from', async () => {
  const spat = async (...cards) => {
    await scene(...cards);
    const body = pack(), lobs = brood.census().lobLanes;
    const spitter = mite(170), kind = body.liveFamilyId.indexOf('spitter');
    assert.ok(kind >= 0, 'this round has spitters');
    body.family[spitter.slot] = kind; body.phase[spitter.slot] = 0; body.timer[spitter.slot] = 0;
    const up = await until(400, () => lobs.alive.some((v, i) => v === 1 && lobs.t[i] > 0.25), () => { spitter.hold(); return []; });
    assert.ok(up >= 0, 'it spits');
    return { spitter, lobs };
  };
  let { lobs } = await spat(PULL);
  field('well', 60);
  await h.send(2);
  const slot = lobs.alive.indexOf(1);
  assert.ok(Math.hypot(lobs.tx[slot] - seat.x - 60, lobs.tz[slot] - seat.z) < 1, 'it falls into the Pull');
  await until(120, () => !lobs.alive.some((v) => v === 1));
  assert.ok(!lobs.alive.some((v) => v === 1), 'and is gone');

  const back = await spat(SHOVE);
  pack().hp[back.spitter.slot] = 10; // a spitter's own hull, not the test's thick one
  field('repulsor', 60);
  back.spitter.hold();
  await until(120, () => back.spitter.hp() === 0, () => { back.spitter.hold(); return []; });
  assert.equal(back.spitter.hp(), 0, 'the spitter eats its own');
});

test('Rapid Fire burns a beam hotter, and a held trigger hotter still', async () => {
  const heat = async (...cards) => {
    await scene(...cards);
    const p = pilot(), guns = p.data.weapons, was = guns.slice();
    guns.length = 0;
    guns.push({ ...was[0], defId: 'wpn_beam_laser_m', dmg: 60, range: 400, continuous: true, slotIndex: 0 });
    let first = 0, last = 0;
    await fireAt({ x: seat.x + 200, z: seat.z }, 90, () => false, () => {
      const beam = state.combat.beams.find((row) => row.ownerId === p.id);
      if (beam) { first ||= beam.dpsThisTick; last = beam.dpsThisTick; }
    });
    guns.length = 0; guns.push(...was);
    return { first, last };
  };
  const plain = await heat(), one = await heat(RAPID), three = await heat(RAPID, RAPID, RAPID);
  const read = JSON.stringify({ plain, one, three });
  assert.ok(plain.first > 0 && one.first > plain.first * 1.1, read);
  assert.ok(three.last > three.first * 1.3, read);
});

test('a load mid-round leaves nothing hanging, and the cards still work after it', async () => {
  await scene(PULL, SHOVE, SHIELD, SHIELD, SHIELD);
  const gun = hull(330);
  enemyShot(gun, 130, 0);
  field('well', 100);
  const tricks = h.registry.get('survivalArena')._cardTricks;
  await until(150, () => tricks.inspect().held === 1);
  const run = state.run;
  bus.emit('save:restoring', {});
  state.run = run;
  assert.deepEqual(tricks.inspect(), { queued: 0, held: 0, pull: false, shieldArmed: null });
  const p = pilot(), near = hull(70);
  p.shield = p.shieldMax;
  await h.send(1);
  bus.emit('shieldDown', { combatantId: p.id, pos: p.pos });
  await h.send(3);
  assert.ok(near.vel.x > 40, 'Shield 3 goes off in the loaded run');
});

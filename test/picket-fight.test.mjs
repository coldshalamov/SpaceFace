import assert from 'node:assert/strict';
import test from 'node:test';
import * as L from '../src/core/battle/battleLayout.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SWARM_SHOVE_CARD_ID } from '../src/data/swarmRanks.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { applyFlightKeyEvent } from '../src/systems/input.js';
import { countermeasures } from '../src/systems/countermeasures.js';
import { fields } from '../src/systems/fields.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalRewards, swarmKillClass } from '../src/systems/survivalRewards.js';
import { createRoundLedger } from '../src/systems/swarmRoundLedger.js';
import { createSwarmCardTricks } from '../src/systems/swarmCardTricks.js';
import { materializeWaveBatch } from '../src/systems/waveMaterialization.js';
import { fight } from './helpers/swarmGunFight.mjs';

await preloadBattleCore();

async function room(t, { x = 120, z = 0, light = false, ranked = false } = {}) {
  let tricks;
  const cards = {
    name: 'tricks',
    init(ctx) { tricks = createSwarmCardTricks(ctx); tricks.init(); },
    update() { tricks.update(); },
    destroy() { tricks.destroy(); },
  };
  const h = await fight(t, { seed: 42, cards: 0, light, nodes: ranked ? [SWARM_SHOVE_CARD_ID] : [],
    systems: [spawnBudget, createTacticalAISystem(), aiPorts, cards, fields, countermeasures, survivalRewards] });
  const { sim, fire } = h;
  const { state, bus } = sim;
  state.run.wave = 12;
  state.run.arenaId = 'helios_core';
  fire(1, -500, 0); // An actual attack ends the opening protection.
  const receipt = materializeWaveBatch(sim, { seed: 42, wave: 12, swarm: true, ownerId: 'survival-wave:12',
    arenaId: state.run.arenaId, enemyId: 'picket', gateGroup: 'front', level: 4, count: 1,
    role: 'elite', positions: [{ x, z }] });
  assert.equal(receipt.admitted, 1);
  const rack = state.entities.get(receipt.spawnedIds[0]);
  rack.rot = Math.atan2(-z, -x);
  const launches = [], cues = [], damage = [], turns = [], stops = [], kills = [], awards = [], returns = [];
  const ledger = createRoundLedger({ wave: 12, arenaId: state.run.arenaId, budget: 1, turnOn: 'half' });
  bus.on('ai:telegraph', e => { if (e.entityId === rack.id) cues.push({ tick: state.tick, kind: e.kind }); });
  bus.on('combat:damage', e => damage.push({ tick: state.tick, source: e.attackerId, victim: e.targetId,
    hull: e.hullDamage, shield: e.shieldDamage }));
  bus.on('combat:fire', e => {
    if (e.ownerId !== rack.id) return;
    const p = state.entityIndex.projectiles.at(-1);
    const dx = p.pos.x - rack.pos.x, dz = p.pos.z - rack.pos.z;
    launches.push({ tick: state.tick, id: p.id, life: p.occupantGeneration, speed: Math.hypot(p.vel.x, p.vel.z),
      lane: Math.cos(rack.rot) * dz - Math.sin(rack.rot) * dx, distance: Math.hypot(p.pos.x, p.pos.z),
      kind: p.data.kind, damage: p.data.damage, splash: p.data.splashDmg, max: p.data.projSpeed, turn: p.data.turnRate });
  });
  bus.on('seeker:turned', e => turns.push({ ...e, tick: state.tick }));
  bus.on('seeker:intercepted', e => stops.push(e));
  bus.on('entity:killed', e => {
    if (rack.id !== e.id) return;
    kills.push(e.killerId);
    ledger.onKilled(e, rack, swarmKillClass(e, rack, state), state);
  });
  bus.on('run:awarded', e => { if (e.reason === 'kill') awards.push(e); });
  bus.on('swarm:returnToSender', e => { returns.push(e); ledger.onReturnToSender(e); });
  const incoming = () => {
    for (let i = 0; i < 420 && !launches.length; i++) sim.step();
    assert.equal(launches.length, 1);
    return state.entities.get(launches[0].id);
  };
  return { ...h, rack, launches, cues, damage, incoming, turns, stops, awards, kills, returns, facts: ledger.facts };
}

function press(sim, code, x, z) {
  const host = sim.registry.get('input');
  host.ingestLaneDomEvent({ type: 'cursorProjection', x, z, active: true });
  host.ingestLaneDomEvent(flightKeyDownDescriptor(sim.state, { code }, () => ({ x, z, active: true })));
  applyFlightKeyEvent(host, { code, pressed: false });
  sim.step();
}

for (const light of [false, true]) {
  test('the distant rack closes, warns, fires from each cell and earns a fresh lock, Big Swarm ' + light, async t => {
    const { sim, ship, rack, incoming, launches, cues, damage } = await room(t, { x: 360, light });
    const p = incoming();
    assert.equal(p.data.targetId, ship.id);
    assert.equal(p.data.rackLife, rack.occupantGeneration);
    assert.ok(launches[0].tick > 90, 'no shot from the far post');
    sim.runTicks(420);
    assert.equal(cues.length, 2);
    assert.equal(launches.length, 4);
    assert.ok(launches[2].tick - launches[0].tick >= 360);
    for (const [i, cue] of cues.entries()) {
      const first = launches[i * 2], second = launches[i * 2 + 1];
      assert.equal(cue.kind, 'weapon_charge');
      assert.ok(first.tick - cue.tick >= 36);
      assert.equal(second.tick - first.tick, 15);
      assert.ok(first.lane > 0 && second.lane < 0);
      for (const shot of [first, second]) {
        assert.ok(shot.distance <= 150 && shot.speed < 130);
        assert.deepEqual([shot.kind, shot.damage, shot.max, shot.turn], ['missile', 30, 240, 1.4]);
        assert.ok(!shot.splash);
      }
    }
    assert.ok(damage[0].tick - launches[0].tick >= 36, 'time to answer after ignition');
    assert.equal(damage.length, 4);
    assert.ok(damage.every(d => d.source === rack.id && d.victim === ship.id && d.shield > 0 && d.shield <= 30 && !d.hull));
  });

  test('one Shove turns both live missiles in sequence, Big Swarm ' + light, async t => {
    const { sim, ship, rack, incoming, launches, damage, turns, hits, returns } = await room(t, { light, ranked: light });
    const p = incoming();
    sim.runTicks(18);
    press(sim, 'Digit2', p.pos.x, p.pos.z);
    sim.runTicks(10);
    assert.equal(p.ownerId, ship.id);
    assert.equal(p.data.targetId, rack.id);
    assert.equal(p.data.lastThrowerId, ship.id);
    assert.ok(p.data.returned && p.data.fuelS > .3);
    sim.runTicks(50);
    assert.equal(launches.length, 2);
    assert.deepEqual(turns.map(e => [e.missileId, e.missileGeneration, e.verb]),
      launches.map(l => [l.id, l.life, 'shove']));
    assert.ok(turns[1].tick > turns[0].tick, 'each turn waits for the actual front');
    assert.deepEqual(hits.map(h => [h.id, h.damage]), [[rack.id, 30], [rack.id, 30]]);
    assert.ok(damage.every(d => d.source === ship.id && d.victim === rack.id));
    assert.equal(returns.length, 0, 'a nonlethal return pays nothing');
  });
}

for (const choice of ['miss', 'shoot', 'shoot and roll']) {
  test('starter pulse and an independent second answer, ' + choice, async t => {
    const { sim, ship, rack, fire, incoming, launches, damage, stops, hits } = await room(t);
    const p = incoming();
    sim.runTicks(9);
    fire(1, p.pos.x, p.pos.z + (choice === 'miss' ? 24 : 0));
    sim.runTicks(14);
    if (choice === 'shoot and roll') press(sim, 'Space', rack.pos.x, rack.pos.z);
    sim.runTicks(65);
    assert.equal(launches.length, 2);
    assert.deepEqual(stops.map(e => [e.missileId, e.missileGeneration]),
      choice === 'miss' ? [] : [[launches[0].id, launches[0].life]]);
    assert.equal(hits.length, 0, 'the spent pulse also cannot hit the launcher');
    assert.equal(damage.filter(d => d.victim === ship.id).length, choice === 'miss' ? 2 : choice === 'shoot' ? 1 : 0);
  });
}

for (const delay of [8, 29, 40]) {
  test('Space at launch plus ' + delay + ' ticks only saves what the roll reaches', async t => {
    const { sim, ship, incoming, launches, damage } = await room(t);
    const p = incoming();
    sim.runTicks(delay);
    press(sim, 'Space', p.pos.x, p.pos.z);
    sim.runTicks(10);
    if (delay < 40) assert.equal(p.data.targetId, null);
    sim.runTicks(76);
    assert.ok(ship.pos.z > 15);
    assert.equal(launches.length, delay === 8 ? 1 : 2);
    assert.equal(damage.filter(d => d.victim === ship.id).length, delay === 40 ? 1 : 0);
  });
}

test('intervening cover takes the first missile and invalidates the other cell', async t => {
  const { sim, ship, rack, incoming, launches, damage } = await room(t);
  const p = incoming();
  const rock = sim.spawn({ type: 'asteroid', pos: { x: p.pos.x * .55, z: p.pos.z * .55 },
    radius: 17, mass: 4000, hull: 400, collides: true, data: {} });
  const contacts = [];
  sim.bus.on('projectile:hit', hit => { if (hit.ownerId === rack.id) contacts.push(hit.targetId); });
  sim.runTicks(91);
  assert.equal(launches.length, 1);
  assert.deepEqual(contacts, [rock.id]);
  assert.ok(!damage.some(d => d.victim === ship.id));
});

test('a dead launcher leaves a physical return with no new lock', async t => {
  const { sim, rack, incoming, turns, damage, returns } = await room(t);
  const p = incoming();
  sim.runTicks(18);
  rack.alive = false;
  press(sim, 'Digit2', p.pos.x, p.pos.z);
  sim.runTicks(18);
  assert.equal(turns.length, 2);
  assert.ok(turns.every(e => e.targetId === null));
  assert.ok(p.alive && p.vel.x > 0);
  assert.equal(p.data.targetId, null);
  assert.equal(damage.length + returns.length, 0);
});

for (const returned of [true, false]) {
  test('one missile kill earns one award, reflected ' + returned, async t => {
    const { sim, rack, ship, incoming, returns, kills, awards, facts } = await room(t);
    if (returned) {
      const p = incoming();
      sim.runTicks(18);
      rack.hull = 5;
      press(sim, 'Digit2', p.pos.x, p.pos.z);
    } else {
      const def = WEAPONS.find(w => w.id === 'wpn_missile_rack_m');
      rack.hull = 5;
      sim.registry.get('weapons')._spawnProjectile(ship, { ...def, defId: def.id }, def, 0, rack, true, sim.state);
    }
    sim.runTicks(88);
    assert.deepEqual(kills, [ship.id]);
    assert.deepEqual(awards.map(e => [e.xp, e.roomPay, e.causePhrase]),
      [returned ? [15, 2.5, 'Returned missile'] : [6, 1, 'Missile Rack M']]);
    assert.deepEqual(returns.map(e => e.victimId), returned ? [rack.id] : []);
    assert.equal(facts.ordnanceKills, Number(returned));
    assert.equal(facts.roomKills, Number(returned));
    assert.equal(facts.killOrder[0].by, returned ? 'missile' : null);
  });
}

test('closing under thrust, the bare engine takes a real hull hit through the same armor', async t => {
  async function close(angle) {
    const { sim, ship, rack, fire, hits } = await room(t, { x: 60 });
    rack.rot = angle;
    applyFlightKeyEvent(sim.registry.get('input'), { code: 'KeyW', pressed: true });
    sim.runTicks(6);
    assert.ok(ship.vel.x > 10);
    const armor = rack.armorHp, hull = rack.hull;
    fire(1, rack.pos.x, rack.pos.z);
    sim.runTicks(13);
    assert.deepEqual(hits.map(h => [h.id, h.damage]), [[rack.id, 14]]);
    return { armor: armor - rack.armorHp, hull: hull - rack.hull };
  }
  const nose = await close(Math.PI), flank = await close(-Math.PI / 2), stern = await close(0);
  assert.equal(nose.hull + flank.hull, 0);
  assert.ok(Math.abs(flank.armor - nose.armor * 2) < 1e-6);
  assert.ok(stern.hull > 14 && stern.armor > flank.armor);
});

for (const path of ['live rack', 'lost rack', 'ordinary missile', 'shot ward']) {
  test('a Wasp crossing the flight path gets the actual first contact, ' + path, async t => {
    const { sim, rack, ship, hits, launches, turns, awards, returns, incoming } = await room(t, { light: true });
    const battle = sim.registry.get('battle');
    const dead = [];
    sim.bus.on('light:killed', e => {
      for (const row of e.rows) dead.push([row.key, row.cause, row.how, row.credited]);
    });
    const turned = path !== 'ordinary missile';
    let missile;
    if (turned) {
      missile = incoming();
      sim.runTicks(18);
      press(sim, 'Digit2', missile.pos.x, missile.pos.z);
      for (let i = 0; i < 20 && !turns.length; i++) sim.step();
      assert.ok(missile.alive && missile.data.returned);
      assert.equal(launches.length, 2);
    } else {
      const def = WEAPONS.find(w => w.id === 'wpn_missile_rack_m');
      sim.registry.get('weapons')._spawnProjectile(ship, { ...def, defId: def.id }, def, 0, rack, true, sim.state);
      missile = sim.state.entityIndex.projectiles.at(-1);
    }
    // The missile is already on its way. Let an unpromoted fighter enter
    // its lane while the original launcher is still farther downrange.
    const table = battle._ensureTable();
    table.follow(ship.pos.x, ship.pos.z);
    const { body, mark } = table.world;
    const x = missile.pos.x + (rack.pos.x - missile.pos.x) * .45;
    const z = missile.pos.z + (rack.pos.z - missile.pos.z) * .45;
    const slot = table.spawn(battle.kinds().indexOf('wasp_swarmer', true), L.ENEMY, x, z, 0, 0, -1, 0);
    table.tumble(slot, 5, 0);
    const key = 'light:' + slot + ':' + mark.GEN[slot], before = body.HULL[slot];
    if (path === 'lost rack') rack.alive = false;
    if (path === 'shot ward') mark.WARD[slot] |= 1 << L.C_SHOT;
    for (let i = 0; i < 24 && !hits.length; i++) sim.step();
    assert.equal(hits[0]?.id, key);
    if (path === 'shot ward') {
      assert.equal(body.HULL[slot], before);
      assert.equal(dead.length + awards.length + returns.length, 0);
      return;
    }
    sim.runTicks(16);
    assert.deepEqual(returns.map(e => e.victimId), turned ? [key] : []);
    assert.deepEqual(dead, [[key, turned ? 'terrain' : 'direct', turned ? 'returned_missile' : null, true]]);
    assert.deepEqual(awards.map(e => [e.xp, e.roomPay]), [turned ? [8, 2.5] : [3, 1]]);
  });
}

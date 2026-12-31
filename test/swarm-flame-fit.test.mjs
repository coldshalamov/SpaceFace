import test from 'node:test';
import assert from 'node:assert/strict';
import { createPilotProgress, createRunState } from '../src/core/runState.js';
import { mulberry32 } from '../src/core/rng.js';
import { getPilotCard } from '../src/data/pilotTree.js';
import { SWARM_FORGE_RECORD_KIND } from '../src/data/swarmMods.js';
import { telekinesisFlameBurnTicks } from '../src/data/telekinesis.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import { swarmGunPick } from '../src/combat/swarmGunPick.js';
import { runSession } from '../src/systems/runSession.js';
import { weapons } from '../src/systems/weapons.js';
import { pilotCardFace, readPilotHand } from '../src/ui/pilotCards.js';

const SHOT = 'gunner_plus_shot', BOUNCE = 'gunner_bounce', PIERCE = 'gunner_pierce', FLAME = 'gunner_flame';
const BEAM = 'wpn_beam_laser_m', BOLT = 'wpn_pulse_laser_s', FAN = 'wpn_plasma_cone_s';

function fitted(fittings, nodes = [], forged = []) {
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 47 });
  run.phase = 'draft';
  run.wave = 5;
  run.pilot = { ...createPilotProgress(), nodes, banked: 1, offer: { cards: [FLAME, SHOT, PIERCE], rerolls: 0 } };
  run.modifiers = forged.map(defId => ({ kind: SWARM_FORGE_RECORD_KIND, defId, offerId: 'forge', wave: 4 }));
  return { run, playerId: 1, tick: 10, simTime: 3, input: { fire: true },
    player: { activeShipIndex: 0, ownedShips: [{ fittings }] } };
}

// Compare the deal with the weapon service. The compiler alone gives a mine
// and a spray a bolt spec even though neither ever emits a projectile.
function fire(state) {
  const fittings = state.player.ownedShips[0].fittings;
  const gun = WEAPON_BY_ID.get(fittings[0]);
  const mount = { defId: gun.id, slotIndex: 0, tracking: gun.tracking, range: gun.range,
    projSpeed: gun.projSpeed, gimbalArc: 10, facingAngle: 0 };
  const ship = { id: state.playerId, type: 'ship', team: 0, alive: true, cap: 100, rot: 0,
    radius: 10, mass: 50, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { weapons: [mount], fittings, combat: {} } };
  state.entities = new Map([[ship.id, ship]]);
  const shots = [];
  const host = Object.assign(Object.create(weapons), { state, _byId: WEAPON_BY_ID, _rng: () => .5,
    bus: { emit() {} }, helpers: { getEntity: id => state.entities.get(id) },
    _spawnProjectile(e, w, def, dir, target, missile, sim, opts) { shots.push(opts?.spec); },
    _emitWeaponCone() { shots.push('spray'); },
    _serviceBeam() { shots.push('beam'); },
    _serviceEmergent() { shots.push('primitive'); },
    _serviceDeployWeapon() { shots.push('deploy'); },
  });
  const spec = host._attackSpecFor(mount, gun, state, ship);
  host._serviceShip(ship, true, true, 1 / 60, state, 0, null);
  return { shots, spec };
}

test('Flame on a dry beam names the new Telekinesis burn at all three ranks and keeps the Rope pair', () => {
  for (let held = 0; held < 3; held++) {
    const nodes = ['rigger_long_reel_rank', ...Array(held).fill(FLAME)];
    const state = fitted([BEAM], nodes);
    const after = fitted([BEAM], [...nodes, FLAME]);
    const fired = fire(after);
    assert.deepEqual(fired.shots, ['beam']);
    assert.equal(fired.spec.payload.some(p => p.statusId === 'status_burning'), false);
    const effect = swarmGunPick(state, state.run, FLAME);
    assert.equal(effect?.active, false);
    assert.equal(effect.powerActive, true);
    const face = pilotCardFace(state, FLAME);
    assert.equal(face.composes.pair, 'FUSE');
    assert.match(face.text, [/Telekinesis/i, /contact/i, /trails?/i][held]);
    assert.match(face.text, /gun.*(unchanged|same)/i);
    assert.equal(face.change, `Burn ${telekinesisFlameBurnTicks(state) / 60}s → ${telekinesisFlameBurnTicks(after) / 60}s`);
  }
});

test('a native burning cone or beam already ignites ships and gains real spread and trails later', () => {
  for (const [gun, path] of [['wpn_flamethrower_s', 'spray'], ['wpn_incinerator_m', 'beam']]) {
    assert.ok(WEAPON_BY_ID.get(gun).statuses.some(status => status.id === 'status_burning'));
    assert.deepEqual(fire(fitted([gun], [FLAME])).shots, [path]);
    const state = fitted([gun]);
    const effect = swarmGunPick(state, state.run, FLAME);
    assert.equal(effect?.active, false);
    assert.equal(effect.powerActive, true);
    assert.match(pilotCardFace(state, FLAME).text, /already.*Telekinesis/i);
    for (const rank of [1, 2]) {
      const next = fitted([gun], Array(rank).fill(FLAME));
      assert.equal(swarmGunPick(next, next.run, FLAME).active, true);
      assert.match(pilotCardFace(next, FLAME).text, rank === 1 ? /contact/ : /trail/);
    }
  }
});

test('a bolt fan and a mixed battery gain Flame even if the beam or fixed spray comes first', () => {
  const fan = fire(fitted([FAN], [FLAME]));
  assert.equal(fan.shots.length, 5);
  assert.ok(fan.shots.every(spec => spec.payload.some(p => p.statusId === 'status_burning')));
  for (const fit of [[BEAM, FAN], [FAN, BEAM], ['wpn_flamethrower_s', BOLT], [BOLT, 'wpn_flamethrower_s']]) {
    const state = fitted(fit);
    const before = structuredClone(state);
    assert.equal(swarmGunPick(state, state.run, FLAME)?.active, true);
    assert.match(pilotCardFace(state, FLAME).text, /shots.*fire/i);
    assert.deepEqual(state, before, 'reading a potential rank must not change the pilot or the fit');
  }
  const state = fitted([{ defId: BEAM }]);
  const first = readPilotHand(state);
  assert.match(first.faces[0].text, /Telekinesis/);
  state.player.ownedShips[0].fittings[0].defId = FAN;
  const second = readPilotHand(state, first);
  assert.match(second.faces[0].text, /shots.*fire/i);
  assert.equal(second.faces[1].volley, null, 'this fan always emits five');
});

test('deployables and primitive tools never spend a projectile rank, while Debris Orbit fires real bolts', () => {
  for (const [gun, path] of [['wpn_vector_mine_m', 'deploy'], ['wpn_mass_driver', 'primitive']]) {
    assert.deepEqual(fire(fitted([gun], [SHOT, BOUNCE, PIERCE, FLAME])).shots, [path]);
    const state = fitted([gun]);
    for (const id of [SHOT, BOUNCE, PIERCE, FLAME]) {
      assert.equal(swarmGunPick(state, state.run, id)?.active, false, `${gun} / ${id}`);
    }
  }
  const orbit = 'wpn_debris_orbit_s';
  const volley = fire(fitted([orbit], [SHOT, BOUNCE, PIERCE, FLAME])).shots;
  assert.equal(volley.length, 2);
  assert.ok(volley.every(spec => spec.trajectory.bounces === 1 && spec.propagation.pierce === 1
    && spec.payload.some(p => p.statusId === 'status_burning')));
  const state = fitted([orbit]);
  for (const id of [SHOT, BOUNCE, PIERCE, FLAME]) assert.equal(swarmGunPick(state, state.run, id)?.active, true);
});

test('the dealer and card quote the live forged gun, including the final steer and burst on a capped gun', () => {
  for (const [gun, card] of [['wpn_concussion_cannon_s', PIERCE], ['wpn_railgun_m', PIERCE],
    ['wpn_disc_launcher_m', PIERCE], ['wpn_bank_stream_m', BOUNCE]]) {
    const count = spec => card === PIERCE ? spec.propagation.pierce : spec.trajectory.bounces;
    for (let held = 0; held < 3; held++) {
      const nodes = Array(held).fill(card);
      const state = fitted([gun], nodes, [gun]);
      const before = fire(state).spec;
      const after = fire(fitted([gun], [...nodes, card], [gun])).spec;
      const effect = swarmGunPick(state, state.run, card);
      assert.deepEqual([effect.from, effect.to], [count(before), count(after)], `${gun} rank ${held + 1}`);
      assert.equal(effect.active, count(before) !== count(after) || held === 2);
      const face = pilotCardFace(state, card);
      assert.ok(face.change.endsWith(`${count(before)} → ${count(after)}`));
      if (held === 2) assert.match(face.text, card === PIERCE ? /burst/ : /turn/);
    }
  }
});

test('the hand describes an existing extra volley and burn on a gun without selling either cap twice', () => {
  for (const rank of [2, 3]) {
    const state = fitted([BOLT]);
    state.run.modifiers = [['mod_twin_mount', rank], ['mod_incendiary_payload', rank]];
    const shot = pilotCardFace(state, SHOT);
    const flame = pilotCardFace(state, FLAME);
    assert.equal(fire(state).shots.length, rank + 1);
    if (rank === 2) {
      assert.match(shot.text, /four bolts/);
      assert.deepEqual(shot.volley, { before: 3, after: 4 });
      assert.equal(flame.change, 'Stacks 2 → 3');
    } else {
      assert.match(shot.text, /limit/);
      assert.equal(shot.volley, null);
      assert.match(flame.text, /already.*Telekinesis/);
    }
  }
});

test('a beam gets a live gun rank, while wild Flame and its Rope pair keep the paid draw', () => {
  function deal(gun, seed, held) {
    const state = fitted([gun], [held]);
    state.rng = mulberry32(seed);
    state.run.seed = seed;
    state.run.wave = 2;
    state.run.pilot.offer = null;
    state.run.pilot.points[getPilotCard(held).branch] = 1;
    const dealer = Object.assign(Object.create(runSession), { state });
    const cards = dealer._drawPilotCards(state, state.run, true);
    return { cards, next: state.rng() };
  }
  const bolt = deal(BOLT, 1, FLAME), beam = deal(BEAM, 1, FLAME);
  assert.equal(bolt.cards[0], FLAME);
  assert.equal(beam.cards[0], 'gunner_rapid_fire');
  assert.equal(beam.next, bolt.next, 'no extra draw for a compatible gun');
  assert.equal(deal(BEAM, 1, 'rigger_long_reel_rank').cards[1], FLAME, 'FUSE works on the Rope');
  assert.equal(deal(BEAM, 9, 'conjurer_strong_mind').cards[2], FLAME, 'a wild pick can improve a grab');
});

test('a fitted rank still fits the single short rule on the face', () => {
  for (const gun of [BEAM, 'wpn_flamethrower_s', 'wpn_disc_launcher_m', 'wpn_railgun_m', FAN]) {
    for (const id of [SHOT, BOUNCE, PIERCE, FLAME]) {
      for (let held = 0; held < 3; held++) {
        const { text } = pilotCardFace(fitted([gun], Array(held).fill(id)), id);
        assert.match(text, /^[^.!?]+[.]$/);
        assert.ok(text.split(/\s+/).length <= 12, text);
      }
    }
  }
});

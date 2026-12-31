// Swarm level-up hand, ranked primitives (owner ruling 12-08): +1 Shot, Bounce, Pierce, Flame,
// Knockback, Plating and Strong Mind stack to their caps (every ranked card stops at rank 3 —
// dir.card-set.md Part A) and feed the one shared attack compiler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { describeVolley, emitVolley } from '../src/combat/attackPropagation.js';
import { collectAttackModifiers } from '../src/combat/adventureAttackReaders.js';
import { WEAPONS } from '../src/data/weapons.js';
import {
  PILOT_BRANCHES, runPilotCardPool, getPilotCard, isPilotCardEligible, eligiblePilotCards, pilotPicksRemaining,
} from '../src/data/pilotTree.js';
import {
  partnersOf, SWARM_RANK_RAPID_ID, SWARM_RANK_SHIELD_ID, SWARM_RANK_MAX, SWARM_RANK_MIND_MAX, SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID, SWARM_RANK_FLAME_ID,
  SWARM_RANK_PLATING_ID, SWARM_RANK_KNOCK_ID, swarmRankAttackStacks,
} from '../src/data/swarmRanks.js';
import { SWARM_ROOM_LEGENDARIES, SWARM_TUMBLER_OFFER, swarmPassiveHullBonus } from '../src/data/swarmDraft.js';
import { swarmWeaponImpulseScale } from '../src/systems/playerModifiers.js';
import { telekinesisLevelFor } from '../src/data/telekinesis.js';
import { pilotCardFace } from '../src/ui/pilotCards.js';

const gun = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');
const pilotWith = (nodes) => ({ points: {}, nodes, banked: 1, offer: null, level: 5 });
const runWith = (nodes) => ({
  kind: 'survival', phase: 'wave', ruleset: 'swarm', modifiers: [], pilot: pilotWith(nodes),
});
const times = (id, n) => Array.from({ length: n }, () => id);

test('a ranked card stays eligible to rank 3, in Swarm only (Strong Mind 3)', () => {
  const shot = getPilotCard(SWARM_RANK_SHOT_ID);
  assert.equal(SWARM_RANK_MAX, 3, 'dir.card-set.md Part A: the shared cap is three');
  assert.equal(shot.maxRank, 3, '+1 Shot caps at 3 (four bolts): rank 3 returns once the death bursts are sliced (fh2-feel-swarm-curve-26b, fh2-engine-sim-45)');
  for (const id of [SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID]) {
    const card = getPilotCard(id);
    assert.equal(card.maxRank, SWARM_RANK_MAX, `${id} climbs to the shared cap`);
    for (let n = 0; n < SWARM_RANK_MAX; n += 1) {
      assert.equal(isPilotCardEligible(card, pilotWith(times(id, n)), 'swarm'), true, `${id} rank ${n + 1} still dealt`);
    }
    assert.equal(isPilotCardEligible(card, pilotWith(times(id, SWARM_RANK_MAX)), 'swarm'), false, 'cap reached');
  }
  assert.equal(isPilotCardEligible(shot, pilotWith(times(shot.id, 2)), 'swarm'), true, 'rank 3 (four bolts) is still dealt at two held');
  assert.equal(isPilotCardEligible(shot, pilotWith(times(shot.id, 3)), 'swarm'), false, 'shot cap reached at rank 3');
  assert.equal(isPilotCardEligible(shot, pilotWith([]), 'adventure'), false, 'Adventure never deals it');
  const mind = getPilotCard('conjurer_strong_mind');
  assert.equal(mind.maxRank, SWARM_RANK_MIND_MAX, 'Strong Mind stops at rank 3 with every other ranked card');
  assert.equal(isPilotCardEligible(mind, pilotWith(times(mind.id, 2)), 'swarm'), true, 'Strong Mind rank 3 is still dealt at two held');
  assert.equal(isPilotCardEligible(mind, pilotWith(times(mind.id, SWARM_RANK_MIND_MAX)), 'swarm'), false, 'no dead rank 4: Strong Mind stops at rank 3');
  assert.ok(eligiblePilotCards(pilotWith([]), 'swarm').some((c) => c.id === shot.id));
  assert.ok(pilotPicksRemaining(pilotWith(times(shot.id, 2)), 'swarm', 'swarm') > 0);
});

test('+1 Shot fires bolts side by side on one heading, one more per rank', () => {
  for (let rank = 1; rank <= 3; rank += 1) {
    const { spec } = compileAttackSpec({ weapon: gun, modifiers: [['mod_twin_mount', rank]] });
    const volley = describeVolley(spec);
    assert.equal(volley.rootCount, 1 + rank);
    assert.ok(volley.roots.every((r) => r.offsetRad === 0), 'no fan: every bolt on the aim heading');
    const lanes = volley.roots.map((r) => r.lateralWu);
    assert.equal(Math.max(...lanes), -Math.min(...lanes), 'row is centred on the aim line');
    assert.ok(new Set(lanes).size === lanes.length, 'distinct lanes');
    const lineage = { budget: { constraints: spec.constraints, familySize: 1, suppressed: 0, suppressReasons: [], procsSpent: 0 } };
    void lineage; void emitVolley;
  }
});

test('Bounce, Pierce and Flame ranks ride the shared compiler stacks', () => {
  const run = runWith([
    ...times(SWARM_RANK_BOUNCE_ID, 3), ...times(SWARM_RANK_PIERCE_ID, 3), ...times(SWARM_RANK_FLAME_ID, 3),
    ...times(SWARM_RANK_SHOT_ID, 3),
  ]);
  const stacks = Object.fromEntries(swarmRankAttackStacks(run));
  assert.deepEqual(stacks, { mod_bank_shot: 3, mod_piercing_core: 3, mod_incendiary_payload: 3, mod_twin_mount: 3, mod_smart_bank: 1 },
    'rank 3 reaches the compiler; Bounce 3 brings the turn with it');
  const state = { run, playerId: 1 };
  const fromPlayer = collectAttackModifiers(state, { id: 1, data: { fittings: [] } }, gun);
  assert.deepEqual(Object.fromEntries(fromPlayer), stacks);
  const fromHostile = collectAttackModifiers(state, { id: 2, data: { fittings: [] } }, gun);
  assert.deepEqual(fromHostile, [], 'a hostile never reads the player\'s ranks');
  const { spec } = compileAttackSpec({ weapon: gun, modifiers: fromPlayer });
  assert.equal(spec.trajectory.bounces, 3, 'three bounces at rank 3');
  assert.equal(spec.propagation.pierce, 3, 'three pierces at rank 3');
  assert.equal(spec.emitter.rootCount, 4, 'rank 3 flies four bolts side by side');
  assert.ok(spec.constraints.lineageProcBudget >= 20, 'a four-bolt row keeps its bounces');
  const burn = spec.payload.find((p) => p.kind === 'status');
  assert.equal(burn.statusId, 'status_burning');
  assert.equal(burn.stacks, 3, 'Flame ranks add burn stacks');
});

test('Plating, Knockback and Strong Mind read the same pick record', () => {
  const run = runWith([...times(SWARM_RANK_PLATING_ID, 3), ...times(SWARM_RANK_KNOCK_ID, 2), ...times('conjurer_strong_mind', 3)]);
  assert.equal(swarmPassiveHullBonus(run), 3 * 40, 'plated_hull numbers: 40 hull per rank, to rank 3');
  const state = { run, playerId: 1, player: {} };
  const scale = swarmWeaponImpulseScale(state, { id: 1 }, 'wpn_pulse_laser_s');
  assert.ok(scale > 1.6 && scale < 1.8, `two knockback ranks: ${scale}`);
  assert.equal(telekinesisLevelFor(state), 4, 'rank 3 Strong Mind walks the table to row 4');
  assert.equal(telekinesisLevelFor({ run: runWith(times('conjurer_strong_mind', 2)), playerId: 1 }), 3,
    'rank 2 Strong Mind walks the table to row 3');
});

test('the card face prints rank pips and the next rank\'s one line', () => {
  const state = { run: runWith(times(SWARM_RANK_BOUNCE_ID, 1)) };
  const face = pilotCardFace(state, SWARM_RANK_BOUNCE_ID);
  assert.deepEqual(face.rank, { held: 1, max: 3 }, 'Bounce ladder is three (dir.card-set.md Part A)');
  assert.equal(face.tag, 'Rank 2 of 3');
  assert.match(face.text, /twice/);
  const fresh = pilotCardFace({ run: runWith([]) }, SWARM_RANK_SHOT_ID);
  assert.equal(fresh.tag, 'Rank 1 of 3');
});

test('Shield ranks weld +25 shield each and survive a refit that rebuilds shieldMax', async () => {
  const mod = await import('../src/systems/swarmElites.js');
  const sys = mod.swarmElites || mod.default || mod.swarmElitesSystem;
  assert.ok(sys && typeof sys._maintainShieldRanks === 'function', 'the system owns the shield weld');
  const player = { id: 1, alive: true, shield: 20, shieldMax: 40, data: {} };
  const { createRunState } = await import('../src/core/runState.js');
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 1 });
  run.phase = 'active';
  run.pilot = { points: {}, nodes: times('juggernaut_shield', 3), banked: 0, offer: null };
  const state = { playerId: 1, tick: 0, entities: new Map([[1, player]]), run };
  sys._maintainShieldRanks(state);
  assert.equal(player.shieldMax, 115, 'three Shield ranks weld +25 each');
  player.shieldMax = 40; // a refit rebuilt it from the hull
  sys._maintainShieldRanks(state);
  assert.equal(player.shieldMax, 115);
});

test('Plating and Shield are dealt only under the Swarm ruleset, never in Gauntlet (ruleset scored)', async () => {
  const { runSession } = await import('../src/systems/runSession.js');
  const { createRunState } = await import('../src/core/runState.js');
  const seen = (ruleset) => {
    const ids = new Set();
    for (let seed = 1; seed <= 40; seed += 1) {
      let s = seed * 7919;
      const state = { rng: () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; } };
      const run = createRunState({ kind: 'survival', ruleset, seed });
      for (const c of runSession._drawPilotCards(state, run) || []) ids.add(typeof c === 'string' ? c : c.id);
    }
    return ids;
  };
  assert.ok([...seen('swarm')].some((id) => getPilotCard(id)?.swarmOnly), 'Swarm deals ranked cards');
  for (const id of seen('scored')) {
    const card = getPilotCard(id);
    assert.ok(!card.swarmOnly, `Gauntlet must not deal swarm-only card ${id}`);
  }
});

test('rank 4 clamps to four bolts, and a fitted Twin keeps a capped +1 Shot out of the hand', async () => {
  const { runSession } = await import('../src/systems/runSession.js');
  const { createRunState } = await import('../src/core/runState.js');
  const shot = getPilotCard(SWARM_RANK_SHOT_ID);
  const { spec } = compileAttackSpec({ weapon: gun, modifiers: [['mod_twin_mount', 4]] });
  assert.equal(describeVolley(spec).rootCount, 4, 'rank 4 clamps at the 4-bolt cap (fh2-feel-swarm-curve-26b)');
  const deal = (fittings) => {
    const state = {
      rng: () => 0,
      player: { activeShipIndex: 0, ownedShips: [{ fittings }] },
    };
    const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 1 });
    run.pilot = pilotWith([shot.id, shot.id]);
    return runSession._drawPilotCards(state, run);
  };
  assert.ok(deal([]).includes(shot.id), 'rank 3 is offered with no Twin');
  assert.ok(!deal(['mod_twin_mount']).includes(shot.id), 'no dead rank-3 card with a Twin fitted and two ranks held');
});

test('a hand promises the move this pick can play, and prefers a fresh rank effect', () => {
  const shot = SWARM_RANK_SHOT_ID, rapid = SWARM_RANK_RAPID_ID, bank = SWARM_RANK_BOUNCE_ID;
  const face = (nodes, id) => pilotCardFace({ run: runWith(nodes) }, id).composes;
  for (let held = 0; held < 3; held++) {
    const spin = times(rapid, held);
    const ready = held === 2 ? 'HAILSTORM' : null;
    assert.equal(face([shot, ...spin], rapid)?.pair ?? null, ready, 'taking Rapid Fire ' + (held + 1));
    assert.equal(face([...spin, rapid], shot)?.pair ?? null, ready, 'taking Shot at Rapid Fire ' + (held + 1));
  }
  assert.equal(face([bank], shot).pair, 'RICOCHET');
  assert.equal(face([shot], bank).pair, 'RICOCHET');
  assert.equal(face([shot, bank, SWARM_RANK_SHIELD_ID], shot).pair, 'RICOCHET WALL');
  assert.equal(face([shot, shot], bank).pair, 'RICOCHET WALL');
  assert.equal(face([shot], SWARM_RANK_SHIELD_ID).pair, 'RETURN FIRE');
  assert.equal(face([SWARM_RANK_SHIELD_ID], shot).pair, 'RETURN FIRE');
});

test('CONTENT-CARD-WORDS gives every live Swarm offer and rank one short rule', () => {
  const run = runWith([]);
  run.pilot.points = Object.fromEntries(PILOT_BRANCHES.map(branch => [branch.id, 8]));
  const offers = [...runPilotCardPool({ run }), SWARM_TUMBLER_OFFER,
    ...SWARM_ROOM_LEGENDARIES.map(row => ({ id: row.offerId }))];
  const check = (line, id) => {
    assert.match(line, /^[^.!?]+[.]$/, id);
    assert.ok(line.split(/\s+/).length <= 12, id + ' ' + line);
    assert.doesNotMatch(line, /\b(?:wu|mass|line)\b|%|→|->|\d+\s*s\b/i, id);
  };
  for (const { id, maxRank = 1 } of offers) {
    let previous;
    for (let held = 0; held < maxRank; held++) {
      run.pilot.nodes = times(id, held);
      const face = pilotCardFace({ run }, id);
      check(face.text, id);
      assert.notEqual(face.text, previous, id);
      previous = face.text;
      for (const partner of partnersOf(id)) {
        const need = partner.id === SWARM_RANK_RAPID_ID ? 3 : 1;
        run.pilot.nodes = [...times(id, held), ...times(partner.id, need)];
        const pair = pilotCardFace({ run }, id).composes;
        if (id === SWARM_RANK_RAPID_ID && held < 2) assert.equal(pair, null);
        else check(pair.line, id);
      }
    }
  }
});

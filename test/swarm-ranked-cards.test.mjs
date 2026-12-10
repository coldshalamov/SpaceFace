// Swarm level-up hand, ranked primitives (owner ruling 12-08): +1 Shot, Bounce, Pierce, Flame,
// Knockback, Plating and Strong Mind stack to their caps (rank 5, +1 Shot 2, Strong Mind 4 —
// fh2-feel-swarm-curve-26) and feed the one shared attack compiler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { describeVolley, emitVolley } from '../src/combat/attackPropagation.js';
import { collectAttackModifiers } from '../src/combat/adventureAttackReaders.js';
import { WEAPONS } from '../src/data/weapons.js';
import {
  getPilotCard, isPilotCardEligible, eligiblePilotCards, pilotPicksRemaining,
} from '../src/data/pilotTree.js';
import {
  SWARM_RANK_MAX, SWARM_RANK_MIND_MAX, SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID, SWARM_RANK_FLAME_ID,
  SWARM_RANK_PLATING_ID, SWARM_RANK_KNOCK_ID, swarmRankAttackStacks,
} from '../src/data/swarmRanks.js';
import { swarmPassiveHullBonus } from '../src/data/swarmDraft.js';
import { swarmWeaponImpulseScale } from '../src/systems/playerModifiers.js';
import { telekinesisLevelFor } from '../src/data/telekinesis.js';
import { pilotCardFace } from '../src/ui/pilotCards.js';

const gun = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');
const pilotWith = (nodes) => ({ points: {}, nodes, banked: 1, offer: null, level: 5 });
const runWith = (nodes) => ({
  kind: 'survival', phase: 'wave', ruleset: 'swarm', modifiers: [], pilot: pilotWith(nodes),
});
const times = (id, n) => Array.from({ length: n }, () => id);

test('a ranked card stays eligible to rank 5, in Swarm only (+1 Shot 2, Strong Mind 4)', () => {
  const shot = getPilotCard(SWARM_RANK_SHOT_ID);
  assert.equal(SWARM_RANK_MAX, 5, 'fh2-feel-swarm-curve-26: the shared cap is five');
  assert.equal(shot.maxRank, 2, '+1 Shot caps at 2 (three bolts) until fh2-feel-swarm-curve-26b');
  for (const id of [SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID]) {
    const card = getPilotCard(id);
    assert.equal(card.maxRank, SWARM_RANK_MAX, `${id} climbs to the shared cap`);
    for (let n = 0; n < SWARM_RANK_MAX; n += 1) {
      assert.equal(isPilotCardEligible(card, pilotWith(times(id, n)), 'swarm'), true, `${id} rank ${n + 1} still dealt`);
    }
    assert.equal(isPilotCardEligible(card, pilotWith(times(id, SWARM_RANK_MAX)), 'swarm'), false, 'cap reached');
  }
  assert.equal(isPilotCardEligible(shot, pilotWith(times(shot.id, 2)), 'swarm'), false, 'shot cap reached');
  assert.equal(isPilotCardEligible(shot, pilotWith([]), 'adventure'), false, 'Adventure never deals it');
  const mind = getPilotCard('conjurer_strong_mind');
  assert.equal(mind.maxRank, SWARM_RANK_MIND_MAX, 'Strong Mind stops where the telekinesis table tops out');
  assert.equal(isPilotCardEligible(mind, pilotWith(times(mind.id, 2)), 'swarm'), true, 'Strong Mind ranks up in Swarm');
  assert.equal(isPilotCardEligible(mind, pilotWith(times(mind.id, 3)), 'swarm'), true, 'rank 4 (telekinesis level 5) is still dealt');
  assert.equal(isPilotCardEligible(mind, pilotWith(times(mind.id, SWARM_RANK_MIND_MAX)), 'swarm'), false, 'no dead rank 5: the table is full');
  assert.ok(eligiblePilotCards(pilotWith([]), 'swarm').some((c) => c.id === shot.id));
  assert.ok(pilotPicksRemaining(pilotWith(times(shot.id, 2)), 'swarm', 'swarm') > 0);
});

test('+1 Shot fires bolts side by side on one heading, one more per rank', () => {
  for (let rank = 1; rank <= 2; rank += 1) {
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
    ...times(SWARM_RANK_BOUNCE_ID, 5), ...times(SWARM_RANK_PIERCE_ID, 5), ...times(SWARM_RANK_FLAME_ID, 5),
    ...times(SWARM_RANK_SHOT_ID, 2),
  ]);
  const stacks = Object.fromEntries(swarmRankAttackStacks(run));
  assert.deepEqual(stacks, { mod_bank_shot: 5, mod_piercing_core: 5, mod_incendiary_payload: 5, mod_twin_mount: 2 },
    'rank 5 reaches the compiler (fh2-feel-swarm-curve-26); +1 Shot stays at 2');
  const state = { run, playerId: 1 };
  const fromPlayer = collectAttackModifiers(state, { id: 1, data: { fittings: [] } }, gun);
  assert.deepEqual(Object.fromEntries(fromPlayer), stacks);
  const fromHostile = collectAttackModifiers(state, { id: 2, data: { fittings: [] } }, gun);
  assert.deepEqual(fromHostile, [], 'a hostile never reads the player\'s ranks');
  const { spec } = compileAttackSpec({ weapon: gun, modifiers: fromPlayer });
  assert.equal(spec.trajectory.bounces, 5, 'five bounces at rank 5');
  assert.equal(spec.propagation.pierce, 5, 'five pierces at rank 5');
  assert.equal(spec.emitter.rootCount, 3);
  assert.ok(spec.constraints.lineageProcBudget >= 20, 'a three-bolt row keeps its bounces');
  const burn = spec.payload.find((p) => p.kind === 'status');
  assert.equal(burn.statusId, 'status_burning');
  assert.equal(burn.stacks, 5, 'Flame ranks add burn stacks');
});

test('Plating, Knockback and Strong Mind read the same pick record', () => {
  const run = runWith([...times(SWARM_RANK_PLATING_ID, 5), ...times(SWARM_RANK_KNOCK_ID, 2), ...times('conjurer_strong_mind', 4)]);
  assert.equal(swarmPassiveHullBonus(run), 5 * 14, 'plated_hull numbers: 14 hull per rank, to rank 5');
  const state = { run, playerId: 1, player: {} };
  const scale = swarmWeaponImpulseScale(state, { id: 1 }, 'wpn_pulse_laser_s');
  assert.ok(scale > 1.6 && scale < 1.8, `two knockback ranks: ${scale}`);
  assert.equal(telekinesisLevelFor(state), 5, 'rank 4 Strong Mind reaches the table top (level 5)');
  assert.equal(telekinesisLevelFor({ run: runWith(times('conjurer_strong_mind', 3)), playerId: 1 }), 4,
    'rank 3 Strong Mind walks the table to row 4');
});

test('the card face prints rank pips and the next rank\'s one line', () => {
  const state = { run: runWith(times(SWARM_RANK_BOUNCE_ID, 1)) };
  const face = pilotCardFace(state, SWARM_RANK_BOUNCE_ID);
  assert.deepEqual(face.rank, { held: 1, max: 5 }, 'Bounce ladder is five (fh2-feel-swarm-curve-26)');
  assert.equal(face.tag, 'Rank 2 of 5');
  assert.match(face.text, /twice/);
  const fresh = pilotCardFace({ run: runWith([]) }, SWARM_RANK_SHOT_ID);
  assert.equal(fresh.tag, 'Rank 1 of 2');
  assert.equal(face.final, false, 'Bounce held once: the next pick is rank 2, not the last');
  const last = pilotCardFace({ run: runWith(times('conjurer_strong_mind', 3)) }, 'conjurer_strong_mind');
  assert.equal(last.final, true, 'Strong Mind held three times: the next pick buys rank 4, the last the table can sell');
});

test('Shield ranks weld +12 shield each and survive a refit that rebuilds shieldMax', async () => {
  const mod = await import('../src/systems/swarmElites.js');
  const sys = mod.swarmElites || mod.default || mod.swarmElitesSystem;
  assert.ok(sys && typeof sys._maintainShieldRanks === 'function', 'the system owns the shield weld');
  const player = { id: 1, alive: true, shield: 20, shieldMax: 40, data: {} };
  const { createRunState } = await import('../src/core/runState.js');
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 1 });
  run.phase = 'active';
  run.pilot = { points: {}, nodes: times('juggernaut_shield', 5), banked: 0, offer: null };
  const state = { playerId: 1, tick: 0, entities: new Map([[1, player]]), run };
  sys._maintainShieldRanks(state);
  assert.equal(player.shieldMax, 100, 'five Shield ranks weld +12 each (fh2-feel-swarm-curve-26)');
  player.shieldMax = 40; // a refit rebuilt it from the hull
  sys._maintainShieldRanks(state);
  assert.equal(player.shieldMax, 100);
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

test('rank 3 clamps to 3 bolts, and a fitted Twin counts as a +1 Shot rank when cards are dealt', async () => {
  const { runSession } = await import('../src/systems/runSession.js');
  const { createRunState } = await import('../src/core/runState.js');
  const shot = getPilotCard(SWARM_RANK_SHOT_ID);
  const { spec } = compileAttackSpec({ weapon: gun, modifiers: [['mod_twin_mount', 3]] });
  assert.equal(describeVolley(spec).rootCount, 3, 'rank 3 clamps at the 3-bolt cap');
  const deal = (fittings, ranks) => {
    const ids = new Set();
    for (let seed = 1; seed <= 60; seed += 1) {
      let s = seed * 7919;
      const state = {
        rng: () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; },
        player: { activeShipIndex: 0, ownedShips: [{ fittings }] },
      };
      const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
      run.pilot = pilotWith(times(shot.id, ranks).concat(['gunner_bounce'].filter(() => ranks > 0)));
      for (const c of runSession._drawPilotCards(state, run) || []) ids.add(typeof c === 'string' ? c : c.id);
    }
    return ids;
  };
  assert.ok(deal([], 1).has(shot.id), 'rank 2 is offered with no Twin');
  assert.ok(!deal(['mod_twin_mount'], 1).has(shot.id), 'Twin fitted + rank 1 = cap: no dead rank-2 card');
});

test('at the +1 Shot cap the Twin row is kept out of the deal, so the hand is still three cards', async () => {
  const { offerDraft } = await import('../src/data/survivalDraft.js');
  const base = { wave: 1, hullId: 'ship_hornet', fittings: ['wpn_concussion_cannon_m', null, null], pickCount: 0,
    ruleset: 'swarm', pool: 'authored', count: 3 };
  let twinSeen = 0;
  for (let seed = 1; seed <= 80; seed += 1) {
    const open = offerDraft({ ...base, seed }).offers;
    if (open.some((o) => o.defId === 'mod_twin_mount')) twinSeen += 1;
    const capped = offerDraft({ ...base, seed, excludeDefIds: ['mod_twin_mount'] }).offers;
    assert.equal(capped.length, open.length, 'a different card fills the slot');
    assert.ok(!capped.some((o) => o.defId === 'mod_twin_mount'), 'no Twin at the cap');
  }
  assert.ok(twinSeen > 0, 'below the cap the Twin row is still offered (and buyable)');
});

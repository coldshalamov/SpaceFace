// OVH-01a — the Pilot Tree engine: data, banked picks, the three-card draw.
// Design: design/overhaul/06_PROGRESSION_AND_ECONOMY.md §2 (the tree) and
// design/overhaul/04_SWARM.md §3 (how a run uses it). This packet ships the engine only —
// the card UI (OVH-01b) and node effects (OVH-01c…) follow.
//
// OVH-01a2: only LIVE nodes are dealt (src/data/pilotLive.js — empty until an effect ships), so
// every test below that needs eligible cards wraps its body in withAllCardsLive, the packet's
// sanctioned test seam. The route itself (fixed deal moments, intents, the empty-deal rule) is
// covered by test/ovh-01a2-pilot-route.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import {
  createPilotProgress,
  createRunState,
  runLevelForXp,
  runXpForLevel,
  validateRunState,
} from '../src/core/runState.js';
import { swarmCourseQuota, swarmLevel, swarmRewards } from '../src/data/swarmMode.js';
import { killXpFor } from '../src/systems/survivalRewards.js';
import { withPilotLiveNodesForTest } from '../src/data/pilotLive.js';
import {
  PILOT_BEND_GROUPS,
  PILOT_BRANCHES,
  PILOT_BUILD_PARTNERS,
  PILOT_EVOLUTIONS,
  PILOT_EVOLUTION_BRANCH_POINTS,
  PILOT_EVOLUTION_TOTAL_POINTS_FLOOR,
  PILOT_NODES,
  PILOT_REROLL_SCRAP,
  PILOT_TIER_GATES,
  PILOT_WILD_UNUSED_BRANCH_WEIGHT,
  eligiblePilotCards,
  getPilotCard,
  isPilotCardEligible,
  lockedPilotNodeIds,
  pilotBuildBranchIds,
  pilotCardWeight,
  pilotDoorForRun,
  pilotFittingBranchIds,
  pilotHas,
  pilotPoints,
  pilotSynergyBranches,
  pilotVerbBranchIds,
  pilotWildCardWeight,
} from '../src/data/pilotTree.js';
import {
  choosePilotCard,
  drawPilotOffer,
  rerollPilotOffer,
  runSession,
} from '../src/systems/runSession.js';

// Every card in the tree, live for the duration of one test body.
const ALL_PILOT_CARDS = Object.freeze([
  ...PILOT_NODES.map((node) => node.id),
  ...PILOT_EVOLUTIONS.map((evo) => evo.id),
]);
const withAllCardsLive = (fn) => withPilotLiveNodesForTest(ALL_PILOT_CARDS, fn);

function boot(seed = 1) {
  const state = createGameState(seed);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  runSession.init({ state, bus });
  return { state, bus, emitted };
}

function named(emitted, event) {
  return emitted.filter((entry) => entry.event === event);
}

function beginSwarm(harness, seed = 7, ruleset = 'swarm') {
  harness.bus.emit('run:beginRequested', { kind: 'survival', ruleset, seed });
  const walk = [['loadout', 'arena_intro'], ['arena_intro', 'wave_intro'], ['wave_intro', 'active']];
  for (const [from, to] of walk) {
    harness.bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: to, reason: 'test', tick: 0 });
  }
  return harness.state.run;
}

function swarmNodeIds() {
  // A ranked primitive (Swarm's level-up hand, rank cap 3) is "all taken" only at its cap, so the
  // list repeats its id once per rank.
  return PILOT_NODES
    .filter((node) => !['trader', 'prospector', 'builder'].includes(node.branch))
    .flatMap((node) => Array.from({ length: node.maxRank > 1 ? node.maxRank : 1 }, () => node.id));
}

/** CX-144: put hardware on the ship the run is actually flying (the live fittings read). */
function fitLiveGear(harness, fittings = ['wpn_pulse_laser_s']) {
  harness.state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: fittings.slice() }];
  harness.state.player.activeShipIndex = 0;
}

test('data shape: the rebuilt tree (2026-11-20) — only nodes whose effect is in the build', () => {
  // The 81-node transcription of 06 §2.2 carried fifteen power bends, Second Line, Free Hand and
  // most of Ghost with no effect behind them. The tree now holds only built nodes: six combat
  // branches of at least five non-capstone nodes plus a capstone, and three Adventure work
  // branches. Exact per-branch counts are not pinned: later card rows change them, and the rule
  // below (at least five cards under the capstone in every combat branch) is the contract that stays.
  assert.equal(new Set(PILOT_NODES.map((node) => node.id)).size, PILOT_NODES.length, 'ids are unique');
  for (const node of PILOT_NODES) {
    assert.ok([1, 2, 3, 'capstone'].includes(node.tier), `${node.id}: valid tier`);
    assert.ok(node.name && typeof node.name === 'string', `${node.id}: named`);
    assert.ok(node.text && typeof node.text === 'string', `${node.id}: one-sentence text`);
    assert.ok(PILOT_BRANCHES.some((branch) => branch.id === node.branch), `${node.id}: known branch`);
  }
  for (const branch of PILOT_BRANCHES.filter((b) => !b.adventureOnly)) {
    const own = PILOT_NODES.filter((node) => node.branch === branch.id);
    assert.ok(own.filter((n) => n.tier !== 'capstone').length >= 5, `${branch.id}: five nodes under the capstone`);
    // Line's Hurricane capstone was cut with the Rope-release perks (2026-12-13, pilotTree.js), so
    // Line holds no capstone; every other combat branch holds exactly one, never more.
    const expectedCapstones = branch.id === 'rigger' ? 0 : 1;
    assert.equal(own.filter((n) => n.tier === 'capstone').length, expectedCapstones, `${branch.id}: capstone count`);
  }
});

test('data shape: six shared combat branches plus three Adventure-only work branches', () => {
  assert.deepEqual(PILOT_BRANCHES.map((branch) => branch.id), [
    'gunner', 'bruiser', 'rigger', 'conjurer', 'juggernaut', 'ghost', 'trader', 'prospector', 'builder',
  ]);
  assert.deepEqual(PILOT_BRANCHES.map((branch) => branch.name), [
    'Guns', 'Knockback', 'Rope', 'Powers', 'Ramming', 'Stealth', 'Trading', 'Mining', 'Building',
  ]);
  assert.deepEqual(PILOT_BRANCHES.filter((b) => b.adventureOnly).map((b) => b.id), ['trader', 'prospector', 'builder']);
  // Door-flagged nodes: Telekinesis (Swarm owns it from round one), plus Ricochet, Heavy Slugs,
  // Long Reel and Wide Mind, whose Swarm slots the ranked cards took — only Adventure deals them —
  // and the seven single-gun / body numbers dir.card-set.md Part A moves out of the Swarm hand.
  // Only membership is pinned, not the exact list: later card rows change both.
  const adventureOnlyIds = PILOT_NODES.filter((node) => node.adventureOnly).map((node) => node.id);
  for (const id of [
    'gunner_ricochet', 'bruiser_heavy_slugs', 'rigger_long_reel', 'conjurer_telekinesis', 'conjurer_wide_mind',
    'gunner_steady_hands', 'gunner_hollow_point', 'bruiser_cue_sight', 'juggernaut_ram_plate',
    'juggernaut_ballast', 'juggernaut_thick_skin', 'juggernaut_run_up',
  ]) {
    assert.ok(adventureOnlyIds.includes(id), `${id} is Adventure only`);
  }
});

test('tier gates: 2 / 4 / 6 points in-branch with the point in hand; Stealth nodes need the Cloak', () => withAllCardsLive(() => {
  assert.deepEqual(PILOT_TIER_GATES, { 1: 0, 2: 2, 3: 4, capstone: 6 });
  const door = 'adventure';
  const held = (points, nodes = []) => ({ points, nodes, banked: 0, offer: null });
  assert.equal(isPilotCardEligible(getPilotCard('gunner_drum'), held({ gunner: 0 }), door), false);
  assert.equal(isPilotCardEligible(getPilotCard('gunner_drum'), held({ gunner: 1 }), door), true);
  assert.equal(isPilotCardEligible(getPilotCard('gunner_ricochet'), held({ gunner: 2 }), door), false);
  assert.equal(isPilotCardEligible(getPilotCard('gunner_ricochet'), held({ gunner: 3 }), door), true);
  assert.equal(isPilotCardEligible(getPilotCard('gunner_gold_thread'), held({ gunner: 4 }), door), false);
  assert.equal(isPilotCardEligible(getPilotCard('gunner_gold_thread'), held({ gunner: 5 }), door), true);
  assert.equal(isPilotCardEligible(getPilotCard('ghost_cold_drift'), held({ ghost: 0 }), door), false, 'Cold Drift waits for the Cloak');
  assert.equal(isPilotCardEligible(getPilotCard('ghost_cloak'), held({ ghost: 0 }), door), true);
  assert.equal(isPilotCardEligible(getPilotCard('ghost_cold_drift'), held({ ghost: 1 }, ['ghost_cloak']), door), true);
}));

test('capstones and evolutions: named builds with plain one-line text', () => {
  const spots = [
    ['gunner_gold_thread', 'capstone', 'Gold Thread'],
    ['bruiser_newtons_cradle', 'capstone', "Newton's Cradle"],
    ['conjurer_avalanche', 'capstone', 'Landslide'],
    ['juggernaut_juggernaut', 'capstone', 'Juggernaut'],
    ['ghost_phantom', 'capstone', 'Phantom'],
  ];
  for (const [id, tier, name] of spots) {
    const node = getPilotCard(id);
    assert.ok(node, `${id} exists`);
    assert.equal(node.tier, tier, `${id} tier`);
    assert.equal(node.name, name, `${id} name`);
  }
  for (const evo of PILOT_EVOLUTIONS) {
    assert.ok(evo.build && evo.text, `${evo.id}: a build a player can describe, and what changes`);
  }
});

test('evolutions: two branches at 4 points each open a named build', () => withAllCardsLive(() => {
  assert.deepEqual(PILOT_EVOLUTIONS.map((evo) => [evo.id, [...evo.requires]]), [
    ['evolution_orbital_saw', ['gunner', 'rigger']],
    ['evolution_wrecking_ball', ['bruiser', 'rigger']],
    ['evolution_freight_train', ['juggernaut', 'rigger']],
    ['evolution_meteor_shower', ['conjurer', 'gunner']],
    ['evolution_black_hole', ['conjurer', 'ghost']],
    ['evolution_pile_driver', ['juggernaut', 'conjurer']],
  ]);
  assert.equal(PILOT_EVOLUTION_TOTAL_POINTS_FLOOR, 8);
  assert.equal(PILOT_EVOLUTION_BRANCH_POINTS, 4, 'an evolution opens when both branches reach tier 3');
  const pilot = { points: { gunner: 4, rigger: 4 }, nodes: [], banked: 0, offer: null };
  assert.equal(isPilotCardEligible(getPilotCard('evolution_orbital_saw'), pilot, 'swarm'), true);
  assert.equal(isPilotCardEligible(getPilotCard('evolution_orbital_saw'),
    { points: { gunner: 6, rigger: 3 }, nodes: [], banked: 0, offer: null }, 'swarm'), false);
}));

test('pilot tree data is frozen', () => {
  assert.ok(Object.isFrozen(PILOT_BRANCHES));
  assert.ok(Object.isFrozen(PILOT_NODES));
  assert.ok(Object.isFrozen(PILOT_EVOLUTIONS));
  assert.ok(Object.isFrozen(PILOT_BEND_GROUPS));
  assert.ok(Object.isFrozen(PILOT_TIER_GATES));
  for (const node of PILOT_NODES) assert.ok(Object.isFrozen(node));
  for (const evo of PILOT_EVOLUTIONS) assert.ok(Object.isFrozen(evo));
});

test('draw rule: three distinct door-eligible cards for a fresh pilot, over many seeds', () => withAllCardsLive(() => {
  for (let seed = 1; seed <= 40; seed++) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    const cards = drawPilotOffer(harness.state);
    assert.ok(Array.isArray(cards) && cards.length === 3, `seed ${seed}: three cards`);
    assert.equal(new Set(cards).size, 3, `seed ${seed}: distinct`);
    for (const id of cards) {
      const card = getPilotCard(id);
      assert.ok(card, `seed ${seed}: ${id} is a real card`);
      assert.notEqual(card.branch, 'industry', `seed ${seed}: Swarm never offers Industry`);
      assert.notEqual(card.adventureOnly, true, `seed ${seed}: Swarm never offers Adventure-only nodes`);
    }
  }
}));

test('Swarm reserves the first post-round card only when a branch holds at least three points', () => {
  const gunnerNodes = ['gunner_steady_hands', 'gunner_hollow_point', 'gunner_drum'];
  for (const [ruleset, held, committed] of [
    ['swarm', 1, false], ['swarm', 2, false], ['swarm', 3, true], ['scored', 1, true],
  ]) {
    let otherBranchSeen = false;
    for (let seed = 1; seed <= 12; seed++) {
      const harness = boot(seed);
      const run = beginSwarm(harness, seed, ruleset);
      run.pilot = { points: { gunner: held }, nodes: gunnerNodes.slice(0, held), banked: 1, offer: null };
      harness.bus.emit('run:transitionRequested', {
        expectedPhase: 'active', nextPhase: 'draft', reason: 'test', tick: 0,
      });
      const cards = harness.state.run.pilot.offer.cards;
      assert.equal(new Set(cards).size, 3);
      const branch = getPilotCard(cards[0]).branch;
      if (committed) assert.equal(branch, 'gunner', `${ruleset}, seed ${seed}, ${held} points`);
      otherBranchSeen ||= branch !== 'gunner';
    }
    if (!committed) assert.ok(otherBranchSeen, `Swarm explores before commitment at ${held} points`);
  }
});

test('draw rule: the deepest branch and an untouched branch are both always on the table', () => withAllCardsLive(() => {
  const pilot = {
    points: { gunner: 4 },
    nodes: ['gunner_steady_hands', 'gunner_quick_vent', 'gunner_hollow_point', 'gunner_shred'],
    banked: 0,
    offer: null,
  };
  const untouched = new Set(['bruiser', 'rigger', 'conjurer', 'juggernaut', 'ghost']);
  for (let seed = 1; seed <= 40; seed++) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    harness.state.run.pilot = JSON.parse(JSON.stringify(pilot));
    const cards = drawPilotOffer(harness.state);
    assert.equal(cards.length, 3, `seed ${seed}: three cards`);
    assert.ok(
      cards.some((id) => id.startsWith('gunner_')),
      `seed ${seed}: commitment pays — a card from the deepest branch (gunner) is offered`,
    );
    assert.ok(
      cards.some((id) => untouched.has(getPilotCard(id).branch)),
      `seed ${seed}: a pivot stays possible — a card from an untouched branch is offered`,
    );
  }
}));

test('draw rule: a capstone appears only once its branch holds 5 points', () => withAllCardsLive(() => {
  const at = (points, nodes) => ({ points, nodes, banked: 0, offer: null });
  const bruiserFour = ['bruiser_heavy_slugs', 'bruiser_stagger', 'bruiser_cue_sight', 'bruiser_billiards'];
  for (let seed = 1; seed <= 40; seed++) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    harness.state.run.pilot = at({ bruiser: 4 }, bruiserFour);
    for (const id of drawPilotOffer(harness.state)) {
      assert.notEqual(id, 'bruiser_newtons_cradle', `seed ${seed}: capstone stays shut at 4 held`);
    }
  }
  let cradleSeen = 0;
  let goldThreadSeen = false;
  for (let seed = 1; seed <= 40; seed++) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    harness.state.run.pilot = at({ bruiser: 5 }, [...bruiserFour, 'bruiser_pass_it_on']);
    for (const id of drawPilotOffer(harness.state)) {
      const card = getPilotCard(id);
      if (card.tier === 'capstone') assert.ok(harness.state.run.pilot.points[card.branch] >= 5, 'capstones only from branches holding 5');
      if (id === 'bruiser_newtons_cradle') cradleSeen++;
      if (id === 'gunner_gold_thread') goldThreadSeen = true;
    }
  }
  assert.ok(cradleSeen > 0, 'a capstone is dealt at least once once its branch holds 5');
  // Owner 12-08: under Swarm the ranked Pierce card replaces Gold Thread, so the Guns capstone is never dealt there.
  assert.equal(goldThreadSeen, false, 'Swarm no longer deals Gold Thread (ranked Pierce replaces it)');
}));

test('draw rule: Swarm never deals Ricochet or Gold Thread, even to a deep Guns pilot', () => withAllCardsLive(() => {
  // The capstone test above holds Knockback points, so with zero Guns points it can never be dealt
  // Gold Thread in the first place. This pilot holds the Guns branch five deep, where both cards
  // would be eligible (Ricochet at tier 3, Gold Thread at the capstone), so only the Swarm filter
  // at src/systems/runSession.js:961 keeps them out of the hand.
  const gunsFive = [
    'gunner_steady_hands', 'gunner_hollow_point', 'gunner_drum', 'gunner_spin_up', 'gunner_execution',
  ];
  for (let seed = 1; seed <= 40; seed++) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    harness.state.run.pilot = { points: { gunner: 5 }, nodes: gunsFive.slice(), banked: 0, offer: null };
    for (const id of drawPilotOffer(harness.state)) {
      assert.notEqual(id, 'gunner_ricochet', `seed ${seed}: Swarm never deals Ricochet`);
      assert.notEqual(id, 'gunner_gold_thread', `seed ${seed}: Swarm never deals Gold Thread`);
    }
  }
}));

test('draw rule: an evolution needs both branches at 4', () => withAllCardsLive(() => {
  const at = (points, nodes) => ({ points, nodes, banked: 0, offer: null });
  const gunnerFour = ['gunner_steady_hands', 'gunner_hollow_point', 'gunner_drum', 'gunner_spin_up'];
  const riggerFour = ['rigger_long_reel', 'rigger_quick_latch', 'rigger_hummingbird', 'rigger_crane'];
  for (let seed = 1; seed <= 40; seed++) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    harness.state.run.pilot = at({ gunner: 4, rigger: 3 }, [...gunnerFour, ...riggerFour.slice(0, 3)]);
    for (const id of drawPilotOffer(harness.state)) {
      assert.ok(!id.startsWith('evolution_'), `seed ${seed}: no evolution card at 4 + 3 — got ${id}`);
    }
  }
  let orbitalSawSeen = false;
  for (let seed = 1; seed <= 60; seed++) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    harness.state.run.pilot = at({ gunner: 4, rigger: 4 }, [...gunnerFour, ...riggerFour]);
    for (const id of drawPilotOffer(harness.state)) {
      if (id === 'evolution_orbital_saw') orbitalSawSeen = true;
    }
  }
  assert.equal(orbitalSawSeen, true, 'Orbital Saw can appear once both branches hold 4');
}));

// ---------------------------------------------------------------------------
// CX-144 — choosing the three. Rule 2: a different branch that partners the live build.
// Rule 3: the wild slot leans to the verbs the run has not used, not to invested points.
// ---------------------------------------------------------------------------

test('CX-144 rule 2: the partner table is the named evolutions, and live hardware names its branches', () => {
  // The two-branch builds in CX-022's table, read from PILOT_EVOLUTIONS: Orbital Saw (Guns +
  // Line), Wrecking Ball (Knockback + Line), Freight Train (Ramming + Line), Meteor Shower
  // (Powers + Guns), Black Hole (Powers + Stealth), and fh2-x-god-deck's Pile Driver (Ramming +
  // Powers). Slingshot (Line + Powers) was a release push the 2026-12-13 Rope ruling cut, so the
  // Line and Powers no longer partner.
  assert.deepEqual(PILOT_BUILD_PARTNERS.gunner, ['rigger', 'conjurer'], 'Guns partners with Line and Powers');
  assert.deepEqual(PILOT_BUILD_PARTNERS.bruiser, ['rigger'], 'Knockback partners with Line');
  assert.deepEqual(PILOT_BUILD_PARTNERS.rigger, ['gunner', 'bruiser', 'juggernaut'], 'Line partners with Guns, Knockback and Ramming');
  assert.deepEqual(PILOT_BUILD_PARTNERS.conjurer, ['gunner', 'ghost', 'juggernaut'], 'Powers partner with Guns, Stealth and Ramming');
  assert.deepEqual(PILOT_BUILD_PARTNERS.juggernaut, ['rigger', 'conjurer'], 'Ramming partners with Line and Powers');
  assert.deepEqual(PILOT_BUILD_PARTNERS.ghost, ['conjurer'], 'Stealth partners with Powers');

  assert.deepEqual(pilotFittingBranchIds('wpn_pulse_laser_s'), ['gunner'], 'a plain gun is Guns');
  assert.deepEqual(pilotFittingBranchIds('mod_line_head_coupler'), ['rigger'], 'a Line head is Line');
  assert.deepEqual(pilotFittingBranchIds('mod_winch_hd'), ['rigger'], 'a winch is Line');
  assert.deepEqual(pilotFittingBranchIds('mod_ram_plate'), ['juggernaut'], 'a ram plate is Ramming');
  assert.deepEqual(pilotFittingBranchIds('mod_cloak_mk1'), ['ghost'], 'a cloak is Stealth');
  assert.deepEqual(pilotFittingBranchIds('field_well_standard'), ['conjurer'], 'a well field is Powers');
  assert.deepEqual(pilotFittingBranchIds('wpn_concussion_cannon_m'), ['bruiser', 'gunner'],
    'a concussion cannon is both a gun and a knockback tool');
  assert.deepEqual(pilotFittingBranchIds('mod_shield_booster_s'), [], 'defence is not a fighting style');

  assert.deepEqual([...pilotBuildBranchIds(null, ['wpn_pulse_laser_s'], [])], ['gunner'],
    'the live gun alone names the Guns build');
  assert.deepEqual([...pilotBuildBranchIds(null, ['mod_line_head_coupler', 'mod_winch_hd'], [])], ['rigger'],
    'the live line hardware alone names the Line build');
  assert.deepEqual([...pilotBuildBranchIds(null, [], [{ kind: 'weapon', defId: 'mod_ram_plate' }])], ['juggernaut'],
    'a run modifier note names the Ramming build');
  assert.deepEqual(pilotVerbBranchIds('Ram'), ['juggernaut'], 'the display verb Ram is the Ramming branch');
  assert.deepEqual(pilotVerbBranchIds('Reel'), ['rigger'], 'the display verb Reel is the Line branch');
  assert.deepEqual(pilotVerbBranchIds('Screen'), [], 'a defensive verb names no fighting style');
  assert.deepEqual([...pilotBuildBranchIds(null, [], [{ kind: 'weapon', defId: 'unknown_part', verb: 'Ram' }])],
    ['juggernaut'], 'a note with an unknown defId still counts its verb');
  assert.deepEqual([...pilotBuildBranchIds(null, [], [{ kind: 'evolution', defId: 'evolution_orbital_saw' }])],
    ['gunner', 'rigger'], 'a named evolution names both of its branches');

  assert.deepEqual(pilotSynergyBranches(new Set(['gunner'])), ['rigger', 'conjurer'],
    'a gun build is offered Line or Powers');
  assert.deepEqual(pilotSynergyBranches(new Set(['gunner', 'rigger'])), ['conjurer', 'bruiser', 'juggernaut'],
    'partners already used are not offered again');
  assert.deepEqual(pilotSynergyBranches(new Set()), [], 'a fresh pilot has no partner to lean on');

  assert.equal(pilotWildCardWeight(getPilotCard('gunner_drum'), new Set(['gunner'])), 1,
    'the invested branch keeps the base weight');
  assert.equal(pilotWildCardWeight(getPilotCard('rigger_long_reel'), new Set(['gunner'])), PILOT_WILD_UNUSED_BRANCH_WEIGHT,
    'an unused branch gets the wild nudge');
  assert.equal(pilotWildCardWeight(getPilotCard('evolution_orbital_saw'), new Set(['gunner', 'rigger'])),
    PILOT_WILD_UNUSED_BRANCH_WEIGHT, 'an evolution is a new build, not a fifth point in a branch');
  assert.equal(pilotWildCardWeight(null, new Set()), 0, 'no card, no weight');
});

test('CX-144 rule 2: a gun build always gets a Line or Powers card, over 120 seeds', () => withAllCardsLive(() => {
  const pilot = {
    points: { gunner: 4 },
    nodes: ['gunner_steady_hands', 'gunner_hollow_point', 'gunner_drum', 'gunner_spin_up'],
    banked: 1,
    offer: null,
  };
  for (let seed = 1; seed <= 120; seed += 1) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    harness.state.run.pilot = JSON.parse(JSON.stringify(pilot));
    fitLiveGear(harness, ['wpn_pulse_laser_s']);
    const cards = drawPilotOffer(harness.state);
    assert.equal(cards.length, 3, `seed ${seed}: three cards`);
    assert.equal(new Set(cards).size, 3, `seed ${seed}: no duplicates`);
    for (const id of cards) {
      const card = getPilotCard(id);
      assert.ok(card && isPilotCardEligible(card, pilot, 'swarm'), `seed ${seed}: ${id} is legal for this pilot`);
      assert.ok(!pilot.nodes.includes(id), `seed ${seed}: ${id} is not already taken`);
    }
    assert.equal(getPilotCard(cards[0]).branch, 'gunner', `seed ${seed}: rule 1 reserves the invested Guns branch`);
    const second = getPilotCard(cards[1]);
    assert.ok(second && ['rigger', 'conjurer'].includes(second.branch),
      `seed ${seed}: rule 2 must offer a different branch that partners the Guns build (Line or Powers), got ${cards[1]} (${second && second.branch})`);
    assert.notEqual(second.branch, 'gunner', `seed ${seed}: the partner is a different branch`);
    assert.ok(isPilotCardEligible(second, pilot, 'swarm'), `seed ${seed}: ${second.id} is legal for this pilot`);
    assert.ok(!pilot.nodes.includes(second.id), `seed ${seed}: ${second.id} is not already taken`);
  }
}));

test('CX-144 rule 2: a Powers build always gets a partner card (Guns, Stealth or Ramming), over 80 seeds', () => withAllCardsLive(() => {
  const pilot = {
    points: { conjurer: 4 },
    nodes: ['conjurer_quick_cast', 'conjurer_wide_bore', 'conjurer_implode', 'conjurer_heavy_shove'],
    banked: 1,
    offer: null,
  };
  for (let seed = 1; seed <= 80; seed += 1) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    harness.state.run.pilot = JSON.parse(JSON.stringify(pilot));
    const cards = drawPilotOffer(harness.state);
    assert.equal(cards.length, 3, `seed ${seed}: three cards`);
    assert.equal(getPilotCard(cards[0]).branch, 'conjurer', `seed ${seed}: rule 1 reserves the invested Powers branch`);
    const second = getPilotCard(cards[1]);
    assert.ok(second && ['gunner', 'ghost', 'juggernaut'].includes(second.branch),
      `seed ${seed}: rule 2 must offer a different branch that partners the Powers build (Guns, Stealth or Ramming), got ${cards[1]} (${second && second.branch})`);
    assert.ok(isPilotCardEligible(second, pilot, 'swarm'), `seed ${seed}: ${second.id} is legal for this pilot`);
    assert.ok(!pilot.nodes.includes(second.id), `seed ${seed}: ${second.id} is not already taken`);
  }
}));

test('CX-144 rule 2: live Line hardware leans the offer to a Line partner, over 80 seeds', () => withAllCardsLive(() => {
  // No pilot points at all: the only evidence of the player's build is the hardware fitted.
  for (let seed = 1; seed <= 80; seed += 1) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    harness.state.run.pilot = { points: {}, nodes: [], banked: 1, offer: null };
    fitLiveGear(harness, ['mod_line_head_coupler', 'mod_winch_hd']);
    const cards = drawPilotOffer(harness.state);
    assert.equal(cards.length, 3, `seed ${seed}: three cards`);
    const first = getPilotCard(cards[0]);
    assert.ok(first && ['gunner', 'bruiser', 'juggernaut'].includes(first.branch),
      `seed ${seed}: the Line build's partners are Guns, Knockback and Ramming, got ${cards[0]} (${first && first.branch})`);
    assert.notEqual(first.branch, 'rigger', `seed ${seed}: the partner is not the branch already fitted`);
  }
}));

test('CX-144 rule 2: a stripped module is history, not a current gun; the live fitting leads', () => withAllCardsLive(() => {
  const pilot = {
    points: { gunner: 4 },
    nodes: ['gunner_steady_hands', 'gunner_hollow_point', 'gunner_drum', 'gunner_spin_up'],
    banked: 1,
    offer: null,
  };
  for (let seed = 1; seed <= 80; seed += 1) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    harness.state.run.pilot = JSON.parse(JSON.stringify(pilot));
    // The run once fitted a winch; it now flies a plain gun. Rule 2 must read the current
    // fitting (Guns), not the old Line note, or the partner pool would widen to Knockback and
    // Ramming and the card would stop answering "what combines with my gun right now".
    harness.state.run.modifiers = [{ kind: 'weapon', verb: 'Reel', defId: 'mod_winch_hd', wave: 1 }];
    fitLiveGear(harness, ['wpn_pulse_laser_s']);
    const cards = drawPilotOffer(harness.state);
    assert.equal(cards.length, 3, `seed ${seed}: three cards`);
    assert.equal(getPilotCard(cards[0]).branch, 'gunner', `seed ${seed}: rule 1 reserves Guns`);
    const second = getPilotCard(cards[1]);
    assert.ok(second && ['rigger', 'conjurer'].includes(second.branch),
      `seed ${seed}: the current gun's partners are Line and Powers, got ${cards[1]} (${second && second.branch}); the stripped Line note must not widen the pool`);
  }
}));

test('CX-144 rule 3: the wild slot leans to unused verbs, not to the invested branch, over 200 seeds', () => withAllCardsLive(() => {
  const pilot = {
    points: { gunner: 4 },
    nodes: ['gunner_steady_hands', 'gunner_hollow_point', 'gunner_drum', 'gunner_spin_up'],
    banked: 1,
    offer: null,
  };
  const branchCounts = {};
  let gunnerWild = 0;
  for (let seed = 1; seed <= 200; seed += 1) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    harness.state.run.pilot = JSON.parse(JSON.stringify(pilot));
    fitLiveGear(harness, ['wpn_pulse_laser_s']);
    const cards = drawPilotOffer(harness.state);
    assert.equal(cards.length, 3, `seed ${seed}: three cards`);
    const wild = getPilotCard(cards[2]);
    assert.ok(wild, `seed ${seed}: the wild slot is a real card (${cards[2]})`);
    assert.ok(isPilotCardEligible(wild, pilot, 'swarm'), `seed ${seed}: wild card ${wild.id} is legal`);
    assert.ok(!pilot.nodes.includes(wild.id), `seed ${seed}: wild card ${wild.id} is not already taken`);
    if (wild.branch === 'gunner') gunnerWild += 1;
    branchCounts[wild.branch || 'evolution'] = (branchCounts[wild.branch || 'evolution'] || 0) + 1;
  }
  const unusedWild = 200 - gunnerWild;
  assert.ok(unusedWild >= 170,
    `the wild card must come from a branch the run has not used in at least 170 of 200 seeds; got ${unusedWild} unused and ${gunnerWild} invested (${JSON.stringify(branchCounts)})`);
  assert.ok(gunnerWild <= 30,
    `the invested Guns branch must not be the wild slot's lean; got ${gunnerWild} of 200 (${JSON.stringify(branchCounts)})`);
  const top = Object.entries(branchCounts).sort((a, b) => b[1] - a[1])[0];
  assert.notEqual(top[0], 'gunner', `the most frequent wild branch is ${top[0]}, never the branch already poured (${JSON.stringify(branchCounts)})`);
}));

test('CX-144 rule 3: a fitted verb counts as used, over 200 seeds', () => withAllCardsLive(() => {
  // Zero pilot points: only the fitted Line hardware says the Line verb is in use. The wild
  // cards must not lean back into Line just because it is a branch the player could invest in.
  let lineWild = 0;
  let otherWild = 0;
  for (let seed = 1; seed <= 200; seed += 1) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    harness.state.run.pilot = { points: {}, nodes: [], banked: 1, offer: null };
    fitLiveGear(harness, ['mod_line_head_coupler', 'mod_winch_hd']);
    const cards = drawPilotOffer(harness.state);
    assert.equal(cards.length, 3, `seed ${seed}: three cards`);
    assert.equal(new Set(cards).size, 3, `seed ${seed}: no duplicates`);
    for (const id of cards.slice(1)) {
      const card = getPilotCard(id);
      assert.ok(card && isPilotCardEligible(card, harness.state.run.pilot, 'swarm'),
        `seed ${seed}: wild card ${id} is legal`);
      if (card.branch === 'rigger') lineWild += 1;
      else otherWild += 1;
    }
  }
  assert.ok(otherWild >= 340,
    `fitted Line gear must count as used: wild cards from other verbs must dominate (got ${otherWild} other, ${lineWild} Line)`);
  assert.ok(lineWild <= 60,
    `the fitted Line branch must not be the wild slot's lean (got ${lineWild} Line of 400 wild cards)`);
}));

test('CX-144: the three rules stay deterministic with live gear', () => withAllCardsLive(() => {
  const play = () => {
    const harness = boot(909);
    beginSwarm(harness, 909);
    fitLiveGear(harness, ['mod_line_head_coupler', 'mod_winch_hd']);
    harness.state.run.pilot = {
      points: { gunner: 4 },
      nodes: ['gunner_steady_hands', 'gunner_hollow_point', 'gunner_drum', 'gunner_spin_up'],
      banked: 1,
      offer: null,
    };
    return [drawPilotOffer(harness.state), drawPilotOffer(harness.state)];
  };
  assert.deepEqual(play(), play(), 'same seed, same live gear, same two hands');
}));

function gunnerFourEvolutionFixture() {
  return ['gunner_steady_hands', 'gunner_quick_vent', 'gunner_hollow_point', 'gunner_spin_up',
    'rigger_long_reel', 'rigger_quick_latch', 'rigger_free_hand', 'rigger_hummingbird'];
}

test('draw rule: graceful with fewer than three eligible, and empty when nothing is', () => withAllCardsLive(() => {
  const harness = boot(5);
  beginSwarm(harness, 5);
  // Everything the Swarm door offers is taken: no card can be drawn — and an empty draw opens
  // NO offer (OVH-01a2 step 2): the pick stays banked, the offer stays null.
  harness.state.run.pilot = { points: {}, nodes: swarmNodeIds(), banked: 1, offer: null };
  assert.deepEqual(drawPilotOffer(harness.state), [], 'empty offer when nothing is eligible');
  assert.equal(harness.state.run.pilot.offer, null, 'an empty draw opens no offer');
  assert.equal(harness.state.run.pilot.banked, 1, 'the pick stays banked');
  // Exactly one eligible card comes back on its own.
  harness.state.run.pilot = {
    points: {},
    nodes: swarmNodeIds().filter((id) => id !== 'bruiser_stagger'),
    banked: 1,
    offer: null,
  };
  assert.deepEqual(drawPilotOffer(harness.state), ['bruiser_stagger']);
}));

test('the draw is deterministic for one seed', () => withAllCardsLive(() => {
  const pilot = () => ({ points: { gunner: 2 }, nodes: ['gunner_steady_hands', 'gunner_quick_vent'], banked: 2, offer: null });
  const series = () => {
    const harness = boot(99);
    beginSwarm(harness, 99);
    harness.state.run.pilot = pilot();
    const draws = [drawPilotOffer(harness.state)];
    draws.push(drawPilotOffer(harness.state));
    draws.push(drawPilotOffer(harness.state));
    return draws;
  };
  assert.deepEqual(series(), series(), 'identical seed and pilot draw identical offers, every draw');
}));

test('choose applies the card: point, node, banked − 1, offer cleared', () => withAllCardsLive(() => {
  const harness = boot(11);
  beginSwarm(harness, 11);
  harness.state.run.pilot = { points: {}, nodes: [], banked: 1, offer: null };
  const cards = drawPilotOffer(harness.state);
  const branch = getPilotCard(cards[0]).branch;
  assert.equal(choosePilotCard(harness.state, 0), true);
  // Every commit replaces state.run; read the live run at each step.
  assert.deepEqual(harness.state.run.pilot.points, { [branch]: 1 });
  assert.deepEqual(harness.state.run.pilot.nodes, [cards[0]]);
  assert.equal(harness.state.run.pilot.banked, 0);
  assert.equal(harness.state.run.pilot.offer, null);
  const chosen = named(harness.emitted, 'run:pilotCardChosen');
  assert.equal(chosen.length, 1);
  assert.equal(chosen[0].payload.nodeId, cards[0]);
  assert.equal(chosen[0].payload.branch, branch);
  // Bad indices and a missing offer change nothing.
  drawPilotOffer(harness.state);
  assert.equal(choosePilotCard(harness.state, 3), false);
  assert.equal(choosePilotCard(harness.state, -1), false);
  assert.equal(choosePilotCard(harness.state, '1'), false);
  harness.state.run.pilot.offer = null;
  assert.equal(choosePilotCard(harness.state, 0), false);
  assert.equal(named(harness.emitted, 'run:pilotCardChosen').length, 1);
}));

test('choose applies an evolution without granting branch points, and refuses a stale locked bend', () => withAllCardsLive(() => {
  const harness = boot(12);
  beginSwarm(harness, 12);
  harness.state.run.pilot = { points: { gunner: 5, rigger: 5 }, nodes: [], banked: 1,
    offer: { cards: ['evolution_orbital_saw'], rerolls: 0 } };
  assert.equal(choosePilotCard(harness.state, 0), true);
  assert.deepEqual(harness.state.run.pilot.points, { gunner: 5, rigger: 5 }, 'evolutions add no points');
  assert.deepEqual(harness.state.run.pilot.nodes, ['evolution_orbital_saw']);
  // A card the pilot cannot take is refused even if a stale offer still shows it.
  harness.state.run.pilot = { points: {}, nodes: [], banked: 1,
    offer: { cards: ['ghost_phantom'], rerolls: 0 } };
  assert.equal(choosePilotCard(harness.state, 0), false);
  assert.equal(harness.state.run.pilot.nodes.length, 0, 'nothing applied');
}));

test('reroll costs Scrap from the run purse, redraws, and refuses when broke', () => withAllCardsLive(() => {
  const harness = boot(13);
  beginSwarm(harness, 13);
  harness.bus.emit('run:awardRequested', { credits: 1000, xp: runXpForLevel(2), reason: 'test' });
  assert.equal(harness.state.run.pilot.banked, 1);
  // The level-up already dealt a hand (OVH-01a2); a direct owner draw replaces it.
  drawPilotOffer(harness.state);
  const firstOffer = harness.state.run.pilot.offer.cards;
  assert.equal(harness.state.run.pilot.offer.rerolls, 0);

  assert.equal(rerollPilotOffer(harness.state), true);
  assert.equal(harness.state.run.credits, 1000 - PILOT_REROLL_SCRAP);
  assert.equal(harness.state.run.pilot.offer.rerolls, 1);
  assert.equal(harness.state.run.pilot.offer.cards.length, 3);
  assert.equal(PILOT_REROLL_SCRAP, 150, 'the named starting price');
  assert.equal(named(harness.emitted, 'run:pilotOfferRerolled').length, 1);

  assert.equal(rerollPilotOffer(harness.state), true);
  assert.equal(harness.state.run.credits, 1000 - 2 * PILOT_REROLL_SCRAP);
  assert.equal(harness.state.run.pilot.offer.rerolls, 2);

  // Out of Scrap: refused without spending or touching the offer.
  harness.bus.emit('run:spendRequested', { credits: harness.state.run.credits, reason: 'drain' });
  const before = JSON.stringify(harness.state.run.pilot.offer);
  assert.equal(rerollPilotOffer(harness.state), false);
  assert.equal(harness.state.run.credits, 0);
  assert.equal(JSON.stringify(harness.state.run.pilot.offer), before);
  assert.equal(named(harness.emitted, 'run:pilotOfferRerolled').length, 2);
  assert.equal(named(harness.emitted, 'run:spendRejected').length, 1);
  // A first offer must exist before any reroll can be paid for.
  harness.state.run.pilot.offer = null;
  assert.equal(rerollPilotOffer(harness.state), false);

  // The redraw is real: over rerolls the offers cannot all be identical to the first.
  const seen = new Set([JSON.stringify(firstOffer)]);
  harness.bus.emit('run:awardRequested', { credits: 1000, reason: 'purse' });
  drawPilotOffer(harness.state);
  for (let i = 0; i < 4; i++) {
    assert.equal(rerollPilotOffer(harness.state), true);
    seen.add(JSON.stringify(harness.state.run.pilot.offer.cards));
  }
  assert.ok(seen.size > 1, 'rerolls redraw the table');
}));

test('reroll refuses without charging when nothing at all is eligible', () => withAllCardsLive(() => {
  const harness = boot(14);
  beginSwarm(harness, 14);
  harness.bus.emit('run:awardRequested', { credits: 500, reason: 'purse' });
  harness.state.run.pilot = { points: {}, nodes: swarmNodeIds(), banked: 1, offer: { cards: [], rerolls: 0 } };
  assert.equal(rerollPilotOffer(harness.state), false);
  assert.equal(harness.state.run.credits, 500, 'the redraw cannot produce a card, so it charges nothing');
}));

test('level-ups bank one pick each, and only runs that can level carry a pilot', (t) => {
  const harness = boot(15);
  beginSwarm(harness, 15);
  assert.deepEqual(harness.state.run.pilot, createPilotProgress(), 'a begun Swarm run carries a fresh pilot record');
  assert.equal(validateRunState(harness.state.run).ok, true);

  // fh2-feel-swarm-curve-19: the linear base/step pins (level 2 at 24 XP, level 4 at 138) are
  // replaced by the par-keyed table — level 2 at 15 XP (the fifth kill), level 3 at 108 (round 1's par).
  harness.bus.emit('run:awardRequested', { xp: runXpForLevel(2), reason: 'kill' });
  assert.equal(harness.state.run.level, 2);
  assert.equal(harness.state.run.pilot.banked, 1);
  const levelUps = named(harness.emitted, 'run:levelUp');
  assert.equal(levelUps.length, 1);
  assert.equal(levelUps[0].payload.banked, 1);

  // The rest of level 3's cost banks the second pick; a further 1 XP banks nothing.
  harness.bus.emit('run:awardRequested', { xp: runXpForLevel(3) - runXpForLevel(2), reason: 'kill' });
  assert.equal(harness.state.run.level, 3);
  assert.equal(harness.state.run.pilot.banked, 2);
  harness.bus.emit('run:awardRequested', { xp: 1, reason: 'kill' });
  assert.equal(harness.state.run.level, 3);
  assert.equal(harness.state.run.pilot.banked, 2);
  assert.equal(named(harness.emitted, 'run:levelUp').length, 2);

  // A big award crossing two levels banks both picks at once (level 5 costs 331 total).
  harness.bus.emit('run:awardRequested', { xp: runXpForLevel(5) - harness.state.run.xp, reason: 'boss' });
  assert.equal(harness.state.run.level, 5);
  assert.equal(harness.state.run.pilot.banked, 4);
  assert.equal(named(harness.emitted, 'run:levelUp').length, 3);
  t.diagnostic(`curve: level 2 at ${runXpForLevel(2)} xp, level 4 at ${runXpForLevel(4)} xp`);

  // Adventure never levels here: no pilot record, awards refused, envelope still valid.
  const adventure = boot(16);
  adventure.bus.emit('run:beginRequested', { kind: 'adventure', seed: 3 });
  assert.equal('pilot' in adventure.state.run, false);
  adventure.bus.emit('run:awardRequested', { credits: 10, xp: 10, reason: 'nope' });
  assert.equal(adventure.state.run.xp, 0);
  assert.equal(validateRunState(adventure.state.run).ok, true);
  assert.equal(drawPilotOffer(adventure.state), null, 'the draw refuses a run that cannot level');
  // Exit-to-menu tears the run down to the fresh adventure envelope — pilot and all.
  adventure.bus.emit('game:exitToMenu', {});
  assert.equal('pilot' in adventure.state.run, false);
  assert.equal(validateRunState(adventure.state.run).ok, true);
});

test('run state: the pilot record validates, and rejects malformed offers', () => {
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 1 });
  run.phase = 'active';
  run.pilot = createPilotProgress();
  assert.equal(validateRunState(run).ok, true, 'absent pilot stays optional');
  delete run.pilot;
  assert.equal(validateRunState(run).ok, true);
  run.pilot = { points: { gunner: 2, rigger: 0 }, nodes: ['gunner_shred'], banked: 1,
    offer: { cards: ['gunner_drum', 'ghost_decoy'], rerolls: 3 } };
  assert.equal(validateRunState(run).ok, true);
  for (const bad of [
    { points: 3, nodes: [], banked: 0, offer: null },
    { points: {}, nodes: 'gunner_shred', banked: 0, offer: null },
    { points: { gunner: 1.5 }, nodes: [], banked: 0, offer: null },
    { points: {}, nodes: [7], banked: 0, offer: null },
    { points: {}, nodes: [], banked: -1, offer: null },
    { points: {}, nodes: [], banked: 0, offer: { cards: ['a', 'b', 'c', 'd'], rerolls: 0 } },
    { points: {}, nodes: [], banked: 0, offer: { cards: ['a'], rerolls: -1 } },
    { points: {}, nodes: [], banked: 0, offer: 'x' },
    { points: {}, nodes: [], banked: 0, offer: null, bogus: true },
  ]) {
    run.pilot = bad;
    assert.equal(validateRunState(run).ok, false, JSON.stringify(bad));
  }
});

test('query API: pilotHas / pilotPoints are the only way systems read the tree', () => {
  const harness = boot(17);
  beginSwarm(harness, 17);
  const run = harness.state.run;
  run.pilot = { points: { gunner: 3 }, nodes: ['gunner_steady_hands', 'evolution_orbital_saw'], banked: 0, offer: null };
  assert.equal(pilotPoints(harness.state, 'gunner'), 3);
  assert.equal(pilotPoints(harness.state, 'rigger'), 0);
  assert.equal(pilotPoints(harness.state, 'nope'), 0);
  assert.equal(pilotHas(harness.state, 'gunner_steady_hands'), true);
  assert.equal(pilotHas(harness.state, 'evolution_orbital_saw'), true);
  assert.equal(pilotHas(harness.state, 'gunner_drum'), false);
  // Absent or malformed pilot records read as zero/false, never throw.
  // A live Swarm run without its own record never reads the Adventure record.
  const bare = { run: { kind: 'survival', phase: 'active' }, player: { pilot: { points: { gunner: 9 }, nodes: ['gunner_steady_hands'] } } };
  assert.equal(pilotPoints(bare, 'gunner'), 0);
  assert.equal(pilotHas(bare, 'gunner_steady_hands'), false);
  assert.equal(pilotPoints(null, 'gunner'), 0);
  assert.equal(pilotHas(null, 'gunner_steady_hands'), false);
  // pilotCardWeight still reads branch investment (and an evolution's both prerequisites); it
  // is no longer the wild slot's lean — CX-144 rule 3 uses pilotWildCardWeight above.
  assert.equal(pilotCardWeight(getPilotCard('gunner_drum'), run.pilot), 4);
  assert.equal(pilotCardWeight(getPilotCard('ghost_cloak'), run.pilot), 1);
  assert.equal(pilotCardWeight(getPilotCard('evolution_wrecking_ball'), run.pilot), 1, 'uninvested prerequisites weigh nothing extra');
  assert.equal(pilotDoorForRun(run), 'swarm');
  assert.equal(pilotDoorForRun(createRunState()), 'adventure');
});

test('card sentences are player language: no internal ids or document references', () => {
  for (const node of PILOT_NODES) {
    assert.doesNotMatch(node.text, /twin_bridle|§|\b03\s*§|\bhead,?\s*\d/i,
      `${node.id} leaks an internal name or doc reference: ${node.text}`);
  }
  assert.equal(getPilotCard('rigger_second_line'), null, 'Second Line replaced the rope instead of adding one: cut');
  for (const node of [...PILOT_NODES, ...PILOT_EVOLUTIONS]) {
    assert.doesNotMatch(node.text, /ANCHOR|\brope\b|\bRig\b|\d+\s*%/, `${node.id}: plain words, no bare percentage: ${node.text}`);
  }
});

test('the swarm door never offers the work branches; Adventure offers all nine', () => withAllCardsLive(() => {
  const swarmPilot = { points: {}, nodes: [], banked: 0, offer: null };
  for (const card of eligiblePilotCards(swarmPilot, 'swarm')) {
    assert.ok(!['trader', 'prospector', 'builder'].includes(card.branch), `Swarm never offers ${card.id}`);
  }
  const maxed = { points: { gunner: 9, bruiser: 9, rigger: 9, conjurer: 9, juggernaut: 9, ghost: 9 }, nodes: ['ghost_cloak'], banked: 0, offer: null };
  const adventureEligible = eligiblePilotCards(maxed, 'adventure').map((card) => card.id);
  for (const id of ['trader_long_memory', 'ghost_vanish', 'gunner_gold_thread', 'builder_foundations', 'prospector_deep_bite']) {
    assert.ok(adventureEligible.includes(id), `adventure offers ${id}`);
  }
}));

// ---------------------------------------------------------------------------
// The XP curve against the LIVE payouts (OVH-01a #2; fh2-feel-swarm-curve-19 replaced the old
// linear formula and its checkpoints — "level 6 at the end of round 3" under base 24/step 22 —
// with the par-keyed table). The shipped Swarm award sites pay more than the design's
// starting table: survivalRewards awards killXpFor(victim.data.level), which is
// 3 XP on every Swarm body because swarmLevel() is 1 at every wave, and swarmMode's swarmRewards
// pays 64 + 14 × wave for the clear. The table is keyed to THAT income (swarmCourseCast's
// swarmParXpThroughRound mirrors it), not the unwired table.
// ---------------------------------------------------------------------------

const LIVE_ROUND_SECONDS = 40; // 04 §1: thirty rounds inside 20–25 min
const LIVE_FIRST_KILL_S = 2;
const LIVE_LAST_KILL_S = 32; // the last body of a round lands by 32 s

/** What one round pays on the live Swarm route: its quota in kills, then the clear purse. */
function liveRoundIncome(wave) {
  const kills = swarmCourseQuota(wave);
  return { kills, killXp: kills * killXpFor(swarmLevel(wave)), clearXp: swarmRewards(wave).xp };
}

/** The moments the round's quota bodies die: evenly paced between 2 s and 32 s. */
function liveKillTimes(wave) {
  const { kills } = liveRoundIncome(wave);
  const out = [];
  for (let k = 0; k < kills; k += 1) {
    out.push(LIVE_FIRST_KILL_S + (kills <= 1 ? 0
      : (LIVE_LAST_KILL_S - LIVE_FIRST_KILL_S) * k / (kills - 1)));
  }
  return out;
}

/** Cumulative-XP events [seconds, total] for a run of `rounds`, from the live award amounts. */
function liveXpEvents(rounds) {
  const events = [];
  let total = 0;
  for (let round = 1; round <= rounds; round += 1) {
    const t0 = (round - 1) * LIVE_ROUND_SECONDS;
    const income = liveRoundIncome(round);
    for (const t of liveKillTimes(round)) events.push([t0 + t, (total += killXpFor(swarmLevel(round)))]);
    events.push([t0 + LIVE_ROUND_SECONDS, (total += income.clearXp)]);
  }
  return events;
}

function liveXpAt(events, time) {
  let xp = 0;
  for (const [t, total] of events) {
    if (t <= time) xp = total;
    else break;
  }
  return xp;
}

test('XP curve holds the fh2-feel-swarm-curve-19 checkpoints against the LIVE award sites', (t) => {
  // fh2-feel-swarm-curve-19 replaces the linear pins (base 24, step 22 — level 2 at 24 XP,
  // level 14 at the end of round 10) with the par-keyed table. PLAY-FIRST-PICK moved level 2 from
  // 54 XP to 15, five gun kills, so the first level lands during the first fight.
  assert.equal(runXpForLevel(2), 15, 'level 2 is five gun kills of round 1, not the clear purse');
  assert.equal(runXpForLevel(3), 108, 'new table: level 3 costs round 1 par income exactly');

  // The live income itself, pinned so a later award-site change cannot silently break the curve.
  assert.equal(swarmLevel(1), 1);
  assert.equal(killXpFor(1), 3, 'a Swarm body pays killXpFor(1)');
  const round1 = liveRoundIncome(1);
  assert.equal(round1.kills, 10, 'round 1 fields its cast of ten');
  assert.equal(round1.killXp, 30, 'ten bodies × 3 XP');
  assert.equal(round1.clearXp, 78, 'swarmRewards(1) = 64 + 14 — the clear purse carries the '
    + 'approved budgets\' round pacing (approved round budgets in swarmCourseCast.js, director 2026-11-20)');
  assert.equal(liveRoundIncome(2).kills, swarmCourseQuota(2));
  assert.equal(liveRoundIncome(10).clearXp, 64 + 14 * 10,
    'the purse keeps its 14-per-wave climb — approved round budgets in swarmCourseCast.js (director 2026-11-20)');

  const events = liveXpEvents(30);
  const atRoundEnd = (round) => liveXpAt(events, round * LIVE_ROUND_SECONDS);
  const levelAt = (round) => runLevelForXp(atRoundEnd(round));
  const crossing = events.find(([, xp]) => xp >= runXpForLevel(2))[0];

  // The arithmetic, printed for the receipt.
  t.diagnostic(`level 2 crossing: ${crossing.toFixed(2)} s into round 1 (the fifth body)`);
  for (const round of [1, 2, 3, 10, 15, 20, 30]) {
    t.diagnostic(`round ${round}: cumulative ${atRoundEnd(round).toFixed(0)} xp -> level ${levelAt(round)}`
      + ' (targets: 3 by 1, 4 by 2, 6 by 3, 13 by 10, 17 by 15, 20 by 20, 25 by 30)');
  }
  t.diagnostic(`end of round 10 income: ${atRoundEnd(10)} xp; level 13 costs ${runXpForLevel(13)},`
    + ` level 14 costs ${runXpForLevel(14)}`);

  // The fh2-feel-swarm-curve-19 checkpoints at par, against the live payouts. These replace the
  // old pins ("level 6 at the end of round 3" survives by coincidence of the new table;
  // "level 14 at the end of round 10" does not — god mode, 12 ranks = level − 1, lands at 13).
  assert.equal(Number(crossing.toFixed(2)), 15.33,
    'level 2 (15 XP) is crossed by round 1\'s fifth body, so the first level is earned mid-fight; '
    + 'the clear still pays level 3, so round 1 ends with two banked picks');
  const checkpoints = [[1, 3], [2, 4], [3, 6], [4, 7], [5, 8], [6, 9], [7, 10], [8, 11], [9, 12],
    [10, 13], [15, 17], [20, 20], [30, 25]];
  for (const [round, level] of checkpoints) {
    assert.equal(levelAt(round), level, `pinned: level ${level} at the end of round ${round} at par`);
  }
  assert.equal(atRoundEnd(10), 2088, 'pinned live income through round 10 — 226 budgeted bodies '
    + '× 3 XP plus the clear purses (approved round budgets in swarmCourseCast.js, director 2026-11-20)');
  assert.equal(atRoundEnd(30), 11166, 'pinned live income through round 30 at par');

  // Sanity for the curve function itself under the new table.
  assert.equal(runLevelForXp(runXpForLevel(9)), 9);
  assert.equal(runLevelForXp(runXpForLevel(9) - 1), 8);
});

// Owner ruling 12-08: the hand's rank-up slot and the opening +1 Shot.
test('ranked hand: the first hand always holds +1 Shot; later hands rank up something held', () => withAllCardsLive(() => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const harness = boot(seed);
    beginSwarm(harness, seed);
    harness.state.run.pilot = { points: {}, nodes: [], banked: 1, offer: null };
    const first = drawPilotOffer(harness.state);
    assert.equal(first.length, 3, `seed ${seed}: three cards`);
    assert.ok(first.includes('gunner_plus_shot'), `seed ${seed}: the first hand carries +1 Shot`);
    harness.state.run.pilot = {
      points: { bruiser: 1 }, nodes: ['bruiser_knockback'], banked: 1, offer: null,
    };
    const second = drawPilotOffer(harness.state);
    assert.ok(second.includes('bruiser_knockback'), `seed ${seed}: a held ranked card is dealt again to rank up`);
    assert.equal(new Set(second).size, second.length, `seed ${seed}: no duplicates in a hand`);
  }
}));

test('ranked hand: choosing a ranked card twice stacks two records and a branch point each', () => withAllCardsLive(() => {
  const harness = boot(3);
  beginSwarm(harness, 3);
  harness.state.run.pilot = { points: {}, nodes: [], banked: 2, offer: null };
  for (let pick = 1; pick <= 2; pick += 1) {
    harness.state.run.pilot.offer = { cards: ['gunner_plus_shot'], rerolls: 0 };
    assert.equal(choosePilotCard(harness.state, 0), true);
    assert.equal(harness.state.run.pilot.nodes.filter((id) => id === 'gunner_plus_shot').length, pick);
  }
  assert.equal(harness.state.run.pilot.points.gunner, 2);
}));

// fh2-x-god-deck — the ram x mind pair reaches a player on the live route: with the live node set
// (no test override), the pick that brings Powers to its fourth point deals the pair that just
// opened, and the card intent applies it, so the sim readers (pilotHas) switch on. Slingshot (rope x
// mind) is out of the live set: it was a push on Rope release, and the Rope no longer throws
// (owner ruling 2026-12-13).
test('fh2-x-god-deck: crossing Powers 4 beside Ramming 4 deals Pile Driver, and the pick applies it', () => {
  for (const [partner, partnerNodes, evolution] of [
    ['juggernaut', Array(4).fill('juggernaut_plating'), 'evolution_pile_driver'],
  ]) {
    for (let seed = 1; seed <= 12; seed += 1) {
      const harness = boot(seed);
      beginSwarm(harness, seed);
      harness.state.run.pilot = {
        points: { [partner]: 4, conjurer: 3 },
        nodes: [...partnerNodes, 'conjurer_wide_mind_rank', 'conjurer_wide_mind_rank', 'conjurer_strong_mind'],
        banked: 2,
        offer: { cards: ['conjurer_strong_mind'], rerolls: 0 },
      };
      Object.assign(harness.state.run, { phase: 'draft', wave: 2 }); // hands are answered at the break
      harness.bus.emit('run:pilotCardRequested', { index: 0 });
      assert.equal(harness.state.run.pilot.points.conjurer, 4, `seed ${seed}: the pick crosses Powers 4`);
      const cards = harness.state.run.pilot.offer && harness.state.run.pilot.offer.cards;
      assert.ok(cards && cards.includes(evolution), `seed ${seed}: the next hand deals ${evolution} (got ${cards})`);
      assert.equal(pilotHas(harness.state, evolution), false);
      harness.bus.emit('run:pilotCardRequested', { index: cards.indexOf(evolution) });
      assert.equal(pilotHas(harness.state, evolution), true, `seed ${seed}: taking the card switches ${evolution} on`);
    }
  }
});

// The Pilot Tree as pure frozen data (design/overhaul/06_PROGRESSION_AND_ECONOMY.md §2; rebuilt by
// the progression lead 2026-11-20 against the game as it plays today). No bus, no DOM, no RNG:
// eligibility and gates are pure functions of a pilot record; every random choice lives in the run
// owner (runSession.drawPilotOffer) on state.rng, so a seed always draws the same offer.
//
// Shape, so nobody re-derives it from prose:
//  * Six combat branches shared by both doors (Guns, Knockback, Line, Powers, Ramming, Stealth) and
//    three work branches that exist only in Adventure (Trading, Mining, Building).
//  * Each node is one plain line a player feels within thirty seconds. A node whose effect is not
//    in the build is not in this table (the old placeholders — the fifteen power bends, Second Line,
//    Free Hand, Deep Cast after powers began firing on the press, Unstoppable, Dozer Blade, the Ghost
//    nodes with no effect — were cut on 2026-11-20).
//  * Tier gates (06 §2.1): tier 2 opens at 2 points in the branch, tier 3 at 4, the capstone at 6,
//    counting the point in hand — so a tier-2 card appears with 1 point held, tier 3 with 3, the
//    capstone with 5. Every combat branch holds at least five non-capstone nodes, so every capstone
//    is reachable (pinned by test/progression-tree-reach.test.mjs).
//  * Evolutions are named builds across two branches: one opens when BOTH branches hold 4 points
//    (tier 3 reached in each). They join the pilot's node list but grant no branch point.
//  * The pilot record a node reads is resolved in ONE place (activePilotRecord): a Swarm run reads
//    its own run.pilot (it dies with the run); Adventure reads the saved state.player.pilot.

import { counted } from '../core/numberFormat.js';
import { pilotLiveNodeIds } from './pilotLive.js';

function snake(name) {
  return name.replace(/['’]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function branchNodes(branch, rows) {
  return rows.map((row) => {
    const [tier, name, text, extra] = row;
    return Object.freeze({
      id: (extra && extra.id) || `${branch}_${snake(name)}`,
      branch,
      tier,
      name,
      text,
      ...(extra || {}),
    });
  });
}

// Branch NAMES are what a stranger reads on a card, the tree and Run Over: plain, short words for
// the fighting style (director ruling, 2026-11-20). Ids stay the code's own (saves, tests, effects).
// Card NAMES stay too (DEMO-SWARM-WORDS-1): a node's id is snaked from its name (branchNodes
// above), so renaming a card would orphan saved pilots and the live set. The rewrite lives in
// each card's one line — same mechanics, said in the pilot's own hands.
export const PILOT_BRANCHES = Object.freeze([
  Object.freeze({ id: 'gunner', name: 'Guns', motto: 'nothing survives the stream' }),
  Object.freeze({ id: 'bruiser', name: 'Knockback', motto: 'one shot and he\'s across the room, through his friends' }),
  Object.freeze({ id: 'rigger', name: 'Line', motto: 'grab it, swing it, throw it' }),
  Object.freeze({ id: 'conjurer', name: 'Powers', motto: 'one press and the whole field moves' }),
  Object.freeze({ id: 'juggernaut', name: 'Ramming', motto: 'I don\'t dodge. I\'m the obstacle.' }),
  Object.freeze({ id: 'ghost', name: 'Stealth', motto: 'they never saw which way it came from' }),
  Object.freeze({ id: 'trader', name: 'Trading', motto: 'buy the rumour, sell the news', adventureOnly: true }),
  Object.freeze({ id: 'prospector', name: 'Mining', motto: 'the pick of the rock', adventureOnly: true }),
  Object.freeze({ id: 'builder', name: 'Building', motto: 'a yard that runs while you fly', adventureOnly: true }),
]);

// Points held in the branch (plus the point in hand) at which each tier opens — 06 §2.1.
export const PILOT_TIER_GATES = Object.freeze({ 1: 0, 2: 2, 3: 4, capstone: 6 });

// Evolution admission: the pilot's total point floor, and the points BOTH of an evolution's
// branches must hold (tier 3 reached in each).
export const PILOT_EVOLUTION_TOTAL_POINTS_FLOOR = 8;
export const PILOT_EVOLUTION_BRANCH_POINTS = 4;

// OVH-01b: re-rolling the dealt hand costs Scrap from the run purse (04 §3, starting price;
// tune by play). The constant lives here, not in the sim-side run owner, so the card UI can
// price a re-roll without pulling the simulation bundle into the presentation layer.
export const PILOT_REROLL_SCRAP = 150;

const GUNNER = branchNodes('gunner', [
  [1, 'Steady Hands', 'Moving? Your shots still fly dead straight.'],
  [1, 'Hollow Point', 'Shield down? Your shots tear hull half again as fast.'],
  [2, 'Drum', 'Your heat bar is twice as long. Keep firing.'],
  [2, 'Spin-Up', 'Hold the trigger: rapid guns wind up near double in two seconds.'],
  [3, 'Execution', 'Last fifth of hull? Your next hit finishes it, in chunks.'],
  [3, 'Ricochet', 'Your bullets bounce once — off rock, off walls.'],
  ['capstone', 'Gold Thread', 'Every shot punches through the first two ships it hits.'],
]);

const BRUISER = branchNodes('bruiser', [
  [1, 'Heavy Slugs', 'Heavy guns knock what they hit about a third further.'],
  [1, 'Stagger', 'A hard knock stops them firing for a second.'],
  [1, 'Cue Sight', 'Your Impact gun\'s aim line previews the second bounce and hits rocks harder.'],
  [2, 'Billiards', 'Knock one flying: it kills the first enemy it meets, whatever its hull.'],
  [3, 'Pass It On', 'Your flying body knocks the next one flying too.'],
  [3, 'Wall Splat', 'Anything you knock into a wall or station dies.'],
  ['capstone', 'Newton\'s Cradle', 'A flying body stops and hands its speed on, five bodies deep.'],
]);

const RIGGER = branchNodes('rigger', [
  [1, 'Long Reel', 'Your Line reaches half again as far.'],
  [1, 'Quick Latch', 'Up close, your Line grabs the instant you press.'],
  [2, 'Sweet Spot', 'The lit window lasts twice as long; throws inside leave faster.'],
  [2, 'Hummingbird', 'Orbiting an anchor, your ship moves and fires a third faster.'],
  [2, 'Crane', 'On your Line, everything hits twice as heavy.'],
  [3, 'Whip Snap', 'Throw mid-whip and it leaves half again as fast.'],
  ['capstone', 'Hurricane', 'Anything you throw with the Line leaves twice as fast.'],
]);

const CONJURER = branchNodes('conjurer', [
  [1, 'Quick Cast', 'Every power comes back a quarter sooner.'],
  [1, 'Wide Bore', 'Every power reaches further and covers more ground.'],
  [2, 'Implode', 'Pull becomes a small, fierce well — triple strength, packed tight.'],
  [2, 'Heavy Shove', 'Shove throws with twice the force.'],
  [2, 'Vortex', 'Pull becomes a wide swirling maelstrom — half again as wide, twice as long.'],
  [2, 'Shockwave', 'Shove sweeps nearly twice as wide and recharges a quarter faster.', { id: 'conjurer_shove_wave' }],
  [3, 'Echo', 'Pull, Shove and Bomb echo: half strength, half a second later.'],
  [3, 'Combo', 'Two powers on one body in two seconds? It blows up.'],
  [3, 'Deep Scoop', 'Your Plow catches half again as many rocks and holds them tighter.', { id: 'conjurer_plow_scoop' }],
  [3, 'High Sluice', 'Your Plow fires its captured load half again as fast and handles heavier rock.', { id: 'conjurer_plow_sluice' }],
  ['capstone', 'Landslide', 'The Plow holds double, hauls heavier rock, scoops enemies no heavier than you, fires double-fast.', { id: 'conjurer_avalanche' }],
]);

const JUGGERNAUT = branchNodes('juggernaut', [
  [1, 'Ram Plate', 'Slow, nose-on bumps never hurt you.'],
  [1, 'Ballast', 'Your ship is a third heavier: you win every shoving match.'],
  [1, 'Thick Skin', 'Four quiet seconds and your armour grows back.'],
  [2, 'Snowplow', 'Ram any enemy no heavier than you at speed — it dies, pieces flying ahead.', { id: 'juggernaut_snowplough' }],
  [2, 'Run-Up', 'Hold boost: your top speed climbs to double.'],
  [2, 'Shoulder Check', 'Boost into them: knocked away like a Thump hit.'],
  [3, 'Last Stand', 'Hull nearly gone? Every ram you land repairs you.'],
  [3, 'Dozer Blade', 'While boosting, your Plow wedge rides your bow automatically.'],
  ['capstone', 'Juggernaut', 'Above cruise speed, nothing you hit hurts you, and everything you hit takes double.'],
]);

// Stealth's root is the cloak itself: taking it gives the ship a cloak on V (no module needed).
const GHOST = branchNodes('ghost', [
  [1, 'Cloak', 'Go dark (V): they lose you and hunt your wake. A shot or hull hit drops it.'],
  [1, 'Cold Drift', 'Coast dark and your ring halves — slip past them.', { needs: 'ghost_cloak' }],
  [2, 'Ambush', 'First shots from the dark hit three times as hard.', { needs: 'ghost_cloak' }],
  [2, 'Deep Shroud', 'Your cloak drains half as fast and charges twice as fast.', { needs: 'ghost_cloak' }],
  [3, 'Vanish', 'Kill within a second of firing and you\'re dark again.', { needs: 'ghost_cloak' }],
  ['capstone', 'Phantom', 'Firing keeps you dark — each shot only flashes you.', { needs: 'ghost_cloak' }],
]);

// The work branches: Adventure only (ruling R21 — each rung of the ladder is its own game).
const TRADER = branchNodes('trader', [
  [1, 'Long Memory', 'Price charts show twice as much history.'],
  [1, 'Market Sense', 'Price charts name what a market is doing and for how long: "Climbing for 12 min".'],
  [1, 'Best Buyer', 'Anything in your hold shows the best price you know for it, and where.'],
  [2, 'Soft Hands', 'Your own trades dent local prices half as hard - good routes last longer.'],
  [2, 'Quick Turn', 'Station docking repairs and refuel cost a third less.', { id: 'trader_quick_turn' }],
  [3, 'House Terms', 'Station trading fees drop by a third on every buy and sell.', { id: 'trader_broker_margin' }],
  [3, 'Bulk Ledger', 'Buying or selling 10 or more units at once earns a small break on every unit.', { id: 'trader_bulk_ledger' }],
  ['capstone', 'Golden Route', 'Trade profits pay half again as much experience and surface route tips across charted sectors.'],
]);

const PROSPECTOR = branchNodes('prospector', [
  [1, 'Steady Beam', 'Your mining laser pulls twice the share of good ore and less of the slag.'],
  [1, 'Deep Bite', 'Your mining laser cuts through rock half again as fast.'],
  [1, 'Ore Magnet', 'Loose ore drifts to your ship from twice as far, even with no tractor fitted.'],
  [2, 'Nimble Rig', 'Your asteroid rover moves a quarter faster through tunnels and cools faster.', { id: 'prospector_quick_rover' }],
  [2, 'Clean Cut', 'Your mining laser builds a third less heat on sustained cuts.', { id: 'prospector_clean_cut' }],
  [3, 'Core Assay', 'Cockpit scans reveal full vein richness and pull a quarter more ore from deep seams.', { id: 'prospector_deep_assay' }],
  [3, 'Seam Sense', 'Staying locked on a rich seam ramps ore yield up to a third higher.', { id: 'prospector_seam_sense' }],
  ['capstone', 'Motherlode', 'Every mined rock yields a third more ore and resists head heat on tough rock.'],
]);

const BUILDER = branchNodes('builder', [
  [1, 'Foundations', 'Your claims can build the Gas Tap, the Auto-Bore Head and the Fabricator.'],
  [1, 'Tight Packing', 'Your claims can build the Capacitor Bank, the Coolant Condenser and the Charge Press.', { needs: 'builder_foundations' }],
  [1, 'Yard Hand', 'Your claims can build the Pillar Brace, the Mass Driver, the Lattice Synthesizer and the Vein Exciter.', { needs: 'builder_tight_packing' }],
  [2, 'Flush Seams', 'Claim machines touching rock or ore veins gain a quarter extra adjacency output.', { id: 'builder_tight_seams' }],
  [2, 'Field Kit', 'Claiming a rock and building yard modules costs a fifth less.', { id: 'builder_field_kit' }],
  [3, 'Drone Wing', 'Each claimed rock supports an extra transport drone slot with a fifth less upkeep.'],
  [3, 'Hardened Pads', 'Your claim defense batteries hit half again as hard and repair yards twice as fast.', { id: 'builder_hardened_pads' }],
  ['capstone', 'Foreman', 'Your yards store half again as much stock and take half as much wear from raids.'],
]);

export const PILOT_NODES = Object.freeze([
  ...GUNNER, ...BRUISER, ...RIGGER, ...CONJURER, ...JUGGERNAUT, ...GHOST,
  ...TRADER, ...PROSPECTOR, ...BUILDER,
]);

// The evolutions: named builds a player can describe, each opened by two branches at 4 points.
export const PILOT_EVOLUTIONS = Object.freeze([
  Object.freeze({ id: 'evolution_orbital_saw', kind: 'evolution', name: 'Orbital Saw', build: 'a light hull swinging on the Line, sawing with its guns', text: 'On the Line, every shot goes through every ship in its path.', requires: Object.freeze(['gunner', 'rigger']) }),
  Object.freeze({ id: 'evolution_wrecking_ball', kind: 'evolution', name: 'Wrecking Ball', build: 'everything you hit becomes the next shot', text: 'Anything you knock or throw flying keeps killing — never stops at the first enemy.', requires: Object.freeze(['bruiser', 'rigger']) }),
  Object.freeze({ id: 'evolution_freight_train', kind: 'evolution', name: 'Freight Train', build: 'a heavy ram that tows and smashes', text: 'Whatever you tow smashes like a ram: it kills any enemy no heavier than you.', requires: Object.freeze(['juggernaut', 'rigger']) }),
  Object.freeze({ id: 'evolution_meteor_shower', kind: 'evolution', name: 'Meteor Shower', build: 'a bulldozer that shoots its own wall of rock', text: 'Rocks fired from the Plow kill every enemy they hit — and keep going.', requires: Object.freeze(['conjurer', 'gunner']) }),
  Object.freeze({ id: 'evolution_black_hole', kind: 'evolution', name: 'Black Hole', build: 'a ghost that leaves a trap where it vanished', text: 'Going dark leaves a strong Pull well where you stood. The pack falls in.', requires: Object.freeze(['conjurer', 'ghost']) }),
]);

// The fifteen power bends were cut (2026-11-20): none had an effect in the build. The export stays
// (empty) so the lock machinery below keeps one code path if bends return as real nodes.
export const PILOT_BEND_GROUPS = Object.freeze([
  Object.freeze({ id: 'bend_pull', power: 'pull', bends: Object.freeze(['conjurer_implode', 'conjurer_vortex']) }),
  Object.freeze({ id: 'bend_shove', power: 'shove', bends: Object.freeze(['conjurer_heavy_shove', 'conjurer_shove_wave']) }),
  Object.freeze({ id: 'bend_plow', power: 'rig', bends: Object.freeze(['conjurer_plow_scoop', 'conjurer_plow_sluice']) }),
]);

const NODE_BY_ID = new Map(PILOT_NODES.map((node) => [node.id, node]));
const EVOLUTION_BY_ID = new Map(PILOT_EVOLUTIONS.map((node) => [node.id, node]));
const BRANCH_BY_ID = new Map(PILOT_BRANCHES.map((branch) => [branch.id, branch]));
const BEND_SIBLINGS_BY_ID = new Map(PILOT_BEND_GROUPS.flatMap((group) => group.bends.map((id) => [
  id,
  Object.freeze(group.bends.filter((sibling) => sibling !== id)),
])));

/**
 * W3: the bend group a node belongs to — `{ groupId, power, siblings }` with the sibling ids
 * a pick would lock — or null for ordinary nodes. Pure data read for cards and the tree.
 */
export function pilotBendGroupFor(nodeId) {
  const group = PILOT_BEND_GROUPS.find((row) => row.bends.includes(nodeId));
  if (!group) return null;
  return Object.freeze({
    groupId: group.id,
    power: group.power,
    siblings: Object.freeze(group.bends.filter((id) => id !== nodeId)),
  });
}

/** One card record by id — a branch node or an evolution — or null. Pure. */
export function getPilotCard(id) {
  return NODE_BY_ID.get(id) || EVOLUTION_BY_ID.get(id) || null;
}

/** One branch record by id, or null. */
export function getPilotBranch(id) {
  return BRANCH_BY_ID.get(id) || null;
}

/** Which door's tree a run reads: Swarm runs get the six combat branches, Adventure all nine. */
export function pilotDoorForRun(run) {
  return run && run.kind === 'survival' ? 'swarm' : 'adventure';
}

function branchAvailableInDoor(branchId, door) {
  const branch = BRANCH_BY_ID.get(branchId);
  if (!branch) return false;
  return door === 'adventure' || !branch.adventureOnly;
}

function nodeAvailableInDoor(node, door) {
  if (door === 'adventure') return true;
  if (node.adventureOnly) return false;
  return branchAvailableInDoor(node.branch, door);
}

/**
 * THE one resolver every effect site reads through: the pilot record that is in force right now.
 * A live Swarm (or lab) run carries its own run.pilot, which dies with the run; an Adventure game
 * reads the saved state.player.pilot. A non-Adventure run never falls back to the Adventure record,
 * so a Swarm run started from an Adventure save cannot inherit its skills.
 */
export function activePilotRecord(state) {
  if (!state) return null;
  const run = state.run;
  if (run && run.pilot && typeof run.pilot === 'object' && !Array.isArray(run.pilot)) return run.pilot;
  if (run && run.kind && run.kind !== 'adventure' && run.phase && run.phase !== 'inactive') return null;
  const pilot = state.player && state.player.pilot;
  return pilot && typeof pilot === 'object' && !Array.isArray(pilot) ? pilot : null;
}

/** Points the active pilot holds in one branch. The query API for effect sites. */
export function pilotPoints(state, branchId) {
  const pilot = activePilotRecord(state);
  const value = pilot && pilot.points ? pilot.points[branchId] : undefined;
  return Number.isInteger(value) && value > 0 ? value : 0;
}

/** Whether the active pilot holds a node (branch node or evolution). The query API for effect sites. */
export function pilotHas(state, nodeId) {
  const pilot = activePilotRecord(state);
  const nodes = pilot ? pilot.nodes : null;
  return Array.isArray(nodes) && nodes.includes(nodeId);
}


/** Total points across branches (evolutions grant none and add none). */
export function pilotTotalPoints(pilot) {
  const points = pilot && pilot.points;
  if (!points || typeof points !== 'object') return 0;
  let total = 0;
  for (const branch of PILOT_BRANCHES) {
    const value = points[branch.id];
    if (Number.isInteger(value) && value > 0) total += value;
  }
  return total;
}

/** The branch with the most held points (first in branch order on a tie), or null at zero points. */
export function deepestPilotBranch(pilot, door) {
  let deepest = null;
  let deepestPoints = 0;
  for (const branch of PILOT_BRANCHES) {
    if (!branchAvailableInDoor(branch.id, door)) continue;
    const held = pilot && Number.isInteger(pilot.points?.[branch.id]) ? pilot.points[branch.id] : 0;
    if (held > deepestPoints) { deepest = branch.id; deepestPoints = held; }
  }
  return deepest;
}

/** Branches the door offers that hold no points yet. */
export function untouchedPilotBranches(pilot, door) {
  const out = [];
  for (const branch of PILOT_BRANCHES) {
    if (!branchAvailableInDoor(branch.id, door)) continue;
    const held = pilot && Number.isInteger(pilot.points?.[branch.id]) ? pilot.points[branch.id] : 0;
    if (held === 0) out.push(branch.id);
  }
  return out;
}

/** Bend ids locked for the run by a taken sibling (06 §2.1: one bend per power). */
export function lockedPilotNodeIds(pilot) {
  const taken = new Set(Array.isArray(pilot?.nodes) ? pilot.nodes : []);
  const locked = new Set();
  for (const [id, siblings] of BEND_SIBLINGS_BY_ID) {
    if (!taken.has(id)) continue;
    for (const sibling of siblings) locked.add(sibling);
  }
  return locked;
}

function tierGate(tier) {
  const gate = PILOT_TIER_GATES[tier];
  return Number.isInteger(gate) ? gate : 1;
}

/** A single card's eligibility under the run's pilot record and door. Pure; used by draw and choose alike. */
export function isPilotCardEligible(card, pilot, door) {
  if (!card) return false;
  // OVH-01a2: a node joins the tree only when its effect is built and tested (pilotLive.js).
  if (!pilotLiveNodeIds().has(card.id)) return false;
  const taken = new Set(Array.isArray(pilot?.nodes) ? pilot.nodes : []);
  if (taken.has(card.id)) return false;
  if (lockedPilotNodeIds(pilot).has(card.id)) return false;
  if (card.kind === 'evolution') {
    if (pilotTotalPoints(pilot) < PILOT_EVOLUTION_TOTAL_POINTS_FLOOR) return false;
    return card.requires.every((branch) => (Number.isInteger(pilot?.points?.[branch]) ? pilot.points[branch] : 0) >= PILOT_EVOLUTION_BRANCH_POINTS);
  }
  if (!nodeAvailableInDoor(card, door)) return false;
  // A node that builds on another (Stealth's nodes all need the Cloak) waits for it.
  if (card.needs && !taken.has(card.needs)) return false;
  const held = Number.isInteger(pilot?.points?.[card.branch]) ? pilot.points[card.branch] : 0;
  return held + 1 >= tierGate(card.tier);
}

function heldIn(pilot, branchId) {
  return Number.isInteger(pilot?.points?.[branchId]) ? pilot.points[branchId] : 0;
}

/**
 * How a node stands for this pilot, in words the tree screen prints: 'taken', 'open' (could be
 * taken with a point in hand) or 'locked', with the one line that says what it needs.
 */
export function pilotNodeStanding(card, pilot, door) {
  if (!card) return { state: 'locked', needs: '' };
  const taken = Array.isArray(pilot?.nodes) && pilot.nodes.includes(card.id);
  if (taken) return { state: 'taken', needs: '' };
  if (card.kind === 'evolution') {
    const names = card.requires.map((b) => (BRANCH_BY_ID.get(b) || { name: b }).name);
    const short = card.requires.filter((b) => heldIn(pilot, b) < PILOT_EVOLUTION_BRANCH_POINTS);
    const needs = `Needs ${PILOT_EVOLUTION_BRANCH_POINTS} points in ${names[0]} and in ${names[1]}`;
    return { state: short.length ? 'locked' : (isPilotCardEligible(card, pilot, door) ? 'open' : 'locked'), needs };
  }
  if (!nodeAvailableInDoor(card, door)) return { state: 'locked', needs: 'Adventure only' };
  const branchName = (BRANCH_BY_ID.get(card.branch) || { name: card.branch }).name;
  if (card.needs && !(Array.isArray(pilot?.nodes) && pilot.nodes.includes(card.needs))) {
    const first = NODE_BY_ID.get(card.needs);
    return { state: 'locked', needs: `Needs ${first ? first.name : card.needs} first` };
  }
  // W3: one bend per power. A node locked because its sibling bend was taken says so in
  // plain words and names the taken sibling — the most specific lock reason wins over tier gates.
  const bend = pilotBendGroupFor(card.id);
  if (bend && lockedPilotNodeIds(pilot).has(card.id)) {
    const takenId = bend.siblings.find((id) => Array.isArray(pilot?.nodes) && pilot.nodes.includes(id));
    const takenNode = takenId && NODE_BY_ID.get(takenId);
    return {
      state: 'locked',
      needs: `One bend per power — you took ${takenNode ? takenNode.name : takenId || 'the other bend'}`,
    };
  }
  const gate = tierGate(card.tier);
  const held = heldIn(pilot, card.branch);
  if (held + 1 < gate) {
    const more = gate - 1 - held;
    return { state: 'locked', needs: `Needs ${counted(more, 'more point', 'more points')} in ${branchName}` };
  }
  return { state: isPilotCardEligible(card, pilot, door) ? 'open' : 'locked', needs: '' };
}

/**
 * How many more picks this pilot could ever take in this door: live nodes not yet taken or locked,
 * tier gates ignored (taking picks opens them), one per bend group (a bend locks its siblings), plus
 * live evolutions not yet taken. The run owner never banks more picks than this — a level-up must
 * offer a real card or not promise one (release list, 2026-11-19).
 */
export function pilotPicksRemaining(pilot, door) {
  const live = pilotLiveNodeIds();
  const taken = new Set(Array.isArray(pilot?.nodes) ? pilot.nodes : []);
  const locked = lockedPilotNodeIds(pilot);
  const bendGroupOf = new Map();
  PILOT_BEND_GROUPS.forEach((group, i) => { for (const id of group.bends) bendGroupOf.set(id, i); });
  const groupsOpen = new Set();
  let count = 0;
  for (const node of PILOT_NODES) {
    if (!live.has(node.id) || taken.has(node.id) || locked.has(node.id) || !nodeAvailableInDoor(node, door)) continue;
    const group = bendGroupOf.get(node.id);
    if (group != null) {
      if ([...PILOT_BEND_GROUPS[group].bends].some((id) => taken.has(id)) || groupsOpen.has(group)) continue;
      groupsOpen.add(group);
    }
    count += 1;
  }
  for (const evolution of PILOT_EVOLUTIONS) {
    if (live.has(evolution.id) && !taken.has(evolution.id)) count += 1;
  }
  return count;
}

/** Every card the run may currently be offered, in tree order (branch nodes, then evolutions). */
export function eligiblePilotCards(pilot, door) {
  const out = [];
  for (const node of PILOT_NODES) {
    if (isPilotCardEligible(node, pilot, door)) out.push(node);
  }
  for (const evolution of PILOT_EVOLUTIONS) {
    if (isPilotCardEligible(evolution, pilot, door)) out.push(evolution);
  }
  return out;
}

/**
 * How strongly a card combines with the build (04 §3: the third card is weighted toward what
 * combines with what you have). Branch nodes ride their branch's investment; an evolution rides
 * the sum of its two prerequisites — the deepest commitment of all.
 */
export function pilotCardWeight(card, pilot) {
  if (card.kind === 'evolution') {
    return 1 + card.requires.reduce((sum, branch) => sum + (Number.isInteger(pilot?.points?.[branch]) ? pilot.points[branch] : 0), 0);
  }
  return 1 + (Number.isInteger(pilot?.points?.[card.branch]) ? pilot.points[card.branch] : 0);
}

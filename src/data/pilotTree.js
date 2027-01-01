// The Pilot Tree as pure frozen data (design/overhaul/06_PROGRESSION_AND_ECONOMY.md §2; rebuilt by
// the progression lead 2026-11-20 against the game as it plays today). No bus, no DOM, no RNG:
// eligibility and gates are pure functions of a pilot record; every random choice lives in the run
// owner (runSession.drawPilotOffer) on state.rng, so a seed always draws the same offer.
//
// Shape, so nobody re-derives it from prose:
//  * Six combat branches shared by both doors (Guns, Knockback, Rope, Powers, Ramming, Stealth) and
//    three work branches that exist only in Adventure (Trading, Mining, Building).
//  * Each node is one plain line a player feels within thirty seconds. A node whose effect is not
//    in the build is not in this table (the old placeholders — the fifteen power bends, Second Line,
//    Free Hand, Deep Cast after powers began firing on the press, Unstoppable, Dozer Blade, the Ghost
//    nodes with no effect — were cut on 2026-11-20).
//  * Tier gates (06 §2.1): tier 2 opens at 2 points in the branch, tier 3 at 4, the capstone at 6,
//    counting the point in hand — so a tier-2 card appears with 1 point held, tier 3 with 3, the
//    capstone with 5. Every combat branch holds at least five non-capstone nodes, so every capstone
//    is reachable (pinned by test/progression-tree-reach.test.mjs).
//  * Evolutions combine two branches. They join the pilot's node list but grant no branch point.
//  * The pilot record a node reads is resolved in ONE place (activePilotRecord): a Swarm run reads
//    its own run.pilot (it dies with the run); Adventure reads the saved state.player.pilot.

import { counted } from '../core/numberFormat.js';
import { pilotLiveNodeIds } from './pilotLive.js';
import { activePilotRecord, pilotHas, pilotPoints } from './pilotRecord.js';
export { activePilotRecord, pilotHas, pilotPoints };
import { ADVENTURE_FITTED_LEGACY_NODES, effectivePilotRank, adventureRespecFee, normalizeAdventurePilot } from './pilotAdventure.js';
import {
  SWARM_RANK_MAX, SWARM_RANK_SHOT_MAX, SWARM_RANK_WIDE_MAX, SWARM_RANK_MIND_MAX, SWARM_RANK_STEPS, SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID,
  SWARM_RANK_FLAME_ID, SWARM_RANK_KNOCK_ID, SWARM_RANK_SHIELD_ID, SWARM_RANK_PLATING_ID,
  SWARM_RANK_MIND_ID, SWARM_RANK_WIDE_ID, SWARM_RANK_LONG_REEL_ID, SWARM_RANK_RAPID_ID,
  SWARM_CHAIN_REACTOR_ID, SWARM_CHEESE_WIRE_ID, SWARM_PULL_CARD_ID, SWARM_SHOVE_CARD_ID, pilotRankIn, swarmShotRank,
  SWARM_RANK_PIN_ID, SWARM_RANK_BOMB_ID,
} from './swarmRanks.js';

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
  Object.freeze({ id: 'rigger', name: 'Rope', motto: 'grab it, swing it, throw it' }),
  Object.freeze({ id: 'conjurer', name: 'Powers', motto: 'one press and the whole field moves' }),
  Object.freeze({ id: 'juggernaut', name: 'Ramming', motto: 'I don\'t dodge. I\'m the obstacle.' }),
  Object.freeze({ id: 'ghost', name: 'Stealth', motto: 'they never saw which way it came from' }),
  Object.freeze({ id: 'trader', name: 'Trading', motto: 'buy the rumour, sell the news', adventureOnly: true }),
  Object.freeze({ id: 'prospector', name: 'Mining', motto: 'the pick of the rock', adventureOnly: true }),
  Object.freeze({ id: 'builder', name: 'Building', motto: 'a yard that runs while you fly', adventureOnly: true }),
]);

// Points held in the branch (plus the point in hand) at which each tier opens — 06 §2.1.
export const PILOT_TIER_GATES = Object.freeze({ 1: 0, 2: 2, 3: 4, capstone: 6 });

// Three ranks can finish a branch in a short run. The permanent tree keeps its old gate.
const SWARM_EVOLUTION = Object.freeze({ branch: 3, total: 6, limit: 2 });
const STANDARD_EVOLUTION = Object.freeze({ branch: 4, total: 8, limit: Infinity });
export function pilotEvolutionGate(door, ruleset = door) {
  // Gauntlet shares Swarm's combat tree but keeps the original progression.
  return door === 'swarm' && ruleset === 'swarm' ? SWARM_EVOLUTION : STANDARD_EVOLUTION;
}

// OVH-01b: re-rolling the dealt hand costs Scrap from the run purse (04 §3, starting price;
// tune by play). The constant lives here, not in the sim-side run owner, so the card UI can
// price a re-roll without pulling the simulation bundle into the presentation layer.
export const PILOT_REROLL_SCRAP = 150;

// Ranked primitives (owner ruling 12-08): Swarm's level-up hand may deal these again until rank
// SWARM_RANK_MAX (+1 Shot stops at SWARM_RANK_SHOT_MAX, Wide Mind at its cast maximum, Strong Mind
// at SWARM_RANK_MIND_MAX). `text` is rank 1's line; the card face prints the NEXT rank's line from
// SWARM_RANK_STEPS. They live in Swarm only, and grant a branch point per pick like any card.
function rankedExtra(id, maxRank = SWARM_RANK_MAX) {
  return { id, maxRank, swarmOnly: true };
}

const GUNNER = branchNodes('gunner', [
  [1, 'Chain Reactor', SWARM_RANK_STEPS[SWARM_CHAIN_REACTOR_ID][0], { ...rankedExtra(SWARM_CHAIN_REACTOR_ID, 1), wildOnly: true }],
  [1, '+1 Shot', SWARM_RANK_STEPS[SWARM_RANK_SHOT_ID][0], rankedExtra(SWARM_RANK_SHOT_ID, SWARM_RANK_SHOT_MAX)],
  [1, 'Bounce', SWARM_RANK_STEPS[SWARM_RANK_BOUNCE_ID][0], rankedExtra(SWARM_RANK_BOUNCE_ID)],
  [1, 'Pierce', SWARM_RANK_STEPS[SWARM_RANK_PIERCE_ID][0], rankedExtra(SWARM_RANK_PIERCE_ID)],
  [1, 'Flame', SWARM_RANK_STEPS[SWARM_RANK_FLAME_ID][0], rankedExtra(SWARM_RANK_FLAME_ID)],
  [1, 'Rapid Fire', SWARM_RANK_STEPS[SWARM_RANK_RAPID_ID][0], rankedExtra(SWARM_RANK_RAPID_ID)],
  [1, 'Steady Hands', 'Moving? Your shots still fly dead straight.', { adventureOnly: true }],
  [1, 'Hollow Point', 'Shield down? Your shots tear hull half again as fast.', { adventureOnly: true }],
  [2, 'Drum', 'Every fifth volley fires an extra bolt; beams burn hotter.', { adventureOnly: true }],
  [2, 'Spin-Up', 'Hold fire to wind up rapid guns.', { adventureOnly: true }],
  [3, 'Execution', 'One more hit finishes any nearly wrecked ship.'],
  [3, 'Ricochet', 'Your bullets bounce once — off rock, off walls.', { swarmHidden: true, adventureOnly: true }],
  ['capstone', 'Gold Thread', 'A bolt that kills keeps going.'],
]);

const BRUISER = branchNodes('bruiser', [
  [1, 'Knockback', SWARM_RANK_STEPS[SWARM_RANK_KNOCK_ID][0], rankedExtra(SWARM_RANK_KNOCK_ID)],
  [1, 'Heavy Slugs', 'Heavy guns knock what they hit about a third further.', { adventureOnly: true }],
  [1, 'Stagger', 'Hard hits briefly silence enemy guns.'],
  [1, 'Cue Sight', 'Your Concussion Cannon shows the second bounce.', { adventureOnly: true }],
  [2, 'Billiards', 'A ship you knock away wrecks the first enemy it hits.'],
  [3, 'Pass It On', 'Ships you knock away kick the next ship too.', { adventureOnly: true }],
  [3, 'Wall Splat', 'Smash ships against walls to wreck them.'],
  ['capstone', 'Newton\'s Cradle', 'One kick can travel through five ships.'],
]);

const RIGGER = branchNodes('rigger', [
  // Adventure keeps the single-use +50% node; Swarm's ranked Long Reel (curve-06) rides beside it
  // under its own id, the way Bounce rides beside Adventure's Ricochet (curve-01b).
  [1, 'Long Reel', 'Your Rope reaches half again as far.', { adventureOnly: true }],
  [1, 'Long Reel', SWARM_RANK_STEPS[SWARM_RANK_LONG_REEL_ID][0], rankedExtra(SWARM_RANK_LONG_REEL_ID)],
  [1, 'Quick Latch', 'Your Rope switches to close targets faster.'],
  [2, 'Hummingbird', 'Fly and fire faster while your Rope holds.'],
  [2, 'Crane', 'Whatever you swing on your Rope hits harder.'],
  [2, 'Cheese Wire', SWARM_RANK_STEPS[SWARM_CHEESE_WIRE_ID][0], rankedExtra(SWARM_CHEESE_WIRE_ID, 1)],
  [1, 'Magnet Load', 'Loose wrecks near your haul climb on.', { id: 'rigger_magnet_load', swarmOnly: true }],
  ['capstone', 'Lasso', 'Swing a full circle to yank ships into your load.', { swarmOnly: true }],
  // Sweet Spot, Whip Snap and the Hurricane capstone were cut 2026-12-13: each was a push the Rope
  // added on release, and the Rope only lets go now (owner ruling). The v31->v32 save migration
  // drops their saved ids (and Slingshot's) and gives each paid point back to the bank.
]);

const CONJURER = branchNodes('conjurer', [
  // Telekinesis (right mouse). Swarm owns it from round one, so the root is Adventure only; the nodes
  // that build on it count as unlocked in Swarm (see needMet).
  [1, 'Telekinesis', 'Right mouse: time almost stops. Box what you want, drag an arrow, and throw it all.', { adventureOnly: true, minLevel: 3 }],
  [1, 'Strong Mind', SWARM_RANK_STEPS[SWARM_RANK_MIND_ID][0], { needs: 'conjurer_telekinesis', maxRank: SWARM_RANK_MIND_MAX }],
  [1, 'Wide Mind', 'Two more boxes to catch with in one cast.', { needs: 'conjurer_telekinesis', adventureOnly: true }],
  [1, 'Wide Mind', SWARM_RANK_STEPS[SWARM_RANK_WIDE_ID][0], { needs: 'conjurer_telekinesis', ...rankedExtra(SWARM_RANK_WIDE_ID, SWARM_RANK_WIDE_MAX) }],
  [1, 'Cold Grip', 'Ships freeze in your grip before the throw.', { needs: 'conjurer_telekinesis', adventureOnly: true }],
  [1, 'Pull', SWARM_RANK_STEPS[SWARM_PULL_CARD_ID][0], rankedExtra(SWARM_PULL_CARD_ID, 1)],
  [1, 'Shove', SWARM_RANK_STEPS[SWARM_SHOVE_CARD_ID][0], rankedExtra(SWARM_SHOVE_CARD_ID, 1)],
  [1, 'Pin', SWARM_RANK_STEPS[SWARM_RANK_PIN_ID][0], rankedExtra(SWARM_RANK_PIN_ID, 1)],
  [1, 'Bomb', SWARM_RANK_STEPS[SWARM_RANK_BOMB_ID][0], rankedExtra(SWARM_RANK_BOMB_ID, 1)],
  [1, 'Quick Cast', 'Pull, Shove, Pin and Bomb recharge faster.', { adventureOnly: true }],
  [1, 'Wide Bore', 'Pull, Shove, Pin and Bomb reach farther.', { adventureOnly: true }],
  [2, 'Implode', 'Pull yanks ships into a tight knot.'],
  [2, 'Heavy Shove', 'Shove flings ships farther.', { adventureOnly: true }],
  [2, 'Vortex', 'Pull grabs a wider crowd for longer.', { adventureOnly: true }],
  [2, 'Shockwave', 'Shove sweeps wider and recharges faster.', { id: 'conjurer_shove_wave', adventureOnly: true }],
  [3, 'Aftershock', 'Pull, Shove and Bomb repeat at half strength.', { id: 'conjurer_echo' }],
  [3, 'Combo', 'Two different powers in quick succession blast the target.'],
  [3, 'Deep Scoop', 'Your Plow holds more rocks.', { id: 'conjurer_plow_scoop', adventureOnly: true }],
  [3, 'High Sluice', 'Your Plow fires heavier rocks faster.', { id: 'conjurer_plow_sluice', adventureOnly: true }],
  ['capstone', 'Landslide', 'Your Plow scoops light ships and fires them like rocks.', { id: 'conjurer_avalanche' }],
]);

const JUGGERNAUT = branchNodes('juggernaut', [
  [1, 'Plating', SWARM_RANK_STEPS[SWARM_RANK_PLATING_ID][0], rankedExtra(SWARM_RANK_PLATING_ID)],
  [1, 'Shield', SWARM_RANK_STEPS[SWARM_RANK_SHIELD_ID][0], rankedExtra(SWARM_RANK_SHIELD_ID)],
  [1, 'Ram Plate', 'Slow, nose-on bumps never hurt you.', { adventureOnly: true }],
  [1, 'Ballast', 'Your ship is a third heavier: you win every shoving match.', { adventureOnly: true }],
  [1, 'Thick Skin', 'Four quiet seconds and your armour grows back.', { adventureOnly: true }],
  [2, 'Snowplow', 'Ram at speed to wreck ships no heavier than yours.', { id: 'juggernaut_snowplough' }],
  [2, 'Run-Up', 'Hold boost: your top speed climbs to double.', { adventureOnly: true }],
  [2, 'Shoulder Check', 'Boost into a ship to knock it flying.'],
  [3, 'Last Stand', 'Near death, ram through enemy hulls to repair yours.'],
  [3, 'Dozer Blade', 'Boost to raise your Plow automatically.'],
  ['capstone', 'Juggernaut', 'Above cruise speed, ram harder without taking collision damage.'],
]);

// Stealth's root is the cloak itself: taking it gives the ship a cloak on V (no module needed).
const GHOST = branchNodes('ghost', [
  [1, 'Cloak', 'Go dark (V): they lose you and hunt your wake. A shot or hull hit drops it.', { swarmHidden: true }],
  [1, 'Cold Drift', 'Coast dark and your ring halves — slip past them.', { needs: 'ghost_cloak', swarmHidden: true }],
  [2, 'Ambush', 'First shots from the dark hit three times as hard.', { needs: 'ghost_cloak', swarmHidden: true }],
  [2, 'Deep Shroud', 'Your cloak drains half as fast and charges twice as fast.', { needs: 'ghost_cloak', swarmHidden: true }],
  [3, 'Vanish', 'Kill within a second of firing and you\'re dark again.', { needs: 'ghost_cloak', swarmHidden: true }],
  ['capstone', 'Phantom', 'Firing keeps you dark — each shot only flashes you.', { needs: 'ghost_cloak', swarmHidden: true }],
]);

// The work branches: Adventure only (ruling R21 — each rung of the ladder is its own game).
const TRADER = branchNodes('trader', [
  [1, 'Long Memory', 'Price charts show twice as much history.'],
  [1, 'Market Sense', 'Price charts call the move: "Climbing for 12 min".'],
  [1, 'Best Buyer', 'Anything in your hold shows the best price you know for it, and where.'],
  [2, 'Soft Hands', 'Your trades dent local prices half as hard.'],
  [2, 'Quick Turn', 'Repairs and fuel cost a third less at stations.', { id: 'trader_quick_turn' }],
  [3, 'House Terms', 'Stations take a third less in trading fees.', { id: 'trader_broker_margin' }],
  [3, 'Bulk Ledger', 'Trade 10 or more at once for a better price on every unit.', { id: 'trader_bulk_ledger' }],
  ['capstone', 'Golden Route', 'Half again the experience from trades, and route tips from every charted sector.'],
]);

const PROSPECTOR = branchNodes('prospector', [
  [1, 'Steady Beam', 'Your mining laser pulls twice the share of good ore and less of the slag.'],
  [1, 'Deep Bite', 'Your mining laser cuts half again as fast.'],
  [1, 'Ore Magnet', 'Loose ore drifts to your ship from twice as far, even with no tractor fitted.'],
  [2, 'Nimble Rig', 'Your rover tunnels a quarter faster and cools quicker.', { id: 'prospector_quick_rover' }],
  [2, 'Clean Cut', 'Your mining laser builds a third less heat.', { id: 'prospector_clean_cut' }],
  [3, 'Core Assay', 'Scans show how rich a vein is. Deep seams give a quarter more ore.', { id: 'prospector_deep_assay' }],
  [3, 'Seam Sense', 'Stay on one rich seam and it pays up to a third more.', { id: 'prospector_seam_sense' }],
  ['capstone', 'Motherlode', 'Every rock gives a third more ore, and tough rock heats your drill less.'],
]);

const BUILDER = branchNodes('builder', [
  [1, 'Foundations', 'Build the Gas Tap and Press in your yard. Your claims also unlock the Cargo Depot and Defense Battery.'],
  [1, 'Ear to the Rock', 'Build a Sensor Post on a claim. It overhears one local rumor a day.', { id: 'builder_tight_packing', needs: 'builder_foundations' }],
  [1, 'Yard Hand', 'Build the Mass Driver and Lattice Synth in your yard. Your claims also unlock the On-Site Refinery.', { needs: 'builder_tight_packing' }],
  [2, 'Flush Seams', 'Claim machines touching rock or ore veins gain a quarter extra adjacency output.', { id: 'builder_tight_seams' }],
  [2, 'Field Kit', 'Claims and yard modules cost a fifth less.', { id: 'builder_field_kit' }],
  [3, 'Drone Wing', 'One more transport drone on every claim, and a fifth less upkeep.'],
  [3, 'Hardened Pads', 'Claim batteries hit half again as hard. Yards mend twice as fast.', { id: 'builder_hardened_pads' }],
  ['capstone', 'Foreman', 'Your yards store half again as much, and raids do half the damage.'],
]);

export const PILOT_NODES = Object.freeze([
  ...GUNNER, ...BRUISER, ...RIGGER, ...CONJURER, ...JUGGERNAUT, ...GHOST,
  ...TRADER, ...PROSPECTOR, ...BUILDER,
]);

// The evolutions: named builds a player can describe, each opened by two branches.
export const PILOT_EVOLUTIONS = Object.freeze([
  Object.freeze({ id: 'evolution_orbital_saw', kind: 'evolution', name: 'Orbital Saw', build: 'a light hull swinging on the Rope, sawing with its guns', text: 'On the Rope, your bolts pierce eight ships.', requires: Object.freeze(['gunner', 'rigger']) }),
  Object.freeze({ id: 'evolution_wrecking_ball', kind: 'evolution', name: 'Wrecking Ball', build: 'everything you hit becomes the next shot', text: 'Ships you fling wreck enemy after enemy.', requires: Object.freeze(['bruiser', 'rigger']) }),
  Object.freeze({ id: 'evolution_freight_train', kind: 'evolution', name: 'Freight Train', build: 'a heavy ram that tows and smashes', text: 'Your haul wrecks fighters of any weight.', requires: Object.freeze(['juggernaut', 'rigger']) }),
  Object.freeze({ id: 'evolution_meteor_shower', kind: 'evolution', name: 'Meteor Shower', build: 'a bulldozer that shoots its own wall of rock', text: 'Plow rocks smash through ship after ship.', requires: Object.freeze(['conjurer', 'gunner']) }),
  Object.freeze({ id: 'evolution_black_hole', kind: 'evolution', name: 'Black Hole', build: 'a ghost that leaves a trap where it vanished', text: 'Cloak to leave a Pull well behind.', requires: Object.freeze(['conjurer', 'ghost']) }),
  Object.freeze({ id: 'evolution_pile_driver', kind: 'evolution', name: 'Pile Driver', build: 'a ram that throws what it hits', text: 'Ram a ship to hurl it with your mind.', requires: Object.freeze(['juggernaut', 'conjurer']) }),
  Object.freeze({ id: 'evolution_turncoat', kind: 'evolution', name: 'Turncoat', swarmOnly: true, build: 'a captured fighter turns its guns on the pack', text: 'Rope or box a fighter to turn its guns against the pack.', requires: Object.freeze(['conjurer', 'rigger']) }),
]);

export function pilotEvolutionInDoor(card, door, ruleset = door) {
  return !card.swarmOnly || (door === 'swarm' && ruleset === 'swarm');
}

// The other half of a build must be a partner the player can actually finish in this door.
function buildPartnersFor(branchId, door) {
  const partners = [];
  for (const evolution of PILOT_EVOLUTIONS) {
    if (!pilotEvolutionInDoor(evolution, door) || !evolution.requires.includes(branchId)) continue;
    for (const other of evolution.requires) {
      if (other !== branchId && !partners.includes(other)) partners.push(other);
    }
  }
  return Object.freeze(partners);
}

const buildPartners = door => Object.freeze(Object.fromEntries(
  PILOT_BRANCHES.map((branch) => [branch.id, buildPartnersFor(branch.id, door)]),
));
export const PILOT_BUILD_PARTNERS = buildPartners('swarm');
const STANDARD_BUILD_PARTNERS = buildPartners('adventure');

// Each working power bend rules out its siblings in both doors.
export const PILOT_BEND_GROUPS = Object.freeze([
  Object.freeze({ id: 'bend_pull', power: 'pull', bends: Object.freeze(['conjurer_implode', 'conjurer_vortex']) }),
  Object.freeze({ id: 'bend_shove', power: 'shove', bends: Object.freeze(['conjurer_heavy_shove', 'conjurer_shove_wave']) }),
  Object.freeze({ id: 'bend_plow', power: 'rig', bends: Object.freeze(['conjurer_plow_scoop', 'conjurer_plow_sluice']) }),
]);

const NODE_BY_ID = new Map(PILOT_NODES.map((node) => [node.id, node]));
const EVOLUTION_BY_ID = new Map(PILOT_EVOLUTIONS.map((node) => [node.id, node]));
const BRANCH_BY_ID = new Map(PILOT_BRANCHES.map((branch) => [branch.id, branch]));
const BEND_BY_ID = new Map(PILOT_BEND_GROUPS.flatMap(group => group.bends.map(id => {
  const siblings = Object.freeze(group.bends.filter(other => other !== id));
  return [id, Object.freeze({ groupId: group.id, power: group.power, siblings })];
})));

export function pilotBendGroupFor(nodeId) {
  return BEND_BY_ID.get(nodeId) || null;
}

/** Same warning for the hand and the permanent tree, next to the action that commits it. */
export function pilotBendWarning(nodeId, door = 'adventure') {
  const siblings = (pilotBendGroupFor(nodeId)?.siblings || []).map(id => NODE_BY_ID.get(id))
    .filter(node => nodeAvailableInDoor(node, door));
  return siblings.length ? 'Locks out ' + siblings.map(node => node.name).join(', ') : '';
}

/**
 * How many times a card may be taken in this door: 1 for every ordinary card, the card's own
 * rank cap for a ranked primitive in Swarm (Adventure's tree stays take-once).
 */
export function pilotCardMaxRank(card, door) {
  return card && card.maxRank > 1 && door !== 'adventure' ? card.maxRank : 1;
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
  if (node.swarmOnly) return door !== 'adventure';
  if (door === 'adventure') return true;
  if (node.adventureOnly) return false;
  return branchAvailableInDoor(node.branch, door);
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
  for (const [id, { siblings }] of BEND_BY_ID) {
    if (!taken.has(id)) continue;
    for (const sibling of siblings) locked.add(sibling);
  }
  return locked;
}

// Adventure nodes whose effect readers grant the promise from the fitted rank alone
// (tetherReachScale / telekinesisMaxBoxes read the fitted rank first and never add the node's
// promise on top): once the v29→v30 migration has moved Long Reel / Wide Mind onto fitted
// rank 2, buying the node again could only spend a second point for nothing, so the migrated
// rank counts as already satisfying the node. Ricochet / Heavy Slugs deliberately stay
// buyable — their node effects in weapons.js are separate fallbacks the fitted rank does not
// replace (CX-fh2-fix-v29-rig-migration).
const FITTED_SATISFIED_NODE_IDS = new Set(['rigger_long_reel', 'conjurer_wide_mind']);

function fittedRankSatisfiesNode(card, pilot, door) {
  if (!card || door !== 'adventure') return false;
  if (card.id === SWARM_RANK_MIND_ID) return effectivePilotRank(pilot, card.id) >= SWARM_RANK_MIND_MAX;
  if (!FITTED_SATISFIED_NODE_IDS.has(card.id)) return false;
  const legacy = ADVENTURE_FITTED_LEGACY_NODES[card.id];
  return !!legacy && effectivePilotRank(pilot, legacy[0]) >= legacy[1];
}

/** Reverse paid picks one at a time. Old skills moved onto hardware still own
 * their branch point, and granted nodes were never the pilot's to cash out. */
export function adventureRespecQuote(pilot) {
  const points = { ...pilot.points };
  const nodes = pilot.nodes.filter(id => {
    if (pilot.granted?.includes(id)) return true;
    const card = getPilotCard(id);
    if (!card) return true;
    if (card.kind !== 'evolution' && points[card.branch] > 0) points[card.branch]--;
    return false;
  });
  const next = normalizeAdventurePilot({ ...pilot, nodes, points, respecs: (pilot.respecs || 0) + 1 });
  const refunded = Math.max(0, next.banked - pilot.banked);
  return { next, refunded, fee: adventureRespecFee(pilot, refunded) };
}

// Swarm owns telekinesis from round one, so a node that builds on that root is never held back by it.
function needMet(card, taken, door) {
  if (taken.has(card.needs)) return true;
  return door !== 'adventure' && card.needs === 'conjurer_telekinesis';
}

function tierGate(tier) {
  const gate = PILOT_TIER_GATES[tier];
  return Number.isInteger(gate) ? gate : 1;
}

// Old runs can have more than two. Their effects stay active, but the dealer must neither
// offer another nor bank a point for a build it will refuse.
function evolutionRoom(taken, door, ruleset) {
  let left = pilotEvolutionGate(door, ruleset).limit;
  for (const card of PILOT_EVOLUTIONS) if (taken.has(card.id)) left--;
  return Math.max(0, left);
}

/** One half is complete. Which branch could the next point bring closer?
 * Use the same list for the earned hand and its face. A player may pivot or pass. */
export function pilotEvolutionRoutes(pilot, door, ruleset) {
  const taken = new Set(Array.isArray(pilot?.nodes) ? pilot.nodes : []);
  const routes = [];
  if (!evolutionRoom(taken, door, ruleset)) return routes;
  const live = pilotLiveNodeIds();
  const need = pilotEvolutionGate(door, ruleset).branch;
  for (const card of PILOT_EVOLUTIONS) {
    if (taken.has(card.id) || !live.has(card.id) || !pilotEvolutionInDoor(card, door, ruleset)) continue;
    const [a, b] = card.requires;
    const branch = heldIn(pilot, a) >= need ? b : heldIn(pilot, b) >= need ? a : null;
    if (branch && heldIn(pilot, branch) < need) {
      routes.push({ card, branch, left: need - heldIn(pilot, branch) });
    }
  }
  return routes;
}

/** A single card's eligibility under the run's pilot record and door. Pure; used by draw and choose alike. */
export function isPilotCardEligible(card, pilot, door, ruleset) {
  if (!card) return false;
  // OVH-01a2: a node joins the tree only when its effect is built and tested (pilotLive.js).
  if (!pilotLiveNodeIds().has(card.id)) return false;
  const taken = new Set(Array.isArray(pilot?.nodes) ? pilot.nodes : []);
  if (taken.has(card.id) && pilotRankIn(pilot, card.id) >= pilotCardMaxRank(card, door)) return false;
  if (fittedRankSatisfiesNode(card, pilot, door)) return false;
  if (lockedPilotNodeIds(pilot).has(card.id)) return false;
  if (card.kind === 'evolution') {
    if (!pilotEvolutionInDoor(card, door, ruleset)) return false;
    const gate = pilotEvolutionGate(door, ruleset);
    if (pilotTotalPoints(pilot) < gate.total || !evolutionRoom(taken, door, ruleset)) return false;
    return card.requires.every(branch => heldIn(pilot, branch) >= gate.branch);
  }
  if (!nodeAvailableInDoor(card, door)) return false;
  // A node that builds on another (Stealth's nodes all need the Cloak) waits for it.
  if (card.needs && !needMet(card, taken, door)) return false;
  // A node may wait for a pilot level (Telekinesis opens at 3). Pilots with no level read as 1.
  if (card.minLevel && !(Number(pilot?.level) >= card.minLevel)) return false;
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
export function pilotNodeStanding(card, pilot, door, ruleset) {
  if (!card) return { state: 'locked', needs: '' };
  const taken = Array.isArray(pilot?.nodes) && pilot.nodes.includes(card.id)
    && pilotRankIn(pilot, card.id) >= pilotCardMaxRank(card, door);
  if (taken && card.kind !== 'evolution') return { state: 'taken', needs: '' };
  if (fittedRankSatisfiesNode(card, pilot, door)) return { state: 'taken', needs: '' };
  if (card.kind === 'evolution') {
    if (!pilotEvolutionInDoor(card, door, ruleset)) return { state: 'locked', needs: 'Swarm only' };
    const { branch } = pilotEvolutionGate(door, ruleset);
    const names = card.requires.map(b => BRANCH_BY_ID.get(b).name);
    const cost = `${branch} points in ${names[0]} and in ${names[1]}`;
    if (taken) return { state: 'taken', needs: cost };
    if (!evolutionRoom(new Set(Array.isArray(pilot?.nodes) ? pilot.nodes : []), door, ruleset)) {
      return { state: 'locked', needs: 'Both evolutions fitted' };
    }
    return { state: isPilotCardEligible(card, pilot, door, ruleset) ? 'open' : 'locked', needs: `Needs ${cost}` };
  }
  if (!nodeAvailableInDoor(card, door)) return { state: 'locked', needs: 'Adventure only' };
  const branchName = (BRANCH_BY_ID.get(card.branch) || { name: card.branch }).name;
  if (card.minLevel && !(Number(pilot?.level) >= card.minLevel)) {
    return { state: 'locked', needs: `Needs pilot level ${card.minLevel}` };
  }
  if (card.needs && !needMet(card, new Set(Array.isArray(pilot?.nodes) ? pilot.nodes : []), door)) {
    const first = NODE_BY_ID.get(card.needs);
    return { state: 'locked', needs: `Needs ${first ? first.name : card.needs} first` };
  }
  // W3: one bend per power. A node locked because its sibling bend was taken says so in
  // plain words and names the taken sibling — the most specific lock reason wins over tier gates.
  const bend = pilotBendGroupFor(card.id);
  const takenId = bend?.siblings.find(id => pilot?.nodes?.includes(id));
  if (takenId) {
    return {
      state: 'locked',
      needs: `One bend per power — you took ${NODE_BY_ID.get(takenId).name}`,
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
 *
 * `ruleset` is the live run's ruleset. Ranked (swarmOnly) cards are Swarm's power curve and
 * _drawPilotCards deals them only under the Swarm ruleset (4b3cd98d718), so any other ruleset —
 * and a caller that supplies none — must not bank a pick for one.
 */
export function pilotPicksRemaining(pilot, door, ruleset) {
  const live = pilotLiveNodeIds();
  const taken = new Set(Array.isArray(pilot?.nodes) ? pilot.nodes : []);
  const locked = lockedPilotNodeIds(pilot);
  const bendGroupOf = new Map();
  PILOT_BEND_GROUPS.forEach((group, i) => { for (const id of group.bends) bendGroupOf.set(id, i); });
  const groupsOpen = new Set();
  let count = 0;
  for (const node of PILOT_NODES) {
    if (!live.has(node.id) || locked.has(node.id) || !nodeAvailableInDoor(node, door)) continue;
    // Ranked (swarmOnly) cards are Swarm's power curve: _drawPilotCards never deals them outside
    // the Swarm ruleset, so neither may this allowance count them.
    if (node.swarmOnly && ruleset !== 'swarm') continue;
    if (node.swarmHidden && ruleset === 'swarm') continue;
    if (taken.has(node.id)) {
      // A ranked primitive still holds picks until its cap.
      count += Math.max(0, pilotCardMaxRank(node, door) - pilotRankIn(pilot, node.id));
      continue;
    }
    // A node the migrated fitted rank already satisfies holds no pick either.
    if (fittedRankSatisfiesNode(node, pilot, door)) continue;
    const group = bendGroupOf.get(node.id);
    if (group != null) {
      if ([...PILOT_BEND_GROUPS[group].bends].some((id) => taken.has(id)) || groupsOpen.has(group)) continue;
      groupsOpen.add(group);
    }
    count += 1;
  }
  let available = 0;
  for (const evolution of PILOT_EVOLUTIONS) {
    if (live.has(evolution.id) && !taken.has(evolution.id) && pilotEvolutionInDoor(evolution, door, ruleset)) available++;
  }
  return count + Math.min(available, evolutionRoom(taken, door, ruleset));
}

/** Every card the run may currently be offered, in tree order (branch nodes, then evolutions). */
export function eligiblePilotCards(pilot, door, ruleset) {
  const out = [];
  for (const node of PILOT_NODES) {
    if (isPilotCardEligible(node, pilot, door)) out.push(node);
  }
  for (const evolution of PILOT_EVOLUTIONS) {
    if (isPilotCardEligible(evolution, pilot, door, ruleset)) out.push(evolution);
  }
  return out;
}

/** The hand and the Scrap quote use the same pool, including caps paid for by live hardware. */
export function runPilotCardPool(state, run = state?.run) {
  const shotRank = swarmShotRank(state, run);
  const swarm = run.ruleset === 'swarm';
  return eligiblePilotCards(run.pilot, pilotDoorForRun(run), run.ruleset).filter(card =>
    (swarm ? !card.swarmHidden : !card.swarmOnly)
    && (card.id !== SWARM_RANK_SHOT_ID || shotRank < SWARM_RANK_SHOT_MAX));
}

export function pilotRedrawPool(state, run = state?.run) {
  // The hand is the only Swarm re-roll left. Its quote and the wallet share this check.
  if (run.ruleset === 'swarm' && run.arenaMutators?.includes('no_reroll')) return [];
  const shown = run.pilot.offer?.cards || [];
  return runPilotCardPool(state, run).filter(card => !shown.includes(card.id));
}

/**
 * How strongly a card rides the player's existing branch investment — the pure read of what the
 * pilot has poured points into. CX-144 rule 3 deliberately does NOT use it for the wild slot,
 * which must nudge toward the verbs the run has not touched instead of deepening the branch
 * already invested in; the draw now calls pilotWildCardWeight there.
 */
export function pilotCardWeight(card, pilot) {
  if (card.kind === 'evolution') {
    return 1 + card.requires.reduce((sum, branch) => sum + (Number.isInteger(pilot?.points?.[branch]) ? pilot.points[branch] : 0), 0);
  }
  return 1 + (Number.isInteger(pilot?.points?.[card.branch]) ? pilot.points[card.branch] : 0);
}

// CX-144 rule 2 — what live hardware says about the build the player is actually flying. Each
// row is a family the game already ships; a family is a verb, and the verb belongs to the pilot
// branch that improves it. A weapon that is also a physical tool (a concussion cannon, a gravity
// mortar) deliberately names both branches: the player's build is both things at once.
const FITTING_BRANCH_RULES = Object.freeze([
  // The Rope's own hardware: heads, winches, whips, snares, spools, swing assists, Rope tools.
  Object.freeze({
    branch: 'rigger',
    pattern: /line_|winch|whip|sweep|snare|spool|twin_bridle|swing_drive|massline|momentum_sink|grav_anchor|quantum_sympathy/,
  }),
  // The hull as the weapon: ram plates, bumpers, lances, afterburners and ram tools.
  Object.freeze({
    branch: 'juggernaut',
    pattern: /ram_plate|battering_ram|gravity_bumper|fire_lance|grip_bumper|afterburner|inertial_shunt|hull_burst/,
  }),
  // The cloak and its quiet cousins.
  Object.freeze({
    branch: 'ghost',
    pattern: /cloak|quiet_mask|veil_step/,
  }),
  // The five powers and the hardware that paints them: fields, bombs, wells, gravity payloads.
  Object.freeze({
    branch: 'conjurer',
    pattern: /^field_|^bomb_|^power_(gyre|charge|detonate)|gravity_tag|charge_rack|repulsion_trap|gravity_marker|gravity_well|singularity_mortar|tractor|sticky_detonator|vector_mine/,
  }),
  // Knockback: the guns and tools whose payoff is moving a body, not just damaging it.
  Object.freeze({
    branch: 'bruiser',
    pattern: /concussion|mass_driver|snarl|tumbler|charge_rack|repulsion_trap|vector_mine/,
  }),
  // Every other gun is a gun. This row is last so a multi-role weapon keeps its other branch too.
  Object.freeze({
    branch: 'gunner',
    pattern: /^wpn_|^unique_(mirrorjaw|ironsong|veil_cutter|lighthouse|nestbreaker)/,
  }),
]);

/**
 * The pilot branches a fitted module or weapon feeds, in a stable order. Pure: a defId string
 * in, branch ids out. Unknown/defensive hardware feeds nothing — a shield does not become a
 * fighting style. `wpn_concussion_cannon_m` returns `['bruiser', 'gunner']`: it is both a gun
 * and a knockback tool, and either branch's cards are a real synergy for it.
 */
export function pilotFittingBranchIds(defId) {
  if (typeof defId !== 'string' || defId.length === 0) return [];
  const out = [];
  for (const rule of FITTING_BRANCH_RULES) {
    if (rule.pattern.test(defId) && !out.includes(rule.branch)) out.push(rule.branch);
  }
  return out;
}

// The display verbs the armory writes on a run modifier note, grouped by the pilot branch that
// improves them. This is the fallback when a note names no defId the fitting rules recognise: the
// player still told the run which verb they took, and that verb is still in use.
const VERB_BRANCH_RULES = Object.freeze([
  Object.freeze({ branch: 'rigger', verbs: Object.freeze(['Reel', 'Whip', 'Sweep', 'Snare', 'Spool']) }),
  Object.freeze({ branch: 'juggernaut', verbs: Object.freeze(['Ram', 'Burst']) }),
  Object.freeze({ branch: 'conjurer', verbs: Object.freeze(['Weight', 'Knot', 'Pull', 'Mine']) }),
  Object.freeze({ branch: 'bruiser', verbs: Object.freeze(['Throw', 'Charges', 'Trap']) }),
  Object.freeze({
    branch: 'gunner',
    verbs: Object.freeze([
      'Bank', 'Punch', 'Fork', 'Twin', 'Arc', 'Fan', 'Scorch', 'Burn', 'Incinerate',
      'Carom', 'Flight', 'Cone', 'Return', 'Pierce', 'Freeze', 'Short', 'Web', 'Seek',
      'Sidearm', 'Volume', 'Cadence', 'Sustain', 'Unsteer', 'Scramble',
    ]),
  }),
]);

/** The pilot branches a run modifier's display verb names, in a stable order. Pure. */
export function pilotVerbBranchIds(verb) {
  if (typeof verb !== 'string' || verb.length === 0) return [];
  const out = [];
  for (const rule of VERB_BRANCH_RULES) {
    if (rule.verbs.includes(verb) && !out.includes(rule.branch)) out.push(rule.branch);
  }
  return out;
}

/**
 * CX-144 rules 2 and 3 — the branches a set of the player's own evidence speaks. Read from:
 *  * the run's pilot record (points and taken nodes, evolutions included),
 *  * the fittings on the ship being flown,
 *  * optionally, the run's immutable modifier notes (what each armory pick fitted).
 * Call it with live fittings only for the CURRENT build (rule 2), or with the modifier notes
 * too for every verb the run has USED (rule 3). Pure: no RNG, no writes.
 */
export function pilotBuildBranchIds(pilot, fittings = [], modifiers = []) {
  const out = new Set();
  for (const branch of PILOT_BRANCHES) {
    if (heldIn(pilot, branch.id) > 0) out.add(branch.id);
  }
  const nodes = Array.isArray(pilot?.nodes) ? pilot.nodes : [];
  for (const id of nodes) {
    const card = getPilotCard(id);
    if (!card) continue;
    if (card.kind === 'evolution') {
      for (const branch of card.requires) out.add(branch);
    } else if (card.branch) {
      out.add(card.branch);
    }
  }
  for (const entry of Array.isArray(fittings) ? fittings : []) {
    const id = typeof entry === 'string' ? entry : entry && entry.defId;
    for (const branch of pilotFittingBranchIds(id)) out.add(branch);
  }
  for (const row of Array.isArray(modifiers) ? modifiers : []) {
    if (!row || typeof row !== 'object') continue;
    const fromFitting = pilotFittingBranchIds(row.defId);
    for (const branch of fromFitting) out.add(branch);
    // A note whose defId the fitting rules do not know still names the display verb the
    // player took; use it rather than losing the pick.
    if (fromFitting.length === 0) {
      for (const branch of pilotVerbBranchIds(row.verb)) out.add(branch);
    }
    if (row.kind === 'evolution') {
      const evolution = getPilotCard(row.defId);
      for (const branch of evolution?.requires || []) out.add(branch);
    }
  }
  return out;
}

/**
 * CX-144 rule 2 — the different branches that would turn the live build into a named two-branch
 * build. Branches the player is already in are excluded: the card is the other half of the
 * sentence, not a deeper point in the half already spoken. Empty when the build has no partner
 * still untried (a fresh pilot, or every partner already used); the caller falls back.
 */
export function pilotSynergyBranches(buildBranches, swarm = true) {
  const partners = swarm ? PILOT_BUILD_PARTNERS : STANDARD_BUILD_PARTNERS;
  const used = buildBranches instanceof Set ? buildBranches : new Set(Array.isArray(buildBranches) ? buildBranches : []);
  const out = [];
  for (const branch of used) {
    for (const partner of partners[branch] || []) {
      if (!used.has(partner) && !out.includes(partner)) out.push(partner);
    }
  }
  return out;
}

/** The weight an unused verb's branch gets in the wild slot (CX-144 rule 3). */
export const PILOT_WILD_UNUSED_BRANCH_WEIGHT = 4;

/**
 * CX-144 rule 3 — the wild slot's weight. A card in a branch the run has not used yet is four
 * times as likely as one in a branch it has. A named evolution is a new build, not a fifth point
 * in a branch, so it gets the same nudge as an unused branch. This replaces branch investment as
 * the wild slot's lean: the third card is a nudge toward a verb the player has not tried, never a
 * fifth point in the branch already poured. Pure and deterministic — the caller owns the rng.
 */
export function pilotWildCardWeight(card, usedBranches) {
  if (!card) return 0;
  if (card.kind === 'evolution') return PILOT_WILD_UNUSED_BRANCH_WEIGHT;
  const used = usedBranches instanceof Set
    ? usedBranches
    : new Set(Array.isArray(usedBranches) ? usedBranches : []);
  return used.has(card.branch) ? 1 : PILOT_WILD_UNUSED_BRANCH_WEIGHT;
}

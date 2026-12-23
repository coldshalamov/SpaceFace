// fh2-feel-swarm-curve-09b — the Bench sells gear only. The CRU-038 named-synthesis recipes
// (SURVIVAL_EVOLUTIONS, `evo_*` rows) left the Swarm armory with the trait rows: what remains on
// the Bench is guns, hulls, heals and call-ins, and the only evolutions in the game are the five
// pilot capstones in pilotTree.js. These tests drive the real draft system, the way the door does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import { ships } from '../src/systems/ships.js';
import { economy } from '../src/systems/economy.js';
import { TECH_NODES } from '../src/data/tech.js';
import { MODULES } from '../src/data/modules.js';
import { validateAttackTraitCatalog, ATTACK_TRAIT_BY_ID } from '../src/data/attackTraits.js';
import { assertTraitMapComplete } from '../src/data/adventureTraitMap.js';
import { PILOT_EVOLUTIONS } from '../src/data/pilotTree.js';
import { compileFittedAttackSpec } from '../src/systems/adventureMigration.js';
import { createRunState } from '../src/core/runState.js';

const MODULE_BY_ID = new Map(MODULES.map((def) => [def.id, def]));
// The 15 retired CRU-038 recipe ids (the set the shelf used to sell). Nothing in the game may
// carry one again — under it, beside it, or as a pilot evolution id.
const RETIRED_RECIPE_IDS = [
  'storm_carom', 'long_gravity', 'long_lance', 'long_grip', 'kicked_charges', 'forked_volley',
  'twin_bridle', 'fusion_drive', 'point_defense', 'snap_whip', 'battering_ram', 'greedy_tractor',
  'serrated_sweep', 'pulse_cadence', 'triad_volley',
];
// One retired part set the old synthesis was priced against, held the way a run holds spares.
const RETIRED_PARTS = ['mod_bank_shot', 'mod_relay_arc', 'mod_ion_payload'];

function shop({ cash = 400, hullId = 'ship_hawser', ruleset = 'swarm' } = {}) {
  const state = createGameState(4242);
  const bus = createBus();
  const events = [];
  for (const name of ['run:shopPurchased', 'module:equipped']) {
    bus.on(name, (payload) => events.push({ name, payload }));
  }
  const registry = { get: (name) => ({ ships, economy, survivalDraft })[name] };
  const ctx = { state, bus, registry, helpers: {} };
  economy.init(ctx); ships.init(ctx); economy.newGame(); ships.newGame();
  // The public Crucible launch supplies the complete arsenal to this ephemeral run.
  state.player.researchedNodes = TECH_NODES.map((n) => n.id);
  ships.buyShip({ defId: hullId, grant: true, setActive: true });
  runSession.init(ctx); survivalDraft.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset, seed: 4242, arenaId: 'helios_core' });
  let phase = 'loadout';
  for (const next of ['arena_intro', 'wave_intro', 'active', 'cleanup']) {
    bus.emit('run:transitionRequested', { expectedPhase: phase, nextPhase: next }); phase = next;
  }
  // Tests follow d4db73990f: the Swarm menu opens at the Bench, every tenth round (04_SWARM.md §2),
  // never after a boss round — rounds 5, 15 and 25 flow straight on.
  state.run.wave = 10;
  bus.emit('run:awardRequested', { credits: cash, reason: 'round_loot' });
  bus.emit('run:transitionRequested', { expectedPhase: 'cleanup', nextPhase: ruleset === 'swarm' ? 'refit' : 'draft' });
  return { state, bus, events };
}

function grantParts() {
  for (const defId of RETIRED_PARTS) ships.grantModule({ defId, reason: 'test:parts' });
}

test('the trait and module catalogs both carry the retired synthesis trait cleanly', () => {
  assert.equal(validateAttackTraitCatalog().ok, true, 'attack trait catalog stays valid');
  const trait = ATTACK_TRAIT_BY_ID.mod_storm_carom;
  assert.ok(trait, 'mod_storm_carom trait exists');
  assert.equal(trait.tier, 'evolution');
  const def = MODULE_BY_ID.get('mod_storm_carom');
  assert.ok(def, 'mod_storm_carom module def exists');
  assert.equal(def.slotType, 'utility');
  assert.equal(def.size, 'S');
  // The whole map still accounts for every trait, including the new one.
  assert.equal(assertTraitMapComplete().ok, true);
});

test('the recipe dataset left the tree, and no pilot evolution id collides with a recipe', async () => {
  const gone = await import('../src/data/survivalEvolutions.js').then(() => false, () => true);
  assert.equal(gone, true, 'survivalEvolutions.js is deleted — the Bench sells gear only');
  // The pilot evolutions in pilotTree.js are a different data set: no recipe ever touched one,
  // and no former recipe id wears a pilot evolution id. fh2-x-god-deck added the rope x mind
  // (Slingshot) and ram x mind (Pile Driver) pairs; the 2026-12-13 Rope ruling cut Slingshot (a
  // release push), so six now.
  assert.equal(PILOT_EVOLUTIONS.length, 6, 'the six pilot evolutions');
  const pilotIds = new Set(PILOT_EVOLUTIONS.map((row) => row.id));
  for (const recipeId of RETIRED_RECIPE_IDS) {
    assert.equal(pilotIds.has(recipeId), false, `recipe id ${recipeId} is not a pilot evolution`);
    assert.equal(pilotIds.has(`evo_${recipeId}`), false, `offer id evo_${recipeId} is not a pilot evolution`);
  }
});

test('a build holding every retired part sees no synthesis row on the live Bench', () => {
  const h = shop({ cash: 400 });
  grantParts();
  const offers = survivalDraft.currentOffers();
  assert.ok(offers.length > 0, 'the armory still opens and stocks the Bench');
  assert.equal(offers.some((offer) => offer.kind === 'evolution'), false,
    'no synthesis row rides the armory list any more');
  for (const offer of offers) {
    assert.equal(offer.id.startsWith('evo_'), false, `${offer.id} is not a retired synthesis row`);
  }
});

test('the gauntlet draft never listed a synthesis, and still does not', () => {
  const h = shop({ ruleset: 'scored' });
  grantParts();
  assert.equal(survivalDraft.currentOffers().some((o) => o.kind === 'evolution'), false);
});

test('the retired trait still compiles to the bounded storm: one bounce, a two-hop gated chain', () => {
  const entity = { id: 1, data: { defId: 'ship_hawser', fittings: ['wpn_pulse_laser_m', null, null, null, 'mod_storm_carom', null, null, null] } };
  const result = compileFittedAttackSpec(
    { run: createRunState({ kind: 'adventure' }) }, entity, 'wpn_pulse_laser_m');
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  const spec = result.spec;
  assert.equal(spec.trajectory.bounces, 1, 'exactly one bounce');
  assert.ok(spec.propagation && spec.propagation.chain, 'the storm chains');
  assert.equal(spec.propagation.chain.count, 2, 'two hops, not the loose three-part ceiling');
  assert.equal(spec.propagation.chain.requireBounce, true, 'direct hits cannot chain');
  assert.equal(spec.propagation.chain.prerequisiteStatus, 'status_ionized', 'the storm only feeds live targets');
  const statuses = (spec.payload || []).map((p) => p.statusId);
  assert.ok(statuses.includes('status_ionized'), 'hits Ionize so a bounced hit feeds the storm it joins');
});

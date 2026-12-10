// SWARM-08 / build_map row 270 — the arcade arsenal's breadth leg. fh2-feel-swarm-curve-09b
// retired the gun-gated synthesis rows; fh2-feel-swarm-curve-06 retired the gun_cycler passive
// shelf (Rapid Fire ranks replaced it). The Bench sells gear only. Seed 4242.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import { ships } from '../src/systems/ships.js';
import { economy } from '../src/systems/economy.js';
import { TECH_NODES } from '../src/data/tech.js';
import { swarmChain, swarmChainFireRateScale } from '../src/systems/swarmChain.js';
import { assertTraitMapComplete } from '../src/data/adventureTraitMap.js';

function shop({ cash = 400, wave = 5, ruleset = 'swarm' } = {}) {
  const state = createGameState(4242);
  const bus = createBus();
  const registry = { get: (name) => ({ ships, economy, survivalDraft })[name] };
  const ctx = { state, bus, registry, helpers: {} };
  economy.init(ctx); ships.init(ctx); economy.newGame(); ships.newGame();
  state.player.researchedNodes = TECH_NODES.map((n) => n.id);
  ships.buyShip({ defId: 'ship_hawser', grant: true, setActive: true });
  runSession.init(ctx); survivalDraft.init(ctx); swarmChain.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset, seed: 4242, arenaId: 'helios_core' });
  let phase = 'loadout';
  for (const next of ['arena_intro', 'wave_intro', 'active', 'cleanup']) {
    bus.emit('run:transitionRequested', { expectedPhase: phase, nextPhase: next }); phase = next;
  }
  state.run.wave = wave;
  bus.emit('run:awardRequested', { credits: cash, reason: 'round_loot' });
  bus.emit('run:transitionRequested', { expectedPhase: 'cleanup', nextPhase: 'draft' });
  return { state, bus };
}

test('the Bench stocks gear only — no synthesis row rides the armory', () => {
  assert.equal(assertTraitMapComplete().ok, true, 'the trait map still accounts for every trait');
  // The armory is the Bench, every tenth round (04_SWARM.md §2).
  const h = shop({ cash: 500, wave: 10 });
  const offers = survivalDraft.currentOffers();
  assert.ok(offers.length > 0, 'the armory still opens and stocks the Bench');
  for (const offer of offers) {
    assert.notEqual(offer.kind, 'evolution', `${offer.id} is a retired synthesis row`);
    assert.equal(offer.id.startsWith('evo_'), false, `${offer.id} is a retired evo_ row`);
  }
});

test('the passive shelf is retired: no passive row stocks, and legacy coils grant nothing', () => {
  assert.equal(swarmChainFireRateScale(), 1, 'no overdrive open reads stock cadence');

  // Tests follow d4db73990f: the armory is the Bench, every tenth round (04_SWARM.md §2) —
  // there is no shop after the round-five boss.
  const h = shop({ cash: 500, wave: 10 });
  const offers = survivalDraft.currentOffers();
  assert.ok(offers.length > 0, 'the armory still opens');
  assert.ok(!offers.some((offer) => offer.service === 'passive' || offer.id.startsWith('passive_')),
    'neither plated_hull nor gun_cycler rides the rail any more (Rapid Fire ranks replaced the cycler)');
  // A forged legacy coil record on the ledger bends nothing: the chain scale is overdrive only.
  h.state.run.modifiers.push({ kind: 'swarm_passive', passiveId: 'gun_cycler', count: 99 });
  assert.equal(swarmChainFireRateScale(), 1, 'the cooldown axis ignores retired passive copies');
});

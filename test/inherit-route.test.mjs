// fh2-inherit-route: borrowed in the Pit, owned in Adventure. One catalogue id (a ranked
// primitive) resolves to actual stock, a working route and the active pilot's capped
// fitted rank — through the live producers: the resolver in pilotAdventure and the
// Shipworks counter model (fittedRanksModel) over a real GameState. The Swarm milestone
// blueprints, the Yard Chit and the Saucer stay credentials BESIDE learning: earning one
// moves no fitted rank. Profiles compared: a fresh file, a cleared episode, a milestone.
// Run via own-tree: node scripts/test-kit/own-tree.mjs --own=... -- node --test test/inherit-route.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { ships } from '../src/systems/ships.js';
import { economy } from '../src/systems/economy.js';
import { fittedRanksModel } from '../src/ui/station/screens/shipworks.js';
import { recordSwarmBuild } from '../src/ui/uiRoot.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import {
  SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_FLAME_ID, SWARM_RANK_MIND_ID,
} from '../src/data/swarmRanks.js';
import {
  createAdventurePilot, normalizeAdventurePilot, resolveAdventureRankRoute,
} from '../src/data/pilotAdventure.js';
import { registerCrossoverReader } from '../src/data/swarmCrossover.js';

const SEED = 4242;
const HELIOS = 'station_helios';

test('fresh file: Bounce resolves to the Helios rig, the ticket gate and the Cinder episode, honestly ordered', () => {
  const route = resolveAdventureRankRoute(SWARM_RANK_BOUNCE_ID, {
    pilot: createAdventurePilot(), stationId: HELIOS,
  });
  assert.equal(route.fittedRank, 0, 'a fresh pilot owns no fitted Bounce');
  assert.deepEqual([route.traitId, route.rigId, route.techId],
    ['mod_bank_shot', 'mod_bank_shot', 'tech_ricochet_ballistics'],
    'the catalogue id names the real rig and its research');
  assert.deepEqual([route.hourOne.stationId, route.hourOne.price, route.hourOne.afterStarterTicket, route.hourOne.open],
    [HELIOS, 1500, true, false], 'the hour-one shelf is ticket-gated on a fresh file');
  assert.deepEqual([route.episode.id, route.episode.requires, route.episode.requiresMet],
    ['episode_sluice_run', ['episode_yard_raid'], false],
    'Cinder Bank Shot needs the Vesta yard raid first');
  assert.equal(route.lead.kind, 'shelf', 'the stocked local shelf leads, ahead of the distant episode');
  assert.match(route.note, /first ticket/, 'the prerequisite is stated, not hidden behind research');
  assert.match(route.note, /The Forge yard raid first, then The Cinder Sluice run/, 'the episode chain is stated in order');
  assert.deepEqual([route.milestone.blueprintId, route.milestone.round, route.milestone.earned],
    ['blueprint:bank_shot', 10, false], 'the milestone rides beside the routes, unearned');

  const shot = resolveAdventureRankRoute(SWARM_RANK_SHOT_ID, {
    pilot: createAdventurePilot(), stationId: HELIOS,
  });
  assert.deepEqual([shot.rigId, shot.hourOne.price, shot.hourOne.open, shot.lead.kind],
    ['mod_twin_mount', 1200, true, 'shelf'],
    'Vesta Twin Mount: Helios stocks rank one from first dock, so the shelf leads');
  assert.match(shot.note, /clear The Forge yard raid for the rank itself/,
    'the free Vesta episode route is stated beside the shelf (the panel shows it only where no key stands)');
});

test('a cleared episode grants the fitted rank itself; the milestone alone grants none', () => {
  const clearedPilot = normalizeAdventurePilot({
    ...createAdventurePilot(), fitted: { [SWARM_RANK_SHOT_ID]: 1, [SWARM_RANK_BOUNCE_ID]: 1 },
  });
  const cleared = resolveAdventureRankRoute(SWARM_RANK_BOUNCE_ID, {
    pilot: clearedPilot,
    clearedEpisodeIds: ['episode_yard_raid', 'episode_sluice_run'],
    starterTicketDone: true, stationId: HELIOS,
  });
  assert.equal(cleared.fittedRank, 1, 'the cleared Cinder run is already in the fitted record');
  assert.deepEqual([cleared.episode.cleared, cleared.episode.requiresMet], [true, true]);
  assert.equal(cleared.note, null, 'an episode already cleared is no longer a route to state');

  const midChain = resolveAdventureRankRoute(SWARM_RANK_BOUNCE_ID, {
    pilot: normalizeAdventurePilot({ ...createAdventurePilot(), fitted: { [SWARM_RANK_SHOT_ID]: 1 } }),
    clearedEpisodeIds: ['episode_yard_raid'],
    starterTicketDone: true, stationId: HELIOS,
  });
  assert.match(midChain.note, /clear The Cinder Sluice run for the rank itself/, 'yard raid cleared: Cinder is next, plainly');
  assert.doesNotMatch(midChain.note, /first/, 'no stale prerequisite survives the cleared raid');

  const milestoneOnly = resolveAdventureRankRoute(SWARM_RANK_BOUNCE_ID, {
    pilot: createAdventurePilot(),
    crossoverEarnedIds: ['blueprint:bank_shot'],
    stationId: HELIOS,
  });
  assert.deepEqual([milestoneOnly.milestone.earned, milestoneOnly.fittedRank, milestoneOnly.hourOne.open],
    [true, 0, true],
    'the Round-10 milestone opens the shelf early and teaches nothing: fitted Bounce stays 0');
  assert.equal(milestoneOnly.routes.some((route) => route.kind === 'milestone'), false,
    'the milestone is a credential beside the routes, never a route itself');

  const flame = resolveAdventureRankRoute(SWARM_RANK_FLAME_ID, {
    pilot: createAdventurePilot(), crossoverEarnedIds: ['blueprint:incendiary_payload'],
  });
  assert.deepEqual([flame.milestone.earned, flame.fittedRank, flame.rigId],
    [true, 0, 'mod_incendiary_payload'], 'Flame milestone likewise: stocked, not learned');

  const mind = resolveAdventureRankRoute(SWARM_RANK_MIND_ID, { pilot: createAdventurePilot() });
  assert.deepEqual([mind.swarmOnly, mind.rigId, mind.note, mind.lead], [true, null, null, null],
    'a primitive no Adventure source carries never points at a nonexistent shelf');
});

/** A pilot docked at Helios whose best Swarm run flew `nodes`, on the real counter. */
function pilot({ nodes = [], ticket = false, episodes = {}, fitted = null, credits = 5000 } = {}) {
  const state = createGameState(SEED);
  const bus = createBus();
  const ctx = { state, bus, helpers: {}, registry: { get: (name) => ({ economy })[name] || null } };
  economy.init(ctx);
  ships.init(ctx);
  economy.newGame();
  ships.newGame();
  state.player.credits = credits;
  if (ticket) state.missions.starterJobStep = { starter_hitch: 1 };
  state.missions.episodes = episodes;
  if (fitted) state.player.pilot = normalizeAdventurePilot({ ...state.player.pilot, fitted });
  state.ui.docked = true;
  state.ui.dockedStationId = HELIOS;
  state.run = { kind: 'survival', pilot: { nodes } };
  assert.equal(recordSwarmBuild(state, bus, { ruleset: SWARM_RULESET, outcome: 'defeat', score: 512 }), true,
    'the settle writer records the run');
  const hull = state.player.ownedShips[state.player.activeShipIndex];
  return { state, hull, row: (id) => fittedRanksModel(state, hull).best.rows.find((entry) => entry.id === id) };
}

test('the Shipworks panel states the working route where the counter refuses, and only there', () => {
  // Fresh file, Bounce flown twice in the Pit: the counter keeps Bank Shot behind research
  // at Helios before the first ticket — and the row now says what actually opens it.
  const fresh = pilot({ nodes: [SWARM_RANK_BOUNCE_ID, SWARM_RANK_BOUNCE_ID] });
  const locked = fresh.row(SWARM_RANK_BOUNCE_ID);
  assert.deepEqual([locked.defId, locked.note, locked.buy], ['mod_bank_shot', 'needs research', null],
    'the counter\'s own refusal still stands in the note');
  assert.match(locked.route, /first ticket/, 'the route names the ticket gate');
  assert.match(locked.route, /The Forge yard raid first, then The Cinder Sluice run/, 'and the episode chain');

  // After the first ticket the shelf sells: a card with a key carries no route.
  const ticketed = pilot({ ticket: true, nodes: [SWARM_RANK_BOUNCE_ID, SWARM_RANK_BOUNCE_ID] });
  const priced = ticketed.row(SWARM_RANK_BOUNCE_ID);
  assert.deepEqual([priced.price, priced.route], [1500, null], 'stocked locally, the buy key speaks alone');
  assert.ok(priced.buy, 'the control stands');

  // Cleared episodes: the rank the sluice granted is held, and the row counts it.
  const clearedRun = pilot({
    ticket: true,
    nodes: [SWARM_RANK_BOUNCE_ID, SWARM_RANK_BOUNCE_ID],
    episodes: {
      episode_yard_raid: { clearedAt: 100 },
      episode_sluice_run: { clearedAt: 200 },
    },
    fitted: { [SWARM_RANK_BOUNCE_ID]: 1 },
  });
  assert.equal(clearedRun.row(SWARM_RANK_BOUNCE_ID).held, 1,
    'the cleared episode\'s rank counts as held on the live hull model');
});

test('a milestone profile buys at the shelf early, with no fitted rank granted', () => {
  registerCrossoverReader(() => ({
    crossover: { earned: { 'blueprint:bank_shot': { wave: 10, at: 'test' } } },
  }));
  try {
    const profile = pilot({ nodes: [SWARM_RANK_BOUNCE_ID] });
    const row = profile.row(SWARM_RANK_BOUNCE_ID);
    assert.deepEqual([row.price, row.note, row.route], [1500, null, null],
      'the milestone stocks Bank Shot at Helios before the first ticket, at the shelf price');
    assert.ok(row.buy, 'the counter sells it: the milestone moved the shelf, through the live counter');
    assert.equal((profile.state.player.pilot?.fitted || {})[SWARM_RANK_BOUNCE_ID], undefined,
      'earning the milestone granted no fitted rank — learning is separate');
  } finally {
    registerCrossoverReader(null);
  }
});

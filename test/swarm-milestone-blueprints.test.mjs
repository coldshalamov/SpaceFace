// fh2-feel-swarm-curve-29: Swarm milestones stock Adventure fittings earlier.
// Reaching Round 10 / 20 / 30 in Swarm puts one named fitting on the Helios
// Shipworks shelf before its Adventure route opens it. Every fitting keeps an
// Adventure-only purchase route (first-ticket shelf, research, or the Pilot
// Tree); the milestone only moves the shelf earlier and grants no stat.
import assert from 'node:assert/strict';
import test from 'node:test';

import { MODULES } from '../src/data/modules.js';
import { PILOT_NODES } from '../src/data/pilotTree.js';
import {
  SWARM_RANK_BOUNCE_ID, SWARM_RANK_FLAME_ID, SWARM_RANK_MIND_ID,
} from '../src/data/swarmRanks.js';
import {
  applyCrossoverResult,
  crossoverFactsFor,
  emptyCrossover,
  registerCrossoverReader,
  SWARM_MILESTONE_BLUEPRINTS,
  swarmMilestoneBlueprintsForBestRound,
  swarmMilestoneFittingStocked,
} from '../src/data/swarmCrossover.js';
import { stationShopOffer } from '../src/systems/ships.js';
import { TECH_NODES } from '../src/data/tech.js';

const HELIOS = 'station_helios';

test('each milestone stocks exactly one fitting, by round reached', () => {
  assert.deepEqual(SWARM_MILESTONE_BLUEPRINTS.map((row) => row.round), [10, 20, 30]);
  assert.deepEqual(
    SWARM_MILESTONE_BLUEPRINTS.map((row) => row.fittingId),
    ['mod_bank_shot', 'mod_incendiary_payload', 'conjurer_strong_mind'],
  );
  assert.deepEqual(
    SWARM_MILESTONE_BLUEPRINTS.map((row) => [row.primitiveId, row.primitive, row.rank]),
    [
      [SWARM_RANK_BOUNCE_ID, 'Bounce', 1],
      [SWARM_RANK_FLAME_ID, 'Flame', 1],
      [SWARM_RANK_MIND_ID, 'Strong Mind', 1],
    ],
  );
  // Best round reached is the input: one new fitting per milestone, none before.
  assert.deepEqual(swarmMilestoneBlueprintsForBestRound(9), []);
  assert.deepEqual(
    swarmMilestoneBlueprintsForBestRound(10).map((row) => row.fittingId),
    ['mod_bank_shot'],
  );
  assert.deepEqual(
    swarmMilestoneBlueprintsForBestRound(20).map((row) => row.fittingId),
    ['mod_bank_shot', 'mod_incendiary_payload'],
  );
  assert.equal(swarmMilestoneBlueprintsForBestRound(30).length, 3);
});

test('the live settle producer earns each blueprint at its round, never in practice', () => {
  const atRound10 = applyCrossoverResult(
    emptyCrossover(),
    crossoverFactsFor({ ruleset: 'swarm', startWave: 1, wavesCleared: 10 }),
  );
  assert.deepEqual(atRound10.earned.map((row) => row.id), ['blueprint:bank_shot']);

  const atRound30 = applyCrossoverResult(
    atRound10.crossover,
    crossoverFactsFor({ ruleset: 'swarm', startWave: 1, wavesCleared: 30 }),
  );
  assert.deepEqual(
    atRound30.earned.map((row) => row.id),
    ['hull:ship_saucer', 'permit:yard_chit', 'blueprint:incendiary_payload', 'blueprint:strong_mind'],
  );

  const again = applyCrossoverResult(
    atRound30.crossover,
    crossoverFactsFor({ ruleset: 'swarm', startWave: 1, wavesCleared: 30 }),
  );
  assert.deepEqual(again.earned, [], 'an already-stocked blueprint never re-fires');

  const practice = applyCrossoverResult(
    emptyCrossover(),
    crossoverFactsFor({ ruleset: 'swarm', practice: true, startWave: 1, wavesCleared: 30 }),
  );
  assert.deepEqual(practice.earned, [], 'practice stocks nothing');
});

test('every fitting has an Adventure-only route, and the milestone stocks it earlier at Helios', (t) => {
  t.after(() => registerCrossoverReader(() => null));
  const byId = new Map(MODULES.map((def) => [def.id, def]));
  const techUnlocks = (moduleId) => TECH_NODES.some(
    (node) => Array.isArray(node.unlocks?.modules) && node.unlocks.modules.includes(moduleId),
  );

  // Bounce rank 1 — Bank Shot: the first-ticket Helios shelf (27b) and research both
  // open it in Adventure without any Swarm progress.
  const bankShot = byId.get('mod_bank_shot');
  assert.equal(bankShot.adventureOnly, true);
  assert.deepEqual(bankShot.shopOffers?.[HELIOS], { price: 1_500, afterStarterTicket: true });
  assert.ok(techUnlocks('mod_bank_shot'), 'Ricochet Ballistics research opens Bank Shot');

  // Flame rank 1 — Incendiary Payload: Adventure-only, opened by research.
  const incendiary = byId.get('mod_incendiary_payload');
  assert.equal(incendiary.adventureOnly, true);
  assert.ok(techUnlocks('mod_incendiary_payload'), 'Payload research opens Incendiary Payload');

  // Strong Mind rank 1: no rig carries it; its Adventure purchase is the Pilot Tree
  // node, behind the Adventure-only Telekinesis root.
  const strongMind = PILOT_NODES.find((node) => node.id === 'conjurer_strong_mind');
  const telekinesis = PILOT_NODES.find((node) => node.id === 'conjurer_telekinesis');
  assert.ok(strongMind && telekinesis, 'both Pilot Tree nodes exist');
  assert.equal(strongMind.needs, 'conjurer_telekinesis');
  assert.equal(telekinesis.adventureOnly, true);

  // The counter, through the live gate: nothing stocked before any route opens,
  // each fitting stocked at Helios once its milestone is proven — and nowhere else.
  registerCrossoverReader(() => null);
  assert.equal(stationShopOffer(bankShot, HELIOS, null), null, 'no ticket, no milestone: shelf shut');
  assert.equal(stationShopOffer(incendiary, HELIOS, null), null, 'no research, no milestone: shelf shut');

  registerCrossoverReader(() => ({
    crossover: { earned: { 'blueprint:bank_shot': { wave: 10, at: 't' } } },
  }));
  assert.equal(swarmMilestoneFittingStocked('mod_bank_shot', HELIOS), true);
  assert.deepEqual(stationShopOffer(bankShot, HELIOS, null), { price: 1_500, exclusive: false },
    'Round 10 stocks Bank Shot at its shelf price before the first ticket');
  assert.equal(stationShopOffer(bankShot, 'station_forge', null), null,
    'the milestone stocks Helios, not every yard');
  assert.equal(stationShopOffer(incendiary, HELIOS, null), null, 'Flame waits for Round 20');

  registerCrossoverReader(() => ({
    crossover: {
      earned: {
        'blueprint:bank_shot': { wave: 10, at: 't' },
        'blueprint:incendiary_payload': { wave: 20, at: 't' },
      },
    },
  }));
  assert.deepEqual(stationShopOffer(incendiary, HELIOS, null), { price: incendiary.price, exclusive: false },
    'Round 20 stocks Incendiary Payload at catalog price before its research');
});

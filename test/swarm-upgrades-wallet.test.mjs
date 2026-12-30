// META-01: the Scrap a pilot keeps, what it buys, and how an old save comes across.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { buyUpgradeStep, mergeScrap, migrateScrap, ownedUpgradeSteps, scrapBalance, swarmUpgradeRows } from '../src/data/swarmScrap.js';
import { SWARM_UPGRADES } from '../src/data/swarmUpgrades.js';
import { installRunHulls } from '../src/systems/survivalRun.js';
import {
  buyCrucibleUpgrade, emptyCrucibleProfile, loadCrucibleMeta, mergeCrucibleProfiles, parseCrucibleMeta, saveCrucibleMeta,
  settleCrucibleRun,
} from '../src/systems/survivalRecords.js';
import { installPlayerProfile, openPlayerProfile } from '../src/save/store/playerProfile.js';
import { campaignStore } from './helpers/campaignStore.mjs';
import { paidThrough } from './helpers/swarm-round-pay.mjs';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(String(key), String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

function saved(fields) {
  const storage = memoryStorage();
  assert.equal(saveCrucibleMeta({ ...emptyCrucibleProfile(), ...fields }, storage), true);
  return storage;
}

test('buying takes the listed price, fills one step, and stays bought', () => {
  const storage = saved({ scrap: { earned: 1700, paid: {}, settled: ['run:a'] } });
  assert.equal(buyCrucibleUpgrade('hull', storage).ok, true);
  assert.equal(buyCrucibleUpgrade('hull', storage).ok, true);
  let profile = loadCrucibleMeta(storage);
  assert.deepEqual(profile.scrap, { earned: 1700, paid: { hull: [400, 1200] }, settled: ['run:a'] });
  assert.equal(scrapBalance(profile), 100);
  assert.deepEqual(ownedUpgradeSteps(profile), { hull: 2 });

  const short = buyCrucibleUpgrade('hull', storage);
  assert.equal(short.ok, false);
  assert.equal(short.reason, 'short');
  assert.equal(buyCrucibleUpgrade('warp_core', storage).reason, 'unknown');
  profile = loadCrucibleMeta(storage);
  assert.equal(scrapBalance(profile), 100, 'a refused buy costs nothing');
  const hull = swarmUpgradeRows(profile)[0];
  assert.deepEqual([hull.steps, hull.max, hull.price, hull.buyable, hull.toGo], [2, 6, 3500, false, 3400]);
});

test('a buy that cannot be saved is refused', () => {
  const storage = saved({ scrap: { earned: 5000, paid: {}, settled: [] } });
  storage.setItem = () => { throw new Error('disk full'); };
  const bought = buyCrucibleUpgrade('guns', storage);
  assert.equal(bought.reason, 'save_failed');
  assert.deepEqual(ownedUpgradeSteps(bought.profile), {});
});

test('all 21 steps can be bought, and the last one ends the list', () => {
  const profile = { ...emptyCrucibleProfile(), scrap: { earned: 1_000_000, paid: {}, settled: [] } };
  let steps = 0;
  for (const row of SWARM_UPGRADES) {
    for (let bought = buyUpgradeStep(profile, row.id); bought.ok; bought = buyUpgradeStep(profile, row.id)) {
      profile.scrap = bought.scrap;
      steps += 1;
    }
    assert.equal(buyUpgradeStep(profile, row.id).reason, 'full');
  }
  assert.equal(steps, 21);
  assert.equal(1_000_000 - scrapBalance(profile), 277_850);
  assert.ok(swarmUpgradeRows(profile).every((row) => row.price === null && !row.buyable));
});

test('an old wallet, its ships and its ranks all come back as Scrap to spend', () => {
  const old = {
    schemaVersion: 1,
    hangar: {
      bounty: 250, ranks: { plating: 2, rerolls: 1, probe: 4 }, rerollsUsed: 3,
      settledKeys: ['run:4242'], ownedHulls: ['ship_wasp', 'ship_kestrel', 'ship_no_longer_made', 'raider_saucer'],
    },
  };
  const profile = parseCrucibleMeta(old);
  // 250 held, 800 + 400 for listed ships, 400 for one no longer made, 3 ranks at 500.
  assert.equal(scrapBalance(profile), 250 + 1200 + 400 + 1500);
  assert.deepEqual(profile.hangar.ownedHulls, ['ship_wasp', 'ship_kestrel', 'ship_no_longer_made']);
  assert.deepEqual(profile.scrap, { earned: 0, paid: {}, settled: [] });
  assert.equal(scrapBalance(parseCrucibleMeta(JSON.stringify(profile))), 3350, 'reading it again adds nothing');

  const state = createGameState(4242);
  installRunHulls(state, profile.hangar);
  assert.ok(state.player.ownedShips.some((row) => row?.defId === 'ship_wasp'), 'a bought ship still flies');
});

test('a damaged Scrap record reads as something safe', () => {
  for (const raw of [null, [], 'x', { earned: -5, paid: { hull: 'no', '__proto__': [1] }, settled: [1, null] }]) {
    assert.deepEqual(migrateScrap(raw), { earned: 0, paid: {}, settled: [] });
  }
  const profile = parseCrucibleMeta({ schemaVersion: 2, scrap: { earned: 900, paid: { hull: [400], tail: [300, 'x'] } } });
  assert.equal(scrapBalance(profile), 200, 'an upgrade from a newer build still cost what it cost');
  assert.deepEqual(ownedUpgradeSteps(profile), { hull: 1 });
  assert.equal(scrapBalance({ scrap: { earned: 100, paid: { hull: [400] } } }), 0, 'never below zero');
});

test('two copies of one pilot join without losing or doubling anything', () => {
  const a = { earned: 5000, paid: { hull: [400, 1200], tail: [9] }, settled: ['run:1', 'run:2'] };
  const b = { earned: 3000, paid: { hull: [400], guns: [500] }, settled: ['run:1', 'run:3'] };
  const both = mergeScrap(a, b);
  assert.equal(both.earned, 5000);
  assert.deepEqual(both.paid, { hull: [400, 1200], guns: [500], tail: [9] });
  assert.deepEqual([...both.settled].sort(), ['run:1', 'run:2', 'run:3']);
  assert.deepEqual(mergeScrap(both, both), both);

  // The same old wallet before and after it bought the Hitch is still one wallet.
  const before = { ...emptyCrucibleProfile(), hangar: { bounty: 1000 } };
  const after = { ...emptyCrucibleProfile(), hangar: { bounty: 600, ownedHulls: ['ship_kestrel'] } };
  for (const merged of [mergeCrucibleProfiles(before, after), mergeCrucibleProfiles(after, before)]) {
    assert.equal(scrapBalance(merged), 1000);
    assert.deepEqual(merged.hangar.ownedHulls, ['ship_kestrel']);
  }
});

test('a first death buys something, and never the whole shop', () => {
  // What the real rounds pay a new pilot whose chain averages x1.5.
  const steps = (earned) => {
    let profile = { ...emptyCrucibleProfile(), scrap: { earned, paid: {}, settled: [] } };
    for (let count = 0; ; count += 1) {
      const next = swarmUpgradeRows(profile).filter((row) => row.buyable).sort((a, b) => a.price - b.price)[0];
      if (!next) return count;
      profile = { ...profile, scrap: buyUpgradeStep(profile, next.id).scrap };
    }
  };
  const [two, three, four] = [2, 3, 4].map((round) => steps(paidThrough(round, 1.5)));
  assert.ok(two >= 1 && two <= 2, `round 2 buys ${two}`);
  assert.ok(three >= 1 && four <= 5 && three <= four, `rounds 3 and 4 buy ${three} and ${four}`);
});

for (const stale of [true, false]) {
  test(`a step bought on the page survives the finished run of a simulation that ${stale ? 'had not heard' : 'heard'} of it`, async (t) => {
    const { store } = await campaignStore(t);
    const page = openPlayerProfile(store, 'test', { crucible: mergeCrucibleProfiles });
    await page.ready;
    const start = emptyCrucibleProfile();
    start.scrap.earned = 1000;
    assert.ok(saveCrucibleMeta(start, page));
    const attempt = page.connectAttempt();
    t.after(() => { attempt.cancel(); attempt.port.close(); });
    const simulation = installPlayerProfile({ port: attempt.port, rows: attempt.rows });
    assert.equal(attempt.commit(), true);

    assert.equal(buyCrucibleUpgrade('hull', page).ok, true);
    if (!stale) await simulation.flush(); // the page's message has arrived
    const settled = settleCrucibleRun({
      result: { outcome: 'defeat', ruleset: 'swarm', wave: 3, wavesCleared: 2, credits: 0, runId: 'after-buying' },
      run: { ruleset: 'swarm', kind: 'survival', telemetry: { scrapEarned: 700, upgrades: { hull: 1 } } },
      storage: simulation,
    });
    assert.equal(settled.result.scrapKept, 700);
    if (!stale) assert.equal(settled.result.scrapTotal, 1300, 'the plate shows what is left to spend');
    await simulation.flush();
    assert.ok((await page.flush()).ok);

    const reopened = openPlayerProfile(store, 'test', { crucible: mergeCrucibleProfiles });
    await reopened.ready;
    const profile = loadCrucibleMeta(reopened);
    assert.deepEqual(profile.scrap.paid, { hull: [400] }, 'the step is still owned');
    assert.equal(profile.scrap.earned, 1700, 'the run paid once');
    assert.equal(scrapBalance(profile), 1300);
  });
}

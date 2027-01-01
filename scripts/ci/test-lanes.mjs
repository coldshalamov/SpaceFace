// Prints the test files one all-tests shard runs. The quick shards share every test but the slow
// ones; the last SLOW_SHARDS take those, with a longer limit per file. A long simulation in the
// quick lane would hold up its shard, and the limit it needs would let a hung quick test sit there.
//   node scripts/ci/test-lanes.mjs --shard=3/14
import { globSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SLOW_SHARDS = 2;

// Files that took over 100 seconds on GitHub, slowest first so the shards come out even.
// Add one when the quick lane's three minutes are too short for it.
export const SLOW_TESTS = [
  'test/anvil-receiver-delivery.test.mjs',
  'test/ceres-workfleet-production-delivery.test.mjs',
  'test/ceres-workfleet-production-cycle.test.mjs',
  'test/ceres-workfleet-seed49-route.test.mjs',
  'test/pq-029-03-npc-heads.test.mjs',
  'test/ceres-workfleet-rendezvous.test.mjs',
  'test/launch-browser.test.mjs',
  'test/wave-b10-throw-determinism.test.mjs',
  'test/ceres-workfleet-runtime.test.mjs',
  'test/candle-relighting-procession.test.mjs',
  'test/living-adventure-shift-runtime.test.mjs',
  'test/battle-core/lightPacks.test.mjs',
  'test/foundry-train.test.mjs',
  'test/foundry-endings.test.mjs',
  'test/pallet-jack-route.test.mjs',
  'test/wave-a6-opening-slice.test.mjs',
  'test/living-adventure-choir-runtime.test.mjs',
  'test/pq-138-05-evidence-ledger.test.mjs',
];

export const allTests = () => globSync('test/**/*.test.mjs').map((file) => file.replaceAll('\\', '/')).sort();

export function shardFiles(shard, shards, files) {
  const quick = shards - SLOW_SHARDS;
  if (!Number.isInteger(shard) || !(quick > 0) || shard < 1 || shard > shards) throw new Error('--shard=<number>/<count> is required');
  // A slow test that was renamed still runs, in the quick lane. ci-failures-report.test.mjs names the
  // stale line; stopping here would cost every shard its results.
  return shard > quick
    ? SLOW_TESTS.filter((file) => files.includes(file)).filter((_, i) => i % SLOW_SHARDS === shard - quick - 1)
    : files.filter((file) => !SLOW_TESTS.includes(file)).filter((_, i) => i % quick === shard - 1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [shard, shards] = (process.argv[2] || '').replace('--shard=', '').split('/').map(Number);
  console.log(shardFiles(shard, shards, allTests()).join('\n'));
}

// MACH-02 — "The chronicler has a hard cap on facts and prunes to it".
//
// The fact ledger has no array of its own: it IS `memory.stories[].nodes[]`. Before this line the
// archive's fact ceiling was the implicit product `maxStories * maxFactsPerStory` — two knobs
// `configFor` raises independently — and nothing enforced it, named it, or tested it. The line's
// own do-not also required cited facts to outlive uncited ones, which the eviction score ignored.
//
// Run: node --test test/chronicler-fact-cap.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_RETAINED_FACTS, DEFAULT_CONFIG, configFor } from '../src/chronicler/schema.js';
import { pruneMemory } from '../src/chronicler/ledger.js';
import { harness, chain, receipts } from '../tests/chronicler/harness.mjs';

const FULL_CHAIN = ['kill', 'aftermath', 'salvage', 'recovered', 'sold', 'law'];

function factCount(memory) {
  return memory.stories.reduce((n, s) => n + s.nodes.length, 0);
}

/** A minimal memory shaped the way `pruneMemory` actually reads one: no schema, no registry. */
function archiveMemory({ stories, maxStories, incubationSeconds = 0 }) {
  return {
    config: { maxStories, incubationSeconds },
    stories,
    activeWanted: null,
    metrics: { storiesEvicted: 0 },
  };
}
function syntheticStory(sequence, nodeCount, { cited = false, createdAt = 0 } = {}) {
  const nodes = [];
  for (let i = 0; i < nodeCount; i++) {
    nodes.push({ id: `ch:f:${sequence}:${i}`, stage: 'kill', t: createdAt, seq: sequence * 1000 + i });
  }
  return {
    id: `ch:s:${sequence}`, sequence, createdAt, updatedAt: createdAt,
    nodes, edges: [], groups: [], revision: 1,
    announcedRevision: cited ? 1 : 0, newsRevision: 0, radioRevision: 0,
  };
}

test('the fact ceiling is a named constant that does not narrow the shipped defaults', () => {
  assert.equal(typeof MAX_RETAINED_FACTS, 'number');
  assert.ok(Number.isInteger(MAX_RETAINED_FACTS) && MAX_RETAINED_FACTS > 0,
    'MAX_RETAINED_FACTS must be a positive integer');
  // The defaults' product must stay at or under the ceiling, or this line would silently retune
  // every existing save's retention instead of naming a bound.
  const defaultProduct = DEFAULT_CONFIG.maxStories * DEFAULT_CONFIG.maxFactsPerStory;
  assert.ok(defaultProduct <= MAX_RETAINED_FACTS,
    `default retention ${defaultProduct} exceeds the ceiling ${MAX_RETAINED_FACTS}`);
  // And `configFor` must stay byte-canonical: restoreMemory rejects a load whose recorded config is
  // not exactly configFor(config), so naming a bound must never make a valid save unloadable.
  assert.deepEqual(configFor({}), DEFAULT_CONFIG);
  assert.deepEqual(configFor(configFor({})), configFor({}));
});

test('an archive over the fact ceiling is pruned even when it is under the story ceiling', () => {
  // 60 stories of 80 facts each is 4800 facts but only 60 stories — legal on every story-count
  // knob, and the exact shape the old rule could not see.
  const stories = [];
  for (let i = 1; i <= 60; i++) stories.push(syntheticStory(i, 80, { createdAt: i * 10 }));
  const memory = archiveMemory({ stories, maxStories: 96 });
  assert.equal(factCount(memory), 4800);
  assert.ok(4800 > MAX_RETAINED_FACTS);

  pruneMemory(memory, new Map(), 100000);

  assert.ok(factCount(memory) <= MAX_RETAINED_FACTS,
    `fact ceiling not enforced: ${factCount(memory)} > ${MAX_RETAINED_FACTS}`);
  assert.ok(memory.stories.length <= 96);
  assert.ok(memory.metrics.storiesEvicted > 0);
});

test('the fact ceiling does not disturb an archive already inside it', () => {
  const stories = [];
  for (let i = 1; i <= 40; i++) stories.push(syntheticStory(i, 80, { createdAt: i * 10 }));
  const memory = archiveMemory({ stories, maxStories: 96 });
  const before = stories.map(s => s.id);
  pruneMemory(memory, new Map(), 100000);
  assert.deepEqual(memory.stories.map(s => s.id), before, 'a within-bound archive must not be pruned');
  assert.equal(memory.metrics.storiesEvicted, 0);
});

test('a 10,000-fact seed-4242 soak stays under the ceiling with no dangling lineage', () => {
  const h = harness({}, 4242);
  let emitted = 0;
  let peakFacts = 0;
  let peakStories = 0;
  // ~1,430 seven-fact episodes is a little over 10,000 facts. Step every episode so the pending
  // inbox never outgrows maxPending and the soak exercises the real update path, not a shortcut.
  for (let i = 0; i < 1440; i++) {
    chain(h, { t: 10 + i * 7, suffix: `-${i}` });
    emitted += receipts(`-${i}`).length;
    h.step(11 + i * 7);
    const d = h.system.diagnostics();
    peakFacts = Math.max(peakFacts, d.facts);
    peakStories = Math.max(peakStories, d.stories);
  }
  assert.ok(emitted > 10000, `soak emitted only ${emitted} facts`);

  assert.ok(peakFacts <= MAX_RETAINED_FACTS,
    `soak peaked at ${peakFacts} retained facts, above the ${MAX_RETAINED_FACTS} ceiling`);
  assert.ok(peakStories <= DEFAULT_CONFIG.maxStories,
    `soak peaked at ${peakStories} stories, above maxStories`);

  const saved = h.system.serialize();
  // Whole-story eviction is the contract: an edge may only name nodes inside its own story.
  let chains = 0;
  for (const s of saved.stories) {
    const ids = new Set(s.nodes.map(f => f.id));
    assert.ok(s.edges.every(e => ids.has(e.from) && ids.has(e.to)),
      `dangling edge in ${s.id}: the cap amputated a causal proof`);
    const stages = new Set(s.nodes.map(f => f.stage));
    if (FULL_CHAIN.every(stage => stages.has(stage))) chains++;
  }
  assert.ok(chains > 0, 'no complete causal chain survived the soak');
  assert.ok(h.system.diagnostics().storiesEvicted > 0, 'the soak evicted nothing — it proved nothing');
});

test('a cited episode outlives uncited peers of equal standing, but still ages out', () => {
  // Three weak, fully ANNOUNCED episodes (announcedRevision > 0) against a flood of fresh, louder,
  // never-published ones. Published evidence is not the same thing as evidence nobody has seen.
  const h = harness({
    maxStories: 4, settleSeconds: 0, incubationSeconds: 0,
    publishNews: false, offerRadio: false,
  }, 4242);

  const cited = [];
  for (let i = 0; i < 3; i++) {
    chain(h, { t: 10 + i * 10, suffix: `-cited${i}`, through: 2 });
    h.step(11 + i * 10);
    cited.push(`-cited${i}`);
  }
  const settled = h.system.serialize().stories.filter(s => s.announcedRevision > 0);
  assert.equal(settled.length, 3, 'the cited fixtures did not actually settle/announce');

  // Fresh uncited episodes, each scoring far higher than the thin cited ones.
  for (let i = 0; i < 24; i++) {
    chain(h, { t: 200 + i * 10, suffix: `-fresh${i}` });
    h.step(201 + i * 10);
  }

  const survivors = h.system.serialize().stories;
  assert.ok(survivors.length <= 4, 'retention cap not respected');
  // Identity, not the announced flag: with settleSeconds 0 the fresh episodes settle too, so
  // `announcedRevision` stops discriminating once the flood lands. Name the fixtures instead.
  const isCitedFixture = s => s.nodes.some(f => String(f.subject?.id || '').includes('-cited'));
  const keptCited = survivors.filter(isCitedFixture).length;
  assert.equal(keptCited, 3,
    'an announced episode was evicted ahead of an uncited peer — the line\'s do-not is violated');
  assert.equal(survivors.length - keptCited, 1,
    'the citation bonus is not discriminating: too many uncited episodes survived the flood');
});

test('a cited episode is protected, not immortal: it is still evictable once it is the coldest', () => {
  // The do-not is "do not drop cited facts BEFORE uncited ones" — a lexicographic cited-first rule
  // would satisfy that letter forever and starve the archive. Citation must decay.
  const stories = [];
  for (let i = 1; i <= 8; i++) {
    stories.push(syntheticStory(i, 4, { createdAt: i * 1000, cited: i === 1 }));
  }
  // A very old story: agePenalty saturates at 35, the cited bonus is worth 100. To be evictable it
  // must be the lowest scorer, which requires the peers to be newer AND worth more than it.
  stories[0].createdAt = 1;
  stories[0].updatedAt = 1;
  const memory = archiveMemory({ stories, maxStories: 7, incubationSeconds: 0 });
  const views = new Map(stories.slice(1).map(s => [s.id, { score: 1000 }]));

  pruneMemory(memory, views, 100000);

  assert.equal(memory.stories.length, 7);
  assert.ok(!memory.stories.some(s => s.id === 'ch:s:1'),
    'the cited episode survived against only uncited peers — the citation bonus never decays');
});

test('a soak archive round-trips through serialize/deserialize byte-for-byte', () => {
  const h = harness({ maxStories: 6 }, 4242);
  for (let i = 0; i < 40; i++) { chain(h, { t: 10 + i * 10, suffix: `-rt${i}` }); h.step(11 + i * 10); }
  const saved = h.system.serialize();

  h.system.deserialize(saved);
  assert.deepEqual(h.system.serialize(), saved,
    'a bounded archive must survive its own save boundary unchanged');
});

// ── K2 (plans/first-hour/ADVENTURE_WORLD.md) — archive limits without losing the latest meaning ──
// Adversary arms: cross the MAX_RETAINED_FACTS ceiling by one and by a full batch through the real
// harness path, then save/restore/append. Required retained facts per the card: the newest headline,
// its causal references, and unresolved (pending-parent) facts. No production fix lives here: a
// failing assertion IS the shrunk defect. Ceiling rule under test: pruneMemory whole-story eviction
// (ledger.js) with over = max(stories-maxStories, facts-MAX_RETAINED_FACTS) read as a STORY count.
const K2_CONFIG = {
  maxStories: 256, maxFactsPerStory: 96, maxPending: 512, factsPerUpdate: 128,
  incubationSeconds: 0, settleSeconds: 3600, publishNews: false, offerRadio: false,
};
const k2Facts = (h) => h.system.serialize().stories.flatMap(s => s.nodes);
function k2Marker(h, i, prefix = 'k2') {
  const t = 10 + i * 10;
  chain(h, { t, suffix: `-${prefix}${i}` });
  for (let k = 0; k < 9; k++) {
    h.emit(t, 'chronicler:provenance', { receiptId: `cargo-${prefix}-${i}-${k}`, stage: 'recovered',
      source: { kind: 'marker', id: `aft-morrow-${prefix}${i}` }, actorId: 1, commodityId: 'cmdty_salvage',
      qty: 1, sectorId: 'helios', visibility: 'public' });
  }
  h.step(t + 1);
}
/** 256 stories x 16 facts = exactly MAX_RETAINED_FACTS facts, nextFact 4097. */
function k2AtCap(h) {
  for (let i = 0; i < 256; i++) k2Marker(h, i);
  const saved = h.system.serialize();
  assert.equal(k2Facts(h).length, MAX_RETAINED_FACTS, `fixture must sit exactly at the ceiling, got ${k2Facts(h).length}`);
  assert.equal(saved.stories.length, 256);
  assert.equal(saved.nextFact, MAX_RETAINED_FACTS + 1);
  return saved;
}
const k2Orphan = (h, t) => {
  h.at(t);
  return h.system.capture('chronicler:provenance', { receiptId: 'cargo-orphan-k2', stage: 'recovered',
    source: { kind: 'marker', id: 'aft-morrow-orphan-none' }, actorId: 1, commodityId: 'cmdty_salvage',
    qty: 1, sectorId: 'helios', visibility: 'public' });
};
const k2Headline = (h, t, markerId) => {
  h.at(t);
  return h.system.capture('news:headline', { headline: 'K2 NEWEST HEADLINE MARKER', kind: 'aftermath', markerId });
};

test('K2-A cross by one: newest headline, unresolved fact and causal chain survive at the ceiling', () => {
  const h = harness(K2_CONFIG, 4242);
  k2AtCap(h);

  const orphanId = k2Orphan(h, 3000);
  h.step(3001);
  const orphan = k2Facts(h).find(f => f.id === orphanId);
  assert.ok(orphan, `unresolved fact ${orphanId} lost crossing the ceiling by one (retained=${k2Facts(h).length}, storiesEvicted=${h.system.diagnostics().storiesEvicted})`);
  assert.equal(orphan.parentStatus, 'pending');

  const headlineId = k2Headline(h, 3010, 'aft-k2new');
  h.step(3011);
  const headline = k2Facts(h).find(f => f.id === headlineId);
  assert.ok(headline, `newest headline ${headlineId} lost crossing the ceiling by one (retained=${k2Facts(h).length}, storiesEvicted=${h.system.diagnostics().storiesEvicted})`);
  assert.equal(headline.details.note, 'K2 NEWEST HEADLINE MARKER');

  const base = h.system.serialize().nextFact;
  chain(h, { t: 4000, suffix: '-k2last' });
  h.step(4001);
  const chainFacts = k2Facts(h).filter(f => f.seq >= base && f.seq < base + 7);
  assert.equal(chainFacts.length, 7,
    `newest causal chain truncated: retained seqs ${chainFacts.map(f => f.id).join(',')}`);
  assert.ok(chainFacts.filter(f => f.stage !== 'kill').every(f => f.parentStatus === 'resolved'),
    `causal refs unresolved: ${chainFacts.map(f => `${f.id}:${f.stage}:${f.parentStatus}`).join(',')}`);
  const chainStory = h.system.serialize().stories.find(s => s.nodes.some(f => f.seq === base));
  assert.ok(chainStory.nodes.filter(f => f.seq >= base && f.seq < base + 7).length === 7
    && chainStory.edges.length >= 6,
    `chain split across eviction in ${chainStory.id}: ${chainStory.nodes.length} nodes, ${chainStory.edges.length} edges`);

  // Whole-story eviction cannot split a causal proof, so crossing by one
  // fact lands below the ceiling by up to one story — never above it.
  assert.ok(k2Facts(h).length <= MAX_RETAINED_FACTS && k2Facts(h).length > MAX_RETAINED_FACTS - 96,
    `retained=${k2Facts(h).length} after +1/+1/+7 crossings, ceiling=${MAX_RETAINED_FACTS}`);
  assert.equal(h.system.serialize().nextFact, base + 7, 'next ID must stay monotonic, never reused');
  const retainedIds = k2Facts(h).map(f => f.id);
  assert.equal(new Set(retainedIds).size, retainedIds.length, 'duplicate fact id retained after crossing');
  assert.ok(k2Facts(h).every(f => f.seq < base + 7), 'retained fact minted past nextFact');
});

test('K2-B cross by a full batch: retained stays at the ceiling, newest batch intact, no quadratic step', () => {
  const h = harness(K2_CONFIG, 4242);
  k2AtCap(h);

  for (let i = 0; i < 8; i++) {
    const t = 3000 + i * 10;
    chain(h, { t, suffix: `-kb${i}` });
    for (let k = 0; k < 9; k++) {
      h.emit(t, 'chronicler:provenance', { receiptId: `cargo-kb-${i}-${k}`, stage: 'recovered',
        source: { kind: 'marker', id: `aft-morrow-kb${i}` }, actorId: 1, commodityId: 'cmdty_salvage',
        qty: 1, sectorId: 'helios', visibility: 'public' });
    }
  }
  const started = performance.now();
  h.step(3100);
  const elapsedMs = performance.now() - started;

  const batchBase = MAX_RETAINED_FACTS + 1;
  const newest = k2Facts(h).filter(f => f.seq >= batchBase + 112 && f.seq < batchBase + 128);
  assert.equal(newest.length, 16, `newest batch marker lost facts: retained=${newest.length} of 16`);
  assert.ok(k2Facts(h).length <= MAX_RETAINED_FACTS && k2Facts(h).length > MAX_RETAINED_FACTS - 96,
    `batch crossing retained=${k2Facts(h).length}, ceiling=${MAX_RETAINED_FACTS}, stories=${h.system.serialize().stories.length}, storiesEvicted=${h.system.diagnostics().storiesEvicted}`);
  assert.ok(h.system.serialize().stories.length <= 256);
  assert.equal(h.system.serialize().nextFact, MAX_RETAINED_FACTS + 129);
  assert.ok(elapsedMs < 5000, `batch step took ${elapsedMs.toFixed(1)}ms — quadratic blowup at the ceiling`);
});

test('K2-C save/restore/append after crossing: required facts and next ID continue the sequence', () => {
  const h = harness(K2_CONFIG, 4242);
  k2AtCap(h);
  const lostHeadlineId = k2Headline(h, 3000, 'aft-k2new');
  h.step(3001);
  const crossedNextFact = h.system.serialize().nextFact;

  const saved = JSON.parse(JSON.stringify(h.system.serialize()));
  h.system.deserialize(saved);
  assert.equal(JSON.stringify(h.system.serialize()), JSON.stringify(saved),
    'restored crossed archive differs from its save');
  assert.equal(h.system.serialize().nextFact, crossedNextFact,
    `nextFact moved across restore: ${h.system.serialize().nextFact} != ${crossedNextFact}`);

  const appendedId = k2Headline(h, 4000, 'aft-k2afterrestore');
  assert.equal(appendedId, `ch:f:${crossedNextFact}`,
    `append after restore minted ${appendedId}, expected ch:f:${crossedNextFact} (no reuse of ${lostHeadlineId})`);
  h.step(4001);
  const headline = k2Facts(h).find(f => f.id === appendedId);
  assert.ok(headline, `post-restore newest headline ${appendedId} lost (retained=${k2Facts(h).length}, storiesEvicted=${h.system.diagnostics().storiesEvicted})`);
  assert.ok(k2Facts(h).length <= MAX_RETAINED_FACTS && k2Facts(h).length > MAX_RETAINED_FACTS - 96,
    `post-append retained=${k2Facts(h).length} (whole-story eviction may land below the ceiling)`);
  assert.equal(h.system.serialize().nextFact, crossedNextFact + 1);
  assert.ok(h.system.serialize().stories.every(s => s.sequence < h.system.serialize().nextStory),
    'restored story sequence does not advance past nextStory');
});

test('K2-D below-limit archive round-trips byte-for-byte, twice', () => {
  const h = harness(K2_CONFIG, 4242);
  for (let i = 0; i < 10; i++) k2Marker(h, i);
  const orphanId = k2Orphan(h, 500);
  const headlineId = k2Headline(h, 510, 'aft-k2below');
  h.step(511);
  assert.ok(k2Facts(h).length < MAX_RETAINED_FACTS, 'fixture must stay below the ceiling');

  const saved = JSON.parse(JSON.stringify(h.system.serialize()));
  const expected = JSON.stringify(saved);
  h.system.deserialize(JSON.parse(expected));
  assert.equal(JSON.stringify(h.system.serialize()), expected, 'first restore changed a below-limit archive');
  h.system.deserialize(JSON.parse(expected));
  assert.equal(JSON.stringify(h.system.serialize()), expected, 'second restore changed a below-limit archive');
  assert.equal(k2Facts(h).find(f => f.id === orphanId)?.parentStatus, 'pending');
  assert.equal(k2Facts(h).find(f => f.id === headlineId)?.details.note, 'K2 NEWEST HEADLINE MARKER');
  assert.equal(h.system.serialize().nextFact, saved.nextFact);
});

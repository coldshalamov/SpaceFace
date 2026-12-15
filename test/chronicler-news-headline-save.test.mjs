// A news headline becomes a chronicler fact (normalize.js 'news:headline', stage 'story'), so a save that
// carries one must load back. persistence.js validates every saved fact against EVENT_STAGES and a detail-key
// whitelist; a recordable event missing from either made `Continue` throw "reading 'includes'" on any run that
// had seen a headline, including a fresh New Game (the opening news line is one).
// Run: node --test test/chronicler-news-headline-save.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { createSimulation } from '../src/core/sim.js';
import { chronicler } from '../src/systems/chronicler.js';
import { CHRONICLER_VERSION, FACT_EVENTS } from '../src/chronicler/schema.js';
import { restorePrepareSaveJsonAsync } from '../src/save/saveWorker.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';

function boot() {
  const sim = createSimulation({ seed: 4242, systems: [chronicler] });
  sim.state.mode = 'flight';
  sim.state.world.currentSectorId = 'sector_ceres_belt';
  return { sim, state: sim.state, bus: sim.bus, chron: sim.registry.get('chronicler') };
}
const facts = (state) => state.chronicler.stories.flatMap((s) => s.nodes);

test('a recorded news headline survives serialize/deserialize', () => {
  const t = boot();
  t.bus.emit('news:headline', { headline: 'AFTERMATH REPORTED IN THE TALLY: SHIP WRECKAGE NOW DRIFTING ON THE LANE.', kind: 'aftermath', markerId: 'aft_demo' });
  t.sim.step();
  const before = facts(t.state).filter((f) => f.event === 'news:headline');
  assert.equal(before.length, 1, 'the headline was recorded as a fact');
  const snapshot = JSON.parse(JSON.stringify(t.chron.serialize()));
  assert.doesNotThrow(() => t.chron.deserialize(snapshot), 'the saved headline validates on load');
  const after = facts(t.state).filter((f) => f.event === 'news:headline');
  assert.equal(after.length, 1);
  assert.equal(after[0].details.note, before[0].details.note);
});

test('the oldest supported tether fixture restores an empty archive through the incremental Chronicler owner', async () => {
  const raw = await readFile(new URL('./fixtures/saves/continue-v26-tether.json', import.meta.url), 'utf8');
  const prepared = await restorePrepareSaveJsonAsync(raw, CURRENT_VERSION);
  assert.equal(prepared.ok, true);
  assert.equal(prepared.version, 26);
  assert.deepEqual(prepared.env.data.chronicler, {});
  const t = boot();
  try {
    t.bus.emit('news:headline', { headline: 'KEEP OUTGOING CAMPAIGN SEPARATE', kind: 'aftermath' });
    t.sim.step();
    assert.equal(facts(t.state).length, 1);
    t.state.simTime = prepared.env.data.entities.simTime;
    const restore = t.chron.deserializeChunked(prepared.env.data.chronicler);
    assert.equal(restore.next().done, false);
    assert.equal(facts(t.state).length, 1, 'candidate validation leaves live history alone');
    assert.equal(restore.next().done, true);
    assert.equal(facts(t.state).length, 0);
    assert.equal(t.state.chronicler.clock, 2);
  } finally {
    t.sim.dispose();
  }
});

test('partial or versioned malformed archives fail without clearing live memory', () => {
  const t = boot();
  try {
    t.bus.emit('news:headline', { headline: 'THE ARCHIVE REMEMBERS', kind: 'aftermath' });
    t.sim.step();
    const before = t.chron.serialize();
    for (const input of [{ schemaVersion: CHRONICLER_VERSION + 1 }, { stories: [] }, []]) {
      assert.throws(() => t.chron.deserialize(input), /unsupported schemaVersion/);
      assert.deepEqual(t.chron.serialize(), before);
    }
    assert.throws(() => t.chron.deserialize({ schemaVersion: CHRONICLER_VERSION }), /config must be an object/);
    assert.deepEqual(t.chron.serialize(), before);
  } finally {
    t.sim.dispose();
  }
});

test('every event the chronicler can record has a stage table entry, so no saved fact can throw on load', async () => {
  const src = await (await import('node:fs/promises')).readFile(new URL('../src/chronicler/persistence.js', import.meta.url), 'utf8');
  const table = src.slice(src.indexOf('const EVENT_STAGES'), src.indexOf('function check('));
  for (const event of FACT_EVENTS) assert.ok(table.includes(`'${event}'`), `EVENT_STAGES is missing ${event}`);
});

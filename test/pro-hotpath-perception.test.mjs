import assert from 'node:assert/strict';
import test from 'node:test';
import { createHotpathTrace, installHotpathReference, runHotpathPair } from './helpers/hotpathReference.mjs';

// Exact original owner from master; the frozen source also works in shallow CI clones.
const reference = [{ path: 'src/ai/perception.js',
  fixture: 'test/fixtures/pro-hotpath/perception.master.js.gz',
  sha256: '9646367406c5d0be54396e2665d2897787a8e0321dff7a3ea8cafb9c92f16d46' }];

if (process.env.SF_HOTPATH_TRACE) {
  if (process.env.SF_HOTPATH_ARM === 'reference') installHotpathReference(reference);
  const { PerceptionMemory, POOLED_SENSOR_CONTACT } = await import('../src/ai/perception.js');
  const { NORMALIZED_SENSOR_FRAME_FLAG } = await import('../src/ai/contracts.js');
  const trace = createHotpathTrace(process.env.SF_HOTPATH_TRACE);
  const ticks = Number(process.env.SF_HOTPATH_TICKS || 3600);
  const events = [];
  const modes = [true, false].map(freezeResults => ({ freezeResults,
    memory: new PerceptionMemory({ memoryTicks: 300, confidenceFloor: 0.08, freezeResults,
      trace: { emit(event) { events.push({ freezeResults, event }); } } }), retained: [] }));
  const ids = [2, '2', 10, '10', 'a|b', -1, 0, 'cold'];
  const pools = new Map();
  let repeated = false, rewound = false, restored = false, forgotten = false;
  try {
    for (let tick = 1; tick <= ticks; tick++) {
      events.length = 0;
      const results = [];
      for (const mode of modes) {
        for (const observer of [1, 'observer']) {
          const contacts = [];
          const observedTick = tick % 257 === 0 ? tick - 20 : tick;
          if (observedTick !== tick) rewound = true;
          for (let index = 0; index < ids.length; index++) {
            if ((tick + index * 31) % 540 > 300) continue;
            const key = `${mode.freezeResults}|${observer}|${index}`;
            let contact = pools.get(key);
            if (!contact) { contact = {}; pools.set(key, contact); }
            Object.assign(contact, { id: ids[index], kind: index % 3 === 0 ? 'hazard' : 'ship',
              team: index % 2, classification: 'live_hostile', pos: { x: tick + index, z: -index },
              vel: { x: index / 4, z: tick % 7 }, radius: 8 + index, planarRadius: 10 + index,
              alive: true, valid: true, visible: tick % 13 !== 0, confidence: index === 6 ? 0.08 : 0.4 + index / 16,
              threat: index / 8, hostile: index % 2 === 0, targetId: observer, ownerId: null,
              disabled: tick % 37 === 0, tumbling: false, tethered: false, exposed: false,
              ownedBySelf: false, objectiveValue: 0, fortifyTarget: false, massClass: 'medium',
              operationalMassBand: 'medium', mobilityBand: 'high', cargoBand: 'empty',
              tetherabilityBand: 'good', tags: index === 7 ? ['cold_dressing', 'solid'] : ['armed'] });
            if (!mode.freezeResults) contact[POOLED_SENSOR_CONTACT] = true;
            contacts.push(contact);
            if (index === 1 && tick % 17 === 0) contacts.push(contact);
          }
          const frame = { tick: observedTick,
            self: { id: observer, pos: { x: tick / 2, z: 0 }, vel: { x: 1, z: 0 },
              team: 1, capabilities: ['sensor'], hullFraction: 1 }, contacts,
            events: tick % 19 === 0 ? [{ kind: 'damage', tick, amount: tick % 23 }] : [] };
          // Exercise both ordinary contract normalization and canonical pooled rows.
          if (!mode.freezeResults || tick % 2 === 0) frame[NORMALIZED_SENSOR_FRAME_FLAG] = true;
          const result = mode.memory.observe(observer, frame, observedTick);
          results.push({ freezeResults: mode.freezeResults, observer, result: structuredClone(result) });
          if (tick % 79 === 0) {
            const repeat = { ...frame, contacts: contacts.slice(1) };
            results.push({ repeat: true, freezeResults: mode.freezeResults, observer,
              result: structuredClone(mode.memory.observe(observer, repeat, observedTick)) });
            repeated = true;
          }
          if (mode.freezeResults && tick % 113 === 0) {
            mode.retained.push({ value: result, snapshot: structuredClone(result) });
            if (mode.retained.length > 4) mode.retained.shift();
          }
          if (tick === 1200) {
            delete mode.memory.byEntity.get(observer).observedThroughTick;
            restored = true;
          }
          if (tick === 1800 && observer === 'observer') {
            mode.memory.forgetEntity(observer);
            forgotten = true;
          }
        }
        for (const retained of mode.retained) {
          assert.deepEqual(retained.value, retained.snapshot,
            'a later sensor frame cannot rewrite a durable perception snapshot');
        }
      }
      trace.write({ tick, results, events, owned: modes.map(mode => ({
        freezeResults: mode.freezeResults, byEntity: mode.memory.byEntity, seenScratch: mode.memory.seenScratch,
      })), repeated, rewound, restored, forgotten });
    }
    assert.equal(repeated && rewound && restored && forgotten, true);
  } finally { trace.close(); }
} else {
  test('perception preserves 3600 ticks of live/frozen owned memory, aging and ordered traces', () => {
    runHotpathPair({ child: 'test/pro-hotpath-perception.test.mjs', rows: reference,
      ticks: 3600, label: 'perception allocation reuse' });
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRatchets, measureDeadConnections, tightenRatchets } from '../scripts/engine/check-arch.mjs';

const systems = [
  { id: 'voice', lane: 'worker', binding: { module: '../ui/arbiter.js' } },
  { id: 'chart', lane: 'presentation', aliases: ['map'] },
];
const measure = sources => ({ rows: { deadConnections: measureDeadConnections(sources, systems) } });

test('a new dead button fails even when another is repaired in the same change', () => {
  const sources = new Map([
    ['src/ui/chart.js', "bus.emit('chart:open');"],
    ['src/data/jobs.js', "export const trigger = { event: 'job:done' };"],
    ['src/systems/jobs.js', "bus.queue('job:done');"],
  ]);
  const baseline = measure(sources);
  assert.deepEqual(baseline.rows.deadConnections.counts, { 'unheard chart:open': 1 });
  const limits = { rows: { deadConnections: { kind: 'count', ...baseline.rows.deadConnections } } };
  sources.set('src/ui/chart.js', "bus?.emit?.('chart:close');");
  const result = evaluateRatchets(measure(sources), limits);
  assert.equal(result.ok, false);
  assert.match(result.failures[0], /unheard chart:close/);
  sources.set('src/ui/chart.js', "bus.on('chart:close', close); bus.emit('chart:close');");
  const fixed = measure(sources);
  assert.deepEqual(tightenRatchets(limits, fixed).rows.deadConnections.counts, {});
  sources.delete('src/systems/jobs.js');
  assert.deepEqual(measure(sources).rows.deadConnections.counts, { 'unsent job:done': 1 });
});

test('worker helpers stay local even in a UI module, and only the page has a worker facade', () => {
  const sources = new Map([
    ['src/ui/arbiter.js', "ctx.helpers.voice = {}; ctx.registry.get('map');"],
    ['src/systems/jobs.js', "helpers.voice.say(); helpers.paint();"],
    ['src/ui/chart.js', "Object.assign(ctx.helpers, { paint() {} }); ctx.helpers?.voice?.say(); registry.get('map'); registry.get('voice');"],
  ]);
  assert.deepEqual(measure(sources).rows.deadConnections.counts, {
    'page helpers.voice in src/ui/chart.js': 1,
    'worker helpers.paint in src/systems/jobs.js': 1,
    'worker registry.map in src/ui/arbiter.js': 1,
  });
});

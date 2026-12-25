import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRatchets, measureDeadConnections, tightenRatchets } from '../scripts/engine/check-arch.mjs';

const systems = [
  { id: 'voice', lane: 'worker', binding: { module: '../ui/arbiter.js' } },
  { id: 'chart', lane: 'presentation', aliases: ['map'] },
];
const measure = sources => ({ rows: { deadConnections: measureDeadConnections(sources, systems) } });

test('table-bound handlers, sounds and built names are connections, not dead rows', () => {
  const sources = new Map([
    ['src/audio/cues.js', [
      "const SILENT = reason => ({ recipe: 'SILENT', reason });",
      "const RANK = Object.freeze({ 'pick:rank': 'a' });",
      "export const PLAYER_ACTION_CUES = Object.freeze({ ...RANK, 'rope:cut': 'b',",
      "  'ore:tick': SILENT('a meter'), 'hit:taken': 'c', 'never:sent': 'd' });",
      "export const VERB_CUE_OWNED_BY = Object.freeze({ 'hit:taken': 'owner', 'pick:rank': 'owner' });",
      'for (const id of verbCueDispatchIds()) bus.on(id, play);',
    ].join('\n')],
    ['src/audio/spec.js', [
      "export const SPECS = [Object.freeze({ sourceEvent: 'tow:strain', bind: true }),",
      "  Object.freeze({ sourceEvent: 'tow:attach', bind: false })];",
      'for (const spec of SPECS) if (spec.bind) bus.on(spec.sourceEvent, play);',
    ].join('\n')],
    ['src/systems/send.js', ""
      + "bus.emit('rope:cut'); bus.emit('ore:tick'); bus.emit('hit:taken'); bus.emit('tow:strain'); bus.emit('tow:attach');"],
    ['src/systems/cache.js', "const A = { key: 'vestaCache' }; bus.emit(def.key + ':resolved', {});"],
    ['src/systems/pay.js', "const handlers = { 'chip:stolen': p => p };\n"
      + 'for (const [event, fn] of Object.entries(handlers)) if (bus?.on) off.push(bus.on(event, fn));'],
    ['src/systems/rumor.js', "const BY_CHANNEL = Object.freeze({ bar: 'rumor:heard' });\n"
      + 'for (const [channel, event] of Object.entries(BY_CHANNEL)) {\n  this._listen(event, () => channel);\n}'],
    ['src/systems/pay2.js', "bus.emit('chip:stolen'); bus.emit('rumor:heard');"],
    // A system's own subscribe wrapper is a subscription.
    ['src/systems/radio.js', "this._subscribe('radio:said', this._onSaid); bus.emit('radio:said');"],
    ['src/ui/cache.js', "bus.on('vestaCache:resolved', show);"],
  ]);
  assert.deepEqual(measure(sources).rows.deadConnections.counts,
    { 'unheard hit:taken': 1, 'unheard ore:tick': 1, 'unheard tow:attach': 1 });
});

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

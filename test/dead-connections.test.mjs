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

test('a line table is heard only through the system that subscribes to its rows', () => {
  const sources = new Map([
    ['src/data/lines.js', "const story = (on, when) => ({ on, when });\n"
      + "export const LINES = { a: { on: 'wall:fell' }, b: story('door:open', { serial: 0 }) };"],
    ['src/systems/room.js', "bus.emit('wall:fell'); bus.emit('door:open'); bus.emit('door:shut');"],
    ['src/systems/say.js', "import { LINES } from '../data/lines.js';\n"
      + 'const ON = Object.values(LINES).map((row) => row.on);\nfor (const event of ON) bus.on(event, say);'],
  ]);
  assert.deepEqual(measure(sources).rows.deadConnections.counts, { 'unheard door:shut': 1 });
  sources.delete('src/systems/say.js');
  assert.deepEqual(Object.keys(measure(sources).rows.deadConnections.counts).sort(),
    ['unheard door:open', 'unheard door:shut', 'unheard wall:fell']);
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

test('the worker import graph decides both ends of a route in any game folder', () => {
  const sources = new Map([
    ['src/runtime/laneSimulationService.js', "import '../features/port.js'; export * from '../missions/board.js';"],
    ['src/features/port.js', "import '../careers/hire.js'; bus.on('port:open', open);"],
    ['src/missions/board.js', "import('../onboarding/flight.js'); bus.on('board:ask', ask);"],
    ['src/careers/hire.js', "bus.once('hire:accept', accept);"],
    ['src/onboarding/flight.js', "bus.on('flight:ready', fly);"],
    ['src/main.js', "bus.emit('port:open');"],
    ['src/presentation/board.js', "bus.queue('board:ask');"],
    ['src/features/crew.js', "bus?.emit?.('hire:accept');"],
    ['src/input/key.js', "bus.emit('flight:ready');"],
    // A page listener in a missions folder stays local. A private test bus cannot satisfy a game listener.
    ['src/missions/preview.js', "bus.on('port:open', preview);"],
    ['src/testing/sim.js', "bus.emit('port:open');"],
  ]);
  assert.deepEqual(measure(sources).rows.deadConnections.counts, {
    'page-only port:open in src/features/port.js': 1,
    'page-only board:ask in src/missions/board.js': 1,
    'page-only hire:accept in src/careers/hire.js': 1,
    'page-only flight:ready in src/onboarding/flight.js': 1,
  });
  sources.set('src/core/mainToSimEventSurface.js', "export const MAIN_TO_SIM_BUS_EVENTS = new Set(['port:open', 'board:ask', 'hire:accept', 'flight:ready']);");
  assert.deepEqual(measure(sources).rows.deadConnections.counts, {});
});

test('worker table bindings count, while imported presentation hooks still run on the page', () => {
  const sources = new Map([
    ['src/runtime/laneSimulationService.js', "import { setup } from '../ui/setup.js'; import '../missions/board.js';"],
    ['src/ui/setup.js', "export function setup() {} export function install(bus) { bus.on('game:failed', clear); bus.emit('board:ask'); }"],
    ['src/main.js', "bus.emit('game:failed'); bus.emit('voice:request');"],
    ['src/missions/board.js', "const handlers = { 'board:ask': ask, 'board:optional': opt }; "
      + "for (const [event, fn] of Object.entries(handlers)) bus.on(event, fn);"],
    // Registered as a worker system even though its module lives under ui/.
    ['src/ui/arbiter.js', "bus.on('voice:request', play);"],
  ]);
  assert.deepEqual(measure(sources).rows.deadConnections.counts, {
    'page-only board:ask in src/missions/board.js': 1,
    'page-only voice:request in src/ui/arbiter.js': 1,
  });
});

test('a simulation listener for a message only the page sends fails unless it is forwarded', () => {
  const surface = forwarded => `export const MAIN_TO_SIM_BUS_EVENTS = new Set([${forwarded}]);\n`
    + "export const KNOWN_UNFORWARDED_BUS_EVENTS = new Set([\n  'menu:pick',\n]);";
  // What the worker loads decides who is in the simulation, not the folder.
  const worker = names => names.map(name => `import '../systems/${name}.js';`).join(' ');
  const sources = new Map([
    ['src/runtime/laneSimulationService.js', worker(['old', 'voice', 'clock'])],
    ['src/core/mainToSimEventSurface.js', surface('')],
    ['src/ui/menu.js', "bus.emit('menu:pick'); bus.emit('menu:old'); bus.emit(`tray:${id}`);"],
    ['src/systems/old.js', "bus.on('menu:old', pick);"],
    // Bound to the worker above, so its sends do reach the simulation.
    ['src/ui/arbiter.js', "bus.emit('voice:done');"],
    ['src/systems/voice.js', "bus.on('voice:done', next);"],
    // Not loaded by the worker, whatever the folder: the page hears the page.
    ['src/core/pageOnly.js', "bus.on('menu:pick', show);"],
    ['src/systems/pageHud.js', "bus.on('menu:old', show);"],
    // Posted straight to the worker, past the forward list.
    ['src/ui/port.js', "laneBusEmit('port:ask', {});"],
    ['src/systems/clock.js', "bus.on('port:ask', answer);"],
  ]);
  const baseline = measure(sources);
  assert.deepEqual(baseline.rows.deadConnections.counts, { 'page-only menu:old in src/systems/old.js': 1 });
  const limits = { rows: { deadConnections: { kind: 'count', ...baseline.rows.deadConnections } } };
  assert.equal(evaluateRatchets(measure(sources), limits).ok, true);

  sources.set('src/runtime/laneSimulationService.js', worker(['old', 'voice', 'clock', 'menu']));
  sources.set('src/systems/menu.js', "bus.on('menu:pick', pick); bus.on('tray:open', open); bus.on('shop:buy', buy);");
  sources.set('src/ui/shop.js', "const A = { key: 'shop' }; bus.emit(def.key + ':buy', {});");
  const result = evaluateRatchets(measure(sources), limits);
  assert.equal(result.ok, false);
  assert.match(result.failures.join('\n'), /page-only menu:pick in src\/systems\/menu\.js/);
  assert.match(result.failures.join('\n'), /page-only tray:open in src\/systems\/menu\.js/);
  assert.match(result.failures.join('\n'), /sent only by src\/ui\/menu\.js/);
  assert.match(result.failures.join('\n'), /page-only shop:buy in src\/systems\/menu\.js/);

  sources.set('src/core/mainToSimEventSurface.js', surface("\n  'menu:pick',\n  'tray:open',\n  'shop:buy',\n"));
  assert.equal(evaluateRatchets(measure(sources), limits).ok, true);
  sources.set('src/core/mainToSimEventSurface.js', surface(''));
  sources.set('src/systems/voice.js', "bus.on('voice:done', next); bus.emit('menu:pick'); bus.emit('shop:buy'); bus.emit(`tray:${kind}`);");
  assert.equal(evaluateRatchets(measure(sources), limits).ok, true);
});

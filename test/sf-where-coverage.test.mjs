// `sf.mjs where` is how an agent learns what an edit affects. It has to see class and
// object members, subscriptions made through a file's own helper, and the modes a system runs in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageToWorker, scanEvents } from '../scripts/build-code-index.mjs';
import { focusedTestArgs, locate, memberLines, summarizeLocation } from '../scripts/lib/locate.mjs';

test('focused tests discover art tool imports and preserve explicit ownership', async () => {
  const file = 'tools/art/lib/derivedOrmMap.mjs';
  const spec = 'test/derived-orm-map.test.mjs';
  const inferred = await focusedTestArgs([file.replaceAll('/', '\\')]);
  assert.equal(inferred[0], `--own=${file},${spec}`);
  assert.equal(inferred.at(-1), spec);
  assert.deepEqual(await focusedTestArgs([file, spec]), inferred);
});

test('where finds class and object members, not calls that take a callback', async () => {
  const source = [
    'const render = {',
    '  _submit(prepared) {',            // 2
    '    return render._submit.call(this, prepared);',
    '  },',
    '  _submit: function () {},',       // 5
    '  _submit: (a) => a,',             // 6
    '};',
    'class Lane {',
    '  static async _submit({ a, b },', // 9
    '    done = () => {}) {}',
    '  *_submit() {}',                  // 11
    '}',
    '_submit(function () {',
    '});',
    '_submit(items, () => {',
    '});',
    ' * _submit(x) {',
    'return { plate, _submit(entity) {} };', // 18
    'return { run, _submit: () => run() };', // 19
    ' * e.g. { _submit(x) {} }',
  ].join('\n');
  assert.deepEqual([...memberLines(source, '_submit')].sort((a, b) => a - b), [2, 5, 6, 9, 11, 18, 19]);

  const found = await locate('_submitPreparedFrame');
  assert.match(found.defined.join(), /^src\/render\/renderer\.js:\d+$/);
  assert.equal(found.references.some(site => found.defined.includes(site)), false);
});

test("a file's own subscription helper counts as listening; a look-alike does not", () => {
  const heard = lines => scanEvents(lines.join('\n')).subs.map(s => `${s.line} ${s.event}`);
  assert.deepEqual(heard([
    'const off = [], on = (event, fn) => { off.push(ctx.bus.on(event, fn)); };',
    "on('tether:latched', redraw);",
    'function listen(bus, name, fn) {',
    '  off.push(bus.on(name, fn));',
    '}',
    "listen(this.bus, 'tether:released', redraw);",
    'const owner = {',
    '  _hear(event, fn) {',
    '    this.bus.on(event, fn);',
    '  },',
    "  init() { this._hear('tether:broken', redraw); },",
    '};',
    'const add = (event, fn) => bus.once(event, fn);',
    "add('run:ended', stop);",
  ]), ['2 tether:latched', '6 tether:released', '11 tether:broken', '14 run:ended']);

  assert.deepEqual(heard([
    'const on = (name, fn) => element.addEventListener(name, fn);',
    "on('dom:ready', boot);",
    'const say = (name) => bus.emit(name);',
    "say('not:heard');",
  ]), []);
});

test('event lookup follows the local lifecycle and list bindings, excluding shadowed helpers and code samples', () => {
  const source = [
    'function makeLifecycle(bus) {',
    '  function listen(type, fn) { return bus?.on?.(type, fn); }',
    '  return { listen };',
    '}',
    'const life = makeLifecycle(ctx.bus);',
    'const on = (type, fn) => life.listen(type, fn);',
    "on('view:canvas-replaced', draw);",
    "for (const name of ['view:enter', 'view:leave']) on(name, reset);",
    "{ const on = () => {}; on('view:shadow', noop); }",
    "const add = active ? (e, f) => bus.once(e, f) : (e, f) => bus.once(e, wrap(f));",
    "add('view:ready', draw);",
    "set.add('view:unrelated'); socket.on('view:network', fn);",
    "/* bus.on('view:example', fn) */ const help = \"bus.on('view:manual', fn)\";",
  ].join('\n');
  const scanned = scanEvents(source);
  assert.deepEqual(scanned.subs.map(s => [s.event, s.line]), [
    ['view:canvas-replaced', 7], ['view:enter', 8], ['view:leave', 8], ['view:ready', 11],
  ]);
  assert.deepEqual(scanEvents(source, 'view:leave').subs, [scanned.subs[2]]);
});

test('queues, direct lane calls and local sends retain their true receiver and argument', () => {
  const source = [
    "bus?.emit?.('view:canvas-replaced', {});",
    "ctx.bus.queue(\u0060view:tick.2\u0060); laneBusEmit('run:round:start', {});",
    'const post = (ctx, event) => ctx.bus.queue(event, {});',
    "post(ctx, 'view:canvas');",
    "function popup({ event: kind }) { bus.emit(kind); }",
    "popup({ event: 'clock:ring', label: 'clock:unrelated' });",
    "function inert(type) { type = other; bus.emit(type); } inert('noop:changed');",
    "// bus.emit('noop:comment');",
  ].join('\n');
  const { emits, subs } = scanEvents(source);
  assert.deepEqual(subs, []);
  assert.deepEqual(emits.map(s => [s.kind, s.event, s.line]), [
    ['emit', 'view:canvas-replaced', 1], ['queue', 'view:tick.2', 2], ['laneBusEmit', 'run:round:start', 2],
    ['queue', 'view:canvas', 4], ['emit', 'clock:ring', 6],
  ]);
  assert.deepEqual(scanEvents(source, 'view:canvas').emits, [emits[3]]);
  assert.equal(pageToWorker('game:load'), 'forwarded (bespoke)');
  assert.equal(pageToWorker('run:draftRerollRequested'), 'forwarded');
  assert.equal(pageToWorker('noop:unknown'), 'unlisted');
});

test('where separates exact event sites from mentions, and finds the matching tests', async () => {
  const event = await locate('render:canvas-replaced');
  assert.equal(event.pageToWorker, 'known-unforwarded');
  assert.ok(event.emits.some(site => site.startsWith('src/render/renderer.js:')));
  assert.ok(event.listens.some(site => site.startsWith('src/core/inputCapture.js:')));
  assert.ok(event.listens.some(site => site.startsWith('src/ui/worldObjectInteraction.js:')));
  assert.ok(event.tests.includes('test/input-lifecycle.test.mjs'));
  const shorter = await locate('render:canvas');
  assert.ok(!shorter.tests.includes('test/input-lifecycle.test.mjs'));
  assert.ok(!shorter.otherReferences.some(site => event.emits.includes(site) || event.listens.includes(site)));
});

test('short results put relevant owners and tests first and keep the complete totals', () => {
  const files = Array.from({ length: 14 }, (_, i) => 'src/audio/extra' + i + '.js:1');
  const tests = ['a', 'b', 'c', 'd', 'e', 'view-replaced'].map(name => 'test/' + name + '.test.mjs');
  const brief = summarizeLocation({ event: 'view:replaced', listens: [...files, 'src/render/renderer.js:3'], tests });
  assert.equal(brief.listens[0], 'src/render/renderer.js:3');
  assert.equal(brief.tests[0], 'test/view-replaced.test.mjs');
  assert.equal(brief.listensTotal, 15);
  assert.equal(brief.testsTotal, 6);
  assert.match(brief.more, /--all/);
});

test('where reports the boot door and event scope of a system', async () => {
  const row = async id => (await locate(id)).systems.find(system => system.id === id);
  const swarmOnly = await row('swarmFortify');
  assert.deepEqual([swarmOnly.boot, swarmOnly.modes, swarmOnly.eventModes], [['swarm'], ['swarm'], ['swarm']]);
  // Ticks and listens in Swarm only, yet both doors build it.
  const shared = await row('survivalArena');
  assert.deepEqual([shared.boot, shared.modes, shared.eventModes], [['flight', 'swarm'], ['swarm'], ['swarm']]);
  const unrestricted = await row('physics');
  assert.deepEqual([unrestricted.boot, unrestricted.eventModes], [['flight', 'swarm'], 'any']);
  // The schedule leaves Swarm out of this HUD, but the page updates it there too.
  assert.equal((await row('fieldHud')).modes, 'any');
  // A prompt on the page with no scheduled update is not ticked at all.
  assert.equal((await row('redKitePrompt')).modes, undefined);
});

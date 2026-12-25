// `sf.mjs where` is how an agent learns what an edit affects. It has to see class and
// object members, subscriptions made through a file's own helper, and the modes a system runs in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scanEvents } from '../scripts/build-code-index.mjs';
import { locate, memberLines } from '../scripts/lib/locate.mjs';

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

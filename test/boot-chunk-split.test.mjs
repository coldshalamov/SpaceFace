// engine.boot-chunk-split: the page waits for a small TITLE chunk (bootEntry.js + titleEntry.js), the game
// graph streams in behind it in small bottom-up waves, and main.js boots under the title when the last wave
// has evaluated. A press before that raises the veil, finishes the graph at once and is answered after boot.
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { posix } from 'node:path';
import test from 'node:test';
import { BOOT_DIET_TITLE_BANNED_PREFIXES } from '../scripts/lib/bootDietPrefixes.mjs';
import { createBus } from '../src/core/eventBus.js';
import { createTitleDwellRunner } from '../src/core/titleDwellRunner.js';
import {
  createEarlyPressCapture, createGameGraphWaves, GAME_GRAPH_LANE_ID, GAME_GRAPH_WAVES, WAVE_DEBIT_MS,
} from '../src/ui/gameGraphWaves.js';
import {
  newCycleOrderHazards, parseTable, validateTable, WAVE_HARD_CEILING_BYTES,
} from '../scripts/gen-game-graph-waves.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const ROOTS = ['src/ui/bootEntry.js', 'src/ui/titleEntry.js'];
const BANNED = { test: (file) => BOOT_DIET_TITLE_BANNED_PREFIXES.some((prefix) => file.startsWith(prefix)) };

// ---- 1. the static walk: the title imports no game graph ---------------------------------------------------
const IMPORT_RE = /(?:^|[\n;])\s*(?:import|export)\s+(?:[^'"`;()]*?\s+from\s+)?['"]([^'"]+)['"]/g;
function importmap() {
  const html = read('index.html');
  const m = html.match(/<script\s+type="importmap"[^>]*>([\s\S]*?)<\/script>/);
  return JSON.parse(m[1]).imports;
}
function walkStatic(roots) {
  const map = importmap();
  const seen = new Map();
  const visit = (file, parent) => {
    if (seen.has(file)) return;
    seen.set(file, parent);
    if (!/\.m?js$/.test(file) || !existsSync(new URL(`../${file}`, import.meta.url))) return;
    const source = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
    for (const m of source.matchAll(IMPORT_RE)) {
      const spec = m[1];
      let target = null;
      if (spec.startsWith('.')) target = posix.normalize(posix.join(posix.dirname(file), spec));
      else if (map[spec]) target = posix.normalize(map[spec].replace(/^\.\//, ''));
      else for (const key of Object.keys(map)) if (key.endsWith('/') && spec.startsWith(key)) target = posix.normalize(map[key].replace(/^\.\//, '') + spec.slice(key.length));
      if (target) visit(target, file);
    }
  };
  for (const root of roots) visit(root, null);
  return seen;
}

test('the title chunk statically imports no simulation, system, AI, combat, render or vendor file', () => {
  const seen = walkStatic(ROOTS);
  const offenders = [...seen.keys()].filter((file) => BANNED.test(file));
  const chains = offenders.slice(0, 8).map((file) => {
    const chain = []; for (let p = file; p; p = seen.get(p)) chain.push(p); return chain.reverse().join(' > ');
  });
  assert.deepEqual(offenders, [], `the title closure reaches the game graph:\n${chains.join('\n')}`);
  assert.ok(seen.size <= 150, `the title closure is ${seen.size} modules; the budget is 150`);
  assert.ok(seen.has('src/ui/screens/mainMenu.js') && seen.has('src/ui/gameGraphWaves.js'), 'the walk really reaches the title');
  assert.ok(!seen.has('src/main.js'), 'main.js is reached only by the dynamic import after the stream');
});

test('the runtime worker URL catalog statically imports no renderer code', () => {
  const catalog = 'src/core/runtimeWorkerUrls.js';
  assert.ok(existsSync(new URL(`../${catalog}`, import.meta.url)), 'the core catalog exists');
  const offenders = [...walkStatic([catalog]).keys()].filter((file) => file.startsWith('src/render/'));
  assert.deepEqual(offenders, [], 'the worker URL catalog can load without the renderer');
});

// ---- 2. index.html: title preloads only -----------------------------------------------------------------------
test('index.html preloads the title closure and no game module', () => {
  const html = read('index.html');
  const hrefs = [...html.matchAll(/<link\s+rel="modulepreload"[^>]*?href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(hrefs.includes('./src/ui/titleEntry.js') && hrefs.includes('./src/ui/bootEntry.js'));
  for (const game of ['three', 'rapier', 'src/main.js', 'renderer.js', 'audioSystem.js', 'presentationRegistry.js', 'uiRoot.js']) {
    assert.deepEqual(hrefs.filter((href) => href.includes(game)), [], `${game} must not be preloaded: it streams in behind the title`);
  }
  assert.deepEqual(hrefs.filter((href) => BANNED.test(href.replace(/^\.\//, ''))), [], 'no src/{sim,systems,ai,combat,render} or vendor preload');
  const high = [...html.matchAll(/<link\s+rel="modulepreload"\s+fetchpriority="high"\s+href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(high, ['./src/ui/bootEntry.js', './src/ui/bootStartupFailure.js', './src/ui/titleEntry.js']);
  assert.match(html, /<script type="importmap">/, 'the importmap stays: the dev server resolves the waves through it');
  assert.match(html, /<link rel="preload" as="image" href="\.\/assets\/ui\/generated\/title\/hangar-x3\.webp" \/>/,
    'the title wall is preloaded: the one picture the first title frame needs');
});

// ---- 3. the waves ---------------------------------------------------------------------------------------------
test('gameGraphWaves.js is a literal-import table that still covers the graph, wave by wave under the ceiling', () => {
  const source = read('src/ui/gameGraphWaves.js');
  const block = source.slice(source.indexOf('// <generated:waves>'), source.indexOf('// </generated:waves>'));
  const specs = [...block.matchAll(/import\(([^)]*)\)/g)].map((m) => m[1]);
  assert.ok(specs.length >= 20, 'about two dozen waves');
  for (const spec of specs) assert.match(spec, /^"[^"$`+]+"$/, `wave import ${spec} is a plain literal (the bundler and the dev server both need that)`);
  assert.equal(specs[0], '"three"', 'the first wave is the exact bare specifier three (the retail bundle redirects it)');
  const entries = parseTable(block);
  assert.deepEqual(validateTable(entries), []);
  assert.equal(GAME_GRAPH_WAVES.length, entries.length);
  for (const entry of entries.flat()) assert.ok(statSync(new URL(`../${entry}`, import.meta.url)).isFile(), `${entry} exists`);
  assert.ok(WAVE_HARD_CEILING_BYTES <= 2_200_000);
});

test('entering the graph in waves evaluates it in the original order: no import cycle is entered from its other side', () => {
  const source = read('src/ui/gameGraphWaves.js');
  const block = source.slice(source.indexOf('// <generated:waves>'), source.indexOf('// </generated:waves>'));
  // An import cycle resolves by which member is entered first; a wave table that cut the graph anywhere but along
  // main.js's own evaluation order would let one module read its cycle partner before it initialises.
  assert.deepEqual(newCycleOrderHazards(parseTable(block)), []);
});

function wavesRig({ count = 4, hidden = false } = {}) {
  let clock = 0;
  const frames = [];
  const state = { hidden, frameMs: 16 };
  const runner = createTitleDwellRunner({
    now: () => clock, requestFrame: (fn) => frames.push(fn), isHidden: () => state.hidden, ledger: { note() {} },
  });
  const loads = [];
  const gates = [];
  const waves = Array.from({ length: count }, (_, i) => Object.freeze({
    id: `w${i}`, load: () => { loads.push(i); return new Promise((resolve) => gates.push(resolve)); },
  }));
  const stream = createGameGraphWaves({ runner, waves, now: () => clock });
  runner.registerLane(stream.lane);
  const frame = (ms = state.frameMs) => { clock += ms; const fn = frames.shift(); if (fn) fn(); return !!fn; };
  const settleOne = async () => { gates.shift()?.(); for (let i = 0; i < 6; i++) await Promise.resolve(); };
  return { runner, stream, loads, gates, frame, frames, state, settleOne, now: () => clock };
}

test('one wave in flight, a presented frame between waves, and the lane rides the runner as the first dwell lane', async () => {
  const r = wavesRig({ count: 3 });
  assert.equal(r.stream.lane.id, GAME_GRAPH_LANE_ID);
  assert.deepEqual([r.stream.lane.priority, r.stream.lane.door, r.stream.lane.persistent], [-10, null, false]);
  r.frame(); assert.deepEqual(r.loads, [], 'nothing runs before the title is interactive (start)');
  r.runner.start();
  r.frame(); assert.deepEqual(r.loads, [0], 'the first wave starts on the first dwell tick');
  r.frame(); r.frame(); assert.deepEqual(r.loads, [0], 'a second wave never starts while one is in flight');
  await r.settleOne();
  assert.ok(WAVE_DEBIT_MS > 0);
  r.frame(); assert.deepEqual(r.loads, [0], 'the settle debit makes the next tick a skipped frame');
  r.frame(); assert.deepEqual(r.loads, [0, 1], 'then the next wave starts');
  await r.settleOne(); r.frame(); r.frame(); await r.settleOne();
  assert.deepEqual(r.loads, [0, 1, 2]);
  await r.stream.ready;
  assert.ok(r.stream.isDone());
});

test('a frame that runs past 33 ms pauses the stream', async () => {
  const r = wavesRig({ count: 3 });
  r.runner.start();
  r.frame(); r.frame();
  await r.settleOne();
  r.frame(); r.frame(); // debt frame, then eligible
  assert.deepEqual(r.loads, [0, 1].slice(0, r.loads.length));
  const before = r.loads.length;
  await r.settleOne();
  r.frame(60); r.frame(60); // two long frames: cooling down
  assert.equal(r.loads.length, before, 'no wave starts while frames are over the 33 ms cool-down');
});

test('drainNow evaluates every remaining wave back to back in table order, with promises only, and rejects on the first failure', async () => {
  const r = wavesRig({ count: 5 });
  r.runner.start();
  r.frame();
  assert.deepEqual(r.loads, [0]);
  const draining = r.stream.drainNow();
  await r.settleOne(); // the in-flight wave finishes first
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.deepEqual(r.loads, [0, 1], 'one at a time in table order (an import cycle resolves in the order the table was cut for), no frame needed');
  for (let i = 0; i < 8 && r.gates.length; i++) { r.gates.shift()(); for (let k = 0; k < 6; k++) await Promise.resolve(); }
  assert.deepEqual(r.loads, [0, 1, 2, 3, 4]);
  assert.equal(await draining, true);
  assert.ok(r.stream.isDone());

  const failing = createGameGraphWaves({ waves: [Object.freeze({ id: 'a', load: () => Promise.resolve() }), Object.freeze({ id: 'b', load: () => Promise.reject(new Error('404')) })] });
  await assert.rejects(failing.drainNow(), /404/);
  await assert.rejects(failing.ready, /404/);
});

// ---- 4. early Play -----------------------------------------------------------------------------------------------
test('a game press before the stream ends stops the dwell, drains behind the veil and is kept for the game', async () => {
  const bus = createBus();
  const calls = [];
  const runner = { abortAndHandOver() { calls.push('abort'); return []; } };
  const waves = { drainNow() { calls.push('drain'); return Promise.resolve(true); } };
  const capture = createEarlyPressCapture({ bus, runner, waves, onPress: (kind) => calls.push(`press:${kind}`) });
  bus.emit('game:load', { slot: 'slot1' });
  bus.emit('game:load', { slot: 'slot1' }); // a second click must not drain twice
  assert.deepEqual(calls, ['press:game:load', 'abort', 'drain']);
  const kept = capture.take();
  assert.deepEqual(kept.map((k) => k.name), ['game:load'], 'a double click is one press');
  assert.equal(capture.kind(), 'game:load');
  assert.deepEqual(kept[0].payload, { slot: 'slot1' });
  bus.emit('game:new', {});
  assert.equal(calls.length, 3, 'capture ends at take(): the game owns the bus now');
});

test('a deferred screen press (mainMenu\'s opening-screen progress) takes the same path and is not replayed', () => {
  const bus = createBus();
  const calls = [];
  const capture = createEarlyPressCapture({
    bus, runner: { abortAndHandOver() { calls.push('abort'); } }, waves: { drainNow: () => { calls.push('drain'); return Promise.resolve(true); } },
  });
  bus.emit('game:loadingProgress', { id: 'boot-menu' });
  assert.deepEqual(calls, [], 'other progress is not a press');
  bus.emit('game:loadingProgress', { id: 'opening-screen', destination: 'Settings' });
  assert.deepEqual(calls, ['abort', 'drain']);
  assert.equal(capture.kind(), 'opening-screen', 'boot progress must not re-stage a veil raised for a screen');
  assert.deepEqual(capture.take(), [], 'the screen opens itself when it registers; nothing to replay');
});

test('the title wires the capture, the pump and the handoff in the order the game needs', () => {
  const title = read('src/ui/titleEntry.js');
  assert.match(title, /createEarlyPressCapture\(/);
  assert.match(title, /replayIntents\(list = \[\]\)/);
  assert.match(title, /spacefaceShell\?\.onPrepareQuit\?\.\(async \(\) => \(\{ ok: true \}\)\)/, 'Quit never hangs before main.js registers the real hook');
  assert.match(title, /await import\('\.\.\/main\.js'\)/);
  assert.ok(title.indexOf('runner.registerLane(waves.lane)') < title.indexOf('runner.start()'), 'the stream lane is registered before the dwell starts');
});

test('the title doors are live while the graph streams in, and a press waits for its screen behind the veil', () => {
  const menu = read('src/ui/screens/mainMenu.js');
  assert.ok(menu.includes('return screenRegistered(ctx, id) || !!(ctx && ctx.gameStreaming === true);'), 'a door is live while the graph streams');
  assert.ok(menu.includes("cancelPendingScreenWait(ctx);\n  if (screenRegistered(ctx, id)) {\n    nav(ctx, 'pushScreen', id);"), 'only a registered screen is pushed');
  assert.ok(menu.includes('if (ctx && ctx.gameStreaming === true) return true;'), 'no ten-second give-up while the stream is the reason for the wait');
  assert.match(read('src/ui/titleEntry.js'), /gameStreaming: true/);
  assert.match(read('src/ui/uiRoot.js'), /this.ctx.gameStreaming = false;/);
});

// ---- 5. the handoff ---------------------------------------------------------------------------------------------
test('main.js adopts the title\'s objects and hands the frame pump over before the loop starts', () => {
  const main = read('src/main.js');
  // LIFE-12 (6601577f263) replaced the direct `loopController = startLoop(` call with a
  // `startPresentation` wrapper (so a stopped loop can be reattached without rebuilding the
  // registry); the live rule is the same handoff sequenced through that wrapper: the title
  // pump stops synchronously before startPresentation() runs startLoop.
  assert.match(main, /const startPresentation = \(\) => startLoop\(/,
    'LIFE-12: the presentation loop starts through the startPresentation wrapper around startLoop');
  assert.ok(main.indexOf('const startPresentation') < main.indexOf('loopController = startPresentation();'),
    'LIFE-12: the wrapper is defined before the loop is started through it');
  assert.ok(main.indexOf('handoff?.stopTitleClock();') > 0 && main.indexOf('handoff?.stopTitleClock();') < main.indexOf('loopController = startPresentation();'),
    'the title pump stops synchronously before startPresentation (LIFE-12 wrapper over startLoop): one pump of the UI frame clock, ever');
  for (const needle of [
    'adoptTitleState(handoff.state, createGameState(seed))',
    'handoff ? handoff.bus : createBus()',
    'handoff.loadingPresenter',
    'handoff.startupReportControl',
    'Object.assign(handoff.ctx, ctxFields)',
    'handoff.replayIntents(handoff.takeIntents())',
  ]) assert.ok(main.includes(needle), `main.js ${needle}`);
  assert.ok(main.indexOf('bus.on(\'game:load\'') < main.indexOf('handoff.replayIntents('), 'intents replay after the game registered its listeners');
  assert.match(main, /if \(!globalThis\.__SF_TITLE_HANDOFF__\) boot\(\);/);
  assert.match(main, /export function bootGameRuntime\(handoff\)/);
});

test('adoptTitleState keeps the title\'s ui, render and settings objects and fills in the game around them', () => {
  const main = read('src/main.js');
  const start = main.indexOf('function adoptTitleState(');
  const end = main.indexOf('// The live game state, once boot() has made it.');
  const adopt = new Function(`${main.slice(start, end)}\nreturn adoptTitleState;`)();
  const title = { mode: 'menu', settings: { video: { quality: 'low' } }, ui: { screenStack: ['mainMenu'] }, render: { veil: 1 }, menuContinueSavePresent: true };
  const ui = title.ui; const render = title.render; const settings = title.settings; const stack = title.ui.screenStack;
  const fresh = { mode: 'menu', settings: { video: { quality: 'high', fov: 70 }, audio: { master: 1 } }, ui: { screenStack: [], docked: false }, render: {}, entities: new Map(), tick: 0 };
  const out = adopt(title, fresh);
  assert.equal(out, title, 'one state object');
  assert.equal(out.ui, ui); assert.equal(out.render, render); assert.equal(out.settings, settings); assert.equal(out.ui.screenStack, stack);
  assert.deepEqual(out.ui.screenStack, ['mainMenu'], 'the title stays on its stack');
  assert.equal(out.settings.video.quality, 'low', 'the title\'s applied profile wins');
  assert.equal(out.settings.video.fov, 70, 'missing settings fill from the fresh game');
  assert.equal(out.settings.audio.master, 1);
  assert.equal(out.ui.docked, false);
  assert.ok(out.entities instanceof Map && out.tick === 0, 'the rest of the game state arrives');
  assert.equal(out.menuContinueSavePresent, true, 'title-only fields survive');
});

test('uiRoot adopts the title\'s stage and screen manager once and skips the second main menu', () => {
  const ui = read('src/ui/uiRoot.js');
  assert.match(ui, /const adopted = ctx\.titleAdoption \|\| null;\n\s+ctx\.titleAdoption = null;/);
  assert.match(ui, /adopted \? adopted\.stage : createStage\(ctx\)/);
  assert.match(ui, /adopted \? adopted\.screenManager : createScreenManager\(ctx\)/);
  assert.match(ui, /adopted \? adopted\.confirmBusOff : bindConfirmBus\(this\.bus\)/);
  assert.match(ui, /def\.id === 'mainMenu' && this\.screenManager\.hasScreen\('mainMenu'\)/);
});

// Input never ends the run: a flood that outruns the worker's clock folds continuous state to its
// newest row, keeps discrete edges in order, and only drops the oldest edges when edges alone
// overflow. The real worker module runs in this realm (stub `self`), and a load hook reads the
// commands the real handler hands to the sim turn.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';

const SCENARIO = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
const WORKER = new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url);
const LIMIT = 1024;
delete process.env.SF_RENDER_PATH;

function waitFor(predicate, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (predicate()) { resolve(); return; }
      if (Date.now() >= deadline) { reject(new Error('timed out waiting for the worker')); return; }
      setTimeout(poll, 5);
    };
    poll();
  });
}

async function startWorker(tag) {
  const previousSelf = globalThis.self;
  const posts = [];
  const directives = [];
  globalThis.self = { postMessage(message) { posts.push(message); } };
  globalThis.__sfOverflowTap = (commands) => directives.push(commands.slice());
  const url = new URL(`${WORKER.href}?${tag}-${Date.now()}`);
  const hook = registerHooks({
    load(moduleUrl, context, next) {
      const loaded = next(moduleUrl, context);
      if (moduleUrl !== url.href) return loaded;
      const source = Buffer.from(loaded.source).toString();
      const anchor = 'const turn = await openSimulationTurn(directive);';
      assert.ok(source.includes(anchor), 'the turn open call site exists');
      return { ...loaded, source: source.replace(anchor, `globalThis.__sfOverflowTap?.(directive.commands); ${anchor}`) };
    },
  });
  try { await import(url.href); } finally { hook.deregister(); }
  const send = (data) => globalThis.self.onmessage({ data });
  let commandSequence = 0;
  const ticks = () => posts.filter((message) => message.kind === 'clockTick');
  let lastReply = null;
  return {
    posts, directives, ticks,
    async init() {
      send({ kind: 'init', seq: `${tag}-init`, profile: 'production', clockMode: 'worker-local', timeScale: 0,
        seed: 4242, settings: {}, scenarioContract: SCENARIO });
      await waitFor(() => posts.some((m) => m.kind === 'ready' || m.kind === 'error'));
      assert.equal(posts.find((m) => m.kind === 'error'), undefined);
    },
    async turn(commands) {
      const before = ticks().length;
      commandSequence++;
      const ack = lastReply ? { ackClockSequence: lastReply.clockSequence, ackJournalEnd: lastReply.journalEnd } : {};
      send({ kind: 'clockCommand', commandSequence, lifecycleGeneration: 0, timeScale: 0, commands, steps: 0, ...ack });
      await waitFor(() => ticks().length > before || posts.some((m) => m.kind === 'error'));
      lastReply = ticks().at(-1);
      const error = posts.find((m) => m.kind === 'error');
      assert.equal(error, undefined, `the run stays alive: ${error?.message}`);
    },
    async shutdown() {
      send({ kind: 'shutdown', seq: `${tag}-bye` });
      await waitFor(() => posts.some((m) => m.seq === `${tag}-bye`));
      delete globalThis.__sfOverflowTap;
      if (previousSelf === undefined) delete globalThis.self; else globalThis.self = previousSelf;
    },
  };
}

const BOOT = [{ t: 'rpc', seq: 1, p: { id: 'overflow-boot', op: 'newGameBoot', payload: { opts: { seed: 4242 }, newGamePlus: null } } }];
const edge = (i) => ({ t: 'dom', p: { d: { type: i % 2 ? 'keyup' : 'keydown', code: 'Key' + (i % 7), key: 'z', tag: i } } });
const axis = (i) => ({ t: 'dom', p: { d: { type: 'gamepadFrame', frame: { pads: [], serial: i } } } });
const camera = (i) => ({ t: 'camera', p: { serial: i } });
const tagOf = (env) => env.p.d.tag;

async function withBootedWorker(tag, body) {
  const worker = await startWorker(tag);
  try {
    await worker.init();
    await worker.turn(BOOT);
    worker.directives.length = 0;
    await body(worker);
  } finally { await worker.shutdown(); }
}

test('a flood of axis rows and edges folds instead of closing the run: newest axis, every edge in order', async () => {
  await withBootedWorker('overflow-fold', async (worker) => {
    const flood = [];
    const edges = [];
    for (let i = 0; i < LIMIT * 10; i++) {
      if (i % 4 === 0) { const e = edge(i / 4); edges.push(e); flood.push(e); }
      else flood.push(i % 4 === 1 ? camera(i) : axis(i));
    }
    // 2560 edges would overflow on their own; keep this flood within the limit so only folding is tested.
    const kept = flood.filter((env) => env.t !== 'dom' || env.p.d.type !== 'keydown' && env.p.d.type !== 'keyup' || tagOf(env) < 300);
    const expectedEdges = kept.filter((env) => env.p.d?.tag !== undefined);
    assert.ok(expectedEdges.length < LIMIT && kept.length > LIMIT * 5);
    await worker.turn(kept);
    const applied = worker.directives.at(-1);
    assert.ok(applied.length <= LIMIT, 'the queue is back under the limit');
    assert.deepEqual(applied.filter((env) => env.p?.d?.tag !== undefined).map(tagOf), expectedEdges.map(tagOf),
      'every surviving edge applies, in order');
    const lastAxis = kept.filter((env) => env.p?.d?.type === 'gamepadFrame').at(-1);
    const axes = applied.filter((env) => env.p?.d?.type === 'gamepadFrame');
    assert.equal(axes.length, 1, 'continuous input keeps one row per kind');
    assert.equal(axes[0].p.d.frame.serial, lastAxis.p.d.frame.serial, 'the newest axis state is what applies');
    assert.equal(applied.filter((env) => env.t === 'camera').length, 1);
    const shed = worker.ticks().at(-1).clockDiagnostics.shedCommands;
    assert.equal(shed, kept.length - applied.length, 'the shed count equals what was dropped');
  });
});

test('when edges alone exceed the limit the oldest edges are dropped and counted, never a throw', async () => {
  await withBootedWorker('overflow-edges', async (worker) => {
    const flood = [];
    for (let i = 0; i < LIMIT * 10; i++) flood.push(i % 3 === 2 ? axis(i) : edge(i));
    await worker.turn(flood);
    const applied = worker.directives.at(-1);
    assert.ok(applied.length <= LIMIT);
    const tags = applied.filter((env) => env.p?.d?.tag !== undefined).map(tagOf);
    const allTags = flood.filter((env) => env.p.d.tag !== undefined).map(tagOf);
    assert.deepEqual(tags, allTags.slice(allTags.length - tags.length), 'survivors are the newest edges, in order');
    assert.equal(applied.filter((env) => env.p?.d?.type === 'gamepadFrame').at(-1).p.d.frame.serial,
      flood.filter((env) => env.p.d.type === 'gamepadFrame').at(-1).p.d.frame.serial);
    assert.equal(worker.ticks().at(-1).clockDiagnostics.shedCommands, flood.length - applied.length);
  });
});

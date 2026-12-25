import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { startBoundedDiagnosticTrace } from '../scripts/lib/boundedDiagnosticTrace.mjs';
import { workerSchedulerFlowEvents } from '../scripts/lib/workerSchedulerFlows.mjs';

class TraceSession extends EventEmitter {
  constructor(events, { dataLossOccurred = false, traceFormat } = {}) {
    super();
    this.bytes = Buffer.isBuffer(events) ? events : Buffer.from(JSON.stringify({ traceEvents: events }));
    this.commands = [];
    this.offset = 0;
    this.dataLossOccurred = dataLossOccurred;
    this.traceFormat = traceFormat;
  }

  async send(method, params) {
    this.commands.push({ method, params });
    if (method === 'Tracing.end') {
      this.emit('Tracing.tracingComplete', { stream: 'trace', dataLossOccurred: this.dataLossOccurred,
        traceFormat: this.traceFormat });
    }
    if (method === 'IO.read') {
      assert.equal(params.handle, 'trace');
      assert.equal(params.size, 64 * 1024);
      const chunk = this.bytes.subarray(this.offset, this.offset + 37);
      this.offset += chunk.length;
      return { data: chunk.toString('base64'), base64Encoded: true, eof: this.offset === this.bytes.length };
    }
    return {};
  }
}

const endMark = { name: '__sfProbeTraceEnd', ts: 20 };

test('GPU flow retention joins a separate finish to its slow task on the same thread', () => {
  const cat = 'gpu,toplevel.flow';
  const run = { name: 'Scheduler::RunTask', cat, ph: 'X', pid: 7, tid: 3, ts: 10_000, dur: 16_000 };
  const schedule = { name: 'Scheduler::ScheduleTask', cat, ph: 's', pid: 2, tid: 1, ts: 1_000,
    id2: { global: '1' }, scope: 'flight' };
  const finish = { name: run.name, cat, ph: 'f', pid: run.pid, tid: run.tid, ts: run.ts,
    id2: schedule.id2, scope: schedule.scope };
  const localFinish = { ...finish, id2: { local: '1' }, ts: run.ts + 1 };
  const localSchedule = { ...schedule, id2: localFinish.id2, pid: run.pid };
  const boundaryFinish = { ...finish, ts: run.ts + run.dur, id2: { global: '3' } };
  const boundarySchedule = { ...schedule, id2: boundaryFinish.id2 };
  const wrongThreadFinish = { ...finish, id2: { global: '2' }, tid: 8 };
  const wrongThreadSchedule = { ...schedule, id2: wrongThreadFinish.id2 };
  const wrongLocalProcess = { ...localSchedule, pid: 9 };
  const wrongScope = { ...schedule, scope: 'other' };
  const bareTrace = [run, { ...run, ts: run.ts + run.dur, dur: 1_000 }];
  assert.equal(workerSchedulerFlowEvents(bareTrace).endpoints.size, 0);
  const { endpoints } = workerSchedulerFlowEvents([...bareTrace, schedule, finish, localFinish, localSchedule,
    boundaryFinish, boundarySchedule, wrongThreadFinish, wrongThreadSchedule, wrongLocalProcess, wrongScope]);
  assert.deepEqual(endpoints, new Set([schedule, finish, localFinish, localSchedule]));
  const metadata = [
    { ph: 'M', name: 'process_name', pid: schedule.pid, args: { name: 'GPU Process' } },
    { ph: 'M', name: 'thread_name', pid: schedule.pid, tid: schedule.tid, args: { name: 'Chrome_IOThread' } },
  ];
  assert.equal(workerSchedulerFlowEvents([...bareTrace, schedule, finish, ...metadata]).producers.get(run),
    'GPU Process:Chrome_IOThread');
  assert.equal(workerSchedulerFlowEvents([...bareTrace, schedule, { ...schedule }, finish]).producers.size, 0);
});

test('diagnostic trace reads bounded chunks and releases the stream', async () => {
  const events = [{ name: 'RunTask', ts: 5, args: { text: 'orbite ☄' } }, endMark];
  const session = new TraceSession(events);
  const stop = await startBoundedDiagnosticTrace(session, ['blink.user_timing'], { maxBytes: 1024 });
  const result = await stop();
  const { params } = session.commands[0];
  assert.equal(params.transferMode, 'ReturnAsStream');
  assert.equal(params.traceConfig.recordMode, 'recordUntilFull');
  assert.equal(params.traceConfig.traceBufferSizeInKb, 4096);
  assert.deepEqual(result, { events, bytes: session.bytes.length });
  assert.ok(session.commands.filter(command => command.method === 'IO.read').length > 1);
  assert.equal(session.commands.at(-1).method, 'IO.close');
  assert.equal(session.listenerCount('Tracing.tracingComplete'), 0);
});

test('a trace stops draining as soon as its byte budget is exceeded', async () => {
  const session = new TraceSession([{ name: 'RunTask', args: { data: 'x'.repeat(300) } }, endMark]);
  const stop = await startBoundedDiagnosticTrace(session, ['blink.user_timing'], { maxBytes: 64 });
  await assert.rejects(stop, /byte budget/);
  assert.equal(session.commands.filter(command => command.method === 'IO.read').length, 2);
  assert.equal(session.commands.at(-1).method, 'IO.close');
});

test('native trace retains exact binary chunks and rejects a mismatched receipt or oversized stream', async () => {
  const payload = Buffer.from(Array.from({ length: 80 }, (_, index) => index * 3));
  const options = { streamFormat: 'proto', requirePageEndMark: false, maxBytes: 128 };
  const session = new TraceSession(payload, { traceFormat: 'proto' });
  const stop = await startBoundedDiagnosticTrace(session, ['gpu'], options);
  assert.equal(session.commands[0].params.streamFormat, 'proto');
  assert.deepEqual(await stop(), { nativeTrace: payload, bytes: payload.length });
  assert.equal(session.commands.at(-1).method, 'IO.close');

  const wrongFormat = new TraceSession(payload, { traceFormat: 'json' });
  await assert.rejects(await startBoundedDiagnosticTrace(wrongFormat, ['gpu'], options), /native trace stream/);
  assert.equal(wrongFormat.commands.at(-1).method, 'IO.close');
  const oversized = new TraceSession(payload, { traceFormat: 'proto' });
  await assert.rejects(await startBoundedDiagnosticTrace(oversized, ['gpu'], { ...options, maxBytes: 64 }), /byte budget/);
  assert.equal(oversized.commands.at(-1).method, 'IO.close');
});

test('truncated and over-budget diagnostic events cannot be scored', async () => {
  const cases = [
    { events: [endMark], dataLossOccurred: true, error: /lost trace data/ },
    { events: [{ name: 'RunTask' }], error: /did not reach the end mark/ },
    { events: [{ name: 'RunTask' }, endMark], maxEvents: 1, error: /event budget/ },
  ];
  for (const { events, dataLossOccurred, maxEvents, error } of cases) {
    const session = new TraceSession(events, { dataLossOccurred });
    const stop = await startBoundedDiagnosticTrace(session, ['blink.user_timing'], { maxBytes: 1024, maxEvents });
    await assert.rejects(stop, error);
    assert.equal(session.commands.at(-1).method, 'IO.close');
  }
});

test('a browser-session failure trace can drain without evaluating a wedged page', async () => {
  const events = [{ name: 'sf.picture.window.recovering', ts: 20 }];
  const session = new TraceSession([{ name: 'unrelated native task', ts: 10 }, ...events]);
  const stop = await startBoundedDiagnosticTrace(session, ['blink.user_timing'], {
    maxBytes: 1024, maxEvents: 1, requirePageEndMark: false,
    selectEvent: event => event.name.startsWith('sf.picture.'),
  });
  assert.deepEqual((await stop()).events, events);
  assert.equal(session.commands.some(command => command.method === 'Runtime.evaluate'), false);
  assert.equal(session.commands.at(-1).method, 'IO.close');
});

test('the direct Electron timing probes require game-lock before Playwright loads', () => {
  const denyLaunch = `import { registerHooks } from 'node:module';
    registerHooks({ load(url, context, next) {
      if (url.endsWith('/load-playwright.mjs')) throw new Error('Playwright loaded without a game lock');
      return next(url, context);
    } });`;
  const loader = `data:text/javascript,${encodeURIComponent(denyLaunch)}`;
  // 'no-freeze' was deleted with its injectors by e12979299b; the surviving
  // direct Electron timing probes are smooth and focus-steal.
  for (const probe of ['smooth', 'focus-steal']) {
    const entry = fileURLToPath(new URL(`../scripts/probe-${probe}-electron.mjs`, import.meta.url));
    const run = spawnSync(process.execPath, ['--import', loader, entry], {
      env: { ...process.env, SPACEFACE_GAME_LOCK_OWNER: '' },
      encoding: 'utf8', windowsHide: true, timeout: 30_000,
    });
    assert.ifError(run.error);
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stderr, /requires an active game-lock/);
  }
});

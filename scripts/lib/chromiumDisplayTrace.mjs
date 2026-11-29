import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { parser } from 'stream-json';
import { pick } from 'stream-json/filters/pick.js';
import { streamArray } from 'stream-json/streamers/stream-array.js';

const MiB = 1024 * 1024;
const CHUNK = 64 * 1024;
const MAX_EVENTS = 8192;
const DRAW_MARK = '__sfDisplayDraw_';
const FILETIME_OFFSET = 116444736000000000n;
// Graphics pipeline boundaries carry the join IDs. Broad Viz and GPU categories flood the trace.
const categories = ['blink.user_timing', 'graphics.pipeline', 'disabled-by-default-display.framedisplayed'];
const rounded = n => Number(n.toFixed(3));

// Serializable as-is for the existing page-side world-draw hook. Mark only during the trace window.
export function writeChromiumDisplayTraceMark(frameId) {
  if (!Number.isSafeInteger(frameId)) return;
  const name = '__sfDisplayDraw_' + frameId;
  performance.mark(name);
  performance.clearMarks(name);
}

async function within(promise, ms, operation) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(operation + ' timed out')), ms);
    })]);
  } finally { clearTimeout(timer); }
}

async function pageMark(cdp, name) {
  const reply = await within(cdp.send('Runtime.evaluate', { returnByValue: true,
    expression: '({ pageMs: performance.mark(' + JSON.stringify(name) + ').startTime, origin: performance.timeOrigin })',
  }), 1500, 'renderer clock mark');
  const value = reply.result?.value;
  if (!Number.isFinite(value?.pageMs) || !Number.isFinite(value.origin)) throw new Error('Renderer clock mark unavailable');
  return { name, ...value };
}

/** Call at playable entry. Chromium stops on its own short deadline; finish() may join witnesses later. */
export async function startChromiumDisplayTrace(cdp, { out, durationMs = 4000, maxBytes = 12 * MiB, onProgress } = {}) {
  if (!out || !Number.isInteger(durationMs) || durationMs < 250 || durationMs > 8000
      || !Number.isInteger(maxBytes) || maxBytes < 256 * 1024 || maxBytes > 32 * MiB)
    throw new RangeError('Display trace needs an output directory, 250–8000 ms duration and a 256 KiB–32 MiB file budget');
  await mkdir(out, { recursive: true });
  const id = randomUUID();
  const path = join(out, 'display-trace-' + id + '.json');
  const partialPath = path + '.partial';
  const report = { path: partialPath, durationMs, maxBytes, bytes: 0, categories, marks: [] };
  const progress = phase => { try { onProgress?.({ phase, bytes: report.bytes, path: report.path }); } catch {} };
  let onComplete;
  const completed = new Promise(resolve => { onComplete = resolve; });
  cdp.once('Tracing.tracingComplete', onComplete);
  let timer, stopped;
  const stop = () => {
    if (stopped) return stopped;
    clearTimeout(timer);
    stopped = (async () => {
      let stream, file;
      let ownsPartial = false;
      try {
        try { report.marks.push(await pageMark(cdp, '__sfDisplayEnd_' + id)); }
        catch (error) { report.endMarkError = error.message; }
        progress('stopping');
        await within(cdp.send('Tracing.end'), 5000, 'Tracing.end');
        const completion = await within(completed, 15000, 'trace flush');
        stream = completion.stream;
        report.dataLossOccurred = completion.dataLossOccurred;
        if (!stream) throw new Error('Chromium returned no trace stream');
        file = await open(partialPath, 'wx');
        ownsPartial = true;
        const deadline = performance.now() + 30000;
        for (;;) {
          if (performance.now() >= deadline) throw new Error('Trace stream exceeded its drain deadline');
          const part = await within(cdp.send('IO.read', { handle: stream, size: CHUNK }), 5000, 'trace stream read');
          const bytes = Buffer.from(part.data, part.base64Encoded ? 'base64' : 'utf8');
          if (!bytes.length && !part.eof) throw new Error('Trace stream made no progress');
          if (report.bytes + bytes.length > maxBytes) throw new Error('Trace stream exceeded the file budget');
          if (bytes.length) await file.writeFile(bytes);
          report.bytes += bytes.length;
          if (Math.floor(report.bytes / MiB) !== Math.floor((report.bytes - bytes.length) / MiB)) progress('draining');
          if (part.eof) break;
        }
        await file.close();
        file = null;
        await rename(partialPath, path);
        ownsPartial = false;
        report.path = path;
        progress('saved');
      } catch (error) { report.error = error.message; progress('incomplete'); }
      finally {
        cdp.off('Tracing.tracingComplete', onComplete);
        if (file) await file.close().catch(() => {});
        if (ownsPartial) {
          await unlink(partialPath).catch(error => {
            if (error.code !== 'ENOENT') report.partialCleanupError = error.message;
          });
        }
        if (stream) await within(cdp.send('IO.close', { handle: stream }), 3000, 'trace stream close').catch(() => {});
      }
      return report;
    })();
    return stopped;
  };
  const starting = cdp.send('Tracing.start', { transferMode: 'ReturnAsStream', streamFormat: 'json', streamCompression: 'none',
      traceConfig: { recordMode: 'recordUntilFull', traceBufferSizeInKb: Math.min(4096, Math.floor(maxBytes / 2048)),
        includedCategories: categories, excludedCategories: ['*'] } });
  try { await within(starting, 5000, 'Tracing.start'); }
  catch (error) {
    // A late successful start still owns the browser-wide trace and must release it.
    starting.then(stop, () => cdp.off('Tracing.tracingComplete', onComplete));
    throw error;
  }
  timer = setTimeout(stop, durationMs);
  progress('recording');
  try { report.marks.push(await pageMark(cdp, '__sfDisplayStart_' + id)); }
  catch (error) { report.startMarkError = error.message; }
  let finished;
  return { finish(options = {}) {
    finished ??= (async () => {
      await stop();
      if (report.error) return { ...report, ok: false };
      try {
        const analysis = await analyze(report, options);
        return { ...report, ...analysis };
      } catch (error) { return { ...report, ok: false, error: error.message }; }
    })();
    return finished;
  } };
}

function distribution(values) {
  if (!values.length) return { count: 0 };
  values.sort((a, b) => a - b);
  const p = q => rounded(values[Math.ceil(q * values.length) - 1]);
  return { count: values.length, p50: p(0.5), p95: p(0.95), p99: p(0.99), max: p(1) };
}

async function analyze(report, { dxgiPath, browserPath }) {
  const traceMarks = new Map();
  const drawMarks = new Map();
  const stages = [];
  let overflow = false, events = 0;
  // Preserve signed 64-bit graphics IDs as decimal strings. JSON.parse would alias adjacent IDs.
  await pipeline(createReadStream(report.path), parser.asStream(), pick.asStream({ filter: 'traceEvents' }),
    streamArray.asStream({ numberAsString: true }), async entries => {
      for await (const { value: event } of entries) {
        events++;
        const { name, args = {} } = event;
        const ts = Number(event.ts);
        if (!Number.isFinite(ts)) continue;
        if (report.marks.some(mark => mark.name === name)) traceMarks.set(name, { ts, pid: event.pid });
        if (name?.startsWith(DRAW_MARK) && drawMarks.size < MAX_EVENTS) drawMarks.set(Number(name.slice(DRAW_MARK.length)), ts);
        const graphics = args.chrome_graphics_pipeline;
        const displayNotice = /FrameDisplayed|FramePresented|FramePresentationFeedback/.test(name);
        const service = /^(Display::DrawAndSwap|SkiaOutputSurfaceImplOnGpu::(SwapBuffers|FinishPaintCurrentFrame)|DirectRenderer::DrawFrame|GPUTask)$/.test(name);
        if (!graphics?.step && !displayNotice && !service) continue;
        if (stages.length >= MAX_EVENTS) { overflow = true; continue; }
        stages.push({ step: graphics?.step ?? name, ts, dur: Number(event.dur) || 0, pid: event.pid,
          surface: graphics?.surface_frame_trace_id, display: graphics?.display_trace_id,
          aggregate: graphics?.aggregated_surface_frame_trace_ids ?? [], service, displayNotice });
      }
    });
  const anchors = report.marks.map(mark => ({ ...mark, ...traceMarks.get(mark.name) }));
  const start = anchors.find(m => m.name.startsWith('__sfDisplayStart_'));
  const end = anchors.find(m => m.name.startsWith('__sfDisplayEnd_'));
  if (!Number.isFinite(start?.ts) || !Number.isFinite(end?.ts) || end.ts <= start.ts || end.pid !== start.pid
      || end.origin !== start.origin) return { ok: false, reason: 'Missing same-renderer start/end clock marks', events, anchors };
  const page = ts => start.pageMs + (ts - start.ts) / 1000;
  const residualMs = page(end.ts) - end.pageMs;
  const active = stages.filter(s => s.ts >= start.ts && s.ts <= end.ts).sort((a, b) => a.ts - b.ts);
  const surfaces = new Map(), displays = new Map(), counts = new Map(), cpu = new Map();
  function add(table, key, s) {
    if (key == null) return;
    if (!table.has(key)) table.set(key, new Map());
    const steps = table.get(key);
    // A repeated boundary is ambiguous. It can never supply an interval endpoint.
    steps.set(s.step, steps.has(s.step) ? null : s);
  }
  for (const s of active) {
    counts.set(s.step, (counts.get(s.step) || 0) + 1);
    add(surfaces, s.surface, s);
    add(displays, s.display, s);
    if (s.service && s.dur > 0) {
      if (!cpu.has(s.step)) cpu.set(s.step, []);
      cpu.get(s.step).push(s.dur / 1000);
    }
  }
  const intervals = new Map(), chains = [];
  let matchedChromeFrameChains = 0;
  function interval(name, a, b) {
    if (!a || !b || b.ts < a.ts) return;
    if (!intervals.has(name)) intervals.set(name, []);
    intervals.get(name).push((b.ts - a.ts) / 1000);
  }
  for (const steps of surfaces.values()) {
    const generated = steps.get('STEP_GENERATE_COMPOSITOR_FRAME');
    if (generated?.pid !== start.pid) continue;
    const submit = steps.get('STEP_SUBMIT_COMPOSITOR_FRAME');
    interval('rendererGenerateToSubmit', generated, submit);
    interval('rendererSubmitToVizReceive', submit, steps.get('STEP_RECEIVE_COMPOSITOR_FRAME'));
  }
  for (const [id, steps] of displays) {
    const aggregation = steps.get('STEP_SURFACE_AGGREGATION');
    const send = steps.get('STEP_SEND_BUFFER_SWAP');
    const finish = steps.get('STEP_FINISH_BUFFER_SWAP');
    const ack = steps.get('STEP_SWAP_BUFFERS_ACK');
    const clientSurfaces = (aggregation?.aggregate ?? []).filter(surface =>
      surfaces.get(surface)?.get('STEP_GENERATE_COMPOSITOR_FRAME')?.pid === start.pid);
    if (!clientSurfaces.length) continue;
    interval('vizAggregationToSendSwap', aggregation, send);
    interval('sendToFinishSwap', send, finish);
    interval('finishSwapToAck', finish, ack);
    for (const key of clientSurfaces) {
      const s = surfaces.get(key);
      interval('vizReceiveToAggregation', s.get('STEP_RECEIVE_COMPOSITOR_FRAME'), aggregation);
      matchedChromeFrameChains++;
      if (chains.length < 24) chains.push({ surfaceTraceId: key, displayTraceId: id,
        generatedPageMs: rounded(page(s.get('STEP_GENERATE_COMPOSITOR_FRAME').ts)),
        aggregatedPageMs: rounded(page(aggregation.ts)), swapAckPageMs: ack ? rounded(page(ack.ts)) : null });
    }
  }
  const clock = { pageStartMs: start.pageMs, pageEndMs: end.pageMs, pageTimeOrigin: start.origin,
    traceStartUs: start.ts, traceEndUs: end.ts, rendererPid: start.pid, endMarkResidualMs: rounded(residualMs) };
  const result = { ok: events > 0 && active.length > 0 && !overflow && !report.dataLossOccurred && Math.abs(residualMs) <= 2,
    events, overflow, clock, observedStages: Object.fromEntries(counts), matchedChromeFrameChains, chromeFrameChains: chains,
    chromeStageMs: Object.fromEntries([...intervals].map(([k, v]) => [k, distribution(v)])),
    serviceEventWallMs: Object.fromEntries([...cpu].map(([k, v]) => [k, distribution(v)])),
    attribution: 'Chrome intervals use explicit surface or display trace IDs. Service-event wall time includes CPU scheduling and waits. Swap ACK does not measure scanout.' };
  if (dxgiPath && browserPath) result.outputJoin = await joinOutput(dxgiPath, browserPath, clock, drawMarks, active, page);
  return result;
}

async function joinOutput(dxgiPath, browserPath, clock, drawMarks, stages, page) {
  // These are the bounded ordinary witness artifacts. Refuse foreign or oversized captures.
  if ((await stat(browserPath)).size > 8 * MiB || (await stat(dxgiPath)).size > 16 * MiB)
    return { ok: false, reason: 'Witness files exceed the join budget' };
  const browser = JSON.parse(await readFile(browserPath, 'utf8'));
  if (browser.timeOrigin !== clock.pageTimeOrigin || browser.error || browser.overflow || !Array.isArray(browser.rows))
    return { ok: false, reason: 'Browser witness does not match this trace page or is incomplete' };
  const rows = new Map(browser.rows.filter(r => r.live && r.t >= clock.pageStartMs && r.t <= clock.pageEndMs)
    .map(r => [r.frameId, r]));
  const pairs = [], seen = new Set();
  let start, end, output, previous;
  const utc = c => Number(BigInt(c.utcFileTime100ns) - FILETIME_OFFSET) / 10000;
  const pageTime = qpc => utc(start) - browser.timeOrigin + (qpc - start.qpc) * 1000 / start.qpcFrequency;
  const lines = createInterface({ input: createReadStream(dxgiPath), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    if (r.kind === 'output') output = r;
    if (r.kind === 'calibration' && r.boundary === 'start') start = r;
    if (r.kind === 'calibration' && r.boundary === 'end') end = r;
    if (r.kind !== 'frame' || !start) continue;
    const valid = r.valid && r.foreground && r.foregroundPid === output?.expectedForegroundPid;
    const source = rows.get(r.frameId);
    // First sighting only. A later repeat after a capture hole cannot establish first presentation.
    if (valid && source && !seen.has(r.frameId)) {
      seen.add(r.frameId);
      const t = pageTime(r.qpc);
      if (previous?.valid && previous.id + 1 === r.frameId && r.accumulatedFrames === 1
          && t >= clock.pageStartMs && t <= clock.pageEndMs) {
        pairs.push({ frameId: r.frameId, drawPageMs: source.t, outputPageMs: t,
          ms: t - source.t, drawTraceMarkPageMs: drawMarks.has(r.frameId) ? rounded(page(drawMarks.get(r.frameId))) : null });
      }
    }
    previous = { valid, id: r.frameId };
  }
  if (!output?.clientHwnd || !start || !end || !start.qpcFrequency || start.qpcFrequency !== end.qpcFrequency)
    return { ok: false, reason: 'Missing native window or QPC calibration' };
  const drift = utc(end) - browser.timeOrigin - pageTime(end.qpc);
  const worst = pairs.sort((a, b) => b.ms - a.ms).slice(0, 12).map(pair => {
    const overlap = {};
    for (const s of stages) {
      const at = page(s.ts);
      if (at >= pair.drawPageMs && at <= pair.outputPageMs) overlap[s.step] = (overlap[s.step] ?? 0) + 1;
    }
    return { ...pair, ms: rounded(pair.ms), overlappingChromeStageCounts: overlap };
  });
  return { ok: pairs.length > 0 && Math.abs(drift) <= 2 && Math.abs(clock.endMarkResidualMs) <= 2 && pairs.every(p => p.ms >= 0),
    hwnd: output.clientHwnd, sourceFrames: rows.size, observedFirstTransitions: pairs.length, qpcUtcDriftMs: rounded(drift),
    drawToDesktopUpdateMs: distribution(pairs.map(p => p.ms)), worst,
    frameIdentity: 'World marker matches browser draw to DXGI pixels. Chrome exposes no matching world frame token; overlapping stages are temporal context only.' };
}

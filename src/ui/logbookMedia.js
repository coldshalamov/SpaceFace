import { createOfflineCameraLease, planShot, selectMoments } from '../presentation/momentMachine/index.js';
import { logbookEntries, logbookRunKey } from '../chronicler/logbook.js';
import { sealTheaterTape } from '../sim/theaterTape.js';
import { getFlightFootage } from './screens/flightFootageCapture.js';
import { decodeFootageFrameToBlob } from './screens/footageVideoCodec.js';

export const LOGBOOK_MEDIA_LIMITS = Object.freeze({ records: 32, bytes: 8 * 1024 * 1024, imageBytes: 256 * 1024 });
const urls = new Map();
const keyFor = (state, entry) => `${logbookRunKey(state)}|${entry.id}`;
const evidenceKey = entry => JSON.stringify((entry.facts || []).map(fact =>
  [fact.id, fact.event, fact.tick, fact.actor?.key, fact.subject?.key]));

function stoppedForLogbook(state) {
  const top = state.ui?.screenStack?.at(-1);
  return (state.mode === 'flight' || state.mode === 'paused')
    && state.ui?.docked !== true && state.render?.photoMode?.active !== true
    && (top === 'pause' || top === 'codex');
}

function selectedLogbookPose(entry, recording) {
  const frames = recording?.poseFrames;
  if (!frames || frames.length < 2) return null;
  const selection = selectMoments({ chronicle: entry.facts });
  for (const moment of selection.ranked) {
    const tick = moment.payoffTick;
    let index = frames.length - 1;
    while (index >= 0 && frames[index].tick > tick) index -= 1;
    if (index < 0) continue;
    const exact = frames[index].tick === tick;
    const before = frames[exact && index > 0 ? index - 1 : index];
    const after = frames[exact && index > 0 ? index : index + 1];
    const sector = entry.facts.find(fact => fact.tick === tick && moment.eventIds.includes(fact.id))?.sectorId;
    if (!after || after.tick - before.tick > 12 || before.scene?.sectorId !== after.scene?.sectorId
      || (sector && before.scene?.sectorId !== sector)) continue;

    // Seal only the recorded samples around the payoff. The existing Theater interpolates
    // within that span, preserving actor identities, force poses and the recorded sector.
    const poses = [before, after];
    const tape = sealTheaterTape({ seed: recording.seed, playerId: recording.playerId,
      tickRate: recording.tickRate, poseFrames: poses, absoluteBaseTick: before.tick,
      ticks: after.tick - before.tick + 1 });
    if (!tape) continue;
    const plan = planShot({ samples: poses.flatMap(row => row.poses) }, moment);
    if (!plan.beats.find(beat => beat.name === 'payoff')?.recorded) continue;
    return { moment, tape, cameraLease: createOfflineCameraLease(plan), tick };
  }
  return null;
}

function requestTapeStill(state, still, signal) {
  const ui = state.ui;
  if (!ui || ui.logbookStillRequest || signal.aborted) return Promise.resolve({ status: 'interrupted' });
  return new Promise(resolve => {
    const request = { ...still, signal, isEligible: () => stoppedForLogbook(state), finish };
    const onAbort = () => finish('interrupted');
    function finish(status, frame = null) {
      if (ui.logbookStillRequest === request) delete ui.logbookStillRequest;
      signal.removeEventListener('abort', onAbort);
      resolve({ status, frame });
    }
    signal.addEventListener('abort', onAbort, { once: true });
    ui.logbookStillRequest = request;
  });
}

function encodeTapeStill(frame) {
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}

export function logbookStill(state, entry) {
  const saved = urls.get(keyFor(state, entry));
  return saved?.evidence === evidenceKey(entry) ? saved.url : null;
}

// Blobs stay in the presentation store, outside saves and state.chronicler. A denied quota leaves
// the written journal intact. One transaction prunes all runs to a small bounded disk footprint.
export function createLogbookStore(indexedDB = globalThis.indexedDB) {
  let database;
  const open = () => database ??= new Promise(resolve => {
    if (!indexedDB) { resolve(null); return; }
    let request;
    try { request = indexedDB.open('spaceface-logbook-stills', 1); } catch { resolve(null); return; }
    request.onupgradeneeded = () => request.result.createObjectStore('stills', { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => resolve(null);
  });
  return {
    async all() {
      const db = await open(); if (!db) return [];
      return new Promise(resolve => {
        try {
          const request = db.transaction('stills', 'readonly').objectStore('stills').getAll();
          request.onsuccess = () => resolve(request.result || []); request.onerror = () => resolve([]);
        } catch { resolve([]); }
      });
    },
    async put(record) {
      const db = await open(); if (!db) return false;
      return new Promise(resolve => {
        try {
          const tx = db.transaction('stills', 'readwrite'), store = tx.objectStore('stills');
          store.put(record);
          const request = store.getAll();
          request.onsuccess = () => {
            const rows = request.result.sort((a, b) => b.savedAt - a.savedAt);
            let bytes = 0;
            rows.forEach((row, index) => {
              bytes += row.blob?.size || 0;
              if (index >= LOGBOOK_MEDIA_LIMITS.records || bytes > LOGBOOK_MEDIA_LIMITS.bytes) store.delete(row.key);
            });
          };
          tx.oncomplete = () => resolve(true); tx.onerror = tx.onabort = () => resolve(false);
        } catch { resolve(false); }
      });
    },
    async close() { const db = await database; db?.close(); database = null; },
  };
}

export function selectedLogbookFrame(entry, footage) {
  if (!entry?.facts?.length || !footage?.ring?.frames?.length) return null;
  const selection = selectMoments({ chronicle: entry.facts });
  for (const moment of selection.ranked || []) {
    let nearest = null;
    for (const frame of footage.ring.frames) {
      if (!nearest || Math.abs(frame.tick - moment.payoffTick) < Math.abs(nearest.tick - moment.payoffTick)) nearest = frame;
    }
    // Never illustrate an old event with today's flight picture.
    if (nearest && Math.abs(nearest.tick - moment.payoffTick) <= 30) return { frame: nearest, moment };
  }
  return null;
}

export function createLogbookMedia({ state, bus }, options = {}) {
  const store = options.store || createLogbookStore(), urlApi = options.urlApi || globalThis.URL;
  const footage = options.footage || getFlightFootage, decode = options.decode || decodeFootageFrameToBlob;
  const encode = options.encodeTapeStill || encodeTapeStill;
  let disposed = false, generation = 0, run = logbookRunKey(state), active = null;
  let restored = null, storeReady = false;
  const attempted = new Set();
  const clear = () => {
    generation += 1; attempted.clear();
    active?.abort?.abort(); active = null; restored = null; storeReady = false;
    for (const item of urls.values()) urlApi?.revokeObjectURL?.(item.url);
    urls.clear();
  };
  const adopt = record => {
    if (!record?.blob || !urlApi?.createObjectURL) return;
    const old = urls.get(record.key); if (old) urlApi.revokeObjectURL?.(old.url);
    urls.set(record.key, { url: urlApi.createObjectURL(record.blob), revision: record.revision, evidence: record.evidence });
    while (urls.size > LOGBOOK_MEDIA_LIMITS.records) {
      const key = urls.keys().next().value;
      urlApi.revokeObjectURL?.(urls.get(key).url); urls.delete(key);
    }
  };
  const restore = () => restored ??= (async () => {
    const epoch = generation, prefix = `${run}|`;
    const records = await store.all();
    if (disposed || epoch !== generation) return;
    for (const record of records) if (record.key.startsWith(prefix)) adopt(record);
    storeReady = true;
    bus?.emit?.('logbook:stillReady', {});
  })();
  void restore();
  return {
    restore,
    reload() { clear(); run = logbookRunKey(state); void restore(); },
    async frame() {
      if (disposed) return;
      const nextRun = logbookRunKey(state);
      if (nextRun !== run) { run = nextRun; clear(); void restore(); }
      const stopped = stoppedForLogbook(state);
      const poseAllowed = stopped && state.render?.contextLost !== true;
      if (!poseAllowed && active?.abort) active.abort.abort();
      if (active || (!stopped && (state.mode !== 'flight' || state.paused || state.ui?.screenStack?.length))) return;
      const epoch = generation;
      if (!storeReady) {
        await restore();
        if (disposed || active || epoch !== generation || nextRun !== logbookRunKey(state)
          || stopped !== stoppedForLogbook(state)
          || (!stopped && (state.mode !== 'flight' || state.paused || state.ui?.screenStack?.length))) return;
      }
      const source = footage();
      let recording, entry, selected, attempt;
      for (const row of logbookEntries(state, { opening: false })) {
        if (logbookStill(state, row) && urls.get(keyFor(state, row))?.revision === row.revision) continue;
        const id = `${row.id}:${row.revision}`;
        if (poseAllowed && state.render?.contextLost !== true && !attempted.has(`pose:${id}`)) {
          if (recording === undefined) {
            const native = state.replay?.recording;
            recording = native?.poseFrames?.length >= 2 ? native : source?.recording?.() || null;
          }
          selected = selectedLogbookPose(row, recording);
          if (selected) { entry = row; attempt = `pose:${id}`; break; }
        }
        if (attempted.has(`pixel:${id}`)) continue;
        selected = selectedLogbookFrame(row, source);
        if (selected) { entry = row; attempt = `pixel:${id}`; break; }
      }
      if (!entry) return;
      const key = keyFor(state, entry);
      const job = { abort: selected.tape ? new AbortController() : null };
      active = job;
      try {
        let blob;
        if (job.abort) {
          const result = await requestTapeStill(state, selected, job.abort.signal);
          if (result?.status === 'interrupted' || job.abort.signal.aborted || !stoppedForLogbook(state)) return;
          if (result?.status === 'ready') blob = await encode(result.frame);
          if (job.abort.signal.aborted || !stoppedForLogbook(state)) return;
        } else {
          blob = await decode(selected.frame);
        }
        if (disposed || epoch !== generation || nextRun !== logbookRunKey(state)) return;
        attempted.add(attempt);
        if (!blob || blob.size > LOGBOOK_MEDIA_LIMITS.imageBytes) return;
        const record = { key, revision: entry.revision, evidence: evidenceKey(entry), tick: selected.tick ?? selected.frame.tick,
          momentId: selected.moment.id, savedAt: Date.now(), blob };
        adopt(record); await store.put(record);
        if (!disposed && epoch === generation) bus?.emit?.('logbook:stillReady', { storyId: entry.id });
      } catch {
        if (!disposed && epoch === generation && !job.abort?.signal.aborted) attempted.add(attempt);
      } finally {
        selected.cameraLease?.release();
        if (active === job) active = null;
      }
    },
    dispose() { disposed = true; clear(); void store.close?.(); },
  };
}

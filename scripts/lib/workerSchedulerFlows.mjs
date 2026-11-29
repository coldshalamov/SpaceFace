const RUN_TASK = 'Scheduler::RunTask';
const SCHEDULE_TASK = 'Scheduler::ScheduleTask';

function flowKey(event) {
  const localId = event.id2?.local;
  const globalId = event.id2?.global ?? event.bind_id;
  const id = localId ?? globalId ?? event.id;
  if (id == null) return null;
  const pid = localId != null || globalId == null ? event.pid : null;
  return JSON.stringify([event.cat, event.scope ?? '', pid, String(id)]);
}

// Chromium can emit a complete task and its incoming flow as separate events.
// Index slow tasks on their native thread before selecting either endpoint.
export function workerSchedulerFlowEvents(events) {
  const trackKey = event => `${event.pid}/${event.tid}`;
  const slowRuns = new Map();
  const keys = new Set();
  const selected = new Set();
  const completions = new Map();
  const starts = new Map();
  const threads = new Map();
  const processes = new Map();
  for (const event of events) {
    if (event.ph === 'M' && event.name === 'thread_name') threads.set(trackKey(event), event.args?.name);
    if (event.ph === 'M' && event.name === 'process_name') processes.set(event.pid, event.args?.name);
    if (event.name !== RUN_TASK || event.ph !== 'X' || !(event.dur >= 15_000)) continue;
    const track = trackKey(event);
    let runs = slowRuns.get(track);
    if (!runs) slowRuns.set(track, runs = []);
    runs.push(event);
    const key = flowKey(event);
    if (key !== null) keys.add(key);
  }
  for (const event of events) {
    if (event.name !== RUN_TASK || event.ph !== 'f') continue;
    const key = flowKey(event);
    const candidates = slowRuns.get(trackKey(event))?.filter(run => (
      run.ts <= event.ts && event.ts < run.ts + run.dur
    ));
    if (key !== null && candidates?.length === 1) {
      keys.add(key);
      selected.add(event);
      let matches = completions.get(key);
      if (!matches) completions.set(key, matches = []);
      matches.push({ event, run: candidates[0] });
    }
  }
  for (const event of events) {
    if (event.name !== SCHEDULE_TASK) continue;
    const key = flowKey(event);
    if (!keys.has(key)) continue;
    selected.add(event);
    if (event.ph === 's') {
      let matches = starts.get(key);
      if (!matches) starts.set(key, matches = []);
      matches.push(event);
    }
  }
  // The Chromium JSON importer can drop standalone legacy endpoints. Record
  // only unambiguous raw pairs on their complete task as queryable evidence.
  const producers = new Map();
  for (const [key, matches] of completions) {
    const sources = starts.get(key);
    if (matches.length !== 1 || sources?.length !== 1) continue;
    const [source] = sources;
    const [{ run, event }] = matches;
    if (source.ts > event.ts) continue;
    const process = processes.get(source.pid) ?? `pid=${source.pid}`;
    const thread = threads.get(trackKey(source)) ?? `tid=${source.tid}`;
    const name = `${process}:${thread}`;
    if (!producers.has(run)) producers.set(run, name);
    else if (producers.get(run) !== name) producers.set(run, null);
  }
  return { endpoints: selected, producers };
}

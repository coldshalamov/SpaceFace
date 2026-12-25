// Observe the synchronous seal itself. Waiting for storage would miss captures
// still in flight at the end of the measured span.
export const id = 'save';
export function collect({ argv, host, state }) {
  if (!argv['save-profile']) return;
  const save = host.registry.get('save');
  if (typeof save?._captureSnapshot !== 'function') throw new Error('Save system missing');
  const capture = save._captureSnapshot;
  const samples = [];
  return {
    start() {
      save._captureSnapshot = function (job, options, data = {}, batch) {
        const timings = data.serializerTimings ??= [];
        const offset = timings.length;
        const start = performance.now();
        const result = capture.call(this, job, options, data, batch);
        const ms = performance.now() - start;
        samples.push({ tick: state.tick, reason: job.reason, ms,
          sections: timings.slice(offset).sort((a, b) => b.ms - a.ms) });
        return result;
      };
    },
    afterRun(out) { out.saveCaptures = samples; },
    dispose() { save._captureSnapshot = capture; },
  };
}

export function format({ saveCaptures }, { section }) {
  if ((section !== 'summary' && section !== 'comparison') || !saveCaptures) return;
  const lines = [`  Save captures: ${saveCaptures.length}`];
  for (const { tick, ms, reason, sections } of saveCaptures) {
    lines.push(`  tick ${tick} ${reason || 'save'} ${ms.toFixed(2)} ms  ` +
      sections.slice(0, 8).map(s => `${s.key} ${s.ms.toFixed(2)}`).join('  '));
  }
  return { lines };
}

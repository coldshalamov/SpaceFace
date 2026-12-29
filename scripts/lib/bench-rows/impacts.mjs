export const id = 'impacts';

// Match the event bus's per-step bound across the whole run, even if subscriptions change.
const MAX_LISTENERS = 192;
const ms = ns => Math.round(ns / 1000) / 1000;

export function collect({ profile, host }) {
  if (!profile) return null;
  const current = () => host.registry.get('physics')?._diag?.lastImpactProfile;
  const totals = new Map();
  let previous, sampledTicks = 0, freshTotal = 0, receiptsMaxPerTick = 0;
  let emittedTotal = 0, emittedMaxPerTick = 0, listenerCalls = 0, listenerOmittedCalls = 0;
  return {
    start() { previous = current(); },
    afterStep() {
      // Physics replaces this record on each profiled pass. A skipped pass leaves the old one.
      const sample = current();
      if (!sample || sample === previous) return;
      previous = sample;
      sampledTicks++;
      freshTotal += sample.fresh;
      emittedTotal += sample.emitted;
      receiptsMaxPerTick = Math.max(receiptsMaxPerTick, sample.fresh);
      emittedMaxPerTick = Math.max(emittedMaxPerTick, sample.emitted);
      const listeners = sample.listeners;
      if (!listeners) return;
      listenerOmittedCalls += listeners.omittedCalls;
      listenerCalls += listeners.omittedCalls;
      for (const [key, row] of listeners.rows) {
        listenerCalls += row.calls;
        let sum = totals.get(key);
        if (!sum) {
          if (totals.size >= MAX_LISTENERS) { listenerOmittedCalls += row.calls; continue; }
          const { event, channel, ordinal, name } = row;
          sum = { event, channel, ordinal, name, calls: 0, inclusiveNs: 0, selfNs: 0 };
          // Most impact subscriptions are anonymous arrows. Keep one short hint, never the closure.
          if (!name && typeof row.listener === 'function') {
            try { sum.sourceHint = Function.prototype.toString.call(row.listener).slice(0, 100).replace(/\s+/g, ' '); }
            catch { /* The channel and ordinal still identify this dispatch position. */ }
          }
          totals.set(key, sum);
        }
        sum.calls += row.calls;
        sum.inclusiveNs += row.inclusiveNs;
        sum.selfNs += row.selfNs;
      }
    },
    finish(out) {
      if (!sampledTicks) return;
      const top = (field, limit) => [...totals.values()].sort((a, b) => b[field] - a[field]).slice(0, limit)
        .map(({ inclusiveNs, selfNs, ...row }) => ({ ...row, inclusiveMs: ms(inclusiveNs), selfMs: ms(selfNs) }));
      out.impactDiag = { ...out.impactDiag, sampledTicks, freshTotal, receiptsMaxPerTick, emittedTotal,
        emittedMaxPerTick, listenerCalls, listenerOmittedCalls,
        listenersBySelfTime: top('selfNs', 8), listenersByInclusiveTime: top('inclusiveNs', 4) };
    },
  };
}

export function format({ impactDiag: d }, { section }) {
  if (section !== 'detail' || !d?.sampledTicks) return;
  const lines = [`  Impacts over ${d.sampledTicks} ticks, ${d.freshTotal} fresh, ${d.emittedTotal} emitted, ` +
    `${d.listenerCalls} listener calls (${d.listenerOmittedCalls} untracked)`];
  for (const r of d.listenersBySelfTime) {
    lines.push(`    ${r.event} ${r.channel} #${r.ordinal} ${r.name || r.sourceHint || '(anonymous)'} ` +
      `${r.calls} calls, ${r.selfMs} ms self, ${r.inclusiveMs} ms inclusive`);
  }
  return { lines };
}

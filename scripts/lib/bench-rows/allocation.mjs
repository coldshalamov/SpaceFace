// Diagnostic runs only. No inspector, wrappers, or heap reads in the game.
export const id = 'allocation';

// A builtin (next, keys, push) or a vendor binding names no line anyone can edit, so it is
// reported with the nearest game function that called it.
function topSites(node, totals = new Map(), callers = []) {
  const { functionName, url, lineNumber } = node.callFrame;
  const own = url.includes('/src/') ? `${url.split('/src/').at(-1)}:${lineNumber + 1} ${functionName}` : '';
  if (node.selfSize) {
    const site = [own || `${url.split('/').at(-1) || 'V8'} ${functionName}`, ...callers].join(' <- ');
    totals.set(site, (totals.get(site) || 0) + node.selfSize);
  }
  for (const child of node.children || []) topSites(child, totals, own ? [own, ...callers].slice(0, 3) : callers);
  return totals;
}

export async function collect({ argv, host }) {
  const sampleSystems = argv['alloc-by-system'] === true;
  if (!sampleSystems && !argv['alloc-profile']) return;
  const session = argv['alloc-profile'] ? new (await import('node:inspector/promises')).Session() : null;
  const restore = new Map();
  const rows = [];
  // Account for the object allocated by memoryUsage itself. Deltas are coarse:
  // collections can hide allocation, so report drops alongside bytes.
  const heap = () => process.memoryUsage().heapUsed;
  function watch(system) {
    if (!system?.update || restore.has(system)) return;
    const update = system.update;
    const row = { id: system.name, calls: 0, bytes: 0, drops: 0 };
    rows.push(row);
    restore.set(system, update);
    let cost = Infinity;
    for (let i = 0; i < 8; i++) {
      const before = heap(), bytes = heap() - before;
      if (bytes >= 0 && bytes < cost) cost = bytes;
    }
    if (!Number.isFinite(cost)) cost = 0;
    system.update = function () {
      const start = heap();
      const result = update.apply(this, arguments);
      const delta = heap() - start;
      row.calls++;
      if (delta < 0) row.drops++;
      else row.bytes += Math.max(0, delta - cost);
      return result;
    };
  }
  return {
    async start() {
      if (sampleSystems) for (const name of host.runtime.debugSystemNames()) watch(host.registry.get(name));
      if (session) {
        session.connect();
        await session.post('HeapProfiler.startSampling', {
          samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true,
        });
      }
    },
    async afterRun(out, times) {
      if (session) {
        const { profile } = await session.post('HeapProfiler.stopSampling');
        out.allocationSites = [...topSites(profile.head)].sort((a, b) => b[1] - a[1]).slice(0, 45)
          .map(([site, bytes]) => ({ site, bytesPerTick: Math.round(bytes / times.length) }));
      }
      if (sampleSystems) out.allocationBySystem = rows.filter(r => r.calls).sort((a, b) => b.bytes - a.bytes)
        .map(({ id, calls, bytes, drops }) => ({ id, calls, drops, bytesPerTick: Math.round(bytes / times.length) }));
    },
    dispose() {
      session?.disconnect();
      for (const [system, update] of restore) system.update = update;
    },
  };
}

export function format(res, { section }) {
  if ((section !== 'summary' && section !== 'comparison')) return;
  const lines = [];
  for (const row of res.allocationBySystem?.slice(0, 20) || []) {
    lines.push(`  heap Δ ${row.bytesPerTick} B/tick  ${row.id}  (${row.drops} drops / ${row.calls} calls)`);
  }
  for (const row of res.allocationSites || []) lines.push(`  sampled ${row.bytesPerTick} B/tick  ${row.site}`);
  return { lines };
}

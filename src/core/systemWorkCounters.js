// Opt-in deterministic work evidence. No simulation state is added or serialized.
// A work unit is one visit to a declared collection-loop record; invocation counts
// remain separate. The Node instrumentation installs the actual loop probes.

export const SYSTEM_WORK_SCHEMA = 'spaceface.systemWorkCounters.v1';
let installed = null;

export function getSystemWorkCounters() { return installed; }

export function installSystemWorkCounters(counter) {
  installed = counter || null;
  return installed;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function createSystemWorkCounters() {
  const registered = new Set();
  const ticks = [];
  const sites = new Map();
  let active = null;
  let owner = null;
  let catchup = false;

  function current(id) {
    let row = active.systems[id];
    if (!row) row = active.systems[id] = { invocations: 0, records: 0, catchup: 0 };
    return row;
  }

  return {
    register(ids) { for (const id of ids) if (id) registered.add(id); },
    reset() { ticks.length = 0; sites.clear(); active = null; owner = null; catchup = false; },
    beginTick(state) {
      active = { tick: (state.tick || 0) + 1, sector: state.world?.currentSectorId || null,
        mode: state.run?.ruleset || state.mode || null, systems: Object.create(null) };
      ticks.push(active);
    },
    endTick() { active = null; owner = null; catchup = false; },
    enterKeepalive(id) {
      if (!active) return;
      registered.add(id);
      owner = id;
      current(id).invocations++;
    },
    leaveKeepalive() { owner = null; },
    invoke(id, fn, receiver, args, reconstructing = false) {
      if (!active) return fn.apply(receiver, args);
      registered.add(id);
      current(id).invocations++;
      const previous = owner;
      const wasCatchup = catchup;
      owner = id;
      catchup = reconstructing;
      try { return fn.apply(receiver, args); }
      finally { owner = previous; catchup = wasCatchup; }
    },
    visit(site) {
      if (!active || !owner) return;
      const row = current(owner);
      row.records++;
      if (catchup) row.catchup++;
      let owners = sites.get(site);
      if (!owners) sites.set(site, owners = Object.create(null));
      owners[owner] = (owners[owner] || 0) + 1;
    },
    // A partial replay resumes one original main-loop record without entering
    // that loop again. Count that visit explicitly; nested helper probes still
    // count their real visits. The enclosing registered update owns invocation.
    replayRecord(id, fn, receiver, args) {
      if (!active) return fn.apply(receiver, args);
      const previous = owner;
      const wasCatchup = catchup;
      owner = id;
      catchup = true;
      try { this.visit(`replay:${id}`); return fn.apply(receiver, args); }
      finally { owner = previous; catchup = wasCatchup; }
    },
    snapshot({ includeTicks = true } = {}) {
      const sectorIds = [...new Set(ticks.map(t => t.sector))];
      const systems = [...registered].map(id => {
        const rows = ticks.map(t => t.systems[id]);
        const work = rows.map(row => row?.records || 0);
        const sectors = sectorIds.map(sector => {
          const selected = ticks.filter(t => t.sector === sector);
          const visits = selected.map(t => t.systems[id]?.records || 0);
          const totalRecords = visits.reduce((sum, value) => sum + value, 0);
          return { sector, ticks: selected.length, totalRecords,
            recordsPerTick: totalRecords / selected.length,
            medianRecordsPerTick: median(visits), maxRecordsPerTick: Math.max(0, ...visits) };
        });
        sectors.sort((a, b) => b.recordsPerTick - a.recordsPerTick || String(a.sector).localeCompare(String(b.sector)));
        const totalRecords = work.reduce((sum, value) => sum + value, 0);
        return { id, invocations: rows.reduce((sum, row) => sum + (row?.invocations || 0), 0),
          totalRecords, recordsPerTick: ticks.length ? totalRecords / ticks.length : 0,
          medianRecordsPerTick: median(work), maxRecordsPerTick: Math.max(0, ...work),
          maxCatchupRecordsPerTick: Math.max(0, ...rows.map(row => row?.catchup || 0)),
          busiestSector: sectors[0] || null, sectors };
      });
      systems.sort((a, b) => b.totalRecords - a.totalRecords || a.id.localeCompare(b.id));
      return { schema: SYSTEM_WORK_SCHEMA, unit: 'declared-collection-record-visit',
        ticksMeasured: ticks.length, totalRecords: systems.reduce((sum, row) => sum + row.totalRecords, 0),
        systems, sites: Object.fromEntries([...sites].sort(([a], [b]) => a.localeCompare(b))),
        ...(includeTicks ? { ticks: structuredClone(ticks) } : {}) };
    },
  };
}

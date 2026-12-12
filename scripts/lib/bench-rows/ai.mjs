// Probe only. The existing tacticalAI.pack bucket includes the shared
// perception pass and every steering turn. No clock or census in live play.
export const id = 'ai';
export const AI_BUDGET_US = 35;

function exclusion(data) {
  if (data.boss != null || data.encounterBoss != null) return 'boss';
  if (data.runRole === 'elite' || data.nemesis || data.aceMemory) return 'champion';
  if (data.swarmBossWing != null || data.swarmChoirSinger || data.missionTag) return 'scripted wing';
  if (data.counterplayControllerId != null || data.ai?.counterplayDoctrineId != null) return 'counterplay';
  if (data.ai?.squadRecipe && !data.ai.autoSquadRecipe) return 'squad recipe';
  return data.ai?.combatDoctrineId || data.lootTableId || data.enemyTypeId || 'unassigned';
}

function census(state, core) {
  const excluded = Object.create(null);
  const roster = [];
  let admitted = 0;
  for (const ship of state.entityList) {
    const data = ship?.data;
    if (ship?.type !== 'ship' || ship.alive === false || ship.id === state.playerId || data?.runCohort !== 'survival') continue;
    if (core.records.get(ship.id)?.entity === ship) { admitted++; continue; }
    const reason = exclusion(data);
    excluded[reason] = (excluded[reason] || 0) + 1;
    roster.push({ id: ship.id, type: data.lootTableId || data.enemyTypeId, reason });
  }
  return { tick: state.tick, admitted, excluded, roster };
}

export function collect({ profile, scene, host, state, profiler }) {
  if (!profile || scene !== 'swarm12') return null;
  const helpers = host.runtime.getHelpers();
  const requests = new WeakSet();
  let requestAllocations = 0, ticks = 0, units = 0, thinks = 0, hazardQueries = 0, sensorRows = 0;
  let peak = -1, aiCensus;
  return {
    start() {
      // Warm-up requests are resident, not newly allocated in the measured span.
      for (const rec of helpers.aiCore?.units || []) if (rec.req) requests.add(rec.req);
    },
    afterStep() {
      ticks++;
      const core = helpers.aiCore;
      if (!core) return;
      const stats = core.lastStats;
      if (stats.units > peak) {
        peak = stats.units;
        aiCensus = census(state, core);
      }
      units += stats.units;
      thinks += stats.thinks;
      hazardQueries += stats.hazardQueries;
      sensorRows += stats.sensorRows || 0;
      for (const rec of core.units) {
        if (!rec.req || requests.has(rec.req)) continue;
        requests.add(rec.req);
        requestAllocations++;
      }
    },
    finish(out) {
      const pack = profiler.snapshot().systems.find(row => row.id === 'tacticalAI.pack');
      const mean = units / Math.max(1, ticks);
      const coreUsPerShip = pack && mean > 0 ? pack.meanMsPerTick * 1000 / mean : null;
      out.aiDiag = { ...out.aiDiag, coreUsPerShip,
        pack: { ticks, units, thinks, hazardQueries, sensorRows, requestAllocations } };
      out.aiCensus = aiCensus ?? null;
    },
  };
}

export function format(out, { section }) {
  const diag = out.aiDiag;
  if (section !== 'detail' || !diag?.pack) return;
  const cost = diag.coreUsPerShip;
  return { lines: [
    '  AI core ' + (cost == null ? 'unmeasured' : cost.toFixed(2) + ' us/ship') +
      ' (budget ' + AI_BUDGET_US + ') ' + JSON.stringify(diag.pack),
    '  AI roster at peak admitted count ' + JSON.stringify(out.aiCensus),
  ] };
}

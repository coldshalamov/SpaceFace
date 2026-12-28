export const id = 'budget';

const r3 = (v) => Math.round(v * 1000) / 1000;

// Inspect the bounded producers after each measured step. No history arrays or
// entity scans. An absent producer stays absent so the comparator can flag it.
function burstSampler(host) {
  const peaks = {};
  function peak(key, value) {
    if (value != null && (peaks[key] == null || value > peaks[key])) peaks[key] = value;
  }
  return {
    peaks,
    afterStep() {
      const registry = host.registry;
      const native = registry.get('physics')?._sg02?._diagnostics;
      const combat = host.state.combatRuntime;
      const fields = registry.get('fields')?._familyDiag;
      const wrecks = registry.get('aftermathWrecks');
      peak('spawnUnits', registry.get('core')?._spawnLedger?.spawnUnitsThisTick);
      peak('bodyMints', native?.bodyMintsThisTick);
      peak('bodyRemovals', native?.bodyRemovalsThisTick);
      peak('publishedBodies', native?.publishBodiesThisTick);
      peak('familyBolts', fields?.familyBoltsScanned);
      peak('familyMines', fields?.familyMinesScanned);
      peak('combatEnsures', combat?.ensuredThisTick);
      peak('combatRescan', combat?.rescanTouchedThisTick);
      peak('combatRoster', combat?.rescanRosterThisTick);
      peak('actionStarts', combat?.actionStartsThisTick);
      if (wrecks?._chipImpactCount != null) {
        peak('cosmeticReceipts', wrecks._chipImpactTick === host.state.tick ? wrecks._chipImpactCount : 0);
      }
    },
  };
}

// The query fallback counter misses direct loops. In a diagnostic run only,
// count passes starting at either end of the live array, including for..of.
// Count consecutive reads, not length checks or a lone list[0] lookup.
function traceList(state) {
  const list = state.entityList;
  const sites = new Map();
  let previous, walks = 0, sample = false;
  const view = new Proxy(list, {
    get(target, key, receiver) {
      if (key === '0' || key === '1' || key === String(target.length - 1) || key === String(target.length - 2)) {
        const index = Number(key);
        if ((index === 1 && previous === 0) || (index === target.length - 2 && previous === target.length - 1)) {
          walks++;
          if (sample) {
            const site = new Error().stack.split('\n').slice(2, 6).map(s => s.trim()).join(' ← ');
            sites.set(site, (sites.get(site) || 0) + 1);
          }
        }
        previous = index;
      } else if (key !== 'length') previous = undefined;
      return Reflect.get(target, key, receiver);
    },
  });
  // Bind before warmup: replacing the list after warmup invalidates the
  // activity owner's roster and would inflate the first measured tick.
  state.entityList = view;
  return {
    start() { walks = 0; previous = undefined; sample = true; },
    afterStep() { sample = false; previous = undefined; },
    finish(out) {
      if (state.entityList !== view) throw new Error('Entity roster replaced while tracing list walks');
      const dest = out.budgetRows ?? out;
      dest.rawEntityListWalksPerTick = r3(walks / out.ticks);
      dest.firstTickWalkSites = [...sites].sort((a, b) => b[1] - a[1]).slice(0, 10);
    },
    dispose() { if (state.entityList === view) state.entityList = list; },
  };
}

export async function collect({ argv, scene, host, profiler, profile, state }) {
  const trace = argv.walks === true ? traceList(state) : null;
  if (argv.budget !== true && !profile) return trace;
  const bursts = burstSampler(host);
  if (argv.budget !== true) {
    return {
      start: trace?.start, dispose: trace?.dispose,
      afterStep() { bursts.afterStep(); trace?.afterStep(); },
      finish(out) { out.maxPerTick = bursts.peaks; trace?.finish(out); },
    };
  }
  const { AICoreBrain } = await import('../../../src/ai/core/brain.js');
  const { EnemyMindRuntime } = await import('../../../src/ai/enemyMind/runtime.js');
  const entityQueryModule = await import('../../../src/core/entityQuery.js');
  const walkCount = () => (typeof entityQueryModule.entityListWalkCount === 'function' ? entityQueryModule.entityListWalkCount() : null);

  // Thinks come from the AI owners' stats; hits ride the bus. Allocation windows start from a
  // full collection, and negative windows (which saw another collection) are dropped.
  const budget = { thinks: 0, hits: 0, windows: [], h0: 0, measuring: false, walks0: 0 };
  const packPlan = AICoreBrain.prototype.planFighters; // the game calls this; step() is only a wrapper round it
  const mindStep = EnemyMindRuntime.prototype.step;
  AICoreBrain.prototype.planFighters = function budgetPackPlan(...a) {
    const r = packPlan.apply(this, a);
    if (budget.measuring && this.lastStats) budget.thinks += this.lastStats.thinks | 0;
    return r;
  };
  EnemyMindRuntime.prototype.step = function budgetMindStep(args, ...rest) {
    const before = args && args.memory ? args.memory.stats : null;
    const r = mindStep.call(this, args, ...rest);
    const after = args && args.memory ? args.memory.stats : null;
    if (budget.measuring && after && after !== before) budget.thinks += after.thinks | 0;
    return r;
  };
  const offHit = host.bus.on('projectile:hit', () => { if (budget.measuring) budget.hits++; });

  return {
    start() {
      trace?.start();
      budget.measuring = true;
      budget.thinks = 0;
      budget.hits = 0;
      budget.walks0 = walkCount();
    },
    beforeStep(at) {
      if (at % 60 === 0 && typeof globalThis.gc === 'function') {
        globalThis.gc();
        budget.h0 = process.memoryUsage().heapUsed;
      }
    },
    afterStep(at) {
      trace?.afterStep();
      bursts.afterStep();
      if (at % 60 === 59 && budget.h0 > 0) {
        const d = process.memoryUsage().heapUsed - budget.h0;
        if (d > 0) budget.windows.push(d / 60);
        budget.h0 = 0;
      }
    },
    finish(out) {
      const snap = profiler.snapshot();
      const ticks = Math.max(1, snap.ticksMeasured);
      let stepped = 0;
      for (const sys of snap.systems) if (!sys.nested) stepped += sys.calls;
      const w = budget.windows.slice().sort((a, b) => a - b);
      const walks = walkCount();
      budget.measuring = false;
      out.budgetRows = {
        scene, ticks,
        maxPerTick: bursts.peaks,
        allocBytesPerTick: w.length ? Math.round(w[w.length >> 1]) : null,
        entityWalksPerTick: walks == null || budget.walks0 == null ? null : r3((walks - budget.walks0) / ticks),
        systemsPerTick: r3(stepped / ticks),
        aiThinksPerTick: r3(budget.thinks / ticks),
        projectileHitsPerTick: r3(budget.hits / ticks),
        allocWindows: w.length,
      };
      trace?.finish(out);
    },
    dispose() {
      trace?.dispose();
      AICoreBrain.prototype.planFighters = packPlan;
      EnemyMindRuntime.prototype.step = mindStep;
      offHit();
    },
  };
}

export function format(res, { section }) {
  if (section === 'summary' && res.rawEntityListWalksPerTick != null) {
    return { lines: ['List walks/tick ' + res.rawEntityListWalksPerTick, ...res.firstTickWalkSites.map(([s, n]) => n + ' × ' + s)] };
  }
  if (section === 'summary' && res.budgetRows) {
    return { lines: ['BUDGET_ROWS ' + JSON.stringify(res.budgetRows)] };
  }
  if (section === 'summary' && res.maxPerTick) {
    return { lines: ['MAX_PER_TICK ' + JSON.stringify(res.maxPerTick)] };
  }
}

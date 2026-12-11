export const id = 'budget';

const r3 = (v) => Math.round(v * 1000) / 1000;

export async function collect({ argv, scene, host, profiler }) {
  if (argv.budget !== true) return null;
  const { AICoreBrain } = await import('../../../src/ai/core/brain.js');
  const { EnemyMindRuntime } = await import('../../../src/ai/enemyMind/runtime.js');
  const entityQueryModule = await import('../../../src/core/entityQuery.js');
  const walkCount = () => (typeof entityQueryModule.entityListWalkCount === 'function' ? entityQueryModule.entityListWalkCount() : null);

  // Thinks come from the AI owners' stats; hits ride the bus. Allocation windows start from a
  // full collection, and negative windows (which saw another collection) are dropped.
  const budget = { thinks: 0, hits: 0, windows: [], h0: 0, measuring: false, walks0: 0 };
  const packStep = AICoreBrain.prototype.step;
  const mindStep = EnemyMindRuntime.prototype.step;
  AICoreBrain.prototype.step = function budgetPackStep(...a) {
    const r = packStep.apply(this, a);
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
        allocBytesPerTick: w.length ? Math.round(w[w.length >> 1]) : null,
        entityWalksPerTick: walks == null || budget.walks0 == null ? null : r3((walks - budget.walks0) / ticks),
        systemsPerTick: r3(stepped / ticks),
        aiThinksPerTick: r3(budget.thinks / ticks),
        projectileHitsPerTick: r3(budget.hits / ticks),
        allocWindows: w.length,
      };
    },
    dispose() {
      AICoreBrain.prototype.step = packStep;
      EnemyMindRuntime.prototype.step = mindStep;
      offHit();
    },
  };
}

export function format(res, { section }) {
  if (section === 'summary' && res.budgetRows) {
    return { lines: ['BUDGET_ROWS ' + JSON.stringify(res.budgetRows)] };
  }
}

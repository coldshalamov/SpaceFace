// Next birth numbers belong to one simulation. Keep the module cursor in decimal
// even in memory so plain snapshots never encounter a BigInt or round a large id.
const FIRST = Object.freeze({ claim: 1, lineage: 1, module: '1', rock: 1 });

export function runIds(state) {
  return state.runIds ??= { ...FIRST };
}

// Capture is a read, including on a run where nothing has been born yet.
export function captureRunIds(state) {
  return { ...(state.runIds ?? FIRST) };
}

export function validRunIds(value) {
  const valid = n => Number.isSafeInteger(n) && n > 0 && n < Number.MAX_SAFE_INTEGER;
  return valid(value?.claim) && valid(value.lineage) && valid(value.rock)
    && typeof value.module === 'string' && /^[1-9]\d*$/.test(value.module);
}

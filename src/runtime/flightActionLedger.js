// Discrete input is resolved by the authority. Physics and publication can fail
// independently, so consumption is provisional until the authored step commits.
export function createFlightActionLedger(capacity = 128) {
  const pending = new Map();
  const consumed = [];
  const receipts = [];
  let issued = 0;
  let resolved = 0;
  let context = 0;

  function advance() {
    while (pending.get(resolved + 1)?.status) {
      const sequence = ++resolved;
      receipts.push(pending.get(sequence));
      pending.delete(sequence);
    }
  }

  return {
    issue({ action, pressed, source, capturedAt, targetId, targetGeneration }) {
      if (pending.size + receipts.length >= capacity || issued === Number.MAX_SAFE_INTEGER) return 0;
      const sequence = ++issued;
      pending.set(sequence, {
        sequence, context, action, pressed, source, capturedAt, targetId, targetGeneration,
        tick: null, status: null, reason: null,
      });
      return sequence;
    },
    take(sequence, tick) {
      const record = pending.get(sequence);
      if (!record || record.tick !== null || record.status) return;
      record.tick = tick;
      consumed.push(record);
    },
    reject(sequence, tick, reason) {
      const record = pending.get(sequence);
      if (!record || record.status) return;
      record.tick = tick;
      record.status = 'rejected';
      record.reason = reason;
      advance();
    },
    commit(tick) {
      if (consumed.length === 0) return resolved;
      for (const record of consumed) {
        if (record.status) continue;
        record.status = record.tick === tick ? 'applied' : 'rejected';
        if (record.status === 'rejected') record.reason = 'no-gameplay-commit';
      }
      consumed.length = 0;
      advance();
      return resolved;
    },
    reset(nextContext, tick, reason) {
      if (nextContext < context) return;
      for (const record of pending.values()) {
        if (record.status) continue;
        record.tick = tick;
        record.status = 'rejected';
        record.reason = reason;
      }
      consumed.length = 0;
      advance();
      context = nextContext;
    },
    pull() { return receipts.length ? receipts.splice(0) : null; },
    peek() { return receipts.length ? receipts.slice() : null; },
    acknowledge(sequence) {
      let count = 0;
      while (count < receipts.length && receipts[count].sequence <= sequence) count++;
      if (count) receipts.splice(0, count);
    },
    get resolved() { return resolved; },
    get context() { return context; },
  };
}

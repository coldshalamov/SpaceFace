// v32 saved bodies and receipts but no allocation cursors. A sale, loss or
// retired claim can leave the highest id only in another owner's reference.
// Recover the greatest observable floor once, on the detached legacy payload.
export function migrateV32ToV33(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  if (!Object.hasOwn(data, 'barkDirector')) data.barkDirector = null;
  if (Object.hasOwn(data, 'runIds')) return;
  const ids = { claim: 1, lineage: 1, module: '1', rock: 1 };
  let module = 1n;
  function above(key, value) {
    const n = Number(value);
    if (Number.isSafeInteger(n) && n >= ids[key]) ids[key] = n + 1;
  }
  function reference(text) {
    for (const match of text.matchAll(/\b(claim|mi)_(\d+)\b/g)) {
      if (match[1] === 'claim') above('claim', match[2]);
      else {
        const n = BigInt(match[2]);
        if (n >= module) module = n + 1n;
      }
    }
  }
  const pending = [data];
  while (pending.length) {
    const row = pending.pop();
    if (row.fieldRockOrigin) above('rock', row.fieldRockOrigin.life);
    for (const key of Object.keys(row)) {
      const value = row[key];
      if (key === 'lineageId' || key === 'rootAttackId') above('lineage', value);
      if (key === 'fieldRockLife') above('rock', value);
      if (key.includes('_')) reference(key);
      if (typeof value === 'string' && value.includes('_')) reference(value);
      if (value && typeof value === 'object') pending.push(value);
    }
  }
  ids.module = String(module);
  data.runIds = ids;
}

// One depletion ledger. world.discovery kept a second copy of every belt's depletion that only
// updated in the sector the pilot was in, so where both exist the ledger is the newer one.
export function migrateV42ToV43(data) {
  const isBag = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
  const discovery = data?.world?.discovery;
  if (!isBag(discovery)) return;
  for (const [sectorId, record] of Object.entries(discovery)) {
    if (!isBag(record) || !Object.hasOwn(record, 'fieldsDepleted')) continue;
    const copied = isBag(record.fieldsDepleted) ? record.fieldsDepleted : {};
    delete record.fieldsDepleted;
    for (const [fieldId, value] of Object.entries(copied)) {
      const depletion = Math.min(1, Number(value));
      if (!(depletion > 0)) continue;
      if (!isBag(data.fieldDepletion)) data.fieldDepletion = {};
      if (!isBag(data.fieldDepletion.fields)) data.fieldDepletion.fields = {};
      if (!isBag(data.fieldDepletion.fields[fieldId])) {
        data.fieldDepletion.fields[fieldId] = { fieldId, sectorId, depletion };
      }
    }
  }
}

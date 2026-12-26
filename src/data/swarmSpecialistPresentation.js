// Bounded presentation projection. Powers remain in the worker; the renderer receives only
// changing tells. Comparing cached scalars avoids serializing a steady tell every tick.
const FIELDS = Object.freeze([
  'kind', 'phase', 'phaseStartedAt', 'phaseEndsAt',
  'targetId', 'targetX', 'targetZ', 'wardCandidateId', 'linkEnergy', 'linkMaxEnergy', 'linkHp', 'linkMaxHp',
  'linkRange', 'linkReadyAt', 'salvoCursor', 'salvoStartedAt', 'nextSalvoTick', 'salvoNextReleaseTick',
  'anchorActive', 'anchorRadius', 'anchorStrength', 'windupSourceX', 'windupSourceZ',
  'interrupted', 'interruptedAt',
]);
const KINDS = new Set(['warden', 'jackal', 'anchor']);
const PHASES = new Set(['idle', 'windup', 'active', 'recovery']);
const cache = new WeakMap();
const scalar = (value) => typeof value === 'boolean' ? value
  : typeof value === 'string' ? value.slice(0, 96) : Number.isFinite(value) ? value : null;

export function swarmSpecialistPresentationFrame(view) {
  if (!view || !KINDS.has(view.kind) || !PHASES.has(view.phase)) return null;
  let record = cache.get(view);
  let changed = !record;
  if (!record) { record = { values: [], frame: null }; cache.set(view, record); }
  let i = 0;
  for (let k = 0; k < FIELDS.length; k++) {
    const value = scalar(view[FIELDS[k]]);
    if (record.values[i] !== value) changed = true;
    record.values[i++] = value;
  }
  for (let point = 0; point < 3; point++) {
    const salvo = view.salvoPoints?.[point];
    const x = Number.isFinite(salvo?.x) ? salvo.x : null;
    const z = Number.isFinite(salvo?.z) ? salvo.z : null;
    if (record.values[i] !== x) changed = true;
    record.values[i++] = x;
    if (record.values[i] !== z) changed = true;
    record.values[i++] = z;
  }
  if (!changed) return record.frame;
  const projected = {};
  for (let k = 0; k < FIELDS.length; k++) {
    if (record.values[k] !== null) projected[FIELDS[k]] = record.values[k];
  }
  let salvoFinite = view.kind === 'jackal';
  for (let k = FIELDS.length; salvoFinite && k < record.values.length; k++) {
    if (!Number.isFinite(record.values[k])) salvoFinite = false;
  }
  if (salvoFinite) {
    projected.salvoPoints = [0, 1, 2].map((p) => ({
      x: record.values[FIELDS.length + p * 2], z: record.values[FIELDS.length + p * 2 + 1],
    }));
  }
  record.frame = JSON.stringify(projected);
  return record.frame;
}

export function foldSwarmSpecialistPresentation(row, fields) {
  if (!Object.hasOwn(fields, 'swarmSpecialistFrame')) return;
  row.data ||= {};
  const frame = fields.swarmSpecialistFrame;
  if (frame === null) { delete row.data.swarmSpecialist; return; }
  if (typeof frame !== 'string' || frame.length > 2048) return;
  let view;
  try { view = JSON.parse(frame); } catch { return; }
  if (!view || !KINDS.has(view.kind) || !PHASES.has(view.phase)) return;
  // Replace the snapshot, including removal of stale targets and mine forecasts.
  row.data.swarmSpecialist = view;
}

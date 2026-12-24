// Deterministic multi-target selection (PQ-133 §9.3).
// Query is the caller's job. This module only filters, scores, and sorts.

function distSq(a, b) {
  const dx = (a && a.x || 0) - (b && b.x || 0);
  const dz = (a && a.z || 0) - (b && b.z || 0);
  return dx * dx + dz * dz;
}

function compareRank(score, distance, id, other) {
  if (score !== other.score) return other.score - score;
  if (distance !== other.distance) return distance - other.distance;
  const a = String(id), b = String(other.candidate.id);
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Select up to `count` candidates with a stable order:
 * 1. drop invalid / visited / status-mismatched
 * 2. authored score descending
 * 3. distance-squared ascending
 * 4. stable entity id
 *
 * Never uses insertion order or ambient randomness.
 */
export function selectTargets(candidates, options = {}) {
  const count = Number.isInteger(options.count) && options.count > 0 ? options.count : 1;
  const visited = options.visited;
  const requireStatus = options.requireStatus || null;
  const sourcePos = options.sourcePos || { x: 0, z: 0 };
  const list = Array.isArray(candidates) ? candidates : [];
  // A hop or a bank needs only the winner. Keep one rank instead of sorting the field.
  const scored = count > 1 ? [] : null;
  let best = null;

  for (let i = 0; i < list.length; i++) {
    const candidate = list[i];
    if (!candidate || candidate.id == null) continue;
    if (candidate.valid === false) continue;
    if (visited && typeof visited.has === 'function' && visited.has(candidate.id)) continue;
    if (candidate.id === options.excludeId) continue;
    if (requireStatus) {
      const statuses = candidate.statuses;
      const has = Array.isArray(statuses)
        ? statuses.includes(requireStatus)
        : !!(statuses && statuses[requireStatus]);
      if (!has) continue;
    }
    const distance = distSq(candidate.pos, sourcePos);
    if (options.chainRangeSq != null && (!(distance > 0) || distance > options.chainRangeSq)) continue;
    const score = Number.isFinite(candidate.score) ? candidate.score : 0;
    if (scored) scored.push({ candidate, score, distance });
    else if (!best) best = { candidate, score, distance };
    else if (compareRank(score, distance, candidate.id, best) < 0) {
      best.candidate = candidate;
      best.score = score;
      best.distance = distance;
    }
  }

  if (!scored) return best ? [best.candidate] : [];
  scored.sort((a, b) => compareRank(a.score, a.distance, a.candidate.id, b));
  const selected = [];
  for (let i = 0; i < scored.length && selected.length < count; i++) {
    selected.push(scored[i].candidate);
  }
  return selected;
}

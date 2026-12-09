// chartObjectiveLine.js — the straight dashed way to a tracked off-sector objective on the
// galaxy chart, when no course is plotted to it.
//
// Pure: the caller hands in the live goal (galaxyMap's `activeMapGoal`), the plotted route
// (read-only — never assigned here), the layer switches as they stand, and the screen points
// the galaxy draw already projected. Returns the polyline points, or null when some other
// line already shows the way:
//   - no tracked goal, or the goal is in this sector (the system/local draws already beam
//     ship→waypoint there);
//   - a plotted `nav.route` already reaches the goal AND the route layer is on (that is
//     when the Hand beam actually draws it; with the route layer off the beam is hidden,
//     so this line is the only way shown and must not defer to it);
//   - the player is laying a line right now (the Hand beam previews that course);
//   - the route/mission layers are both off (the same gate as the goal ring itself).
// The line is straight ship→goal-sector: it shows the way even when no charted path to the
// goal exists yet, which is exactly when a plotted preview would have nothing to draw.

function finitePoint(p) {
  if (!p || !Number.isFinite(Number(p.x)) || !Number.isFinite(Number(p.y))) return null;
  return { x: Number(p.x), y: Number(p.y) };
}

function pointAt(pointForSector, sectorId) {
  if (!pointForSector || !sectorId) return null;
  if (typeof pointForSector.get === 'function') return finitePoint(pointForSector.get(sectorId));
  if (typeof pointForSector === 'function') return finitePoint(pointForSector(sectorId));
  return null;
}

/**
 * @param {object} input
 * @param {object|null} input.goal  live goal record from `activeMapGoal` ({sectorId, ...})
 * @param {string} input.currentSectorId  the sector the ship is standing in
 * @param {object|null} [input.route]  plotted `nav.route` ({legs:[{from,to}]}) or null
 * @param {boolean} [input.routeLayer]  chart route layer on
 * @param {boolean} [input.missionLayer]  chart mission layer on
 * @param {boolean} [input.layingLine]  a course line is being laid (Hand preview showing)
 * @param {{x:number,y:number}|null} [input.shipPoint]  ship's screen point (falls back to
 *   its home sector's token point)
 * @param {Map|Function} [input.pointForSector]  sector id → screen point (Map or function)
 * @returns {Array<{x:number,y:number}>|null} two points, ship first, or null for no line
 */
export function chartObjectiveLinePoints(input = {}) {
  const {
    goal,
    currentSectorId: here,
    route = null,
    routeLayer = false,
    missionLayer = false,
    layingLine = false,
    shipPoint = null,
    pointForSector = null,
  } = input || {};
  if (!goal || !goal.sectorId) return null;
  if (!(routeLayer || missionLayer)) return null;
  if (layingLine) return null;
  if (!here || goal.sectorId === here) return null;
  const legs = route && Array.isArray(route.legs) ? route.legs : [];
  const routeDest = legs.length ? legs[legs.length - 1].to : null;
  if (routeLayer && routeDest && routeDest === goal.sectorId) return null;
  const ship = finitePoint(shipPoint) || pointAt(pointForSector, here);
  const dest = pointAt(pointForSector, goal.sectorId);
  if (!ship || !dest) return null;
  if (Math.hypot(dest.x - ship.x, dest.y - ship.y) < 1) return null;
  return [ship, dest];
}

import { COMMODITIES } from '../data/commodities.js';
import { ASTEROIDS } from '../data/mining.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { SECTORS } from '../data/sectors.js';
import { ROCK_GEOLOGY, generateDrillField, resolveBoreLayout, tileIndex } from '../systems/drillFieldModel.js';
import { authoredStarterSite, isMiningResourceFace, nearestMiningResourceFace, starterMiningRouteFocus } from './starterWorkday.js';

// Some ores never chip off a rock: they sit in its heart, and only drilling into it reaches them.
const DRILLED_ROCKS = ASTEROIDS.map((def) => ({ ...def,
  oreTable: Object.fromEntries((ROCK_GEOLOGY[def.id]?.prize.ores || []).map((id) => [id, 1])) }));

/** Which cells of a rock hold an ore, before anyone digs. Pure in its key, so each rock is built once. */
const heartCells = new Map();

/** Each heart draws its ores by lot, so a rock of the right kind may still lack this one, or be dug out. */
function heartHolds(rock, commodityId) {
  const { data } = rock;
  const seed = ((Number.isFinite(data.boreSeed) ? data.boreSeed : rock.id) >>> 0) || 1;
  const layout = resolveBoreLayout(data);
  const key = `${seed}:${layout}:${commodityId}`;
  let cells = heartCells.get(key);
  if (!cells) {
    cells = generateDrillField(seed, layout).flatMap((column, col) => column
      .flatMap((tile, row) => (tile?.type === 'vein' && tile.ore === commodityId ? [tileIndex(col, row)] : [])));
    heartCells.set(key, cells);
  }
  return cells.some((cell) => !data.drillCleared?.includes(cell));
}

/**
 * Where to cut the ore a job asks for: one rock that holds it, kept until it is spent, so the
 * marker stands still while the player flies. A guide marked `spentId` is on a rock breaking up
 * this tick, which must not be picked again.
 */
export function miningGuideFocus(host, m) {
  const { state } = host;
  const starter = starterMiningRouteFocus(m, state, sectorLocalToGlobalForSector, ASTEROIDS);
  if (starter) return starter;
  const survey = m.params?.originSurveySample;
  const commodityId = survey ? m.params.sampleCmdtyId : m.params?.cmdtyId;
  // An untyped quota can still point at a nearby rock. Don't infer a
  // particular ore or promise a drill site without a commodity to match.
  if (!commodityId) {
    const rock = host._nearestAsteroid();
    host._miningGuide = null;
    return { label: 'Ore', pos: rock ? { x: rock.pos.x, z: rock.pos.z } : null };
  }
  const sectorId = state.world?.currentSectorId || m.destSectorId;
  const ore = COMMODITIES.find((row) => row.id === commodityId)?.name || 'ore';
  const drilled = !ASTEROIDS.some((def) => def.oreTable?.[commodityId] > 0);
  const rocks = drilled ? DRILLED_ROCKS : ASTEROIDS;
  const holdsOre = (rock) => !drilled || heartHolds(rock, commodityId);
  // Ordinary quotas count the ore wherever it is cut. These two count it only in their own sector.
  const homeOnly = !!authoredStarterSite(m) || !!survey;
  if (sectorId === m.destSectorId || !homeOnly) {
    const held = host._miningGuide;
    const kept = held?.missionId === m.id && held.spentId == null
      ? state.entities.get(held.rockId) || state.world?.asteroidField?.byId?.get(held.rockId) : null;
    const face = kept && isMiningResourceFace(state, kept, sectorId, commodityId, rocks) && holdsOre(kept) ? kept
      : nearestMiningResourceFace(state, { sectorId, commodityId,
        center: state.entities.get(state.playerId)?.pos }, rocks, (rock) => rock.id !== held?.spentId && holdsOre(rock)).face;
    host._miningGuide = face ? { missionId: m.id, rockId: face.id } : null;
    if (face) {
      return { label: ore, sectorId, sectorName: sectorName(sectorId),
        pos: { x: face.pos.x, z: face.pos.z },
        reason: survey && !m.params.surveyComplete ? `Scan this field for ${ore}`
          : drilled ? `Drill into this rock for ${ore}` : `Cut ${ore} here` };
    }
  }
  const dest = SECTORS.find((row) => row.id === m.destSectorId);
  if (sectorId !== m.destSectorId) return { label: ore, reason: `Fly to ${dest?.name || 'the job'} to cut ${ore}` };
  const holds = (row) => rocks.find((def) => def.id === row.type)?.oreTable?.[commodityId] > 0;
  const field = dest?.fields?.find((row) => holds(row) || row.boulders?.some(holds));
  return { label: ore, reason: `Look for ${ore} in this field`,
    pos: field ? sectorLocalToGlobalForSector(field.center, dest.id) : null };
}

function sectorName(sectorId) {
  return SECTORS.find((row) => row.id === sectorId)?.name || null;
}

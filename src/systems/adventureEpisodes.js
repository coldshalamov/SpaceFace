// Adventure episode runner (fh2-content-first-hour-episode-frame): one composed fight at one
// world place, entered by flying into its ring (R16). This module consumes the frozen rows in
// src/data/adventureEpisodes.js: the cast is built by the existing composeEncounter(recipe)
// and materialized through the live spawn seam (helpers.spawnEntity + helpers.spawnBudget +
// makeEnemySpawnSpec), the same lane aiEncounter/gateControlDirector use for their squads.
//
// Rules (brief): nothing spawns while the player is outside `ring.radiusWu` of the site
// centre; crossing in spawns the cast once, staged at the far rim of the ring, never in the
// player's face; leaving the ring mid-fight does not despawn the cast; a row with `requires`
// arms only when every listed id is already cleared in this save; when the last tracked hull
// is down the episode clears exactly once — `episodes[id] = { clearedAt: simTime }` is written
// through the first-hour mission-save normalize path (applyFirstHourDefaults('mission_save'),
// the healer normalizeFirstHourMissionRows in missions.js wraps) and `episode:cleared { id }`
// is emitted. The ring never re-arms for a cleared episode in that save. The rank-1 reward
// item is granted by god-build-bridge on `episode:cleared`; this runner emits the event only.
//
// Pure simulation: no Three.js, no DOM, no Math.random, no wall clock — placement is a
// deterministic function of the player/site geometry, timing reads state.simTime. Called from
// the adventureArenaSites tick (the same slot environmentalMachinery already drives), ahead
// of that module's 520 WU site-radius gate: an episode ring (900 WU) is wider than a site's
// activation radius, and a fight in progress must keep tracking after the player flies out
// of the ring, so neither check may hide behind the site gate.

import { ADVENTURE_EPISODES, episodeForSite } from '../data/adventureEpisodes.js';
import { ADVENTURE_ARENA_SITES } from '../data/adventureArenaSites.js';
import { applyFirstHourDefaults } from '../data/firstHourProfileKeys.js';
import { composeEncounter } from './encounterComposer.js';
import { makeEnemySpawnSpec } from './enemySpawnSpec.js';

const SITE_BY_ID = new Map(ADVENTURE_ARENA_SITES.map((site) => [site.siteId, site]));
const FAR_RIM_FRACTION = 0.8;
const RIM_ARC_STEP_RAD = 0.18;
const APPROACH_SPEED_WU_S = 90;
// The shielded champion's bubble, mirroring swarmElites._applyAffixStamp (SWARM_AFFIX_BUBBLE).
const SHIELDED_BUBBLE = 70;

// The live-cast bag is created lazily, only when a cast actually spawns: an ordinary flight
// that never crosses a ring leaves no trace in state at all (and no replay hash to move).
function episodesWorldBag(state, create = false) {
  const world = (state.world = state.world && typeof state.world === 'object' ? state.world : {});
  const bag = world.adventureEpisodes;
  if (bag && typeof bag === 'object' && bag.active && typeof bag.active === 'object') return bag;
  if (!create) return null;
  const fresh = { active: {} };
  world.adventureEpisodes = fresh;
  return fresh;
}

function clearedEntry(state, episodeId) {
  const episodes = state && state.missions && state.missions.episodes;
  const entry = episodes && typeof episodes === 'object' ? episodes[episodeId] : null;
  return entry && typeof entry === 'object' && entry.clearedAt != null ? entry : null;
}

/** True when every episode id this row requires is already cleared in this save. */
export function episodeRequiresMet(state, row) {
  if (!row || !Array.isArray(row.requires)) return false;
  return row.requires.every((id) => clearedEntry(state, id) !== null);
}

function hullDown(state, entityId) {
  const entities = state.entities;
  if (!entities || typeof entities.get !== 'function') return true;
  const entity = entities.get(entityId);
  if (!entity) return true;
  if (entity.alive === false) return true;
  if (Number.isFinite(entity.hull) && Number.isFinite(entity.hullMax) && entity.hullMax > 0 && entity.hull <= 0) return true;
  return false;
}

// Far-rim staging: hulls arc around the rim point on the far side of the site centre from the
// player, so crossing in never puts the cast in the player's face. Deterministic in the
// player/site geometry alone.
function rimSpot(center, playerPos, radiusWu, index, count) {
  let dx = center.x - playerPos.x;
  let dz = center.z - playerPos.z;
  const len = Math.hypot(dx, dz);
  if (len < 1) { dx = 1; dz = 0; } else { dx /= len; dz /= len; }
  const bearing = Math.atan2(dz, dx) + (index - (count - 1) / 2) * RIM_ARC_STEP_RAD;
  const dist = radiusWu * FAR_RIM_FRACTION;
  return { x: center.x + Math.cos(bearing) * dist, z: center.z + Math.sin(bearing) * dist };
}

function stampChampion(entity, row) {
  const champion = row.champion;
  if (!champion || !entity) return;
  entity.data = entity.data || {};
  entity.data.episodeChampion = true;
  entity.data.episodeChampionName = champion.name || null;
  if (champion.name) entity.data.name = champion.name;
  if (champion.affixId) {
    entity.data.swarmAffix = champion.affixId;
    entity.data.swarmAffixChecked = true;
    if (champion.affixId === 'shielded') {
      const bubble = Math.max(Number.isFinite(entity.shieldMax) ? entity.shieldMax : 0, SHIELDED_BUBBLE);
      entity.shieldMax = bubble;
      entity.shield = bubble;
    }
  }
}

function spawnCast(state, bus, helpers, row, site) {
  const spawnEntity = helpers && helpers.spawnEntity;
  if (typeof spawnEntity !== 'function') return null;
  const player = state.entities.get(state.playerId);
  const plan = composeEncounter(row.recipe);
  const hulls = [];
  for (const pkg of plan.packages) {
    for (let i = 0; i < pkg.count; i++) hulls.push({ enemyId: pkg.enemyId, champion: false });
  }
  if (row.champion && row.champion.enemyId) hulls.push({ enemyId: row.champion.enemyId, champion: true });
  if (!hulls.length) return null;

  const budget = helpers && helpers.spawnBudget;
  const requester = `episode:${row.id}`;
  const budgeted = !!(budget && typeof budget.request === 'function');
  const granted = budgeted ? Math.max(0, budget.request(hulls.length, requester) | 0) : hulls.length;
  if (granted < hulls.length) {
    // A partial cast would clear dishonestly. Hand the reservation back and retry next tick
    // while the player stands in the ring.
    if (budgeted && granted > 0 && typeof budget.releaseSome === 'function') budget.releaseSome(requester, granted);
    return null;
  }

  const entityIds = [];
  for (let i = 0; i < hulls.length; i++) {
    const hull = hulls[i];
    const pos = rimSpot(site.center, player.pos, row.ring.radiusWu, i, hulls.length);
    let entity = null;
    try {
      const spec = makeEnemySpawnSpec(hull.enemyId, undefined, pos, {
        startedTick: Number.isInteger(state.tick) ? state.tick : 0,
      });
      spec.data = spec.data || {};
      spec.data.episodeId = row.id;
      spec.data.episodeSpawn = true;
      const tx = player.pos.x - pos.x;
      const tz = player.pos.z - pos.z;
      const tlen = Math.hypot(tx, tz) || 1;
      spec.vel = { x: (tx / tlen) * APPROACH_SPEED_WU_S, z: (tz / tlen) * APPROACH_SPEED_WU_S };
      spec.rot = Math.atan2(tz, tx);
      entity = spawnEntity(spec);
    } catch (_) {
      entity = null;
    }
    if (!entity || entity.id == null) {
      if (budgeted && typeof budget.releaseSome === 'function') budget.releaseSome(requester, 1);
      continue;
    }
    if (budgeted && typeof budget.bindEntity === 'function') budget.bindEntity(entity.id, requester);
    entity.data = entity.data || {};
    entity.data.episodeId = row.id;
    entity.data.episodeSpawn = true;
    if (hull.champion) stampChampion(entity, row);
    entityIds.push(entity.id);
  }
  if (!entityIds.length) return null;
  if (bus && typeof bus.emit === 'function') {
    bus.emit('episode:spawned', { id: row.id, siteId: row.siteId, entityIds: entityIds.slice() });
  }
  return { entityIds, spawnedAt: Number(state.simTime) || 0, sectorId: row.sectorId };
}

function clearEpisode(state, bus, row) {
  const clearedAt = Number(state.simTime) || 0;
  const bag = applyFirstHourDefaults('mission_save', state.missions);
  bag.episodes = { ...(bag.episodes || {}), [row.id]: { clearedAt } };
  state.missions = bag;
  if (bus && typeof bus.emit === 'function') bus.emit('episode:cleared', { id: row.id, clearedAt });
}

/**
 * Fixed-step entry, called from updateAdventureArenaSites on the environmentalMachinery tick.
 * Adventure flight only; silent in Swarm runs, silent in other sectors, silent beyond the
 * ring until the player crosses in. `rows` is the seam tests use; live play uses the shipped
 * table through episodeForSite's default.
 */
export function updateAdventureEpisodes(state, bus, dt, helpers, rows = ADVENTURE_EPISODES) {
  if (!state || state.mode !== 'flight') return;
  const run = state.run;
  if (run && run.kind === 'survival') return;
  if (!state.entities || typeof state.entities.get !== 'function') return;
  const player = state.entities.get(state.playerId);
  if (!player || !player.pos || !Number.isFinite(player.pos.x) || !Number.isFinite(player.pos.z)) return;
  const sectorId = state.world && state.world.currentSectorId;
  if (!sectorId || !Array.isArray(rows)) return;
  const docked = !!(state.ui && (state.ui.docked === true || state.ui.dockedStationId != null));
  const bag = episodesWorldBag(state);

  for (const row of rows) {
    if (!row || row.sectorId !== sectorId) continue;
    const site = SITE_BY_ID.get(row.siteId);
    if (!site || episodeForSite(row.siteId, rows) !== row) continue;

    const live = bag ? bag.active[row.id] : undefined;
    if (live) {
      if (live.sectorId !== sectorId) {
        // The cast was left behind in another sector's despawn; it does not count as killed.
        // Forget it quietly — crossing back in re-arms the fight whole.
        delete bag.active[row.id];
        continue;
      }
      if (live.entityIds.length && live.entityIds.every((id) => hullDown(state, id))) {
        delete bag.active[row.id];
        if (!clearedEntry(state, row.id)) clearEpisode(state, bus, row);
      }
      continue;
    }

    if (docked) continue;
    if (clearedEntry(state, row.id)) continue;
    if (!episodeRequiresMet(state, row)) continue;
    const dx = player.pos.x - site.center.x;
    const dz = player.pos.z - site.center.z;
    if (dx * dx + dz * dz > row.ring.radiusWu * row.ring.radiusWu) continue;
    const spawned = spawnCast(state, bus, helpers, row, site);
    if (spawned) episodesWorldBag(state, true).active[row.id] = spawned;
  }
}

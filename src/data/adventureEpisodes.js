// Adventure episodes: one composed fight at one world place, entered by flying into its ring
// (advisor call 2 / R16). This file owns only the record shape and the shipped table. The
// runner (fh2-content-first-hour-episode-frame, src/systems/adventureEpisodes.js) consumes a
// row through `episodeForSite` and builds its cast with `composeEncounter(recipe)` later;
// nothing here calls the composer (the formation list and job lookup are imported from their
// owners so a typo fails validation instead of silently at spawn).
//
// Row shape, frozen:
//   { id, name, sectorId, siteId, ring: { radiusWu }, recipe, champion, kilnLine,
//     rewardItemId, rewardCr, requires }
//   recipe   — a composeEncounter recipe: { id (= row.id), groups: [{ cast: [{ enemyId,
//              count }], formation?, entrance? }] }. Validated here, built by the runner.
//   champion — { affixId, ...extra hull fields } | null.
//   requires — episode ids that must already be cleared to arm this one.
//
// The table ships its first two rows here (episode_yard_raid, fh2-content-first-hour-yard-raid-round;
// episode_sluice_run, fh2-content-first-hour-sluice-run-episode). Freeze every nested part of a
// row you add (row, ring, recipe and its groups/cast, champion, requires) — the deep freeze below
// owns that.
// Clearing an episode is save progress, not table state: `mission_save.episodes` starts as {}
// (registered in src/data/firstHourProfileKeys.js) and gains `{ clearedAt: simTime }` per id.

import { enemyJobFor } from './enemyJobs.js';
import { ENCOUNTER_FORMATIONS } from '../systems/encounterComposer.js';

function deepFreeze(value) {
  if (!value || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

// Episode one (fh2-content-first-hour-yard-raid-round): a raiders' scrap yard in Vesta Forge,
// reached after the hull's first starter ticket is settled. Site `zone_vesta_forge` ("The Forge",
// centre -480, 720 — src/data/adventureArenaSites.js, standing phase `loose_plate`). Cast through
// composeEncounter: four rushers (the Wasp-class rusher, formation `river`), one strafing raider,
// and the champion — one wall-job hull (bruiser_brawler) carrying the `shielded` affix from
// swarmThreats.js, nameplate "Yard Foreman". Six hulls in all. Pay 1,400 cr, above the Hitch
// chain's 840 top step (a fight outranks a haul). The reward is a rank of the shared +1 Shot primitive.
export const ADVENTURE_EPISODES = deepFreeze([
  {
    id: 'episode_yard_raid',
    name: 'The Forge yard raid',
    sectorId: 'sector_vesta_forge',
    siteId: 'zone_vesta_forge',
    ring: { radiusWu: 900 },
    recipe: {
      id: 'episode_yard_raid',
      groups: [
        { cast: [{ enemyId: 'wasp_swarmer', count: 4 }], formation: 'river' },
        { cast: [{ enemyId: 'corsair_raider', count: 1 }], formation: 'arc' },
      ],
    },
    champion: { enemyId: 'bruiser_brawler', affixId: 'shielded', name: 'Yard Foreman' },
    kilnLine: 'Raiders in my scrap. Keep the plate, ruin the rest.',
    rewardItemId: 'mod_twin_mount',
    rewardCr: 1400,
    salvageCr: 600,
    requires: [],
  },
  // Episode two (fh2-content-first-hour-sluice-run-episode): a convoy of raiders working upstream
  // through the Cinder Sluice's current at Ceres, gated on the yard raid being cleared. Site
  // `world_site_ceres_cinder_sluice` (`CINDER_SLUICE_SITE_ID`, centre 1950, -1250 —
  // src/data/adventureArenaSites.js, law `current`, sector_ceres_belt); the ring uses the yard
  // raid's 900 WU radius, and the current itself is already live in that sector
  // (`_updateCinder` in environmentalMachinery) — this row arms nothing new. Cast through
  // composeEncounter: group A three burst darts (detonator_dart) in `line` formation ordered
  // upstream, group B two reach snipers (lancer_sniper) on the rim in `line`, and the champion —
  // one seize hull (tether_control_raider, the wrangler that grabs you with a line) carrying the
  // `rider` affix from swarmThreats.js ("rides the room current"), nameplate "Sluice Warden".
  // Six hulls in all. Pay 2,200 cr, above the yard raid's 1,400: the second fight outranks the
  // first. The reward is a rank of the shared Bounce primitive.
  {
    id: 'episode_sluice_run',
    name: 'The Cinder Sluice run',
    sectorId: 'sector_ceres_belt',
    siteId: 'world_site_ceres_cinder_sluice',
    ring: { radiusWu: 900 },
    recipe: {
      id: 'episode_sluice_run',
      groups: [
        { cast: [{ enemyId: 'detonator_dart', count: 3 }], formation: 'line' },
        { cast: [{ enemyId: 'lancer_sniper', count: 2 }], formation: 'line' },
      ],
    },
    champion: { enemyId: 'tether_control_raider', affixId: 'rider', name: 'Sluice Warden' },
    kilnLine: 'The river keeps the change. Make it keep them.',
    rewardItemId: 'mod_bank_shot',
    rewardCr: 2200,
    salvageCr: 750,
    requires: ['episode_yard_raid'],
  },
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Authoring check for one episode row. Returns problem strings, each naming the broken
 * field; an empty array means the row is valid. Pure: the row is never mutated.
 */
export function validateEpisode(row) {
  if (!isPlainObject(row)) return ['episode: a plain record is required'];
  const issues = [];
  const label = isNonEmptyString(row.id) ? row.id : 'episode';
  const fail = (field, problem) => issues.push(`${label}.${field}: ${problem}`);

  for (const field of ['id', 'name', 'sectorId', 'siteId']) {
    if (!isNonEmptyString(row[field])) fail(field, 'a non-empty string is required');
  }

  if (!isPlainObject(row.ring)) {
    fail('ring', 'a plain object with a positive radiusWu is required');
  } else if (!(Number.isFinite(row.ring.radiusWu) && row.ring.radiusWu > 0)) {
    fail('ring.radiusWu', 'a finite number above zero is required');
  }

  if (!isPlainObject(row.recipe)) {
    fail('recipe', 'a plain object with at least one group is required');
  } else {
    if (!isNonEmptyString(row.recipe.id)) {
      fail('recipe.id', 'a non-empty string equal to the episode id is required');
    } else if (row.recipe.id !== row.id) {
      fail('recipe.id', 'must equal the episode id so plan group ids name this episode');
    }
    if (!Array.isArray(row.recipe.groups) || row.recipe.groups.length === 0) {
      fail('recipe.groups', 'at least one group is required');
    } else {
    row.recipe.groups.forEach((group, gi) => {
      if (!isPlainObject(group)) {
        fail(`recipe.groups[${gi}]`, 'a plain object is required');
        return;
      }
      if (!Array.isArray(group.cast) || group.cast.length === 0) {
        fail(`recipe.groups[${gi}].cast`, 'at least one cast entry is required');
      } else {
        group.cast.forEach((entry, ci) => {
          if (!isPlainObject(entry) || !enemyJobFor(entry.enemyId)?.job) {
            fail(`recipe.groups[${gi}].cast[${ci}].enemyId`, 'a known enemy id with a combat job is required');
          }
          if (!isPlainObject(entry) || !(Number.isInteger(entry.count) && entry.count >= 1)) {
            fail(`recipe.groups[${gi}].cast[${ci}].count`, 'a positive integer is required');
          }
        });
      }
      if (group.formation !== undefined && !ENCOUNTER_FORMATIONS.includes(group.formation)) {
        fail(`recipe.groups[${gi}].formation`,
          `one of ${ENCOUNTER_FORMATIONS.join(', ')} is required when present`);
      }
      if (group.entrance !== undefined && !isPlainObject(group.entrance)) {
        fail(`recipe.groups[${gi}].entrance`, 'a plain object is required when present');
      }
    });
    }
  }

  if (row.champion !== null) {
    if (!isPlainObject(row.champion)) {
      fail('champion', 'null or a plain object with an affixId is required');
    } else if (!isNonEmptyString(row.champion.affixId)) {
      fail('champion.affixId', 'a non-empty string is required');
    }
  }

  if (typeof row.kilnLine !== 'string') fail('kilnLine', 'a string is required');
  if (!(row.rewardItemId === null || isNonEmptyString(row.rewardItemId))) {
    fail('rewardItemId', 'a non-empty string, or null for no item reward, is required');
  }
  if (row.salvageCr != null && !(Number.isInteger(row.salvageCr) && row.salvageCr > 0 && row.rewardItemId)) {
    fail('salvageCr', 'a positive amount in place of an item is required');
  }
  if (!(Number.isInteger(row.rewardCr) && row.rewardCr >= 0)) {
    fail('rewardCr', 'a non-negative integer is required');
  }

  if (!Array.isArray(row.requires)) {
    fail('requires', 'an array of episode ids is required');
  } else {
    if (row.requires.some((entry) => !isNonEmptyString(entry))) {
      fail('requires', 'every entry must be a non-empty episode id');
    }
    if (isNonEmptyString(row.id) && row.requires.includes(row.id)) {
      fail('requires', 'an episode cannot require itself');
    }
    if (new Set(row.requires).size !== row.requires.length) {
      fail('requires', 'episode ids must not repeat');
    }
  }

  return issues;
}

/**
 * The shipped episode at a world site, or undefined when the site holds none. The runner
 * calls this with one argument; `rows` is the seam tests and later tables use. First match
 * wins — two rows at one site are an authoring error the table tests must catch.
 */
export function episodeForSite(siteId, rows = ADVENTURE_EPISODES) {
  if (!isNonEmptyString(siteId) || !Array.isArray(rows)) return undefined;
  return rows.find((row) => isPlainObject(row) && row.siteId === siteId);
}

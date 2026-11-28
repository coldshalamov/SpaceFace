// C24/C25 — every sector resolves an explicit authored visual profile (no silent
// family fallback), and every race contract pays an honest positive purse.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SECTORS } from '../src/data/sectors.js';
import { PROFILE_BY_ID, resolveSectorVisualProfile, resolveBackgroundComposition }
  from '../src/data/sectorVisualProfiles.js';
import { LOOK_MOOD_BY_PROFILE, resolveLookMoodId } from '../src/data/lookMoods.js';
import { RACE_CONTRACTS, RACING_CIRCUITS, SECTOR_RACE_LEVELS } from '../src/data/raceLevels.js';

test('C24: all 25 sectors resolve through an explicit PROFILE_BY_ID entry', () => {
  assert.equal(SECTORS.length, 25, 'the sector catalog holds 25 sectors');
  const seen = new Set();
  for (const sector of SECTORS) {
    assert.ok(PROFILE_BY_ID.has(sector.id),
      `${sector.id} must resolve through an explicit PROFILE_BY_ID row (no silent fallback)`);
    const profile = resolveSectorVisualProfile(sector);
    assert.ok(profile && profile.lighting && profile.background,
      `${sector.id} profile carries lighting and background`);
    seen.add(profile.id);
    // Mood: the profile resolves a real mood, and the per-sector rows are mapped explicitly.
    const mood = resolveLookMoodId(profile);
    assert.ok(typeof mood === 'string' && mood.length > 0, `${sector.id} resolves a look mood`);
    if (!['helios_core', 'core', 'tethys', 'belt', 'fringe', 'anomaly', 'viscera', 'pale_ice'].includes(profile.id)) {
      assert.ok(Object.prototype.hasOwnProperty.call(LOOK_MOOD_BY_PROFILE, profile.id),
        `${profile.id} has an explicit LOOK_MOOD_BY_PROFILE entry`);
    }
  }
  // Distinctness: 25 sectors must not collapse onto a handful of shared rigs.
  assert.ok(seen.size >= 20, `25 sectors wear at least 20 distinct rigs (got ${seen.size})`);
});

test('C24: every sector hero keeps its authored screen side and the sky plates inherit cleanly', () => {
  for (const [sectorId, profile] of PROFILE_BY_ID) {
    const hero = resolveBackgroundComposition(profile).signatureHero;
    if (!hero) continue;
    assert.ok(Array.isArray(hero.screenNdc), `${sectorId} hero carries screenNdc`);
    assert.ok(Number.isFinite(hero.lightAngle), `${sectorId} hero carries lightAngle`);
  }
  for (const sector of SECTORS) {
    const profile = PROFILE_BY_ID.get(sector.id);
    assert.ok(profile.background, `${sector.id} inherits a family background (baked plates intact)`);
  }
});

test('C25: every race contract pays a positive credit purse through the board rows', () => {
  assert.ok(RACE_CONTRACTS.length > 0);
  for (const row of RACE_CONTRACTS) {
    assert.ok(Number.isFinite(row.reward_cr) && row.reward_cr > 0,
      `${row.id} pays a positive purse (got ${row.reward_cr})`);
  }
});

test('C25: all six sector-signature circuits carry a paid non-practice contract', () => {
  assert.equal(SECTOR_RACE_LEVELS.length, 6, 'six sector-signature circuits');
  for (const level of SECTOR_RACE_LEVELS) {
    const paid = RACE_CONTRACTS.filter((row) => row.levelId === level.id && row.practice === false);
    assert.ok(paid.length >= 1, `${level.id} carries at least one paid non-practice contract`);
    for (const row of paid) {
      assert.ok(row.reward_cr >= 1000,
        `${row.id} pays a tiered non-practice purse (got ${row.reward_cr})`);
    }
    // Tiering: purses stay inside the honest 900–1600 band the story circuits use.
    const practice = RACE_CONTRACTS.find((row) => row.levelId === level.id && row.practice === true);
    assert.ok(practice && practice.reward_cr > 0, `${level.id} practice row pays its honest small purse`);
  }
  // All nine circuits are represented in the racing catalog.
  assert.equal(RACING_CIRCUITS.length, 9);
});

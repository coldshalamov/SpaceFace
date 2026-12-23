// test/pq-158-03-themes.test.mjs — PQ-158.03 leaf gate.
//
// DONE WHEN: a per-sector bed is identified blind. Seed 15803. The states the score can be in,
// per-sector beds, faction stings via the Band.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BAND_BED_PROFILES } from '../src/audio/bandBeds.js';
import { SAMPLE_MANIFEST } from '../src/audio/sampleLibrary.js';
import { BARK_FACTIONS } from '../src/data/barks.js';
import {
  SECTOR_BEDS,
  FACTION_STINGS,
  resolveThemeMatrix,
  resolveThemeState,
  resolveSectorBed,
  resolveFactionSting,
  themesAreDistinct,
  identifySectorBedFromSignature,
  sectorBedToBandIntent,
} from '../src/audio/themeMatrix.js';
import {
  THEME_SAMPLE_RATE,
  THEME_ASSETS,
  renderSectorBedPcm,
  describeBedFromPcm,
  identifySectorBedFromPcm,
} from '../src/audio/themeCompose.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const MEASURE_SEED = 15803;

test('per-sector beds are identifiable blind: unique hz/wave/noise per named sector', () => {
  const ids = Object.keys(SECTOR_BEDS);
  assert.ok(ids.length >= 10, 'the ten campaign sectors each need a bed');
  const signatures = new Set();
  const labels = [];
  for (const id of ids) {
    const bed = resolveSectorBed(id);
    assert.equal(bed.id, SECTOR_BEDS[id].id);
    assert.ok(bed.hzA > 0 && bed.hzB > bed.hzA);
    signatures.add(bed.signature);
    labels.push(`${id}:${bed.hzA}/${bed.waveA}`);
  }
  assert.equal(signatures.size, ids.length, 'two sectors share a bed — cannot identify blind');
  const helios = resolveSectorBed('sector_helios_prime');
  const sker = resolveSectorBed('sector_sker_haven');
  const ash = resolveSectorBed('sector_ashfall_reach');
  assert.ok(helios.hzA > sker.hzA || helios.waveA !== sker.waveA);
  assert.ok(ash.noise > helios.noise, 'Ashfall is the noisy edge; Helios is the quiet core');
  console.log(`[pq-158.03 beds] ${labels.join(' | ')}`);
});

test('faction stings ride the Band: unique profiles a stranger can tell apart', () => {
  const ids = Object.keys(FACTION_STINGS);
  // The catalog grew past the original eight as factions landed — the contract is a unique
  // profile per entry, not a fixed count.
  assert.ok(ids.length >= 8, `expected at least the original eight stings, got ${ids.length}`);
  // D255: every corpus faction must own a sting — Helix sat stingless for weeks while the
  // >=8 count stayed green. A new BARK_FACTIONS id without a sting now fails here.
  assert.deepEqual(
    BARK_FACTIONS.filter((id) => !FACTION_STINGS[id]),
    [],
    'a bark faction without a house sting is a silent audible asymmetry',
  );
  assert.deepEqual(
    Object.keys(FACTION_STINGS).filter((id) => !BARK_FACTIONS.includes(id)),
    [],
    'a sting keyed to a non-live faction is dead authored data',
  );
  const signatures = new Set();
  for (const id of ids) {
    const sting = resolveFactionSting(id);
    assert.ok(sting.profile, `${id} must resolve a Band profile`);
    assert.ok(BAND_BED_PROFILES[sting.profileKey], `${id} Band profile ${sting.profileKey} missing`);
    signatures.add(sting.signature);
  }
  assert.equal(signatures.size, ids.length, 'two factions share a sting — cannot tell them apart');
});

test('adaptive matrix: travel / combat / station / wanted from the live snapshot', () => {
  assert.equal(resolveThemeState({}), 'travel');
  assert.equal(resolveThemeState({ docked: true }), 'station');
  assert.equal(resolveThemeState({ wanted: true }), 'wanted');
  assert.equal(resolveThemeState({ inCombat: true }), 'combat');
  assert.equal(resolveThemeState({ threat: 0.7 }), 'combat');
  const station = resolveThemeMatrix({ docked: true, sectorId: 'sector_helios_prime' });
  assert.equal(station.state, 'station');
  assert.equal(station.musicState, 'docked');
  assert.equal(station.bed.id, 'bed_helios');
  const wanted = resolveThemeMatrix({ wanted: true, factionId: 'faction_reach' });
  assert.equal(wanted.state, 'wanted');
  assert.equal(wanted.sting.label, 'Reach');
  const combat = resolveThemeMatrix({ inCombat: true, sectorId: 'sector_sker_haven' });
  assert.equal(combat.state, 'combat');
  assert.equal(combat.bed.id, 'bed_sker');
});

test('per-sector beds identified blind from PCM: Helios is the warm sine, Sker the saw growl', () => {
  const heliosPcm = renderSectorBedPcm(resolveSectorBed('sector_helios_prime'));
  const skerPcm = renderSectorBedPcm(resolveSectorBed('sector_sker_haven'));
  const helios = describeBedFromPcm(heliosPcm, THEME_SAMPLE_RATE);
  const sker = describeBedFromPcm(skerPcm, THEME_SAMPLE_RATE);
  assert.equal(helios.character, 'warm-sine', `Helios described as ${helios.character} f0=${helios.f0.toFixed(1)} noise=${helios.noise.toFixed(3)}`);
  assert.equal(sker.character, 'saw-growl', `Sker described as ${sker.character} f0=${sker.f0.toFixed(1)} noise=${sker.noise.toFixed(3)}`);
  assert.ok(Math.abs(helios.f0 - 82.4) < 4, `Helios f0 ${helios.f0}`);
  assert.ok(Math.abs(sker.f0 - 72) < 6, `Sker f0 ${sker.f0}`);
  assert.equal(identifySectorBedFromPcm(heliosPcm, THEME_SAMPLE_RATE), 'sector_helios_prime');
  assert.equal(identifySectorBedFromPcm(skerPcm, THEME_SAMPLE_RATE), 'sector_sker_haven');
  const ash = describeBedFromPcm(renderSectorBedPcm(resolveSectorBed('sector_ashfall_reach')), THEME_SAMPLE_RATE);
  assert.ok(ash.noise > helios.noise, `Ashfall noise ${ash.noise.toFixed(3)} must exceed Helios ${helios.noise.toFixed(3)}`);
  let named = 0;
  for (const sectorId of Object.keys(SECTOR_BEDS)) {
    const pcm = renderSectorBedPcm(resolveSectorBed(sectorId));
    if (identifySectorBedFromPcm(pcm, THEME_SAMPLE_RATE) === sectorId) named += 1;
  }
  assert.equal(named, Object.keys(SECTOR_BEDS).length, `blind bed names ${named}/${Object.keys(SECTOR_BEDS).length}`);
  console.log(`[pq-158.03 blind-bed] Helios ${helios.character} ${helios.f0.toFixed(1)}Hz n=${helios.noise.toFixed(3)} | Sker ${sker.character} ${sker.f0.toFixed(1)}Hz n=${sker.noise.toFixed(3)} | named ${named}/${Object.keys(SECTOR_BEDS).length}`);
});

test('Band intent carries the sector voice, and every authored bed is on disk', () => {
  assert.deepEqual(themesAreDistinct(), { beds: true, stings: true });
  for (const asset of THEME_ASSETS) {
    const row = SAMPLE_MANIFEST.get(asset.id);
    assert.ok(row && existsSync(path.join(ROOT, row.file)), `${asset.id} is not in the library`);
  }
  const helios = sectorBedToBandIntent(resolveSectorBed('sector_helios_prime'));
  const sker = sectorBedToBandIntent(resolveSectorBed('sector_sker_haven'));
  assert.equal(helios.bed.waveA, 'sine');
  assert.equal(sker.bed.waveA, 'sawtooth');
  assert.ok(sker.bed.noise > helios.bed.noise);
  assert.notEqual(helios.bed.kind, sker.bed.kind);
});

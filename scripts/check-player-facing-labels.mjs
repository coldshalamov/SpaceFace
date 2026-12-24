#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  storyBeatDisplayName,
  storyIntroducesDisplayName,
} from '../src/ui/screens/missionLog.js';
import { stationServiceLabel } from '../src/ui/station/stationHubModel.js';

const hudMetaSource = readFileSync(new URL('../src/ui/hudMeta.js', import.meta.url), 'utf8');
const stationModelSource = readFileSync(new URL('../src/ui/station/stationHubModel.js', import.meta.url), 'utf8');
const missionLogSource = readFileSync(new URL('../src/ui/screens/missionLog.js', import.meta.url), 'utf8');
const drillSource = readFileSync(new URL('../src/ui/screens/drill.js', import.meta.url), 'utf8');
const asteroidSource = readFileSync(new URL('../src/ui/asteroid/asteroidScreen.js', import.meta.url), 'utf8');
const commodityNamesSource = readFileSync(new URL('../src/ui/commodityNames.js', import.meta.url), 'utf8');

assert.equal(storyBeatDisplayName('honest_work'), 'Honest Work');
assert.equal(storyIntroducesDisplayName('chaining+passive_preview'), 'Chaining + Passive Preview');

// The manifest ghost resolves cargo through the ONE shared helper (commodityNames.js): authored
// market names, persistent story cargo, mission-spawned ids, then a humanised fallback — never a
// raw id. Pin both ends of that contract.
assert.match(hudMetaSource, /commodityDisplayName/, 'manifest ghost should resolve cargo through the shared authored-name helper');
assert.match(commodityNamesSource, /COMMODITIES/, 'the shared helper should resolve normal cargo from authored commodity names');
assert.match(commodityNamesSource, /PERSISTENT_CARGO/, 'the shared helper should resolve persistent story cargo from narrative names');
assert.match(commodityNamesSource, /MISSION_CARGO_NAMES/, 'the shared helper should resolve mission-spawned cargo ids');
assert.doesNotMatch(
  hudMetaSource,
  /function labelOf\(id\) \{\s*return String\(id\)\.replace/,
  'manifest ghost label helper must not be a raw cmdty_* string replacement',
);

assert.match(stationModelSource, /const SERVICE_LABELS = \{/, 'station model should keep authored service labels');
assert.match(stationModelSource, /black_market: 'Black Market'/, 'black-market services should display with storefront copy');
for (const [svc, expected] of [
  ['black_market', 'Black Market'],
  ['ore_buy', 'Ore Buyer'],
  ['module_craft', 'Manufacture'],
  ['scan_tech', 'Survey Lab'],
  ['totally_unknown_service', 'Totally Unknown Service'],
]) {
  const label = stationServiceLabel(svc);
  assert.equal(label, expected, `station service "${svc}" must display as authored/title-cased copy`);
  assert.ok(!label.includes('_'), 'station service labels must never print raw underscore ids');
}

assert.match(
  missionLogSource,
  /title:\s*storyBeatDisplayName\(beat\.id\)/,
  'mission log current action should title-case story beat IDs',
);
assert.doesNotMatch(
  missionLogSource,
  /sb\.introduces\.replace\(/,
  'mission log introduced-system text must not be a raw underscore replacement',
);
assert.doesNotMatch(
  missionLogSource,
  /\(sb\.id \|\| ''\)\.replace\(/,
  'mission log story beat text must not be a raw underscore replacement',
);

assert.match(drillSource, /COMMODITY_BY_ID/, 'drill yield flashes should resolve authored commodity names');
assert.match(asteroidSource, /commodityName\(p\.commodityId\)/, 'live asteroid yield copy should use authored commodity display names');
assert.doesNotMatch(
  asteroidSource,
  /p\.commodityId \|\| ''\)\.replace\('cmdty_ore_'/,
  'drill yield copy must not leak ore ids through prefix replacement',
);

// STRUCT-ONE-NAME glossary: one name for each thing everywhere the player reads.
// The Rope (never Massline on screen), Pull/Shove (never Well/Repulsor as power
// names), no world units shorthand, and a short banned-phrase list. Only string
// literals in the named player-text sources are scanned; internal ids, event
// names and comments keep their names.
const GLOSSARY_SOURCES = [
  'src/ui/captions.js',
  'src/ui/controlPrompts.js',
  'src/ui/masslineHud.js',
  'src/ui/hud.js',
  'src/ui/station/cinderDepartureConversation.js',
  'src/data/swarmMods.js',
  'src/data/swarmRanks.js',
  'src/data/frontierRumors.js',
  'src/data/achievements.js',
  'src/data/pilotTree.js',
  'src/data/lineProgression.js',
  'src/features/counterweightCircuit/readModel.js',
  'src/systems/asteroidSites.js',
  'src/missions/compostRoute.js',
  'src/onboarding/firstUse.js',
  'src/data/survivalWaves.js',
  'src/data/encounters/8302-the-insurance-hull.js',
  'src/data/encounters/8304-ceres-freight-disaster.js',
  'src/localization/firstHourOverlay.js',
  'src/audio/masslineInstrument.js',
  'src/systems/presentationAdapters.js',
  'src/data/fields.js',
  'src/data/encounters/358-the-press-camp.js',
];
const GLOSSARY_BANNED = [
  [/\bMassline\b/, 'Massline (the tool is the Rope)'],
  [/\bMASSLINE\b(?![_A-Z])/, 'MASSLINE (the tool is the Rope)'],
  [/\bWU\b|\bwu\b/, 'wu / WU (world units print as m outside a fight)'],
  [/\bWell\b|\b[Gg]ravity well\b/, 'Well as a power name (the power is Pull)'],
  [/\bRepulsor\b|\bRepulsion ring\b|\bRepulsion\b/, 'Repulsor as a power name (the power is Shove)'],
  [/Select a\b/, "'Select a'"],
  [/Mission complete/, "'Mission complete'"],
  [/\bsuccessfully\b/i, "'successfully'"],
  [/\bTutorial\b/, "'Tutorial'"],
];
function stringLiterals(source) {
  // Blank comments first (respecting strings) so quoted words in prose do not count.
  let code = '';
  let quote = null;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1] || '';
    if (quote) {
      code += ch;
      if (ch === '\\') { code += next; i++; }
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && next === '/') { while (i < source.length && source[i] !== '\n') i++; code += '\n'; continue; }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i++;
      code += ' ';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    code += ch;
  }
  const out = [];
  const re = /'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`((?:\\.|[^`\\])*)`/g;
  let m;
  while ((m = re.exec(code))) out.push(m[1] ?? m[2] ?? m[3] ?? '');
  return out;
}
for (const rel of GLOSSARY_SOURCES) {
  const source = readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  for (const literal of stringLiterals(source)) {
    // Pure machine ids (event names, def ids) are not player text.
    if (/^[a-z0-9_.:-]+$/i.test(literal) && literal.length < 48) continue;
    for (const [pattern, what] of GLOSSARY_BANNED) {
      assert.doesNotMatch(literal, pattern, `${rel}: player text must not say ${what}: ${JSON.stringify(literal.slice(0, 90))}`);
    }
  }
}

console.log('Player-facing label polish checks OK');

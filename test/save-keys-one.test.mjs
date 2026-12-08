// One storage-key table (src/save/storageKeys.json) feeds the game core, the shared store and
// the Electron shell. These tests pin the table to every key a shipped build has written, prove
// the browser and Electron key predicates agree, and fail on any hand-written copy of a key.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import KEYS from '../src/save/storageKeys.json' with { type: 'json' };
import { isSharedPlayerStoreKey, SHARED_PLAYER_STORE_INDEX_KEY } from '../src/save/sharedPlayerStore.js';
import { isSaveSlotId } from '../src/save/saveSlotIdentity.js';
import { PROFILE_SETTINGS_KEY } from '../src/core/graphicsProfileBootstrap.js';
import { ACHIEVEMENTS_STORAGE_KEY } from '../src/systems/achievements.js';
import { CRUCIBLE_META_STORAGE_KEY } from '../src/systems/survivalRecords.js';

const require = createRequire(import.meta.url);
const store = require('../scripts/lib/playerSaveStore.cjs');
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('the table equals every key string a shipped build has written', () => {
  assert.deepEqual(KEYS, {
    savePrefix: 'sf.save.',
    recoveryPrefix: 'sf.recovery.',
    settingsPrefix: 'sf.settings.',
    indexKey: 'sf.save.index',
    olderAutosaveKey: 'sf.recovery.index',
    tombstoneInfix: 'deleted.',
    profileKey: 'sf.settings.profile.v1',
    achievementsKey: 'sf.save.achievements',
    crucibleMetaKey: 'sf.save.crucible_meta',
    crucibleResumeKey: 'sf.save.crucible_resume',
    slotChars: 'A-Za-z0-9._-',
  });
  assert.equal(SHARED_PLAYER_STORE_INDEX_KEY, 'sf.save.index');
  assert.equal(PROFILE_SETTINGS_KEY, 'sf.settings.profile.v1');
  assert.equal(ACHIEVEMENTS_STORAGE_KEY, 'sf.save.achievements');
  assert.equal(CRUCIBLE_META_STORAGE_KEY, 'sf.save.crucible_meta');
  assert.equal(isSaveSlotId('achievements'), false);
  assert.equal(isSaveSlotId('crucible_meta'), false);
  assert.equal(isSaveSlotId('crucible_resume'), false);
  assert.equal(isSaveSlotId('index'), false);
  assert.equal(isSaveSlotId('quick'), true);
});

test('browser and Electron key predicates agree on the matrix', () => {
  const matrix = {
    'sf.save.quick': true,
    'sf.save.index': true,
    'sf.save.deleted.2': true,
    'sf.recovery.auto': true,
    'sf.recovery.index': true,
    'sf.recovery.deleted.2': true,
    'sf.settings.profile.v1': true,
    'sf.settings.other': false,
    'sf.save../etc/passwd': false,
    'sf.save.': false,
    'sf.saveX': false,
    'xsf.save.quick': false,
  };
  for (const [key, expected] of Object.entries(matrix)) {
    assert.equal(isSharedPlayerStoreKey(key), expected, `browser ${key}`);
    assert.equal(store.isAllowedPlayerStoreKey(key), expected, `electron ${key}`);
  }
});

test('the allowlist recipe applied to the table reproduces the pre-change regex source', () => {
  const esc = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const slot = `[${KEYS.slotChars}]+`;
  const re = new RegExp(`^(${esc(KEYS.savePrefix)}${slot}|${esc(KEYS.recoveryPrefix)}${slot}|${esc(KEYS.profileKey)})$`);
  assert.equal(re.source, String.raw`^(sf\.save\.[A-Za-z0-9._-]+|sf\.recovery\.[A-Za-z0-9._-]+|sf\.settings\.profile\.v1)$`);
});

test('the injected localStorage dump source collects exactly the three table prefixes', () => {
  const rows = {
    [KEYS.savePrefix + 'quick']: 'a', [KEYS.recoveryPrefix + 'quick']: 'b', [KEYS.profileKey]: 'c',
    [KEYS.settingsPrefix + 'other']: 'd', 'sf.other.x': 'e', unrelated: 'f',
  };
  const names = Object.keys(rows);
  const localStorage = { length: names.length, key: (i) => names[i], getItem: (k) => rows[k] };
  const out = new Function('localStorage', 'return ' + store.LOCAL_STORAGE_DUMP_SOURCE)(localStorage);
  assert.deepEqual(Object.keys(out).sort(), [KEYS.savePrefix + 'quick', KEYS.recoveryPrefix + 'quick', KEYS.profileKey, KEYS.settingsPrefix + 'other'].sort());
});

const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const KEY_LITERAL = /sf(?:\\)?\.(?:save|recovery|settings)(?:\\)?\./;

test('no code file hand-writes a save, recovery or settings key', () => {
  const files = [
    'src/save/saveStoreGeneration.js',
    'src/save/sharedPlayerStore.js',
    'src/save/saveSystem.js',
    'src/save/saveSlotIdentity.js',
    'src/core/graphicsProfileBootstrap.js',
    'src/systems/achievements.js',
    'src/systems/survivalRecords.js',
    'src/core/simLaneMain.js',
    'scripts/lib/playerSaveStore.cjs',
  ];
  for (const rel of files) {
    const hit = stripComments(read(rel)).split('\n').find((line) => KEY_LITERAL.test(line));
    assert.equal(hit, undefined, `${rel} hand-writes a storage key: ${hit}`);
  }
});

test('only the two screens another job deletes still hold key literals', () => {
  const allowed = new Set(['src/ui/screens/mainMenu.js', 'src/ui/screens/saveLoad.js']);
  const dirs = ['src/ui/screens'];
  for (const dir of dirs) {
    for (const name of fs.readdirSync(new URL(`../${dir}`, import.meta.url))) {
      if (!name.endsWith('.js')) continue;
      const rel = `${dir}/${name}`;
      if (allowed.has(rel)) continue;
      const hit = stripComments(read(rel)).split('\n').find((line) => KEY_LITERAL.test(line));
      assert.equal(hit, undefined, `${rel} hand-writes a storage key: ${hit}`);
    }
  }
});

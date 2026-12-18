// Preserve shipped key identities for importing older profiles.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import KEYS from '../src/save/storageKeys.json' with { type: 'json' };
import { isSaveSlotId } from '../src/save/saveSlotIdentity.js';
import { PROFILE_SETTINGS_KEY } from '../src/core/graphicsProfileBootstrap.js';
import { ACHIEVEMENTS_STORAGE_KEY } from '../src/systems/achievements.js';
import { CRUCIBLE_META_STORAGE_KEY } from '../src/systems/survivalRecords.js';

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
    pagePrefsSlot: 'page-prefs',
    pageKeys: {
      lastDoor: 'sf.lastDoor',
      swarmDoorPick: 'sf.swarm.doorPick.v1',
      swarmLastStake: 'sf.swarm.lastStake.v1',
      firstRunIntroSeen: 'sf.firstRunIntroSeen',
      missionLogTraced: 'spaceface.missionLog.traced',
      physicsVenues: 'sf.physicsVenues.v1',
      rangeLicence: 'spaceface.rangeLicence.v1',
      lineTechniques: 'spaceface.lineTechniques.v1',
      telemetry: 'sf_telemetry_v1',
    },
    ephemeralTabKeys: {
      startupRetry: 'spaceface.startup-retry-at',
      startupJournal: 'sf:startup-journal:v1',
      workerLastStop: 'spaceface.worker-last-stop',
      workerRestart: 'spaceface.worker-restart',
      domainProfile: 'sf.domainProfile',
      cinematicSeen: 'sf.cinematicSeen',
    },
  });
  assert.equal(PROFILE_SETTINGS_KEY, 'sf.settings.profile.v1');
  assert.equal(ACHIEVEMENTS_STORAGE_KEY, 'sf.save.achievements');
  assert.equal(CRUCIBLE_META_STORAGE_KEY, 'sf.save.crucible_meta');
  assert.equal(isSaveSlotId('achievements'), false);
  assert.equal(isSaveSlotId('crucible_meta'), false);
  assert.equal(isSaveSlotId('crucible_resume'), false);
  assert.equal(isSaveSlotId('index'), false);
  assert.equal(isSaveSlotId('quick'), true);
});

const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const KEY_LITERAL = /sf(?:\\)?\.(?:save|recovery|settings)(?:\\)?\./;

test('no code file hand-writes a save, recovery or settings key', () => {
  const files = [
    'src/save/saveSlots.js',
    'src/save/store/playerProfile.js',
    'src/save/saveSystem.js',
    'src/save/saveSlotIdentity.js',
    'src/core/graphicsProfileBootstrap.js',
    'src/systems/achievements.js',
    'src/systems/survivalRecords.js',
    'src/core/simLaneMain.js',
    'scripts/lib/saveFileHost.cjs',
  ];
  for (const rel of files) {
    const hit = stripComments(read(rel)).split('\n').find((line) => KEY_LITERAL.test(line));
    assert.equal(hit, undefined, `${rel} hand-writes a storage key: ${hit}`);
  }
});

test('no screen holds save key literals', () => {
  const dirs = ['src/ui/screens'];
  for (const dir of dirs) {
    for (const name of fs.readdirSync(new URL(`../${dir}`, import.meta.url))) {
      if (!name.endsWith('.js')) continue;
      const rel = `${dir}/${name}`;
      const hit = stripComments(read(rel)).split('\n').find((line) => KEY_LITERAL.test(line));
      assert.equal(hit, undefined, `${rel} hand-writes a storage key: ${hit}`);
    }
  }
});

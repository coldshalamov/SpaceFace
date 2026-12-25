import test from 'node:test';
import assert from 'node:assert/strict';

import { ENEMY_TYPES } from '../src/data/enemies.js';
import { hintTextFor } from '../src/systems/survivalAnnounce.js';

// SFQ-B050: Complete counter hints for all 36 roster entries and specialist class audit.
// (36 since cdf1ea6ce9 "[FND:PLAY-TUG-BARGE] Round four has a Tug" added load_tug.)

const EXPECTED_SPECIALISTS = [
  'brood_queen',
  'brood_tendril',
  'casket_worm',
  'customs_cutter',
  'enemy_iron_kraken',
  'enemy_iron_kraken_colossus',
  'field_anchor_controller',
  'forge_regent',
  'kilnback',
  'load_tug',
  'mine_layer_jackal',
  'mirrorjaw_foreman',
  'mothlight',
  'pallet_jack',
  'pd_screen_escort',
  'scissorwake',
  'tether_control_raider',
  'warden_escort',
];

const EXPECTED_NEW_HINTS = {
  wasp_swarmer: 'Wasp Swarmer: Swing one through its pack — it is light enough to throw.',
  lancer_sniper: 'Lancer Sniper: Pin it during the charge — the shot goes wide.',
  mule_trader: 'Fleeing Trader: Runs for the nearest berth — snare or cut its drive before it clears the lane.',
  reaver_pirate: 'Reaver Pirate: Kill the caller — its Wasps scatter when it dies.',
  corsair_raider: 'Corsair Raider: Pin it mid-pass, or sidestep — it hits whatever is behind you.',
  choir_zealot: 'Choir Zealot: Shove it off its post — pull the guard off its charge first.',
  pallet_jack: 'Pallet Jack: After your hold, not your hull — break its fork lock or outrun the clamp.',
  last_argument: 'The Last Argument: Break the flank battery banks, cross the locked spine cannon, and use cover between sweeps.',
  kilnback: 'Kilnback: Tow it into its own heat — cross its nose lane or break a cask first.',
  mothlight: 'Mothlight: Shoot the moth, not the lamps — they are decoys. Its six-petal iris is the real gun.',
};

test('SFQ-B050: every entry in the 36-ship roster has valid physicalClass, silhouette, and telegraph', () => {
  assert.equal(ENEMY_TYPES.length, 36, 'roster must contain exactly 36 entries');
  const validClasses = new Set(['ammunition', 'terrain', 'specialist']);
  for (const def of ENEMY_TYPES) {
    assert.ok(validClasses.has(def.physicalClass), `${def.id} must declare valid physicalClass`);
    assert.ok(typeof def.silhouette === 'string' && def.silhouette.length > 0, `${def.id} must have silhouette`);
    assert.ok(def.telegraph && typeof def.telegraph === 'object', `${def.id} must have telegraph object`);
    assert.ok(typeof def.telegraph.bark === 'string', `${def.id} must have telegraph.bark`);
    assert.ok(typeof def.telegraph.line === 'string' && def.telegraph.line.length > 0, `${def.id} must have telegraph.line`);
    assert.ok(typeof def.telegraph.cue === 'string' && def.telegraph.cue.length > 0, `${def.id} must have telegraph.cue`);
  }
});

test('SFQ-B050: the specialist set contains exactly the 18 functional-identity entries', () => {
  const specialists = ENEMY_TYPES.filter((d) => d.physicalClass === 'specialist').map((d) => d.id).sort();
  assert.deepEqual(specialists, EXPECTED_SPECIALISTS);
});

test('SFQ-B050: every roster row produces readable counter hint prose', () => {
  for (const def of ENEMY_TYPES) {
    const hint = hintTextFor(def.id);
    assert.ok(typeof hint === 'string' && hint.length > 0,
      `${def.id} missing counter hint prose (got ${hint})`);
    assert.ok(hint.startsWith(`${def.name}: `),
      `${def.id} hint must start with name prefix '${def.name}: ', got '${hint}'`);
    assert.ok(hint.includes(' '),
      `${def.id} hint must contain human prose, got '${hint}'`);
  }
});

test('SFQ-B050: authored counterHints are prose, never tokens the Range screen would print verbatim', () => {
  for (const def of ENEMY_TYPES) {
    assert.ok(typeof def.counterHint === 'string' && def.counterHint.includes(' '),
      `${def.id} counterHint must be authored prose (got '${def.counterHint}')`);
  }
});

test('SFQ-B050: newly completed counter hints match exact authored prose', () => {
  for (const [id, expectedText] of Object.entries(EXPECTED_NEW_HINTS)) {
    assert.equal(hintTextFor(id), expectedText, `counter hint mismatch for ${id}`);
  }
});

test('SFQ-B050: quiet/negative branch returns null for invalid or missing hints', () => {
  assert.equal(hintTextFor(null), null);
  assert.equal(hintTextFor(undefined), null);
  assert.equal(hintTextFor('non_existent_archetype'), null);
  assert.equal(hintTextFor(''), null);
});

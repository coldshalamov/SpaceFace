import test from 'node:test';
import assert from 'node:assert/strict';
import { SURVIVAL_DRAFT_OFFERS } from '../src/data/survivalDraft.js';
import { weaponProfile } from '../src/ui/orrery/weaponProfiles.js';

test('each Foundry fitting has its own resolution-independent elevation', () => {
  const art = new Set();
  for (const { defId } of SURVIVAL_DRAFT_OFFERS) {
    const profile = weaponProfile(defId);
    assert.match(profile, /^<svg viewBox="0 0 300 124" aria-hidden="true" focusable="false"/, defId);
    assert.doesNotMatch(profile, /<image|<text|<script|\sid=|href=/, defId);
    assert.ok(!art.has(profile), defId);
    art.add(profile);
  }
  assert.equal(weaponProfile('toString'), '');
  assert.equal(weaponProfile('custom'), '');
});

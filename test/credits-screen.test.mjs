// Credits — readable display names for libraries and notices, never raw package keys.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { CREDITS } from '../src/data/credits.js';
import { creditsLibraryDisplay } from '../src/ui/screens/credits.js';

test('Rapier is credited as Rapier physics with its licence, not rapier.rs or the scoped package key', () => {
  const rapier = (CREDITS.libraries || []).find((l) => /rapier/i.test(l.name));
  assert.ok(rapier, 'the physics library is credited');
  const display = creditsLibraryDisplay(rapier.name);
  assert.equal(display.name, 'Rapier physics');
  assert.match(display.role, /physics/i);
  assert.equal(display.showHost, false, 'the bare rapier.rs host stays off the reel');
  assert.equal(rapier.license, 'Apache-2.0', 'the licence line stays beside the readable name');

  const notice = (CREDITS.notices || []).find((n) => /rapier/i.test(n.name));
  assert.ok(notice, 'the physics licence notice is shipped');
  assert.equal(creditsLibraryDisplay(notice.name).name, `Rapier physics ${rapier.version}`);
  assert.equal(notice.license, 'Apache-2.0');
});

test('no library row or notice heading shows a scoped package key, and the screen prints the mapping', () => {
  for (const row of CREDITS.libraries || []) {
    const display = creditsLibraryDisplay(row.name);
    assert.doesNotMatch(display.name, /^@/, `${row.name} still shows as a raw package key`);
    assert.doesNotMatch(`${display.name} ${display.role}`, /rapier\.rs|@dimforge/i);
  }
  for (const notice of CREDITS.notices || []) {
    assert.doesNotMatch(creditsLibraryDisplay(notice.name).name, /^@/, `${notice.name} still shows as a raw package key`);
  }
  const screen = readFileSync(new URL('../src/ui/screens/credits.js', import.meta.url), 'utf8');
  assert.match(screen, /creditsLibraryDisplay\(l\.name\)/, 'the Libraries reel prints display names');
  assert.match(screen, /creditsLibraryDisplay\(notice\.name\)/, 'the notices reel prints display names');
});

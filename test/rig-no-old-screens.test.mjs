import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveShot } from '../scripts/lib/uiBenchCatalog.mjs';

test('both Rig views enter through the live doors without a second hangar picker or a fit tab', () => {
  assert.equal(resolveShot('rig-swarm').screen, resolveShot('swarm-play').screen);
  assert.equal(resolveShot('rig-adventure').tab, resolveShot('station-shipworks').tab);
  const source = name => readFileSync(new URL('../src/ui/' + name, import.meta.url), 'utf8');
  const door = source('orrery/cruciblePreparation.js');
  const station = source('station/screens/shipworks.js');
  assert.match(door, /openSwarmRig\(/);
  assert.match(station, /createRigShelf\(/);
  assert.doesNotMatch(door + station + source('screens/crucible.js'), /hangarPicker|swarmHangarScreen|shipworksFitTab|data-fit-tab|data-hangar-picker/);
});

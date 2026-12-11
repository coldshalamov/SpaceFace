import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { SWARM_PILOT_LOOKS } from '../src/data/swarmPilotLooks.js';
import { illustratedLiveryForAsset, illustratedPigmentForMaterial } from '../src/render/illustratedLivery.js';

test('the eight pilot records contain only looks and resolve to canonical portraits and paint', () => {
  assert.equal(SWARM_PILOT_LOOKS.length, 8);
  for (const field of ['id', 'name', 'portrait', 'livery', 'quip']) {
    assert.equal(new Set(SWARM_PILOT_LOOKS.map(pilot => pilot[field])).size, 8);
  }
  for (const pilot of SWARM_PILOT_LOOKS) {
    assert.deepEqual(Object.keys(pilot).sort(), ['id', 'livery', 'name', 'portrait', 'quip']);
    for (const value of Object.values(pilot)) assert.ok(typeof value === 'string' && value.trim());
    assert.ok(existsSync(pilot.portrait), pilot.portrait);
    const palette = illustratedLiveryForAsset(pilot.livery);
    assert.ok(palette, pilot.livery);
    assert.equal(illustratedPigmentForMaterial(pilot.livery, 'hull', 'Material_Hull').color, palette.hull);
    assert.equal(illustratedPigmentForMaterial(pilot.livery, 'accent', 'Material_Hull').color, palette.accent);
  }
});

test('pilot looks do not feed run, draft, challenge or attack compilation', () => {
  for (const path of ['src/systems/survivalRun.js', 'src/systems/survivalDraft.js', 'src/systems/survivalMutators.js', 'src/combat/adventureAttackReaders.js']) {
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /swarmPilotLooks|SWARM_PILOT_LOOKS/, path);
  }
});

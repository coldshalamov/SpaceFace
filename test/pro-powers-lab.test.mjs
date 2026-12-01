import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STATUS_LAB_PRESETS, POWER_LAB_PRESETS, ALL_STATUS_LAB_PRESETS,
  POWER_FILMSTRIP_OFFSETS, resolveStatusLabPreset, statusLabTickAt } from '../src/render/statusLab.js';

test('P2: all ten power presets extend the eight existing fixtures', () => {
  assert.deepEqual(POWER_LAB_PRESETS, ['pull-yank', 'pull-hold', 'shove-punch', 'pin-land',
    'pin-hold', 'bomb-stuck', 'bomb-detonate', 'plow-capture', 'plow-turn', 'plow-launch']);
  assert.equal(STATUS_LAB_PRESETS.length, 8);
  assert.equal(ALL_STATUS_LAB_PRESETS.length, 18);
  for (const name of ALL_STATUS_LAB_PRESETS) {
    const preset = resolveStatusLabPreset(name);
    assert.equal(preset.name, name);
    assert.ok(Number.isInteger(statusLabTickAt(preset.time)));
  }
  assert.throws(() => resolveStatusLabPreset('missing'), RangeError);
});

test('P2: the lab imports the real force and presentation owners', () => {
  const source = readFileSync(new URL('../src/render/statusLab.js', import.meta.url), 'utf8');
  for (const specifier of ['../systems/powerVerbs.js', '../systems/plow.js', '../systems/fields.js',
    '../testing/powersScenario.js', './vfx/kit/powerFx.js', './weapons/presenter.js',
    './foundryEnvironment.js', './partsLibrary.js']) {
    assert.ok(source.includes(`import('${specifier}')`), `missing real owner ${specifier}`);
  }
  const fixture = readFileSync(new URL('../src/testing/powersScenario.js', import.meta.url), 'utf8');
  for (const specifier of ['../../scripts/lib/bench/realPath.mjs', '../systems/fields.js',
    '../systems/massSeed.js', '../systems/impulseCharges.js', '../systems/powerVerbs.js']) {
    assert.ok(fixture.includes(`from '${specifier}'`), `missing simulation owner ${specifier}`);
  }
});

test('P2: a power contact sheet contains six fixed 60 Hz views at full resolution', () => {
  assert.deepEqual(POWER_FILMSTRIP_OFFSETS, [0, 0.1, 0.2, 0.35, 0.5, 0.8]);
  assert.deepEqual(POWER_FILMSTRIP_OFFSETS.map(statusLabTickAt), [0, 6, 12, 21, 30, 48]);
  const source = readFileSync(new URL('../scripts/capture-status-lab.mjs', import.meta.url), 'utf8');
  assert.match(source, /WIDTH = 1920, HEIGHT = 1080/);
  assert.match(source, /width: WIDTH \* 3, height: HEIGHT \* 2/);
  assert.match(source, /\.devshots\/pro-powers/);
  assert.match(source, /DEADLINE_MS = 300_000/);
  assert.match(source, /globalThis\.__STATUS_LAB__\.measure\(\)/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { HUD_RATES } from '../src/ui/hudRates.js';

// HUD-RATE-1: the flight HUD's frame scheduler must be registered at the rates the shared table
// names. Before this packet the rates were literals at each register() call (a 20 Hz target card,
// an 8 Hz scope, a 30 Hz overlay pass), so nothing connected the owner's rule to the code that
// actually ran. Mounting the whole HUD against a hand-built fake proves less than reading the call
// sites, because such a fake can only answer the questions this test thought to ask. So this pins
// the source: every scheduled family reads its rate out of HUD_RATES.

const HUD_SRC = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');

test('every HUD scheduler job takes its rate from the one table', () => {
  // `hudTasks.register('name', fn, { hz: … })` — capture what each registration asks for.
  const registrations = [...HUD_SRC.matchAll(/hudTasks\.register\(\s*'([^']+)'[\s\S]{0,600}?\{([^{}]*)\}\s*,?\s*\)/g)];
  assert.ok(registrations.length >= 8, `found only ${registrations.length} scheduler registrations`);

  const byName = new Map();
  for (const [, name, spec] of registrations) {
    const hz = /hz:\s*([^,\n}]+)/.exec(spec);
    assert.ok(hz, `the ${name} job must declare a rate`);
    const expression = hz[1].trim();
    assert.match(expression, /^HUD_RATES\.[A-Za-z]+$/,
      `the ${name} job pins hz: ${expression}; it must read HUD_RATES.<group> so the rate lives in one place`);
    const group = expression.slice('HUD_RATES.'.length);
    assert.equal(typeof HUD_RATES[group], 'number',
      `the ${name} job names HUD_RATES.${group}, which the table does not define`);
    byName.set(name, group);
  }

  // The families this packet names, and the group each one rides.
  assert.equal(byName.get('scope'), 'scope');
  assert.equal(byName.get('target-card'), 'targetCard');
  assert.equal(byName.get('contact-roster'), 'contactRoster');
  assert.equal(byName.get('hud-slow-pass'), 'readouts');
  assert.equal(byName.get('hud-overlay-pass'), 'overlayGeometry');
  assert.equal(byName.get('hud-readouts'), 'readouts');
  assert.equal(byName.get('mission-tracker'), 'missionTracker');
  assert.equal(byName.get('context-row'), 'contextRow');
  assert.equal(byName.get('contact-marks'), 'contactMarks');
});

test('the flight HUD runs one budgeted frame scheduler with no duplicate elapsed clocks', () => {
  const root = readFileSync(new URL('../src/ui/uiRoot.js', import.meta.url), 'utf8');
  const watch = readFileSync(new URL('../src/ui/watchlistHud.js', import.meta.url), 'utf8');
  assert.match(root, /registerRootHudTasks\(this\)/);
  assert.match(root, /this\.hud\.frame\(dt, true, hudVisible,/);
  assert.equal((HUD_SRC + root).match(/(?:frameTasks|hudTasks)\.run\(/g)?.length, 1);
  assert.doesNotMatch(root, /_derelictHudElapsed|_derelictHudFrames|this\._rt\b/);
  assert.doesNotMatch(watch, /setInterval/);
  assert.doesNotMatch(HUD_SRC, /\bcreateHudClock\b/, 'duplicate elapsed HUD clocks are deleted');
  assert.doesNotMatch(HUD_SRC, /!budgeted\b/, 'the unbudgeted second frame path is deleted');
});

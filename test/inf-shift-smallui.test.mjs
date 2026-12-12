// SHIFT-16 / SHIFT-46 / SHIFT-48 small finishes on existing surfaces.
// Shape follows test/loading-launch-place.test.mjs (source-text CSS pin),
// test/nxb-039-deadline-pacing.test.mjs (fitted-ship stateWith), and
// test/gold-logbook-451-4242.test.mjs (real Chronicler receipts, seed 4242).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { missionTimePacing } from '../src/ui/missionPreflight.js';
import { SECTORS } from '../src/data/sectors.js';
import { createSimulation } from '../src/core/sim.js';
import { chronicler } from '../src/systems/chronicler.js';
import { logbookEntries } from '../src/chronicler/logbook.js';
import { buildStoryView, recallText } from '../src/chronicler/narrative.js';

const ROOT = new URL('../', import.meta.url);
const BRAND_CSS = readFileSync(new URL('styles/brand-mark.css', ROOT), 'utf8');

test('SHIFT-16: one clipped print edge on the loss plate brand only', () => {
  const death = BRAND_CSS.match(/\.sf-mark--death\s*\{([^}]*)\}/);
  assert.ok(death, 'the death brand rule exists');
  assert.match(death[1], /clip-path:\s*polygon\(/, 'the loss plate clips one edge');
  const rest = BRAND_CSS.replace(death[0], '');
  assert.doesNotMatch(rest, /clip-path/, 'no other brand variant carries the clip');
  assert.equal((BRAND_CSS.match(/clip-path/g) || []).length, 1, 'exactly one clipped edge in the sheet');
});

function stateWith({ shipSpeed, sectorId = 'sector_alpha' } = {}) {
  const player = { id: 1 };
  if (shipSpeed != null) player.maxSpeed = shipSpeed;
  return {
    simTime: 1000,
    playerId: 1,
    entities: new Map([[1, player]]),
    player: shipSpeed != null ? { maxSpeed: shipSpeed } : {},
    world: { currentSectorId: sectorId },
  };
}

const farSector = SECTORS[SECTORS.length - 1].id;

test('SHIFT-46: a duration-timed offer names the accept leg that starts its clock', () => {
  // Rule: _instanceFromOffer mints deadline_s = acceptedAt_s + duration_s, so a
  // pre-accept offer timed by duration_s carries the suffix; the suffix rides last,
  // after any uncertainty mark.
  const local = missionTimePacing(
    { type: 'cargo_delivery', time_limit_s: 7200, duration_s: 7200, distance: 5000, params: { taskTime: 20 } },
    stateWith({ shipSpeed: 300 }),
  );
  assert.ok(local.chip.text.includes('timer'), 'the timed chip still shows');
  assert.ok(local.chip.text.endsWith('· starts on accept'), `suffix names the accept leg, got ${local.chip.text}`);

  const uncharted = missionTimePacing(
    { type: 'cargo_delivery', time_limit_s: 7200, duration_s: 7200, destSectorId: farSector, params: { taskTime: 20 } },
    stateWith({ shipSpeed: 300, sectorId: SECTORS[0].id }),
  );
  assert.ok(uncharted.chip.text.includes('· est'), 'uncertainty mark kept');
  assert.ok(uncharted.chip.text.endsWith('· starts on accept'), 'suffix still rides last');

  const nullAnchor = missionTimePacing(
    { type: 'cargo_delivery', time_limit_s: 7200, duration_s: 7200, acceptedAt_s: null, distance: 5000, params: { taskTime: 20 } },
    stateWith({ shipSpeed: 300 }),
  );
  assert.ok(nullAnchor.chip.text.endsWith('· starts on accept'), 'a null anchor is still unaccepted');
});

test('SHIFT-46: accepted, already-deadlined, non-duration and untimed work carry no suffix', () => {
  const accepted = missionTimePacing(
    { type: 'cargo_delivery', time_limit_s: 7200, duration_s: 7200, acceptedAt_s: 900, distance: 5000, params: { taskTime: 20 } },
    stateWith({ shipSpeed: 300 }),
  );
  assert.ok(accepted.chip.text.includes('timer'), 'accepted work keeps its countdown chip');
  assert.doesNotMatch(accepted.chip.text, /starts on accept/, 'the clock already started');

  const absolute = missionTimePacing(
    { type: 'cargo_delivery', deadline_s: 8200, duration_s: 7200, distance: 5000, params: { taskTime: 20 } },
    stateWith({ shipSpeed: 300 }),
  );
  assert.doesNotMatch(absolute.chip.text, /starts on accept/, 'an absolute deadline is already anchored');

  const displayOnly = missionTimePacing(
    { type: 'cargo_delivery', time_limit_s: 7200, distance: 5000, params: { taskTime: 20 } },
    stateWith({ shipSpeed: 300 }),
  );
  assert.doesNotMatch(displayOnly.chip.text, /starts on accept/, 'time_limit_s alone mints no accept deadline');

  assert.equal(missionTimePacing({ type: 'cargo_delivery', params: {} }, stateWith({ shipSpeed: 300 })), null,
    'untimed work has no deadline chip');
  assert.equal(missionTimePacing(
    { type: 'cargo_delivery', time_limit_s: 0, duration_s: 0, params: {} }, stateWith({ shipSpeed: 300 })), null,
    'a zero window is untimed');
});

function runWorld() {
  const sim = createSimulation({ seed: 4242, systems: [chronicler] });
  sim.state.mode = 'flight'; sim.state.meta.createdAt = 'shift-smallui-4242';
  sim.state.world.currentSectorId = 'sector_helios'; sim.state.playerId = 1;
  const record = (id, tick) => {
    sim.state.tick = tick; sim.state.simTime = tick / 60;
    sim.bus.emit('entity:killed', { id, victimId: id, victimName: `Gull ${id}`, killerId: 1, killerName: 'You',
      cause: 'kinetic', pos: { x: 12, z: 30 } });
    sim.registry.get('chronicler').update(1 / 60, sim.state);
  };
  record(7, 600); record(8, 1200);
  return sim;
}

test('SHIFT-48: the journal line leads with the last action; narrative text is unchanged', () => {
  const { state } = runWorld(), before = JSON.stringify(state.chronicler);
  const entries = logbookEntries(state);
  assert.equal(entries.length, 2);
  assert.ok(entries[0].body.startsWith('You destroyed Gull 8'), `latest action leads, got ${entries[0].body}`);
  assert.ok(entries[1].body.startsWith('You destroyed Gull 7'), 'the earlier action leads its own line');
  assert.match(entries[0].body, /· \d+ sim-minutes? ago$/, 'the when trails as a suffix');
  assert.doesNotMatch(entries[0].body, /^\d+ sim-/, 'the when no longer leads');

  // The sim-facing sentence is untouched: recallText still speaks when-first.
  assert.equal(
    recallText({ updatedAt: 0, radio: 'You destroyed Gull 8.' }, 120),
    '2 sim-minutes ago: You destroyed Gull 8.',
    'narrative recallText keeps its when-first shape for the sim event',
  );
  const views = state.chronicler.stories.map(buildStoryView).filter(Boolean)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const recalled = recallText(views[0], state.simTime);
  assert.match(recalled, /^\d+ sim-minutes? ago: You destroyed Gull 8/, 'the event text still leads with the when');
  assert.ok(entries[0].body.startsWith(recalled.slice(recalled.indexOf(': ') + 2)),
    'the journal line is that same action, reordered in the projection only');
  assert.equal(JSON.stringify(state.chronicler), before, 'the projection never writes the archive');

  const opening = logbookEntries({});
  assert.equal(opening.length, 1, 'empty history keeps the single opening page');
  assert.ok(opening[0].body.startsWith('Your ship is here.'), 'no reorder invents a last action');
  assert.doesNotMatch(opening[0].body, /ago$/, 'no when suffix without a deed');
});

#!/usr/bin/env node
// Follow the live first-dock guide through the same remedy resolver as Departure Check.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { firstUseLine } from '../src/onboarding/firstUse.js';
import { firstDockHandoffVisible, firstDockHandoffSteps } from '../src/ui/station/stationDepartureModel.js';
import { departureChipIntent } from '../src/ui/station/stationApp.js';

const state = {
  onboarding: { active: true, beatDoneAt: {} },
  missions: { active: [] },
  player: { cargo: { capVolume: 80, items: {}, usedVolume: 0 } },
  playerId: 1, entities: new Map([[1, { hull: 100, hullMax: 100 }]]),
  fuel: { current: 100, max: 100 },
};
const step = key => firstDockHandoffSteps(state).find(row => row.key === key);
const visible = () => firstDockHandoffVisible(state, 'station_helios');
assert.equal(visible(), true);
assert.equal(step('hold').done, true);
assert.equal(step('hold').tradeMode, null, 'empty hold cannot offer a sale');
assert.match(step('hold').title, /no cargo/i);
assert.match(firstUseLine('firstHub'), /docked/i);

state.onboarding.beatDoneAt.dock = 0;
state.missions.active.push({ id: 'm47a', status: 'active', storyTag: 'campaign47a:b0:recovery' });
assert.equal(visible(), true, 'the installed 47-A is not a desk job');
assert.equal(step('missions').done, false);
assert.match(step('missions').title, /Kessler/);
const board = departureChipIntent(step('missions'));
assert.equal(board.destination, 'contracts');
assert.deepEqual(board.options, { focusSurface: 'board' });
state.missions.active.push({ id: 'desk', status: 'active' });
assert.equal(step('missions').done, true);
assert.equal(visible(), false);
state.missions.active = [];
state.onboarding.beatDoneAt.ticket = 0;
assert.equal(visible(), false, 'the opening choice also ends the handoff');
state.fuel.current = 10;
assert.equal(departureChipIntent(step('departure')).service, 'refuel');

const app = readFileSync(new URL('../src/ui/station/stationApp.js', import.meta.url), 'utf8');
assert.match(app, /firstDockHandoffVisible\(state\(\), stationId\(\)\)/);
assert.match(app, /followRemedy\(next, 'guide'\)/);
assert.match(app, /navigate\(intent.destination, intent.options\)/);
assert.match(app, /data-handoff-dismiss[\s\S]*?aria-label=/);
assert.match(app, /screenMemory\.set\('station', \{ firstDockHandoffDismissed: true \}\)/);
console.log('First dock handoff OK');

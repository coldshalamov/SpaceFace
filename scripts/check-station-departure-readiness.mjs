// Guards the live station departure readiness contract.
// The Undock tile is non-blocking UI, but it must keep reading live mission/cargo/fuel/hull state.
//
// Coverage: the pure departure model computes the READY/CHECK/RISK summary and chips from live
// sim state (behavior), and the live "Orbital Command" shell (src/ui/station/stationApp.js)
// paints that summary onto the Undock control, opens the Departure Check for a non-ready launch,
// and keeps undock reachable ("Launch Anyway") — committed through the canonical bus event.
// Source-matching runs on comment-stripped source so a block-commented read cannot satisfy it.
import assert from 'node:assert/strict';
import { registerRootHudTasks } from '../src/ui/hudRates.js';
import { departureChipIntent } from '../src/ui/station/stationApp.js';
import { stationExitNeedsConfirm } from '../src/ui/station/stationHubModel.js';
import { readFileSync } from 'node:fs';

import {
  departureReadinessChips,
  departureReadinessSummary,
} from '../src/ui/station/stationDepartureModel.js';

const appSource = readFileSync(new URL('../src/ui/station/stationApp.js', import.meta.url), 'utf8');


function stripJsComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

const app = stripJsComments(appSource);

assert.equal(typeof departureReadinessSummary, 'function',
  'station departure model must export its pure summary contract for behavioral verification');
assert.equal(typeof departureReadinessChips, 'function',
  'station departure model must export its pure chip projection for behavioral verification');

// ── 1) Summary contract: exact visual label + semantic Undock name ──────────
const readySummary = departureReadinessSummary([
  { kind: 'ok', label: 'Track', text: 'Contract plotted' },
  { kind: 'ok', label: 'Hold', text: '12u free' },
  { kind: 'ok', label: 'Fuel', text: '100%' },
  { kind: 'ok', label: 'Hull', text: '100%' },
]);
assert.deepEqual(readySummary, {
  state: 'ready',
  status: 'READY',
  label: '⏏ UNDOCK · READY',
  title: 'Departure Check: READY. Tracked work, cargo, fuel, and hull look serviceable.',
  accessibleLabel: 'Undock. Departure Check: READY. Tracked work, cargo, fuel, and hull look serviceable.',
}, 'READY departure summary must preserve the visual label and expose a semantic Undock name with readiness detail');

const checkSummary = departureReadinessSummary([
  { kind: 'warn', label: 'Fuel', text: '32%' },
]);
assert.equal(checkSummary.label, '⏏ UNDOCK · CHECK', 'CHECK must retain the exact visual Undock label');
assert.equal(checkSummary.accessibleLabel, `Undock. ${checkSummary.title}`,
  'CHECK accessible name must begin with Undock and include the live warning explanation');
assert.match(checkSummary.accessibleLabel, /^Undock\. Departure Check: CHECK\. Fuel: 32%\./,
  'CHECK accessible name must expose its current readiness detail');

const riskSummary = departureReadinessSummary([
  { kind: 'bad', label: 'Hull', text: '12%' },
]);
assert.equal(riskSummary.label, '⏏ UNDOCK · RISK', 'RISK must retain the exact visual Undock label');
assert.equal(riskSummary.accessibleLabel, `Undock. ${riskSummary.title}`,
  'RISK accessible name must begin with Undock and include the live risk explanation');
assert.match(riskSummary.accessibleLabel, /^Undock\. Departure Check: RISK\. Hull: 12%\./,
  'RISK accessible name must expose its current readiness detail');
console.log('ok    summary: READY/CHECK/RISK keep exact Undock label + accessible explanation');

// ── 2) Chips read live state: dropping fuel flips the same docked state to RISK ──
function readyState() {
  const player = { hull: 100, hullMax: 100 };
  return {
    ui: {
      docked: true,
      dockedStationId: 'station_helios',
      trackedMissionId: 'mission_ready',
    },
    missions: {
      active: [{ id: 'mission_ready', status: 'active', title: 'Helios Run', type: 'cargo_delivery' }],
    },
    player: {
      credits: 12000,
      cargo: { usedVolume: 2, capVolume: 20, items: { cmdty_ore: 2 } },
    },
    fuel: { current: 100, max: 100 },
    playerId: 'player',
    entities: new Map([['player', player]]),
    nav: { waypoint: { kind: 'mission', missionId: 'mission_ready', label: 'Helios Gate' } },
  };
}

{
  const before = departureReadinessSummary(departureReadinessChips(readyState()));
  assert.equal(before.state, 'ready', 'fixture must read READY from live tracked+supplied state');

  const risky = readyState();
  risky.fuel.current = 10;
  const after = departureReadinessSummary(departureReadinessChips(risky));
  assert.notEqual(after.state, before.state,
    'live fuel dropping below the bad threshold must flip departure readiness');
  assert.equal(after.state, 'risk', 'fuel at 10% must paint RISK before undock');
  assert.match(after.title, /Fuel: 10%/, 'the risk explanation must name the failing surface');
  console.log(`ok    live state: departure readiness flips ${before.state} → ${after.state} when fuel drops`);
}

// ── 3) The live shell paints the summary and keeps undock reachable ──────────
assert.match(app, /chips = departureReadinessChips\(s\)/,
  'the docked shell must compute departure chips from live state');
assert.match(app, /sum = departureReadinessSummary\(chips\)/,
  'the docked shell must summarize departure readiness for the Undock command');
assert.match(app, /launchEl\.setAttribute\('data-state', depState\)/,
  'Undock command must expose its readiness state for styling and inspection');
assert.match(app, /launchEl\.setAttribute\('aria-label', `Undock\. \$\{dep\.title\}`\)/,
  'Undock command must consume the behaviorally verified accessible departure label');
assert.match(app, /if \(dep\.state !== 'ready' \|\| trial\) \{ openDeparturePop\(trial\); return false; \}/,
  'launching while not ready must open the Departure Check instead of stranding the player');
assert.match(app, /data-pop-launch/,
  'the Departure Check must keep a visible Launch Anyway control');
assert.match(app, /if \(ev\.target\.closest\('\[data-pop-launch\]'\)\) \{ closePop\(\); commitUndock\(\); \}/,
  'Launch Anyway must commit the canonical undock');
assert.match(app, /function commitUndock\([^)]*\) \{\s*if \(ctx && ctx\.bus\) ctx\.bus\.emit\('dock:undocked', \{ committed: true, intent: 'explicit', source: 'sx-dock'/,
  'committed departure emits the single canonical dock:undocked');
assert.equal(stationExitNeedsConfirm('implicit', 'ready', false), true);
assert.equal(stationExitNeedsConfirm('explicit', 'risk', false), true);
assert.equal(stationExitNeedsConfirm('explicit', 'risk', true), false);
console.log('ok    live shell: Undock reads live readiness, Departure Check + Launch Anyway reachable');

// ── 4) Readiness stays live: refresh re-renders the tile from current state ──
const tasks = new Map(), refreshes = [];
const manager = { isOpen: () => true,
  getActiveScreenDef: () => ({ refresh: (ctx, options) => refreshes.push([ctx, options]) }) };
const ctx = { state: readyState() };
registerRootHudTasks({ ctx, screenManager: manager,
  hud: { frameTasks: { register: (id, run) => tasks.set(id, run) } } });
tasks.get('open-screen')();
manager.isOpen = () => false;
tasks.get('open-screen')();
assert.deepEqual(refreshes, [[ctx, { periodic: true }]], 'refresh only the open screen');
assert.match(app, /function refresh\(_nextCtx, options = \{\}\) \{\s*if \(!shown\) return;[^}]*renderStatus\(\);/,
  'visible station refresh repaints vitals and Undock status');
console.log('ok    liveness: shell refresh repaints Undock readiness from live state each heartbeat');

// Exercise the actual remedies instead of matching the words in each chip.
const ship = readyState();
const remedy = label => departureChipIntent(departureReadinessChips(ship).find(c => c.label === label));
ship.fuel.current = 10;
assert.equal(remedy('Fuel').destination, 'concourse');
assert.equal(remedy('Fuel').service, 'refuel');
ship.entities.get(ship.playerId).hull = 10;
assert.equal(remedy('Hull').service, 'repair');
ship.nav.waypoint = null;
ship.ui.trackedMissionId = null;
assert.deepEqual(remedy('Track'), { screen: 'missionLog' });
ship.missions.active = [];
assert.equal(remedy('Track').destination, 'contracts');
ship.nav.waypoint = { kind: 'trade', commodityId: 'cmdty_fuel_cells', stationId: 'station_helios' };
assert.deepEqual(remedy('Route').options, { tradeMode: 'buy', commodityId: 'cmdty_fuel_cells' });

// ── 6) Live station services resolve from the docked station record ────────
assert.match(app, /function resolveStation\(ctx\)/,
  'the live station shell must resolve the docked station before rendering vitals');
assert.match(app, /const id = ctx && ctx\.state && ctx\.state\.ui && ctx\.state\.ui\.dockedStationId/,
  'the live station shell must read the authoritative docked station id');
assert.match(app, /const rec = id && STATION_REC\.get\(id\)/,
  'the live station shell must resolve services from the docked station record');
assert.match(app, /services: Array\.isArray\(s\.services\) \? s\.services\.slice\(\) : \[\]/,
  'the live station shell must carry the station service list into its vital controls');

console.log('Station departure readiness OK - tracked objective, trade route, hold, fuel, and hull are visible before undock.');

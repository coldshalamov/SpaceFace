// PLAY-YARD-ALARM: an old, rich claim raises one alarm per sector visit, 300 s
// beats only. Fly to the rock and the fight starts; stay away 45 s and the
// yard's turrets or the raiders settle it through yard:raidLost; dock, jump or
// a full spawn budget costs nothing. A save made mid-alarm loads quiet.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { DRILL_CONST } from '../src/systems/drill.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { save } from '../src/save/saveSystem.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { asteroidSites, makeSiteRecord } from '../src/systems/asteroidSites.js';
import { claims } from '../src/systems/claims.js';
import { combat } from '../src/systems/combat.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { yardWorth } from '../src/systems/yardRaid.js';
import { registerWorldBeats } from '../src/ui/worldNewsBeats.js';
import { createAlerts } from '../src/ui/alerts.js';
import { createStage } from '../src/ui/stage.js';
import { buildClaimOwnershipMarkers } from '../src/ui/chart/chartScreen.js';
import { renderFieldArchitectWorkspace } from '../src/ui/fieldBuild/fieldArchitectPanels.js';
import { buildFieldArchitectViewModel } from '../src/ui/fieldBuild/fieldBuildMode.js';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';

const REFINED = 'cmdty_refined_metals';
const SECTOR = 'sector_io_reach';
const LOSS_LINE = 'Jumpers took 38 Refined Metals. Smelter is off for now.';
const HELD_LINE = 'Raiders came. The turrets sent them home.';

// Live sim, one anchored claim (Spike + Smelter, no Drill so nothing produces
// into the store), pilot parked 10,000 WU from the rock. Worth is machines
// (2 x 400 cr) plus the refined stock at base price.
function alarmClaim({ refined = 9 } = {}) {
  const sim = createSimulation({
    seed: 47,
    systems: [combat, spawnBudget, encounterDirector, aftermathWrecks, asteroidSites, claims, save],
  });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = SECTOR;
  const pos = sectorLocalToGlobalForSector({ x: 2000, z: -1200 }, SECTOR);
  const rock = sim.spawn({ type: 'asteroid', pos, radius: 90, data: { siteId: 'claim_7' } });
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: pos.x + 300, z: pos.z }, radius: 8, hull: 200, hullMax: 200,
    data: { defId: 'ship_kestrel', fittings: [] },
  });
  state.playerId = player.id;
  const site = makeSiteRecord({ id: 'claim_7', asteroidId: rock.id, sectorId: SECTOR, createdT: 0 });
  site.anchored = true;
  site.anchor = { x: pos.x - 1500, z: pos.z, radius: 90 };
  site.machines.push({ id: 'core', defId: 'sm_massline_core', col: 14, row: 1 });
  site.machines.push({ id: 'smelter', defId: 'sm_refinery', col: 7, row: 5, mode: 'sr_smelt_iron' });
  const allCells = Array.from({ length: DRILL_CONST.COLS * DRILL_CONST.ROWS }, (_, i) => i);
  site.laneStores.push({ cells: allCells, store: refined > 0 ? { [REFINED]: refined } : {} });
  state.sites = { ...state.sites, byId: { [site.id]: site }, order: [site.id] };
  const saver = sim.registry.get('save');
  const snapshot = JSON.parse(JSON.stringify(saver.serialize('quick')));
  assert.equal(saver.loadEnvelope(snapshot), true, 'harness save loads');
  state.entities.get(state.playerId).pos.x += 10000;

  const alerts = [];
  const lost = [];
  sim.bus.on('alert', (p) => alerts.push(p));
  sim.bus.on('yard:raidLost', (p) => lost.push(p));
  const siteNow = () => state.sites.byId.claim_7;
  return {
    sim, state, saver, alerts, lost, siteNow,
    sites: sim.registry.get('asteroidSites'),
    director: sim.registry.get('encounterDirector'),
    rockNow: () => state.entities.get(siteNow().asteroidId),
    pilotNow: () => state.entities.get(state.playerId),
    // The first production tick re-homes the seeded lane onto the machines'
    // own networks, so the pile may sit in any lane: sum them all.
    stock: () => {
      const s = siteNow();
      let n = s.exportBuffer?.[REFINED] || 0;
      for (const lane of s.laneStores || []) n += lane.store?.[REFINED] || 0;
      return n;
    },
    ledgerTexts: () => siteNow().ledger.map((e) => e.text),
    worth: () => yardWorth(siteNow()),
    ageClaim: (ageS) => {
      const s = siteNow();
      s.createdT = state.simTime - ageS;
      delete s.lastRaidAt;
    },
  };
}

// One sim second per sites update, the cadence byte-for-byte the live route
// steps the alarm on. The director ticks only where a test calls runTicks.
function stepSeconds(h, seconds) {
  for (let i = 0; i < seconds; i++) {
    h.state.simTime += 1;
    h.state.tick += 1;
    h.sites.update(1, h.state);
  }
}

const raises = (h) => h.alerts.filter((a) => a.key === 'yard-alarm' && a.action !== 'clear');
const clears = (h) => h.alerts.filter((a) => a.key === 'yard-alarm' && a.action === 'clear').length;

// Drive to the first beat and assert the alarm is live; returns after raising.
// The beat lands one second past 300 in this harness: the memory initializes
// on the first step (simTime already advanced to 1), so nextCheckT is 301.
function raiseAlarm(h) {
  stepSeconds(h, 301);
  assert.equal(raises(h).length, 1, 'one alarm raised at the beat');
  assert.equal(h.siteNow().alarmUntil, h.state.simTime + 45, 'the saved trace is set');
}

test('a claim worth 1,600 and 900 s old raises one alarm at the next 300 s beat, and no second one that visit', (t) => {
  const h = alarmClaim({ refined: 9 });
  t.after(() => h.sim.dispose());
  assert.ok(h.worth() >= 1500 && h.worth() < 6000, `worth ${h.worth()} sits in the Knock Knock band`);
  h.ageClaim(900);

  stepSeconds(h, 300);
  assert.equal(raises(h).length, 0, 'nothing before the beat');
  assert.equal(h.siteNow().alarmUntil, undefined);

  stepSeconds(h, 1);
  assert.equal(raises(h).length, 1, 'one alarm at the 300 s beat');
  assert.deepEqual(raises(h)[0], {
    key: 'yard-alarm', sev: 'warn', text: 'Raiders at Claim 7.', ttl: Infinity, barS: 45,
  });
  assert.equal(h.siteNow().alarmUntil, h.state.simTime + 45);

  // Stay away: the window runs out, then the next beat passes with no re-raise.
  stepSeconds(h, 45);
  assert.equal(h.lost.length, 1, 'the unanswered alarm settled as a loss');
  stepSeconds(h, 256);
  assert.equal(raises(h).length, 1, 'no second alarm in the same sector visit');
});

test('arriving within 1,200 WU starts Knock Knock once and clears the alarm', (t) => {
  const h = alarmClaim({ refined: 9 });
  t.after(() => h.sim.dispose());
  h.ageClaim(900);
  raiseAlarm(h);

  const rock = h.rockNow();
  const pilot = h.pilotNow();
  pilot.pos.x = rock.pos.x + 1100;
  pilot.pos.z = rock.pos.z;
  stepSeconds(h, 1);

  assert.equal(h.siteNow().alarmUntil, undefined, 'the fight owns it from here');
  assert.ok(clears(h) >= 1, 'the strip cleared');
  assert.equal(h.lost.length, 0, 'arriving is never charged as a loss');

  h.sim.runTicks(240); // staging breath passes, the crew spawns
  const live = Object.values(h.state.encounterDirector.live || {}).find((l) => l.script === 'yardRaid');
  assert.ok(live, 'the yard raid is live');
  assert.equal(Object.keys(live.data.slotById || {}).length, 4, 'one reaver and three wasps');
  assert.equal(h.siteNow().yardRaid?.roundId, 'yard_knock_knock');
});

test('45 s away takes a fifth, writes the ledger, and lists the loss on the dock card', (t) => {
  const h = alarmClaim({ refined: 190 });
  t.after(() => h.sim.dispose());
  registerWorldBeats((name, fn) => h.sim.bus.on(name, fn), h.state);
  h.ageClaim(900);
  raiseAlarm(h);

  stepSeconds(h, 45);

  assert.equal(h.stock(), 152, '190 - a fifth (38) = 152 left');
  assert.equal(h.lost.length, 1, 'yard:raidLost emitted once');
  assert.deepEqual(h.lost[0], { siteId: 'claim_7', roundId: 'yard_knock_knock' });
  assert.ok(h.ledgerTexts().includes(LOSS_LINE), 'the ledger names the cost');
  assert.equal(h.siteNow().alarmUntil, undefined, 'every ending clears the trace');
  assert.equal(h.siteNow().lastRaidAt, h.state.simTime, 'the cooldown clock starts');
  assert.ok(h.alerts.some((a) => a.key === 'yard-lost' && a.sev === 'warn'
    && a.text === 'They got to Claim 7. Ledger has it.'), 'the lost alert speaks');
  assert.ok((h.state.worldNews?.dockLines || []).includes('Raiders got to Claim 7 and helped themselves.'),
    'the next dock card carries the loss');
});

test('two turrets take nothing: the raiders are sent home and the ledger says so', (t) => {
  const h = alarmClaim({ refined: 190 });
  t.after(() => h.sim.dispose());
  h.siteNow().defenses.push({ id: 'tur1', kind: 'turret' }, { id: 'tur2', kind: 'turret' });
  h.ageClaim(900);
  raiseAlarm(h);

  stepSeconds(h, 45);

  assert.equal(h.stock(), 190, 'nothing taken');
  assert.equal(h.lost.length, 0, 'no loss event');
  assert.ok(h.ledgerTexts().includes(HELD_LINE), 'the ledger says the turrets held');
  assert.ok(h.alerts.some((a) => a.key === 'yard-held' && a.text === HELD_LINE), 'the held alert speaks');
  assert.equal(h.siteNow().lastRaidAt, h.state.simTime, 'a held defence still starts the cooldown');
});

test('a pilot with the builder skill loses a tenth instead of a fifth', (t) => {
  const h = alarmClaim({ refined: 190 });
  t.after(() => h.sim.dispose());
  h.state.player.pilot = { nodes: ['builder_foreman'], points: {} };
  h.ageClaim(900);
  raiseAlarm(h);

  stepSeconds(h, 45);

  assert.equal(h.stock(), 171, '190 - a tenth (19) = 171 left');
  assert.equal(h.lost.length, 1);
});

// The live route: the station or game-over screen freezes the sim the moment the
// pilot docks or dies, so no step ever sees it. The event itself has to end the alarm.
for (const [deed, event, payload] of [
  ['docking', 'dock:docked', { stationId: 'station_io' }],
  ['dying', 'player:death', {}],
]) {
  test(`${deed} mid-alarm drops it in silence at no cost, even with the sim frozen`, (t) => {
    const h = alarmClaim({ refined: 190 });
    t.after(() => h.sim.dispose());
    h.ageClaim(900);
    raiseAlarm(h);
    const clearedBefore = clears(h);

    h.sim.bus.emit(event, payload);
    h.state.timeScale = 0;
    h.sites.update(1, h.state);

    assert.equal(h.siteNow().alarmUntil, undefined, 'the trace goes at once');
    assert.equal(clears(h), clearedBefore + 1, 'and the strip with it');

    // Back in flight, long after the window would have closed.
    h.sim.bus.emit('dock:undocked', {});
    h.state.timeScale = 1;
    stepSeconds(h, 60);

    assert.equal(h.stock(), 190, 'nothing taken');
    assert.equal(h.lost.length, 0, 'no loss event');
    assert.equal(h.siteNow().lastRaidAt, undefined, 'no cooldown charged');
  });
}

test('jumping sector mid-alarm drops it in silence at no cost', (t) => {
  const h = alarmClaim({ refined: 190 });
  t.after(() => h.sim.dispose());
  h.ageClaim(900);
  raiseAlarm(h);

  h.state.world.currentSectorId = 'sector_nowhere';
  stepSeconds(h, 60);

  assert.equal(h.stock(), 190, 'nothing taken');
  assert.equal(h.lost.length, 0, 'no loss event');
  assert.equal(h.siteNow().alarmUntil, undefined, 'the trace is cleared');
  assert.equal(h.siteNow().lastRaidAt, undefined, 'no cooldown charged');
});

test('arriving to a full spawn budget drops the alarm in silence, never a loss', (t) => {
  const h = alarmClaim({ refined: 190 });
  t.after(() => h.sim.dispose());
  h.ageClaim(900);
  raiseAlarm(h);

  h.state.spawnBudget.used = h.state.spawnBudget.max;
  const rock = h.rockNow();
  const pilot = h.pilotNow();
  pilot.pos.x = rock.pos.x + 1100;
  pilot.pos.z = rock.pos.z;
  stepSeconds(h, 1);

  assert.equal(h.siteNow().alarmUntil, undefined, 'the alarm is dropped');
  assert.equal(h.siteNow().yardRaid, undefined, 'no fight started');
  assert.equal(h.lost.length, 0, 'a refused start is never a loss');

  stepSeconds(h, 60);
  assert.equal(h.stock(), 190, 'nothing taken');
  assert.equal(h.lost.length, 0);
});

test('a claim worth 1,400 raises nothing', (t) => {
  const h = alarmClaim({ refined: 6 });
  t.after(() => h.sim.dispose());
  assert.ok(h.worth() >= 1200 && h.worth() < 1500, `worth ${h.worth()} sits under the line`);
  h.ageClaim(900);

  stepSeconds(h, 301);

  assert.equal(raises(h).length, 0);
  assert.equal(h.siteNow().alarmUntil, undefined);
});

test('a claim 800 s old raises nothing', (t) => {
  const h = alarmClaim({ refined: 9 });
  t.after(() => h.sim.dispose());
  h.ageClaim(499); // 800 s old by the first beat

  stepSeconds(h, 301);

  assert.equal(raises(h).length, 0);
  assert.equal(h.siteNow().alarmUntil, undefined);
});

test('a pilot already in a fight raises nothing', (t) => {
  const h = alarmClaim({ refined: 9 });
  t.after(() => h.sim.dispose());
  h.ageClaim(900);
  h.state.encounterDirector.live = { dummy: { id: 'dummy', script: 'other' } };

  stepSeconds(h, 301);

  assert.equal(raises(h).length, 0);
  assert.equal(h.siteNow().alarmUntil, undefined);
});

test('a save made mid-alarm loads quiet', (t) => {
  const h = alarmClaim({ refined: 9 });
  t.after(() => h.sim.dispose());
  h.ageClaim(900);
  raiseAlarm(h);

  const snapshot = JSON.parse(JSON.stringify(h.saver.serialize('quick')));
  assert.equal(h.saver.loadEnvelope(snapshot), true, 'the mid-alarm save loads');
  assert.equal(h.siteNow().alarmUntil, undefined, 'the load deletes the trace');

  stepSeconds(h, 60);
  assert.equal(raises(h).length, 1, 'no alarm resumes after the load');
  assert.equal(h.lost.length, 0, 'and nothing is charged');
});

// The alarm's memory lives on the running system, not in the save. A load that
// winds the clock back must not leave it waiting for the thrown-away run.
test('loading an older save: the alarm works again from its next beat', (t) => {
  const h = alarmClaim({ refined: 9 });
  t.after(() => h.sim.dispose());

  // Claim built at sim time 0: still too young at the 600 s beat.
  stepSeconds(h, 900);
  assert.equal(raises(h).length, 0);
  const older = JSON.parse(JSON.stringify(h.saver.serialize('quick')));

  // The run that gets thrown away: an alarm at 901, docked out of it, then most of an hour.
  stepSeconds(h, 1);
  assert.equal(raises(h).length, 1);
  (h.state.player.flags ??= {}).docked = true;
  stepSeconds(h, 3000);
  const oldSites = h.state.sites;

  assert.equal(h.saver.loadEnvelope(older), true, 'the older save loads');
  assert.ok(h.state.simTime < 901, 'the load winds the clock back');
  assert.ok(h.state.sites !== oldSites, 'the load replaces the sites tree');
  assert.ok(!h.state.player.flags?.docked, 'the older save is in flight');

  stepSeconds(h, 300);
  assert.equal(raises(h).length, 1, 'a fresh visit: nothing before its first beat');
  stepSeconds(h, 1);
  assert.equal(raises(h).length, 2, 'the next beat raises, on the loaded clock');
});

test('loading an older save mid-alarm drops the live alarm on the first step', (t) => {
  const h = alarmClaim({ refined: 9 });
  t.after(() => h.sim.dispose());

  stepSeconds(h, 900);
  const older = JSON.parse(JSON.stringify(h.saver.serialize('quick')));
  stepSeconds(h, 41); // raised at 901, still ringing at 941
  assert.equal(raises(h).length, 1);
  const clearedBefore = clears(h);

  assert.equal(h.saver.loadEnvelope(older), true, 'the older save loads');
  stepSeconds(h, 1);

  assert.equal(clears(h), clearedBefore + 1, 'the alarm is dropped at once');
  stepSeconds(h, 60);
  assert.equal(h.lost.length, 0, 'and never charged');
});

// The shared stub DOM, installed for one test.
function installDom(t) {
  const prior = globalThis.document;
  t.after(() => { if (prior === undefined) delete globalThis.document; else globalThis.document = prior; });
  const doc = globalThis.document = fakeDom();
  const make = doc.createElement;
  doc.createElement = (tag) => {
    const node = make(tag);
    node.removeChild = (child) => { node.children.splice(node.children.indexOf(child), 1); child.parentNode = null; return child; };
    node.animate = () => (node.playing = {
      playState: 'running',
      pause() { this.playState = 'paused'; },
      play() { this.playState = 'running'; },
      cancel() { this.playState = 'idle'; },
    });
    return node;
  };
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  return doc;
}

// The real HUD seats one banner pill at a time through the Stage, so the alarm has
// to take that seat from a standing warning, keep it, and get it back.
test('the alarm has a face: the one banner seat, a time bar and a chart mark, all gone on docking', (t) => {
  const doc = installDom(t);
  const root = doc.createElement('div');
  root.id = 'ui-root';
  doc.head.appendChild(root);
  const lane = doc.createElement('div');
  lane.id = 'alerts';
  root.appendChild(lane);
  const h = alarmClaim({ refined: 9 });
  t.after(() => h.sim.dispose());
  const stage = createStage({ bus: h.sim.bus, state: h.state });
  t.after(() => stage.destroy());
  createAlerts({ bus: h.sim.bus, state: h.state, registry: h.sim.registry, stage });
  const onScreen = (words) => findAll(doc.head,
    (n) => n.className.startsWith('sf-alert ') && n.textContent.includes(words))[0];
  const marks = () => buildClaimOwnershipMarkers(h.state, SECTOR).filter((m) => m.kind === 'yard-alarm');
  assert.equal(marks().length, 0);

  h.sim.bus.emit('site:machineStatus', { siteId: 'claim_7', machineId: 'smelter', state: 'backlogged' });
  assert.ok(onScreen('Output blocked'), 'a standing warning already holds the seat');

  h.ageClaim(900);
  raiseAlarm(h);

  const pill = onScreen('Raiders at Claim 7.');
  assert.ok(pill, 'the alarm is on screen');
  const bar = pill.children.find((c) => c.className === 'sf-alert__bar');
  assert.ok(bar, 'with the time bar');
  assert.equal(marks().length, 1, 'one raid mark');
  assert.equal(marks()[0].name, 'Claim 7');

  // The chart and the menus freeze the sim, so the bar holds with it.
  h.sim.bus.emit('sim:pause', {});
  assert.equal(bar.playing.playState, 'paused');
  h.sim.bus.emit('sim:resume', {});
  assert.equal(bar.playing.playState, 'running');

  // A danger line borrows the seat; the alarm comes back ahead of the older warning.
  h.sim.bus.emit('voice:surface', { id: 'alert:taking-fire', channel: 'alert', priority: 2, kind: 'danger', text: 'TAKING FIRE', ttl: 2 });
  assert.ok(!onScreen('Raiders at Claim 7.'), 'danger speaks first');
  h.sim.bus.emit('voice:clear', { id: 'alert:taking-fire' });
  assert.ok(onScreen('Raiders at Claim 7.'), 'then the alarm again');

  h.sim.bus.emit('dock:docked', { stationId: 'station_io' });

  assert.ok(!onScreen('Raiders at Claim 7.'), 'the pill comes down');
  assert.equal(marks().length, 0, 'and the mark');
});

test('an old save stops teaching the deleted belt raid rule, and the Charter tab says what raids do', (t) => {
  const h = alarmClaim({ refined: 9 });
  t.after(() => h.sim.dispose());
  // What a save written under the belt-wide check carries.
  h.state.sites.empire.raidStatus = {
    lastCheckT: 360, pressure: 55, mitigated: 1, losses: 2,
    lastMessage: 'Raiders took 12 units from your worst-guarded rock.',
  };
  const old = JSON.stringify(h.saver.serialize('quick'));
  assert.ok(old.includes('worst-guarded'), 'the save carries the stale record');

  assert.equal(h.saver.loadEnvelope(JSON.parse(old)), true);
  assert.deepEqual(h.state.sites.empire.raidStatus,
    { lastCheckT: 0, pressure: 0, mitigated: 0, losses: 0, lastMessage: null });

  const doc = installDom(t);
  const vm = buildFieldArchitectViewModel({ state: h.state, siteSys: h.sites, activeTab: 'charters' });
  const inspector = doc.createElement('div');
  inspector.replaceChildren = () => { inspector.textContent = ''; };
  renderFieldArchitectWorkspace({ inspector, vm, sys: h.sites, callbacks: {} });
  const text = inspector.textContent;
  assert.match(text, /45 seconds to get there and fight/);
  assert.match(text, /2 turrets on that claim send them home/);
  assert.match(text, /up to a fifth of its stock .* for 10 minutes/);
  assert.doesNotMatch(text, /test this belt|draws no raiders|worst-guarded|Guard, of what/);
});

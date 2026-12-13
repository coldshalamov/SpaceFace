// SHIFT-61 — the customs receipt names the authority that holds the station (or, out in a lane, the
// faction of the live patrol that read the hold), and never a borrowed one.
//
// The receipt that paints the law card after a patrol pre-scan submit used to read only the station
// ("HELIOS STATION"), so the player never learned who had just read their manifest. It now leads
// with the authority that holds that station. A receipt with no station and no live patrol, or a station
// the sector table does not know, names no authority: nothing here remembers the last faction shown.
// The receipt is the row the real lawSecurity records on `customs:submit`; the card is the real
// presenter, both on one bus. The first two tests hand the payload a station to prove the card given one;
// the live patrol scan files none, so the last four drive the real `patrolScan.choose` instead.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { ENCOUNTER_SCRIPTS } from '../src/systems/encounterScripts.js';
import { planEncounters } from '../src/systems/encounterDirector.js';
import { SECTORS } from '../src/data/sectors.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { createSectorLawPresenter, stationAuthority } from '../src/ui/sectorLawPresenter.js';

function makeEl() {
  return {
    id: '', className: '', hidden: false, textContent: '', innerHTML: '', dataset: {},
    style: {}, children: [], parentNode: null, attrs: {}, _slots: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
    removeAttribute(k) { delete this.attrs[k]; },
    querySelector(sel) {
      const m = sel.match(/data-k=(\w+)/);
      if (!m) return null;
      return this._slots[m[1]] || (this._slots[m[1]] = makeEl());
    },
    prepend(child) { this.children.unshift(child); child.parentNode = this; },
    appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
    removeChild(child) { this.children = this.children.filter((c) => c !== child); },
    remove() {},
  };
}

function harness(t) {
  const prevDoc = globalThis.document;
  const uiRoot = makeEl();
  const created = [];
  globalThis.document = {
    documentElement: { dataset: {} }, head: makeEl(), body: makeEl(),
    createElement: () => { const el = makeEl(); created.push(el); return el; },
    getElementById: (id) => (id === 'ui-root' ? uiRoot : (created.find((el) => el.id === id) || null)),
    querySelector: () => null,
  };
  const state = {
    meta: { seed: 4242 }, mode: 'flight', simTime: 100, tick: 6000, playerId: 'player', player: { credits: 5000 },
    ui: { docked: false }, world: { currentSectorId: 'sector_helios_prime', sectors: {} },
    entities: new Map(), entityList: [], settings: {},
  };
  const bus = createBus();
  const law = Object.create(lawSecurity);
  law.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  const presenter = createSectorLawPresenter({ state, bus });
  t.after(() => {
    presenter.destroy();
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  });
  const meta = () => presenter.el._slots.meta.textContent;
  let tick = 6000;
  const submit = (payload) => { state.tick = ++tick; state.simTime += 1; bus.emit('customs:submit', payload); };
  return { submit, meta, presenter, state, bus };
}

test('a customs receipt at an authored station leads with the authority that holds it', (t) => {
  const { submit, meta, presenter } = harness(t);
  submit({ factionId: 'faction_scn', patrolId: 'patrol-7', stationId: 'station_helios' });
  assert.equal(meta(), 'SOLAR CONCORD NAVY · HELIOS STATION');
  assert.match(presenter.el.attrs['aria-label'], /Authority Solar Concord Navy\./);

  submit({ factionId: 'faction_scn', patrolId: 'patrol-8', stationId: 'station_ceres' });
  assert.equal(meta(), 'DRIFT MINERS COLLECTIVE · CERES REFINERY', 'each station names its own holder');
});

test('a receipt with no station, or an unknown one, never borrows the last faction', (t) => {
  const { submit, meta, presenter } = harness(t);
  submit({ factionId: 'faction_scn', patrolId: 'patrol-7', stationId: 'station_helios' });
  assert.match(meta(), /^SOLAR CONCORD NAVY/);

  // Neutral space: the handler still defaults its bark to the Navy, but the receipt it files has no
  // station, so the card names no authority and shows the plain outside-jurisdiction line.
  submit({ patrolId: 'patrol-9' });
  assert.equal(meta(), 'OUTSIDE PROTECTED JURISDICTION');
  assert.doesNotMatch(presenter.el.attrs['aria-label'], /Authority/);

  // A dock the sector table does not know is named by its own id, with no authority in front.
  submit({ factionId: 'faction_scn', stationId: 'station_nowhere' });
  assert.equal(meta(), 'NOWHERE');
  assert.equal(stationAuthority('station_nowhere'), null);
  assert.equal(stationAuthority(null), null);
});

// ── The live route ─────────────────────────────────────────────────────────────────────────────────
// The only emitter of `customs:submit` is the patrol scan's submit choice (encounterScripts patrolScan
// .choose), and it sends `stationId: live.data.stationId || null`. The planner never stamps a station
// on a patrol scan, so the two tests above (which hand the payload a station) only prove what the card
// does GIVEN a station. What a player meets on the ordinary route is a customs receipt with no station:
// it must still say who read the manifest, from the live patrol, never from a default.

function plannedPatrolScans() {
  const found = [];
  for (const sector of SECTORS) {
    const zones = zonesForSector(sector.id);
    if (!zones.length) continue;
    for (let day = 0; day < 6; day += 1) {
      for (const item of planEncounters(4242, sector.id, day, zones)) {
        if (item.shapeId === 'patrol_scan') found.push(item);
      }
    }
  }
  return found;
}

function submitThroughPatrolScan(h, item, patrol) {
  const player = { id: 'player', alive: true, pos: { x: 0, z: 0 } };
  h.state.entities.set('player', player);
  if (patrol) h.state.entities.set(patrol.id, patrol);
  // Built the way makeEncounterLiveRecord builds it: data is a copy of the planned item's data.
  const live = {
    id: 'scan:1', phase: 'offer', factionId: item.factionId || null, vars: {},
    data: item.data && typeof item.data === 'object' ? { ...item.data } : {},
  };
  const d = {
    player: () => player,
    entsOf: () => (patrol ? [patrol] : []),
    emit: (event, payload) => h.bus.emit(event, payload),
    sectorSecurity: () => 1,
    rep() {}, say() {}, despawnAll() {}, resolve() {},
  };
  h.state.tick += 40;
  h.state.simTime += 1;
  ENCOUNTER_SCRIPTS.patrolScan.choose(d, live, h.state, 'submit');
  return live;
}

test('the planner never gives a patrol scan a station, so the live receipt names no station', () => {
  const scans = plannedPatrolScans();
  assert.ok(scans.length > 0, 'the planner does schedule patrol scans, or this test proves nothing');
  const withStation = scans.filter((item) => item.data && item.data.stationId);
  assert.deepEqual(withStation, [], 'a patrol scan item carries no station: customs:submit sends stationId null');
});

test('a patrol-scan submit names the live patrol\'s own faction beside the outside-jurisdiction line', (t) => {
  const h = harness(t);
  const item = plannedPatrolScans()[0];
  const live = submitThroughPatrolScan(h, item, { id: 'patrol-3', alive: true, factionId: 'faction_scn', pos: { x: 30, z: 0 } });
  assert.equal(live.data.stationId, undefined, 'the live record has no station to give');
  assert.equal(h.meta(), 'SOLAR CONCORD NAVY · OUTSIDE PROTECTED JURISDICTION');
  assert.match(h.presenter.el.attrs['aria-label'], /Authority Solar Concord Navy\./);
});

test('no live patrol, or one of no known faction, names no authority and never borrows the handler default', (t) => {
  const gone = harness(t);
  submitThroughPatrolScan(gone, plannedPatrolScans()[0], null);
  assert.equal(gone.meta(), 'OUTSIDE PROTECTED JURISDICTION', 'the patrol is out of the world: no authority to read');

  const stranger = harness(t);
  submitThroughPatrolScan(stranger, plannedPatrolScans()[0], { id: 'patrol-5', alive: true, factionId: 'faction_nobody', pos: { x: 30, z: 0 } });
  assert.equal(stranger.meta(), 'OUTSIDE PROTECTED JURISDICTION', 'an unknown faction is never shown');
  assert.doesNotMatch(stranger.presenter.el.attrs['aria-label'], /Authority/);
});

test('a station on the receipt still outranks the patrol faction, and other receipts read no patrol', (t) => {
  const h = harness(t);
  h.state.entities.set('patrol-3', { id: 'patrol-3', alive: true, factionId: 'faction_scn', pos: { x: 0, z: 0 } });
  h.submit({ factionId: 'faction_scn', patrolId: 'patrol-3', stationId: 'station_ceres' });
  assert.equal(h.meta(), 'DRIFT MINERS COLLECTIVE · CERES REFINERY', 'the holder of the station, not the patrol that read the hold');
  // A receipt that is not a customs scan never reads a patrol entity for its authority line.
  h.bus.emit('law:incidentReceipt', { cause: 'player_attack', outcome: 'retaliation_authorized', patrolId: 'patrol-3', stationId: null, text: 'x' });
  assert.equal(h.meta(), 'OUTSIDE PROTECTED JURISDICTION');
});

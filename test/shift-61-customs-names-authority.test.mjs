// SHIFT-61 — the customs receipt names the authority that holds the station, and a receipt with no
// station names none.
//
// The receipt that paints the law card after a patrol pre-scan submit used to read only the station
// ("HELIOS STATION"), so the player never learned who had just read their manifest. It now leads
// with the authority that holds that station. A receipt with no station, or one the sector table
// does not know, names no authority: nothing here remembers the last faction the card showed.
// The receipt is the row the real lawSecurity records on `customs:submit`; the card is the real
// presenter, both on one bus.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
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
  return { submit, meta, presenter, state };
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

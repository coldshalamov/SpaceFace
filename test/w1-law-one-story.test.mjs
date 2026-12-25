// W1-LAW-ONE-STORY — a ram is told as a ram, once, with who and how to clear it.
// Payloads are the shapes the game really emits: lawSecurity's `law:killedAdjudicated` and
// publicIncident() for `law:distressRaised`, factions.js's `faction:repChanged`, and heat.js's
// heatLastIncident record.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { createSectorLawPresenter, authorityIncidentReadout, incidentCauseLine } from '../src/ui/sectorLawPresenter.js';
import { createFloatingText } from '../src/ui/floatingText.js';
import { standingFoldLine } from '../src/ui/lawStandingFold.js';
import { wantedAlertText, wantedClearClause, wantedKindText } from '../src/ui/wantedReason.js';

function makeEl() {
  return {
    id: '', className: '', hidden: false, textContent: '', innerHTML: '', dataset: {},
    style: {}, children: [], parentNode: null, attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
    removeAttribute(k) { delete this.attrs[k]; },
    querySelector(sel) {
      const m = sel.match(/data-k=(\w+)/);
      if (!m) return null;
      return this._slots[m[1]] || (this._slots[m[1]] = makeEl());
    },
    _slots: {},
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
    documentElement: { dataset: {} },
    head: makeEl(),
    body: makeEl(),
    createElement: () => { const el = makeEl(); created.push(el); return el; },
    getElementById: (id) => (id === 'ui-root' ? uiRoot : (created.find((el) => el.id === id) || null)),
    querySelector: () => null,
  };
  const player = makeEntity({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 100, hullMax: 100 });
  player.id = 1;
  const victim = makeEntity({ type: 'ship', team: 2, pos: { x: 20, z: 0 }, hull: 50, hullMax: 50 });
  victim.id = 99;
  const state = {
    mode: 'flight', simTime: 100, tick: 6000, playerId: 1, ui: { docked: false },
    world: { currentSectorId: 'sector_helios_prime', sectors: {} },
    entities: new Map([[1, player], [99, victim]]), entityList: [player, victim],
    settings: { showDamageNumbers: true, gameplay: { damageNumbers: true } },
  };
  const bus = createBus();
  const toasts = [];
  bus.on('toast', (p) => toasts.push(p));
  const presenter = createSectorLawPresenter({ state, bus });
  const floating = createFloatingText({ state, bus, helpers: { worldToScreen: (pos) => ({ x: pos.x, y: pos.z, onScreen: true }) } });
  t.after(() => {
    presenter.destroy();
    if (floating && floating.destroy) floating.destroy();
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  });
  return { state, bus, toasts, presenter, root: presenter.el };
}

const slot = (root, key) => root._slots[key];

// What lawSecurity publishes for a witnessed, non-sustained collision kill (publishTruth).
const ramCharge = () => ({
  outcome: 'charged', victimEntityId: 99, victimStableId: 'ship:berth_hauler_4', victimClass: 'hauler',
  factionId: 'faction_free', witnessed: true, witnessCount: 2, witnessStableIds: ['a', 'b'],
  evidenceClass: 'direct', factionLawful: false, clearlyHostile: false,
  cause: 'ship_collision', surface: 'hull', playerCaused: true, impactLink: null,
  sustainedAssault: false, harmEvents: null, kind: 'reckless_kill', reportId: 'kill:ship:berth_hauler_4',
  stationId: 'station_helios', pos: { x: 20, z: 0 }, tick: 6000,
});

// publicIncident() of the distress _openIncident raises right after that charge (same tick).
const ramDistress = (extra = {}) => ({
  id: 'law:inc:1', stationId: 'station_helios', factionId: 'faction_scn',
  attackerId: 1, attackerGeneration: null, victimId: 99, victimGeneration: null, victimAnchor: null,
  cause: 'player_piracy', status: 'distress', outcome: null, responderIds: [],
  startedAt: 100, dispatchAt: 104, dispatchedAt: null, dispatchDelayS: 4, responderCap: 2,
  security: 0.9, resolvedAt: null, ...extra,
});

const rep = (factionId, delta, reason = 'kill_faction_enemy_ship') => ({
  factionId, delta, reason, newRep: 10, newTier: 'neutral', tierChanged: false,
  rankName: 'Neutral', previousRank: 'Neutral', rankChanged: false, rankStep: 0,
});

test('a collision-caused player_piracy distress is told by the collision line, never "an attack"', (t) => {
  const h = harness(t);
  h.bus.emit('law:killedAdjudicated', ramCharge());
  h.bus.emit('law:distressRaised', ramDistress());
  const detail = slot(h.root, 'detail').textContent;
  assert.match(detail, /Your collision killed a civilian\. Charged reckless/);
  assert.doesNotMatch(detail, /Attack on a protected civilian/);
  assert.doesNotMatch(slot(h.root, 'headline').textContent + slot(h.root, 'meta').textContent, /Attack on a protected civilian/);

  // The same distress later in its life (dispatch started) keeps the one cause writer.
  h.bus.emit('law:dispatchStarted', ramDistress({ status: 'responding', responderIds: [10, 11] }));
  assert.match(slot(h.root, 'detail').textContent, /Your collision killed a civilian/);
});

test('a gun incident (no collision behind it) keeps the causeText wording', () => {
  const view = authorityIncidentReadout(ramDistress({ victimId: 55 }), { simTime: 100, playerId: 1, entities: new Map() }, 100);
  assert.match(view.detail, /Attack on a protected civilian/);
  // A payload that names a collision cause itself is told by the classifier, never by causeText.
  assert.match(incidentCauseLine({ cause: 'ship_collision', playerCaused: true, outcome: 'charged', kind: 'reckless_kill' }),
    /Your collision killed a civilian/);
  assert.equal(incidentCauseLine(ramDistress()), 'Attack on a protected civilian');
});

test('a charge plus two standing changes from the same incident is one card, one standing line, no toasts', (t) => {
  const h = harness(t);
  h.bus.emit('law:killedAdjudicated', ramCharge());
  h.bus.emit('faction:repChanged', rep('faction_pitborn', 6));
  h.bus.emit('faction:repChanged', rep('faction_vael', 6));
  assert.deepEqual(h.toasts.filter((x) => /standing/i.test(x.text)), [], 'no standing toasts for this incident');
  assert.equal(slot(h.root, 'standing').textContent, 'Standing: +6 Pitborn, +6 Vael');
  assert.equal(slot(h.root, 'standing').hidden, false);

  // The distress card for the same ram carries the same one line.
  h.bus.emit('law:distressRaised', ramDistress());
  assert.equal(slot(h.root, 'standing').textContent, 'Standing: +6 Pitborn, +6 Vael');
  assert.equal(slot(h.root, 'standing').hidden, false);
  assert.match(slot(h.root, 'detail').textContent, /Your collision killed a civilian/);
});

test('standing from other causes, or outside the 1.0 s window, keeps its toast', (t) => {
  const h = harness(t);
  // No charge printed yet: a trade payout is a plain toast.
  h.bus.emit('faction:repChanged', rep('faction_pitborn', 3, 'trade_at_faction_station'));
  assert.equal(h.toasts.length, 1);
  assert.match(h.toasts[0].text, /\+3 standing · Pitborn/);

  h.bus.emit('law:killedAdjudicated', ramCharge());
  // Same second, but a mission payout is not this incident's standing.
  h.bus.emit('faction:repChanged', rep('faction_scn', 15, 'complete_faction_mission'));
  assert.equal(h.toasts.length, 2);
  // Past the window, even a kill-reason change is its own news.
  h.state.simTime = 101.5;
  h.bus.emit('faction:repChanged', rep('faction_vael', 6));
  assert.equal(h.toasts.length, 3);
  assert.equal(slot(h.root, 'standing').textContent, '');
});

test('a gun kill never opens the fold: its standing toasts stay', (t) => {
  const h = harness(t);
  h.bus.emit('law:killedAdjudicated', { ...ramCharge(), cause: 'kinetic', kind: 'unlawful_kill' });
  h.bus.emit('faction:repChanged', rep('faction_vael', 6));
  assert.equal(h.toasts.length, 1);
});

test('standingFoldLine sums per faction and honours the hidden-delta ending', () => {
  assert.equal(standingFoldLine([
    { factionId: 'faction_pitborn', delta: 6 }, { factionId: 'faction_vael', delta: 6 },
    { factionId: 'faction_pitborn', delta: -2 },
  ]), 'Standing: +4 Pitborn, +6 Vael');
  assert.equal(standingFoldLine([{ factionId: 'faction_free', delta: -4 }]), 'Standing: -4 Frontier');
  assert.equal(standingFoldLine([{ factionId: 'faction_free', delta: -4 }], true), 'Standing noted: Frontier');
  assert.equal(standingFoldLine([]), '');
});

const heatPacket = (kind, affectedLabel) => ({
  incident: {
    kind, incidentReceiptId: 'law:kill:abc', affected: 'ship:berth_hauler_4', affectedLabel,
    witnessCount: 2, jurisdiction: 'station_helios', evidenceClass: 'direct', at: 100,
  },
});

test('the wanted line in flight names what you did and to whom, then how to clear', () => {
  const inFlight = {
    mode: 'flight', world: { currentSectorId: 'sector_helios_prime' }, playerPos: { x: 0, z: 0 },
    zone: { active: true, center: { x: 0, z: 0 }, radius: 1700, outsideS: 0, clearAfterS: 6, sectorId: 'sector_helios_prime' },
  };
  const ram = wantedKindText(heatPacket('reckless_kill', 'Inspection Cutter'), null);
  assert.equal(ram, ' · rammed Inspection Cutter');
  assert.equal(wantedAlertText(0.22, ram, false, inFlight), 'WANTED · rammed Inspection Cutter · leave the search zone');
  assert.equal(wantedKindText(heatPacket('unlawful_kill', 'Hauler Mk2'), null), ' · killed Hauler Mk2');
  assert.equal(wantedKindText(heatPacket('lawful_kill', 'Patrol Wasp'), null), ' · killed Patrol Wasp');
  // Theft names the victim (5bef42545b); with no readable name it — like a kill
  // with no name — keeps the kind word, not an invented party.
  assert.equal(wantedKindText(heatPacket('payload_theft', 'Hauler Mk2'), null), ' · stole Hauler Mk2');
  assert.equal(wantedKindText(heatPacket('payload_theft', null), null), ' · CARGO THEFT');
  assert.equal(wantedKindText(heatPacket('reckless_kill', null), null), ' · RECKLESS KILL');
  assert.equal(wantedKindText({ incident: null }, null), '');

  // Outside the zone the live countdown is kept.
  const fleeing = { ...inFlight, playerPos: { x: 2500, z: 0 }, zone: { ...inFlight.zone, outsideS: 2 } };
  assert.match(wantedAlertText(0.22, ram, false, fleeing), /^WANTED · rammed Inspection Cutter · clears in \d+s$/);
});

test('docked, the wanted line says the hunt waits and undocking resumes it', () => {
  const docked = { mode: 'flight', docked: true };
  const text = wantedAlertText(0.22, ' · rammed Inspection Cutter', false, docked);
  assert.equal(text, 'WANTED · hunters wait outside — undocking resumes the hunt');
  assert.equal(wantedAlertText(0.22, ' · rammed Inspection Cutter', true, docked), text);
  assert.equal(wantedClearClause(0.22, docked), ' · hunters wait outside — undocking resumes the hunt');
});

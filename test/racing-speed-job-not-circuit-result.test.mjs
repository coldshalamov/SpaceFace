// Station speed jobs are ordinary campaign missions that carry a racingContractId in their
// params. Their settlement must never reach the Circuits board as the last circuit finish.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ADVENTURE_SPEED_CONTRACTS } from '../src/data/adventureSpeedContracts.js';
import { circuitContracts, raceContractById } from '../src/data/raceLevels.js';
import { mountRacingHud } from '../src/ui/racingHud.js';
import { lastRacingResult } from '../src/ui/racingControls.js';

function installDom() {
  class FakeClassList {
    constructor(owner) { this.owner = owner; this.values = new Set(); }
    add(...vs) { for (const v of vs) this.values.add(v); this._sync(); }
    remove(...vs) { for (const v of vs) this.values.delete(v); this._sync(); }
    contains(v) { return this.values.has(v); }
    _sync() { this.owner.className = [...this.values].join(' '); }
  }
  class FakeElement {
    constructor(tagName = 'div') {
      this.tagName = String(tagName).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.classList = new FakeClassList(this);
      this.attributes = new Map();
      this.style = {};
      this.textContent = '';
      this.id = '';
      this.className = '';
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.dataset = {};
      this._listeners = new Map();
      this.type = '';
    }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'id') this.id = String(v);
    }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) { for (const n of nodes) this.appendChild(n); }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    removeChild(child) {
      this.children = this.children.filter((c) => c !== child);
      child.parentNode = null;
      return child;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    addEventListener(type, fn) {
      const list = this._listeners.get(type) || [];
      list.push(fn);
      this._listeners.set(type, list);
    }
    blur() { this._blurred = true; }
    focus() { document.activeElement = this; }
    click(ev = { detail: 1 }) {
      for (const fn of this._listeners.get('click') || []) fn(ev);
    }
  }
  const head = new FakeElement('head');
  const body = new FakeElement('body');
  const byId = new Map();
  const previous = globalThis.document;
  globalThis.document = {
    head,
    body,
    createElement: (tag) => new FakeElement(tag),
    getElementById: (id) => byId.get(id) || null,
    querySelector: () => null,
  };
  // Deckplate inject writes a style node into head; track by id if set.
  const origAppend = head.appendChild.bind(head);
  head.appendChild = (child) => {
    const el = origAppend(child);
    if (child.id) byId.set(child.id, child);
    return el;
  };
  return {
    FakeElement,
    restore() { globalThis.document = previous; },
  };
}

function busStub() {
  const handlers = new Map();
  return {
    on(name, fn) {
      const list = handlers.get(name) || [];
      list.push(fn);
      handlers.set(name, list);
      return () => handlers.set(name, (handlers.get(name) || []).filter((f) => f !== fn));
    },
    emit(name, payload) { for (const fn of handlers.get(name) || []) fn(payload); },
  };
}

function flightState() {
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 }, rot: 0, vel: { x: 0, z: 0 } };
  return {
    mode: 'flight',
    simTime: 10,
    ui: { docked: false },
    render: { photoMode: { active: false } },
    entities: new Map([[1, player]]),
    playerId: 1,
    missions: { active: [] },
    settings: { gameplay: {}, video: {} },
    run: null,
  };
}

test('a station speed job settle is not recorded as the last circuit finish', () => {
  const dom = installDom();
  let hud;
  try {
    const root = document.createElement('div');
    const state = flightState();
    const bus = busStub();
    hud = mountRacingHud({ root, state, bus, screens: { isOpen: () => false } });
    assert.ok(hud);
    hud.frame(state);
    const panel = root.children.find((child) => child.id === 'race-tape');
    const live = panel.children.find((child) => child.className === 'race-sr-only');

    const speed = ADVENTURE_SPEED_CONTRACTS[0];
    assert.ok(speed?.id, 'the speed catalog supplies a real contract id');
    assert.equal(raceContractById(speed.id), null, 'the speed job is not a circuit contract');

    // Shape of the live missions.js settle for a speed job: racingContractId present, no
    // raceMode (speed offers never set one), finite elapsed clock.
    bus.emit('mission:completed', {
      missionId: 'm_speed_job',
      type: 'race',
      racingContractId: speed.id,
      levelId: speed.levelId,
      raceElapsedS: 41.2,
      raceLapTimesS: [41.2],
    });
    assert.equal(lastRacingResult(), null, 'a speed job must not become the last circuit finish');
    assert.equal(live.textContent, '', 'the speed settle does not read as a completed circuit');

    // The DNF door carries the same fields (missions.js _endAuthoredRace) and must not record a
    // speed job either: a missed window is not a circuit result.
    bus.emit('race:ended', {
      racingContractId: speed.id,
      levelId: speed.levelId,
      raceElapsedS: 12,
      raceClean: false,
      reason: 'deadline',
      status: 'dnf',
    });
    assert.equal(lastRacingResult(), null, 'a failed speed job is not a circuit result');

    const circuit = circuitContracts()[0];
    assert.ok(circuit?.id, 'the circuit roster supplies a real contract id');
    bus.emit('mission:completed', {
      missionId: 'm_circuit',
      type: 'race',
      racingContractId: circuit.id,
      levelId: circuit.levelId,
      raceMode: 'time-trial',
      raceElapsedS: 38.77,
      raceLapTimesS: [38.77],
    });
    const recorded = lastRacingResult();
    assert.ok(recorded, 'a real circuit contract still records its finish');
    assert.equal(recorded.racingContractId, circuit.id);
    assert.equal(recorded.raceElapsedS, 38.77);

    bus.emit('mission:completed', {
      missionId: 'm_speed_job_again',
      type: 'race',
      racingContractId: speed.id,
      levelId: speed.levelId,
      raceElapsedS: 44.5,
      raceLapTimesS: [44.5],
    });
    assert.equal(lastRacingResult().racingContractId, circuit.id,
      'a later speed job leaves the circuit finish in place');

    bus.emit('race:ended', {
      racingContractId: speed.id,
      levelId: speed.levelId,
      raceElapsedS: 50,
      raceClean: false,
      reason: 'failed',
      status: 'dnf',
    });
    assert.equal(lastRacingResult().racingContractId, circuit.id,
      'a failed speed job leaves the circuit finish in place');
  } finally {
    hud?.dispose();
    dom.restore();
  }
});

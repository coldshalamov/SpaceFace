// fh2-u-line-techniques — five named Line techniques (Sling, Pendulum dodge, Reel-shot,
// Hammer, Whip) judged off the Line's own receipts in swarmJuice: a near-miss earns the
// one-line card, doing it earns the mastery stamp. Live producers only, with exactly their
// emitted fields: tether:attached/tether:latched (attachments + tetherGameplay), tether:reel,
// ai:telegraph, tether:releaseRated (rateRelease), tether:whipImpact (masslineImpacts) and
// massline:throw (masslineThrow). A plain throw must name nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { SWARM_LINE_TECHNIQUES, swarmJuice } from '../src/systems/swarmJuice.js';
import {
  SWARM_LINE_TECHNIQUES_KEY,
  SWARM_TECHNIQUE_CARD_TTL_S,
  readLearnedLineTechniques,
  swarmJuiceHud,
} from '../src/ui/swarmJuiceHud.js';

function boot({ kind = 'survival', ruleset = 'swarm' } = {}) {
  const state = createGameState(9);
  state.mode = 'flight';
  state.simTime = 2;
  state.run = createRunState({ kind, ruleset, seed: 4242 });
  if (kind === 'survival') {
    state.run.phase = 'active';
    state.run.wave = 3;
  }
  state.entities.set(0, { id: 0, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: -40 }, mass: 100 });
  state.entities.set(7, { id: 7, pos: { x: 100, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 70 }, mass: 200 });
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const ctx = { state, bus, helpers: {} };
  // The HUD singleton's learned set is the ever-record: each boot starts it empty so the
  // only persistence a test sees is the storage it installed itself.
  swarmJuiceHud._learnedTechniques = new Set();
  swarmJuice.init(ctx);
  swarmJuiceHud.init(ctx);
  const cleanup = () => { swarmJuice.destroy(); swarmJuiceHud.destroy(); };
  return { state, bus, emitted, cleanup };
}

const stamps = (h) => h.emitted.filter((e) => e.event === 'swarm:masteryStamp' && e.payload?.technique === true)
  .map((e) => e.payload);
const nears = (h) => h.emitted.filter((e) => e.event === 'swarm:lineTechniqueNear').map((e) => e.payload);

// --- live-shaped traces ---------------------------------------------------------------

function latch(h, { massRatio = 2, restLength = 120 } = {}) {
  h.bus.emit('tether:attached', {
    actorId: 0, ownerId: 0, targetId: 7, targetGeneration: 1, attachmentId: 11,
    attachmentDefId: 'massline', restLength,
  });
  h.bus.emit('tether:latched', {
    sourceId: 0, targetId: 7, massRatio, type: 'massline', context: 'nearby',
  });
}

function releaseRated(h, over = {}) {
  h.bus.emit('tether:releaseRated', {
    targetId: 7, sourceId: 0, targetGeneration: 1, deliberate: true,
    classification: 'clean', technique: 'swing', releaseScore: 0.7, speedReadiness: 0.8,
    radialSpeed: 5, tangentialSpeed: 80, angularSpeed: 0.7, distance: 115, restLength: 120,
    strain: 0.2, playerSpeed: 90, maxTangentialSpeedSinceLatch: 80,
    maxAngularSpeedSinceLatch: 0.8, releasedAtApex: false, tonnageU: 200, load: 0.2,
    ...over,
  });
}

const SWING = { technique: 'swing', classification: 'clean', releaseScore: 0.7, tangentialSpeed: 80, angularSpeed: 0.7 };

function telegraph(h) {
  h.bus.emit('ai:telegraph', {
    entityId: 9, kind: 'weapon_charge', phase: 'body_launch', durationTicks: 90, tick: h.state.tick,
  });
}

function reelIn(h, from, to) {
  h.bus.emit('tether:reel', { actorId: 0, targetId: 7, attachmentId: 11, before: from, after: to });
}

/** Orbit the target around the player in sampled ticks until `radians` has been swept. */
function orbit(h, radians) {
  const target = h.state.entities.get(7);
  const steps = Math.ceil(radians / 0.25);
  for (let i = 0; i <= steps; i++) {
    const a = i * 0.25;
    target.pos = { x: Math.cos(a) * 100, y: 0, z: Math.sin(a) * 100 };
    h.state.simTime += 1 / 60;
    h.state.tick += 1;
    swarmJuice.update(1 / 60, h.state);
  }
}

test('the five techniques are named with their one-line cards (CX-107 copy)', () => {
  assert.deepEqual(SWARM_LINE_TECHNIQUES, {
    sling: { name: 'SLING', how: 'Release on the curve to keep the speed.' },
    pendulum_dodge: { name: 'PENDULUM DODGE', how: 'Swing through it.' },
    reel_shot: { name: 'REEL-SHOT', how: 'Reel in, let go late.' },
    hammer: { name: 'HAMMER', how: 'Spin it, then let go.' },
    whip: { name: 'WHIP', how: 'A slack Line bites.' },
  });
});

test('each detector stamps on its trace; a plain throw names nothing', (t) => {
  const cases = [
    {
      id: 'sling', name: 'SLING',
      drive(h) {
        h.state.simTime = 10; latch(h);
        releaseRated(h, { ...SWING, classification: 'razor', releaseScore: 0.9, releasedAtApex: true });
      },
    },
    {
      id: 'pendulum_dodge', name: 'PENDULUM DODGE',
      drive(h) {
        h.state.simTime = 10; telegraph(h);
        h.state.simTime = 11; latch(h);
        releaseRated(h, { ...SWING });
      },
    },
    {
      id: 'reel_shot', name: 'REEL-SHOT',
      drive(h) {
        h.state.simTime = 10; latch(h, { restLength: 200 });
        reelIn(h, 200, 150); reelIn(h, 150, 100);
        releaseRated(h, { ...SWING, tangentialSpeed: 60, distance: 95, restLength: 100 });
      },
    },
    {
      id: 'hammer', name: 'HAMMER',
      drive(h) {
        h.state.simTime = 10; latch(h, { massRatio: 0.4 });
        orbit(h, 7.5);
        releaseRated(h, { ...SWING, tangentialSpeed: 70 });
      },
    },
    {
      id: 'whip', name: 'WHIP',
      drive(h) {
        h.state.simTime = 10; latch(h);
        h.bus.emit('tether:whipImpact', {
          targetId: 7, victimId: 9, relSpeed: 70, massSpeed: 65, mass: 50, momentum: 3250,
          slung: false, severity: 0.74, rating: 'solid', tick: h.state.tick, time: h.state.simTime,
        });
      },
    },
  ];
  for (const c of cases) {
    const h = boot();
    t.after(h.cleanup);
    c.drive(h);
    const mine = stamps(h);
    assert.equal(mine.length, 1, `${c.id}: exactly one stamp`);
    assert.equal(mine[0].techniqueId, c.id, `${c.id}: stamp names the technique`);
    assert.equal(mine[0].id, `line_${c.id}`, `${c.id}: stamp id rides the mastery surface`);
    assert.equal(mine[0].text, c.name, `${c.id}: stamp text is its name`);
    assert.deepEqual(nears(h), [], `${c.id}: a done technique never cards`);
    swarmJuice.destroy(); swarmJuiceHud.destroy();
  }

  // The plain throw: a tow-rated deliberate release of a light body (no swing, no reel, no
  // spin, no tell), its massline:throw receipt, and its already-slung impact. Nothing names.
  const h = boot();
  t.after(h.cleanup);
  h.state.simTime = 10; latch(h, { massRatio: 0.5 });
  h.bus.emit('massline:throw', {
    releaseId: 'massline:throw:10:7', source: 'massline', payloadId: 7, payloadSpeed: 40,
    exitSpeed: 40, exitAngle: 0.5, mode: 'snap', tick: h.state.tick, time: 10, windowOpen: false,
    cut: { accepted: true, attachmentId: 11, reason: 'tether_cut' },
  });
  releaseRated(h, {
    technique: 'tow', classification: 'messy', releaseScore: 0.2, tangentialSpeed: 8,
    angularSpeed: 0.08, maxAngularSpeedSinceLatch: 0.1, tonnageU: 50,
  });
  h.bus.emit('tether:whipImpact', {
    targetId: 7, victimId: 9, relSpeed: 120, massSpeed: 110, mass: 50, momentum: 5500,
    slung: true, severity: 1, rating: 'crushing', tick: h.state.tick, time: 10.2,
  });
  assert.deepEqual(stamps(h), [], 'a plain throw stamps nothing');
  assert.deepEqual(nears(h), [], 'a plain throw cards nothing');
  assert.equal(swarmJuiceHud._stamp, null, 'and the HUD stamp stays down');
  assert.equal(swarmJuiceHud._techCard, null, 'and no card rises');
});

test('near-misses card once per run, and never again once learned', (t) => {
  const store = new Map();
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  const h = boot();
  t.after(() => {
    h.cleanup();
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  });

  const slingNear = () => {
    latch(h);
    releaseRated(h, { ...SWING, classification: 'good', releaseScore: 0.5 });
  };

  h.state.simTime = 10; slingNear();
  assert.equal(nears(h).length, 1, 'the near-miss cards');
  assert.equal(nears(h)[0].text, 'SLING · Release on the curve to keep the speed.');
  assert.equal(swarmJuiceHud._techCard?.id, 'sling', 'the HUD model carries the card');
  assert.equal(swarmJuiceHud._techCard.until, 10 + SWARM_TECHNIQUE_CARD_TTL_S, 'for the card TTL');

  h.state.simTime = 20; slingNear();
  assert.equal(nears(h).length, 1, 'once per run: the second near-miss stays quiet');

  // Learn it: the apex release stamps, and the stamp persists the lesson.
  h.state.simTime = 30; latch(h);
  releaseRated(h, { ...SWING, classification: 'razor', releaseScore: 0.9, releasedAtApex: true });
  assert.equal(stamps(h).map((s) => s.techniqueId).join(','), 'sling', 'doing it stamps it');
  assert.equal(swarmJuiceHud._techCard, null, 'the learned card retires');
  assert.deepEqual([...readLearnedLineTechniques()], ['sling'], 'learned, persisted ever');
  assert.deepEqual(JSON.parse(store.get(SWARM_LINE_TECHNIQUES_KEY)), ['sling'], 'in the ever-record');

  // A fresh run re-arms the detector, but the learned gate keeps the card down for good.
  h.bus.emit('run:started', {});
  h.state.simTime = 40; slingNear();
  assert.equal(nears(h).length, 2, 'the detector names the near-miss again in a new run');
  assert.equal(swarmJuiceHud._techCard, null, 'the HUD never cards a learned technique');
});

test('the card and the stamp paint in Adventure flight, alone', (t) => {
  class FakeEl {
    constructor(tag) {
      this.tagName = tag; this.children = []; this.className = ''; this.textContent = '';
      this.hidden = false; this.dataset = {}; this.style = {}; this.parentNode = null; this.id = '';
    }
    appendChild(child) { this.children.push(child); child.parentNode = this; return child; }
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      child.parentNode = null;
      return child;
    }
    setAttribute() {}
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  }
  const prevDoc = globalThis.document;
  globalThis.document = {
    head: new FakeEl('head'),
    body: new FakeEl('body'),
    createElement: (tag) => new FakeEl(tag),
    getElementById: () => null,
  };
  const h = boot({ kind: 'adventure', ruleset: null });
  t.after(() => {
    h.cleanup();
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  });

  h.state.simTime = 10; latch(h);
  releaseRated(h, { ...SWING, classification: 'good', releaseScore: 0.5 });
  assert.equal(nears(h)[0]?.id, 'sling', 'Adventure detector names the near-miss');
  swarmJuiceHud.update(1 / 60, h.state);
  const dom = swarmJuiceHud._dom;
  assert.ok(dom?.techCard, 'the card node exists');
  assert.equal(dom.root.hidden, false, 'the root shows for the card alone in Adventure');
  assert.equal(dom.techCard.hidden, false, 'the card paints in Adventure flight');
  assert.equal(dom.techCard.textContent, 'SLING · Release on the curve to keep the speed.');

  h.state.simTime = 11; latch(h);
  releaseRated(h, { ...SWING, classification: 'razor', releaseScore: 0.9, releasedAtApex: true });
  assert.equal(stamps(h)[0]?.techniqueId, 'sling', 'the Adventure door stamps the same technique');
  swarmJuiceHud.update(1 / 60, h.state);
  assert.equal(dom.stamp.hidden, false, 'the stamp paints beside it');
  assert.equal(dom.stamp.textContent, 'SLING');
  assert.equal(dom.techCard.hidden, true, 'learning the technique takes its card down');
  assert.equal(swarmJuiceHud._learnedTechniques.has('sling'), true, 'the lesson is learned ever');
});

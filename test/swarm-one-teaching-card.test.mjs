// DEMO-SWARM-TUTOR-1 — one teaching card at a time in Swarm, and none on Again
// (owner demo 2026-11-23).
//
// A Swarm round's first frame of control used to show THREE teachers at once: the round brief
// top-left ("A rushing pack / Catch one Wasp on the Line…"), the first-sighting codex line top-right
// ("Wasp Swarmer: Light enough to throw…"), and the first-use power caption over the power bar
// ("Plow · 5 / Gathers rocks at your bow…"). Together they covered about a third of the arena at the
// exact moment control starts, and the round after Again showed all three again.
//
// The rule these tests pin: ONE teaching card at a time, on the lane's OWN left-margin seat —
// never the Stage's speaker slot, which the one-voice yield CSS hides under tells and danger while
// the read clock runs (XR-DEMO-SWARM-TUTOR-1); it retires when its mechanic is used or after ~6 s;
// a card the session already showed never shows again on Again. Only the round brief may repeat.
//
// Run: node --test test/swarm-one-teaching-card.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import {
  SWARM_TEACHING_LANE_ID,
  SWARM_TEACHING_TTL_MS,
  SWARM_TEACH_MECHANIC,
  mountSwarmTeaching,
  offerTeachingCard,
  markTeachingMechanicUsed,
  resetSwarmTeachingSession,
} from '../src/ui/swarmTeaching.js';
import { SWARM_TEACHING_TTL_S, SWARM_TEACH_MECHANIC_BY_ENEMY } from '../src/data/swarmTeaching.js';
import { STAGE_SLOTS } from '../src/ui/stage.js';
import { hintTextFor } from '../src/systems/survivalAnnounce.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';

// A doc shaped for the lane's host: documentElement > body > #ui-root, the same parent
// index.html uses, so the lane host resolves to a real container.
function installDom() {
  class El {
    constructor(tag = 'div') {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.id = '';
      this._className = '';
      this.textContent = '';
      this.attributes = new Map();
      this.listeners = new Map();
      this.nodeType = 1;
      this.dataset = {};
      this.hidden = false;
      this.style = { setProperty() {}, removeProperty() {} };
      const names = () => this._className.split(/\s+/).filter(Boolean);
      this.classList = {
        add: (...vs) => { const s = new Set(names()); vs.forEach((v) => v && s.add(v)); this._className = [...s].join(' '); },
        remove: (...vs) => { const d = new Set(vs); this._className = names().filter((n) => !d.has(n)).join(' '); },
        toggle: (v, force) => {
          const on = force === undefined ? !names().includes(v) : !!force;
          if (on) this.classList.add(v); else this.classList.remove(v);
          return on;
        },
        contains: (v) => names().includes(v),
      };
    }
    get className() { return this._className; }
    set className(v) { this._className = String(v); }
    get isConnected() {
      for (let n = this; n; n = n.parentNode) if (n === doc.documentElement) return true;
      return false;
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    removeAttribute(k) { this.attributes.delete(k); }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
    removeChild(child) {
      this.children = this.children.filter((c) => c !== child);
      child.parentNode = null;
      return child;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    insertBefore(child, ref) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      const at = ref ? this.children.indexOf(ref) : -1;
      if (at < 0) this.children.push(child); else this.children.splice(at, 0, child);
      return child;
    }
    addEventListener(type, fn) { (this.listeners.get(type) || this.listeners.set(type, []).get(type)).push(fn); }
    removeEventListener() {}
    contains(node) { for (let n = node; n; n = n.parentNode) if (n === this) return true; return false; }
    get firstElementChild() { return this.children[0] || null; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 100, height: 20 }; }
  }
  const documentElement = new El('html');
  const body = new El('body');
  const uiRoot = new El('div'); uiRoot.id = 'ui-root';
  const hud = new El('div'); hud.id = 'hud';
  documentElement.appendChild(body);
  body.appendChild(uiRoot);
  uiRoot.appendChild(hud);
  const head = new El('head');
  documentElement.appendChild(head);
  const doc = {
    documentElement,
    body,
    head,
    createElement: (tag) => new El(tag),
    addEventListener() {},
    removeEventListener() {},
    getElementById: (id) => {
      const walk = (el) => {
        if (el.id === id) return el;
        for (const c of el.children) { const hit = walk(c); if (hit) return hit; }
        return null;
      };
      return walk(documentElement);
    },
  };
  const saved = {
    document: globalThis.document,
    raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame,
  };
  globalThis.document = doc;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  return {
    doc,
    restore() {
      if (saved.document === undefined) delete globalThis.document; else globalThis.document = saved.document;
      if (saved.raf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = saved.raf;
      if (saved.caf === undefined) delete globalThis.cancelAnimationFrame; else globalThis.cancelAnimationFrame = saved.caf;
    },
  };
}

// A synchronous bus with the same on/emit contract the real one has.
function createBus() {
  const handlers = new Map();
  return {
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
      return () => {
        const list = handlers.get(name);
        const at = list.indexOf(fn);
        if (at >= 0) list.splice(at, 1);
      };
    },
    emit(name, payload) { for (const fn of handlers.get(name) || []) fn(payload); },
  };
}

// A state carrying the entities the latch events name. `wasp` is a taught hull; `rock` is not.
function createState() {
  const entities = new Map();
  entities.set(9, { id: 9, type: 'ship', data: { lootTableId: 'wasp_swarmer' } });
  entities.set(10, { id: 10, type: 'asteroid', data: {} });
  entities.set(11, { id: 11, type: 'ship', data: { lootTableId: 'bruiser_brawler' } });
  return { entities: { get: (id) => entities.get(Number(id)) || null }, simTime: 0 };
}

// The three real cards, in the exact shape the three emitters offer them.
const BRIEF = Object.freeze({
  id: 'swarm:brief:1',
  mechanic: SWARM_TEACH_MECHANIC.line,
  kicker: 'ROUND 1',
  title: 'A rushing pack',
  line: 'Catch one Wasp on the Line and whip it through the pack',
  repeat: true,
});
const CODEX = Object.freeze({
  id: 'swarm:teach:wasp_swarmer',
  mechanic: SWARM_TEACH_MECHANIC.line,
  kicker: 'New contact',
  title: 'Wasp Swarmer',
  line: hintTextFor('wasp_swarmer').replace(/^Wasp Swarmer: /, ''),
});
const POWER = Object.freeze({
  id: 'swarm:power:plow',
  mechanic: SWARM_TEACH_MECHANIC.power('plow'),
  kicker: 'Plow',
  line: 'Gathers rocks at your bow. Press again to launch',
});

function withLane(run, { state = null } = {}) {
  resetSwarmTeachingSession();
  const env = installDom();
  const bus = createBus();
  const lane = mountSwarmTeaching({ bus, state: state || createState(), ttlMs: 50 });
  // A real round reaches the glass only after the boot veil lifts; the lane holds cards until then.
  bus.emit('ui:loadingHidden', { mode: 'flight' });
  try {
    run({ lane, bus, doc: env.doc });
  } finally {
    lane.destroy();
    resetSwarmTeachingSession();
    env.restore();
  }
}

test('Foundry Round 4 teaches the rebound Shove once when four hostiles close and no power has cast', () => {
  const pilot = { id: 1, type: 'ship', team: 1, alive: true, pos: { x: 0, z: 0 } };
  const hostiles = [90, 140, 190, 221].map((x, i) => ({ id: i + 2, type: 'ship', team: 3,
    alive: true, pos: { x, z: 0 }, data: { ai: { forcePlayerTarget: true } } }));
  const friendly = { ...pilot, id: 6, pos: { x: 40, z: 0 } };
  const state = {
    mode: 'flight', playerId: pilot.id, simTime: 0,
    run: { kind: 'survival', ruleset: SWARM_RULESET, arenaId: FOUNDRY_ARENA_ID, wave: 3, phase: 'active' },
    settings: { controls: { bindings: { shove: ['KeyJ'] } } },
    entities: new Map([[pilot.id, pilot], [20, { ownerId: pilot.id }], [21, { ownerId: hostiles[0].id }]]),
    fields: { deployed: { radial: { powerVerb: 'pull' }, shove: { powerVerb: 'shove' }, free: {} } },
  };
  withLane(({ lane, bus }) => {
    let queries = 0;
    const course = Object.create(swarmCourseTwists);
    const queryRadius = (center, radius, out) => {
      queries += 1;
      assert.equal(center, pilot.pos);
      assert.equal(radius, 220);
      for (const body of [...hostiles, friendly]) {
        if (Math.hypot(body.pos.x - center.x, body.pos.z - center.z) <= radius) out.push(body);
      }
      return out;
    };
    course.init({ state, bus, helpers: { queryRadius } });
    try {
      const tick = () => { state.simTime += 0.11; course.update(1 / 60); };
      tick();
      assert.equal(queries, 0, 'the proximity query belongs to the press lesson in Round 4');
      state.run.wave = 4;
      bus.emit('fields:deployDenied', { kind: 'repulsor', reason: 'cooldown' });
      bus.emit('fields:deployed', { fieldId: 'radial', kind: 'well', sourceId: 21 });
      bus.emit('fields:deployed', { fieldId: 'free', kind: 'repulsor', sourceId: 20 });
      bus.emit('bombs:dropped', { ownerId: hostiles[0].id });
      tick();
      assert.equal(lane.visibleId(), null, 'a nearby ally and an out-of-range hostile do not qualify');
      hostiles[3].pos.x = 220;
      tick();
      assert.equal(lane.visibleId(), 'swarm:brief:4:shove');
      const card = lane.laneEl().children[0];
      assert.equal(card.getAttribute('role'), 'status');
      assert.equal(card.children[0].textContent, 'J · Shove');
      assert.equal(card.children[1].textContent, 'Shove the pack into the press');
      assert.equal(card.children[2].textContent, 'Put the Wasps between you and the press.');
      assert.equal(lane.used(SWARM_TEACH_MECHANIC.power('shove')), true, 'using Shove dismisses the hint');
      tick();
      assert.equal(lane.visibleId(), null, 'the same run never repeats the authored hint');
      assert.equal(queries, 2, 'the check stops after the first offer');

      const accepted = [
        ['fields:deployed', { fieldId: 'radial', kind: 'well', sourceId: 20 }],
        ['fields:deployed', { fieldId: 'shove', kind: 'repulsor', sourceId: 20 }],
        ['fields:deployed', { kind: 'cone', sourceId: pilot.id }],
        ['massSeed:deployed', { ownerId: pilot.id }],
        ['charge:thrown', { ownerId: pilot.id }],
        ['bombs:dropped', { ownerId: pilot.id }],
        ['swarm:smartBomb', {}],
        ['swarm:callinTelegraph', { callinId: 'orbital_lance' }],
      ];
      for (const [event, payload] of accepted) {
        state.run.wave = 3;
        bus.emit('run:started', {});
        bus.emit(event, payload);
        state.run.wave = 4;
        tick();
        assert.equal(lane.visibleId(), null, `${event} records the earlier successful player cast`);
      }
      assert.equal(queries, 2, 'earlier casts skip the proximity query entirely');

      bus.emit('run:started', {});
      tick();
      assert.equal(lane.visibleId(), 'swarm:brief:4:shove', 'a new eligible run can teach it again');
      bus.emit('run:waveStarted', { wave: 5 });
      assert.equal(lane.visibleId(), null, 'the teaching card belongs to Round 4');
    } finally { course.destroy(); }
  }, { state });
});

test('the teaching lane is its own seat — never the Stage speaker slot the voices arbitrate', () => {
  assert.equal(SWARM_TEACHING_LANE_ID, 'sf-teach-lane');
  assert.ok(!Object.keys(STAGE_SLOTS).includes(SWARM_TEACHING_LANE_ID.replace(/^sf-teach-/, '')),
    'the lane is not a Stage slot — the speaker seat stays the cast\'s alone');
  assert.equal(SWARM_TEACHING_TTL_MS, SWARM_TEACHING_TTL_S * 1000);
  assert.equal(SWARM_TEACHING_TTL_S, 6, '~6 s (owner demo 2026-11-23)');
});

test('the lane never touches the speaker slot: a card up is not a voice and yields to nothing', () => {
  withLane(({ lane, doc }) => {
    lane.offer(BRIEF);
    const host = doc.getElementById(SWARM_TEACHING_LANE_ID);
    assert.ok(host, 'the lane draws in its own host element');
    assert.equal(host.parentNode.id, 'ui-root', 'the host seats under #ui-root');
    assert.equal(doc.getElementById('sf-stage-speaker'), null,
      'the speaker slot host is never built for a teaching card — one teaching card at a time, owner demo 2026-11-23');
  });
});

test('three teachers offered on the same frame put exactly ONE card on the glass', () => {
  withLane(({ lane }) => {
    // `survivalHud` offers the round brief, `survivalAnnounce` hands over the codex lesson and
    // `hudAdapter` offers the power card — all on the same first frame of control.
    assert.equal(lane.offer(BRIEF), 'shown');
    assert.equal(lane.offer(CODEX), 'shown');
    assert.equal(lane.offer(POWER), 'shown');

    assert.equal(lane.visibleId(), BRIEF.id, 'exactly ONE card is on the glass — the first one');
    assert.deepEqual(lane.queuedIds().sort(), [CODEX.id, POWER.id].sort(),
      'the other two wait in the lane, not on the glass');
  });
});

test('the next lesson takes the seat only after the one on the glass retires', () => {
  withLane(({ lane }) => {
    lane.offer(BRIEF);
    lane.offer(CODEX);
    lane.offer(POWER);
    assert.equal(lane.visibleId(), BRIEF.id);

    assert.equal(lane.retire(BRIEF.id), true);
    assert.equal(lane.visibleId(), CODEX.id, 'the lane promotes one card, not two');
    assert.deepEqual(lane.queuedIds(), [POWER.id]);

    assert.equal(lane.retire(CODEX.id), true);
    assert.equal(lane.visibleId(), POWER.id, 'still exactly one card');
  });
});

test('a card retires when a TAUGHT hull is caught on the Line — never for a rock or a stray hull', () => {
  withLane(({ lane, bus }) => {
    lane.offer(CODEX);
    assert.equal(lane.visibleId(), CODEX.id);

    // A rock on the line proves nothing about catching a Wasp (XR-DEMO-SWARM-TUTOR-1).
    bus.emit('tether:latched', { sourceId: 1, targetId: 10 });
    assert.equal(lane.visibleId(), CODEX.id, 'latching a rock leaves the card up');
    // A hull whose lesson is not the Line does not retire it either.
    bus.emit('tether:latched', { sourceId: 1, targetId: 11 });
    assert.equal(lane.visibleId(), CODEX.id, 'latching an untaught hull leaves the card up');

    // The player hooks a Wasp — the mechanic the card teaches, off the game's real event.
    bus.emit('tether:latched', { sourceId: 1, targetId: 9 });
    assert.equal(lane.visibleId(), null, 'the card retires the moment the Line takes a taught hull');
    assert.equal(lane.offer(CODEX), 'spent', 'and it is never offered again this session');
  });
});

test('the round brief shares the Line mechanic: one Wasp catch retires brief and codex together', () => {
  withLane(({ lane, bus }) => {
    lane.offer(BRIEF);
    lane.offer(CODEX);
    assert.equal(lane.visibleId(), BRIEF.id);
    bus.emit('tether:latched', { sourceId: 1, targetId: 9 });
    assert.equal(lane.visibleId(), null,
      'the catch retires whichever card was explaining the Line — both of them');
    assert.deepEqual(lane.liveIds(), []);
  });
});

test('the power lesson is spent by the FIRST press; a repeat press only clears the live card early', () => {
  withLane(({ lane }) => {
    // hudAdapter's flow: the first press offers the card and immediately spends the lesson,
    // because the press itself is the mechanic being used.
    assert.equal(lane.offer(POWER), 'shown');
    lane.spend(SWARM_TEACH_MECHANIC.power('plow'));
    assert.equal(lane.visibleId(), POWER.id);

    // A different power being used is not this card's mechanic.
    assert.equal(lane.used(SWARM_TEACH_MECHANIC.power('shove')), false);
    assert.equal(lane.visibleId(), POWER.id, 'the card stays while its own power is unpressed');
    // Its own power pressed again: the live card retires early.
    assert.equal(lane.used(SWARM_TEACH_MECHANIC.power('plow')), true);
    assert.equal(lane.visibleId(), null);
    assert.equal(lane.offer(POWER), 'spent', 'the lesson never re-teaches — press two was never owed');
  });
});

test('a power lesson stays spent even when its card timed out unread — no second press is required', () => {
  resetSwarmTeachingSession();
  try {
    // The offer-then-spend order is what lets the first press both show the card and spend it.
    assert.equal(offerTeachingCard(POWER), 'accept');
    assert.equal(markTeachingMechanicUsed(SWARM_TEACH_MECHANIC.power('plow')), true);
    // The card times out without any further press. The lesson is still spent: the player pressed
    // the power, so Again must not re-teach it (XR-DEMO-SWARM-TUTOR-1).
    assert.equal(offerTeachingCard(POWER), 'spent');
  } finally {
    resetSwarmTeachingSession();
  }
});

test('Again re-shows the round brief and nothing else (owner demo 2026-11-23)', () => {
  resetSwarmTeachingSession();
  try {
    // Round 1: the brief takes the seat, then the player latches a Wasp and presses Plow.
    assert.equal(offerTeachingCard(BRIEF), 'accept');
    assert.equal(offerTeachingCard(CODEX), 'accept');
    assert.equal(offerTeachingCard(POWER), 'accept');
    assert.equal(markTeachingMechanicUsed(SWARM_TEACH_MECHANIC.line), true);
    assert.equal(markTeachingMechanicUsed(SWARM_TEACH_MECHANIC.power('plow')), true);

    // Again is a NEW RUN — a fresh player bag, a fresh survivalAnnounce hint set — in the SAME page
    // session. The two lessons must stay spent; the brief names the new round, so it may show.
    assert.equal(offerTeachingCard(CODEX), 'spent', 'the codex card never repeats on Again');
    assert.equal(offerTeachingCard(POWER), 'spent', 'the power card never repeats on Again');
    assert.equal(offerTeachingCard({ ...BRIEF, id: 'swarm:brief:2' }), 'accept',
      'the round brief may show again — the one card that may');
  } finally {
    resetSwarmTeachingSession();
  }
});

test('a run boundary empties the seat but keeps what the session has already taught', () => {
  withLane(({ lane, bus }) => {
    lane.offer(CODEX);
    lane.offer(POWER);
    assert.equal(lane.visibleId(), CODEX.id);
    // Again: a new run starts. Whatever was on the glass must not sit over the new round...
    bus.emit('run:started', {});
    assert.equal(lane.visibleId(), null, 'the seat is emptied at the run boundary');
    // ...but the session memory stays, so the second round does not re-teach it.
    assert.equal(lane.offer(CODEX), 'spent');
    assert.equal(lane.offer(POWER), 'spent');
  });
});

test('a card on the glass for its whole read retires itself, and stays offered-spent afterwards', async () => {
  resetSwarmTeachingSession();
  const env = installDom();
  const bus = createBus();
  const lane = mountSwarmTeaching({ bus, state: createState(), ttlMs: 40 });
  try {
    bus.emit('ui:loadingHidden', { mode: 'flight' });
    assert.equal(lane.offer(CODEX), 'shown');
    assert.equal(lane.visibleId(), CODEX.id);
    await new Promise((resolve) => setTimeout(resolve, 260));
    assert.equal(lane.visibleId(), null, 'the ~6 s read clock retires it (40 ms here)');
    assert.deepEqual(lane.liveIds(), [], 'no card is left handed to the lane');
    assert.equal(lane.offer(CODEX), 'spent', 'a timed-out card is spent too, never re-taught');
  } finally {
    lane.destroy();
    resetSwarmTeachingSession();
    env.restore();
  }
});

test('a card still waiting when the first retires gets its whole read, not the remainder', async () => {
  resetSwarmTeachingSession();
  const env = installDom();
  const bus = createBus();
  const lane = mountSwarmTeaching({ bus, state: createState(), ttlMs: 100 });
  try {
    bus.emit('ui:loadingHidden', { mode: 'flight' });
    lane.offer(BRIEF);
    lane.offer(CODEX);
    assert.equal(lane.visibleId(), BRIEF.id);
    // The brief's clock runs out at 100 ms; the codex card promotes and must get its OWN full
    // read window (100 ms of its own) — not what the brief left over.
    await new Promise((resolve) => setTimeout(resolve, 160));
    assert.equal(lane.visibleId(), CODEX.id, 'the queued card promoted when the first timed out');
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(lane.visibleId(), CODEX.id, 'still inside its own read — the wait cost it nothing');
  } finally {
    lane.destroy();
    resetSwarmTeachingSession();
    env.restore();
  }
});

test('a re-mount (ui.init on a new game) re-seats the card still inside its read window', () => {
  resetSwarmTeachingSession();
  const env = installDom();
  const bus = createBus();
  const first = mountSwarmTeaching({ bus, state: createState(), ttlMs: 60_000 });
  try {
    bus.emit('ui:loadingHidden', { mode: 'flight' });
    assert.equal(first.offer(BRIEF), 'shown');
    assert.equal(first.visibleId(), BRIEF.id);
    // `ui.init()` again: a fresh lane over the same document, bound to the same bus.
    const second = mountSwarmTeaching({ bus, state: createState(), ttlMs: 60_000 });
    assert.equal(second.visibleId(), BRIEF.id,
      'the card is still on the glass after the rebuild');
    second.destroy();
  } finally {
    first.destroy();
    resetSwarmTeachingSession();
    env.restore();
  }
});

test('a card offered behind the loading veil waits for the veil to lift before it seats', async () => {
  resetSwarmTeachingSession();
  const env = installDom();
  // The veil is the boot overlay element itself: present and displayed means the arena is covered.
  const overlay = env.doc.createElement('div');
  overlay.id = 'boot-overlay';
  env.doc.body.appendChild(overlay);
  const bus = createBus();
  const lane = mountSwarmTeaching({ bus, state: createState(), ttlMs: 60_000 });
  try {
    // The round's brief and first-sighting card land while the arena is still cooking.
    assert.equal(lane.offer(BRIEF), 'shown');
    assert.equal(lane.offer(CODEX), 'shown');
    assert.equal(lane.visibleId(), null, 'nothing is drawn behind the loading veil');
    // The veil lifts (the overlay goes away): the oldest held card takes the seat on its own —
    // whichever route lifted it, because seating reads the overlay, not the event ordering.
    overlay.style.display = 'none';
    bus.emit('ui:loadingHidden', { mode: 'flight' });
    assert.equal(lane.visibleId(), BRIEF.id, 'the first held card takes the seat');
    assert.deepEqual(lane.queuedIds(), [CODEX.id], 'the rest wait their turn');
  } finally {
    lane.destroy();
    resetSwarmTeachingSession();
    env.restore();
  }
});

test('the three emitters all go through the one lane; nothing draws its own card in Swarm', () => {
  const hudAdapter = readFileSync(new URL('../src/ui/orrery/hudAdapter.js', import.meta.url), 'utf8');
  assert.match(hudAdapter, /getSwarmTeaching\(\)/,
    'the power hint takes the lane inside Swarm (one teaching card at a time, owner demo 2026-11-23)');
  assert.match(hudAdapter, /teaching\.spend\(mechanic\)/,
    'the first press spends the power lesson — the card never waits on a second press');
  const survivalHud = readFileSync(new URL('../src/ui/survivalHud.js', import.meta.url), 'utf8');
  assert.match(survivalHud, /isSwarmGlass\(this\.state\) \? getSwarmTeaching\(\) : null/,
    'the round brief takes the lane for Swarm glass ONLY — the Gauntlet keeps its cast strip');
  assert.match(survivalHud, /repeat: true/, 'the round brief is the one card allowed back on Again');
  assert.match(survivalHud, /: SWARM_TEACH_MECHANIC\.line,/,
    'the brief (every round but a shoot-first round one) and the first-sighting card share the Line mechanic one catch retires');

  const announce = readFileSync(new URL('../src/systems/survivalAnnounce.js', import.meta.url), 'utf8');
  assert.match(announce, /_swarmTeach\(/, 'a first sighting inside Swarm goes through the card seam');
  assert.match(announce, /bus\.emit\('swarm:teach'/, 'the lesson crosses the bus as swarm:teach');
  assert.match(announce, /run\.ruleset !== 'swarm'\) return false/,
    'the Gauntlet and endless non-Swarm runs keep the spoken tutorial line');

  // The old free-standing top-left cast strip must not draw in a Swarm run once the lane owns it.
  const hud = readFileSync(new URL('../src/ui/survivalHud.js', import.meta.url), 'utf8');
  assert.match(hud, /this\._cast = null;\s*\n\s*this\._castUntil = -1;/,
    'the HUD keeps no top-left cast card of its own once the lane owns the brief');

  // The lane must never seat on the Stage's speaker slot: that seat belongs to the cast's face
  // cards and the one-voice yield CSS hides it under every tell and danger line.
  const lane = readFileSync(new URL('../src/ui/swarmTeaching.js', import.meta.url), 'utf8');
  assert.doesNotMatch(lane, /getStage|stage\.show\(/,
    'the lane draws on its own seat — one teaching card at a time, owner demo 2026-11-23');
});

const ROPE = Object.freeze({ id: 'swarm:lesson:rope', mechanic: SWARM_TEACH_MECHANIC.ropeThrow, kicker: 'Line',
  verb: 'tether', sticky: true, line: 'Rope a rock, then tap again to throw' });

function laneText(lane) {
  const host = lane.laneEl();
  return host ? host.children.map((c) => c.textContent + ' ' + c.children.map((k) => k.textContent).join(' ')).join(' | ') : '';
}

test('round one: the rope card is first and names the live Line key; the shoot line and the first sighting wait behind it', () => {
  const state = createState();
  state.playerId = 1;
  withLane(({ lane, bus }) => {
    bus.emit('swarm:teachGate', { hold: true });
    assert.equal(lane.offer(BRIEF), 'held', 'the round brief (the shoot line) waits while the rope lesson is unlearned');
    assert.equal(lane.offer(CODEX), 'held', 'the first-sighting card waits too: two cards never stack');
    bus.emit('swarm:teach', ROPE);
    assert.equal(lane.visibleId(), ROPE.id, 'the rope card is the first card the player meets');
    assert.deepEqual(lane.liveIds(), [ROPE.id], 'nothing else is on the glass or in the queue');
    assert.match(laneText(lane), /F . Line/, 'the kicker carries the live Line key from the binding map');
    assert.match(laneText(lane), /tap again to throw/i);
    // The live key comes from the binding map: rebinding changes the card.
    assert.ok(/RMB|F|Right/.test(laneText(lane)), 'a key is named on the card');
  }, { state });
});

test('round one: a latch or a reel does not retire the rope card; a real throw does, and the shoot line follows', () => {
  const state = createState();
  state.playerId = 1;
  withLane(({ lane, bus }) => {
    bus.emit('swarm:teachGate', { hold: true });
    lane.offer(BRIEF);
    lane.offer(CODEX);
    bus.emit('swarm:teach', ROPE);
    bus.emit('tether:latched', { sourceId: 1, targetId: 10 });
    assert.equal(lane.visibleId(), ROPE.id, 'roping a rock leaves the rope card up');
    bus.emit('tether:reel', { sourceId: 1, targetId: 10 });
    assert.equal(lane.visibleId(), ROPE.id, 'a reel with no throw leaves it up');
    bus.emit('massline:throw', { cut: { accepted: true } });
    assert.equal(lane.visibleId(), BRIEF.id, 'the throw retires the rope card and the shoot line takes the seat');
    assert.deepEqual(lane.queuedIds(), [CODEX.id, 'swarm:target:lesson'], 'the first-sighting card follows the brief, and the Tab card queues behind it (never beside it)');
    bus.emit('swarm:teach', ROPE);
    assert.equal(lane.liveIds().includes(ROPE.id), false, 'once learned, the rope card never shows again this session');
  }, { state });
});

test('round one: with no throw the rope window releases the shoot line but never retires the rope card', () => {
  const state = createState();
  withLane(({ lane, bus }) => {
    bus.emit('swarm:teachGate', { hold: true });
    lane.offer(BRIEF);
    bus.emit('swarm:teach', ROPE);
    assert.equal(lane.visibleId(), ROPE.id);
    bus.emit('swarm:teachGate', { hold: false, reason: 'window' });
    assert.equal(lane.visibleId(), ROPE.id, 'the window closing only lets the held cards queue; the rope card stays until a throw');
    assert.ok(lane.queuedIds().includes(BRIEF.id), 'the shoot line is queued behind the rope card');
  }, { state });
});

test('round one: the rope gate is open only until the player has thrown once in the session', () => {
  const state = createState();
  withLane(({ lane, bus }) => {
    bus.emit('massline:throw', {});
    bus.emit('swarm:teachGate', { hold: true });
    assert.equal(lane.offer(BRIEF), 'shown', 'a pilot who has thrown does not wait behind a rope lesson');
  }, { state });
});

test('a new round retires the previous round brief on the wave boundary', () => {
  withLane(({ lane, bus }) => {
    lane.offer(BRIEF);
    const followUp = {
      id: 'swarm:brief:1:line-object', mechanic: SWARM_TEACH_MECHANIC.ropeThrow, repeat: true,
      kicker: 'Line', title: 'Use the Line', line: 'Aim at a rock or canister, then use the Line',
    };
    assert.equal(lane.offer(followUp), 'shown', 'the rope follow-up is offered beside the brief');
    assert.equal(lane.used(SWARM_TEACH_MECHANIC.ropeThrow), true,
      'the offered card carries the live rope_throw token, so the mechanic can retire it');
    assert.equal(lane.offer(followUp), 'shown', 'the boundary case re-offers the same follow-up card');
    assert.equal(lane.visibleId(), BRIEF.id, 'round one brief owns the seat');
    bus.emit('run:waveStarted', { wave: 2, tick: 1 });
    assert.equal(lane.visibleId(), null, 'round one brief left the glass at the boundary');
    assert.deepEqual(lane.liveIds(), [], 'its follow-up left with it');
    // The HUD offers the new round's brief on the same beat; it takes the free seat at once.
    assert.equal(lane.offer({ ...BRIEF, id: 'swarm:brief:2', kicker: 'ROUND 2', title: 'Second Helpings' }), 'shown');
    assert.equal(lane.visibleId(), 'swarm:brief:2', 'only the current round brief is on the glass');
  });
});

test('Run Over empties the teaching lane with every other combat callout', () => {
  withLane(({ lane, bus }) => {
    lane.offer(BRIEF);
    lane.offer(CODEX);
    assert.equal(lane.visibleId(), BRIEF.id);
    bus.emit('run:ended', { outcome: 'defeat' });
    assert.equal(lane.visibleId(), null);
    assert.deepEqual(lane.liveIds(), [], 'nothing prints through the results sheet');
  });
});

test('every hull the lane teaches on a mechanic exists in the roster and names a real token', () => {
  const ids = new Set(ENEMY_TYPES.map((def) => def.id));
  for (const [enemyId, mechanic] of Object.entries(SWARM_TEACH_MECHANIC_BY_ENEMY)) {
    assert.ok(ids.has(enemyId), `${enemyId} must be a real roster hull`);
    assert.match(mechanic, /^(line|power:.+)$/, `${enemyId}'s mechanic must name a verb the player can use`);
  }
});

test('the latch resolution reads the same hull id the announcer reads (data.lootTableId)', () => {
  withLane(({ lane, bus }) => {
    lane.offer(CODEX);
    // A latch whose target id resolves to nothing in the world teaches nothing.
    bus.emit('tether:latched', { sourceId: 1, targetId: 9999 });
    assert.equal(lane.visibleId(), CODEX.id);
    bus.emit('tether:latched', { sourceId: 1, targetId: null });
    assert.equal(lane.visibleId(), CODEX.id);
    // The detonator dart is a taught Line hull too: catching one counts the same as a Wasp.
    lane.retire(CODEX.id);
    resetSwarmTeachingSession();
  });
  resetSwarmTeachingSession();
  const env = installDom();
  const bus = createBus();
  const state = createState();
  state.entities = { get: (id) => (id === 21 ? { id: 21, type: 'ship', data: { lootTableId: 'detonator_dart' } } : null) };
  const lane = mountSwarmTeaching({ bus, state, ttlMs: 60_000 });
  try {
    bus.emit('ui:loadingHidden', { mode: 'flight' });
    lane.offer({ ...CODEX, id: 'swarm:teach:detonator_dart' });
    bus.emit('tether:latched', { sourceId: 1, targetId: 21 });
    assert.equal(lane.visibleId(), null, 'a taught hull on the Line retires the Line lesson');
  } finally {
    lane.destroy();
    resetSwarmTeachingSession();
    env.restore();
  }
});

test('a later run whose rope card was already shown does not hold the shoot line behind a gate that cannot open', () => {
  const state = createState();
  state.playerId = 1;
  withLane(({ lane, bus }) => {
    // Run one: the gate holds, the rope card shows, the pilot never throws.
    bus.emit('swarm:teachGate', { hold: true });
    bus.emit('swarm:teach', ROPE);
    assert.equal(lane.visibleId(), ROPE.id);
    bus.emit('run:ended', {});
    // Run two in the same page session: the rope card is spent, so nothing may wait for it.
    bus.emit('swarm:teachGate', { hold: true });
    assert.notEqual(lane.offer(BRIEF), 'held', 'the round brief is offered at once, not after the 8 s rope window');
  }, { state });
});

test('the rope card outlives the rope window and retires only on a real throw; the held cards queue behind it', () => {
  const state = createState();
  state.playerId = 1;
  withLane(({ lane, bus }) => {
    bus.emit('swarm:teachGate', { hold: true });
    assert.equal(lane.offer(BRIEF), 'held');
    bus.emit('swarm:teach', ROPE);
    assert.equal(lane.visibleId(), ROPE.id);
    // The sim's window closes with no throw: the held cards are released, the rope card stays.
    bus.emit('swarm:teachGate', { hold: false, reason: 'window' });
    assert.equal(lane.visibleId(), ROPE.id, 'no throw yet: the rope card is still showing');
    assert.ok(lane.queuedIds().includes(BRIEF.id), 'the round brief waits behind the rope card');
    // A real throw retires the rope card and the next card seats.
    bus.emit('massline:throw', {});
    assert.equal(lane.visibleId(), BRIEF.id, 'the throw retires the rope card and the brief seats');
  }, { state });
});

test('the Tab card queues behind the round-one cards and the first Tab retires it for the session', () => {
  const state = createState();
  state.playerId = 1;
  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const prevWindow = globalThis.window;
  const keydown = [];
  globalThis.window = { addEventListener: (type, fn) => { if (type === 'keydown') keydown.push(fn); }, removeEventListener() {} };
  try { withLane(({ lane, bus }) => {
    bus.emit('swarm:teachGate', { hold: true });
    bus.emit('massline:throw', { cut: { accepted: true } });
    assert.ok(lane.liveIds().includes('swarm:target:lesson'), 'round one offers the Tab card once the rope lesson is done');
    assert.match(laneText(lane), /Tab/, 'the card names the Tab key');
    for (const fn of keydown) fn({ code: 'Tab' });
    assert.equal(lane.liveIds().includes('swarm:target:lesson'), false, 'the first Tab retires it');
  }, { state }); } finally { if (hadWindow) globalThis.window = prevWindow; else delete globalThis.window; }
});

// WSA — quiet combat kill feed. (The per-gun heat readability half is SUPERSEDED by
// Wave B (fh2-refvid-01) + the heat-display follow-up: player heat and
// src/ui/weaponHeat.js are deleted; see test/weapon-heat-readability.test.mjs.)
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import {
  resolveKillVictimName,
  resolveKillCauseLabel,
  shouldShowKillFeedEntry,
  formatKillFeedEntry,
  killFeedSentence,
  createKillFeed,
} from '../src/ui/killFeed.js';

function killState(overrides = {}) {
  return {
    playerId: 1,
    mode: 'flight',
    entities: new Map([
      [1, { id: 1, type: 'ship', pos: { x: 0, z: 0 }, data: {} }],
      [7, { id: 7, type: 'ship', pos: { x: 100, z: 0 }, data: { name: 'Redhand Voss' } }],
      [8, { id: 8, type: 'asteroid', pos: { x: 50, z: 0 }, data: {} }],
    ]),
    ...overrides,
  };
}

test('resolveKillVictimName names ships and skips non-combat bodies', () => {
  const state = killState();
  assert.equal(resolveKillVictimName({ id: 7 }, state), 'Redhand Voss');
  assert.equal(resolveKillVictimName({ id: 8 }, state), null, 'asteroids never named');
  // null-safe garbage
  assert.equal(resolveKillVictimName(null, state), null);
  assert.equal(resolveKillVictimName({}, state), null);
  // never a raw snake_case id as copy
  const raw = killState();
  raw.entities.set(9, { id: 9, type: 'ship', pos: { x: 0, z: 0 }, data: { name: 'raider_scout_m' } });
  const named = resolveKillVictimName({ id: 9 }, raw);
  assert.ok(!named || !/^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(named), 'no raw snake_case ids');
});

test('resolveKillCauseLabel covers canonical, chain and environmental causes', () => {
  assert.equal(resolveKillCauseLabel({ cause: 'thrown' }), 'Thrown');
  assert.equal(resolveKillCauseLabel({ cause: 'terrain_collision' }), 'Wall crush');
  assert.equal(resolveKillCauseLabel({ cause: 'terrain_collision', presentation: { cause: 'terrain_collision', surface: 'craft' } }), 'Ram');
  assert.equal(resolveKillCauseLabel({ cause: 'explosive' }), 'Blast');
  assert.equal(resolveKillCauseLabel({ cause: 'furnace' }), 'Furnace');
  assert.equal(resolveKillCauseLabel({ cause: 'crusher' }), 'Pressed');
  assert.equal(resolveKillCauseLabel({ cause: 'ship_collision' }), 'Collision');
  assert.equal(resolveKillCauseLabel({ cause: 'kinetic' }), 'Guns');
  // SHIFT-02: a payload with no cause and no weapon origin is not a gun kill; it stays unknown.
  assert.equal(resolveKillCauseLabel({}), 'Unknown');
  assert.equal(resolveKillCauseLabel({ cause: 'generic', provenance: { kind: 'weapon' } }), 'Guns');
});

test('shouldShowKillFeedEntry gates player, swarm, proximity and settings', () => {
  const state = killState();
  // player-caused always shows
  assert.equal(shouldShowKillFeedEntry({ id: 7, killerId: 1, cause: 'kinetic' }, state), true);
  // presentation-attributed player cause also shows
  assert.equal(shouldShowKillFeedEntry({ id: 7, presentation: { playerCaused: true, cause: 'thrown' }, cause: 'thrown' }, state), true);
  // distant npc-vs-npc kill in adventure: hidden
  const far = killState();
  far.entities.set(10, { id: 10, type: 'ship', pos: { x: 5000, z: 0 }, data: { name: 'Far Trader' } });
  assert.equal(shouldShowKillFeedEntry({ id: 10, killerId: 7, cause: 'kinetic', pos: { x: 5000, z: 0 } }, far), false);
  // same kill within 900 WU: shown
  const near = killState();
  near.entities.set(11, { id: 11, type: 'ship', pos: { x: 400, z: 0 }, data: { name: 'Near Trader' } });
  assert.equal(shouldShowKillFeedEntry({ id: 11, killerId: 7, cause: 'kinetic', pos: { x: 400, z: 0 } }, near), true);
  // swarm run shows everything
  const swarm = killState({ run: { kind: 'survival', phase: 'active' } });
  assert.equal(shouldShowKillFeedEntry({ id: 10, killerId: 7, cause: 'kinetic' }, { ...swarm, entities: far.entities }), true);
  // player self-death never shows
  assert.equal(shouldShowKillFeedEntry({ id: 1, killerId: 7 }, state), false);
  // asteroid never shows
  assert.equal(shouldShowKillFeedEntry({ id: 8, killerId: 1 }, state), false);
  // settings opt-out
  const off = killState({ settings: { gameplay: { showKillFeed: false } } });
  assert.equal(shouldShowKillFeedEntry({ id: 7, killerId: 1 }, off), false);
});

test('formatKillFeedEntry composes victim, cause and player accent', () => {
  const state = killState();
  const entry = formatKillFeedEntry({ id: 7, killerId: 1, cause: 'thrown' }, state);
  assert.equal(entry.victim, 'Redhand Voss');
  assert.equal(entry.cause, 'Thrown');
  assert.equal(entry.playerCaused, true);
  assert.equal(entry.killerLabel, 'You');
  const world = formatKillFeedEntry({ id: 7, killerId: 9, cause: 'kinetic', pos: { x: 100, z: 0 } }, state);
  assert.equal(world.killerLabel, null);
  assert.equal(formatKillFeedEntry({ id: 8, killerId: 1 }, state), null);
});

// Minimal DOM stub — enough for the presenter without a browser.
function stubDocument() {
  const nodes = [];
  function makeNode(tag) {
    const node = {
      tagName: tag, children: [], style: {}, dataset: {}, textContent: '',
      className: '', id: '', parentNode: null,
      classList: {
        _set: new Set(),
        add(...cs) { cs.forEach((c) => this._set.add(c)); },
        remove(...cs) { cs.forEach((c) => this._set.delete(c)); },
        contains(c) { return this._set.has(c); },
      },
      appendChild(child) { child.parentNode = node; node.children.push(child); },
      removeChild(child) { node.children = node.children.filter((c) => c !== child); child.parentNode = null; },
      setAttribute() {},
    };
    nodes.push(node);
    return node;
  }
  const head = makeNode('head');
  const body = makeNode('body');
  const doc = {
    head, body, documentElement: makeNode('html'),
    createElement: (tag) => makeNode(tag),
    getElementById: (id) => nodes.find((n) => n.id === id) || null,
  };
  body.ownerDocument = doc;
  return doc;
}

test('createKillFeed caps at four rows, expires on TTL, destroy cleans up', () => {
  const doc = stubDocument();
  const emissions = [];
  const bus = {
    on(ev, fn) { emissions.push(fn); return () => emissions.splice(emissions.indexOf(fn), 1); },
  };
  const state = killState();
  const feed = createKillFeed({ bus, state, root: doc.body });
  assert.ok(feed.el, 'mounts');
  // six kills at once — only four rows survive
  for (let i = 0; i < 6; i++) {
    feed.push({ victim: 'Raider ' + i, cause: 'Guns', playerCaused: true, killerLabel: 'You' });
  }
  assert.equal(feed.el.children.length, 4, 'max 4 rows');
  // TTL expiry: tick is frame-driven (dt clamped to 0.5s) — 4.5s hold + 0.4s fade, then gone
  for (let i = 0; i < 11; i++) feed.tick(0.5);
  assert.equal(feed.el.children.length, 0, 'rows expire');
  // bus wiring: an entity:killed emission reaches the feed
  assert.equal(emissions.length, 1);
  emissions[0]({ id: 7, killerId: 1, cause: 'thrown' });
  assert.equal(feed.el.children.length, 1);
  assert.ok(feed.el.children[0].className.includes('is-player'), 'player accent');
  feed.destroy();
  assert.equal(feed.el.children.length, 0);
  assert.equal(emissions.length, 0, 'unsubscribes cleanly');
  assert.equal(feed.el.parentNode, null, 'detaches from the root');
});

test('Swarm keeps accidental wall crashes out of the combat toast lane', () => {
  const state = killState({ run: { kind: 'survival', phase: 'active', ruleset: 'swarm' } });
  state.entities.set(10, { id: 10, type: 'ship', data: { name: 'Wasp' } });
  state.entities.set(11, { id: 11, type: 'ship', data: { name: 'Iron Maw', boss: { kind: 'swarm', wave: 0 } } });
  const crash = {
    id: 10, type: 'ship', killerId: null, pos: { x: 1400, z: 0 },
    presentation: { cause: 'terrain_collision', surface: 'structure', playerCaused: false },
  };
  const bus = createBus();
  const lines = [];
  const feed = createKillFeed({ bus, state, root: stubDocument().body, sink(entry) {
    lines.push(killFeedSentence(entry));
    return true;
  } });
  try {
    bus.emit('entity:killed', crash);
    bus.emit('entity:killed', { ...crash, killerId: 9 });
    assert.deepEqual(lines, [], 'unrelated room impacts cannot take a toast seat');

    bus.emit('entity:killed', { ...crash, presentation: { ...crash.presentation,
      impactLink: { actorId: state.playerId, tag: 'massline_throw' },
    } });
    bus.emit('entity:killed', { ...crash, killerId: state.playerId });
    bus.emit('entity:killed', { ...crash, id: 11 });
    assert.deepEqual(lines, [
      'You wrecked the Wasp with the Rope',
      'You smashed the Wasp into the wall',
      'The Iron Maw smashed into the wall',
    ]);

    state.run = null;
    bus.emit('entity:killed', { ...crash, pos: { x: 100, z: 0 } });
    assert.equal(lines[3], 'The Wasp smashed into the wall');
  } finally { feed.destroy(); }
});

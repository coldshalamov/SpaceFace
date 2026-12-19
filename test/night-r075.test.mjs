// R075 — encounterDirector hot-path lookup pins.
//
// Changed sites: _onCombatDamage (both branches) now consults the existing
// squadMembership index first — verified against the live roster, with the original
// Object.keys walk kept verbatim as fallback — and resolve() builds the adopted-nest
// lookup once per resolve instead of scanning nestAdoptedIds per straggler.
//
// Before/mutant traces (per pin):
// - Indexed-hit pins assert zero dir.live enumerations and roster reads bounded to the
//   owning roster. BEFORE code always enumerated dir.live (Object.keys) and scanned every
//   earlier roster, so both counters fail before the change.
// - Fallback pins (unindexed script-pushed ids, stale membership, dual containment) assert
//   the ORIGINAL walk outcome. They pass before and after; they fail on a mutant that
//   trusts the index without verification/fallback (the shape a careless fast path takes).
// - The resolve pin counts nestAdoptedIds index reads through a Proxy array: BEFORE reads
//   ~squad*adopted, AFTER reads adopted once (Set build). Fails before.
//
// Producers are real: rosters are built through director.spawnShips (the entitySpec
// self-registered-spawn path), removal through director._onEntityGone, adoption through
// director.adoptNestActor, and damage through director._onCombatDamage (the bus handler
// is a one-line forward to it). Script-style roster pushes mirror encounterScripts.js,
// whose live.ids.push calls never touch squadMembership.

import assert from 'node:assert/strict';
import test from 'node:test';

import { encounterDirector } from '../src/systems/encounterDirector.js';

const PLAYER_ID = 1;

function makeHarness(idQueue = []) {
  const entities = new Map();
  const player = {
    id: PLAYER_ID, type: 'ship', alive: true,
    hull: 400, hullMax: 400, shield: 200, shieldMax: 200,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: {}, data: {},
  };
  entities.set(PLAYER_ID, player);
  const state = {
    playerId: PLAYER_ID,
    entities,
    entityList: [player],
    simTime: 0,
    tick: 0,
    player: { flags: {}, credits: 0, cargo: { items: {} } },
    onboarding: { active: false, finished: true },
    ui: {},
    world: { currentSectorId: 'sector_r075' },
    meta: { seed: 4242 },
    missions: { active: [] },
  };
  const events = [];
  const dir = Object.create(encounterDirector);
  dir.state = state;
  let nextId = 1000;
  dir.helpers = {
    // The production spawn seam: spawnShips hands over a finished spec; the stub owns
    // only id assignment + entity registration, exactly what core's spawnEntity does.
    spawnEntity(spec) {
      const id = idQueue.length ? idQueue.shift() : nextId++;
      const ent = {
        id, type: spec.type || 'ship', alive: true,
        pos: spec.pos ? { ...spec.pos } : { x: 0, z: 0 },
        vel: spec.vel ? { ...spec.vel } : { x: 0, z: 0 },
        radius: spec.radius ?? 10, hull: spec.hull ?? 100, hullMax: spec.hullMax ?? 100,
        team: spec.team ?? 1, flags: {},
        data: spec.data || {},
      };
      entities.set(id, ent);
      return ent;
    },
  };
  dir.bus = {
    emit(name, payload) { events.push({ name, payload }); },
    on() {},
  };
  // Create the transient director bag exactly as production would (first damage event).
  dir._watchHarassDamage({ attackerId: 0, targetId: PLAYER_ID, amount: 0 });
  delete state.encounterDirector.harassWatch[0];

  function makeLive(id, extra = {}) {
    return {
      id, squadId: id, sectorId: 'sector_r075', zoneId: 'zone_r075', zoneName: 'Fixture Zone',
      shapeId: 'r075_fixture', script: 'r075_fixture',
      shape: { id: 'r075_fixture', cooldownS: 300, receipts: { escaped: 'gone' }, motive: 'fixture' },
      plan: { motive: 'fixture', engagementTrigger: 'fixture', ships: [] },
      causality: { fingerprint: `fp_${id}`, varietyKey: `vk_${id}`, motiveId: 'm_r075' },
      phase: 'conflict', ids: [], roles: {}, propIds: [], data: {},
      anchor: { x: 0, z: 0 }, zoneRadius: 400, startedAt: 0,
      ...extra,
    };
  }

  function register(live) {
    state.encounterDirector.live[live.id] = live;
    return live;
  }

  // Real producer: director.spawnShips through the entitySpec path (fresh ids, indexed).
  function spawnInto(live, count) {
    const ships = [];
    for (let i = 0; i < count; i++) {
      ships.push({
        entitySpec: { type: 'ship', pos: { x: 100 + i * 10, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, hullMax: 100, hull: 100 },
        archetype: 'r075_stub', level: 1, context: 'encounter', role: 'squad',
        pos: { x: 100 + i * 10, z: 0 },
      });
    }
    return dir.spawnShips(live, ships);
  }

  // Script-style roster push (encounterScripts.js pattern): ids enter live.ids without
  // ever touching squadMembership.
  function scriptPush(live, entityId, role = 'squad') {
    live.ids.push(entityId);
    live.roles[entityId] = role;
  }

  // Observable counters: numeric-index reads on roster arrays (what includes() walks)
  // and ownKeys enumerations of dir.live (what Object.keys(dir.live) costs).
  function countRosterReads(lives) {
    const counter = { reads: 0 };
    for (const live of lives) {
      const raw = live.ids;
      live.ids = new Proxy(raw, {
        get(target, prop, receiver) {
          if (typeof prop === 'string' && /^(0|[1-9]\d*)$/.test(prop)) counter.reads++;
          return Reflect.get(target, prop, receiver);
        },
      });
    }
    return counter;
  }

  function countLiveEnumerations() {
    const counter = { enumerations: 0 };
    const raw = state.encounterDirector.live;
    state.encounterDirector.live = new Proxy(raw, {
      ownKeys(target) {
        counter.enumerations++;
        return Reflect.ownKeys(target);
      },
    });
    return counter;
  }

  return { state, entities, events, dir, makeLive, register, spawnInto, scriptPush, countRosterReads, countLiveEnumerations };
}

test('player hit on an indexed squad member stamps only its owner without enumerating dir.live', () => {
  const h = makeHarness();
  const a = h.register(h.makeLive('enc_a'));
  const b = h.register(h.makeLive('enc_b'));
  const c = h.register(h.makeLive('enc_c'));
  h.spawnInto(a, 6);
  h.spawnInto(b, 6);
  const cIds = h.spawnInto(c, 6);
  const reads = h.countRosterReads([a, b, c]);
  const enums = h.countLiveEnumerations();
  h.state.simTime = 10;
  h.dir._onCombatDamage({ attackerId: PLAYER_ID, targetId: cIds[0], applied: 1, amount: 1 });
  assert.equal(c.lastPlayerExchangeAt, 10, 'owning encounter stamped');
  assert.equal(a.lastPlayerExchangeAt, undefined, 'earlier encounter untouched');
  assert.equal(b.lastPlayerExchangeAt, undefined, 'earlier encounter untouched');
  // BEFORE: Object.keys(dir.live) once + 6+6 roster reads before reaching c. Fails before.
  assert.equal(enums.enumerations, 0, 'no dir.live enumeration on the indexed path');
  assert.ok(reads.reads <= 3, `roster reads bounded to owner verification, saw ${reads.reads}`);
});

test('player hit on a script-pushed (unindexed) member still finds its owner via the fallback walk', () => {
  const h = makeHarness();
  const a = h.register(h.makeLive('enc_a'));
  const b = h.register(h.makeLive('enc_b'));
  h.spawnInto(a, 3);
  const stray = h.dir.helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, hullMax: 100, hull: 100 });
  h.scriptPush(b, stray.id);
  const enums = h.countLiveEnumerations();
  h.state.simTime = 11;
  h.dir._onCombatDamage({ attackerId: PLAYER_ID, targetId: stray.id, applied: 1, amount: 1 });
  assert.equal(b.lastPlayerExchangeAt, 11, 'fallback walk stamps the script-owned encounter');
  assert.equal(a.lastPlayerExchangeAt, undefined, 'non-owner untouched');
  assert.equal(enums.enumerations, 1, 'fallback enumerated dir.live exactly once');
});

test('stale membership (roster reassigned script-side) falls back instead of stamping the stale live', () => {
  const h = makeHarness();
  const a = h.register(h.makeLive('enc_a'));
  const b = h.register(h.makeLive('enc_b'));
  const [moved] = h.spawnInto(a, 2); // indexed -> a
  a.ids = a.ids.filter((id) => id !== moved); // script-side reassignment: index now stale
  h.scriptPush(b, moved);
  const enums = h.countLiveEnumerations();
  h.state.simTime = 12;
  h.dir._onCombatDamage({ attackerId: PLAYER_ID, targetId: moved, applied: 1, amount: 1 });
  assert.equal(b.lastPlayerExchangeAt, 12, 'actual container stamped');
  assert.equal(a.lastPlayerExchangeAt, undefined, 'stale index target not stamped');
  assert.equal(enums.enumerations, 1, 'fallback enumerated dir.live exactly once');
});

test('same-id respawn after entity:destroyed stamps the new owner and leaves the retained stamp unchanged', () => {
  const h = makeHarness([201, 202, 201]);
  const a = h.register(h.makeLive('enc_a'));
  const b = h.register(h.makeLive('enc_b'));
  h.spawnInto(a, 2); // ids 201, 202 indexed -> a
  h.state.simTime = 5;
  h.dir._onCombatDamage({ attackerId: PLAYER_ID, targetId: 201, applied: 1, amount: 1 });
  assert.equal(a.lastPlayerExchangeAt, 5);
  // Production order: map delete first, then entity:destroyed.
  h.entities.delete(201);
  h.dir._onEntityGone({ id: 201 });
  assert.ok(!a.ids.includes(201), 'gone id removed from the old roster');
  const [respawned] = h.spawnInto(b, 1); // stub reissues 201 -> indexed -> b
  assert.equal(respawned, 201);
  const enums = h.countLiveEnumerations();
  h.state.simTime = 9;
  h.dir._onCombatDamage({ attackerId: PLAYER_ID, targetId: 201, applied: 1, amount: 1 });
  assert.equal(b.lastPlayerExchangeAt, 9, 'recycled id stamps its new owner');
  assert.equal(a.lastPlayerExchangeAt, 5, 'retained old stamp unchanged after recycle');
  // BEFORE enumerated dir.live here (1) even though the outcome matched. Fails before.
  assert.equal(enums.enumerations, 0, 'indexed respawn needs no dir.live enumeration');
});

test('duplicate roster entries within one live stamp that live once via the indexed path', () => {
  const h = makeHarness([301]);
  const a = h.register(h.makeLive('enc_a'));
  const b = h.register(h.makeLive('enc_b'));
  h.spawnInto(a, 1);
  h.spawnInto(b, 2);
  h.scriptPush(a, 301); // duplicate entry in the owning roster
  const enums = h.countLiveEnumerations();
  h.state.simTime = 13;
  h.dir._onCombatDamage({ attackerId: PLAYER_ID, targetId: 301, applied: 1, amount: 1 });
  assert.equal(a.lastPlayerExchangeAt, 13, 'owning live stamped');
  assert.equal(b.lastPlayerExchangeAt, undefined, 'other live untouched');
  assert.equal(enums.enumerations, 0, 'no dir.live enumeration');
});

test('NPC hit on the player stamps the indexed attacker owner without enumerating dir.live', () => {
  const h = makeHarness();
  const a = h.register(h.makeLive('enc_a'));
  const b = h.register(h.makeLive('enc_b'));
  const c = h.register(h.makeLive('enc_c'));
  h.spawnInto(a, 4);
  h.spawnInto(b, 4);
  const [attacker] = h.spawnInto(c, 4);
  const reads = h.countRosterReads([a, b, c]);
  const enums = h.countLiveEnumerations();
  h.state.simTime = 7;
  h.dir._onCombatDamage({ attackerId: attacker, targetId: PLAYER_ID, applied: 1, amount: 1 });
  assert.equal(c.lastPlayerExchangeAt, 7, 'attacker owner stamped');
  assert.equal(a.lastPlayerExchangeAt, undefined, 'earlier encounter untouched');
  assert.equal(b.lastPlayerExchangeAt, undefined, 'earlier encounter untouched');
  // BEFORE: one enumeration + 4+4 reads before reaching c. Fails before.
  assert.equal(enums.enumerations, 0, 'no dir.live enumeration on the indexed path');
  assert.ok(reads.reads <= 3, `roster reads bounded to owner verification, saw ${reads.reads}`);
  assert.ok(h.state.encounterDirector.harassWatch[attacker], 'harass watch still fed');
});

test('stale membership on the NPC attacker falls back instead of stamping the stale live', () => {
  const h = makeHarness();
  const a = h.register(h.makeLive('enc_a'));
  const b = h.register(h.makeLive('enc_b'));
  const [moved] = h.spawnInto(a, 2); // indexed -> a
  a.ids = a.ids.filter((id) => id !== moved); // script-side reassignment: index now stale
  h.scriptPush(b, moved);
  const enums = h.countLiveEnumerations();
  h.state.simTime = 15;
  h.dir._onCombatDamage({ attackerId: moved, targetId: PLAYER_ID, applied: 1, amount: 1 });
  assert.equal(b.lastPlayerExchangeAt, 15, 'actual container stamped');
  assert.equal(a.lastPlayerExchangeAt, undefined, 'stale index target not stamped');
  assert.equal(enums.enumerations, 1, 'fallback enumerated dir.live exactly once');
});

test('NPC hit by an unindexed attacker stamps every containing live (fallback walk preserved)', () => {
  const h = makeHarness();
  const a = h.register(h.makeLive('enc_a'));
  const b = h.register(h.makeLive('enc_b'));
  h.spawnInto(a, 2);
  h.spawnInto(b, 2);
  const stray = h.dir.helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, hullMax: 100, hull: 100 });
  h.scriptPush(a, stray.id);
  h.scriptPush(b, stray.id); // dual containment, never indexed
  const enums = h.countLiveEnumerations();
  h.state.simTime = 14;
  h.dir._onCombatDamage({ attackerId: stray.id, targetId: PLAYER_ID, applied: 1, amount: 1 });
  assert.equal(a.lastPlayerExchangeAt, 14, 'first container stamped');
  assert.equal(b.lastPlayerExchangeAt, 14, 'second container stamped (stamp-all fallback)');
  assert.equal(enums.enumerations, 1, 'fallback enumerated dir.live exactly once');
});

test('resolve consults the adopted nest cast once, not per straggler', () => {
  const h = makeHarness();
  const nest = h.register(h.makeLive('enc_nest', {
    shapeId: 'the_nest',
    shape: { id: 'the_nest', cooldownS: 300, receipts: { escaped: 'gone' }, motive: 'fixture' },
  }));
  const ids = h.spawnInto(nest, 12);
  const adopted = ids.slice(6); // last six cast members are adopted world actors
  for (const id of adopted) {
    assert.equal(h.dir.adoptNestActor(nest, h.entities.get(id), 'squad'), true, 'adopted through the real seam');
  }
  const counter = { reads: 0 };
  const rawAdopted = nest.data.nestAdoptedIds;
  nest.data.nestAdoptedIds = new Proxy(rawAdopted, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && /^(0|[1-9]\d*)$/.test(prop)) counter.reads++;
      return Reflect.get(target, prop, receiver);
    },
  });
  h.state.simTime = 20;
  h.dir.resolve(nest, 'escaped');
  assert.equal(h.state.encounterDirector.live.enc_nest, undefined, 'encounter resolved and removed');
  for (const id of ids.slice(0, 6)) {
    assert.equal(h.entities.get(id).data.despawnAt, 65, 'unadopted straggler departs at now+45');
  }
  for (const id of adopted) {
    assert.equal(h.entities.get(id).data.despawnAt, undefined, 'adopted actor released intact, no despawn stamp');
  }
  // BEFORE: 6 unadopted x 6 reads + adopted scans 7..12 = ~93 reads. Fails before.
  assert.ok(counter.reads <= 8, `adopted roster read once (${counter.reads} reads for 6 adopted)`);
});

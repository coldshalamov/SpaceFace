// fh2-u-food-web — the fauna eat each other: a predator closes on a grazer, the grazers
// scatter, and the kill is an ordinary death.
//
// Live producers only. The cast is the real site cast (materializeAlienEcology), the motion is
// the real tick (tickAlienEcology) and the death is the real one (combat.kill → entity:killed,
// handled by the same handler world.js wires). Nothing here sets a drive or a hunt by hand.
import test from 'node:test';
import assert from 'node:assert/strict';

import { ALIEN_SITES, FOOD_WEB } from '../src/data/alienEcology.js';
import { ensureAlienEcologyState } from '../src/data/alienEcologyState.js';
import { FAUNA_SPECIES, faunaSpeciesById } from '../src/data/alienFauna.js';
import { mulberry32, hash32 } from '../src/core/rng.js';
import { createBus } from '../src/core/eventBus.js';
import { combat } from '../src/systems/combat.js';
import {
  handleAlienEcologyEvent, materializeAlienEcology, tickAlienEcology,
  serializeAlienEcologyState, deserializeAlienEcologyState,
} from '../src/systems/alienEcology.js';

const DOCK = ALIEN_SITES.breathing_dock; // one furnace maw and its glassback herd
const DT = 1 / 60;
// The spawner seats the cast off the seed. Under this one the maw starts ~200 WU from its
// nearest glassback: a chase that can be watched, not a strike on the first tick.
const SEED = 2;

// The world seams ecology already runs through in world.js: the seeded spawner, the
// coordinate mapping, the bus with its entity:killed subscription, and the combat system.
function makeWorld({ player = null } = {}) {
  const sectorId = DOCK.sectorId;
  const state = {
    meta: { seed: SEED },
    simTime: 0,
    tick: 0,
    playerId: 1,
    entities: new Map(),
    entityList: [],
    player: { cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 40 } },
    world: { currentSectorId: sectorId, sectors: {} },
  };
  if (player) {
    state.entities.set(player.id, player);
    state.entityList.push(player);
  }
  const emitLog = [];
  const raw = createBus();
  const bus = {
    on: raw.on.bind(raw),
    emit: (type, payload) => { emitLog.push({ type, payload }); raw.emit(type, payload); },
  };
  let nextId = 100;
  const world = {
    state,
    bus,
    helpers: {
      mulberry32,
      hash32,
      spawnEntity: (spec) => {
        const e = { ...spec, id: nextId++, alive: true, pos: { x: spec.pos.x, z: spec.pos.z },
          vel: spec.vel || { x: 0, z: 0 } };
        state.entities.set(e.id, e);
        state.entityList.push(e);
        return e;
      },
    },
    _toGlobal: (local) => ({ x: local.x, z: local.z }),
    _toLocal: (pos) => ({ x: pos.x, z: pos.z }),
    active: { dressing: [], pois: [] },
  };
  world.registry = {
    get: (name) => (name === 'combat'
      ? { state, bus, helpers: world.helpers, kill: combat.kill } : null),
  };
  bus.on('entity:killed', (p) => handleAlienEcologyEvent(world, 'entity:killed', p || {}));
  materializeAlienEcology(world, { id: sectorId }, world.active); // every site the sector holds
  return { state, world, emitLog, ae: ensureAlienEcologyState(state) };
}

function faunaOf(state, speciesId, siteId = DOCK.siteId) {
  return state.entityList.filter((e) => e.type === 'fauna' && e.alive !== false
    && e.data?.ecology?.speciesId === speciesId && (!siteId || e.data.ecology.siteId === siteId));
}

function huntersOnField(state) {
  return state.entityList.filter((e) => e.alive !== false && e.data?.ecology?.driveState === 'hunt');
}

function step(h, ticks, each) {
  for (let i = 0; i < ticks; i += 1) {
    h.state.simTime += DT;
    h.state.tick += 1;
    tickAlienEcology(h.world, DT);
    if (each) each();
  }
}

function makePlayer() {
  return {
    id: 1, type: 'ship', alive: true, radius: 8, mass: 16, hull: 100, flags: {}, data: {},
    pos: { x: DOCK.center.x + 9000, z: DOCK.center.z + 9000 }, vel: { x: 0, z: 0 },
  };
}

const combatCtx = (h) => ({ state: h.state, bus: h.world.bus, helpers: h.world.helpers });

const speciesOf = (h, id) => {
  const e = h.state.entities.get(id);
  return e && e.data?.ecology?.speciesId;
};

// Take the dock herd down to its floor through the real death path (the player's kills),
// exactly as a long visit leaves it.
function floorTheDockHerd(h, player) {
  const herd = faunaOf(h.state, 'glassback');
  for (const g of herd.slice(0, herd.length - FOOD_WEB.herdFloor)) {
    combat.kill.call(combatCtx(h), g, player.id, { origin: { kind: 'legacy', id: 'test-gun' } });
  }
  assert.equal(faunaOf(h.state, 'glassback').length, FOOD_WEB.herdFloor);
}

test('a maw with a herd in range runs one down: the herd scatters and the kill is an ordinary death', () => {
  const h = makeWorld({ player: makePlayer() });
  const maw = faunaOf(h.state, 'furnace_maw')[0];
  const herd = faunaOf(h.state, 'glassback');
  assert.ok(maw, 'the dock casts a furnace maw');
  assert.ok(herd.length > FOOD_WEB.herdFloor, `the dock casts a herd worth hunting (${herd.length})`);

  const dockHunt = () => (h.ae.hunt && h.ae.hunt.predatorId === maw.id ? h.ae.hunt : null);
  const kills = [];
  h.world.bus.on('entity:killed', (p) => kills.push(p));
  const mawKills = () => kills.filter((k) => k.killerId === maw.id);
  let scattered = false;
  let huntersSeen = 0;
  const everyTick = () => {
    huntersSeen = Math.max(huntersSeen, huntersOnField(h.state).length);
    scattered = scattered || faunaOf(h.state, 'glassback').some((g) => g.data.ecology.driveState === 'flee');
  };

  step(h, 1, everyTick);
  assert.equal(maw.data.ecology.driveState, 'hunt');
  assert.equal(dockHunt().predatorId, maw.id);
  assert.ok(herd.some((g) => g.id === dockHunt().targetId), 'the target is a glassback of the same cast');

  // It closes: the maw turns off its spawn heading, then runs the prey down. By six seconds
  // the gap is well inside where the chase started (the prey is running the whole time).
  const prey = h.state.entities.get(dockHunt().targetId);
  const gap = () => Math.hypot(maw.pos.x - prey.pos.x, maw.pos.z - prey.pos.z);
  const start = gap();
  assert.ok(start > 150, `the chase starts at a distance (${start.toFixed(0)} WU)`);
  step(h, 6 * 60, everyTick);
  assert.equal(mawKills().length, 0, 'a chase is something to watch: it is not over at once');
  assert.ok(gap() < start - 20, `the maw closes on its prey (${start.toFixed(0)} → ${gap().toFixed(0)} WU)`);
  assert.equal(maw.data.ecology.driveState, 'hunt');

  // Watch the chase to its end. The herd scatters, and one hunt at most is live in the sector
  // (the yards and the moonlet in this sector field rams that lunge at swarms).
  for (let i = 0; i < FOOD_WEB.chaseS * 60 && mawKills().length === 0; i += 1) step(h, 1, everyTick);
  assert.equal(mawKills().length, 1, 'the chase ends in exactly one kill');
  assert.equal(mawKills()[0].id, prey.id);
  assert.equal(prey.alive, false);
  assert.ok(gap() <= maw.radius + prey.radius + FOOD_WEB.killPad + 1, 'the strike landed at the prey');
  assert.ok(huntersSeen <= 1, 'one hunt is live in the sector at a time');
  assert.ok(scattered, 'the rest of the herd scatters while the hunt is on');

  // An ordinary death: the site record files it, the harvest drops, the cast panics.
  const rec = h.ae.sites[DOCK.siteId];
  assert.equal(rec.fleeWave.speciesId, 'glassback');
  assert.ok(h.state.entityList.some((e) => e.type === 'pickup' && e.data.commodityId === 'cmdty_glass_back_scale'),
    'the kill sheds the glassback harvest like any other kill');
  assert.equal(maw.data.ecology.driveState, 'feed', 'a fed hunter holds over its kill');
  assert.equal(dockHunt(), null, 'the maw\'s hunt is over');

  // A fed hunter rests its full term, then gets the gate back before the rams that only
  // lunge — and never past the herd floor: one more kill, and after it the maw starts nothing.
  const killAt = h.state.simTime;
  let nextStart = null;
  for (let i = 0; i < (FOOD_WEB.fedS + 240) * 60 && nextStart === null; i += 1) {
    step(h, 1, everyTick);
    if (dockHunt()) nextStart = h.state.simTime;
  }
  assert.ok(nextStart !== null, 'the fed rest ends and the maw hunts again');
  assert.ok(nextStart - killAt >= FOOD_WEB.fedS,
    `a fed hunter rests its full term (${(nextStart - killAt).toFixed(0)} s >= ${FOOD_WEB.fedS} s)`);
  assert.ok(nextStart - killAt < FOOD_WEB.fedS + FOOD_WEB.escapeRestS * 2,
    `a ram\'s lunge does not starve the hunter that can catch (${(nextStart - killAt).toFixed(0)} s)`);
  assert.ok(huntersSeen <= 1, 'still one hunt per sector');
  for (let i = 0; i < FOOD_WEB.chaseS * 60 && mawKills().length < 2; i += 1) step(h, 1, everyTick);
  assert.equal(mawKills().length, 2);
  assert.equal(faunaOf(h.state, 'glassback').length, FOOD_WEB.herdFloor, 'the herd is down to the floor');
  let huntedAgain = false;
  // Past the rest a kill leaves: with the herd at the floor nothing starts.
  step(h, (FOOD_WEB.sectorRestS + 20) * 60, () => { huntedAgain = huntedAgain || !!dockHunt(); });
  assert.equal(huntedAgain, false, 'a hunter never takes the last of the herd');
  assert.equal(mawKills().length, 2);

  // The herd is whole again on the next visit: a hunter's kill is not the player's. Nothing
  // it took sits on the permanent dead set, so the next cast plans every herd slot.
  assert.equal(Object.keys(rec.deadFauna).length, 0, 'no hunter kill is on the permanent dead set');
  const before = new Set(h.state.entityList);
  materializeAlienEcology(h.world, { id: DOCK.sectorId }, h.world.active, [DOCK]);
  const arrived = h.state.entityList.filter((e) => !before.has(e));
  assert.equal(arrived.filter((e) => e.data?.ecology?.speciesId === 'glassback').length, herd.length);
});

test('the hunt never takes the player, and with no herd left a predator idles', () => {
  const player = makePlayer();
  const h = makeWorld({ player });
  const maw = faunaOf(h.state, 'furnace_maw')[0];
  const kills = [];
  h.world.bus.on('entity:killed', (p) => kills.push(p));
  const mawKills = () => kills.filter((k) => k.killerId === maw.id);
  const dockHunt = () => (h.ae.hunt && h.ae.hunt.predatorId === maw.id ? h.ae.hunt : null);

  // The player sits just outside the maw's panic ring, burning hot the whole time. The maw
  // starts its hunt on a cool hull, and drops it the moment the plume turns hot.
  player.pos.x = maw.pos.x + 300;
  player.pos.z = maw.pos.z;
  player.vel = { x: 60, z: 0 };
  let named = false;
  let huntedWhileCool = false;
  let charged = false;
  step(h, 10 * 60, () => {
    const hunt = h.ae.hunt;
    named = named || !!hunt && (hunt.targetId === player.id || hunt.predatorId === player.id);
    huntedWhileCool = huntedWhileCool || !!hunt && (maw.data.ecology.heatSat || 0) <= 3;
    charged = charged || maw.data.ecology.driveState === 'charge';
  });
  assert.equal(named, false, 'no hunt ever names the player');
  assert.equal(kills.some((k) => k.id === player.id), false);
  assert.equal(player.alive, true);
  assert.ok(huntedWhileCool, 'a cool hull nearby does not stop the maw hunting its own prey');
  assert.ok(charged, 'a provoked maw keeps its own rule: it still charges a hot plume');
  assert.equal(dockHunt(), null, 'a provoked maw is pulled off its hunt');
  assert.equal(mawKills().length, 0, 'nothing is run down while the maw is on a hot plume');

  // No herd left: the player has taken every glassback of the dock through the same death event.
  const herd = faunaOf(h.state, 'glassback');
  assert.ok(herd.length > 0);
  for (const g of herd) {
    combat.kill.call(combatCtx(h), g, player.id, { origin: { kind: 'legacy', id: 'test-gun' } });
  }
  assert.equal(faunaOf(h.state, 'glassback').length, 0);
  // The player's kills stay permanent, exactly as before.
  const rec = h.ae.sites[DOCK.siteId];
  assert.ok(herd.every((g) => rec.deadFauna[g.data.ecology.faunaKey] === true));
  // The player leaves the maw to itself: cold, and out of its notice ring.
  player.pos = { x: DOCK.center.x + 9000, z: DOCK.center.z + 9000 };
  player.vel = { x: 0, z: 0 };
  let hunted = false;
  // A full minute: past the rest the dropped hunt left, and longer than any chase.
  step(h, 60 * 60,
    () => { hunted = hunted || !!dockHunt() || maw.data.ecology.driveState === 'hunt'; });
  assert.equal(hunted, false, 'with no prey the maw starts no hunt: it idles');
  assert.equal(mawKills().length, 0);

  // The law in the data too: a hunter's list names fauna rows only, and only hunters carry one.
  for (const species of Object.values(FAUNA_SPECIES)) {
    const list = species.preysOn || [];
    if (list.length) assert.equal(species.role, 'hunter', `${species.id} hunts, so it is a hunter`);
    for (const id of list) {
      const prey = faunaSpeciesById(id);
      assert.ok(prey && prey.role !== 'hunter', `${species.id} preys on a non-hunter fauna row (${id})`);
    }
  }
});

test('a herd at its floor blocks only its own hunt: another site hunts in the same sector', () => {
  const player = makePlayer();
  const h = makeWorld({ player });
  const maw = faunaOf(h.state, 'furnace_maw')[0];
  floorTheDockHerd(h, player);

  // The maw is the sector's best hunter and its glassbacks are at the floor. The floor is a
  // ranking rule now: the maw's pair is skipped and the next site's hunt still starts.
  let sawDockHunt = false;
  let otherHunt = null;
  for (let i = 0; i < 180 * 60 && !otherHunt; i += 1) {
    step(h, 1, () => {
      if (h.ae.hunt && h.ae.hunt.predatorId === maw.id) sawDockHunt = true;
      if (h.ae.hunt && h.ae.hunt.siteId !== DOCK.siteId && !otherHunt) otherHunt = { ...h.ae.hunt };
    });
  }
  assert.ok(otherHunt, 'a hunt starts at another site while the dock herd sits at its floor');
  assert.notEqual(otherHunt.siteId, DOCK.siteId);
  assert.equal(speciesOf(h, otherHunt.predatorId), 'bristle_ram');
  assert.equal(speciesOf(h, otherHunt.targetId), 'needle_swarm');
  assert.equal(sawDockHunt, false, 'the floored herd is never hunted');
});

test("a bristle ram's lunge at the needle swarm at converted_yards still runs", () => {
  const player = makePlayer();
  const h = makeWorld({ player });
  // Floor the dock herd so the maw does not hold the sector gate ahead of the rams.
  floorTheDockHerd(h, player);

  let yardsHunt = null;
  let ramDrive = null;
  for (let i = 0; i < 420 * 60 && !yardsHunt; i += 1) {
    step(h, 1, () => {
      if (h.ae.hunt && h.ae.hunt.siteId === 'converted_yards' && !yardsHunt) {
        yardsHunt = { ...h.ae.hunt };
        ramDrive = h.state.entities.get(yardsHunt.predatorId)?.data?.ecology?.driveState;
      }
    });
  }
  assert.ok(yardsHunt, 'a ram at converted_yards starts its lunge at the swarm');
  assert.equal(speciesOf(h, yardsHunt.predatorId), 'bristle_ram');
  assert.equal(speciesOf(h, yardsHunt.targetId), 'needle_swarm');
  assert.equal(ramDrive, 'hunt', 'the ram is on its live hunt, not merely named by ranking');
});

test('a roped hunter starts no hunt and drops a live one', () => {
  // On a Line before the first tick: the maw never hunts. (The tether is read off
  // state.player.tether — the seam heldByLine checks for hunter and prey alike.)
  {
    const player = makePlayer();
    const h = makeWorld({ player });
    const maw = faunaOf(h.state, 'furnace_maw')[0];
    h.state.player.tether = { active: true, targetId: maw.id };
    let sawMawHunt = false;
    step(h, 10 * 60, () => {
      sawMawHunt = sawMawHunt || (h.ae.hunt?.predatorId === maw.id)
        || maw.data.ecology.driveState === 'hunt';
    });
    assert.equal(sawMawHunt, false, 'a hunter on a Line starts no hunt');
  }
  // Roped mid-hunt: the player pulls the predator off its prey and the prey goes free.
  {
    const player = makePlayer();
    const h = makeWorld({ player });
    const maw = faunaOf(h.state, 'furnace_maw')[0];
    const kills = [];
    h.world.bus.on('entity:killed', (p) => kills.push(p));
    step(h, 1);
    assert.equal(maw.data.ecology.driveState, 'hunt');
    const prey = h.state.entities.get(h.ae.hunt.targetId);
    assert.ok(prey, 'the live hunt has a prey body');

    h.state.player.tether = { active: true, targetId: maw.id };
    step(h, 5 * 60);
    assert.equal(h.ae.hunt?.predatorId === maw.id, false, 'the roped hunter\'s hunt is dropped');
    assert.notEqual(maw.data.ecology.driveState, 'hunt', 'the hunter comes off its hunt drive');
    assert.equal(prey.alive, true, 'the prey goes free');
    assert.equal(kills.filter((k) => k.killerId === maw.id).length, 0, 'no kill lands after the rope');
  }
});

test('a prey body with a broken position is let go, not caught, and does not poison the hunter', () => {
  const player = makePlayer();
  const h = makeWorld({ player });
  const maw = faunaOf(h.state, 'furnace_maw')[0];
  const kills = [];
  h.world.bus.on('entity:killed', (p) => kills.push(p));
  step(h, 1);
  assert.equal(maw.data.ecology.driveState, 'hunt');
  const prey = h.state.entities.get(h.ae.hunt.targetId);
  assert.ok(prey);

  prey.pos.x = NaN;
  let hunterFinite = true;
  step(h, 2 * 60, () => {
    hunterFinite = hunterFinite && Number.isFinite(maw.pos.x) && Number.isFinite(maw.pos.z);
  });
  assert.equal(prey.alive, true, 'a NaN gap is lost, not caught');
  assert.equal(kills.filter((k) => k.killerId === maw.id).length, 0);
  assert.equal(h.ae.hunt?.predatorId === maw.id, false, 'the hunt is let go');
  assert.notEqual(maw.data.ecology.driveState, 'hunt');
  assert.ok(hunterFinite, 'the hunter never steers at a broken position');
});

test('loading a saved ecology starts with no live hunt and no sector rest owed', () => {
  const h = makeWorld({ player: makePlayer() });
  step(h, 1);
  assert.ok(h.ae.hunt, 'a hunt is live before the save');
  const saved = serializeAlienEcologyState(h.state);
  assert.equal('hunt' in saved, false, 'the live hunt is never saved');
  assert.equal('huntRestUntil' in saved, false, 'the sector rest is never saved');

  // Stale transient state from before the load must not survive it.
  h.ae.huntRestUntil = h.state.simTime + 999;
  deserializeAlienEcologyState(h.state, saved);
  assert.equal(h.ae.hunt, null, 'no hunt carries over a load');
  assert.ok(!h.ae.huntRestUntil, 'no sector rest is owed after a load');
});

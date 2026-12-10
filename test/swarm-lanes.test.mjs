// Swarm plant walks moved onto the entity query API (lean sim D4). pl65 and pl61 scan a tag lane
// (their own scan predicate) in list order, and only when the scan could differ from the last
// one; pl70 reads the ships lane; swarmElites' aura gate asks a tag lane instead of walking the
// Map. Each conversion is checked against two references on one scripted sequence: the same
// code with its latch dropped every tick (always scans), and the index forced stale every tick
// (every query falls back to the original full list walk). SF_QUERY_VERIFY is on throughout, so
// every query is cross-checked against the walk and every latched skip dry-runs the old scan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import {
  entityIndexFresh, queryTagged, registeredEntityTags, setEntityQueryVerify, walkEntityQuery,
} from '../src/core/entityQuery.js';
import { pl61Stowaway, PL61_FREIGHT_TAG } from '../src/systems/plants/pl61Stowaway.js';
import { pl65LooseContainer, PL65_LOOSE_TAG } from '../src/systems/plants/pl65LooseContainer.js';
import { pl70HadEnough } from '../src/systems/plants/pl70HadEnough.js';
import { swarmElites, SWARM_AURA_TAG } from '../src/systems/swarmElites.js';

function withVerify(fn) {
  setEntityQueryVerify(true);
  try { return fn(); } finally { setEntityQueryVerify(false); }
}

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function instance(plant) {
  return Object.assign(Object.create(Object.getPrototypeOf(plant)), plant);
}

// One scripted swarm round: freight strings arrive (tenth strings and authored loose ones among
// them), bullets churn the index every tick, bodies leave by swap-pop (list order shuffles),
// strings release their members, wasps die and expire, latches pop, a wave turns over.
// arm: 'latch' (production), 'always' (latch dropped every tick), 'walk' (index stale every tick).
function runScript(arm, { ticks = 900, seed = 77 } = {}) {
  const sim = createSimulation({ seed });
  const { state, bus, helpers } = sim;
  state.mode = 'flight';
  state.run = { kind: 'survival', phase: 'active', wave: 1 };
  const player = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 60 });
  state.playerId = player.id;
  const ctx = { state, bus, helpers, registry: { get: () => null } };
  const p61 = instance(pl61Stowaway);
  const p65 = instance(pl65LooseContainer);
  const p70 = instance(pl70HadEnough);
  p61.init(ctx);
  p65.init(ctx);
  p70.init(ctx);
  const counts = { scans61: 0, skips61: 0, skips65: 0 };
  const adoptScan = p61._adoptScan;
  p61._adoptScan = function (...args) { counts.scans61++; return adoptScan.apply(this, args); };
  const verify61 = p61._verifySkip;
  p61._verifySkip = function (...args) { counts.skips61++; return verify61.apply(this, args); };
  const verify65 = p65._verifySkip;
  p65._verifySkip = function (...args) { counts.skips65++; return verify65.apply(this, args); };

  const rnd = lcg(seed * 31 + 5);
  const log = [];
  bus.on('plants:pl61:arrived', (p) => log.push(`arrived:${p.waspId}:${p.containerId}`));
  bus.on('plants:pl65:freed', (p) => log.push(`freed:${p.containerId}:${p.barrelIds.join('/')}`));
  bus.on('plants:pl70:escaped', (p) => log.push(`escaped:${p.entityId}`));
  bus.on('entity:spawned', (p) => {
    if (p.entity && p.entity.data && p.entity.data.pl61Stowaway) {
      log.push(`wasp:${p.id}:rides:${p.entity.data.ridingContainerId}`);
    }
  });
  let stringSerial = 0;
  const removeId = (id) => helpers.removeEntity(id, { immediate: true });

  for (let t = 0; t < ticks; t++) {
    state.tick = t;
    state.simTime = t / 60;
    const r = rnd();
    // Bullets every tick: the index version moves constantly, as in a real fight.
    const bullets = 1 + Math.floor(rnd() * 3);
    for (let b = 0; b < bullets; b++) {
      sim.spawn({ type: 'projectile', pos: { x: rnd() * 400 - 200, z: rnd() * 400 - 200 }, vel: { x: 0, z: 0 }, radius: 1, mass: 0.1,
        data: { kind: 'bullet' } });
    }
    if (t % 3 === 0) {
      // Retire the oldest bullets by swap-pop, which shuffles list order.
      const shots = state.entityList.filter((e) => e.type === 'projectile');
      for (let k = 0; k < Math.min(shots.length - 20, 7); k++) removeId(shots[k].id);
    }
    if (r < 0.06) {
      // A freight string: five members, every tenth string index loose.
      const id = `str-${stringSerial++}`;
      const sx = -600 - rnd() * 200;
      for (let i = 0; i < 5; i++) {
        sim.spawn({
          type: 'container', pos: { x: sx - i * 40, z: rnd() * 60 }, vel: { x: 30, z: 0 }, radius: 18, mass: 400,
          data: { freightString: id, freightIndex: i, stringIndex: stringSerial * 5 + i },
        });
      }
    } else if (r < 0.08) {
      // Authored loose cargo and a data-keyed freight body that is not a container type.
      sim.spawn({ type: 'cargo', pos: { x: rnd() * 300, z: 80 }, vel: { x: -20, z: 0 }, radius: 6, mass: 20,
        data: { looseContainer: true } });
      sim.spawn({ type: 'debris', pos: { x: rnd() * 300, z: -80 }, vel: { x: 0, z: 0 }, radius: 6, mass: 20,
        data: { kind: 'freight_crate' } });
    } else if (r < 0.11) {
      // A string releases a member (freightLane nulls its string id) or a container leaves.
      const boxes = state.entityList.filter((e) => e.type === 'container' && e.alive !== false);
      if (boxes.length) {
        const box = boxes[Math.floor(rnd() * boxes.length)];
        if (rnd() < 0.5) box.data.freightString = null;
        else removeId(box.id);
      }
    } else if (r < 0.14) {
      // A stowaway dies (shot down) and is swept.
      const wasps = state.entityList.filter((e) => e.data && e.data.pl61Stowaway && e.alive !== false);
      if (wasps.length) removeId(wasps[Math.floor(rnd() * wasps.length)].id);
    } else if (r < 0.16) {
      // A Massline yank on a loose container pops it.
      const loose = state.entityList.filter((e) => e.data && e.data.looseContainer === true && e.alive !== false);
      if (loose.length) bus.emit('tether:releaseRated', { targetId: loose[Math.floor(rnd() * loose.length)].id });
    } else if (r < 0.19) {
      // Hostiles arrive, small and wounded, for the had-enough plant.
      sim.spawn({ type: 'ship', team: 2, pos: { x: 200, z: 200 }, vel: { x: 0, z: 0 }, radius: 7, mass: 30, hull: 10, hullMax: 60 });
    } else if (r < 0.22) {
      const hostiles = state.entityList.filter((e) => e.type === 'ship' && e.team === 2 && e.alive !== false
        && !(e.data && e.data.pl61Stowaway));
      if (hostiles.length > 1) removeId(hostiles[0].id);
    }
    if (t === 450) state.run.wave = 2; // wave turns over: stowaways clear, latches drop

    if (arm === 'always') {
      p61._resetScanLatch();
      p65._lastQueryVersion = -1;
    }
    if (arm === 'walk') state.entityIndex._sourceLength = -1;
    else assert.equal(entityIndexFresh(state), true, `index fresh at tick ${t}`);
    p61.update(1 / 60, state);
    if (arm === 'walk') state.entityIndex._sourceLength = -1;
    p65.update(1 / 60, state);
    if (arm === 'walk') state.entityIndex._sourceLength = -1;
    p70.update(1 / 60, state);
    // The index is repaired by the next core spawn, exactly as a foreign mutation would be.
  }
  const loose = [...p65._loose.keys()].sort((a, b) => a - b);
  const adopted = [...p61._adopted].sort((a, b) => a - b);
  const strings = [...p61._adoptedStrings].sort();
  const marked = state.entityList.filter((e) => e.data && e.data.looseContainer === true).map((e) => e.id);
  const fleeing = state.entityList.filter((e) => e.data && e.data.pl70Fleeing === true).map((e) => e.id);
  p61.destroy();
  p65.destroy();
  p70.destroy();
  return { log, loose, adopted, strings, marked, fleeing, counts, entities: state.entityList.length };
}

test('D4 registers its tag lanes once and stays inside the tag budget', () => {
  const tags = registeredEntityTags();
  for (const tag of [PL61_FREIGHT_TAG, PL65_LOOSE_TAG, SWARM_AURA_TAG]) {
    assert.equal(tags.filter((t) => t === tag).length, 1, `${tag} registered once`);
  }
  assert.ok(tags.length <= 30, `tag lanes ${tags.length} within the 30-bit mask`);
});

test('pl61/pl65/pl70: the latched lane scan adopts, marks and flees exactly as the full walk', () => {
  let skips61 = 0;
  let scans61 = 0;
  let alwaysScans61 = 0;
  for (const seed of [77, 1234, 9001]) {
    const latch = withVerify(() => runScript('latch', { seed }));
    const always = withVerify(() => runScript('always', { seed }));
    const walk = runScript('walk', { seed });
    for (const [name, ref] of [['always-scan', always], ['full walk', walk]]) {
      assert.deepEqual(latch.log, ref.log, `seed ${seed}: event sequence equals the ${name} reference`);
      assert.deepEqual(latch.adopted, ref.adopted, `seed ${seed}: pl61 adoption equals the ${name} reference`);
      assert.deepEqual(latch.strings, ref.strings, `seed ${seed}: pl61 string ledger equals the ${name} reference`);
      assert.deepEqual(latch.loose, ref.loose, `seed ${seed}: pl65 loose ledger equals the ${name} reference`);
      assert.deepEqual(latch.marked, ref.marked, `seed ${seed}: pl65 markers equal the ${name} reference`);
      assert.deepEqual(latch.fleeing, ref.fleeing, `seed ${seed}: pl70 break-off equals the ${name} reference`);
      assert.equal(latch.entities, ref.entities, `seed ${seed}: population equals the ${name} reference`);
    }
    assert.ok(latch.log.some((l) => l.startsWith('wasp:')), `seed ${seed}: the script adopts stowaways`);
    assert.ok(latch.log.some((l) => l.startsWith('freed:')), `seed ${seed}: the script pops loose containers`);
    // The latch actually skips: most ticks move the index (bullets) without touching freight.
    assert.ok(latch.counts.skips65 > 400, `seed ${seed}: pl65 skipped ${latch.counts.skips65} unchanged scans`);
    skips61 += latch.counts.skips61;
    assert.ok(latch.counts.scans61 <= always.counts.scans61, `seed ${seed}: the latch never adds a pl61 scan`);
    scans61 += latch.counts.scans61;
    alwaysScans61 += always.counts.scans61;
  }
  // pl61 only scans under the live cap, so it has fewer chances to skip than pl65.
  assert.ok(skips61 > 0 && scans61 < alwaysScans61,
    `pl61 skipped ${skips61} unchanged scans across the seeds (${scans61} scans vs ${alwaysScans61} without the latch)`);
});

test('pl61: an early break at the live cap re-scans once room opens, with the same lane version', () => {
  const sim = createSimulation({ seed: 5 });
  const { state, bus, helpers } = sim;
  state.mode = 'flight';
  state.run = { kind: 'survival', phase: 'active', wave: 1 };
  const player = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 60 });
  state.playerId = player.id;
  const p61 = instance(pl61Stowaway);
  p61.init({ state, bus, helpers });
  const boxes = [];
  for (let i = 0; i < 4; i++) {
    boxes.push(sim.spawn({ type: 'container', pos: { x: -900 - i * 100, z: 0 }, vel: { x: 30, z: 0 }, radius: 18, mass: 400,
      data: { freightString: `s${i}` } }));
  }
  withVerify(() => {
    p61.update(1 / 60, state);
    assert.equal(p61._liveWasps.size, 2, 'capped at two live stowaways');
    assert.deepEqual([...p61._adopted].sort((a, b) => a - b), [boxes[0].id, boxes[1].id], 'first two in list order');
    // A bullet moves the index version but not the freight lane: latched, nothing adopted.
    sim.spawn({ type: 'projectile', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 1, mass: 0.1 });
    p61.update(1 / 60, state);
    assert.equal(p61._adopted.size, 2);
    // One stowaway dies: room under the cap, the freight lane is unchanged, the scan must run.
    const wasp = state.entities.get([...p61._liveWasps][0]);
    helpers.removeEntity(wasp.id, { immediate: true });
    p61.update(1 / 60, state);
    assert.equal(p61._adopted.has(boxes[2].id), true, 'the next box in list order gets the freed seat');
    assert.equal(p61._adopted.has(boxes[3].id), false);
  });
  p61.destroy();
});

test('swarmElites: affix stamps keep the aura lane exact and the aura gate agrees with the Map walk', () => {
  const sim = createSimulation({ seed: 9 });
  const { state, bus, helpers } = sim;
  state.mode = 'flight';
  const elites = instance(swarmElites);
  elites.init({ state, bus, helpers, registry: { get: () => null } });
  const run = { kind: 'survival', phase: 'active', wave: 12, seed: 4242, arenaId: 'pit', telemetry: { threats: [] } };
  const holders = (e) => !!(e.data && ['magnetic', 'commander'].some((a) => e.data.swarmAffix === a || e.data.swarmAffix2 === a));
  withVerify(() => {
    const bodies = [];
    for (let i = 0; i < 60; i++) { const wave = 12 + i;
      const e = sim.spawn({ type: 'ship', team: 2, pos: { x: i * 30, z: 0 }, vel: { x: 0, z: 0 }, radius: 7, mass: 30,
        hull: 60, hullMax: 60, data: { runCohort: 'survival', boss: { kind: 'swarm', wave }, runWave: wave } });
      bodies.push(e);
      elites._stampAffix(state, run, e, 0);
      // One champion per wave (rule changed: fh2-feel-swarm-curve-16): bodies stamp one per wave; every stamp is synced — the lane equals the walk after each one.
      const lane = queryTagged(state, SWARM_AURA_TAG, [], 'map').map((x) => x.id);
      const walk = walkEntityQuery(state, holders, [], 'map').map((x) => x.id);
      assert.deepEqual(lane, walk, `aura lane after stamp ${i}`);
    }
    assert.ok(bodies.some(holders), 'the seeded stamps include an aura holder');
    // The gate: no holder alive means the pass does nothing; a live holder lets it run.
    for (const e of bodies) if (holders(e)) e.alive = false;
    const before = bodies.map((e) => e.shield);
    elites._auraPass(state, run, 1 / 60);
    assert.deepEqual(bodies.map((e) => e.shield), before, 'no live holder: the pass is skipped');
    const commander = bodies.find((e) => e.data.swarmAffix === 'commander' || e.data.swarmAffix2 === 'commander');
    if (commander) {
      commander.alive = true;
      const ally = sim.spawn({ type: 'ship', team: 2, pos: { x: commander.pos.x + 10, z: 0 }, vel: { x: 0, z: 0 }, radius: 7,
        mass: 30, hull: 60, hullMax: 60, shield: 0, shieldMax: 0, data: { runCohort: 'survival' } });
      elites._auraPass(state, run, 1 / 60);
      assert.ok(ally.shield > 0, 'a live commander feeds the shield of a cohort hull near it');
    }
  });
  elites.destroy();
});

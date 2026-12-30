import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDomainPathUpdate, configureDomainMirroring, createDomainDiffer,
  createDomainProbeChecker, DOMAIN_COLD_BYTES, DOMAIN_COLD_TICKS,
  createDomainMirroringProfile,
} from '../src/sim/runtime/simReadModel.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';

test('default cold mirrors spread recurring work without delaying initial or urgent values', () => {
  configureDomainMirroring({});
  const marketCount = DOMAIN_COLD_TICKS * 2 + 1;
  const payload = 'x'.repeat(DOMAIN_COLD_BYTES + 1);
  const state = {
    economy: { markets: Object.fromEntries(Array.from({ length: marketCount }, (_, i) => [
      `station${i}`, { payload, revision: 0 },
    ])) },
    fuel: { current: 20 },
    survivalDraftPublic: { payload, revision: 0 },
  };
  const differ = createDomainDiffer({ probe: true });
  const domains = new Map();
  const checker = createDomainProbeChecker(domains);
  const isMarket = update => update.segs[0] === 'economy' && update.segs[1] === 'markets';
  const lastShipped = new Map();
  let firstSignedBytes = 0;
  let maxSignedBytes = 0;

  for (let tick = 0; tick <= DOMAIN_COLD_TICKS * 2; tick++) {
    for (const market of Object.values(state.economy.markets)) market.revision = tick;
    state.fuel.current = 20 + tick;
    if (tick === 1) state.survivalDraftPublic = { payload, revision: 1 };
    const result = differ.diff(state, tick);
    const markets = result.updates.filter(isMarket);
    if (tick === 0) {
      assert.equal(markets.length, marketCount, 'the first reply must contain every market');
      firstSignedBytes = result.signedBytes;
    } else {
      assert.ok(markets.length <= 3, `tick ${tick} clustered ${markets.length} cold markets`);
      maxSignedBytes = Math.max(maxSignedBytes, result.signedBytes);
    }
    for (const update of markets) {
      const station = update.segs[2];
      const previous = lastShipped.get(station);
      if (previous !== undefined) assert.ok(tick - previous <= DOMAIN_COLD_TICKS);
      lastShipped.set(station, tick);
    }
    const touched = new Set();
    for (const update of result.updates) applyDomainPathUpdate(domains, update, touched);
    assert.deepEqual(checker.consume(result.probe).events, [], `probe drift at tick ${tick}`);
    assert.equal(domains.get('fuel').current, state.fuel.current, 'hot values remain immediate');
    if (tick === 1) assert.equal(domains.get('survivalDraftPublic').revision, 1,
      'new immutable draft receipts bypass the cold schedule');
  }
  assert.ok(maxSignedBytes < firstSignedBytes / 8, 'recurring signature work must avoid a cold burst');
  for (const lastTick of lastShipped.values()) {
    assert.ok(lastTick > DOMAIN_COLD_TICKS, 'every market refreshes within each cold interval');
  }

  delete state.economy.markets.station0;
  const result = differ.diff(state, DOMAIN_COLD_TICKS * 2 + 1);
  assert.ok(result.updates.some(update => update.del && update.segs[2] === 'station0'),
    'known market removal must not wait for its cold slot');
  const touched = new Set();
  for (const update of result.updates) applyDomainPathUpdate(domains, update, touched);
  assert.equal(Object.hasOwn(domains.get('economy').markets, 'station0'), false);
  assert.deepEqual(checker.consume(result.probe).events, []);
});

// A flying worker steps the world 60 times a second and builds the read model on about ten
// passes a second. Delays below are in simulated ticks, 60 to the second.
test('a read model built every few ticks still delivers each value on its own clock', (t) => {
  t.after(() => configureDomainMirroring({}));
  for (const strides of [[1], [6], [4, 6, 7], [90]]) {
    configureDomainMirroring(createDomainMirroringProfile('station'));
    const big = 'x'.repeat(DOMAIN_COLD_BYTES + 1);
    const active = [{ id: 'm1', briefing: big, progress: 0 }];
    const listing = { ore: { price: 0, note: big } };
    const state = {
      run: { kind: 'survival', phase: 'active', wave: 1, score: 0, xp: 0, level: 0, credits: 0, telemetry: { note: big, at: 0 } },
      missions: { active, receipts: [big], at: 0 },
      economy: { markets: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`station${i}`, structuredClone(listing)])) },
      factions: { mts: { rep: 0 } },
    };
    const differ = createDomainDiffer();
    differ.diff(state, 0);
    const worst = new Map(), last = new Map();
    const paths = ['run.score', 'run.xp', 'run.level', 'run.credits', 'missions.active', 'run.telemetry', 'missions',
      'factions', ...Object.keys(state.economy.markets).map((id) => `economy.markets.${id}`)];
    let tick = 0, prompt = 0;
    for (let pass = 0; pass < 400; pass++) {
      tick += strides[pass % strides.length];
      for (const key of ['score', 'xp', 'level', 'credits']) state.run[key] = tick;
      state.run.telemetry.at = active[0].progress = state.missions.at = state.factions.mts.rep = tick;
      for (const market of Object.values(state.economy.markets)) market.ore.price = tick;
      const shipped = new Set(differ.diff(state, tick).updates.map((update) => update.segs.join('.')));
      if (paths.slice(0, 5).every((path) => shipped.has(path))) prompt++;
      for (const path of paths) if (shipped.has(path)) {
        // The first slot after the opening publication only starts the clock.
        if (last.has(path)) worst.set(path, Math.max(worst.get(path) ?? 0, tick - last.get(path)));
        last.set(path, tick);
      }
    }
    const label = `strides ${strides}`;
    assert.equal(prompt, 400, `${label}: score, XP, level, credits and contract progress ride every pass`);
    const limit = DOMAIN_COLD_TICKS + Math.max(...strides) - 1;
    for (const path of paths) {
      assert.ok(tick - last.get(path) <= limit, `${label}: ${path} keeps arriving`);
      assert.ok(worst.get(path) <= limit, `${label}: ${path} waited ${worst.get(path)} ticks, limit ${limit}`);
    }
    if (strides[0] !== 90) for (const path of paths.slice(5)) {
      assert.ok(worst.get(path) >= 30, `${label}: ${path} keeps its slow cadence`);
    }
  }
});

test('the worker owes a skipped read model the steps it ran', async () => {
  const host = await createSimTestHost({ seed: 47 });
  try {
    let turn = 0;
    host.onDirective = (directive) => { directive.replyDetail = ++turn % 6 === 0; };
    let changedAt = null, worst = 0, arrivals = 0;
    for (let step = 0; step < 200; step++) {
      if (changedAt === null) {
        host.state.run.telemetry = { probe: step };
        changedAt = step;
      }
      const reply = await host.step(1);
      if (!reply.domainUpdates.some((update) => update.segs.join('.') === 'run.telemetry')) continue;
      worst = Math.max(worst, step - changedAt);
      arrivals++;
      changedAt = null;
    }
    // The run root is a thirty-tick cadence: half a second, not thirty passes.
    assert.ok(arrivals >= 5, `only ${arrivals} arrivals in 200 steps`);
    assert.ok(worst <= 36, `a changed value waited ${worst} steps`);
  } finally { host.dispose(); }
});

test('worker scratch beside readable state never crosses to the page', () => {
  configureDomainMirroring({});
  const body = { id: 7, pos: { x: 0, z: 0 } };
  const state = {
    massline2: { cloak: { active: true }, cloakTracks: new Map([[7, new Map([[8, { x: 1, z: 2 }]])]]) },
    world: { alienEcology: { mapKnowledge: { reef: true }, _machineScanCache: { machines: [body] },
      _sorterTargetCache: { targets: [body] }, _faunaScanCache: { fauna: [body] } } },
  };
  const differ = createDomainDiffer();
  const mirror = new Map();
  for (const update of differ.diff(state, 0).updates) applyDomainPathUpdate(mirror, update, new Set());
  assert.deepEqual(mirror.get('world.alienEcology'), { mapKnowledge: { reef: true } });
  assert.equal(mirror.get('massline2').cloakTracks, null);
  assert.equal(mirror.get('massline2').cloak.active, true);
  for (let tick = 1; tick <= DOMAIN_COLD_TICKS; tick++) {
    body.pos.x = tick;
    state.massline2.cloakTracks.get(7).get(8).x = tick;
    assert.deepEqual(differ.diff(state, tick).updates, [], 'moving scratch ships nothing');
  }
});

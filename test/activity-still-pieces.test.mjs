import assert from 'node:assert/strict';
import test from 'node:test';

// The oracle re-runs the full classification for every body the pass leaves alone, and throws on
// any difference. It is read once, when the module loads.
process.env.SF_CLASSIFY_VERIFY = '1';
const { ensureActivityClassified, requestActivityReclassify } = await import('../src/world/activityRuntime.js');

const { EntityRoster } = await import('../src/core/entity.js');

const body = (id, type, x, z, extras = {}) => ({
  id, type, alive: true, collides: true, radius: 8, pos: { x, z }, vel: { x: 0, z: 0 },
  rot: 0, angVel: 0, data: {}, flags: {}, ...extras,
});

test('still loose pieces park like walls and wake on any change', () => {
  const player = body(1, 'ship', 0, 0, { isPlayer: true, team: 0, maxSpeed: 220 });
  const types = ['asteroid', 'wreck', 'payload', 'debris', 'pickup'];
  const pieces = [];
  for (let i = 0; i < 60; i++) {
    const turn = i * 2.399963;
    const far = 40 + i * 24;
    const data = {};
    if (i % 3 === 0) data.visualRadius = 18 + (i % 5) * 6;
    if (i % 4 === 0) data.missionId = `still-piece-job-${i % 3}`;
    pieces.push(body(10 + i, types[i % 5], Math.cos(turn) * far, Math.sin(turn) * far, {
      radius: 6 + (i % 7) * 4, physicsSleeping: true, physicsBody: { dynamic: true }, data,
    }));
  }
  const list = [player, ...pieces];
  const state = { tick: 1, simTime: 1 / 60, playerId: 1, mode: 'flight', camera: { zoom: 144 },
    settings: { video: { fov: 50 } }, entityList: list, entities: new EntityRoster(list.map(e => [e.id, e])),
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1, aiShips: [], shipLike: [player], projectiles: [] },
    player: {}, combat: {} };
  const runtime = ensureActivityClassified(state);
  const recOf = (e) => runtime.owner.records.get(e);
  const step = (vx, vz) => {
    state.tick++;
    state.simTime = state.tick / 60;
    player.vel.x = vx; player.vel.z = vz;
    player.pos.x += vx / 60; player.pos.z += vz / 60;
    const before = runtime.owner.stats.recordVisits;
    ensureActivityClassified(state);
    return runtime.owner.stats.recordVisits - before;
  };

  for (let i = 0; i < 5; i++) step(0, 0);
  const parkedCount = pieces.filter(e => recOf(e)?.parked).length;
  assert.ok(parkedCount >= 40, `only ${parkedCount} of 60 still pieces parked`);
  const quietVisits = step(0, 0);
  assert.ok(quietVisits < 15, `a quiet step visits ${quietVisits} records`);

  for (let i = 0; i < 400; i++) step(Math.cos(i / 23) * 260, Math.sin(i / 17) * 260);
  for (let i = 0; i < 5; i++) step(0, 0);

  const used = new Set();
  const takeParked = (pred = () => true) => {
    for (let i = 0; i < 10; i++) {
      const found = pieces.find(p => !used.has(p) && recOf(p)?.parked && pred(p, recOf(p)));
      if (found) { used.add(found); return found; }
      step(0, 0);
    }
    assert.fail('no parked piece found');
  };
  const quietCounts = () => ({ visits: step(0, 0), classifies: runtime.classifyVisits });

  // A parked piece still receives the settled stamp refresh each step. Band bit 1 is the glass band.
  const stamped = takeParked();
  for (let i = 0; i < 5; i++) {
    step(0, 0);
    assert.equal(recOf(stamped).parked, true);
    assert.equal(stamped.activity.lastObservedT, state.simTime);
  }

  // Woken and moved: the solver no longer sleeps it and the visit reclassifies it by the pilot.
  {
    const piece = takeParked((e, rec) => !(rec.bands & 1));
    const base = quietCounts();
    piece.physicsSleeping = false;
    piece.pos.x = player.pos.x + 20; piece.pos.z = player.pos.z;
    step(0, 0);
    assert.ok(runtime.classifyVisits > base.classifies, 'woken moved piece was not re-evaluated');
    assert.ok(piece.activity.pins.includes('VISIBLE_ON_GLASS'), 'piece beside the pilot has no glass pin');
  }
  // Moved while still marked asleep.
  {
    const piece = takeParked((e, rec) => !(rec.bands & 1));
    const base = quietCounts();
    piece.pos.x = player.pos.x + 25; piece.pos.z = player.pos.z + 5;
    step(0, 0);
    assert.ok(runtime.classifyVisits > base.classifies, 'moved sleeping piece was not re-evaluated');
    assert.ok(piece.activity.pins.includes('VISIBLE_ON_GLASS'), 'piece beside the pilot has no glass pin');
  }
  // A velocity nobody announced.
  {
    const piece = takeParked();
    piece.vel.x = 5;
    step(0, 0);
    assert.equal(recOf(piece).parked, false, 'piece with a velocity stayed parked');
  }
  // A mission id added in place.
  {
    const piece = takeParked(e => !e.data.missionId);
    piece.data.missionId = 'still-piece-job-added';
    step(0, 0);
    assert.ok(piece.activity.pins.includes('MISSION_CRITICAL'), 'added mission id gave no mission pin');
  }
  // A tether flag set in place.
  {
    const piece = takeParked();
    piece.flags.tethered = true;
    step(0, 0);
    assert.ok(piece.activity.pins.includes('TETHER_OR_ATTACHMENT_COMPONENT'), 'tether flag gave no tether pin');
  }
  // A due wake written into data in place.
  {
    const piece = takeParked();
    const base = quietCounts();
    piece.data.nextEventAtT = state.simTime;
    step(0, 0);
    assert.ok(runtime.classifyVisits > base.classifies, 'due data wake was not re-evaluated');
    delete piece.data.nextEventAtT;
    step(0, 0);
  }
  // A replacement physics body.
  {
    const piece = takeParked();
    const base = quietCounts();
    piece.physicsBody = { dynamic: true };
    step(0, 0);
    assert.ok(runtime.classifyVisits > base.classifies, 'replaced physics body was not re-evaluated');
  }
  // A grown radius.
  {
    const piece = takeParked();
    const base = quietCounts();
    piece.radius += 60;
    step(0, 0);
    const rec = recOf(piece);
    assert.ok(runtime.classifyVisits > base.classifies || rec.restRadius === piece.radius,
      'grown radius was not noticed in the next step');
  }
  // A piece that dies in place leaves no record.
  {
    const piece = takeParked();
    piece.alive = false;
    step(0, 0);
    assert.equal(recOf(piece), undefined);
  }
  // A named reclassify request.
  {
    const piece = takeParked();
    const base = quietCounts();
    requestActivityReclassify(state, piece);
    step(0, 0);
    assert.ok(runtime.classifyVisits > base.classifies, 'requested piece was not re-evaluated');
  }

  // Parking, a named wake and parking again, many times, never lists a record twice.
  const cycle = takeParked();
  for (let i = 0; i < 25; i++) {
    for (let s = 0; s < 6 && !recOf(cycle)?.parked; s++) step(0, 0);
    assert.ok(recOf(cycle)?.parked, 'cycle piece did not park again');
    assert.equal(runtime.owner.pieces.filter(r => r === recOf(cycle)).length, 1);
    requestActivityReclassify(state, cycle);
    step(0, 0);
    assert.ok(runtime.owner.pieces.filter(r => r === recOf(cycle)).length <= 1, 'cycle piece listed twice after wake');
    step(0, 0);
    assert.ok(runtime.owner.pieces.filter(r => r === recOf(cycle)).length <= 1, 'cycle piece listed twice after repark');
    assert.equal(new Set(runtime.owner.pieces).size, runtime.owner.pieces.length, 'owner.pieces holds a duplicate');
  }
});

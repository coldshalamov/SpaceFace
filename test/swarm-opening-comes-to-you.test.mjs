// The first minute decides everything: whatever the pilot does in the first ten seconds, a pack is in the
// picture and diving by the eighth, something is in reach of the Rope to swing through it, nothing shoots from outside the
// picture and nothing appears out of nothing on screen. Real rounds, real physics, ten simple pilots.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ATTACHMENT_DEFS } from '../src/data/combatDefs.js';
import { FOUNDRY_PARTITION_X, foundryHallAnchorForStart, planFoundryHall } from '../src/data/foundryHall.js';
import { behindShutGate } from '../src/systems/foundryGate.js';
import { findFoundryDoorArrival, foundryBoostCrossing, foundryBoostObstructed } from '../src/systems/swarmSafety.js';
import { bootFoundrySwarm, DT, steer } from './helpers/foundryHallRuntime.mjs';

const REACH = ATTACHMENT_DEFS.find((d) => d.id === 'tether_standard').maxLength;
const ROPABLE = new Set(['asteroid', 'wreck', 'prop', 'cargo', 'loot', 'crate']);
const SECONDS = 8.5;
const at = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const inPicture = (player, e) => Math.abs(e.pos.x - player.pos.x) < 166 && Math.abs(e.pos.z - player.pos.z) < 99;
const nearest = (state, player, ok) => state.entityList.filter((e) => e.alive !== false && ok(e))
  .sort((a, b) => at(a, player) - at(b, player))[0];
const flying = (x, z) => ({ state, player }) => steer(state, player, x, z, { boost: true });

test('Foundry doors distinguish a northbound boost deflected east from a deliberate turn', () => {
  const hall = planFoundryHall({ at: foundryHallAnchorForStart({ x: 0, z: 0 }) });
  const player = { id: 1, type: 'ship', radius: 14, rot: -Math.PI / 2, flags: { boosting: true },
    pos: { x: -61, z: -129 }, vel: { x: 0, z: -350 } };
  const state = { entities: new Map([[1, player]]), playerId: 1, entityList: [player],
    run: { wave: 1 }, input: { moveX: 0, moveZ: 1 } };
  // The machine behind the pilot still overlaps its bounding disc. The one
  // across the northbound path causes the real deflection on seed 73311.
  state.entityList.push({ type: 'station', radius: 39, pos: { x: -110, z: -110 } });
  assert.equal(foundryBoostObstructed(state, player, hall), false);
  state.entityList.push({ type: 'station', radius: 51, pos: { x: -119, z: -508 } });
  assert.equal(foundryBoostObstructed(state, player, hall), true);
  player.pos = { x: -54, z: -521 };
  player.vel = { x: 326, z: 47 };
  const seat = () => findFoundryDoorArrival(state, hall, { x: 1104, z: -968 }, 12);
  for (const wave of [1, 2]) {
    state.run.wave = wave;
    player.flags.boosting = true;
    state.input = { moveX: 0, moveZ: 1 };
    assert.ok(seat().z < -2000, 'the held course brings the pack through the north wall');
    state.input = { moveX: 1, moveZ: 0 };
    assert.ok(seat().x > 900, 'an intentional eastward push still chooses the east door');
    state.input.moveX = 0;
    assert.ok(seat().z < -2000, 'a centred Chase boost drives the nose');
    player.flags.boosting = false;
    assert.ok(seat().x > 900, 'without boost the ship continues along its drift');
  }
});

test('a centred Chase boost stages the pack at the passage ahead, never the freight slot', () => {
  const hall = planFoundryHall({ at: foundryHallAnchorForStart({ x: 0, z: 0 }) });
  const player = { id: 1, type: 'ship', radius: 14, rot: Math.PI / 4, flags: { boosting: true },
    pos: { x: -60, z: 26 }, vel: { x: -36, z: 154 } };
  const state = { entities: new Map([[1, player]]), playerId: 1, entityList: [player],
    run: { wave: 1 }, input: { moveX: 0, moveZ: 0, pitchIntent: 1 } };
  const crossing = foundryBoostCrossing(state, player, hall);
  assert.ok(crossing && crossing.z > 1000);
  const seat = () => findFoundryDoorArrival(state, hall, hall.gateDoor.pos, 12);
  assert.deepEqual(seat().openingCrossing, crossing);
  assert.ok(seat().x > 900 && seat().z < 450, 'they fly there from the actual blast door');
  player.rot = Math.atan2(hall.freightLane.at.z - player.pos.z, hall.at.x + FOUNDRY_PARTITION_X - player.pos.x);
  assert.equal(foundryBoostCrossing(state, player, hall), null);
  player.rot = Math.PI / 4;
  state.run.wave = 2;
  assert.equal(seat().openingCrossing, undefined, 'later rounds keep their own routes');
});

const PILOTS = {
  'sits still': () => {},
  'boosts east': flying(1, 0),
  'boosts west': flying(-1, 0),
  'boosts north': flying(0, -1),
  'boosts south': flying(0, 1),
  'boosts southeast': flying(1, 1),
  'boosts northeast': flying(1, -1),
  circles: ({ state, player, t }) => steer(state, player, Math.cos(t * 0.9), Math.sin(t * 0.9)),
  shoots: ({ state, player, foe }) => {
    const target = nearest(state, player, (e) => foe(e) && !behindShutGate(state, e));
    state.input.fire = state.input.actions.fire = true;
    if (target) state.input.aimWorld = { x: target.pos.x, z: target.pos.z };
  },
  'ropes the crate': ({ state, player, t, tick }) => {
    const crate = nearest(state, player, (e) => e.data?.propRole === 'spill_crate');
    if (crate) state.input.aimWorld = { x: crate.pos.x, z: crate.pos.z };
    state.input.actions.tetherFire = tick % 90 === 20 && !state.player.tether?.active;
    if (state.player.tether?.active) steer(state, player, Math.cos(t * 1.2), Math.sin(t * 1.2));
  },
};

async function open(fly, options) {
  const { runtime, state, bus, player } = await bootFoundrySwarm({ hullId: 'ship_kestrel', seed: 73311, ...options });
  try {
    const foe = (e) => e.alive !== false && e.type === 'ship' && e.data?.runCohort === 'survival';
    const seen = new Set(state.entityList.filter(foe).map((e) => e.id));
    const out = { first: null, most: 0, dive: null, blind: 0, popped: 0, bare: 0 };
    let t = 0, down = 0;
    bus.on('entity:killed', (p) => { if (seen.has(p.id)) down++; });
    bus.on('ai:telegraph', (p) => { const e = state.entities.get(p.entityId); if (e && foe(e) && inPicture(player, e)) out.dive ??= t; });
    bus.on('combat:fire', (p) => { const e = state.entities.get(p.ownerId); if (e && foe(e) && !inPicture(player, e)) out.blind++; });
    for (let tick = 0; tick < SECONDS * 60; tick++) {
      t = tick * DT;
      player.hull = player.hullMax;
      fly({ state, player, foe, t, tick });
      runtime.step(DT);
      const shown = state.entityList.filter((e) => foe(e) && inPicture(player, e) && !behindShutGate(state, e));
      if (shown.length) out.first ??= t;
      out.most = Math.max(out.most, shown.length + down); // the ones he has already bowled over were there
      for (const e of state.entityList) if (foe(e) && !seen.has(e.id)) { seen.add(e.id); if (shown.includes(e)) out.popped++; }
      if (shown.length >= 4 && !state.entityList.some((e) => e.alive !== false && ROPABLE.has(e.type)
        && e.mass > 0 && e.mass < 260 && at(e, player) < REACH)) out.bare++;
    }
    return out;
  } finally { runtime.dispose(); }
}

function meets(out, who) {
  const said = `${who}: ${JSON.stringify(out)}`;
  assert.ok(out.first != null && out.first <= 5, `an enemy is in the picture early (${said})`);
  assert.ok(out.most >= 4, `a pack is there by the eighth second (${said})`);
  assert.ok(out.dive != null && out.dive <= 8, `and one is diving (${said})`);
  assert.equal(out.blind, 0, `no shot from outside the picture (${said})`);
  assert.equal(out.popped, 0, `nobody appears on screen out of nothing (${said})`);
  assert.equal(out.bare, 0, `while they are there, something to swing is in the Rope's reach (${said})`);
}

for (const [who, fly] of Object.entries(PILOTS)) {
  test(`Foundry round one: a pilot who ${who} meets the pack by the eighth second`, { timeout: 240_000 }, async () => {
    meets(await open(fly, {}), who);
  });
}

for (const arenaId of ['lagrange_crucible', 'cryo_drift']) {
  test(`${arenaId} round one comes to a pilot who sits still`, { timeout: 240_000 }, async () => {
    meets(await open(PILOTS['sits still'], { arenaId }), arenaId);
  });
}

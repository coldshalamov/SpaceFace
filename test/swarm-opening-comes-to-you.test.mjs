// The first minute decides everything: whatever the pilot does in the first ten seconds, a pack is in the
// picture and diving by the eighth, something is in reach of the Rope to swing through it, nothing shoots from outside the
// picture and nothing appears out of nothing on screen. Real rounds, real physics, eight simple pilots.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ATTACHMENT_DEFS } from '../src/data/combatDefs.js';
import { behindShutGate } from '../src/systems/foundryGate.js';
import { bootFoundrySwarm, DT, steer } from './helpers/foundryHallRuntime.mjs';

const REACH = ATTACHMENT_DEFS.find((d) => d.id === 'tether_standard').maxLength;
const ROPABLE = new Set(['asteroid', 'wreck', 'prop', 'cargo', 'loot', 'crate']);
const SECONDS = 8.5;
const at = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const inPicture = (player, e) => Math.abs(e.pos.x - player.pos.x) < 166 && Math.abs(e.pos.z - player.pos.z) < 99;
const nearest = (state, player, ok) => state.entityList.filter((e) => e.alive !== false && ok(e))
  .sort((a, b) => at(a, player) - at(b, player))[0];
const flying = (x, z) => ({ state, player }) => steer(state, player, x, z, { boost: true });

const PILOTS = {
  'sits still': () => {},
  'boosts east': flying(1, 0),
  'boosts west': flying(-1, 0),
  'boosts north': flying(0, -1),
  'boosts south': flying(0, 1),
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

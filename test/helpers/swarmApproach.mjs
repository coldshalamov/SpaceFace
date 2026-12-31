// The same routes as swarm-opening-comes-to-you. A one-room Rapier
// fixture holds hull constant to compare arrivals. Positions are relative to spawn.
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { ATTACHMENT_DEFS } from '../../src/data/combatDefs.js';
import { behindShutGate } from '../../src/systems/foundryGate.js';
import { bootFoundrySwarm, DT, steer } from './foundryHallRuntime.mjs';

const REACH = ATTACHMENT_DEFS.find((d) => d.id === 'tether_standard').maxLength;
const ROPABLE = new Set(['asteroid', 'wreck', 'prop', 'cargo', 'loot', 'crate']);
const SECONDS = 8.5;
const at = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const inPicture = (player, e) => Math.abs(e.pos.x - player.pos.x) < 166 && Math.abs(e.pos.z - player.pos.z) < 99;
const nearest = (state, player, ok) => state.entityList.filter((e) => e.alive !== false && ok(e))
  .sort((a, b) => at(a, player) - at(b, player))[0];
const flying = (x, z, boost = true) => ({ state, player }) => steer(state, player, x, z, { boost });

export const APPROACH_PILOTS = {
  'sits still': () => {},
  'flies east': flying(1, 0, false),
  'flies south': flying(0, 1, false),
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

export async function measureApproach(fly, options) {
  const { runtime, state, bus, player } = await bootFoundrySwarm({ hullId: 'ship_kestrel', seed: 73311, ...options });
  try {
    const foe = (e) => e.alive !== false && e.type === 'ship' && e.data?.runCohort === 'survival';
    const seen = new Set(state.entityList.filter(foe).map((e) => e.id));
    const out = { first: null, most: 0, dive: null, blind: 0, popped: 0, bare: 0 };
    const path = [], reinforcements = [];
    bus.on('swarm:openingBeatEnded', ({ tick, reason }) => { out.release = { tick, reason }; });
    const start = { ...player.pos };
    const loose = e => ROPABLE.has(e.type) && e.mass > 0 && e.mass < 260;
    const position = e => [Math.round(e.pos.x - start.x), Math.round(e.pos.z - start.z)];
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
      for (const e of state.entityList) if (foe(e) && !seen.has(e.id)) {
        seen.add(e.id);
        if (shown.includes(e)) out.popped++;
        if (reinforcements.length < 8) reinforcements.push({ tick, id: e.id, at: position(e),
          velocity: [Math.round(e.vel.x), Math.round(e.vel.z)],
          crossing: e.data.openingCrossing && position({ pos: e.data.openingCrossing }) });
      }
      if (tick % 60 === 0 || tick === SECONDS * 60 - 1) {
        const ship = nearest(state, player, foe);
        path.push({ tick, pilot: position(player), velocity: [Math.round(player.vel.x), Math.round(player.vel.z)],
          nearest: ship && [ship.id, ...position(ship)],
          nearestVelocity: ship && [Math.round(ship.vel.x), Math.round(ship.vel.z)], shown: shown.length, down });
      }
      if (shown.length < 4) continue;
      if (state.entityList.some(e => e.alive !== false && loose(e) && at(e, player) < REACH)) continue;
      out.bare++;
      const closest = nearest(state, player, loose);
      const gap = out.gap ??= { firstTick: tick, reach: REACH };
      gap.lastTick = tick;
      const distance = closest ? Math.round(at(closest, player)) : null;
      if (!gap.worst || distance > gap.worst.distance) {
        gap.worst = { tick, player: position(player), shown: shown.length, distance,
          type: closest?.type, body: closest && position(closest) };
      }
    }
    const missed = missingApproach(out);
    if (missed.length) Object.assign(out, { missed, path, reinforcements });
    return out;
  } finally { runtime.dispose(); }
}

function missingApproach(out) {
  const missed = [];
  if (out.first == null || out.first > 5) missed.push('an enemy on screen in five seconds');
  if (out.most < 4) missed.push('a pack of four');
  if (out.dive == null || out.dive > 8) missed.push('a dive by eight seconds');
  if (out.blind !== 0) missed.push('no shots from outside the picture');
  if (out.popped !== 0) missed.push('no ships appearing on screen out of nothing');
  if (out.bare !== 0) missed.push('something to swing within Rope reach while the pack is on screen');
  return missed;
}

export function meets(out, who) {
  assert.deepEqual(missingApproach(out), [], who + ' ' + JSON.stringify(out));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const requested = process.argv.slice(2), routes = [];
  for (const who of requested.length ? requested : Object.keys(APPROACH_PILOTS)) {
    if (!Object.hasOwn(APPROACH_PILOTS, who)) throw Error('Unknown approach ' + who);
    const result = await measureApproach(APPROACH_PILOTS[who], {});
    routes.push([result, who]);
    console.log(JSON.stringify({ seed: 73311, hull: 'ship_kestrel', wave: 1, who, seconds: SECONDS, ...result }));
  }
  // Preserve every route even when the first heading failed to meet the pack.
  for (const [result, who] of routes) meets(result, who);
}

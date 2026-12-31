// A real Kestrel volley against the lift. No renderer or pixels needed.
// Check every step against the leaf stroke on the same Three.js set.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { Scene } from 'three';
import { playerAimLeadSpeed, solveAimLeadPoint } from '../../src/combat/aimAssist.js';
import { NEW_GAME_STARTERS } from '../../src/data/newGameDefaults.js';
import { foundryGatehouseBay } from '../../src/data/foundryHall.js';
import { createFoundrySet } from '../../src/render/arenaSets/foundrySet.js';
import { swarmDoorFittings } from '../../src/ui/swarmDoorTraits.js';
import { bootHeadlessGame, BotInputBridge, swarmLaunchConfig } from '../../src/testing/bots/harness.js';
import { foundryLift } from '../../src/systems/foundryGateCover.js';
import { activeFoundryHall } from '../../src/systems/foundryHallRuntime.js';

const dt = 1 / 60;

export async function volley(wave, frames, bomb = null, { drive = 0, offset = 60, burst = 30 } = {}) {
  const hullId = 'ship_kestrel', seed = 73311;
  const starter = NEW_GAME_STARTERS.find(row => row.shipId === hullId);
  const loadout = swarmDoorFittings(starter).map((defId, slotIndex) => ({ defId, slotIndex })).filter(row => row.defId);
  const rt = await bootHeadlessGame({ seed, swarm: true, config: swarmLaunchConfig({ seed, wave, hullId, loadout }) });
  const bridge = new BotInputBridge(rt);
  const set = createFoundrySet(new Scene()), roof = set.root.getObjectByName('Foundry gatehouse roof');
  try {
    const { state, bus } = rt, hall = activeFoundryHall(state);
    const player = state.entities.get(state.playerId);
    const inside = e => foundryGatehouseBay(hall, e.pos.x, e.pos.z, 0);
    const crew = e => e?.alive && e.type === 'ship' && e.data?.runCohort === 'survival';
    const steel = [], hits = [], contacts = [], framesSeen = [], detonations = [], cookoffs = [];
    const rock = bomb && rt.spawn({ type: 'asteroid', collides: true, mass: 250, radius: 10, hull: 300,
      pos: { x: player.pos.x - 194, z: player.pos.z - 69 } });
    let stuck = false;
    bus.on('charge:stuck', p => { if (p.hostId === rock?.id) stuck = true; });
    bus.on('charge:detonated', p => {
      if (p.trigger === 'light_cookoff' || p.trigger === 'sympathetic') cookoffs.push({ host: p.hostId, trigger: p.trigger });
      if (p.trigger === 'manual') detonations.push({ tick: state.tick, aperture: foundryLift(state).aperture,
        host: p.hostId, hits: p.hits, x: p.pos.x - hall.gateDoor.pos.x });
    });
    bus.on('projectile:hit', p => {
      if (p.ownerId !== player.id) return;
      const hit = { tick: state.tick, id: p.projectileId, life: p.bolt.life,
        material: p.receipt?.material, target: state.entities.get(p.targetId)?.data?.hazardTotemSpot ?? p.targetId,
        z: p.pos.z - hall.gateDoor.pos.z };
      contacts.push(hit);
      if (p.targetId === hall.gateDoor.id) steel.push(hit);
    }, { committedPresentation: true });
    bus.on('combat:damage', p => {
      const body = state.entities.get(p.targetId);
      if (body?.data?.runCohort !== 'survival' || p.attackerId !== player.id) return;
      hits.push({ tick: state.tick, id: p.targetId, z: body.pos.z - hall.gateDoor.pos.z, inside: inside(body), kind: body.data.lootTableId,
        aperture: foundryLift(state).aperture, hidden: roof.visible });
    });
    for (let i = 0; i < frames; i++) {
      const pack = state.entityList.filter(crew).filter(inside);
      pack.sort((a, b) => Math.abs(a.pos.z - player.pos.z) - Math.abs(b.pos.z - player.pos.z));
      let aim = pack[0]?.pos ?? { x: player.pos.x - 320, z: player.pos.z };
      if (wave === 3) {
        // The Dart cuts across the lane. Fire a half-second burst at its
        // lead pip, sweep the outer leaf, then fire through the gap.
        const dart = state.entityList.find(e => crew(e) && !inside(e) && e.data.lootTableId === 'detonator_dart');
        if (dart && i < burst) {
          aim = solveAimLeadPoint(player, dart, playerAimLeadSpeed(state));
        } else if (!pack.length || foundryLift(state).aperture < 0.01) {
          aim = { x: hall.gateDoor.pos.x, z: hall.gateDoor.pos.z + offset };
        }
      }
      const keys = i < Math.abs(drive) ? [drive > 0 ? 'KeyW' : 'KeyS'] : [];
      bridge.apply({ keys, aim: rock?.pos ?? aim, fire: !rock });
      if (rock && (!i || (stuck && !detonations.length && (bomb === 'early' || foundryLift(state).aperture === 1)))) {
        bridge.pressOneShot('Digit4');
      }
      rt.step(dt);
      bridge.drainActionReceipts();
      set.installBanks(state.entityList, wave);
      set.frame(dt, null, { simTime: state.simTime });
      const lift = foundryLift(state);
      assert.ok(Math.abs(set.gateOpen - lift.open) < 1e-7, 'the drawing and collision agree on the stroke');
      framesSeen.push({ tick: state.tick, aperture: lift.aperture, roof: roof.visible });
      const last = steel.at(-1);
      if (last?.tick === state.tick) {
        const bolt = state.entities.get(last.id);
        assert.ok(!bolt?.alive || bolt.occupantGeneration !== last.life, 'no projectile stranded on steel');
      }
    }
    for (const hit of steel) {
      assert.equal(hit.material, 'station');
      assert.equal(contacts.filter(p => p.id === hit.id && p.life === hit.life).length, 1, 'no second hit on a hull beyond');
    }
    return { steel, hits, contacts, framesSeen, rockId: rock?.id, detonations, cookoffs };
  } finally {
    bridge.releaseAll();
    set.dispose();
    await rt.dispose();
  }
}

// The lower shot line now hits the Crucible. Test the outer leaf by
// deliberately lining up the opposite edge with the real aim input.
export const edgeVolley = Object.freeze({ drive: 45, offset: -60 });
export function checkEdgeVolley(r3) {
  const lead = r3.hits.find(hit => !hit.inside);
  assert.ok(lead?.kind === 'detonator_dart' && lead.aperture === 0);
  const edge = r3.steel.filter(hit => Math.abs(hit.z) > 50);
  assert.ok(edge.length && edge.every(hit => hit.tick > lead.tick));
  const follower = r3.hits.find(hit => hit.inside);
  assert.ok(follower && !follower.hidden && follower.tick > edge.at(-1).tick);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [play, wave, controls] of [
    ['follow the gate', 2, {}],
    ['hold position', 3, {}],
    ['fly in', 3, { drive: 45 }],
    ['reverse', 3, { drive: -45 }],
    ['other edge', 3, edgeVolley],
  ]) {
    const r = await volley(wave, 140, null, controls);
    const opened = r.framesSeen.find(f => f.aperture > 0);
    console.log(JSON.stringify({ play, seed: 73311, wave, controls, opened,
      contacts: r.contacts.map(hit => ({ tick: hit.tick, target: hit.target, z: Math.round(hit.z) })),
      hits: r.hits.map(hit => ({ ...hit, z: Math.round(hit.z) })) }));
    if (controls === edgeVolley) checkEdgeVolley(r);
  }
}

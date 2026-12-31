// One road meeting in the real game, with no screen: the production world, stations, solver, flight model, guns and
// Rope, and only that scene on the road. Everything else that would come along is left out, so a minute takes seconds.
import assert from 'node:assert/strict';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../../src/core/inputCapture.js';
import { scalarHitToDamagePacket } from '../../src/combat/damage.js';
import { NEW_GAME } from '../../src/data/newGameDefaults.js';
import { createAuthoritativeRuntime } from '../../src/runtime/createAuthoritativeRuntime.js';
import { getNodeSystemFactoryTable } from '../../src/runtime/nodeSystemFactoryTable.js';
import { bindPlants } from '../../src/runtime/plantRuntime.js';
import { sectorGlobalOrigin } from '../../src/data/sectorCoordinates.js';
import { spawnJettisonedCargoPod } from '../../src/systems/lootShards.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../../src/systems/ships.js';

const KEEP = new Set(['core', 'input', 'physics', 'aiPorts', 'tumbleStates', 'collisionConsequences', 'aiSlot', 'actions',
  'heroManeuvers', 'flightSlot', 'flightV3', 'flight', 'cruise', 'weapons', 'fields', 'combat', 'combatOutcome', 'aftermathWrecks',
  'dyingHull', 'tetherGameplay', 'masslineTelemetry', 'masslineImpacts', 'masslineThrow', 'masslineImpactDamage', 'massSignature',
  'lineHeads', 'lootShards', 'economy', 'cargo', 'world', 'asteroidSites', 'ships', 'story', 'missions', 'save', 'scanner',
  'scanReveal', 'plants', 'battle', 'spawnBudget', 'factions', 'heat', 'terrainAnchors', 'sectorSim', 'mining']);

export const HELIOS = 'sector_helios_prime';
export const CERES = 'sector_ceres_belt';

export async function roadFlight(t, scenes, { sector = HELIOS, seed = 4242, envelope = null, at = null } = {}) {
  const lookup = getNodeSystemFactoryTable();
  const aliases = [...lookup.values()];
  for (const [name, system] of [...lookup]) {
    const shared = aliases.indexOf(system) !== aliases.lastIndexOf(system);
    if (!KEEP.has(name) && !shared) lookup.set(name, { name: system?.name || name, init() {}, update() {}, destroy() {} });
  }
  const list = Array.isArray(scenes) ? scenes : [scenes];
  lookup.set('plants', bindPlants(list));
  const runtime = await createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed, systemLookup: lookup });
  let open = true;
  const close = async () => { if (open) { open = false; await runtime.dispose(); } };
  t.after(close);
  const { state, bus } = runtime;
  const system = (name) => runtime.getSystem(name);
  const said = [], paid = [];
  bus.on('comms:popup', (p) => { if (/^plants:/.test(p?.id)) said.push(p.text); });
  bus.on('economy:grantCredits', (p) => { if (/^plants:/.test(p?.reason)) paid.push(p.amount); });
  state.mode = 'flight';
  state.settings.gameplay.tutorialHints = false;
  if (envelope) assert.equal(await system('save').loadEnvelope(JSON.parse(JSON.stringify(envelope)), 'road-meeting'), true);
  else {
    system('ships').newGame();
    state.playerId = runtime.spawn(makeShipEntitySpec(NEW_GAME.shipId, { team: 0, factionId: 'faction_free', isPlayer: true,
      player: state.player, fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules), pos: { x: 0, z: 0 }, rot: 0 })).id;
    system('world').newGame?.();
    system('economy').newGame();
    system('world').enterSector(sector, {});
    state.onboarding = { active: false, finished: true };
    state.simTime = 1000;
  }
  state.mode = 'flight';
  assert.equal(await system('physics').prepareBackend(state, { reset: true }), true);

  const pilot = () => state.entities.get(state.playerId);
  const send = (event) => system('input').ingestLaneDomEvent(event);
  const h = { runtime, close, state, bus, system, said, paid, pilot,
    step(n = 1) { for (let i = 0; i < n; i += 1) runtime.step(1 / 60); },
    run(seconds, each) { for (let i = 0; i < Math.round(seconds * 60); i += 1) { if (each?.(i) === false) return i / 60; runtime.step(1 / 60); } return seconds; },
    until(test, seconds, each) { const s = h.run(seconds, (i) => (test() ? false : each?.(i))); assert.ok(test(), `not within ${seconds} s: ${test}`); return s; },
    /** Set a body down, in the world and in the solver. */
    put(body, pos, vel = { x: 0, z: 0 }) {
      const solved = system('physics')._sg02?.records.get(body.id)?.body;
      if (solved) {
        const now = solved.translation();
        solved.setTranslation({ x: now.x + pos.x - body.pos.x, y: now.y, z: now.z + pos.z - body.pos.z }, true);
        solved.setLinvel({ x: vel.x, y: 0, z: vel.z }, true);
      }
      Object.assign(body.pos, { x: pos.x, z: pos.z });
      Object.assign(body.vel, vel);
    },
    /** The pilot stands here, whatever happens to him. */
    stand(pos, vel) { h.put(pilot(), pos, vel); },
    part(plId, role) {
      return state.entityList.find((e) => e.alive !== false && e.data?.plants?.[plId]?.role === role) || null;
    },
    parts: (plId) => state.entityList.filter((e) => e.alive !== false && e.data?.plants?.[plId]),
    /** F, with the pointer on it: takes it, or lets go of what is held. */
    rope(body) {
      const point = { x: body.pos.x, z: body.pos.z, active: true, screenX: 750, screenY: 320 };
      send({ type: 'cursorProjection', ...point, tetherPointer: point });
      send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
      h.step();
      send(flightKeyUpDescriptor({ code: 'KeyF' }));
      h.step();
      return state.player.tether?.targetId === body.id && state.player.tether?.active !== false;
    },
    catch(body) {
      h.stand({ x: body.pos.x + 60, z: body.pos.z }, { x: body.vel.x, z: body.vel.z });
      h.step();
      assert.equal(h.rope(body), true, 'F takes it');
    },
    key(code, down = true) { send(down ? flightKeyDownDescriptor(state, { code }, () => ({})) : flightKeyUpDescriptor({ code })); },
    shoot(body, damage = 5) {
      return system('combat').helpers?.routeCombatDamage?.({ attackerId: state.playerId, targetId: body.id,
        packet: { ...scalarHitToDamagePacket({ damage, pos: body.pos }), flags: { allowAnyTarget: true } },
        origin: { kind: 'weapon', id: 'test' } });
    },
    /** A crate of the pilot's own, thrown out here: what a jettison leaves. */
    crate(pos, commodityId = 'cmdty_ore_iron') {
      return spawnJettisonedCargoPod(state, { commodityId, amount: 1, radius: 5, pos, vel: { x: 0, z: 0 }, ownerId: state.playerId },
        system('world').helpers || system('ships').helpers);
    },
    /** Out in the open, under way, until the scene is there. */
    meet(plId, role) {
      const start = at || openWater(state);
      h.stand(start, { x: 0, z: 0 });
      h.until(() => h.part(plId, role), 40);
      return h.part(plId, role);
    },
    mark: (plId) => state.story?.flags?.[`roadMeeting:${plId}`] || null,
    /** Save, quit, load: the same journey in a new game. */
    async reloaded() {
      const kept = JSON.parse(JSON.stringify(system('save').serialize('road-meeting')));
      await close();
      return roadFlight(t, scenes, { envelope: kept });
    },
  };
  return h;
}

/** Out on the road: well inside the sector, nothing for a long way ahead of a ship that points along +x. */
export function openWater(state) {
  const centre = sectorGlobalOrigin(state.world.currentSectorId);
  for (let ring = 0; ring < 2900; ring += 250) {
    for (let i = 0; i < 16; i += 1) {
      const at = { x: centre.x + Math.cos(i / 16 * Math.PI * 2) * ring, z: centre.z + Math.sin(i / 16 * Math.PI * 2) * ring };
      const stage = { x: at.x + 520, z: at.z };
      if (Math.hypot(stage.x - centre.x, stage.z - centre.z) > 2300) continue;
      const clear = state.entityList.every((e) => !e.pos || e.id === state.playerId
        || Math.hypot(e.pos.x - stage.x, e.pos.z - stage.z) > (e.type === 'station' ? 1100 : 520) + (e.radius || 0));
      if (clear) return at;
    }
  }
  throw new Error('no open water in this sector');
}

// The whole Adventure simulation in Helios after the 47-A turn-in: every production system, real physics, F on the
// Rope, the real dock commit and the real board.
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../../src/runtime/createAuthoritativeRuntime.js';
import { createDockIntent } from '../../src/core/dockIntent.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../../src/core/inputCapture.js';
import { sectorLocalToGlobalForSector } from '../../src/data/sectorCoordinates.js';
import { NEW_GAME } from '../../src/data/newGameDefaults.js';
import { makeEnemySpawnSpec } from '../../src/systems/enemySpawnSpec.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../../src/systems/ships.js';
import { forEachFieldRock } from '../../src/world/livingWorldViews.js';
import { commitDockedUiState } from '../../src/ui/dockStateCommit.js';

export const HELIOS = 'sector_helios_prime';
export const DOCK = 'station_helios';
export const FIRST_CLAIM = 'works_helios_first_claim';
const EVENTS = ['haul:grew', 'haul:sold', 'economy:grantCredits', 'economy:chargeCredits', 'comms:popup', 'alert', 'toast', 'yard:winchTook',
  'site:machineInstalled', 'site:courierDelivered', 'mission:completed', 'save:error'];

function drive(runtime) {
  const { state, bus } = runtime;
  const heard = Object.fromEntries(EVENTS.map(name => [name, []]));
  for (const name of EVENTS) bus.on(name, p => heard[name].push(p));
  const system = name => runtime.getSystem(name);
  const pilot = () => state.entities.get(state.playerId);
  const step = (n = 1) => { for (let i = 0; i < n; i++) runtime.step(1 / 60); };
  const send = event => system('input').ingestLaneDomEvent(event);
  const at = (x, z) => sectorLocalToGlobalForSector({ x, z }, HELIOS);
  /** Set a body down somewhere, at rest or with `vel`, in the world and in the solver. */
  const put = (body, pos, vel = { x: 0, z: 0 }) => {
    const solved = system('physics')._sg02?.records.get(body.id)?.body;
    if (solved) {
      const now = solved.translation();
      solved.setTranslation({ x: now.x + pos.x - body.pos.x, y: now.y, z: now.z + pos.z - body.pos.z }, true);
      solved.setLinvel({ x: vel.x, y: 0, z: vel.z }, true);
    }
    Object.assign(body.pos, { x: pos.x, z: pos.z });
    Object.assign(body.vel, vel);
  };
  const fly = pos => { system('world').relocatePlayerInSector({ x: pos.x, z: pos.z, heading: 0 }, { reason: 'haul-run-test' }); step(2); };
  const rope = body => {
    const point = { x: body.pos.x, z: body.pos.z, active: true, screenX: 750, screenY: 320 };
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    step();
  };
  const crate = (x, z) => runtime.spawn({ type: 'payload', pos: { x: pilot().pos.x + x, z: pilot().pos.z + z }, vel: { x: 0, z: 0 },
    radius: 7, mass: 10, hull: 200, hullMax: 200, data: { payloadType: 'freight' },
    physicsBody: { schemaVersion: 1, mass: 10, radius: 7, inertiaY: 245, material: 'payload', dynamic: true, ccd: true, revision: 0 } });
  const raider = (x, z) => {
    const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: pilot().pos.x + x, z: pilot().pos.z + z });
    Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
    spec.data.encounter = { id: 'test_raid' };
    return runtime.spawn(spec);
  };
  /** Rope `core` and swing it through `n` live raiders. */
  const raid = (core, n) => {
    rope(core);
    assert.equal(state.player.tether?.targetId, core.id, 'F puts it on the Rope');
    for (let i = 0; i < n; i++) {
      const ship = raider(170, i * 34), had = state.haul.ships.length;
      for (let t = 0; t < 180 && state.haul.ships.length <= had; t++) {
        const x = ship.pos.x - core.pos.x, z = ship.pos.z - core.pos.z, far = Math.hypot(x, z) || 1;
        if (ship.alive) put(core, core.pos, { x: x / far * 120, z: z / far * 120 });
        step();
      }
      assert.equal(state.haul.ships.length, had + 1, `raider ${i + 1} is broken and climbs on`);
    }
  };
  const dock = () => {
    const receipt = createDockIntent(state, { stationId: DOCK });
    bus.emit('dock:docked', receipt);
    commitDockedUiState(state, receipt, bus);
  };
  const undock = () => {
    bus.emit('dock:undocked', { committed: true, intent: 'explicit' });
    Object.assign(state.ui, { docked: false, dockedStationId: null });
    state.mode = 'flight';
  };
  const offer = () => (state.missions.boards[DOCK]?.slots || []).find(m => m?.params?.works?.id === FIRST_CLAIM);
  const job = () => state.missions.active.find(m => m.params?.works?.id === FIRST_CLAIM && m.status === 'active');
  const claimRock = () => {
    let found = null;
    forEachFieldRock(state, row => { if (row.data?.authoredBoulderId === 'helios_claim_rock') found = row; });
    return found;
  };
  const site = () => Object.values(state.sites.byId).find(s => s.anchored && s.sectorId === HELIOS);
  const gifts = () => state.entityList.filter(e => e.alive !== false && e.data?.machineKit);
  const loadKeep = envelope => runtime.getSystem('save').loadEnvelope(envelope, 'haul-run');
  return { runtime, state, bus, heard, system, pilot, step, at, put, fly, rope, crate, raider, raid, dock, undock, offer, job, claimRock, site,
    gifts, loadKeep, dispose: () => runtime.dispose() };
}

const production = seed => createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed });

/** A new pilot who has turned 47-A in, with `credits`. */
export async function heliosRun(t, { credits = 200, seed = 4242 } = {}) {
  const h = drive(production(seed));
  t.after(h.dispose);
  const { state, runtime, bus, system } = h;
  state.mode = 'flight';
  state.settings.gameplay.tutorialHints = false;
  system('ships').newGame();
  const pos = h.at(-900, -900);
  state.playerId = runtime.spawn(makeShipEntitySpec(NEW_GAME.shipId, { team: 0, factionId: 'faction_free', isPlayer: true,
    player: state.player, fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules), pos, rot: 0 })).id;
  system('world').newGame();
  system('economy').newGame();
  system('world').enterSector(HELIOS, {});
  bus.emit('game:started', {});
  state.onboarding = { active: false, finished: true };
  state.story.beatIndex = 1;
  state.player.credits = credits;
  assert.equal(await system('physics').prepareBackend(state, { reset: true }), true);
  h.fly(pos);
  return h;
}

/** Save this game and load it into a new process's worth of systems. */
export async function reloaded(t, h) {
  const envelope = JSON.parse(JSON.stringify(h.system('save').serialize('haul-run')));
  const next = drive(production(99));
  t.after(next.dispose);
  assert.equal(await next.loadKeep(envelope), true);
  assert.deepEqual(next.heard['save:error'], []);
  next.state.mode = 'flight';
  assert.equal(await next.system('physics').prepareBackend(next.state), true);
  // The sites put their rocks, hooks and crates back on their own one-second beat.
  next.step(150);
  return next;
}

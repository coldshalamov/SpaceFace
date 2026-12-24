import assert from 'node:assert/strict';
import { createSimulation } from '../../src/core/sim.js';
import { physics } from '../../src/core/physics.js';
import { ships, makeShipEntitySpec } from '../../src/systems/ships.js';
import { combat } from '../../src/systems/combat.js';
import { economy } from '../../src/systems/economy.js';
import { cargo as cargoSystem } from '../../src/systems/cargo.js';
import { mining } from '../../src/systems/mining.js';
import { world } from '../../src/systems/world.js';
import { scanner } from '../../src/systems/scanner.js';
import { tetherGameplay } from '../../src/systems/tetherGameplay.js';
import { getCombatKernel } from '../../src/combat/kernel.js';
import { shipbreakingYard } from '../../src/features/shipbreakingYard/runtime.js';
import { SHIPBREAKING_YARD_SITE as SITE, createYardLayout } from '../../src/features/shipbreakingYard/layouts.js';
import { SHIPBREAKING_YARD_EVENT_BRIDGE_ADAPTERS } from '../../src/features/shipbreakingYard/bridge.js';
import { EVENT_BRIDGE_ADAPTERS } from '../../src/sim/runtime/simEventBridge.js';

// Focused explicit production-owner composition. This is not a whole-game or visual verdict.
export const DT = 1 / 60;
export const copy = value => JSON.parse(JSON.stringify(value));
export const sumMomentum = bodies => bodies.reduce((out, body) => ({ x: out.x + body.mass * body.vel.x, z: out.z + body.mass * body.vel.z }), { x: 0, z: 0 });
export const okay = result => assert.equal(result?.ok, true, result?.reason || JSON.stringify(result));

export function installYardBridgeAdapter() {
  const previous = new Map(Object.keys(SHIPBREAKING_YARD_EVENT_BRIDGE_ADAPTERS).map(key => [key, EVENT_BRIDGE_ADAPTERS[key]]));
  Object.assign(EVENT_BRIDGE_ADAPTERS, SHIPBREAKING_YARD_EVENT_BRIDGE_ADAPTERS);
  return () => { for (const [key, value] of previous) { if (value === undefined) delete EVENT_BRIDGE_ADAPTERS[key]; else EVENT_BRIDGE_ADAPTERS[key] = value; } };
}

export async function fixture({ discover = true, seed = 8201, playerTow = false, collectors = false, worldOwner = false } = {}) {
  const sim = createSimulation({ seed, systems: [ships, economy, ...(worldOwner ? [world] : []), ...(collectors ? [cargoSystem, mining] : []), physics, combat, scanner, ...(playerTow ? [tetherGameplay] : []), shipbreakingYard] });
  const s = sim.state; s.mode = 'flight'; s.world.currentSectorId = SITE.sectorId;
  s.input.actions ||= {};
  s.settings.gameplay.physicsBackend = 'rapier-dynamic'; s.ui.docked = false; s.ui.screenStack = [];
  sim.registry.get('ships').newGame();
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, player: s.player, pos: { x: 500, z: 580 }, fittings: [] }));
  s.playerId = player.id; sim.registry.get('economy').grantCredits(10_000, 'shipbreaking-fixture');
  const owner = sim.registry.get('shipbreakingYard'), native = sim.registry.get('physics'), kernel = getCombatKernel(owner.ctx);
  const offers = [], cues = [], receipts = [];
  sim.bus.on('shipbreakingYard:offer', row => offers.push(row));
  sim.bus.on('shipbreakingYard:cue', row => cues.push(row));
  sim.bus.on('shipbreakingYard:receipt', row => receipts.push(row));
  function tick(count = 1) {
    for (let i = 0; i < count; i++) {
      s.tick++; s.simTime = s.tick * DT;
      sim.registry.get('combat').update(DT, s);
      if (playerTow) sim.registry.get('tetherGameplay').update(DT, s);
      owner.update(DT, s);
      native.update(DT, s);
    }
  }
  async function admit() { assert.equal(await native.prepareBackend(s), true, 'real Rapier backend must admit originals'); native.update(DT, s); tick(3); }
  function job(id = 'lark') { return owner.getJob(id); }
  function body(id = 'engine', layout = 'lark') { return owner.physics.body(job(layout), id); }
  function near(entity) {
    assert.ok(entity, 'expected an original body');
    const offset = [[0, -70], [-70, 0], [0, 70], [70, 0], [-48, -48], [48, 48]].find(([x, z]) =>
      !s.entityList.some(other => other !== player && other.alive && Math.hypot(other.pos.x - entity.pos.x - x, other.pos.z - entity.pos.z - z) < other.radius + player.radius + 8));
    assert.ok(offset, 'fixture approach must not shove the wreck while positioning the pilot');
    player.pos.set(entity.pos.x + offset[0], 0, entity.pos.z + offset[1]); player.vel.copy(entity.vel); native.update(DT, s);
  }
  function accept(id = 'lark') { near(body(createYardLayout(id).modules[0].id, id)); return owner.accept(id, s.shipbreakingYard.revision); }
  function disconnect(id = 'engine-clamp', layout = 'lark') {
    const def = createYardLayout(layout).couplings.find(row => row.id === id); near(body(def.b, layout));
    return owner.disconnect(id, s.shipbreakingYard.revision, job(layout).id);
  }
  function receiver(entity) {
    const target = owner.receiver(); assert.ok(target?.pos, 'live receiver required');
    entity.pos.set(target.pos.x, 0, target.pos.z); entity.vel.set(0, 0, 0); entity.angVel = 0;
    player.pos.set(target.pos.x + 52, 0, target.pos.z); player.vel.set(0, 0, 0);
    native.update(DT, s); return target;
  }
  function tow(entity) {
    const result = kernel.attachments.create({ defId: 'attachment_massline', ownerId: player.id, targetId: entity.id, sourceWorld: player.pos, targetWorld: entity.pos });
    okay(result); return result.attachment;
  }
  function deliver(moduleId = 'engine', layout = 'lark') {
    const entity = body(moduleId, layout); receiver(entity); if (!owner.physics.towLine(entity)) tow(entity);
    return owner.deliver(moduleId, s.shipbreakingYard.revision, job(layout).id);
  }
  function close() { owner.destroy?.(); native._disableSg02DynamicAuthority?.(); sim.dispose(); }
  if (discover) { owner.discover({ anchor: { x: 500, z: 500 }, sectorId: SITE.sectorId }); await admit(); }
  return { sim, s, owner, player, native, kernel, offers, cues, receipts, tick, admit, job, body, near, accept, disconnect, receiver, tow, deliver, close };
}

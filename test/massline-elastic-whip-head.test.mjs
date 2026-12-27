import assert from 'node:assert/strict';
import test from 'node:test';

import { effectiveTetherPolicy } from '../src/combat/attachments.js';
import { serializeCombatState, restoreCombatState } from '../src/combat/persistence.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { ATTACHMENT_DEFS } from '../src/data/combatDefs.js';
import { MODULES } from '../src/data/modules.js';
import { SHIPS } from '../src/data/ships.js';
import { TECH_NODES } from '../src/data/tech.js';
import {
  buildSlotList,
  fittingsFromDefaultModules,
  getDerivedStats,
  ships,
} from '../src/systems/ships.js';
import { statSnippet } from '../src/ui/station/outfittingGuidance.js';

const DT = 1 / 60;
const STANDARD = ATTACHMENT_DEFS.find((def) => def.id === 'tether_standard');
const TRACTOR = MODULES.find((def) => def.id === 'mod_tractor_beam_m');
const WHIP = MODULES.find((def) => def.id === 'mod_elastic_whip_m');
const DRIFTER = SHIPS.find((def) => def.id === 'ship_drifter');

test('Elastic Whip is a reachable, exclusive, Massline head', () => {
  const fittings = fittingsFromDefaultModules(DRIFTER.id, [WHIP.id]);
  const derived = getDerivedStats(DRIFTER.id, fittings, null);
  const production = effectiveTetherPolicy(STANDARD, { data: { derived } });
  const bare = effectiveTetherPolicy(STANDARD, { data: { derived: getDerivedStats('ship_drifter', [], null) } });
  const tractorTech = TECH_NODES.find((node) => node.id === WHIP.requiresTech);

  assert.ok(fittings.includes(WHIP.id), 'the M utility head fits a production hull');
  assert.ok(tractorTech.unlocks.modules.includes(WHIP.id), 'research exposes the head to station stock');
  assert.equal(derived.masslineHeadId, 'elastic_whip');
  assert.equal(production.headId, 'elastic_whip');
  assert.deepEqual(
    [production.spring.K, production.spring.zeta, production.spring.captureS],
    [260, 0.28, 0.20],
  );
  assert.equal(bare.headId, undefined, 'a bare ship has no specialist head');
  assert.equal(bare.spring, undefined, 'the standard spring stays unchanged without a head');
  assert.match(statSnippet(WHIP), /spring-energy head/i);

  const forward = fittingsFromDefaultModules(DRIFTER.id, [TRACTOR.id, WHIP.id]);
  const reversed = fittingsFromDefaultModules(DRIFTER.id, [WHIP.id, TRACTOR.id]);
  assert.equal(getDerivedStats(DRIFTER.id, forward, null).masslineHeadId, 'elastic_whip');
  assert.equal(getDerivedStats(DRIFTER.id, reversed, null).masslineHeadId, 'elastic_whip',
    'defensive arbitration must not inherit fitting-slot order');

  const utilitySlots = buildSlotList(DRIFTER).filter((slot) => slot.type === 'utility');
  const liveFittings = fittingsFromDefaultModules(DRIFTER.id, [TRACTOR.id]);
  const state = {
    tick: 0,
    playerId: 1,
    entities: new Map(),
    player: {
      activeShipIndex: 0,
      ownedShips: [{ defId: DRIFTER.id, fittings: liveFittings }],
      moduleInventory: [{ instanceId: 'whip_inventory', defId: WHIP.id }],
      researchedNodes: [WHIP.requiresTech],
      cargo: { usedVolume: 0 },
    },
  };
  const emitted = [];
  const bus = { on() {}, emit(type, payload) { emitted.push({ type, payload }); } };
  ships.init({ state, bus, helpers: {} });

  assert.equal(ships.fitModule({ slotIndex: utilitySlots[1].index, instanceId: 'whip_inventory' }), false,
    'live fitting must require the current head to be unfitted first');
  assert.equal(state.player.moduleInventory[0].instanceId, 'whip_inventory');
  const toastEvent = emitted.findLast((e) => e.type === 'toast');
  assert.match(toastEvent?.payload?.text, /unfit .* before fitting another head/i);
});

test('Elastic Whip returns more earned spring energy without steering, and a player cut spends the store', async () => {
  const standard = await sampleSpring(STANDARD.spring, 'standard');
  const whipPolicy = effectiveTetherPolicy(STANDARD, {
    data: { derived: { masslineHeadId: 'elastic_whip' } },
  });
  const whip = await sampleSpring(whipPolicy.spring, 'elastic-whip');

  assert.ok(whip.maxClosingSpeed > standard.maxClosingSpeed * 1.2,
    `Whip should return a materially faster earned stroke: ${standard.maxClosingSpeed} -> ${whip.maxClosingSpeed}`);
  assert.ok(whip.maxRadialEnergy > standard.maxRadialEnergy * 1.4,
    `Whip should return materially more radial energy: ${standard.maxRadialEnergy} -> ${whip.maxRadialEnergy}`);
  assert.ok(Math.abs(whip.finalMomentumX) < 0.05, 'equal/opposite line impulses must conserve X momentum');
  assert.ok(Math.abs(whip.ownerZ - 31) < 0.01 && Math.abs(whip.payloadZ - 31) < 0.01,
    'the radial spring must not take over tangential speed');
  assert.ok(Math.abs(whip.ownerRot) < 1e-6 && Math.abs(whip.payloadRot) < 1e-6,
    'center-applied tension must not steer either body');

  const cut = await sampleCut(whipPolicy.spring);
  assert.ok(cut.tension > 0, 'the proof cut must happen while the Whip is loaded');
  assert.ok(cut.storedEnergy > 0, 'a loaded Whip publishes real stored energy for the cut to spend');
  const expectedSnap = Math.sqrt(2 * cut.storedEnergy * 12) / 24;
  assert.ok(Math.abs(cut.deltaSpeed - expectedSnap) < expectedSnap * 0.05,
    `a player cut spends the stored energy as a closing snap: expected ~${expectedSnap}, got ${cut.deltaSpeed}`);

  const cleanup = await sampleCut(whipPolicy.spring, 'owner_transfer');
  assert.ok(cleanup.tension > 0, 'the cleanup proof must also cut a loaded Whip');
  assert.ok(cleanup.storedEnergy > 0, 'the cleanup line is just as loaded');
  assert.ok(cleanup.deltaSpeed < 1e-6,
    `occupational cut must preserve earned velocity instead of adding a launch impulse, got ${cleanup.deltaSpeed}`);
});

test('an active Elastic Whip snapshots through combat save and Continue', () => {
  const policy = effectiveTetherPolicy(STANDARD, {
    data: { derived: { masslineHeadId: 'elastic_whip' } },
  });
  const player = { id: 1, alive: true, flags: {} };
  const payload = { id: 2, alive: true, flags: { persistent: true } };
  const state = {
    playerId: player.id,
    entityList: [player, payload],
    entities: new Map([[player.id, player], [payload.id, payload]]),
    combat: {
      attachments: {
        nextId: 2,
        byId: {
          att_000001: {
            id: 'att_000001',
            defId: 'tether_standard',
            ownerId: player.id,
            targetId: payload.id,
            state: 'active',
            restLength: 80,
            tetherPolicy: policy,
          },
        },
      },
      entities: {},
      actions: { nextRequestSeq: 1, nextInstanceSeq: 1, requests: [], activeByActor: {}, cooldownReadyTickByActor: {} },
      statusNextPendingSeq: 1,
    },
  };

  const payloadSave = serializeCombatState(state);
  assert.equal(payloadSave.attachments.byId.att_000001.tetherPolicy.headId, 'elastic_whip');
  assert.equal(payloadSave.attachments.byId.att_000001.tetherPolicy.spring.K, 260);

  const restored = {};
  const summary = restoreCombatState(restored, payloadSave, (ref) => {
    if (ref && ref.kind === 'player') return player.id;
    if (ref && ref.kind === 'persistent' && ref.saveId === String(payload.id)) return payload.id;
    return null;
  });
  assert.equal(summary.restoredAttachments, 1);
  assert.deepEqual(restored.combat.attachments.byId.att_000001.tetherPolicy, policy);
});

test("against the pilot's own rope, the Whip stretches further and flings the load back harder", async () => {
  const sample = async (spring, id) => {
    const owner = makeBody(`${id}-owner`, 0), load = makeBody(`${id}-load`, 80, { vel: { x: 120, z: 0 } });
    const runtime = await createSg02DynamicBodyOwner({ fixedDt: DT, quantum: 1e-5, mode: 'rapier-dynamic' });
    try {
      runtime.syncFromEntities([owner, load]);
      runtime.createAttachment({ attachmentId: id, defId: 'tether_standard', ownerId: owner.id, targetId: load.id,
        sourceWorld: owner.pos, targetWorld: load.pos, restLength: 82, spring, tick: 0 });
      let reach = 0, back = 0;
      for (let tick = 0; tick < 120; tick += 1) {
        runtime.step(DT);
        reach = Math.max(reach, load.pos.x - owner.pos.x - 82);
        back = Math.max(back, owner.vel.x - load.vel.x);
      }
      return { reach, back };
    } finally { runtime.dispose(); }
  };
  const rope = await sample(STANDARD.pilotSpring, 'pilot-rope');
  const whip = await sample(effectiveTetherPolicy(STANDARD, { data: { derived: { masslineHeadId: 'elastic_whip' } } }).spring, 'pilot-whip');
  assert.ok(whip.reach > rope.reach * 2.5, JSON.stringify({ rope, whip }));
  assert.ok(whip.back > rope.back * 1.25, JSON.stringify({ rope, whip }));
});

async function sampleSpring(spring, id) {
  const owner = makeBody(`${id}-owner`, 0, { vel: { x: 0, z: 31 } });
  const payload = makeBody(`${id}-payload`, 120, { vel: { x: 0, z: 31 } });
  const runtime = await createSg02DynamicBodyOwner({ fixedDt: DT, quantum: 1e-5, mode: 'rapier-dynamic' });
  try {
    runtime.syncFromEntities([owner, payload]);
    const handle = runtime.createAttachment({
      attachmentId: `${id}-line`,
      defId: 'tether_standard',
      ownerId: owner.id,
      targetId: payload.id,
      sourceWorld: owner.pos,
      targetWorld: payload.pos,
      restLength: 80,
      spring,
      tick: 0,
    });
    assert.ok(handle);

    let maxClosingSpeed = 0;
    for (let tick = 0; tick < 120; tick += 1) {
      runtime.step(DT);
      const telemetry = runtime.getAttachmentTelemetry({ attachmentId: handle.attachmentId });
      maxClosingSpeed = Math.max(maxClosingSpeed, -telemetry.relativeSpeed);
    }
    const reducedMass = owner.mass * payload.mass / (owner.mass + payload.mass);
    return {
      maxClosingSpeed,
      maxRadialEnergy: 0.5 * reducedMass * maxClosingSpeed * maxClosingSpeed,
      finalMomentumX: owner.mass * owner.vel.x + payload.mass * payload.vel.x,
      ownerZ: owner.vel.z,
      payloadZ: payload.vel.z,
      ownerRot: owner.rot,
      payloadRot: payload.rot,
    };
  } finally {
    runtime.dispose();
  }
}

async function sampleCut(spring, reason) {
  const owner = makeBody(`cut-owner-${reason || 'player'}`, 0);
  const payload = makeBody(`cut-payload-${reason || 'player'}`, 120);
  const runtime = await createSg02DynamicBodyOwner({ fixedDt: DT, quantum: 1e-5, mode: 'rapier-dynamic' });
  try {
    runtime.syncFromEntities([owner, payload]);
    const handle = runtime.createAttachment({
      attachmentId: 'cut-line',
      defId: 'tether_standard',
      ownerId: owner.id,
      targetId: payload.id,
      sourceWorld: owner.pos,
      targetWorld: payload.pos,
      restLength: 80,
      spring,
      tick: 0,
    });
    for (let tick = 0; tick < 24; tick += 1) runtime.step(DT);
    const telemetry = runtime.getAttachmentTelemetry({ attachmentId: handle.attachmentId });
    const before = { x: owner.vel.x, z: owner.vel.z };
    assert.equal(runtime.cutAttachment({ attachmentId: handle.attachmentId, reason }), true);
    runtime.step(DT);
    return {
      tension: telemetry.tension,
      storedEnergy: telemetry.storedEnergy,
      deltaSpeed: Math.hypot(owner.vel.x - before.x, owner.vel.z - before.z),
    };
  } finally {
    runtime.dispose();
  }
}

function makeBody(id, x, options = {}) {
  const mass = options.mass ?? 24;
  return {
    id,
    type: 'ship',
    alive: true,
    radius: 4,
    mass,
    maxSpeed: 170,
    physicsBody: {
      schemaVersion: 1,
      radius: 4,
      mass,
      inertiaY: 64,
      dynamic: true,
      ccd: true,
      revision: 0,
    },
    pos: { x, z: 0 },
    vel: { x: options.vel?.x ?? 0, z: options.vel?.z ?? 0 },
    rot: 0,
    angVel: 0,
    data: {},
  };
}

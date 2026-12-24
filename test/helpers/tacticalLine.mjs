import assert from 'node:assert/strict';
import { createAttachmentService } from '../../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../../src/combat/runtime.js';
import { createBus } from '../../src/core/eventBus.js';

export function liveLine() {
  const player = body('player', 'ship', 0, 0, { radius: 8, mass: 40 });
  const rock = body('rock', 'asteroid', 120, 0, { radius: 16, mass: 640 });
  const entities = new Map([[player.id, player], [rock.id, rock]]);
  const state = {
    mode: 'flight',
    tick: 100,
    simTime: 5,
    playerId: player.id,
    player: {},
    entities,
    entityList: [...entities.values()],
    world: { currentSectorId: 'test-sector' },
  };
  ensureCombatState(state);
  const catalog = createCombatCatalog();
  const physics = {
    createAttachment(spec) { return { id: `joint:${spec.attachmentId}` }; },
    cutAttachment() { return true; },
  };
  const attachments = createAttachmentService({
    state,
    catalog,
    helpers: { combatPhysics: physics },
    bus: createBus(),
  });
  const created = attachments.create({
    defId: 'tether_standard',
    ownerId: player.id,
    targetId: rock.id,
    sourceWorld: { x: 0, z: 0 },
    targetWorld: { x: 120, z: 0 },
  });
  assert.equal(created.ok, true, created.reason || 'line must exist');
  return { state, player, rock, line: created.attachment, attachments };
}

function body(id, type, x, z, extra = {}) {
  return {
    id,
    type,
    alive: true,
    collides: true,
    team: type === 'ship' ? 0 : null,
    pos: { x, z },
    vel: { x: 0, z: 0 },
    rot: 0,
    hull: 100,
    hullMax: 100,
    data: {},
    ...extra,
  };
}

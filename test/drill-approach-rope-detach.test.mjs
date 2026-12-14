import assert from 'node:assert/strict';
import test from 'node:test';

import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { createBus } from '../src/core/eventBus.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { applyLaneInputWrites, installSimCommandSink } from '../src/core/simLaneCommands.js';
import { input } from '../src/systems/input.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { ui } from '../src/ui/uiRoot.js';

const DT = 1 / 60;

test('a quick F press during rover autopark cuts the Rope and gives the pilot control back', (t) => {
  const ship = body('player', 'ship', 0, 8, 40);
  const rock = body('rock', 'asteroid', 120, 16, 640);
  const state = {
    mode: 'flight', tick: 100, simTime: 5, playerId: ship.id, player: {}, ui: {},
    input: { mouseNdc: {}, aimWorld: { ...rock.pos }, aimAngle: 0 },
    world: { currentSectorId: 'test-sector' },
    entities: new Map([[ship.id, ship], [rock.id, rock]]), entityList: [ship, rock],
  };
  ensureCombatState(state);
  const bus = createBus();
  const helpers = { combatPhysics: {
    createAttachment: ({ attachmentId }) => ({ id: `joint:${attachmentId}` }),
    cutAttachment: () => true,
    setAttachmentReel: ({ restLength }) => ({ restLength }),
    getAttachmentTelemetry: () => ({ tension: 0, impulse: 0, yank: 0, phase: 'slack' }),
  } };
  const catalog = createCombatCatalog();
  const attachments = createAttachmentService({ state, catalog, helpers, bus });
  const registry = { get: id => id === 'actions' ? { kernel: { attachments, catalog } } : null };
  const rope = Object.create(tetherGameplay);
  rope.init({ state, bus, helpers, registry });
  const controls = Object.create(input);
  controls.init({ state, bus, helpers });
  t.after(() => controls.destroy());

  // Use the real UI subscribers and the worker's input fold. Only presentation is stubbed.
  const writes = [];
  t.after(installSimCommandSink(command => {
    if (command.kind === 'inputFold') writes.push(command);
  }));
  const hud = Object.assign(Object.create(ui), { state, bus, _ensureDrillScreenRegistered: async () => {} });
  const fades = [];
  hud._wireDrillApproach({
    showDockFade: reason => fades.push(['show', reason]),
    hideDockFade: reason => fades.push(['hide', reason]),
    armDockFadeWatchdog() {},
  });
  const cancelled = [];
  bus.on('drill:approachCancelled', event => cancelled.push(event));
  function fold() {
    applyLaneInputWrites(state, writes);
    writes.length = 0;
  }
  function tick() {
    state.tick++;
    state.simTime += DT;
    fold();
    controls.update(DT, state);
    rope.update(DT, state);
  }
  const { attachment } = attachments.create({
    defId: 'tether_standard', ownerId: ship.id, targetId: rock.id,
    sourceWorld: ship.pos, targetWorld: { x: rock.pos.x - rock.radius, z: 0 },
  });
  const request = { asteroidId: rock.id, attachmentId: attachment.id };
  bus.emit('drill:approachRequested', request);
  tick();
  tick();
  assert.equal(state.input.blocked, true);
  assert.equal(state.input.autopark, true);
  assert.equal(attachment.state, 'active');
  assert.deepEqual(fades, [['show', 'drill']]);

  const down = code => controls.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code }));
  const up = code => controls.ingestLaneDomEvent(flightKeyUpDescriptor({ code }));
  down('KeyW');
  down('Tab');
  up('Tab');
  down('KeyF');
  up('KeyF');
  tick();
  assert.equal(state.input.moveZ, 0, 'thrust is still fenced on the release tick');
  assert.deepEqual(state.input.selectEdges, [], 'Tab cannot change targets under the veil');
  assert.equal(attachment.state, 'broken');
  assert.deepEqual(cancelled, [{ ...request, reason: 'tether_cut' }]);
  assert.deepEqual(fades, [['show', 'drill'], ['hide', 'drill']]);
  tick();
  assert.equal(state.input.autopark, false);
  assert.equal(state.input.blocked, false);
  assert.notEqual(state.input.moveZ, 0, 'the next flight tick reads thrust again');
  assert.equal(state.input.actions.tetherFire, false, 'keyup cannot relatch the rock');
  assert.equal(cancelled.length, 1);
  up('KeyW');
});

function body(id, type, x, radius, mass) {
  return {
    id, type, radius, mass, alive: true, collides: true, team: type === 'ship' ? 0 : null,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, maxSpeed: 180, hull: 100, hullMax: 100,
    data: {}, physicsBody: { dynamic: type === 'ship', mass },
  };
}

// Exercise the current production assembly and its canonical owner seams.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeProductionSystemLookup } from '../src/runtime/nodeSystemFactoryTable.js';
import { createPresentationRegistry } from '../src/runtime/presentationRegistry.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER, validateSystemClockDeclarations } from '../src/runtime/authoritativeSystemManifest.js';
import { MAIN_TO_SIM_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';
import { DOMAIN_MIRROR_KEYS } from '../src/sim/runtime/simReadModel.js';
import { FRESH_RUN_SYSTEMS } from '../src/core/runReset.js';
import { economy } from '../src/systems/economy.js';
import { cargo } from '../src/systems/cargo.js';
import { COMBAT_PROFILES, ATTACHMENT_DEFS } from '../src/data/combatDefs.js';

test('the worker owns Cinderglass and the presentation registry mounts its prompt',()=>{
  const lookup = createNodeProductionSystemLookup();
  const page = createPresentationRegistry({ state: createGameState(7), bus: createBus(), helpers: {} });
  assert.equal(lookup.get('cinderglassJob').name, 'cinderglassJob');
  assert.equal(lookup.has('cinderglassJobPrompt'), false);
  assert.ok(page.systems.includes(page.get('cinderglassJobPrompt')));
  for(const id of ['cinderglassJob','cinderglassJobPrompt']) {
    assert.equal(PRODUCTION_INIT_ORDER.filter(x=>x===id).length,1);
    assert.ok(FRESH_RUN_SYSTEMS.includes(id));
  }
  assert.equal(PRODUCTION_UPDATE_ORDER.filter(x=>x==='cinderglassJob').length,1);
  assert.deepEqual(validateSystemClockDeclarations(),[]);
  for(const e of ['cinderglassJob:action','cinderglassJob:presentationReady']) assert.ok(MAIN_TO_SIM_BUS_EVENTS.has(e));
  assert.ok(DOMAIN_MIRROR_KEYS.includes('cinderglassJobView'));
  assert.equal(typeof economy.settleCounterweightResult,'function','concurrent Counterweight owner preserved');
  assert.equal(typeof economy.settleCinderglassResult,'function');
  assert.equal(typeof cargo.receiveCinderglassPod,'function');
  assert.ok(COMBAT_PROFILES.some(r=>r.id==='combat_profile_cinderglass_latch'));
  assert.ok(ATTACHMENT_DEFS.some(r=>r.id==='attachment_cinderglass_latch_mount'));
});

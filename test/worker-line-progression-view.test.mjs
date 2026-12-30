import test from 'node:test';
import assert from 'node:assert/strict';
import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';
import { createDomainDiffer, applyDomainPathUpdate } from '../src/sim/runtime/simReadModel.js';
import { normalizeLineProgression } from '../src/data/lineProgression.js';
import { readLineVisualProfile } from '../src/render/lineVisualProfile.js';
import { LINE_ENVELOPE } from '../src/core/constraints/masslineController.js';
import { combat } from '../src/systems/combat.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { lineProgression } from '../src/systems/lineProgression.js';
import { readClusterModel } from '../src/ui/orrery/hudAdapter.js';
import { lineRatchetRead, LINE_RATCHET } from '../src/ui/orrery/lineRatchet.js';

test('native heavy anchor carries the owner class and the line\'s load envelope through the worker view without an over-class verdict (R12), then clears and restores', async () => {
  const h = await bootRealPath({ seed: 10,
    systems: ['actions', 'flightV3', 'aiPorts', 'physics', combat, tetherGameplay, lineProgression],
    hulls: [{ hullId: 'ship_wasp', isPlayer: true, pos: { x: 0, z: 0 } }] });
  try {
    const rock = h.spawnObstacle({ pos: { x: 110, z: 0 }, radius: 14, mass: 960, dynamic: false,
      data: { typeId: 'ast_common_rock' } });
    const differ = createDomainDiffer(), domains = new Map();
    function sync() {
      for (const update of differ.diff(h.state, h.state.tick).updates) {
        applyDomainPathUpdate(domains, structuredClone(update), new Set());
      }
      return { mode: domains.get('mode'), run: domains.get('run'), player: domains.get('player'),
        playerId: h.state.playerId, entities: h.state.entities, lineProgression: domains.get('lineProgression') };
    }
    let view = sync();
    assert.equal(view.lineProgression.classIndex, 1);
    assert.equal(view.lineProgression.presentationHold.targetId, null);
    assert.equal(view.lineProgression.presentationHold.launchShare, null);
    h.state.input.aimWorld = { ...rock.pos };
    h.state.input.tetherMode = 'nearest';
    h.step(1, { before() { h.state.input.actions.tetherFire = true; }, after: sync });
    h.step(60, { before() { h.state.input.actions.tetherFire = false; }, after: sync });
    assert.equal(h.state.player.tether.targetId, rock.id, 'the real latch owner acquired the anchor');
    assert.equal(h.state.lineProgression.overClass, false, 'R12: an anchor never strains the line');
    h.state.lineProgression.privateScratch = { shouldNotShip: 'private' };
    view = sync();
    assert.equal(view.lineProgression.presentationHold.targetId, rock.id);
    assert.equal(view.lineProgression.presentationHold.attachmentId, h.state.player.tether.attachmentId);
    assert.equal(view.lineProgression.presentationHold.launchShare, 0.25, 'the page is told what the let-go has earned: no swing yet');
    assert.equal(view.lineProgression.privateScratch, undefined);
    assert.equal(view.lineProgression.classFullControlMassT, 20);
    assert.equal(view.lineProgression.overClass, false);
    assert.equal('winchHeat' in view.lineProgression, false, 'the rope carries no heat to project');
    const profile = readLineVisualProfile(view);
    assert.equal(profile.overClass, false);
    assert.equal(profile.verdictKnown, true);
    assert.equal(profile.ceilingT, 20);
    assert.equal(readLineVisualProfile(h.state).overClass, false, 'the authoritative main lane still reads its own bag');

    // A blade-cut load on the live line rides its one load envelope: the break authority publishes
    // loadRatio, the tether mirror smooths it into tensionEstimate, and the worker view carries it to
    // the ship instrument.
    const attachments = h.runtime.getSystem('combat').ensureKernel().attachments;
    assert.ok(attachments.addStoredLoad(h.state.player.tether.attachmentId, 0.5) > 0.45);
    h.step(20, { after: sync });
    view = sync();
    const estimate = view.player.tether.tensionEstimate;
    assert.ok(estimate > 0.3 && estimate < 0.75, `the envelope reaches the view (${estimate})`);
    assert.ok(estimate < LINE_ENVELOPE.warnRatio, 'a half-rated line is not near break');

    h.step(1, { before() { h.state.input.actions.massline = { cut: true }; }, after: sync });
    h.step(2, { before() { h.state.input.actions.massline = null; }, after: sync });
    view = sync();
    assert.equal(h.state.player.tether.active, false);
    assert.equal(view.lineProgression.presentationHold.targetId, null);
    assert.equal(view.lineProgression.overClass, false);
    assert.equal(readLineVisualProfile(view).overClass, false);
    assert.equal(view.lineProgression.tonnageLoggedT, 960);
    // The flight HUD's Line Ratchet winds from this same mirror: the cut line logged 960 of the
    // 2,000 t to class II, so the wheel clicks on to 11 of its 24 teeth.
    const wheel = lineRatchetRead(readClusterModel(view, view.entities.get(view.playerId), { ordnance: {} }).line);
    assert.deepEqual([wheel.label, wheel.teeth, wheel.nextLabel], ['I', Math.floor(960 / 2_000 * LINE_RATCHET.teeth), 'II']);

    // An older build's save still carries rope heat and strain factors: it loads without them.
    h.runtime.getSystem('lineProgression').deserialize({ data: { tonnageLoggedT: 15000,
      grantedClassSteps: 1, trialClassSteps: 0, winchHeat: .7, overClassSnapTensionFactor: 1.35 } });
    h.step(1); view = sync();
    assert.equal(view.lineProgression.classIndex, 3);
    assert.equal(lineRatchetRead(view.lineProgression).label, 'III', 'a loaded class seats its own wheel');
    assert.equal('winchHeat' in h.state.lineProgression, false);
    assert.equal('overClassSnapTensionFactor' in h.state.lineProgression, false);
    assert.equal(normalizeLineProgression(view.lineProgression).classIndex, 3,
      'the station appraisal can reconstruct the earned class from the bounded mirror');
    assert.equal(view.lineProgression.presentationHold.targetId, null);
  } finally { h.dispose(); }
});

test('projected verdict requires the same attachment and target lifetime; load and main-lane reads survive', () => {
  const target = { id: 2, occupantGeneration: 7, alive: true };
  const state = { mode: 'flight', run: { kind: 'adventure', phase: 'inactive' },
    player: { tether: { active: true, targetId: 2, attachmentId: 'a1', tensionEstimate: .4 } },
    entities: new Map([[2, target]]),
    lineProgression: { classIndex: 1, overClass: true,
      presentationHold: { targetId: 2, attachmentId: 'a1', occupantGeneration: 7 } } };
  let profile = readLineVisualProfile(state);
  assert.equal(profile.verdictKnown, true); assert.equal(profile.overClass, true);

  for (const change of [
    () => { state.player.tether.attachmentId = 'a2'; },
    () => { state.player.tether.targetId = 3; },
    () => { target.occupantGeneration = 8; },
    () => { state.lineProgression.presentationHold.occupantGeneration = null; },
    () => { state.entities.delete(2); },
  ]) {
    state.player.tether.targetId = 2; state.player.tether.attachmentId = 'a1';
    target.occupantGeneration = 7; state.entities.set(2, target);
    state.lineProgression.presentationHold.occupantGeneration = 7;
    change(); profile = readLineVisualProfile(state);
    assert.equal(profile.verdictKnown, false); assert.equal(profile.overClass, null);
    assert.equal(profile.ceilingT, 20);
    assert.equal(state.player.tether.tensionEstimate, .4, 'the line load stays readable during identity lag');
  }
  state.player.tether.active = false;
  profile = readLineVisualProfile(state);
  assert.equal(profile.overClass, false);
  assert.equal(profile.active, false, 'a released line carries no load');

  delete state.lineProgression.presentationHold;
  state.player.tether.active = true;
  profile = readLineVisualProfile(state);
  assert.equal(profile.verdictKnown, true); assert.equal(profile.overClass, true,
    'the main lane trusts its direct owner without a worker presentation marker');
});

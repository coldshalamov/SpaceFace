// The native release receipt follows the released body and never a recycled target id: the real
// sim cut produces the rating, the real HUD follows that same life, then falls back to the captured
// point once the body is retired or its id is recycled.
//
// The worker-bridge half of this test drove the retired ACK clockTick reply stream. Commit
// 9089292ac4c replaced it with the lean transport and pruned the stale ACK tests; the transport
// applies domains before replaying events (src/core/leanTransport.js and the durable phase order
// pinned in test/lean-transport-worker.test.mjs), so this file keeps the native receipt + HUD proof
// on the real sim instead of re-faking a wire the game no longer uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';
import { combat } from '../src/systems/combat.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineHud, masslineHudInputsUnchanged } from '../src/ui/masslineHud.js';
import { createBus } from '../src/core/eventBus.js';
import { laneSetMode, applyLaneMode } from '../src/core/simLaneCommands.js';

function element() {
  return { style: {}, textContent: '', attrs: {}, classList: { toggle() {} },
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; } };
}

test('native release receipt follows its body but not a recycled target id', async () => {
  let nativeBreakEvents;
  const h = await bootRealPath({ seed: 10,
    systems: ['actions', 'flightV3', 'aiPorts', 'physics', combat, tetherGameplay],
    hulls: [{ hullId: 'ship_wasp', isPlayer: true, pos: { x: 0, z: 0 } }] });
  let savedDocument;
  try {
    const rock = h.spawnObstacle({ pos: { x: 110, z: 0 }, radius: 14, mass: 960,
      dynamic: false, data: { typeId: 'ast_common_rock' } });
    const hud = Object.assign({}, masslineHud);
    // The HUD subscribes to bus receipts only with a document (026dfcd229,
    // fh2-engine-sim-31: a DOM-less lane stays a pure no-op); this proof
    // drives the real subscription, so stand in a document for the init.
    savedDocument = globalThis.document;
    globalThis.document = {};
    hud.init({ state: h.state, bus: h.bus, helpers: {} });
    h.state.input.aimWorld = { ...rock.pos }; h.state.input.tetherMode = 'nearest';
    h.step(1, { before() { h.state.input.actions.tetherFire = true; } });
    h.step(60, { before() { h.state.input.actions.tetherFire = false; } });
    assert.equal(h.state.player.tether.targetId, rock.id);
    // The winch lets go of a hull already on its way in, so cut while the pull is steady.
    for (let i = 0, last = 0; i < 240; i++) {
      h.step(1, { before() { h.state.input.actions.massline = {
        lineControl: true, lineLength: -1, reelIn: 1, payOut: 0, orbitDirection: 0, pump: false,
      }; } });
      const load = h.state.player.tether.load;
      if (i > 5 && load > 0 && Math.abs(load - last) < 0.02) break;
      last = load;
    }
    assert.ok(h.state.player.tether.load > 0, 'the native line is loaded before release');
    const releaseLoad = h.state.player.tether.load;
    const toasts = [], ratings = [];
    h.bus.on('toast', p => { if (p.channel === 'massline') toasts.push(p.text); });
    // The cadence winch (998551b913) rates the load at the cut tick's own
    // physics, so read the mirrored load inside the synchronous rating event.
    h.bus.on('tether:releaseRated', p => { if (p.deliberate) ratings.push({ ...p, stateLoad: h.state.player.tether.load }); });
    h.step(1, { before() { h.state.input.actions.massline = { cut: true }; } });
    h.step(2, { before() { h.state.input.actions.massline = {}; } });
    assert.deepEqual(toasts, [], 'the Line speaks one grammar, director 2026-11-23');
    assert.equal(ratings[0].load, ratings[0].stateLoad);
    assert.ok(Math.abs(ratings[0].load - releaseLoad) < 0.05,
      `the receipt rates the held line's load (${ratings[0].load} vs ${releaseLoad})`);
    assert.equal(ratings[0].targetGeneration, rock.occupantGeneration);
    assert.equal(ratings[0].tonnageU, rock.mass);
    const verdict = h.state.masslineReleaseVerdict;
    assert.ok(verdict, 'the native cut produces the HUD receipt');
    const dom = { previewEl: element(), previewMark: element(), previewSourceMark: element(), previewSvg: element() };
    const player = h.state.entities.get(h.state.playerId);
    const project = q => ({ x: q.x, y: q.z, onScreen: true });
    const paint = () => hud._renderVerdictPill(dom, h.state, player, project, verdict);
    paint();
    const originalX = verdict.atX, originalZ = verdict.atZ;
    assert.equal(dom.previewMark.style.transform, `translate3d(${Math.round(originalX)}px, ${Math.round(originalZ)}px, 0)`);
    masslineHudInputsUnchanged(h.state, player);
    rock.pos.x = 150; rock.pos.z = 40;
    assert.equal(masslineHudInputsUnchanged(h.state, player), false, 'moving the released body schedules a repaint');
    paint();
    assert.equal(dom.previewMark.style.transform, 'translate3d(150px, 40px, 0)', 'same life stays followed');
    rock.alive = false;
    assert.equal(masslineHudInputsUnchanged(h.state, player), false, 'retiring the target schedules a repaint');
    paint();
    assert.equal(dom.previewMark.style.transform, `translate3d(${Math.round(originalX)}px, ${Math.round(originalZ)}px, 0)`,
      'a retired target falls back to the captured point');
    h.state.entities.set(rock.id, { id: rock.id, occupantGeneration: rock.occupantGeneration + 1,
      alive: true, pos: { x: 600, z: 200 } });
    assert.equal(masslineHudInputsUnchanged(h.state, player), false, 'recycling schedules a repaint');
    paint();
    assert.equal(dom.previewMark.style.transform, `translate3d(${Math.round(originalX)}px, ${Math.round(originalZ)}px, 0)`,
      'a new occupant cannot inherit the release receipt');
  } finally {
    h.dispose();
    if (savedDocument === undefined) delete globalThis.document;
    else globalThis.document = savedDocument;
  }

  const b = await bootRealPath({ seed: 10,
    systems: ['actions', 'flightV3', 'aiPorts', 'physics', combat, tetherGameplay],
    hulls: [{ hullId: 'ship_wasp', isPlayer: true, pos: { x: 0, z: 0 } }] });
  try {
    const rock = b.spawnObstacle({ pos: { x: 110, z: 0 }, radius: 14, mass: 960,
      dynamic: false, data: { typeId: 'ast_common_rock' } });
    b.state.input.aimWorld = { ...rock.pos }; b.state.input.tetherMode = 'nearest';
    b.step(1, { before() { b.state.input.actions.tetherFire = true; } });
    b.step(60, { before() { b.state.input.actions.tetherFire = false; } });
    assert.equal(b.state.player.tether.targetId, rock.id);
    nativeBreakEvents = [];
    b.bus.on('tether:broken', p => nativeBreakEvents.push(['tether:broken', structuredClone(p)]));
    b.bus.on('tether:releaseRated', p => nativeBreakEvents.push(['tether:releaseRated', structuredClone(p)]));
    const attachments = b.runtime.getSystem('combat').ensureKernel().attachments;
    assert.equal(attachments.cut(b.state.player.tether.attachmentId, b.state.playerId, 'threshold').ok, true);
    b.step(1);
    const rating = nativeBreakEvents.find(([type]) => type === 'tether:releaseRated')?.[1];
    assert.equal(rating?.breakReason, 'threshold');
    assert.equal(rating.targetGeneration, rock.occupantGeneration);
    assert.equal(rating.targetX, rock.pos.x);
  } finally { b.dispose(); }
});

test('pause, mode changes and load/new lifecycle clear only the transient receipt', () => {
  const state = { mode: 'flight', simTime: 1, playerId: 1,
    player: { tether: { active: true, targetId: 7, load: .55 } }, entities: new Map() };
  const bus = createBus(), hud = Object.assign({}, masslineHud);
  // Document-gated subscription (026dfcd229): stand in a document for init.
  const savedDocument = globalThis.document;
  globalThis.document = {};
  hud.init({ state, bus, helpers: {} });
  const publish = () => bus.emit('tether:releaseRated', { targetId: 7, deliberate: true, classification: 'good' });
  publish(); laneSetMode(state, bus, 'paused'); hud._hideAll();
  assert.equal(state.masslineReleaseVerdict, null);
  laneSetMode(state, bus, 'flight');
  assert.equal(state.masslineReleaseVerdict, null, 'resume cannot repaint the retired marker');
  publish(); bus.emit('sim:pause', {}); assert.equal(state.masslineReleaseVerdict, null);
  publish(); assert.equal(state.masslineReleaseVerdict, null, 'a delayed worker receipt cannot repaint during pause');
  bus.emit('sim:resume', {}); publish(); assert.ok(state.masslineReleaseVerdict, 'fresh receipts work after resume');
  for (const [begin, end] of [['save:restoring', 'save:loaded'], ['game:new', 'game:started'],
    ['game:exitToMenu', 'save:loaded']]) {
    publish(); assert.ok(state.masslineReleaseVerdict);
    bus.emit(begin, {}); assert.equal(state.masslineReleaseVerdict, null, begin);
    publish(); assert.equal(state.masslineReleaseVerdict, null, 'old receipts stay hidden during reset');
    bus.emit(end, {}); publish(); assert.ok(state.masslineReleaseVerdict, end);
  }
  publish(); applyLaneMode(state, bus, 'menu'); assert.equal(state.masslineReleaseVerdict, null);
  assert.deepEqual(state.player.tether, { active: true, targetId: 7, load: .55 }, 'presentation never mutates the live line');
  hud.destroy();
  if (savedDocument === undefined) delete globalThis.document;
  else globalThis.document = savedDocument;
});

test('legacy missing values remain unknown while an actual zero is retained', () => {
  const state = { mode: 'flight', simTime: 1, playerId: 1, player: {}, entities: new Map() };
  const bus = createBus(), hud = Object.assign({}, masslineHud), toasts = [];
  const savedDocument = globalThis.document;
  globalThis.document = {};
  hud.init({ state, bus, helpers: {} });
  bus.on('toast', p => toasts.push(p.text));
  bus.emit('tether:releaseRated', { deliberate: true, targetId: 2, strain: .2 });
  assert.deepEqual(toasts, [], 'the Line speaks one grammar, director 2026-11-23');
  assert.equal(state.masslineReleaseVerdict.targetGeneration, null);
  assert.equal(state.masslineReleaseVerdict.atX, null);
  bus.emit('tether:releaseRated', { deliberate: true, tonnageU: 0, load: 0, receiptStrain: 0 });
  assert.deepEqual(toasts, []);
  hud.destroy();
  if (savedDocument === undefined) delete globalThis.document;
  else globalThis.document = savedDocument;
});

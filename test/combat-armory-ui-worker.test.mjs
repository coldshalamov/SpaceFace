import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createPresentationRegistry } from '../src/runtime/presentationRegistry.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { installSimCommandSink, laneCommandSink, laneRpc, laneSetMode, uninstallSimCommandSink } from '../src/core/simLaneCommands.js';
import { swarmSellPrice } from '../src/data/survivalDraft.js';
import { crucibleHullSetupFor, crucibleLaunchConfig } from '../src/ui/crucibleLaunch.js';
import { requestSandboxGame } from '../src/ui/sandbox/sandboxSetup.js';
import { crucibleRefitScreen } from '../src/ui/screens/crucibleDraft.js';
import { fakeDom, findAll, findButtons } from './helpers/fake-dom.mjs';

function armoryDom() {
  const doc = fakeDom();
  const make = doc.createElement;
  doc.createElement = tag => {
    const node = make(tag);
    node.ownerDocument = doc;
    node.dispatchEvent = event => { for (const listener of node.listeners[event.type] || []) listener(event); return true; };
    if (tag === 'select') {
      let value;
      Object.defineProperty(node, 'value', { get: () => value ?? node.children[0]?.value ?? '', set(next) { value = next; } });
    }
    Object.defineProperty(node, 'parentElement', { get: () => node.parentNode });
    let html = '';
    Object.defineProperty(node, 'innerHTML', { get: () => html, set(value) { html = value; node.children = []; } });
    node.replaceChildren = (...children) => { node.children = []; node.append(...children); };
    node.prepend = (...children) => { for (const child of children.reverse()) { child.parentNode = node; node.children.unshift(child); } };
    node.after = child => { if (node.parentNode) node.parentNode.insertBefore(child, node.parentNode.children[node.parentNode.children.indexOf(node) + 1]); };
    node.remove = () => { if (node.parentNode) node.parentNode.children = node.parentNode.children.filter(child => child !== node); };
    node.removeEventListener = (type, listener) => { node.listeners[type] = (node.listeners[type] || []).filter(fn => fn !== listener); };
    node.contains = target => findAll(node, child => child === target).length > 0;
    node.querySelectorAll = selector => findAll(node, child => child !== node && (
      selector.startsWith('.') ? child.classList.contains(selector.slice(1))
        : selector === 'button:not(:disabled)' ? child.tagName === 'button' && !child.disabled
          : child.tagName === selector));
    node.querySelector = selector => node.querySelectorAll(selector)[0] || null;
    return node;
  };
  doc.createElementNS = (_namespace, tag) => doc.createElement(tag);
  return doc;
}

// Configured CPU-only transport fixture: real mounted screen handlers, worker registry facades,
// production boot/owners and the real main-lane forwarding/read-model/replay code. The channel
// is in-process and manually drained; this is not ordinary browser acceptance.
test('mounted Bench purchase and refit settle through the paused production host', async () => {
  const stepHook = { fn: null };
  const host = createSimHost({ onStep: state => stepHook.fn?.(state) });
  let leanH = null, lastCommandSequence = 0;
  const main = createGameState(4242);
  const bus = createBus();
  let lane, deliver, pending = Promise.resolve();
  const replies = [];
  const asWorker = async fn => {
    const sink = laneCommandSink();
    uninstallSimCommandSink();
    try { return await fn(); } finally { if (sink) installSimCommandSink(sink); }
  };
  const drain = async () => {
    for (;;) { const current = pending; await current; if (current === pending) break; }
    await Promise.resolve();
    if (lane) pumpLane(lane);
    return { events: replies.splice(0).flatMap(reply => reply.events || []) };
  };
  const previousDocument = globalThis.document;
  const doc = armoryDom();
  const screens = [];
  try {
    const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));
    lane = createSimLaneRuntime({ state: main, bus, registry: {}, helpers: {},
      flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
      channelFactory: () => ({
        onMessage(fn) { deliver = fn; },
        terminate() {},
        post(message) {
          if (message.kind === 'init') pending = pending.then(async () => {
            leanH = createLeanWorkerHarness({ init: message, host: host.host }); stepHook.fn = leanH.onStep;
            const reply = await asWorker(() => host.init({ ...structuredClone(message), profile: 'production', seed: 4242, bridgeAll: true, scenarioContract }));
            deliver(structuredClone({ kind: 'ready', seq: message.seq, ...reply, leanTransport: leanH.ready }));
          });
          if (message.kind === 'clockCommand') pending = pending.then(async () => {
            const reply = await asWorker(() => host.tick({ ...structuredClone(message), kind: 'tick' }));
            replies.push(reply);
            // The lean worker answers a clock command with ring records plus one durable message.
            lastCommandSequence = Number.isSafeInteger(message.commandSequence) ? message.commandSequence : 0;
            reply.commandSequence = lastCommandSequence;
            leanH.publish(reply, { deliver: m => deliver(structuredClone(m)) });
            pumpLane(lane);
          });
        },
      }),
    });
    await lane.readyPromise;
    let opts;
    const launchBus = createBus();
    launchBus.on('game:new', payload => { opts = structuredClone(payload); });
    requestSandboxGame(launchBus, crucibleLaunchConfig(
      crucibleHullSetupFor({ hullId: 'ship_hornet', ruleset: 'swarm', seed: 4242 }).value, 'swarm'));
    laneSetMode(main, bus, 'loading');
    await laneRpc('newGameBoot', { opts });
    laneSetMode(main, bus, 'paused');
    await drain();
    // Start with the ordinary armed launch. Move this worker fixture to a cleared boss
    // round, preserving the real ship, entity, wallet and paused transport.
    await asWorker(() => {
      const { state, bus, registry } = host.host;
      const yard = registry.get('ships');
      for (const nextPhase of ['arena_intro', 'wave_intro', 'active', 'cleanup', 'refit']) {
        if (state.run.phase === nextPhase) continue;
        if (nextPhase === 'cleanup') state.run.wave = 10;
        bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase, reason: 'test', tick: state.tick });
      }
      assert.equal(state.run.phase, 'refit');
      for (const row of registry.get('survivalDraft').refitRows().filter(r => r.slotType === 'weapon' && !r.defId)) {
        yard.fitModule({ slotIndex: row.slotIndex, defId: 'wpn_autocannon_s', swarmGrant: true });
      }
      bus.emit('run:awardRequested', { credits: 600, reason: 'boss' });
    });
    await asWorker(() => host.tick({ tick: host.host.state.tick, steps: 0, commands: [], generation: 0 })).then(reply => {
      reply.commandSequence = lastCommandSequence; leanH.publish(reply, { deliver: m => deliver(structuredClone(m)) });
    });
    await drain();
    const nativePlayer = host.host.state.entities.get(host.host.state.playerId);
    assert.ok(nativePlayer.data.weapons.length);
    globalThis.document = doc;
    const registry = createPresentationRegistry({ state: main, bus, helpers: {}, simLane: 'worker' });
    const top = 'crucibleRefit';
    const ctx = { state: main, bus, registry, helpers: {}, screenManager: { top: () => top } };
    const mount = definition => {
      const screen = Object.create(definition);
      screens.push(screen);
      const root = doc.createElement('section');
      screen.mount(root, ctx);
      screen.onShow(ctx);
      screen.refresh(ctx);
      return { screen, root };
    };
    const facade = registry.get('survivalDraft');
    const native = host.host.registry.get('survivalDraft');
    const mainPlayer = main.entities.get(main.playerId);
    const refit = mount(crucibleRefitScreen);
    refit.screen._stay?.click();
    const control = id => findButtons(refit.root).find(node => node.dataset.control === id);
    const select = (id, wanted) => {
      const key = id === 'part' ? 'part:' + refit.screen._mountIndex : id;
      if (id === 'part' && control(id).textContent.includes(facade.refitRows()[refit.screen._mountIndex].spares.find(s => s.instanceId === wanted)?.name)) return;
      for (let i = 0; i < 50 && refit.screen._selection[key] !== wanted; i++) control(id)._step(1);
      assert.equal(refit.screen._selection[key], wanted);
    };
    const store = facade.currentOffers().find(o => o.service === 'callin' && o.available);
    const credits = main.run.credits;
    const tickBeforeFit = host.host.state.tick;
    select('stores', store.id);
    control('stores').click();
    assert.ok(refit.screen._pendingRefit);
    const reply = await drain();
    assert.ok(reply.events.some(event => event.t === 'run:shopPurchased' && event.p?.offerId === store.id));
    assert.equal(refit.screen._pendingRefit, null);
    assert.equal(host.host.state.tick, tickBeforeFit);
    assert.equal(main.run.credits, credits - store.price);
    assert.equal(host.host.state.run.credits, main.run.credits);
    assert.equal(facade.preparationReceipt()?.outcome, 'accepted');
    assert.equal(facade.preparationReceipt()?.offerId, store.id);
    assert.deepEqual(facade.refitRows(), native.refitRows());
    const creditsAfterInstall = main.run.credits;
    const buy = facade.refitRows().find(r => r.slotType === 'weapon' && r.defId);
    select('mount', buy.slotIndex);
    const strip = control('part');
    assert.match(strip.textContent, /Strip/);
    const pausedTick = host.host.state.tick;
    strip.click();
    assert.equal(refit.screen._rows.getAttribute('aria-busy'), 'true');
    assert.match(refit.screen._note.textContent, /Moving.*spares/);
    assert.equal(control('part').getAttribute('aria-disabled'), 'true');
    bus.emit('run:refitChanged', { requestId: 'an-unrelated-action', action: 'strip', ok: true });
    assert.ok(refit.screen._pendingRefit, 'an unrelated receipt cannot rearm the stale controls');
    strip.click();
    const stripped = await drain();
    assert.ok(stripped.events.some(event => event.t === 'run:refitChanged' && event.p?.ok));
    assert.equal(stripped.events.filter(event => event.t === 'run:refitChanged').length, 1,
      'a second press while the worker is pending cannot turn a successful strip into a refusal');
    assert.equal(native.refitRows().find(row => row.slotIndex === buy.slotIndex).defId, null);
    assert.deepEqual(facade.refitRows(), native.refitRows());
    assert.ok(!mainPlayer.data.weapons.some(weapon => weapon.slotIndex === buy.slotIndex));
    assert.equal(refit.screen._rows.getAttribute('aria-busy'), 'false');
    assert.match(refit.screen._note.textContent, /Moved .+ to spares\./);
    assert.equal(refit.screen._note.textContent, native.lastNotice());

    const strippedRow = facade.refitRows().find(row => row.slotIndex === buy.slotIndex);
    const spare = strippedRow.spares.find(part => part.defId === buy.defId);
    assert.ok(spare, 'the paid fitting retains its owned spare instance');
    select('part', spare.instanceId);
    const fit = control('part');
    assert.match(fit.textContent, /Fit/);
    assert.ok(fit.textContent.includes(spare.name));
    fit.click(); fit.click();
    const fitted = await drain();
    assert.equal(fitted.events.filter(event => event.t === 'run:refitChanged').length, 1);
    assert.equal(fitted.events.find(event => event.t === 'run:refitChanged').p.ok, true);
    assert.equal(native.refitRows().find(row => row.slotIndex === buy.slotIndex).defId, buy.defId);
    assert.deepEqual(facade.refitRows(), native.refitRows());
    assert.match(refit.screen._note.textContent, /Fitted .+ to hardpoint/);
    assert.equal(refit.screen._pendingRefit, null);
    assert.equal(host.host.state.run.credits, creditsAfterInstall, 'moving an earned fitting never buys it again');

    // Configured stale-view fixture: another owner action consumes the selected spare after
    // it was displayed. The real Fit button must report the refusal and become usable again.
    assert.strictEqual(main.entities.get(main.playerId), mainPlayer);
    assert.equal(mainPlayer.data.weapons.find(w => w.slotIndex === buy.slotIndex)?.defId, buy.defId);
    control('part').click();
    await drain();
    const staleSpare = facade.refitRows().find(r => r.slotIndex === buy.slotIndex).spares.find(part => part.defId === buy.defId);
    select('part', staleSpare.instanceId);
    await asWorker(() => host.host.registry.get('ships').takeInventoryModuleInstance(staleSpare.instanceId));
    const staleFit = control('part');
    staleFit.click(); staleFit.click();
    const refused = await drain();
    const refusal = refused.events.filter(event => event.t === 'run:refitChanged');
    assert.equal(refusal.length, 1);
    assert.equal(refusal[0].p.ok, false);
    assert.equal(refit.screen._pendingRefit, null, 'a denied transaction releases the controls too');
    assert.equal(refit.screen._note.textContent, refusal[0].p.reason);
    assert.equal(refit.screen._rows.getAttribute('aria-busy'), 'false');

    // The bench draws one Sell key for the selected slot. Select a fitted purchase (a worker-owned part
    // with a sale price) by its real row control, then press the real Sell key.
    const fittedSlot = facade.refitRows().find(row => row.defId && swarmSellPrice(row.defId) > 0);
    assert.ok(fittedSlot, 'an installed purchase still offers a legal next action');
    select('mount', fittedSlot.slotIndex);
    const sale = control('sell');
    const lateStrip = control('part');
    assert.ok(sale, 'the remaining real inventory still offers a legal next action');
    const beforeSale = host.host.state.run.credits;
    sale.click(); sale.click();
    // Covering/reopening the modal before the worker returns cannot bypass the pending action.
    refit.screen.onHide(); refit.screen.onShow(ctx);
    assert.ok(refit.screen._pendingRefit);
    const sold = await drain();
    const saleReceipts = sold.events.filter(event => event.t === 'run:refitChanged');
    assert.equal(saleReceipts.length, 1);
    assert.equal(saleReceipts[0].p.action, 'sell');
    assert.equal(saleReceipts[0].p.ok, true);
    assert.equal(host.host.state.run.credits, beforeSale + saleReceipts[0].p.credits);
    assert.equal(main.run.credits, host.host.state.run.credits);
    assert.equal(refit.screen._pendingRefit, null);
    assert.match(refit.screen._note.textContent, /Sold .+ for \d+ Scrap\./);
    assert.equal(host.host.state.tick, pausedTick, 'all interactions complete without advancing combat');

    // A delayed old-DOM press after public Launch still traverses the real UI/main-lane
    // queue. One authoritative flight tick moves the owner out of the refit phases.
    const launchGeneration = native.preparationGeneration();
    refit.screen._done.click();
    refit.screen.onHide();
    await drain();
    laneSetMode(main, bus, 'flight');
    await drain();
    const advanced = await asWorker(() => {
      // The worker has no DOM. Hide the fixture's main document only during this synchronous
      // authoritative step, restoring it before main-lane refresh microtasks can execute.
      delete globalThis.document;
      try { return host.tick({ tick: host.host.state.tick + 1, steps: 1, commands: [] }); }
      finally { globalThis.document = doc; }
    });
    advanced.commandSequence = lastCommandSequence;
    leanH.publish(advanced, { deliver: m => deliver(structuredClone(m)) });
    pumpLane(lane);
    await drain();
    assert.equal(host.host.state.run.phase, 'wave_intro');
    assert.equal(native.preparationGeneration(), launchGeneration, 'Launch does not open a new draft generation');
    const loadoutBeforeLatePress = structuredClone(host.host.state.player.ownedShips);
    const inventoryBeforeLatePress = structuredClone(host.host.state.player.moduleInventory);
    lateStrip.click();
    const lateRequest = refit.screen._pendingRefit?.requestId;
    assert.ok(lateRequest, 'the old DOM handler queued a correlated transaction');
    const late = await drain();
    assert.equal(native.preparationGeneration(), launchGeneration);
    assert.equal(refit.screen._pendingRefit, null,
      'a phase-stale correlated request must settle without waiting for another generation');
    const lateReceipt = late.events.filter(event => event.t === 'run:refitChanged' && event.p?.requestId === lateRequest);
    assert.equal(lateReceipt.length, 1);
    assert.equal(lateReceipt[0].p.ok, false);
    assert.match(lateReceipt[0].p.reason, /refit.*closed/i);
    assert.deepEqual(host.host.state.player.ownedShips, loadoutBeforeLatePress);
    assert.deepEqual(host.host.state.player.moduleInventory, inventoryBeforeLatePress);
  } finally {
    for (const screen of screens) screen.dispose?.();
    lane?.close();
    host.shutdown();
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { computeForwardSet, rows, workerSubscriptions, excludedEmitters, unlistedDynamicSites,
  staleDynamicSites, scanPagePayloads } from '../scripts/lib/eventSurfaceCensus.mjs';
import { scanEventPayloads } from '../scripts/lib/eventSurfaceScan.mjs';
import { MAIN_TO_SIM_BUS_EVENTS, KNOWN_UNFORWARDED_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';

// The page and the simulation worker share no memory. A page action works only when its event is
// on the allow-list, and its answer only when it comes back as an event. Every shared-bus test
// passes either way, so this file is the guard.
const byType = new Map(rows.map(row => [row.type, row]));
// Boot listeners, plus static `bus.on` calls in worker files that only register later.
const simListeners = type => {
  const files = byType.get(type)?.staticSimSubscribers ?? [];
  if (files.length) return files.join(', ');
  return workerSubscriptions?.has(type) ? `handlers ${workerSubscriptions.get(type).join(', ')}` : '';
};

test('page events with live worker listeners cross the lane except for reviewed receipts', t => {
  assert.ok(workerSubscriptions?.size, 'The production worker must initialize. Source fallback cannot prove coverage.');
  const { censusTypes, legacy, dynamic, all, knownUnforwarded } = computeForwardSet();
  // Join the emitter scan directly to the booted bus, independently of needsForward.
  const heard = rows.filter(r => r.mainEmitters.length && simListeners(r.type));
  const missing = [];
  const unreviewed = [];
  const echoes = [];
  for (const { type, mainEmitters, mainSites, simEmitters } of heard) {
    const where = `'${type}' emitted at ${mainSites.join(', ') || mainEmitters.join(', ')}, heard in the worker by ${simListeners(type)}`;
    const reviewed = excludedEmitters.get(type);
    if (reviewed) {
      for (const file of mainEmitters) if (!reviewed.includes(file)) unreviewed.push(`${where}: ${file}`);
      if (simEmitters.length && MAIN_TO_SIM_BUS_EVENTS.has(type)) echoes.push(where);
    } else if (!MAIN_TO_SIM_BUS_EVENTS.has(type) || KNOWN_UNFORWARDED_BUS_EVENTS.has(type)) {
      missing.push(where);
    }
  }
  t.diagnostic(`Page events heard by the worker (${heard.length}): ${heard.map(r => r.type).join(', ')}`);
  assert.deepEqual(missing, [], 'The lane drops these. Run node scripts/lib/eventSurfaceCensus.mjs --forward-set; '
    + 'if a listener only registers after boot, add the type to DYNAMIC_FORWARD first.');
  assert.deepEqual(unreviewed, [], 'These types are excluded from the lane. If the emit is a player action, delete '
    + 'the FORWARD_EXCLUDE row and regenerate; if it is page paint, add the file to that row.');
  assert.deepEqual(echoes, [], 'Worker receipts must not be forwarded back');
  assert.deepEqual(MAIN_TO_SIM_BUS_EVENTS, all, 'Forward exactly the current worker intent set');
  assert.deepEqual(KNOWN_UNFORWARDED_BUS_EVENTS, knownUnforwarded, 'Keep reviewed local events out of the bridge');

  // These reach bus.on through local wrappers. A hand-added exception would
  // mask a regression in either emitter detection or subscription discovery.
  for (const type of ['warrant:acceptPayment', 'ui:transferParkedCargo']) {
    assert.ok(censusTypes.has(type), `${type} must be discovered on both sides`);
    assert.ok(!legacy.has(type) && !dynamic.has(type), `${type} needs no manual forwarding entry`);
  }
  for (const type of ['uniqueWreck:rumorHeard', 'voice:say', 'ui:prepareBombRack']) {
    assert.ok(MAIN_TO_SIM_BUS_EVENTS.has(type), `${type} is a page action the simulation owns`);
  }
});

test('every page emit with a computed name says which events it can raise', () => {
  assert.deepEqual(unlistedDynamicSites, [], 'Add each to DYNAMIC_SITES in scripts/lib/eventSurfaceCensus.mjs '
    + 'with every type it can raise, then regenerate the forward set.');
  assert.deepEqual(staleDynamicSites, [], 'Remove these DYNAMIC_SITES rows: no emit matches them any more.');
});

test('no page emit waits for a reply on its payload, or sends a function', () => {
  const pageWrites = (type, name) => (byType.get(type)?.mainSubscribers ?? [])
    .some(file => new RegExp(`\\.${name}\\s*=(?!=)`).test(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')));
  const broken = [];
  for (const { file, line, types, replies, functions } of scanPagePayloads()) {
    for (const type of types) {
      const listeners = simListeners(type);
      if (!listeners) continue;
      const lost = replies.filter(name => !pageWrites(type, name));
      if (lost.length) {
        broken.push(`${file}:${line} emits '${type}' and reads .${lost.join(', .')} back; ${listeners} runs in the `
          + 'worker and writes on a copy. Fix: send a requestId and have it emit the answer as an event '
          + '(see bombs:preparationQuoted).');
      }
      if (functions.length && MAIN_TO_SIM_BUS_EVENTS.has(type)) {
        broken.push(`${file}:${line} emits '${type}' with function .${functions.join(', .')}; the lane rejects the `
          + `whole emit and ${listeners} never hears it. Fix: send plain data.`);
      }
    }
  }
  assert.deepEqual(broken, []);
});

test('the payload scan catches the shapes that shipped broken and passes the event reply', () => {
  const found = body => scanEventPayloads(`export function screen(ctx, bus, on, payload, quote) {${body}}`)
    .flatMap(hit => [...hit.replies, ...hit.functions]);
  // The bomb-rack Prepare key: a quote and a result written back by a worker system.
  assert.deepEqual(found(`const req = on && ctx.bus ? { options: {}, quote: null } : null;
    if (req) ctx.bus.emit('ui:previewBombRackPreparation', req);
    return req && req.quote;`), ['quote']);
  assert.deepEqual(found(`const settle = { quote };
    ctx.bus.emit('ui:prepareBombRack', settle);
    return settle.result === true;`), ['result']);
  assert.deepEqual(found(`bus.emit('a:b', payload); return payload.result;`), ['result']);
  assert.deepEqual(found(`const out = []; bus.emit('a:b', { out }); return out.length;`), ['out']);
  assert.deepEqual(found(`bus.emit('a:b', { done: () => 1 });`), ['done']);
  // What replaces them, and reading back what the page itself put there.
  assert.deepEqual(found(`const requestId = 'rack:1';
    ctx.bus.on('bombs:preparationSettled', (answer) => answer.requestId === requestId && answer.ok);
    ctx.bus.emit('ui:prepareBombRack', { requestId });`), []);
  assert.deepEqual(found(`const course = { label: 'Home' }; bus.emit('ui:setCourse', course); return course.label;`), []);
});

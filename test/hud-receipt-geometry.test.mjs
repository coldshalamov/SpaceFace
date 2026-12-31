import { publishSeat, takeSeat } from '../src/ui/hudSeat.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { parse } from '@babel/parser';
import { captionRank, flightMessageSeats, leaveFlightSeat, takeFlightSeat } from '../src/ui/flightMessageSeats.js';
import { createHudGeometry } from '../src/ui/hudGeometry.js';
import { invalidateAvoidRects, setHudGeometry } from '../src/ui/hudAvoidRects.js';

// Runs the HUD's own seating and invalidation functions against small stand-in elements. The seat
// table itself is checked in flight-message-seats.test.mjs.
const source = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
const seatNames = new Set(['centreCardUp', 'seatCaption', 'syncFlightSeats', 'seatCaptionSpeaker', 'registerExternalFlightCaption',
  'refreshExternalFlightCaption', 'releaseExternalFlightCaption']);
const seatOwners = new Map();
const extraNames = new Set(['plateBox', 'objectiveEdgeObstacles', 'staleKeptQueries',
  'invalidateObjectiveEdgeBoxes', 'invalidateTransientOverlayGeometry', 'invalidateAndPlaceHudOverlays']);
const extraOwners = new Map();
const measurementNames = new Set(['applyMeasuredHudGeometry', 'markReceiptPlacementStale', 'invalidateReceiptLane']);
const measurementOwners = [];
let overlayResizeOwner;
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && measurementNames.has(node.id?.name)) {
    measurementOwners.push(source.slice(node.start, node.end));
    return;
  }
  if (node.type === 'AssignmentExpression' && node.left?.name === 'overlayLayoutObserver'
    && node.right?.type === 'NewExpression' && node.right.callee?.name === 'ResizeObserver') {
    const callback = node.right.arguments[0];
    overlayResizeOwner = source.slice(callback.start, callback.end);
  }
  if (node.type === 'FunctionDeclaration' && extraNames.has(node.id?.name)) {
    extraOwners.set(node.id.name, source.slice(node.start, node.end));
    return;
  }
  if (node.type === 'FunctionDeclaration' && seatNames.has(node.id?.name)) {
    seatOwners.set(node.id.name, source.slice(node.start, node.end));
    return;
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parse(source, { sourceType: 'module' }));

test('the words keep their seats: a new line writes nothing, and one caption speaks at a time', () => {
  let writes = 0;
  const lane = (classes = []) => {
    const props = new Map();
    return { props, hidden: false, isConnected: true, dataset: {}, classList: { contains: (c) => classes.includes(c) },
      style: {
        setProperty(k, v) { if (props.get(k) !== v) { props.set(k, v); writes++; } },
        removeProperty(k) { props.delete(k); },
        get visibility() { return props.get('visibility') || ''; },
      } };
  };
  const alerts = lane(), toasts = lane(), caption = lane(['sf-caption', 'show']);
  const law = lane(); law.dataset.flightCritical = 'true';
  const wall = lane(['sf-airlock']);
  const prompt = [];
  const context = {
    flightMessageSeats, takeFlightSeat, leaveFlightSeat, captionRank, flightHudSize: () => 1,
    state: { run: null, settings: {} }, alertsEl: alerts, toastsLaneEl: toasts, caption,
    externalFlightCaptions: new Set(), flightSeats: null, flightSeatKey: '', seatViewportW: 1280, seatViewportH: 720,
    getStage: () => ({ visible: (slot) => slot === 'prompt' ? prompt : [] }),
    document: { documentElement: { dataset: {} }, body: { classList: { contains: () => false } }, getElementById: () => null },
    phoneInHand: () => false, invalidateReceiptLane() {},
  };
  const api = runInNewContext([...seatOwners.values()].join('\n')
    + '; ({ syncFlightSeats, seatCaptionSpeaker, registerExternalFlightCaption, releaseExternalFlightCaption })', context);
  assert.equal(api.syncFlightSeats(), true);
  const seatOfAlerts = JSON.stringify([...alerts.props]);
  writes = 0;
  assert.equal(api.syncFlightSeats(), false, 'nothing changed: nothing is written');
  assert.equal(writes, 0);
  api.registerExternalFlightCaption(wall);
  assert.equal(caption.props.has('visibility'), false, 'a spoken line outranks writing on a wall');
  assert.equal(wall.props.get('visibility'), 'hidden');
  api.registerExternalFlightCaption(law);
  assert.equal(law.props.has('visibility'), false, 'the law speaks over both');
  assert.equal(caption.props.get('visibility'), 'hidden');
  assert.equal(law.props.get('bottom'), caption.props.get('bottom'), 'they share one seat');
  api.releaseExternalFlightCaption(law);
  assert.equal(law.props.size, 0, 'a released line takes no inline seat with it');
  assert.equal(caption.props.has('visibility'), false, 'the waiting line comes back');
  assert.equal(JSON.stringify([...alerts.props]), seatOfAlerts, 'warnings never moved');
  prompt.push({});
  assert.equal(api.syncFlightSeats(), true, 'a decision card opening is a change of table');
});

test('the live HUD consumes each measured change once, including caption reflow, resize and teardown', async () => {
  const queued = [];
  let observe, placements = 0, queries = 0;
  const plate = height => ({
    height, reads: 0, isConnected: true, scrollHeight: height,
    getBoundingClientRect() {
      this.reads++;
      return { top: 0, left: 0, width: 200, height: this.height, right: 200, bottom: this.height };
    },
  });
  const strip = plate(20), caption = plate(40);
  const doc = { querySelectorAll() { queries++; return [strip]; } };
  const context = {
    document: doc, invalidateAvoidRects, objectiveEdgeBoxes: { stale: false },
    keptQueryScopes: new Map(), receiptGeometryRects: null,
    publishClusterReserve() {}, publishLeftReserve() {}, reseatGoalMarkerForLayout() { placements++; },
  };
  const api = runInNewContext([...measurementOwners, extraOwners.get('invalidateObjectiveEdgeBoxes'),
    extraOwners.get('staleKeptQueries'), extraOwners.get('invalidateAndPlaceHudOverlays')].join('\n') +
    '; ({ applyMeasuredHudGeometry, invalidateAndPlaceHudOverlays, invalidateReceiptLane })', context);
  const geometry = context.geometry = createHudGeometry({
    doc, onChange: api.applyMeasuredHudGeometry, defer: fn => queued.push(fn),
    makeObserver(cb) { observe = cb; return { observe() {}, unobserve() {}, disconnect() {} }; },
  });
  setHudGeometry(doc, geometry);
  geometry.trackSelectors('.strip');
  geometry.rect(caption);
  observe([{ target: strip }, { target: caption }]);
  await Promise.resolve();
  assert.equal(placements, 1);
  assert.equal(queued.length, 0, 'measuring a plate does not request another survey');
  assert.equal(context.receiptLanePlacementDirty, true);
  assert.equal(context.objectiveEdgeBoxes.stale, true);

  // Text can wrap under the same max-height without triggering a size notification.
  caption.scrollHeight = 104;
  api.invalidateReceiptLane(false, { captionNode: caption });
  api.invalidateReceiptLane(false, { captionNode: caption });
  assert.equal(queued.length, 1);
  queued.shift()();
  await Promise.resolve();
  assert.equal(geometry.scrollHeight(caption), 104);
  assert.equal(placements, 2);
  assert.equal(queued.length, 0);
  assert.equal(strip.reads, 1, 'caption reflow leaves unrelated plates alone');
  assert.equal(queries, 1);

  strip.height = 68;
  api.invalidateAndPlaceHudOverlays();
  assert.equal(queued.length, 1, 'a real layout change requests a full pass');
  queued.shift()();
  await Promise.resolve();
  assert.equal(geometry.rect(strip).height, 68);
  assert.equal(queries, 2);
  assert.equal(placements, 3);
  assert.equal(queued.length, 0);
  strip.height = 80;
  observe([{ target: strip }]);
  setHudGeometry(doc, null);
  geometry.destroy();
  await Promise.resolve();
  assert.equal(placements, 3, 'a detached HUD cannot publish a pending placement');
});

test('transient invalidation preserves structural boxes; resize batches objective reads before one changed CSS write', () => {
  const events = [];
  const structural = (name, left) => ({ isConnected: true, getBoundingClientRect() {
    events.push(`read:${name}`);
    return { left, top: 400, right: left + 100, bottom: 700, width: 100, height: 300 };
  } });
  const left = structural('left', 12), right = structural('right', 880), rail = structural('rail', 20);
  takeSeat('--sf-rightdock-left', { style: { setProperty: key => events.push(`write:${key}`) } });
  const context = {
    publishSeat, geometry: { refresh() {}, rect: (el) => el.getBoundingClientRect(), style: () => null },
    objectiveEdgeBoxes: { stale: true }, leftContext: left, rightDock: right, helmMode: structural('helm', 456),
    utilityRow: null, elOverview: null, minimap: null,
    orreryCluster: { host: { querySelector: () => rail } }, root: { querySelector: () => rail },
    readReceiptRect: el => el.getBoundingClientRect(),
    document: {},
    flightTextObstaclesStale: false,
    receiptLanePlacementDirty: false,
    invalidateReceiptLane() { context.receiptLanePlacementDirty = true; },
    invalidateAvoidRects() {},
    // HUD-FRAME-BREADTH: the invalidation owners also mark the kept element lists stale.
    keptQueryScopes: new Map(),
  };
  const api = runInNewContext([...extraOwners].filter(([name]) =>
    ['plateBox', 'objectiveEdgeObstacles', 'invalidateObjectiveEdgeBoxes',
      'staleKeptQueries',
      'invalidateTransientOverlayGeometry', 'invalidateAndPlaceHudOverlays'].includes(name))
    .map(([, code]) => code).join('\n') +
    '; ({ objectiveEdgeObstacles, invalidateTransientOverlayGeometry, invalidateAndPlaceHudOverlays })', context);
  api.objectiveEdgeObstacles();
  assert.deepEqual(events, ['read:left', 'read:right', 'read:rail', 'read:helm', 'write:--sf-rightdock-left']);
  events.length = 0;
  for (let i = 0; i < 20; i++) {
    api.invalidateTransientOverlayGeometry();
    api.objectiveEdgeObstacles();
  }
  assert.deepEqual(events, [], 'moving callouts do not remeasure settled structural boxes');
  for (const key of ['flightTextObstaclesStale', 'receiptLanePlacementDirty']) assert.equal(context[key], true, `${key} still invalidates`);
  assert.equal(context.objectiveEdgeBoxes.helm.left, 456);
  context.helmMode.hidden = true;
  api.invalidateAndPlaceHudOverlays();
  api.objectiveEdgeObstacles();
  assert.equal(context.objectiveEdgeBoxes.helm, null, 'released controls leave room for the arrow');
  assert.deepEqual(events, ['read:left', 'read:right', 'read:rail', 'read:helm'], 'resize remeasures, unchanged CSS is not rewritten');
  events.length = 0;
  const notice = {};
  const resize = runInNewContext(`(${overlayResizeOwner})`, {
    observedDecisionDeck: null,
    externalFlightCaptions: new Set([notice]),
    invalidateTransientOverlayGeometry: api.invalidateTransientOverlayGeometry,
    invalidateAndPlaceHudOverlays: api.invalidateAndPlaceHudOverlays,
  });
  resize([{ target: notice }]);
  api.objectiveEdgeObstacles();
  assert.deepEqual(events, [], 'caption-only ResizeObserver delivery keeps the structural cache');
  resize([{ target: notice }, { target: left }]);
  api.objectiveEdgeObstacles();
  assert.deepEqual(events, ['read:left', 'read:right', 'read:rail', 'read:helm'], 'mixed delivery still remeasures real HUD resize');
});

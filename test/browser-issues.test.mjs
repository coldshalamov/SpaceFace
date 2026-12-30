import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import {
  collectPageIssues,
  isExpectedNavigationTextureAbort,
  isNavigationCancelledRequest,
  summarizeIssues,
} from '../scripts/lib/browser-issues.mjs';

class FakePage extends EventEmitter {}

test('flight warning summaries keep nested state while bounding the number and size of messages', () => {
  const gpu = '[render] authored GPU residency owner became inactive ';
  const sim = '[simLane] freeze episode opened ';
  const details = JSON.stringify({ context: 'x'.repeat(550), admissionAborted: true });
  const summaries = summarizeIssues([gpu + details, sim + details, details, ...Array(9).fill(gpu + 'x'.repeat(3000))]
    .map(text => ({ type: 'warning', text })));
  assert.equal(summaries.length, 8);
  assert.equal(summaries[0].text, gpu + details);
  assert.equal(summaries[1].text, sim + details);
  assert.match(summaries[2].text, /^.{420}\.\.\. \[truncated /);
  assert.match(summaries[3].text, /^.{1024}\.\.\. \[truncated /);
});

const failedRequest = (url, errorText, method = 'GET') => ({
  url: () => url,
  method: () => method,
  failure: () => ({ errorText }),
});

const consoleMessage = (type, text) => ({
  type: () => type,
  text: () => text,
});

test('only requests tagged at expected-navigation start or during its live call may become cancellations', () => {
  const page = new FakePage();
  const tracker = collectPageIssues(page);

  page.emit('requestfailed', failedRequest('http://game.test/before.js', 'net::ERR_ABORTED'));
  const cancelled = failedRequest('http://game.test/cancelled.js', 'net::ERR_ABORTED');
  page.emit('request', cancelled);
  const token = tracker.beginExpectedNavigation('cold-continue');
  const startedDuringNavigation = failedRequest('http://game.test/new-page.js', 'net::ERR_ABORTED');
  page.emit('request', startedDuringNavigation);
  page.emit('requestfailed', failedRequest('http://game.test/broken.js', 'net::ERR_FAILED'));
  page.emit('console', consoleMessage('error', 'live console error'));
  page.emit('response', { status: () => 503, url: () => 'http://game.test/unavailable.js' });
  page.emit('pageerror', new Error('live page error'));
  assert.equal(tracker.endExpectedNavigation(token), true);
  page.emit('requestfailed', cancelled);
  page.emit('requestfailed', startedDuringNavigation);
  page.emit('requestfailed', failedRequest('http://game.test/after.js', 'net::ERR_ABORTED'));

  assert.equal(tracker.ignoredIssues.length, 2);
  assert.deepEqual(tracker.ignoredIssues[0].expectedNavigation, ['cold-continue']);
  assert.match(tracker.ignoredIssues[0].text, /cancelled\.js: net::ERR_ABORTED/);
  assert.deepEqual(tracker.ignoredIssues[1].expectedNavigation, ['cold-continue']);
  assert.match(tracker.ignoredIssues[1].text, /new-page\.js: net::ERR_ABORTED/);
  assert.deepEqual(
    tracker.errorIssues().map((issue) => issue.text),
    [
      'Request failed http://game.test/before.js: net::ERR_ABORTED',
      'Request failed http://game.test/broken.js: net::ERR_FAILED',
      'live console error',
      'HTTP 503 http://game.test/unavailable.js',
      'live page error',
      'Request failed http://game.test/after.js: net::ERR_ABORTED',
    ],
  );
});

test('completed requests lose expected-navigation attribution', () => {
  const page = new FakePage();
  const tracker = collectPageIssues(page);
  const completed = failedRequest('http://game.test/completed.js', 'net::ERR_ABORTED');

  page.emit('request', completed);
  const token = tracker.beginExpectedNavigation('cold-continue');
  page.emit('requestfinished', completed);
  tracker.endExpectedNavigation(token);
  page.emit('requestfailed', completed);

  assert.equal(tracker.ignoredIssues.length, 0);
  assert.deepEqual(tracker.errorIssues().map((issue) => issue.text), [
    'Request failed http://game.test/completed.js: net::ERR_ABORTED',
  ]);
});

test('navigation-cancellation classification is exact', () => {
  assert.equal(isNavigationCancelledRequest({ errorText: 'net::ERR_ABORTED' }), true);
  assert.equal(isNavigationCancelledRequest({ errorText: 'NET::err_aborted' }), true);
  assert.equal(isNavigationCancelledRequest({ errorText: 'net::ERR_FAILED' }), false);
  assert.equal(isNavigationCancelledRequest(null), false);
});

test('an optional save-store deadline is ignored only on an explicitly store-less server', () => {
  const page = new FakePage();
  const absent = collectPageIssues(page, { playerStoreMounted: false });
  const mounted = collectPageIssues(page, { playerStoreMounted: true });
  const unknown = collectPageIssues(page);
  page.emit('requestfailed', failedRequest('http://game.test/__spaceface_player_store', 'net::ERR_ABORTED'));
  assert.equal(absent.issues.length, 0);
  assert.equal(absent.ignoredIssues[0].absentPlayerStore, true);
  // Callers that excuse only the boot GET probe read the recorded method.
  assert.equal(absent.ignoredIssues[0].method, 'GET');
  page.emit('requestfailed', failedRequest('http://game.test/__spaceface_player_store', 'net::ERR_ABORTED', 'PUT'));
  assert.equal(absent.ignoredIssues[1].method, 'PUT');
  assert.equal(mounted.issues.length, 2);
  assert.equal(unknown.issues.length, 2);
  page.emit('requestfailed', failedRequest('http://game.test/__spaceface_player_store', 'net::ERR_FAILED'));
  page.emit('requestfailed', failedRequest('http://game.test/asset.glb', 'net::ERR_ABORTED'));
  assert.equal(absent.issues.length, 2, 'asset failures and real transport faults remain visible');
});

test('the hull the title fetched for the other door may be dropped, but no other model may', () => {
  const page = new FakePage();
  const tracker = collectPageIssues(page);
  const model = 'http://game.test/assets/ships/release/render-packages/hornet-production-v1/render.glb';
  page.emit('requestfailed', failedRequest(model, 'net::ERR_ABORTED'));
  assert.equal(tracker.ignoredIssues[0].cancelledTitleHull, true);
  assert.equal(tracker.errorIssues().length, 0);
  page.emit('requestfailed', failedRequest(model, 'net::ERR_CONNECTION_REFUSED'));
  page.emit('requestfailed', failedRequest(model.replace('hornet-production-v1', 'mule'), 'net::ERR_ABORTED'));
  page.emit('response', { status: () => 404, url: () => model });
  assert.equal(tracker.errorIssues().length, 3);
});

test('failed store writes retain timing and byte counts without hiding failures or payload contents', () => {
  const page = new FakePage();
  const tracker = collectPageIssues(page, { playerStoreMounted: true });
  const start = Date.now() - 150_000;
  const payload = Buffer.from('private-save-payload');
  page.emit('requestfailed', {
    ...failedRequest('http://game.test/__spaceface_player_store', 'net::ERR_ABORTED', 'PUT'),
    timing: () => ({ startTime: start }),
    postDataBuffer: () => payload,
    frame: () => ({ url: () => 'http://game.test/?private=not-retained#fragment' }),
  });
  assert.equal(tracker.errorIssues().length, 1, 'PUT abort remains a real error');
  const detail = tracker.issues[0].storeRequest;
  assert.equal(detail.startedAt, new Date(start).toISOString());
  assert.ok(detail.elapsedMs >= 150_000);
  assert.equal(detail.bodyBytes, payload.byteLength);
  assert.equal(detail.frameUrl, 'http://game.test/');
  assert.ok(!JSON.stringify(tracker.issues).includes('private-save-payload'));

  page.emit('requestfailed', failedRequest('http://game.test/__spaceface_player_store', 'net::ERR_ABORTED', 'PUT'));
  assert.deepEqual(tracker.issues[1].storeRequest, {
    startedAt: null, elapsedMs: null, bodyBytes: null, frameUrl: null,
  }, 'unavailable provenance stays explicit');
});

test('GLTF blob errors are ignored only during the harness-owned reload', () => {
  const blobError = "THREE.GLTFLoader: Couldn't load texture blob:http://game.test/texture";
  assert.equal(isExpectedNavigationTextureAbort(blobError, 'harness-reload'), true);
  assert.equal(isExpectedNavigationTextureAbort(blobError, 'flight'), false);
  assert.equal(isExpectedNavigationTextureAbort('unrelated texture failure', 'harness-reload'), false);
});

test('collectPageIssues routes GLTF texture-blob aborts to ignored only during expected navigation', () => {
  const page = new EventEmitter();
  const tracker = collectPageIssues(page);
  const blobError = "THREE.GLTFLoader: Couldn't load texture blob:http://game.test/texture";

  page.emit('console', consoleMessage('error', blobError));
  assert.equal(tracker.issues.length, 1, 'blob abort outside navigation is a real issue');

  const token = tracker.beginExpectedNavigation('gold-corridor-continue');
  page.emit('console', consoleMessage('error', blobError));
  page.emit('console', consoleMessage('error', 'live console error'));
  tracker.endExpectedNavigation(token);
  page.emit('console', consoleMessage('error', blobError));

  assert.equal(tracker.ignoredIssues.length, 1);
  assert.match(tracker.ignoredIssues[0].text, /Couldn't load texture blob/);
  assert.deepEqual(tracker.ignoredIssues[0].expectedNavigation, ['gold-corridor-continue']);
  assert.equal(tracker.issues.length, 3, 'live error and post-navigation blob abort stay issues');
});

test('a cancelled media stream is ignored; a failed or missing clip and cancelled scripts still count', () => {
  const page = new FakePage();
  const tracker = collectPageIssues(page);
  const media = (url, errorText) => ({ ...failedRequest(url, errorText), resourceType: () => 'media' });

  page.emit('requestfailed', media('http://game.test/assets/cinematics/intro-visualizer.mp4', 'net::ERR_ABORTED'));
  page.emit('requestfailed', media('http://game.test/assets/cinematics/broken.mp4', 'net::ERR_FAILED'));
  page.emit('response', { status: () => 404, url: () => 'http://game.test/assets/cinematics/missing.mp4' });
  page.emit('requestfailed', { ...failedRequest('http://game.test/app.js', 'net::ERR_ABORTED'), resourceType: () => 'script' });

  assert.equal(tracker.ignoredIssues.length, 1);
  assert.equal(tracker.ignoredIssues[0].cancelledMedia, true);
  assert.deepEqual(
    tracker.errorIssues().map((issue) => issue.text),
    [
      'Request failed http://game.test/assets/cinematics/broken.mp4: net::ERR_FAILED',
      'HTTP 404 http://game.test/assets/cinematics/missing.mp4',
      'Request failed http://game.test/app.js: net::ERR_ABORTED',
    ],
  );
});

test('a cancelled save request is excused only after the drawer answered it with nothing', () => {
  const page = new FakePage();
  const tracker = collectPageIssues(page);
  const drawer = 'http://game.test/__spaceface_saves?op=%22write%22';
  const answered = (request, status) => ({ status: () => status, url: () => request.url(), request: () => request });

  const written = failedRequest(drawer, 'net::ERR_ABORTED', 'POST');
  page.emit('response', answered(written, 204));
  page.emit('requestfailed', written);
  const lost = failedRequest(drawer, 'net::ERR_ABORTED', 'POST');
  page.emit('requestfailed', lost);
  const cutShort = failedRequest(drawer, 'net::ERR_ABORTED', 'POST');
  page.emit('response', answered(cutShort, 200));
  page.emit('requestfailed', cutShort);
  const elsewhere = failedRequest('http://game.test/__other', 'net::ERR_ABORTED', 'POST');
  page.emit('response', answered(elsewhere, 204));
  page.emit('requestfailed', elsewhere);

  assert.equal(tracker.ignoredIssues.length, 1);
  assert.equal(tracker.ignoredIssues[0].answeredEmpty, true);
  assert.deepEqual(tracker.errorIssues().map((issue) => issue.text), [
    `Request failed ${drawer}: net::ERR_ABORTED`,
    `Request failed ${drawer}: net::ERR_ABORTED`,
    'Request failed http://game.test/__other: net::ERR_ABORTED',
  ]);
});

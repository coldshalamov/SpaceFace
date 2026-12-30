import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { Script } from 'node:vm';

const require = createRequire(import.meta.url);
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { resolveWebRoot } = require('../scripts/lib/electronLaunchProtocol.cjs');
const { createGameServer } = require('../scripts/lib/gameServer.cjs');

const OLD_BOOT = "export function boot() { return 'old'; }";
const NEW_BOOT = [
  'export function boot() {',
  "  const detail = { alpha: 1, beta: 2, gamma: 'three', delta: 'four' };",
  "  return { ready: true, detail, note: 'the replacement is deliberately longer' };",
  '}',
  '',
].join('\n');
const SHORT_BOOT = "export function boot() { return 'new'; }\n";
const OLD_JSON = '{"version":1,"ready":true}';
const NEW_JSON = JSON.stringify({
  version: 2, ready: true,
  flags: { bootGraph: 'rebuilt', startup: 'deferred' },
  notes: ['alpha', 'beta', 'gamma'],
});
const OLD_JSON_BIG = JSON.stringify({
  version: 1, ready: false,
  flags: { bootGraph: 'old', startup: 'eager' },
  notes: ['w', 'x', 'y', 'z'],
  padding: 'keep-this-old-body-clearly-larger-than-the-new-one',
});
const NEW_JSON_SMALL = '{"version":2,"ready":true}';

async function serveFixture(t, files, { async = true, packaged = false, mountUserContent = false } = {}) {
  const projectRoot = await mkdtemp(join(tmpdir(), 'spaceface-mutable-text-'));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  const fixtureRoot = packaged ? join(projectRoot, 'build', 'web') : projectRoot;
  for (const [name, content] of Object.entries(files)) {
    const file = join(fixtureRoot, name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  const root = resolveWebRoot({ packaged, projectRoot });
  const userContentDir = mountUserContent ? join(projectRoot, 'mods') : null;
  const server = createGameServer({ root, async, devDiagnostics: false, appSourceImmutable: packaged, userContentDir });
  await new Promise((res, rej) => {
    server.once('error', rej);
    server.listen(0, '127.0.0.1', res);
  });
  t.after(() => new Promise((r) => server.close(r)));
  return { root, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

function rewriteBetweenStatAndOpen(t, targetFile, replacement, useAsync) {
  const target = resolve(targetFile);
  let armed = true;
  if (useAsync) {
    const original = fsp.stat;
    fsp.stat = async function hookedStat(file, ...args) {
      const stats = await original.call(this, file, ...args);
      if (armed && resolve(String(file)) === target) {
        armed = false;
        fs.writeFileSync(target, replacement);
      }
      return stats;
    };
    t.after(() => { fsp.stat = original; });
  } else {
    const original = fs.statSync;
    fs.statSync = function hookedStatSync(file, ...args) {
      const stats = original.call(this, file, ...args);
      if (armed && resolve(String(file)) === target) {
        armed = false;
        fs.writeFileSync(target, replacement);
      }
      return stats;
    };
    t.after(() => { fs.statSync = original; });
  }
}

function compileAsClassicFunction(text) {
  // Parses without running it, as the browser would before the first line.
  return () => new Script(String(text).replace(/^export\s+/gm, ''));
}

test('a source file that grows between stat and open is delivered whole, never truncated to the stale length', async (t) => {
  for (const useAsync of [true, false]) {
    const { root, baseUrl } = await serveFixture(t, { 'boot.js': OLD_BOOT }, { async: useAsync });
    rewriteBetweenStatAndOpen(t, join(root, 'boot.js'), NEW_BOOT, useAsync);

    const response = await fetch(`${baseUrl}/boot.js`);
    const text = await response.text();

    assert.equal(response.status, 200);
    assert.equal(text, NEW_BOOT,
      `async=${useAsync}: the served body must be the complete replacement, not a stale-length truncation`);
    assert.doesNotThrow(compileAsClassicFunction(text),
      `async=${useAsync}: a truncated boot module parses as "Unexpected end of input"`);
  }
});

test('a shrunk source file never advertises a stale larger Content-Length that leaves the client waiting', async (t) => {
  for (const useAsync of [true, false]) {
    const { root, baseUrl } = await serveFixture(t, { 'boot.js': NEW_BOOT }, { async: useAsync });
    rewriteBetweenStatAndOpen(t, join(root, 'boot.js'), SHORT_BOOT, useAsync);

    const controller = new AbortController();
    try {
      const response = await fetch(`${baseUrl}/boot.js`, { signal: controller.signal });
      const declared = response.headers.get('content-length');
      assert.notEqual(declared, String(Buffer.byteLength(NEW_BOOT)),
        `async=${useAsync}: Content-Length must not announce the pre-replacement size (${declared})`);
      const text = await response.text();
      assert.equal(text, SHORT_BOOT, `async=${useAsync}: body must be the full replacement`);
      assert.doesNotThrow(compileAsClassicFunction(text));
    } finally {
      controller.abort();
    }
  }
});

test('a JSON payload that grows between stat and open arrives complete and parses', async (t) => {
  for (const useAsync of [true, false]) {
    const { root, baseUrl } = await serveFixture(t, { 'boot.config.json': OLD_JSON }, { async: useAsync });
    rewriteBetweenStatAndOpen(t, join(root, 'boot.config.json'), NEW_JSON, useAsync);

    const response = await fetch(`${baseUrl}/boot.config.json`);
    const text = await response.text();

    assert.equal(response.status, 200);
    assert.equal(text, NEW_JSON, `async=${useAsync}: the JSON body must equal the full replacement`);
    assert.deepEqual(JSON.parse(text), JSON.parse(NEW_JSON),
      `async=${useAsync}: a truncated config must not be what JSON.parse sees`);
  }
});

test('a shrunk JSON response advertises the new length or none, then still parses', async (t) => {
  for (const useAsync of [true, false]) {
    const { root, baseUrl } = await serveFixture(t, { 'boot.config.json': OLD_JSON_BIG }, { async: useAsync });
    rewriteBetweenStatAndOpen(t, join(root, 'boot.config.json'), NEW_JSON_SMALL, useAsync);

    const controller = new AbortController();
    try {
      const response = await fetch(`${baseUrl}/boot.config.json`, { signal: controller.signal });
      const declared = response.headers.get('content-length');
      assert.notEqual(declared, String(Buffer.byteLength(OLD_JSON_BIG)),
        `async=${useAsync}: Content-Length must not announce the pre-replacement size (${declared})`);
      assert.deepEqual(JSON.parse(await response.text()), JSON.parse(NEW_JSON_SMALL));
    } finally {
      controller.abort();
    }
  }
});

test('stable mutable text keeps its MIME and isolation headers and still honors ETag revalidation', async (t) => {
  const files = {
    'index.html': '<!doctype html><title>x</title>',
    'app.mjs': 'export const v = 1;\n',
    'sheet.css': 'body { margin: 0; }\n',
    'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    'data.json': '{"a":1}',
  };
  const { baseUrl } = await serveFixture(t, files);

  const types = {
    'index.html': 'text/html',
    'app.mjs': 'text/javascript',
    'sheet.css': 'text/css',
    'icon.svg': 'image/svg+xml',
    'data.json': 'application/json',
  };
  for (const [name, type] of Object.entries(types)) {
    const response = await fetch(`${baseUrl}/${name}`);
    assert.equal(response.status, 200, name);
    assert.ok((response.headers.get('content-type') || '').startsWith(type), name);
    assert.equal(response.headers.get('cross-origin-opener-policy'), 'same-origin', name);
    assert.equal(response.headers.get('cross-origin-embedder-policy'), 'require-corp', name);
    assert.equal(response.headers.get('cache-control'), 'no-cache', name);
    assert.equal(response.headers.get('content-length'), null,
      `${name}: mutable text must not pin a stale-able byte length`);
    assert.equal(await response.text(), files[name], name);
  }

  const first = await fetch(`${baseUrl}/app.mjs`);
  const etag = first.headers.get('etag');
  assert.ok(etag, 'mutable text still carries an ETag');
  const revalidate = await fetch(`${baseUrl}/app.mjs`, { headers: { 'If-None-Match': etag } });
  assert.equal(revalidate.status, 304, 'an unchanged mutable file must still answer 304');
  assert.equal(await revalidate.text(), '');
});

test('a module with a dash in it is served one byte a character and still means the same', async (t) => {
  const source = '\ufeff// a note \u2014 with a dash\nexport const words = ["\u2014 \ud83d\ude00", `caf\u00e9 ${1 + 1}`, "\u2192".match(/[\u2192\u2190]/)[0]];\n';
  const raw = 'export const mark = String.raw`\u2014`;\n';
  const { baseUrl } = await serveFixture(t, { 'words.js': source, 'raw.js': raw });
  const served = await (await fetch(`${baseUrl}/words.js`)).text();
  assert.match(served, /^[\x00-\x7f]*$/, 'no character is left that would widen the whole file');
  assert.equal(served.split('\n').length, source.split('\n').length, 'line numbers do not move');
  const load = async (text) => ({ ...await import(`data:text/javascript;charset=utf-8,${encodeURIComponent(text)}`) });
  assert.deepEqual(await load(served), await load(source.slice(1)));
  assert.equal(await (await fetch(`${baseUrl}/raw.js`)).text(), raw, 'String.raw would show the difference, so it is left alone');
});

test('non-text assets keep a declared Content-Length for the stream', async (t) => {
  const payload = Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x01, 0x02, 0x03]);
  const { baseUrl } = await serveFixture(t, { 'blob.bin': payload });

  const response = await fetch(`${baseUrl}/blob.bin`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-length'), String(payload.length),
    'binary/unknown types keep the stat-declared length');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), payload);
});

test('packaged census uses the served build receipt and index advances the cache only for a prior build', async (t) => {
  const index = '<!doctype html><title>Packaged game</title>';
  const census = Buffer.from('{"rows":[{"id":"fixture-model"}]}\n');
  const digest = 'a'.repeat(64);
  const receipt = JSON.stringify({ output: { digest } });
  const currentBuild = digest.slice(0, 24);
  const priorBuild = 'b'.repeat(24);
  const files = {
    'index.html': index,
    'spaceface-release-build.json': receipt,
    'src/data/modelTruthCensus.json': census,
  };
  const { baseUrl } = await serveFixture(t, files, { packaged: true });

  const release = await fetch(`${baseUrl}/spaceface-release-build.json`);
  assert.equal(release.status, 200);
  assert.equal(await release.text(), receipt);

  const first = await fetch(`${baseUrl}/`);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'no-cache');
  assert.equal(first.headers.get('clear-site-data'), null);
  const etag = first.headers.get('etag');
  assert.equal(etag, `"sfb-${currentBuild}"`);
  const cookie = `sf-build=${currentBuild}`;
  assert.match(first.headers.get('set-cookie'), new RegExp(`^${cookie};`));
  assert.equal(await first.text(), index);

  const modelTruth = await fetch(`${baseUrl}/src/data/modelTruthCensus.json`);
  assert.equal(modelTruth.status, 200);
  assert.equal(modelTruth.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.deepEqual(Buffer.from(await modelTruth.arrayBuffer()), census);

  const same = await fetch(`${baseUrl}/`, { headers: { Cookie: cookie, 'If-None-Match': etag } });
  assert.equal(same.status, 304);
  assert.equal(same.headers.get('clear-site-data'), null);

  const updated = await fetch(`${baseUrl}/`, {
    headers: { Cookie: `sf-build=${priorBuild}`, 'If-None-Match': `"sfb-${priorBuild}"` },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.headers.get('clear-site-data'), '"cache"');
  assert.equal(updated.headers.get('etag'), etag);
  assert.match(updated.headers.get('set-cookie'), new RegExp(`^${cookie};`));
  assert.equal(await updated.text(), index);

  // The ordinary Electron profile mounts user content and bypasses the index ETag path.
  const mounted = await serveFixture(t, files, { packaged: true, mountUserContent: true });
  const mountedUpdate = await fetch(`${mounted.baseUrl}/`, { headers: { Cookie: `sf-build=${priorBuild}` } });
  assert.equal(mountedUpdate.status, 200);
  assert.equal(mountedUpdate.headers.get('cache-control'), 'no-store');
  assert.equal(mountedUpdate.headers.get('clear-site-data'), '"cache"');
  assert.match(mountedUpdate.headers.get('set-cookie'), new RegExp(`^${cookie};`));
  await mountedUpdate.text();

  const mountedSame = await fetch(`${mounted.baseUrl}/`, { headers: { Cookie: cookie } });
  assert.equal(mountedSame.status, 200);
  assert.equal(mountedSame.headers.get('clear-site-data'), null);
  await mountedSame.text();
});

test('packaged source stays revalidating when its served root has no build receipt', async (t) => {
  const { baseUrl } = await serveFixture(t, {
    'index.html': '<!doctype html><title>Missing receipt</title>',
    'src/data/modelTruthCensus.json': '{"rows":[]}',
  }, { packaged: true });

  const content = await fetch(`${baseUrl}/src/data/modelTruthCensus.json`);
  assert.equal(content.status, 200);
  assert.equal(content.headers.get('cache-control'), 'no-cache');
  assert.equal(await content.text(), '{"rows":[]}');

  const index = await fetch(`${baseUrl}/`, { headers: { Cookie: `sf-build=${'b'.repeat(24)}` } });
  assert.equal(index.status, 200);
  assert.equal(index.headers.get('set-cookie'), null);
  assert.equal(index.headers.get('clear-site-data'), null);
  await index.text();
});

test('development keeps serving the generated build receipt through its root alias', async (t) => {
  const receipt = JSON.stringify({ output: { digest: 'a'.repeat(64) } });
  const { baseUrl } = await serveFixture(t, { 'build/web/spaceface-release-build.json': receipt });

  const response = await fetch(`${baseUrl}/spaceface-release-build.json`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-cache');
  assert.equal(await response.text(), receipt);
});

// scripts/launch.mjs browser route behavior through real child launches: reuse, port contention
// and the double-click bind race. Each case runs the actual launcher (--build=dev --shell=browser)
// against an HTTP stub on a scratch port; no game boot required.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const LAUNCHER = join(ROOT, 'scripts', 'launch.mjs');
const BIG_STORE_KEYS = Array.from({ length: 5000 }, (_, id) => 'campaign-' + id);

const FAKE_STORE_DIR = mkdtempSync(join(tmpdir(), 'sf-launch-test-'));
process.once('exit', () => rmSync(FAKE_STORE_DIR, { recursive: true, force: true }));
const LAUNCH_ENV = { SPACEFACE_PLAYER_STORE_DIR: FAKE_STORE_DIR };

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// Respond SpaceFace-like on / and choose what the player-store route answers.
function stubServer({ storeResponse, temporary = false }) {
  const srv = createServer((req, res) => {
    if (req.method === 'POST' && req.url.startsWith('/__spaceface_saves?')) {
      if (temporary) res.setHeader('X-SFS-Temporary', '1');
      if (!storeResponse) { res.writeHead(404); res.end('nope'); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(storeResponse));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><title>SpaceFace</title>');
  });
  return srv;
}

function runLauncher(port, { timeoutMs = 30_000, env = {}, readyPattern = null } = {}) {
  return new Promise((resolve) => {
    const args = [];
    const child = spawn(process.execPath, [...args, LAUNCHER, '--build=dev', '--shell=browser', '--port', String(port), '--no-open'], {
      cwd: ROOT,
      env: { ...process.env, ...LAUNCH_ENV, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
      // killTree ends a POSIX launcher and its server by process group, so it needs its own.
      detached: process.platform !== 'win32',
    });
    let out = '';
    let settled = false;
    const finish = (code, note = '') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, out: out + note, pid: child.pid });
    };
    const onData = (c) => {
      out += c;
      if (readyPattern && readyPattern.test(out)) finish(null);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    const timer = setTimeout(() => finish(null, '\n[test] launcher timed out'), timeoutMs);
    child.on('exit', (code) => finish(code));
  });
}

function killTree(pid) {
  if (!pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  else spawnSync('kill', ['-9', `-${pid}`], { stdio: 'ignore' });
}

// A healthy SpaceFace server with a real mounted store must be reused, even when the store's
// keys payload is far bigger than the probe's old 4 KB parse cap — the failure the owner hit.
{
  const port = await freePort();
  const srv = stubServer({ storeResponse: BIG_STORE_KEYS });
  srv.listen(port, '127.0.0.1');
  await once(srv, 'listening');
  const result = await runLauncher(port);
  srv.close();
  assert.equal(result.code, 0, result.out);
  assert.match(result.out, /already running/);
  assert.doesNotMatch(result.out, /cannot share desktop saves/);
}

// A SpaceFace-answering server WITHOUT the shared store route is honestly reported.
{
  const port = await freePort();
  const srv = stubServer({ storeResponse: null });
  srv.listen(port, '127.0.0.1');
  await once(srv, 'listening');
  const result = await runLauncher(port);
  srv.close();
  assert.equal(result.code, 1, result.out);
  assert.match(result.out, /cannot share desktop saves/);
  assert.doesNotMatch(result.out, /\bat\s+\S+\s+\(/, 'a plain message, not a stack trace');
}

// A response reset after headers must not strand the launch promise.
{
  const port = await freePort();
  const srv = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Length': '1000' });
    res.write('<title>SpaceFace</title>', () => req.socket.destroy());
  });
  srv.listen(port, '127.0.0.1');
  await once(srv, 'listening');
  let result;
  try {
    result = await runLauncher(port, { timeoutMs: 5_000 });
    assert.equal(result.code, 1, result.out);
    assert.match(result.out, /could not verify the program serving port/i);
    assert.doesNotMatch(result.out, /unsettled top-level await/i);
  } finally {
    if (result?.code === null) killTree(result.pid);
    srv.close();
  }
}

// Socket-idle timeout is not a deadline when a response keeps trickling bytes.
{
  const port = await freePort();
  const srv = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.write('<title>SpaceFace</title>');
    const drip = setInterval(() => res.write(' '), 50);
    res.on('close', () => clearInterval(drip));
  });
  srv.listen(port, '127.0.0.1');
  await once(srv, 'listening');
  let result;
  try {
    result = await runLauncher(port, { timeoutMs: 5_000 });
    assert.equal(result.code, 1, result.out);
    assert.match(result.out, /could not verify the program serving port/i);
  } finally {
    if (result?.code === null) killTree(result.pid);
    srv.close();
  }
}

// A foreign process on the port gets the plain port-busy sentence.
{
  const port = await freePort();
  const srv = createServer((req, res) => { res.writeHead(200); res.end('not spaceface'); });
  srv.listen(port, '127.0.0.1');
  await once(srv, 'listening');
  const result = await runLauncher(port);
  srv.close();
  assert.equal(result.code, 1, result.out);
  assert.match(result.out, /already serving something else/);
  assert.doesNotMatch(result.out, /\bat\s+\S+\s+\(/, 'a plain message, not a stack trace');
}

// Browser startup must work even if the installed Electron executable is broken.
if (process.platform === 'win32') {
  const port = await freePort();
  const temp = mkdtempSync(join(tmpdir(), 'sf-launch-migration-'));
  const store = join(temp, 'store');
  const runtime = join(temp, 'electron.exe');
  const version = join(temp, 'version');
  mkdirSync(store);
  mkdirSync(runtime);
  const installed = JSON.parse(readFileSync(join(ROOT, 'node_modules', 'electron', 'package.json'), 'utf8'));
  writeFileSync(version, installed.version);
  let result;
  try {
    result = await runLauncher(port, {
      env: { SPACEFACE_PLAYER_STORE_DIR: store, ELECTRON_OVERRIDE_DIST_PATH: temp },
      readyPattern: /Server is running/,
    });
    assert.match(result.out, /Server is running/);
    assert.doesNotMatch(result.out, /Unhandled 'error' event|Error: spawn/);
  } finally {
    if (result?.code === null) killTree(result.pid);
    unlinkSync(version);
    rmdirSync(runtime);
    rmdirSync(store);
    rmdirSync(temp);
  }
}

// A disposable SFS host must never be reused by the player launcher.
{
  const srv = stubServer({ storeResponse: [], temporary: true });
  srv.listen(0, '127.0.0.1');
  await once(srv, 'listening');
  const result = await runLauncher(srv.address().port);
  srv.close();
  assert.equal(result.code, 1, result.out);
  assert.match(result.out, /cannot share desktop saves/);
}

// Two launches racing one free port: the loser must reuse the winner's server — not die on
// EADDRINUSE with a stack, and not announce success over a dead child.
{
  const port = await freePort();
  // Only the winner's persistent line resolves early — "already running" is printed right
  // before a clean exit, and the exit code is the verdict being asserted.
  const ready = /Server is running/;
  const [a, b] = await Promise.all([
    runLauncher(port, { readyPattern: ready }),
    runLauncher(port, { readyPattern: ready }),
  ]);
  try {
    const outcomes = [a, b];
    const winner = outcomes.find((r) => r.out.includes('Server is running'));
    const loser = outcomes.find((r) => r !== winner);
    assert.ok(winner, `neither launch became the server:\nA:\n${a.out}\nB:\n${b.out}`);
    assert.equal(winner.code, null, 'the winning launcher keeps running');
    assert.ok(loser, 'both launches must resolve');
    assert.equal(loser.code, 0, loser.out);
    assert.match(loser.out, /already running/);
    assert.doesNotMatch(loser.out, /exited before it became ready/, 'loser reuse, not a dead-child error');
  } finally {
    killTree(a.pid);
    killTree(b.pid);
  }
}

console.log('PASS launch browser route: reuse survives real saves, races resolve to one server, failures stay plain');

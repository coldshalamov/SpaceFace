// PQ-033.01 release identity: the build hash a crash report, an update check, and the
// title/pause fine print all agree on. Resolution is deterministic and offline-safe:
//
//   1. SPACEFACE_BUILD_HASH — evidence harnesses pin an exact build id.
//   2. Packaged app — the sha256 output digest recorded in build/web/spaceface-release-build.json,
//      which is the bundle actually being served.
//   3. Dev app — `git rev-parse --short=12 HEAD`, because Electron dev serves the live project root.
//   4. 'dev' — no receipt, no git: say so rather than quote a stale receipt.
//
// Everything is injectable so the seconds-scale test needs no Electron, git, or filesystem truth.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const RELEASE_RECEIPT_RELATIVE = path.join('build', 'web', 'spaceface-release-build.json');
const BUILD_HASH_LENGTH = 12;

function cleanToken(value, max = 64) {
  const text = String(value == null ? '' : value).trim();
  return text.replace(/[^\w.\-]+/g, '').slice(0, max);
}

function readReleaseReceiptDigest(receiptPath, fsImpl = fs) {
  let raw;
  try {
    raw = fsImpl.readFileSync(receiptPath, 'utf8');
  } catch (_) {
    return null;
  }
  try {
    const receipt = JSON.parse(raw);
    const digest = receipt && receipt.output && receipt.output.digest;
    return typeof digest === 'string' && /^[0-9a-f]{16,64}$/i.test(digest)
      ? digest.slice(0, BUILD_HASH_LENGTH)
      : null;
  } catch (_) {
    return null;
  }
}

function readGitHead(projectRoot, execFileSyncImpl = execFileSync) {
  try {
    if (!fs.existsSync(path.join(projectRoot, '.git'))) return null;
    const out = execFileSyncImpl('git', ['rev-parse', '--short=12', 'HEAD'], {
      cwd: projectRoot,
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const hash = String(out || '').trim();
    return /^[0-9a-f]{7,40}$/i.test(hash) ? hash : null;
  } catch (_) {
    return null;
  }
}

function resolveReleaseIdentity({
  appApi,
  projectRoot,
  env = process.env,
  fsImpl = fs,
  execFileSyncImpl = execFileSync,
} = {}) {
  const packaged = !!(appApi && appApi.isPackaged === true);
  let version = '';
  try {
    if (appApi && typeof appApi.getVersion === 'function') version = String(appApi.getVersion() || '');
  } catch (_) {}

  // The demo package ships under productName "SpaceFace Demo" (dist:demo's -c.productName),
  // so app.getName() is the honest demo marker — the release receipt deliberately stays
  // flavor-blind (it hash-binds content, not packaging).
  let appName = '';
  try {
    if (appApi && typeof appApi.getName === 'function') appName = String(appApi.getName() || '');
  } catch (_) {}
  const demo = /\bdemo\b/i.test(appName);

  const envBuild = cleanToken(env && env.SPACEFACE_BUILD_HASH, BUILD_HASH_LENGTH);
  if (envBuild) {
    return Object.freeze({ version, build: envBuild, packaged, demo, source: 'env' });
  }

  const receiptPath = projectRoot ? path.join(projectRoot, RELEASE_RECEIPT_RELATIVE) : null;
  if (packaged && receiptPath) {
    const digest = readReleaseReceiptDigest(receiptPath, fsImpl);
    if (digest) return Object.freeze({ version, build: digest, packaged, demo, source: 'release-receipt' });
    return Object.freeze({ version, build: '', packaged, demo, source: 'unreceipted-package' });
  }

  const head = projectRoot ? readGitHead(projectRoot, execFileSyncImpl) : null;
  if (head) return Object.freeze({ version, build: head, packaged, demo, source: 'git-head' });
  return Object.freeze({ version, build: 'dev', packaged, demo, source: 'dev' });
}

// The renderer-facing view: never carries filesystem paths or env internals.
function publicBuildInfo(identity) {
  const source = identity && identity.source;
  return Object.freeze({
    version: cleanToken(identity && identity.version, 32),
    build: cleanToken(identity && identity.build, 32),
    packaged: !!(identity && identity.packaged),
    channel: source === 'release-receipt' ? 'release'
      : source === 'git-head' ? 'dev'
      : source === 'env' ? 'evidence'
      : 'unknown',
  });
}

// Only these facts can leave the crash folder. Strip directories before cutting
// the message, so a long path cannot leave a partial account name at the cutoff.
function renderCrashNote(report = {}, log = []) {
  const event = report.event || {};
  function clean(value) {
    if (typeof value !== 'string') return '';
    const line = value.replace(/[\r\n]+/g, ' ').trim();
    // Keep a leading explanation or stack function. Discard everything
    // between the path's first token and last separator, including spaces.
    const pathStart = line.search(/(?:file:|[a-z]:)?[^\s('"<>\\/]*[\\/]/i);
    const last = Math.max(line.lastIndexOf('/'), line.lastIndexOf('\\'));
    const text = last < 0 ? line : line.slice(0, pathStart) + line.slice(last + 1);
    return text.replace(/\b[a-z]:(?=\w)/gi, '').trim();
  }
  const lines = ['SpaceFace stopped.'];
  const add = (name, ...values) => {
    const text = values.map(clean).filter(Boolean).join(' ');
    if (text) lines.push(name + ': ' + text);
  };
  add('When', report.writtenAt);
  add('Version', report.version, report.build);
  add('Kind', event.processType, event.reason);
  if (Number.isFinite(report.uptimeSeconds)) {
    const seconds = Math.round(report.uptimeSeconds);
    add('Ran for', Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's');
  }
  add('Message', clean(event.message).slice(0, 300));
  const frames = typeof event.stack === 'string' ? event.stack.split(/\r?\n/, 8).map(clean).filter(Boolean) : [];
  if (frames.length) lines.push('Where:', ...frames);
  // The shell's own log. Its text had every path collapsed when it was written.
  const facts = (row) => Object.entries(row).filter(([, value]) => value != null && value !== '')
    .map(([key, value]) => (typeof value === 'object' ? facts(value) : key + '=' + value)).join(' ');
  if (log.length) {
    lines.push('Before it stopped:', ...log.map(({ at, status, ...rest }) => (
      at.slice(11, 19) + ' ' + status + ' ' + facts(rest)).trim().slice(0, 300)));
  }
  return lines.join('\n') + '\n';
}

module.exports = {
  renderCrashNote,
  BUILD_HASH_LENGTH,
  RELEASE_RECEIPT_RELATIVE,
  publicBuildInfo,
  readReleaseReceiptDigest,
  readGitHead,
  resolveReleaseIdentity,
};

// Single source of truth for the SpaceFace static game server.
//
// Both launchers MUST build their HTTP server from this module:
//   - `server.js`            (browser dev server, ESM, default port 8123)
//   - `electron/main.cjs`    (desktop shell, CJS, fixed port 41788)
//
// This file exists because the two launchers previously duplicated the MIME table,
// dev-freshness logic, and static-serving core by copy-paste — and they drifted
// (added asset types in one but not the other → silent 404s / broken releases).
// Now there is ONE place to add an asset type, ONE freshness function, ONE
// containment check. `npm run check:launch-policy` enforces that both launchers
// wire this module and that the policy-relevant behavior lives here.
//
// CJS (not ESM) deliberately: Electron's main process is CJS and loads before
// the app is ready, so it cannot `import` an ESM module. The browser `server.js`
// is ESM but loads this via `createRequire(import.meta.url)` — which works in Node.
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { gunzipSync } = require('node:zlib');
const { resolveStaticCacheHeaders, ifNoneMatchSatisfied } = require('./staticCachePolicy.cjs');
const { attachPlayerStore } = require('./playerSaveStore.cjs');
const { buildUserContentScript } = require('./userContentStore.cjs');
// Launch-policy contract: mutable documents keep this exact header token.
const MUTABLE_DOCUMENT_CACHE = { 'Cache-Control': 'no-cache' };
const PICTURE_MODULE_QUERY = '__sf_picture';
const SOURCE_MODULE_BASE = 'http://source.spaceface';

function isPictureModulePath(file) {
  return /^(?:src|vendor|node_modules|test\/fixtures)\/.+\.[cm]?js$/i.test(file);
}

function readPictureImportMap(html) {
  const match = html.match(/<script\s+type="importmap"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) throw new Error('Missing source document import map');
  const map = JSON.parse(match[1]);
  if (Object.keys(map.scopes || {}).length) throw new Error('Scoped picture imports are unsupported');
  return map.imports || {};
}

function pictureImportUrl(specifier, importer, imports) {
  const isLocal = value => /^(?:\.\.?\/|\/(?!\/))/.test(value)
    && !value.includes('\\') && !/%(?:2f|5c|00)/i.test(value);
  let target;
  if (isLocal(specifier)) {
    target = new URL(specifier, importer);
  } else {
    const exact = Object.hasOwn(imports, specifier);
    const prefix = exact ? null : Object.keys(imports)
      .filter(key => key.endsWith('/') && specifier.startsWith(key))
      .sort((a, b) => b.length - a.length)[0];
    const mapped = exact ? imports[specifier] : imports[prefix];
    if (typeof mapped !== 'string' || !isLocal(mapped)) {
      throw new Error(`No local picture import-map target for '${specifier}'`);
    }
    const base = new URL(mapped, SOURCE_MODULE_BASE);
    target = base;
    if (prefix) {
      const suffix = specifier.slice(prefix.length);
      if (!mapped.endsWith('/') || suffix.startsWith('/') || !isLocal(`./${suffix}`)) {
        throw new Error(`Invalid picture import-map prefix for '${specifier}'`);
      }
      target = new URL(`./${suffix}`, base);
      if (!target.pathname.startsWith(base.pathname)) throw new Error(`Picture import-map prefix escape: '${specifier}'`);
    }
  }
  if (target.origin !== SOURCE_MODULE_BASE) throw new Error(`Non-local picture import: '${specifier}'`);
  const targetPath = decodeRequestPath(target.pathname)?.slice(1);
  if (!targetPath) throw new Error(`Invalid picture import path: '${specifier}'`);
  if (isPictureModulePath(targetPath)) target.searchParams.set(PICTURE_MODULE_QUERY, '1');
  else if (!targetPath.endsWith('.json')) throw new Error(`Unsupported picture module path: '${targetPath}'`);
  return target.pathname + target.search + target.hash;
}

function rewritePictureModule(source, file, imports) {
  // Packaged Electron serves the bundled graph and never loads the source lexer.
  const { parse } = require('es-module-lexer/minimal');
  const [specifiers] = parse(source, file);
  const importer = new URL(`/${file.split('/').map(encodeURIComponent).join('/')}`, SOURCE_MODULE_BASE);
  const edits = [];
  for (const { n, s, e, d } of specifiers) {
    if (d === -2) continue; // import.meta
    let value = n;
    let start = s;
    let end = e;
    if (d === -1) {
      // Static ranges omit the quotes. Dynamic ranges include them.
      start--;
      end++;
    } else if (value === undefined && source[s] === '(') {
      // Parentheses can wrap a string literal without changing the import.
      const { parseExpression } = require('@babel/parser');
      let expression;
      try {
        expression = parseExpression(source.slice(s, e), { sourceType: 'module', createImportExpressions: true });
      } catch {
        // A computed argument can depend on the enclosing scope (e.g. yield).
        continue;
      }
      if (expression.type !== 'StringLiteral') continue;
      value = expression.value;
      start = s + expression.start;
      end = s + expression.end;
    } else if (source[s] === '`') {
      continue; // Keep template imports for the browser, including constant templates.
    }
    if (value !== undefined) {
      edits.push({ start, end, text: JSON.stringify(pictureImportUrl(value, importer, imports)) });
    }
  }
  let offset = 0;
  let rewritten = '';
  for (const { start, end, text } of edits) {
    rewritten += source.slice(offset, start) + text;
    offset = end;
  }
  return rewritten + source.slice(offset);
}

// MIME types — ONE table for browser + Electron + every asset the game ships.
// If you add a new asset format (texture, font, model), add it HERE only.
const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.mjs':  'text/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.webp': 'image/webp',
  '.ico':  'image/x-icon',
  '.ktx2': 'image/ktx2',
  '.glb':  'model/gltf-binary',
  '.gltf': 'model/gltf+json; charset=utf-8',
  '.mp4':  'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2':'font/woff2',
  '.ttf':  'font/ttf',
  '.map':  'application/json; charset=utf-8',
});

// null keeps the full response for unsupported forms. false marks an empty interval.
function parseVideoByteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header?.trim() || '');
  if (!match || (!match[1] && !match[2])) return null;
  const [, first, last] = match;
  const start = first ? Number(first) : Math.max(0, size - Number(last));
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  return start <= end ? { start, end } : false;
}

// Dev-source freshness watch roots (used by /__dev_freshness for manual diagnostics).
// Watching source/UI roots only — never scan large asset/build dirs.
const DEV_FRESHNESS_ROOTS = Object.freeze(['index.html', 'src', 'styles']);

function maxMtimeMsSync(file) {
  const s = fs.statSync(file);
  if (!s.isDirectory()) return s.mtimeMs;
  let max = s.mtimeMs;
  for (const entry of fs.readdirSync(file, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'build' || entry.name === 'dist') continue;
    max = Math.max(max, maxMtimeMsSync(path.join(file, entry.name)));
  }
  return max;
}

async function maxMtimeMsAsync(file) {
  const s = await fsp.stat(file);
  if (!s.isDirectory()) return s.mtimeMs;
  let max = s.mtimeMs;
  for (const entry of await fsp.readdir(file, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'build' || entry.name === 'dist') continue;
    max = Math.max(max, await maxMtimeMsAsync(path.join(file, entry.name)));
  }
  return max;
}

// Build a fresh `/__dev_freshness` payload. `version` is the rounded max mtime of the
// watch roots — clients compare it to detect that source has changed on disk.
function makeFreshnessTracker(root, { async = true } = {}) {
  let cache = { checkedAt: 0, version: '' };
  return async function devFreshnessPayload() {
    const now = Date.now();
    if (cache.version && now - cache.checkedAt < 750) return { dev: true, version: cache.version };
    let max = 0;
    for (const rel of DEV_FRESHNESS_ROOTS) {
      try {
        max = Math.max(max, async ? await maxMtimeMsAsync(path.join(root, rel)) : maxMtimeMsSync(path.join(root, rel)));
      } catch { /* root may not exist yet */ }
    }
    cache = { checkedAt: now, version: String(Math.round(max)) };
    return { dev: true, version: cache.version };
  };
}

function isInsideRoot(file, resolvedRoot) {
  const resolved = path.resolve(file);
  const rel = path.relative(resolvedRoot, resolved);
  if (rel === '') return true;
  // Other-drive Windows paths come back absolute; parent escapes start with `..`.
  if (path.isAbsolute(rel)) return false;
  return rel !== '..' && !rel.startsWith(`..${path.sep}`);
}

function isAllowedLoopbackHost(hostHeader) {
  const raw = String(hostHeader || '').trim().toLowerCase();
  if (!raw) return false;
  let host = raw;
  if (host.startsWith('[')) {
    const close = host.indexOf(']');
    if (close < 0) return false;
    host = host.slice(1, close);
  } else {
    const colon = host.lastIndexOf(':');
    if (colon > -1 && host.indexOf(':') === colon) host = host.slice(0, colon);
  }
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

function decodeRequestPath(url) {
  try {
    const decoded = decodeURIComponent(String(url || '/').split('?')[0]);
    if (decoded.includes('\0')) return null;
    return decoded;
  } catch {
    return null;
  }
}

function resolveContainedFile(root, decodedPath) {
  let urlPath = String(decodedPath || '/').replace(/\\/g, '/');
  if (urlPath === '/' || urlPath === '') urlPath = '/index.html';
  const normalized = path.posix.normalize(urlPath);
  if (normalized === '..' || normalized.startsWith('../')) return null;
  const relative = normalized.replace(/^\/+/, '');
  if (!relative) return path.join(root, 'index.html');
  const first = relative.split('/')[0];
  // A drive-shaped first segment (`C:` / `C:/Windows`) makes path.resolve retarget the volume.
  if (/^[a-zA-Z]:/.test(first)) return null;
  const file = path.join(root, relative);
  if (!isInsideRoot(file, root)) return null;
  return file;
}

// Synthesized receipt for a dev/worktree serve where build/web/spaceface-release-build.json
// does not exist. Mirrors the electron/releaseIdentity.cjs precedence — SPACEFACE_BUILD_HASH,
// then the served root's git HEAD — so the version fine print resolves the same identity a
// packaged app would. No git or no hash → an empty `output`, exactly what a packaged build
// without a digest serves, and the menu falls back to the compiled version.
const devReleaseReceiptCache = new Map(); // ordinary root or strict root + served overlay identity -> receipt object

// Packaged app-source pinning (F9): a packaged build's asar payload bytes are fixed for the
// life of that build, so app-source files can serve immutable cache headers — a warm launch
// then skips the ~700 conditional-GET revalidations the module graph otherwise pays. The pin
// is keyed to the build: index.html stays revalidating and carries a `sf-build` cookie holding
// the client's seen digest; a mismatched cookie means its HTTP cache still holds the PREVIOUS
// build's module bytes, so the response clears the origin cache before the fresh HTML can
// drive a new module graph. localStorage and cookies are untouched (cache directive only).
const APP_SOURCE_BUILD_RECEIPT = 'spaceface-release-build.json';
const APP_SOURCE_BUILD_COOKIE = 'sf-build';
const SOURCE_OVERLAY_SCHEMA = 'spaceface.sourceBaseline.v1';
const SOURCE_OVERLAY_RUNTIME_PATH_POLICY = 'index.html + vendor/three.module.js + src/**/*.{js,json} + scripts/lib/**/*.{js,mjs,cjs} + styles/**/*';
// Probe-only source overlays may pin the complete runtime map (index + src/**/*.js and JSON,
// plus worker mirror modules and explicit asset snapshots). Keep the validator bounded while leaving room for the current
// checkout's measured ~68 MiB map; ordinary launches never use this path. The cap is a sanity
// bound on a request body, not a budget: the runtime map measured 4100 files on 2026-11-29, so
// 4096 began refusing a legitimate full-tree capture.
const SOURCE_OVERLAY_MAX_FILES = 16384;
const SOURCE_OVERLAY_MAX_FILE_BYTES = 8 * 1024 * 1024;
const SOURCE_OVERLAY_MAX_TOTAL_BYTES = 128 * 1024 * 1024;
// The JSON carries base64 plus paths and hashes for each allowed entry.
const SOURCE_OVERLAY_MAX_JSON_BYTES = Math.ceil(SOURCE_OVERLAY_MAX_TOTAL_BYTES / 3) * 4 + 16 * 1024 * 1024;
const SOURCE_OVERLAY_SHA256 = /^[a-f0-9]{64}$/i;

function readAppSourceBuildDigest(root) {
  try {
    const raw = fs.readFileSync(path.join(root, APP_SOURCE_BUILD_RECEIPT), 'utf8');
    const receipt = JSON.parse(raw);
    const digest = receipt && receipt.output && receipt.output.digest;
    return typeof digest === 'string' && /^[0-9a-f]{16,64}$/i.test(digest)
      ? digest.slice(0, 24) : null;
  } catch {
    return null;
  }
}

function requestCookieValue(cookieHeader, name) {
  if (!cookieHeader) return null;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

function normalizeSourceOverlayPath(value) {
  const raw = String(value || '').replace(/\\/g, '/');
  if (!raw || raw.includes('\0') || raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) return null;
  if (raw.split('/').includes('..')) return null;
  const normalized = path.posix.normalize(raw);
  if (normalized === '.' || normalized === '..' || normalized.startsWith('../') || normalized.includes('/../')) return null;
  if (normalized === 'index.html' || normalized === 'vendor/three.module.js' || normalized === 'vendor/three.core.js'
    || normalized.startsWith('src/') || normalized.startsWith('scripts/lib/') || normalized.startsWith('styles/')
    || normalized.startsWith('assets/')) {
    return normalized;
  }
  return null;
}

function isSourceOverlayRuntimePath(relativePath) {
  const filePath = String(relativePath || '').replace(/\\/g, '/');
  if (filePath === 'index.html' || filePath === 'vendor/three.module.js') return true;
  if (filePath.startsWith('src/')) return /\.(?:js|json)$/i.test(filePath);
  if (filePath.startsWith('scripts/lib/')) return /\.(?:js|mjs|cjs)$/i.test(filePath);
  return filePath.startsWith('styles/');
}

function sourceOverlayDigest(entries) {
  const rows = [...entries]
    .map((entry) => `${entry.path}\0${entry.sha256.toLowerCase()}\0${entry.bytes}`)
    .sort();
  return crypto.createHash('sha256').update(rows.join('\0'), 'utf8').digest('hex');
}

function sourceOverlayRequestPath(decodedPath) {
  let raw = String(decodedPath || '/').replace(/\\/g, '/');
  if (raw === '/' || raw === '') return 'index.html';
  const hadTrailingSlash = raw.endsWith('/');
  const normalized = path.posix.normalize(raw);
  if (normalized === '..' || normalized.startsWith('../') || normalized.includes('\0')) return null;
  const relative = normalized.replace(/^\/+/, '');
  if (!relative || relative === '..' || relative.startsWith('../')) return null;
  return hadTrailingSlash ? `${relative.replace(/\/+$/, '')}/index.html` : relative;
}

function loadSourceOverlayManifest(sourceOverlay) {
  if (!sourceOverlay) return null;
  let manifest = sourceOverlay;
  if (typeof sourceOverlay === 'string') {
    const file = path.resolve(sourceOverlay);
    if (fs.statSync(file).size > SOURCE_OVERLAY_MAX_JSON_BYTES) {
      throw new Error('source overlay manifest exceeds the JSON byte limit');
    }
    const text = path.extname(file).toLowerCase() === '.gz'
      ? gunzipSync(fs.readFileSync(file), { maxOutputLength: SOURCE_OVERLAY_MAX_JSON_BYTES }).toString('utf8')
      : fs.readFileSync(file, 'utf8');
    manifest = JSON.parse(text);
  }
  if (!manifest || typeof manifest !== 'object' || manifest.schema !== SOURCE_OVERLAY_SCHEMA) {
    throw new Error(`invalid source overlay manifest schema (expected ${SOURCE_OVERLAY_SCHEMA})`);
  }
  if (!/^[a-f0-9]{40}$/i.test(String(manifest.sourceCommit || ''))) {
    throw new Error('source overlay manifest requires a full frozen sourceCommit');
  }
  if (!Array.isArray(manifest.files) || manifest.files.length < 1 || manifest.files.length > SOURCE_OVERLAY_MAX_FILES) {
    throw new Error(`source overlay manifest files must contain 1..${SOURCE_OVERLAY_MAX_FILES} entries`);
  }
  const assetPins = manifest.assetPins === undefined ? [] : manifest.assetPins;
  if (!Array.isArray(assetPins) || assetPins.length > SOURCE_OVERLAY_MAX_FILES
      || (assetPins.length > 0 && manifest.workingTree !== true)) {
    throw new Error('source overlay asset pins require a bounded working-tree candidate');
  }
  const entries = [];
  const byPath = new Map();
  let totalBytes = 0;
  for (const rawEntry of manifest.files) {
    const relativePath = normalizeSourceOverlayPath(rawEntry && rawEntry.path);
    if (!relativePath) throw new Error(`source overlay path is outside the runtime allowlist: ${rawEntry && rawEntry.path}`);
    if (byPath.has(relativePath)) throw new Error(`source overlay contains duplicate path: ${relativePath}`);
    const encoded = rawEntry && typeof rawEntry.contentBase64 === 'string' ? rawEntry.contentBase64 : '';
    if (!encoded || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) || encoded.length % 4 !== 0) {
      throw new Error(`source overlay contentBase64 is invalid for ${relativePath}`);
    }
    const bytes = Buffer.from(encoded, 'base64');
    if (bytes.length > SOURCE_OVERLAY_MAX_FILE_BYTES) throw new Error(`source overlay file is too large: ${relativePath}`);
    if (Number(rawEntry.bytes) !== bytes.length) throw new Error(`source overlay byte count mismatch: ${relativePath}`);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    if (!SOURCE_OVERLAY_SHA256.test(String(rawEntry.sha256 || '')) || sha256 !== String(rawEntry.sha256).toLowerCase()) {
      throw new Error(`source overlay hash mismatch: ${relativePath}`);
    }
    totalBytes += bytes.length;
    if (totalBytes > SOURCE_OVERLAY_MAX_TOTAL_BYTES) throw new Error('source overlay manifest exceeds the total byte limit');
    const entry = Object.freeze({ path: relativePath, bytes: bytes.length, sha256, body: bytes });
    entries.push(entry);
    byPath.set(relativePath, entry);
  }
  for (const pin of assetPins) {
    const relativePath = normalizeSourceOverlayPath(pin?.path);
    if (!relativePath?.startsWith('assets/') || byPath.has(relativePath)) {
      throw new Error(`invalid or duplicate source overlay asset pin: ${pin?.path}`);
    }
    if (!Number.isSafeInteger(pin.bytes) || pin.bytes < 1 || pin.bytes > SOURCE_OVERLAY_MAX_FILE_BYTES
        || typeof pin.sha256 !== 'string' || !SOURCE_OVERLAY_SHA256.test(pin.sha256)) {
      throw new Error(`invalid source overlay asset pin metadata: ${relativePath}`);
    }
    const entry = Object.freeze({ path: relativePath, bytes: pin.bytes, sha256: pin.sha256.toLowerCase(), assetPin: true });
    entries.push(entry);
    byPath.set(relativePath, entry);
    totalBytes += entry.bytes;
  }
  const digest = sourceOverlayDigest(entries);
  if (String(manifest.sourceOverlayDigest || '').toLowerCase() !== digest) {
    throw new Error('source overlay aggregate digest mismatch');
  }
  const strictRuntimeIsolation = manifest.captureScope === 'all-runtime'
    && manifest.runtimePathPolicy === SOURCE_OVERLAY_RUNTIME_PATH_POLICY;
  const identity = Object.freeze({
    schema: SOURCE_OVERLAY_SCHEMA,
    sourceCommit: String(manifest.sourceCommit).toLowerCase(),
    sourceOverlayDigest: digest,
    fileCount: entries.length,
    totalBytes,
    files: Object.freeze(entries.map(({ path: relativePath, bytes, sha256 }) => ({ path: relativePath, bytes, sha256 }))),
    ...(assetPins.length ? { assetPinCount: assetPins.length } : {}),
    ...(strictRuntimeIsolation ? { strictRuntimeIsolation: true } : {}),
  });
  return Object.freeze({
    entries: byPath,
    identity,
    // An all-runtime manifest is a complete source snapshot. Missing runtime files must not
    // silently fall through to the live checkout, while partial diagnostic overlays keep their
    // existing mixed-source behavior.
    strictRuntime: strictRuntimeIsolation,
  });
}

// A candidate can use the checkout's asset bytes without copying them into its source archive.
// Verify the response buffer itself so an edit, replacement or truncation can't change a served pin.
async function readPinnedAsset(root, file, entry) {
  let handle;
  try {
    const [assetRoot, actualFile] = await Promise.all([fsp.realpath(path.join(root, 'assets')), fsp.realpath(file)]);
    const relative = path.relative(assetRoot, actualFile);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
    handle = await fsp.open(actualFile, 'r');
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size !== entry.bytes) return null;
    const buffer = Buffer.allocUnsafe(entry.bytes + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset !== entry.bytes) return null;
    const body = buffer.subarray(0, offset);
    return crypto.createHash('sha256').update(body).digest('hex') === entry.sha256 ? body : null;
  } catch {
    return null;
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

function devReleaseReceipt(root, sourceOverlayIdentity = null) {
  const strictOverlay = sourceOverlayIdentity?.strictRuntimeIsolation === true;
  const cacheKey = strictOverlay
    ? `${root}\0${sourceOverlayIdentity.sourceCommit}\0${sourceOverlayIdentity.sourceOverlayDigest}`
    : root;
  let receipt = devReleaseReceiptCache.get(cacheKey);
  if (receipt) return receipt;
  receipt = { schema: 'spaceface.releaseBuild.dev.v1', dev: true, output: {} };
  if (strictOverlay) {
    // The source overlay is the code being served. A worktree HEAD or build hash can describe
    // unrelated checkout bytes, so make the existing receipt identify this exact served map.
    receipt.output.digest = sourceOverlayIdentity.sourceOverlayDigest;
    receipt.output.sourceCommit = sourceOverlayIdentity.sourceCommit;
  } else {
    const envHash = String(process.env.SPACEFACE_BUILD_HASH || '').trim().toLowerCase();
    if (/^[0-9a-f]{16,64}$/.test(envHash)) {
      receipt.output.digest = envHash;
    } else {
      try {
        const sha = execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000,
        }).trim().toLowerCase();
        if (/^[0-9a-f]{40}$/.test(sha)) receipt.output.digest = sha;
      } catch { /* not a checkout — serve the empty dev receipt */ }
    }
  }
  devReleaseReceiptCache.set(cacheKey, receipt);
  return receipt;
}

function isAllowedStateChangingRequest(req) {
  const headers = req && req.headers ? req.headers : {};
  const fetchSite = String(headers['sec-fetch-site'] || '')
    .split(',')
    .some((value) => value.trim().toLowerCase() === 'cross-site');
  if (fetchSite) return false;

  // Non-browser capture clients do not send Origin. A present Origin must be an
  // exact HTTP origin for the request's loopback Host; `null` is never trusted.
  if (headers.origin == null) return true;
  if (Array.isArray(headers.origin)) return false;
  const origin = String(headers.origin).trim();
  if (!origin || origin.toLowerCase() === 'null') return false;

  const host = String(headers.host || '').trim();
  if (!isAllowedLoopbackHost(host)) return false;
  try {
    const originUrl = new URL(origin);
    if (originUrl.protocol !== 'http:' || originUrl.username || originUrl.password ||
        originUrl.pathname !== '/' || originUrl.search || originUrl.hash) return false;
    const requestOrigin = new URL(`http://${host}`).origin;
    return originUrl.origin === requestOrigin;
  } catch {
    return false;
  }
}

const AGENT_FEEDBACK_MAX_JSON_BYTES = 24 * 1024 * 1024;
const AGENT_FEEDBACK_PNG_RE = /^data:image\/png;base64,([A-Za-z0-9+/=\r\n]+)$/;

function readJsonlTail(filePath, maxLines = 12) {
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    const lines = text.split(/\r?\n/).filter(Boolean);
    const tail = lines.slice(-Math.max(1, maxLines));
    const parsed = [];
    for (const line of tail) {
      try {
        parsed.push(JSON.parse(line));
      } catch { /* ignore partial/corrupt tail line */ }
    }
    return parsed;
  } catch {
    return [];
  }
}

function defaultSpaceFaceUserDataDir() {
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'SpaceFace');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'SpaceFace');
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'SpaceFace');
}

function readRecentHostLogs() {
  const userData = defaultSpaceFaceUserDataDir();
  const frameRatePath = path.join(userData, 'frame-rate-log.jsonl');
  const freezePath = path.join(userData, 'freeze-log.jsonl');
  const launcherDir = path.join(os.tmpdir(), 'spaceface-launcher');
  let latestLauncherPath = null;
  try {
    const files = fs.readdirSync(launcherDir).filter((f) => f.endsWith('.jsonl')).sort();
    if (files.length) latestLauncherPath = path.join(launcherDir, files[files.length - 1]);
  } catch { /* launcher dir optional */ }
  return {
    frameRateLog: { path: frameRatePath, rows: readJsonlTail(frameRatePath, 10) },
    freezeLog: { path: freezePath, rows: readJsonlTail(freezePath, 10) },
    launcherLog: { path: latestLauncherPath, rows: latestLauncherPath ? readJsonlTail(latestLauncherPath, 15) : [] },
  };
}

function sanitizeFeedbackSlug(raw) {
  const slug = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || 'frame';
}

function formatFeedbackTimestamp(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function fmtCoord(v) {
  return Number.isFinite(Number(v)) ? String(Math.round(Number(v) * 100) / 100) : 'n/a';
}

function formatWorldPoint(pt) {
  if (!pt || !Number.isFinite(Number(pt.x)) || !Number.isFinite(Number(pt.z))) return 'n/a';
  return `(${fmtCoord(pt.x)}, ${fmtCoord(pt.z)})`;
}

function formatNearestEntitiesLines(list) {
  if (!Array.isArray(list) || !list.length) return ['  - Nearest entities: none in range'];
  return list.slice(0, 5).map((e) => {
    const parts = [
      e.name || e.defId || e.type || `entity#${e.id}`,
      e.type ? `type=${e.type}` : null,
      e.defId ? `def=${e.defId}` : null,
      e.factionId ? `faction=${e.factionId}` : null,
      `id=${e.id}`,
      `world=${formatWorldPoint(e.pos)}`,
      Number.isFinite(e.distanceWorld) ? `distWorld=${Math.round(e.distanceWorld)}` : null,
      Number.isFinite(e.distanceScreen) ? `distPx=${Math.round(e.distanceScreen)}` : null,
    ].filter(Boolean);
    return `  - ${parts.join(' | ')}`;
  });
}

function buildAgentFeedbackBrief(packet, paths = {}) {
  const t = (packet && packet.telemetry) || {};
  const annotations = (packet && packet.annotations) || {};
  const notes = Array.isArray(annotations.notes) ? annotations.notes : [];
  const strokes = Array.isArray(annotations.strokes) ? annotations.strokes : [];
  const kind = String(packet?.kind || 'note');
  const summary = String(packet?.summary || '').trim()
    || (notes[0]?.text ? String(notes[0].text).trim().split(/\r?\n/)[0].slice(0, 120) : 'Visual frame annotation');
  const lines = [];

  lines.push(`# Agent Feedback Packet: ${packet?.id || 'capture'}`);
  lines.push('');
  lines.push(`- **Captured:** ${t.capturedAt || new Date().toISOString()}`);
  lines.push(`- **Kind:** \`${kind}\``);
  lines.push(`- **Summary:** ${summary}`);
  if (paths.imagePath) lines.push(`- **Annotated screenshot:** \`${paths.imagePath}\``);
  if (paths.telemetryPath) lines.push(`- **Full telemetry JSON:** \`${paths.telemetryPath}\``);
  lines.push('');

  lines.push('## Player Annotations');
  if (!notes.length && !strokes.length) {
    lines.push('_No marker strokes or text callouts were placed._');
  }
  for (const note of notes) {
    lines.push(`### Note #${note.index ?? '?'}: ${JSON.stringify(String(note.text || '').trim())}`);
    lines.push(`- **Screen:** (${Math.round(note.x || 0)}, ${Math.round(note.y || 0)}) px (norm ${fmtCoord(note.nx)}, ${fmtCoord(note.ny)})`);
    lines.push(`- **World (XZ):** ${formatWorldPoint(note.world)}`);
    if (note.fromPlayer && Number.isFinite(note.fromPlayer.distance)) {
      lines.push(`- **From player:** dist=${Math.round(note.fromPlayer.distance)} wu, dx=${fmtCoord(note.fromPlayer.dx)}, dz=${fmtCoord(note.fromPlayer.dz)}, bearingDeg=${fmtCoord(note.fromPlayer.bearingDeg)}`);
    }
    lines.push(...formatNearestEntitiesLines(note.nearestEntities));
    if (Array.isArray(note.nearestFeatures) && note.nearestFeatures.length) {
      lines.push(`- **Nearest landmarks:** ${note.nearestFeatures.map((f) => `${f.kind}:${f.name || f.id} (${Math.round(f.distanceWorld)} wu)`).join(', ')}`);
    }
    lines.push('');
  }
  for (const stroke of strokes) {
    lines.push(`### Red Marker Stroke #${stroke.index ?? '?'}`);
    lines.push(`- **Screen center:** (${Math.round(stroke.centerScreen?.x || 0)}, ${Math.round(stroke.centerScreen?.y || 0)}) px (${stroke.pointCount || 0} pts)`);
    if (stroke.bboxScreen) {
      lines.push(`- **Screen bbox:** [${Math.round(stroke.bboxScreen.minX)}, ${Math.round(stroke.bboxScreen.minY)}] -> [${Math.round(stroke.bboxScreen.maxX)}, ${Math.round(stroke.bboxScreen.maxY)}]`);
    }
    lines.push(`- **World center (XZ):** ${formatWorldPoint(stroke.centerWorld)}`);
    if (stroke.fromPlayer && Number.isFinite(stroke.fromPlayer.distance)) {
      lines.push(`- **From player:** dist=${Math.round(stroke.fromPlayer.distance)} wu, dx=${fmtCoord(stroke.fromPlayer.dx)}, dz=${fmtCoord(stroke.fromPlayer.dz)}, bearingDeg=${fmtCoord(stroke.fromPlayer.bearingDeg)}`);
    }
    lines.push(...formatNearestEntitiesLines(stroke.nearestEntities));
    lines.push('');
  }

  lines.push('## Game State & Camera');
  lines.push(`- **Mode / Screen:** mode=\`${t.mode || 'unknown'}\`, activeScreen=\`${t.ui?.activeScreen || 'none'}\`, screenStack=\`${JSON.stringify(t.ui?.screenStack || [])}\`, docked=${t.ui?.docked === true ? (t.ui?.dockedStationId || 'yes') : 'no'}`);
  if (t.run && t.run.kind && t.run.phase !== 'inactive') {
    lines.push(`- **Run:** kind=\`${t.run.kind}\`, phase=\`${t.run.phase}\`, arena=\`${t.run.arenaId || 'n/a'}\`, wave=${t.run.wave ?? 'n/a'}, score=${t.run.score ?? 'n/a'}`);
  }
  lines.push(`- **Sim:** tick=${t.sim?.tick ?? 'n/a'}, simTime=${fmtCoord(t.sim?.simTime)}s, lane=\`${t.sim?.simLane || 'n/a'}\`, timeScaleBeforeFreeze=${fmtCoord(t.sim?.timeScaleBeforeFreeze)}`);
  if (t.sector) {
    lines.push(`- **Sector:** \`${t.sector.id || 'none'}\` (${t.sector.name || 'unnamed'}), coordSchema=\`${t.sector.coordinateSchema || 'n/a'}\`, frameOrigin=${formatWorldPoint(t.sector.frameOrigin)}`);
  }
  if (t.camera) {
    const corners = t.camera.viewportWorldCorners || {};
    lines.push(`- **Camera:** zoom=${fmtCoord(t.camera.zoom)}, tilt=${fmtCoord(t.camera.tilt)}, fov=${fmtCoord(t.camera.fov)}, view=\`${t.camera.steeringView || 'default'}\`, centerWorld=${formatWorldPoint(corners.center)}`);
    if (corners.topLeft && corners.bottomRight) {
      lines.push(`- **Visible World Corners:** TL=${formatWorldPoint(corners.topLeft)}, TR=${formatWorldPoint(corners.topRight)}, BL=${formatWorldPoint(corners.bottomLeft)}, BR=${formatWorldPoint(corners.bottomRight)}`);
    }
  }
  if (t.player) {
    const p = t.player;
    lines.push(`- **Player:** id=${p.entityId}, ship=\`${p.defId || 'unknown'}\`, pos=${formatWorldPoint(p.pos)}, speed=${fmtCoord(p.speed)}, rot=${fmtCoord(p.rot)}, hp=${fmtCoord(p.hp)}/${fmtCoord(p.maxHp)}, shield=${fmtCoord(p.shield)}/${fmtCoord(p.maxShield)}, fuel=${fmtCoord(p.fuel)}, credits=${p.credits ?? 'n/a'}, targetId=${p.targetId ?? 'none'}`);
    if (Array.isArray(p.activeMissions) && p.activeMissions.length) {
      lines.push(`- **Active Missions:** ${p.activeMissions.map((m) => `${m.id || m.type} (${m.title || m.type})`).join('; ')}`);
    }
  }
  lines.push('');

  if (Array.isArray(t.codePointers) && t.codePointers.length) {
    lines.push('## Likely Code Entrypoints');
    for (const ptr of t.codePointers) lines.push(`- \`${ptr}\``);
    lines.push('');
  }

  const events = Array.isArray(t.recentEvents) ? t.recentEvents.slice(-25) : [];
  if (events.length) {
    lines.push(`## Recent Events (last ${events.length})`);
    for (const ev of events) {
      const payloadText = ev.data ? JSON.stringify(ev.data).slice(0, 180) : '';
      lines.push(`- [${fmtCoord(ev.simTime)}s] \`${ev.type}\` ${payloadText}`);
    }
    lines.push('');
  }

  const witnessVerdict = t.recentWitness?.verdict;
  const witnessSamples = Array.isArray(t.recentWitness?.samples) ? t.recentWitness.samples.slice(-6) : [];
  if (witnessVerdict || witnessSamples.length) {
    lines.push('## Performance & Witness (Last Few Seconds)');
    if (witnessVerdict) {
      lines.push(`- **Verdict:** ok=${witnessVerdict.ok} — ${witnessVerdict.summary || witnessVerdict.next || ''}`);
    }
    for (const s of witnessSamples) {
      lines.push(`- [tick ${s.tick}, sim ${fmtCoord(s.simTime)}s] pos=(${fmtCoord(s.posX)}, ${fmtCoord(s.posZ)}) speed=${fmtCoord(s.speed)} drawCalls=${s.drawCalls} simMs=${fmtCoord(s.simMs)} renderMs=${fmtCoord(s.renderMs)} hitch=${!!s.hitch}`);
    }
    lines.push('');
  }

  const errors = Array.isArray(t.recentErrors) ? t.recentErrors : [];
  const consoleRows = Array.isArray(t.recentConsole) ? t.recentConsole.slice(-15) : [];
  if (errors.length || consoleRows.length) {
    lines.push('## Recent Errors & Console');
    for (const e of errors.slice(-10)) {
      lines.push(`- [error] ${e.label || 'runtime'}: ${e.message || ''}`);
    }
    for (const c of consoleRows) {
      lines.push(`- [${c.level || 'log'}] ${c.text || ''}`);
    }
    lines.push('');
  }

  const hostLogs = t.hostLogs || {};
  const freezeRows = Array.isArray(hostLogs.freezeLog?.rows) ? hostLogs.freezeLog.rows.slice(-5) : [];
  const fpsRows = Array.isArray(hostLogs.frameRateLog?.rows) ? hostLogs.frameRateLog.rows.slice(-5) : [];
  if (freezeRows.length || fpsRows.length) {
    lines.push('## Host Logs Tail');
    for (const r of fpsRows) {
      if (r.kind === 'session-start') continue;
      lines.push(`- [frame-rate] fps=${r.fps} p50=${r.p50}ms p95=${r.p95}ms worst=${r.worst}ms world=${r.world} scale=${r.scale}`);
    }
    for (const r of freezeRows) {
      if (r.kind === 'session-start') continue;
      lines.push(`- [freeze-log] ${r.at || ''} kind=${r.kind || 'hold'} ${String(r.message || '').slice(0, 200)}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

function readRequestBodyBounded(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        const err = new Error('Payload too large');
        err.statusCode = 413;
        fail(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', fail);
  });
}

async function handleAgentFeedbackCapture(req, res, devCapturePage) {
  if (!isAllowedStateChangingRequest(req)) {
    req.resume();
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }
  req.resume();
  if (typeof devCapturePage !== 'function') {
    const body = JSON.stringify({ ok: false, reason: 'no-native-capture' });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
    return;
  }
  try {
    const pngBuffer = await devCapturePage();
    if (!Buffer.isBuffer(pngBuffer) || pngBuffer.length === 0) {
      const body = JSON.stringify({ ok: false, reason: 'capture-empty' });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(body);
      return;
    }
    const body = JSON.stringify({
      ok: true,
      source: 'electron-capturePage',
      dataUrl: `data:image/png;base64,${pngBuffer.toString('base64')}`,
    });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch (err) {
    const body = JSON.stringify({ ok: false, reason: err && err.message ? err.message : 'capture-failed' });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
  }
}

async function handleAgentFeedbackSave(req, res, { root }) {
  if (!isAllowedStateChangingRequest(req)) {
    req.resume();
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }
  let raw;
  try {
    raw = await readRequestBodyBounded(req, AGENT_FEEDBACK_MAX_JSON_BYTES);
  } catch (err) {
    const status = err && err.statusCode === 413 ? 413 : 400;
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: err && err.message ? err.message : 'bad body' }));
    return;
  }
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'invalid JSON' }));
    return;
  }
  const dataUrl = payload && typeof payload.annotatedPngDataUrl === 'string' ? payload.annotatedPngDataUrl.trim() : '';
  const pngMatch = AGENT_FEEDBACK_PNG_RE.exec(dataUrl);
  if (!pngMatch) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'annotatedPngDataUrl must be a PNG data URL' }));
    return;
  }
  const pngBytes = Buffer.from(pngMatch[1].replace(/\s+/g, ''), 'base64');
  if (!pngBytes.length) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'empty PNG payload' }));
    return;
  }

  const telemetry = payload.telemetry && typeof payload.telemetry === 'object' ? { ...payload.telemetry } : {};
  telemetry.hostLogs = readRecentHostLogs();

  const annotations = payload.annotations && typeof payload.annotations === 'object' ? payload.annotations : {};
  const notes = Array.isArray(annotations.notes) ? annotations.notes : [];
  const kind = typeof payload.kind === 'string' && payload.kind.trim() ? payload.kind.trim().slice(0, 32) : 'note';
  const summary = typeof payload.summary === 'string' ? payload.summary.trim().slice(0, 240) : '';
  const slugSource = summary || (notes[0] && notes[0].text) || kind || 'frame';
  const slug = sanitizeFeedbackSlug(slugSource);
  const stamp = formatFeedbackTimestamp(new Date());
  const folderName = `${stamp}_${slug}`;

  const feedbackRoot = path.join(root, 'agent-feedback');
  const targetDir = path.join(feedbackRoot, folderName);
  if (!isInsideRoot(feedbackRoot, root) || !isInsideRoot(targetDir, root)) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'Forbidden' }));
    return;
  }

  const relDir = `agent-feedback/${folderName}`;
  const imageRel = `${relDir}/annotated.png`;
  const telemetryRel = `${relDir}/telemetry.json`;
  const briefRel = `${relDir}/brief.md`;
  const packet = {
    schema: 'spaceface.agentFeedbackPacket.v1',
    id: folderName,
    kind,
    summary,
    annotations,
    telemetry,
    files: {
      image: imageRel,
      telemetry: telemetryRel,
      brief: briefRel,
    },
  };
  const briefText = buildAgentFeedbackBrief(packet, {
    imagePath: imageRel,
    telemetryPath: telemetryRel,
    briefPath: briefRel,
  });
  const packetJson = JSON.stringify(packet, null, 2);

  await fsp.mkdir(targetDir, { recursive: true });
  await Promise.all([
    fsp.writeFile(path.join(targetDir, 'annotated.png'), pngBytes),
    fsp.writeFile(path.join(targetDir, 'telemetry.json'), packetJson, 'utf8'),
    fsp.writeFile(path.join(targetDir, 'brief.md'), briefText, 'utf8'),
    fsp.writeFile(path.join(feedbackRoot, 'latest.png'), pngBytes),
    fsp.writeFile(path.join(feedbackRoot, 'latest.json'), packetJson, 'utf8'),
    fsp.writeFile(path.join(feedbackRoot, 'latest.md'), briefText, 'utf8'),
  ]);
  const indexEntry = JSON.stringify({
    id: folderName,
    capturedAt: telemetry.capturedAt || new Date().toISOString(),
    kind,
    summary: summary || (notes[0]?.text ? String(notes[0].text).trim().slice(0, 120) : ''),
    mode: telemetry.mode || null,
    sectorId: telemetry.sector?.id || null,
    noteCount: notes.length,
    strokeCount: Array.isArray(annotations.strokes) ? annotations.strokes.length : 0,
    relDir,
    briefPath: briefRel,
    imagePath: imageRel,
    telemetryPath: telemetryRel,
  });
  await fsp.appendFile(path.join(feedbackRoot, 'index.jsonl'), `${indexEntry}\n`, 'utf8');

  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({
    ok: true,
    id: folderName,
    relDir,
    absDir: targetDir,
    briefPath: briefRel,
    imagePath: imageRel,
    telemetryPath: telemetryRel,
    latestBriefPath: 'agent-feedback/latest.md',
  }));
}

/**
 * Create the canonical SpaceFace static game server.
 *
 * @param {object} opts
 * @param {string} opts.root            Absolute filesystem root to serve.
 * @param {boolean} [opts.async=true]   Use async filesystem metadata reads (required by Electron).
 * @param {Array}  [opts.extraRoutes]   Extra route handlers: [{ test(req), stateChanging?, handle(req, res, ctx) }].
 *                                      State-changing routes opt into the request-origin policy.
 *                                      Used by the browser server for /__shot, etc.
 * @param {string} [opts.playerStoreDir] Shared Browser/Electron save directory. Omitted in tests
 *                                      and isolated evidence so player slots stay untouched.
 * @param {string} [opts.userContentDir] Mounted user content ("mods") directory (PQ-172.00).
 *                                      When set, each index.html serve carries the scanned mod
 *                                      payload inline so src/data merges it at module-eval time.
 *                                      Omitted → the game boots with no mods mounted.
 * @param {string|object} [opts.sourceOverlay] Optional probe-only immutable source manifest. Only
 *                                      index.html, vendor/three.module.js, src/**, scripts/lib/**
 *                                      styles/** and assets/** entries are eligible.
 * @param {boolean} [opts.appSourceImmutable] Pin packaged app source when the served root has a valid release receipt.
 * @param {object} [opts.devSimWorkerBundleProvider] Explicit source-dev-only provider for the
 *                                      canonical whole-sim worker URL; ignored for overlays or
 *                                      immutable app-source routes.
 * @returns {http.Server}               An http.Server (not yet listening).
 */
function createGameServer(opts) {
  const root = path.resolve(opts.root);
  const useAsync = opts.async !== false;
  const extraRoutes = attachPlayerStore(opts);
  const userContentDir = opts.userContentDir ? path.resolve(opts.userContentDir) : null;
  const sourceOverlay = loadSourceOverlayManifest(opts.sourceOverlay || opts.sourceOverlayManifest);
  // Cross-origin isolation: every byte this server sends is same-origin loopback,
  // so COOP same-origin + COEP credentialless are free — they unlock full-resolution
  // performance.now() (~100µs clamped otherwise), SharedArrayBuffer (the built phase-14
  // sim-worker transport), and measureUserAgentSpecificMemory.
  const staticHeaders = Object.freeze({
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'credentialless',
    ...(opts.staticHeaders || {}),
  });
  const staticHeadersByPath = Object.fromEntries(Object.entries(opts.staticHeadersByPath || {})
    .map(([key, headers]) => [String(key).replace(/\\/g, '/').replace(/^\//, ''), Object.freeze({ ...headers })]));
  const devDiagnostics = opts.devDiagnostics !== false;
  const devCapturePage = devDiagnostics && typeof opts.devCapturePage === 'function' ? opts.devCapturePage : null;
  const devFreshnessPayload = makeFreshnessTracker(root, { async: useAsync });
  const packagedAppSource = opts.appSourceImmutable === true;
  const appSourceBuildDigest = packagedAppSource
    ? readAppSourceBuildDigest(root)
    : null;
  const devSimWorkerBundleProvider = !sourceOverlay && !packagedAppSource
    ? opts.devSimWorkerBundleProvider || null
    : null;
  const appSourceIndexHeaders = (requestHeaders) => {
    if (!appSourceBuildDigest) return {};
    const headers = {
      'Set-Cookie': `${APP_SOURCE_BUILD_COOKIE}=${appSourceBuildDigest}; Max-Age=31536000; Path=/; SameSite=Strict`,
    };
    // A cookie naming a DIFFERENT build means this client's HTTP cache may still hold the
    // previous build's pinned module bytes. A first launch (no cookie) has nothing stale to
    // clear — emitting Clear-Site-Data there would only evict useful early entries.
    const seen = requestCookieValue(requestHeaders && requestHeaders.cookie, APP_SOURCE_BUILD_COOKIE);
    if (seen != null && seen !== appSourceBuildDigest) headers['Clear-Site-Data'] = '"cache"';
    return headers;
  };

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method || 'GET';
      const url = req.url || '/';

      // DNS-rebinding defense for the loopback save store and source tree.
      if (!isAllowedLoopbackHost(req.headers && req.headers.host)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden');
        return;
      }

      // Malformed percent-encoding is a bad request, not an internal error. A 500 here
      // leaked `URI malformed` (and any later throw message) through the outer catch.
      const decodedPath = decodeRequestPath(url);
      if (decodedPath == null) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('400 Bad Request');
        return;
      }

      // Extra routes first (e.g. browser /__shot screenshot sink).
      for (const route of extraRoutes) {
        if (route.test && route.test(method, url)) {
          if (route.stateChanging && !isAllowedStateChangingRequest(req)) {
            req.resume();
            res.writeHead(403, { 'Content-Type': 'text/plain' });
            res.end('Forbidden');
            return;
          }
          return await route.handle(req, res, { root });
        }
      }

      // Minimal shell liveness probe. This deliberately carries no build, source, or gameplay
      // state: Electron uses it only to distinguish another SpaceFace instance from an unrelated
      // process that owns the stable save-origin port.
      if (method === 'GET' && url.startsWith('/__spaceface_health')) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ app: 'SpaceFace', route: '/' }));
        return;
      }

      // Dev freshness diagnostics are available to the source server only. A packaged build must
      // not disclose source-tree timestamps or carry a dev reload surface.
      if (devDiagnostics && method === 'GET' && url.startsWith('/__dev_freshness')) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(await devFreshnessPayload()));
        return;
      }

      if (devDiagnostics && method === 'POST' && url.startsWith('/__agent_feedback/capture')) {
        await handleAgentFeedbackCapture(req, res, devCapturePage);
        return;
      }

      if (devDiagnostics && method === 'POST' && url.startsWith('/__agent_feedback/save')) {
        await handleAgentFeedbackSave(req, res, { root });
        return;
      }

      // Historical performance baselines may pin a small, explicitly owned source set. This
      // read-only identity endpoint lets a probe bind its receipt to the bytes the server loaded;
      // it is absent on ordinary launches and never exposes source contents.
      if (sourceOverlay && method === 'GET' && url.startsWith('/__source_overlay_identity')) {
        const body = JSON.stringify(sourceOverlay.identity);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Length': Buffer.byteLength(body),
          'X-SpaceFace-Source-Overlay-Digest': sourceOverlay.identity.sourceOverlayDigest,
        });
        res.end(body);
        return;
      }

      // Static file serving. URL paths are POSIX; Windows must not treat `\` or `C:` as roots.
      const requestHeaders = req.headers || {};
      let file = resolveContainedFile(root, decodedPath);
      if (!file) { res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Forbidden'); return; }

      const overlayPath = sourceOverlayRequestPath(decodedPath);
      const overlayEntry = overlayPath ? sourceOverlay?.entries.get(overlayPath) : null;
      // A native module worker has no document import map. Request its source
      // graph using the original module paths with a query selecting worker
      // resolution. The computed recipe import opts into the same graph.
      if ((method === 'GET' || method === 'HEAD') && url.includes('?')
          && new URLSearchParams(url.slice(url.indexOf('?') + 1)).get(PICTURE_MODULE_QUERY) === '1') {
        const indexEntry = sourceOverlay?.entries.get('index.html');
        if (packagedAppSource || !overlayPath || !isPictureModulePath(overlayPath)
            || (sourceOverlay?.strictRuntime && (!indexEntry || (!overlayEntry && isSourceOverlayRuntimePath(overlayPath))))) {
          res.writeHead(404, { ...staticHeaders, 'Cache-Control': 'no-store' });
          res.end('Not Found');
          return;
        }
        let source;
        let html;
        try {
          [source, html] = await Promise.all([
            overlayEntry?.body?.toString('utf8') ?? fsp.readFile(file, 'utf8'),
            indexEntry?.body?.toString('utf8') ?? fsp.readFile(path.join(root, 'index.html'), 'utf8'),
          ]);
        } catch (error) {
          if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR' && error.code !== 'EISDIR') throw error;
          res.writeHead(404, { ...staticHeaders, 'Cache-Control': 'no-store' });
          res.end('Not Found');
          return;
        }
        let body;
        try {
          body = Buffer.from(rewritePictureModule(source, overlayPath, readPictureImportMap(html)), 'utf8');
        } catch (error) {
          console.error('[picture-worker] Could not resolve the source module %s: %s', overlayPath, error.message);
          res.writeHead(500, { ...staticHeaders, 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Picture worker source module could not be resolved');
          return;
        }
        const etag = `"sf-picture-${crypto.createHash('sha256').update(body).digest('hex')}"`;
        const headers = {
          ...staticHeaders,
          ...(staticHeadersByPath[overlayPath] || {}),
          'Cache-Control': sourceOverlay ? 'no-store' : 'no-cache',
          'Content-Type': MIME[path.extname(overlayPath).toLowerCase()],
          'ETag': etag,
        };
        if (sourceOverlay) headers['X-SpaceFace-Source-Overlay-Digest'] = sourceOverlay.identity.sourceOverlayDigest;
        const notModified = !sourceOverlay && ifNoneMatchSatisfied(requestHeaders['if-none-match'], etag);
        res.writeHead(notModified ? 304 : 200, headers);
        res.end(notModified || method === 'HEAD' ? undefined : body);
        return;
      }
      if (overlayEntry) {
        const body = overlayEntry.assetPin ? await readPinnedAsset(root, file, overlayEntry) : overlayEntry.body;
        if (body === null) {
          res.writeHead(412, { ...staticHeaders, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end('Asset no longer matches the validation candidate');
          return;
        }
        const contentType = MIME[path.extname(overlayEntry.path).toLowerCase()] || 'application/octet-stream';
        const video = contentType.startsWith('video/');
        const range = video && method === 'GET' && !requestHeaders['if-range']
          ? parseVideoByteRange(requestHeaders.range, body.length) : null;
        const headers = {
          ...staticHeaders,
          ...(staticHeadersByPath[overlayEntry.path] || {}),
          'Cache-Control': 'no-store',
          'Content-Length': body.length,
          'Content-Type': contentType,
          'ETag': `"sf-source-${overlayEntry.sha256}"`,
          'X-SpaceFace-Source-Overlay-Digest': sourceOverlay.identity.sourceOverlayDigest,
          'X-SpaceFace-Source-File-Sha256': overlayEntry.sha256,
        };
        if (video) headers['Accept-Ranges'] = 'bytes';
        if (range === false) {
          res.writeHead(416, { ...headers, 'Content-Range': `bytes */${body.length}`, 'Content-Length': 0 });
          res.end();
        } else if (range) {
          headers['Content-Range'] = `bytes ${range.start}-${range.end}/${body.length}`;
          headers['Content-Length'] = range.end - range.start + 1;
          res.writeHead(206, headers);
          res.end(body.subarray(range.start, range.end + 1));
        } else {
          res.writeHead(200, headers);
          res.end(method === 'HEAD' ? undefined : body);
        }
        return;
      }

      if (sourceOverlay?.strictRuntime && overlayPath && isSourceOverlayRuntimePath(overlayPath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end('Not Found');
        return;
      }

      // The opt-in development bundle occupies only the canonical sim-worker URL. It is
      // generated from current source in memory; overlays and immutable/pinned routes above
      // retain their exact bytes. A failed current build is an explicit error, never a stale or
      // retail fallback.
      if (devSimWorkerBundleProvider
          && decodedPath === '/src/core/wholeSimBrowserWorker.js'
          && (method === 'GET' || method === 'HEAD')) {
        let bundle;
        try {
          bundle = await devSimWorkerBundleProvider.getBundle();
          if (!bundle || !Buffer.isBuffer(bundle.bytes)
              || !/^[a-f0-9]{64}$/i.test(String(bundle.digest || ''))) {
            throw new Error('dev worker bundle provider returned an invalid current artifact');
          }
        } catch (error) {
          console.error('[dev-sim-worker] current bundle unavailable:', error && (error.stack || error.message) || String(error));
          const body = Buffer.from('503 Dev sim worker bundle unavailable', 'utf8');
          res.writeHead(503, {
            ...staticHeaders,
            ...(staticHeadersByPath['src/core/wholeSimBrowserWorker.js'] || {}),
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Length': body.length,
          });
          res.end(body);
          return;
        }
        const digest = String(bundle.digest).toLowerCase();
        const headers = {
          ...staticHeaders,
          ...(staticHeadersByPath['src/core/wholeSimBrowserWorker.js'] || {}),
          'Content-Type': 'text/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Length': bundle.bytes.length,
          'ETag': `"sf-dev-sim-${digest}"`,
          'X-SpaceFace-Dev-Sim-Worker-Digest': digest,
        };
        res.writeHead(200, headers);
        if (method === 'HEAD') res.end();
        else res.end(bundle.bytes);
        return;
      }

      // Packaged builds place the release receipt at the served root; a dev tree keeps it under
      // build/web/. Serve the generated bytes at the packaged URL so the version label and any
      // receipt consumers resolve one path on both hosts.
      if (decodedPath === `/${APP_SOURCE_BUILD_RECEIPT}`) {
        if (sourceOverlay?.strictRuntime) {
          const body = JSON.stringify(devReleaseReceipt(root, sourceOverlay.identity));
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
          res.end(body);
          return;
        }
        let resolvedReceipt = false;
        const devBuildReceipt = packagedAppSource
          ? null : resolveContainedFile(root, `/build/web/${APP_SOURCE_BUILD_RECEIPT}`);
        if (devBuildReceipt) {
          try {
            const devBuildStats = useAsync ? await fsp.stat(devBuildReceipt) : fs.statSync(devBuildReceipt);
            if (devBuildStats.isFile()) { file = devBuildReceipt; resolvedReceipt = true; }
          } catch { /* fall through to the root path */ }
        }
        if (!resolvedReceipt) {
          try { resolvedReceipt = (useAsync ? await fsp.stat(file) : fs.statSync(file)).isFile(); } catch { /* absent */ }
        }
        // The menu asks for this receipt on every boot. A dev/worktree serve has no packaged
        // file, and a bare 404 is a console error on a first-class URL — answer with the dev
        // identity instead. Ordinary development uses SPACEFACE_BUILD_HASH, then git HEAD for
        // the served root; a strict overlay uses its frozen source identity instead.
        if (!resolvedReceipt) {
          const body = JSON.stringify(devReleaseReceipt(root, sourceOverlay?.identity));
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
          res.end(body);
          return;
        }
      }

      let stats;
      try { stats = useAsync ? await fsp.stat(file) : fs.statSync(file); }
      catch { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('404 Not Found'); return; }

      if (stats.isDirectory()) {
        file = path.join(file, 'index.html');
        if (!isInsideRoot(file, root)) { res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Forbidden'); return; }
        try { stats = useAsync ? await fsp.stat(file) : fs.statSync(file); }
        catch { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('404 Not Found'); return; }
      }
      if (!isInsideRoot(file, root)) { res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Forbidden'); return; }

      const relativePath = path.relative(root, file).split(path.sep).join('/');

      // User content ("mods") injection — PQ-172.00. index.html is served with the scanned mod
      // payload inline as a synchronous classic script ahead of the module graph, because data
      // modules and their consumers snapshot definitions during ES module evaluation — a runtime
      // fetch would arrive after every consumer froze its view. The payload is user-installed
      // state, not file state, so this serve bypasses the mtime etag/304 path (a dropped mod must
      // take effect on the next reload even when index.html itself is unchanged).
      if (userContentDir && relativePath === 'index.html') {
        let html;
        try {
          html = useAsync ? await fsp.readFile(file, 'utf8') : fs.readFileSync(file, 'utf8');
        } catch {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('404 Not Found');
          return;
        }
        const script = `<script>${buildUserContentScript(userContentDir)}</script>`;
        const moduleTag = html.search(/<script\s+type=["']?module/i);
        html = moduleTag >= 0
          ? html.slice(0, moduleTag) + script + '\n    ' + html.slice(moduleTag)
          : html.replace(/<\/head>/i, `    ${script}\n  </head>`);
        const body = Buffer.from(html, 'utf8');
        res.writeHead(200, {
          ...staticHeaders,
          ...(staticHeadersByPath[relativePath] || {}),
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Length': body.length,
          ...appSourceIndexHeaders(requestHeaders),
        });
        res.end(body);
        return;
      }

      // Digest-keyed index.html when app source is pinned: a matched source tag means the
      // client's module cache holds THIS build's bytes and can answer every immutable hit;
      // a mismatched one means last-build bytes — clear before the fresh document runs.
      if (appSourceBuildDigest && relativePath === 'index.html') {
        const headers = {
          ...staticHeaders,
          ...(staticHeadersByPath[relativePath] || {}),
          'Cache-Control': 'no-cache',
          'ETag': `"sfb-${appSourceBuildDigest}"`,
          'Content-Type': 'text/html; charset=utf-8',
          ...appSourceIndexHeaders(requestHeaders),
        };
        if (ifNoneMatchSatisfied(requestHeaders['if-none-match'] || requestHeaders['If-None-Match'], headers.ETag)) {
          res.writeHead(304, headers);
          res.end();
          return;
        }
        headers['Content-Length'] = stats.size;
        res.writeHead(200, headers);
        fs.createReadStream(file).on('error', (error) => res.destroy(error)).pipe(res);
        return;
      }

      const cache = resolveStaticCacheHeaders(relativePath, stats, requestHeaders, {
        appSourceImmutable: appSourceBuildDigest != null,
      });
      const contentType = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      const video = contentType.startsWith('video/');
      const headers = {
        ...staticHeaders,
        ...(staticHeadersByPath[relativePath] || {}),
        ...cache.headers,
        'Content-Type': contentType,
      };
      if (video) headers['Accept-Ranges'] = 'bytes';
      if (cache.notModified) {
        res.writeHead(304, headers);
        res.end();
        return;
      }
      // The server's stat-based validators do not guarantee an If-Range match.
      const range = video && method === 'GET' && !requestHeaders['if-range']
        ? parseVideoByteRange(requestHeaders.range, stats.size) : null;
      if (range === false) {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${stats.size}`, 'Content-Length': 0 });
        res.end();
        return;
      }
      const mutableText = cache.cacheControl === 'no-cache'
        && /\.(?:html?|[cm]?js|css|json|map|svg)$/i.test(relativePath);
      if (range) {
        headers['Content-Range'] = `bytes ${range.start}-${range.end}/${stats.size}`;
        headers['Content-Length'] = range.end - range.start + 1;
      } else if (!mutableText) {
        headers['Content-Length'] = stats.size;
      }
      res.writeHead(range ? 206 : 200, headers);
      if (video && method === 'HEAD') { res.end(); return; }
      // GLBs routinely carry tens of megabytes of embedded KTX2 data. A whole-file read stages a
      // second copy in the server heap and, in packaged Electron, synchronously blocks the main
      // process while ASAR materializes it. Stream the identical bytes so transport can overlap
      // decode and neither launcher creates an avoidable admission/GC spike.
      const stream = fs.createReadStream(file, range || undefined).on('error', (error) => res.destroy(error));
      if (video) res.once('close', () => stream.destroy());
      stream.pipe(res);
    } catch (err) {
      const badUrl = err instanceof URIError || (err && err.code === 'ERR_UNESCAPED_CHARACTERS');
      try {
        res.writeHead(badUrl ? 400 : 500, { 'Content-Type': 'text/plain' });
        res.end(badUrl ? '400 Bad Request' : '500');
      } catch { /* response already sent */ }
    }
  });

  return server;
}

module.exports = {
  MIME,
  DEV_FRESHNESS_ROOTS,
  createGameServer,
  isInsideRoot,
  isAllowedLoopbackHost,
  isAllowedStateChangingRequest,
  decodeRequestPath,
  resolveContainedFile,
  normalizeSourceOverlayPath,
  SOURCE_OVERLAY_MAX_FILES,
  SOURCE_OVERLAY_MAX_FILE_BYTES,
  SOURCE_OVERLAY_MAX_TOTAL_BYTES,
  SOURCE_OVERLAY_MAX_JSON_BYTES,
  sourceOverlayDigest,
  loadSourceOverlayManifest,
  maxMtimeMsSync,
  maxMtimeMsAsync,
  buildAgentFeedbackBrief,
  readRecentHostLogs,
};

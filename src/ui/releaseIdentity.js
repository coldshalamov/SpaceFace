import { CREDITS } from '../data/credits.js';

/** Version/build identity shared by title, pause and failure reporting. */
export function leftoverVersionToken(payload) {
  if (!payload || typeof payload.version !== 'string') return '';
  return payload.version.trim();
}

export function leftoverBuildToken(payload) {
  if (!payload || typeof payload.build !== 'string') return '';
  return payload.build.trim();
}

/** The diagnostic identity includes the release hash when the host has one. */
export function leftoverVersionLabel(payload) {
  const version = leftoverVersionToken(payload);
  if (!version) return 'SpaceFace';
  const build = leftoverBuildToken(payload);
  return 'SpaceFace v' + version + (build ? ' · ' + build : '');
}

/** Player-facing version line. The build hash remains available in its title attribute. */
export function leftoverVersionDisplay(payload) {
  const version = leftoverVersionToken(payload);
  if (!version) return 'SpaceFace';
  return 'SpaceFace v' + version;
}

export function applyLeftoverVersionText(target, payload) {
  if (!target) return '';
  const version = leftoverVersionToken(payload);
  if (!version) return target.textContent || '';
  const label = leftoverVersionDisplay(payload);
  target.textContent = label;
  target.title = leftoverVersionLabel(payload);
  return label;
}

// The release receipt lists every shipped file (well over a megabyte of JSON). The only thing read
// from it is the 12-character build hash, and that only ever appears in the version line's hover
// title and in a diagnostics report. So no screen fetches it to paint: the visible line comes from
// bundled credits, and the hash is read once, the first time it is actually asked for (a mouse or
// pen hovering the line, keyboard focus on it, or a report being built). 'no-cache' revalidates
// against the host instead of re-downloading, so a repeat visit costs a 304, never a stale hash.
const RELEASE_RECEIPT_URL = 'spaceface-release-build.json';
const RELEASE_RECEIPT_FETCH = Object.freeze({ cache: 'no-cache' });
const REVEAL_EVENTS = Object.freeze(['pointerenter', 'focus']);
let versionPayloadPromise = null;
let versionPayloadResolved = null;
let armedTargets = new WeakSet();

/** Test seam: the resolved payload is session-cached so screens never refetch per mount. */
export function resetLeftoverVersionCache() {
  versionPayloadPromise = null;
  versionPayloadResolved = null;
  armedTargets = new WeakSet();
}

function bundledLeftoverVersionPayload() {
  return { version: leftoverVersionToken(CREDITS), build: '' };
}

function leftoverShell() {
  const shell = globalThis.window && globalThis.window.spacefaceShell;
  return shell && typeof shell.buildInfo === 'function' ? shell : null;
}

/** The full identity: the desktop shell's answer, else the release receipt, else bundled credits. */
export function loadLeftoverVersionPayload() {
  if (!versionPayloadPromise) {
    const pending = resolveLeftoverVersionPayload().then((payload) => {
      if (versionPayloadPromise === pending) versionPayloadResolved = payload;
      return payload;
    });
    versionPayloadPromise = pending;
  }
  return versionPayloadPromise;
}

async function resolveLeftoverVersionPayload() {
  const base = bundledLeftoverVersionPayload();
  try {
    const shell = leftoverShell();
    if (shell) {
      const info = await shell.buildInfo();
      const build = leftoverBuildToken(info);
      if (build) return { version: leftoverVersionToken(info) || base.version, build: build.slice(0, 32) };
    }
  } catch (e) {}
  try {
    if (typeof fetch === 'function') {
      // Keep this document-root-relative: packaged builds serve the receipt beside index.html.
      // import.meta.url would resolve under /src/ui and change the packaged lookup path.
      const res = await fetch(RELEASE_RECEIPT_URL, RELEASE_RECEIPT_FETCH);
      if (res && res.ok) {
        const receiptData = await res.json();
        const digest = receiptData && receiptData.output && receiptData.output.digest;
        if (typeof digest === 'string' && /^[0-9a-f]{16,64}$/i.test(digest)) {
          return { ...base, build: digest.slice(0, 12) };
        }
      }
    }
  } catch (e) {}
  return base;
}

function paintResolvedLeftoverVersion(target, stillCurrent) {
  return loadLeftoverVersionPayload().then((payload) => {
    if (typeof stillCurrent === 'function' && !stillCurrent(target)) return '';
    return applyLeftoverVersionText(target, payload);
  });
}

// Wait for the first real ask on this line. A finger never sees a title tooltip, so a tap on a touch
// screen is not one: the pointer's own type decides, not the device.
function armLeftoverBuildReveal(target, stillCurrent) {
  if (armedTargets.has(target) || typeof target.addEventListener !== 'function') return;
  armedTargets.add(target);
  const reveal = (event) => {
    if (event && event.pointerType === 'touch') return;
    if (typeof target.removeEventListener === 'function') {
      for (const type of REVEAL_EVENTS) target.removeEventListener(type, reveal);
    }
    void paintResolvedLeftoverVersion(target, stillCurrent);
  };
  for (const type of REVEAL_EVENTS) target.addEventListener(type, reveal);
}

/**
 * Paint the version line now from what is already known (bundled credits, or the identity once it
 * has been resolved). The desktop shell answers over IPC with no download, so its build hash is
 * painted straight away; on the web the receipt waits for the line to be hovered or focused.
 * Resolves to the painted display label.
 */
export function paintLeftoverVersion(target, stillCurrent) {
  if (!target) return Promise.resolve('');
  if (versionPayloadResolved) return Promise.resolve(applyLeftoverVersionText(target, versionPayloadResolved));
  const label = applyLeftoverVersionText(target, bundledLeftoverVersionPayload());
  // Already being read (another screen's line was hovered, or a report asked): share that read.
  if (versionPayloadPromise || leftoverShell()) return paintResolvedLeftoverVersion(target, stillCurrent);
  armLeftoverBuildReveal(target, stillCurrent);
  return Promise.resolve(label);
}

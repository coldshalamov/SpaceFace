// THE render-path switch (SF_RENDER_PATH). One switch, five per-track defaults.
//
// Values: "legacy" | "lean". Anything else, or nothing set, resolves to "default", which means
// "each track uses its own default": a track keeps one constant in a file it owns (A
// TRANSPORT_LEAN_DEFAULT, B BODIES_LEAN_DEFAULT, C PASSES_LEAN_DEFAULT, D PRESENTATION_LEAN_DEFAULT,
// E EFFECTS_LEAN_DEFAULT) and branches on leanEnabled(ITS_DEFAULT). A cutover flips only that
// track's constant, so SF_RENDER_PATH=legacy still forces every track legacy for an A/B, and
// SF_RENDER_PATH=lean forces every track lean before any default flips.
//
// Sources, first defined wins (an empty string counts as not defined):
//   1. URL search param SF_RENDER_PATH            (?SF_RENDER_PATH=lean)
//   2. globalThis.__sfRfx.renderPath              (probes set this in an init script)
//   3. localStorage "sf.renderPath"               (guarded: absent in workers, may throw)
//   4. process.env.SF_RENDER_PATH                 (node tools, headless replays, Electron main)
//   5. setRenderPathFromInit(value)               (a worker receives the main lane's value in init)
// The first defined source decides; a garbage value there resolves to "default" (it does not fall
// through to a later source), so a typo is visible as "default" rather than silently overridden.
//
// Pure: no THREE, no DOM writes. Resolves once per realm and memoises.

export const RENDER_PATH_VALUES = Object.freeze(['legacy', 'lean']);
export const RENDER_PATH_DEFAULT = 'default';
export const RENDER_PATH_PARAM = 'SF_RENDER_PATH';
export const RENDER_PATH_STORAGE_KEY = 'sf.renderPath';

let memo = null;
let initValue;

function defined(value) {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  return text ? text : undefined;
}

function fromUrl(root) {
  try {
    const search = root.location?.search;
    if (typeof search !== 'string' || !search) return undefined;
    return defined(new URLSearchParams(search).get(RENDER_PATH_PARAM));
  } catch {
    return undefined;
  }
}

function fromRfx(root) {
  try {
    return defined(root.__sfRfx?.renderPath);
  } catch {
    return undefined;
  }
}

function fromStorage(root) {
  try {
    const storage = root.localStorage;
    if (!storage || typeof storage.getItem !== 'function') return undefined;
    return defined(storage.getItem(RENDER_PATH_STORAGE_KEY));
  } catch {
    return undefined;
  }
}

function fromEnv(root) {
  try {
    return defined(root.process?.env?.[RENDER_PATH_PARAM]);
  } catch {
    return undefined;
  }
}

/** Normalise any raw value to "legacy" | "lean" | "default" (exact, lower-case match after trimming). */
export function normalizeRenderPath(value) {
  const text = defined(value);
  if (text === undefined) return RENDER_PATH_DEFAULT;
  return RENDER_PATH_VALUES.includes(text) ? text : RENDER_PATH_DEFAULT;
}

/** Resolve the switch from the realm's sources without memoising (exported for tests and tools). */
export function resolveRenderPath(root = globalThis) {
  const raw = fromUrl(root) ?? fromRfx(root) ?? fromStorage(root) ?? fromEnv(root) ?? defined(initValue);
  return normalizeRenderPath(raw);
}

/** "legacy" | "lean" | "default", resolved once per realm. */
export function renderPathMode() {
  if (memo === null) memo = resolveRenderPath(globalThis);
  return memo;
}

/**
 * The one branch every track takes: true when the lean path runs.
 * "lean" forces true, "legacy" forces false, "default" follows the track's own constant.
 */
export function leanEnabled(trackDefault) {
  const mode = renderPathMode();
  if (mode === 'lean') return true;
  if (mode === 'legacy') return false;
  return trackDefault === true;
}

/** The resolved string the main lane sends to the sim worker in its init message. */
export function renderPathForWorker() {
  return renderPathMode();
}

/**
 * A worker calls this with the value it received in its init message. It is the last source, so
 * anything the worker realm sets itself still wins. Clears the memo so a read made before init
 * does not stick.
 */
export function setRenderPathFromInit(value) {
  initValue = value;
  memo = null;
  return renderPathMode();
}

/** Tests only: forget the memo and any init value. */
export function resetRenderPathForTests() {
  memo = null;
  initValue = undefined;
}

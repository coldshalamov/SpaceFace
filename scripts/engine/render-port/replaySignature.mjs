// Pure R1 post-stage replay signature (no DOM/Node/browser globals).
export const REPLAY_SIGNATURE_SCHEMA = 'spaceface.replaySignature.v1';
const ok = (c, m) => { if (!c) throw new Error(`replay capture: ${m}`); };
const ord = (a, b) => typeof a === 'number' && typeof b === 'number' ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
const mat = (a) => Array.isArray(a) && a.length === 16 && a.every(Number.isFinite);
const canon = (v) => v && typeof v === 'object'
  ? Array.isArray(v) ? v.map((x) => canon(x === undefined ? null : x)) : Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, canon(v[k])]))
  : typeof v === 'number' ? (Number.isFinite(v) ? (Object.is(v, -0) ? 0 : v) : String(v)) : v;
const hash = (s) => { let h = 0xcbf29ce484222325n; for (let i = 0; i < s.length; i++) h = ((h ^ BigInt(s.charCodeAt(i))) * 0x100000001b3n) & 0xffffffffffffffffn; return h.toString(16).padStart(16, '0'); };
export function buildReplaySignature(cap) {
  ok(cap && typeof cap === 'object', 'missing capture');
  ok(cap.settled === true && cap.mode !== 'loading' && cap.loading !== true, 'loading frames');
  ok(!cap.gpuErrors?.length, 'GPU errors');
  const { b, dim: d, cam: c, draw: dr } = cap, m = cap.mats, x = cap.meshes;
  ok(b?.initialized === true && typeof b.kind === 'string' && b.kind.trim() && !/^(none|uninitialized|unknown)$/i.test(b.kind), 'uninitialized backend');
  ok(typeof cap.dev === 'string' && cap.dev.trim(), 'missing device');
  ok(dr?.submittedFrame === true && dr.calls > 0, 'missing draw');
  ok(Number.isFinite(cap.exp) && d && Number.isFinite(d.width) && d.width > 0 && Number.isFinite(d.height) && d.height > 0
    && cap.view && cap.inp && typeof cap.inp === 'object' && !Array.isArray(cap.inp)
    && Array.isArray(cap.obs) && cap.obs.every((o) => o && o.id != null && Object.hasOwn(o, 'generation'))
    && Array.isArray(m) && m.every((z) => typeof z === 'string') && Array.isArray(x) && x.every((z) => typeof z === 'string')
    && cap.clk && typeof cap.clk === 'object' && c && [c.p, c.v, c.w].every(mat), 'missing capture fields');
  const objects = cap.obs.slice().sort((a, b2) => ord(a.id, b2.id) || ord(a.generation, b2.generation));
  const canonical = canon({ backend: { kind: b.kind, api: b.api ?? null, initialized: true }, device: cap.dev, view: cap.view, exposure: cap.exp, dimensions: d, inputs: cap.inp,
    camera: { projectionMatrix: c.p, matrixWorldInverse: c.v, matrixWorld: c.w }, objects, materials: [...new Set(m)].sort(), meshes: [...new Set(x)].sort(),
    animationClock: cap.clk, tick: cap.tick, simTime: cap.simTime, seed: cap.seed, draw: dr });
  return { schema: REPLAY_SIGNATURE_SCHEMA, hash: hash(JSON.stringify(canonical)), canonical };
}
function diff(a, b, p = '') {
  if (a === b) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const k = Array.isArray(a) && Array.isArray(b) ? [...Array(Math.max(a.length, b.length)).keys()] : [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    for (const x of k) { const r = diff(a[x], b[x], typeof x === 'number' ? `${p}[${x}]` : p ? `${p}.${x}` : x); if (r) return r; }
    return null;
  }
  return { path: p || '(root)', expected: a ?? null, actual: b ?? null };
}
export function firstReplayMismatch(a, b) {
  if (a?.hash && a.hash === b?.hash) return null;
  return diff(a?.canonical ?? {}, b?.canonical ?? {}) ?? { path: '(hash)', expected: a?.hash ?? null, actual: b?.hash ?? null };
}
export function compareReplaySignatures(a, b) {
  ok(a?.schema === REPLAY_SIGNATURE_SCHEMA && b?.schema === REPLAY_SIGNATURE_SCHEMA
    && typeof a.hash === 'string' && typeof b.hash === 'string', 'invalid schema');
  return { equal: a.hash === b.hash, firstMismatch: a.hash === b.hash ? null : firstReplayMismatch(a, b) };
}

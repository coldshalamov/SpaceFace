// One battle table in Blood memory. JavaScript sees the same numbers through typed views; nothing is copied per
// body. Every block is allocated once here and the memory never grows, so the views stay valid for good.
//
// The page compiles and verifies the module; the worker or Node preloads it, which makes the lane's one world. Its
// host takes the transform columns from it before it makes game state and drops the world at shutdown. The entity
// transforms, bullet flight and the light table all live in it.
import * as L from './battleLayout.js';
import { stoneWords } from './stoneDeck.js';
import { compilePhysicsAsset, PHYSICS_ASSETS } from '../physicsModules.js';

export const BATTLE_CAPS = Object.freeze({ bodies: 4096, outside: 2048, shots: 4096, zones: 512, events: 8192, picture: 4096, kinds: 128, cols: 128 });

// What the core writes before it stops (Blood 0.0.25): code, expression, function hash, 0.
const TRAPS = { 1: 'integer overflow', 2: 'division by zero', 3: 'shift out of bounds', 4: 'index out of bounds', 9: 'assertion failed' };

export function createBattleCore(module, caps = BATTLE_CAPS) {
  const x = new WebAssembly.Instance(module, {}).exports;
  x.__wasm_call_ctors?.();
  const items = caps.bodies + caps.outside;
  const sizes = {
    h: L.H_LEN, f: L.F_LEN, b: L.B_COLS * caps.bodies, u: L.U_COLS * caps.bodies, k: L.K_W * caps.kinds,
    o: L.O_COLS * caps.outside + stoneWords, q: L.Q_COLS * caps.shots, z: L.Z_W * caps.zones, e: L.E_W * caps.events,
    g: caps.cols * caps.cols + 2 + items * 2 + caps.outside + caps.bodies + L.SOL_COLS * L.SOL_COLS + 1 + L.SOL_CAP
      + L.ROUTE_HEAD + L.ROUTE_COLS * caps.cols * caps.cols, c: L.C_COLS * items + L.FLOW_W * (2 * caps.cols) ** 2, p: L.P_W * caps.picture + L.PS_W * caps.shots,
  };
  const ints = new Set(['h', 'u', 'g']);
  const at = {};
  for (const [key, n] of Object.entries(sizes)) {
    at[key] = x.blood_alloc(n * 4, 16) >>> 0;
    if (!at[key]) throw new Error(`battle: no memory for block ${key}`);
  }
  // The fb_* blocks, each in its own type. Allocated with the rest, before any view: an allocation may grow memory.
  const full = {};
  const fullShared = [];
  const blocks = [['x', Float64Array, L.FULL_XF_COLS * L.FULL_XF_CAP], ['w', Float64Array, L.FULL_W_LEN]].map(([key, View, n]) => {
    const ptr = x.blood_alloc(n * View.BYTES_PER_ELEMENT, 16) >>> 0;
    if (!ptr) throw new Error(`battle: no memory for block ${key}`);
    fullShared.push(ptr, n);
    return [key, View, ptr, n];
  });
  const buffer = x.memory.buffer;
  for (const [key, View, ptr, n] of blocks) full[key] = new View(buffer, ptr, n).fill(0);
  const world = { caps, memory: x.memory, exports: x, full };
  const args = [];
  for (const [key, n] of Object.entries(sizes)) {
    world[key] = ints.has(key) ? new Uint32Array(buffer, at[key], n) : new Float32Array(buffer, at[key], n);
    world[key].fill(0);
    args.push(at[key], n);
  }
  const { h } = world;
  h[L.H_BCAP] = caps.bodies; h[L.H_OCAP] = caps.outside; h[L.H_QCAP] = caps.shots; h[L.H_ZCAP] = caps.zones;
  h[L.H_ECAP] = caps.events; h[L.H_PCAP] = caps.picture; h[L.H_KCAP] = caps.kinds; h[L.H_COLS] = caps.cols;
  /** One view per column: world.body.X[i], world.mark.CLASS[i], world.shot.Q_X[i], world.out.O_X[i]. */
  const columns = (block, names, stride) => Object.fromEntries(names.map((name) => [name, block.subarray(L[name] * stride, (L[name] + 1) * stride)]));
  world.body = columns(world.b, ['X', 'Z', 'VX', 'VZ', 'HX', 'HZ', 'AX', 'AZ', 'RAD', 'INVM', 'HULL', 'HULLMAX', 'SHIELD', 'TUMBLE', 'SPIN', 'TURNED',
    'BURN', 'HEAT', 'COLD', 'COOL', 'CLOCK', 'PLAN', 'TELEX', 'TELEZ', 'LIFE', 'CREDIT', 'FLUNG', 'SEED', 'EXTRA', 'WISHX', 'WISHZ',
    'FIREAGE', 'ZAX', 'ZAZ', 'ZHURT', 'SORE', 'MIRE', 'THRUST', 'SWELL', 'FUSE', 'TOLD', 'BUDGET', 'BTIMER', 'PANIC', 'KNOT',
    'AGGR', 'GRIEF', 'MPX', 'MPZ', 'GRX', 'GRZ', 'RALLY', 'CHAN', 'CHANSER'], caps.bodies);
  world.mark = columns(world.u, ['KIND', 'CLASS', 'GEN', 'SERIAL', 'FLAGS', 'PHASE', 'CAUSE', 'LINK', 'SKIN', 'TEAM', 'NEXT', 'WARD', 'OWNERID', 'SQUAD'], caps.bodies);
  world.shot = columns(world.q, Object.keys(L).filter((n) => /^Q_(?!COLS)/.test(n)), caps.shots);
  world.out = columns(world.o, Object.keys(L).filter((n) => /^O_(?!COLS)/.test(n)), caps.outside);
  // An export takes its shared blocks, then its own scalars. WebAssembly drops extra arguments in silence, so
  // the count is checked once here instead of being trusted at every call.
  const doors = (prefix, shared) => Object.fromEntries(Object.entries(x).filter(([name]) => name.startsWith(prefix)).map(([name, fn]) => {
    const extra = fn.length - shared.length;
    if (extra < 0) throw new Error(`battle: ${name} does not take the shared blocks`);
    return [name.slice(prefix.length), (...own) => {
      if (own.length !== extra) throw new Error(`battle: ${name} needs ${extra} numbers, got ${own.length}`);
      try { return fn(...shared, ...own); } catch (error) { throw explain(error, name); }
    }];
  }));
  const trapRecord = new Uint32Array(buffer, x.__blood_last_trap_ptr(), 4);
  /** Say which pass stopped, why and when. The same error goes on, because its stack holds the wasm frames. */
  function explain(error, name) {
    if (!(error instanceof WebAssembly.RuntimeError)) return error;
    // A fault the engine finds itself, such as a read outside memory, leaves no record.
    const [code, expression, hash] = trapRecord;
    const why = code ? `${TRAPS[code] ?? `trap ${code}`} (expression ${expression} of function ${hash.toString(16)})` : error.message;
    trapRecord.fill(0);
    const said = error.message;
    error.message = `battle: ${name} stopped at tick ${h[L.H_TICK]} with ${h[L.H_BLIVE]} live rows: ${why}`;
    error.stack = error.stack.replace(said, error.message);
    return error;
  }
  world.call = doors('bt_', args);
  full.call = doors('fb_', fullShared);
  const column = (at) => full.w.subarray(at, at + L.FULL_FLY_CAP);
  /** Bullet flight columns and their pass: run(count, steps, substeps, h). */
  world.fly = { x: column(L.FULL_W_FLY_X), z: column(L.FULL_W_FLY_Z), vx: column(L.FULL_W_FLY_VX), vz: column(L.FULL_W_FLY_VZ),
    capacity: L.FULL_FLY_CAP, run: full.call.fly };
  let claimed = false;
  /** The entity transform columns as TransformTable options, handed out once: two states cannot share them. */
  world.claimTransformColumns = () => {
    if (claimed) throw new Error('battle: transform columns already claimed');
    claimed = true;
    return { capacity: L.FULL_XF_CAP, buffer, byteOffset: full.x.byteOffset };
  };
  /** Slots found by the last bt_disc call: the answer area is caps.bodies long (layout.blood g_solid). */
  world.found = world.g.subarray(caps.cols * caps.cols + 2 + items * 2 + caps.outside,
    caps.cols * caps.cols + 2 + items * 2 + caps.outside + caps.bodies);
  /**
   * Read everything that has happened, in order, once. A listener may hurt more bodies while this runs: those rows
   * join the end of the same list and are read too.
   */
  world.drain = (visit) => {
    const { e } = world;
    let i = 0;
    for (; i < h[L.H_EN]; i++) { const at = i * L.E_W; visit(e[at], e[at + 1], e[at + 2], e[at + 3], e[at + 4], e[at + 5], e[at + 6], e[at + 7], e[at + 8], e[at + 9], e[at + 10], e[at + 11]); }
    h[L.H_EN] = 0;
    return i;
  };
  /** Times along the line for the bodies of the last bt_line, same order as world.found. */
  world.times = world.f.subarray(L.F_LINE, L.F_LINE + L.LINE_MAX);
  world.bytes = x.memory.buffer.byteLength;
  return world;
}

let laneModule = null;
let lanePromise = null;
let laneWorld = null;

/**
 * Load the lane's one world. The module is compiled once per realm and kept (worker init passes the page's verified
 * one); the world lasts from here until its host releases it, and the next call after that makes a new one.
 */
export function preloadBattleCore(compiledModule) {
  if (!lanePromise) {
    // All waiters see the original failure. The next boot can retry.
    const attempt = (async () => {
      const module = compiledModule ?? laneModule ?? await compilePhysicsAsset(PHYSICS_ASSETS.battle);
      if (!(module instanceof WebAssembly.Module)) throw new TypeError('Expected compiled battle module');
      laneModule = module;
      return createBattleCore(module);
    })().then(
      (world) => { if (lanePromise === attempt) laneWorld = world; return world; },
      (error) => { if (lanePromise === attempt) lanePromise = null; throw error; },
    );
    lanePromise = attempt;
  }
  return lanePromise;
}

/** The lane's world if it is loaded, else null. Never makes one. Synchronous for hot paths. */
export function laneBattle() { return laneWorld; }

/**
 * Drop the lane's world with its host. Only the world named is dropped: a host that never took one, or a late
 * shutdown after a newer world was made, takes nothing.
 */
export function releaseLaneBattle(world) { if (world && laneWorld === world) laneWorld = lanePromise = null; }

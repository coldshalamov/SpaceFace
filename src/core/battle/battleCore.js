// One battle table in Blood memory. JavaScript sees the same numbers through typed views; nothing is copied per
// body. Every block is allocated once here and the memory never grows, so the views stay valid for good.
//
// Loads like crowdCore/loader.js: the page compiles and verifies the module, the worker or Node preloads it, and the
// table's memory is only allocated when something first asks for a world.
import * as L from './battleLayout.js';
import { compilePhysicsAsset, PHYSICS_ASSETS } from '../physicsModules.js';

export const BATTLE_CAPS = Object.freeze({ bodies: 4096, outside: 2048, shots: 4096, zones: 128, events: 8192, picture: 4096, kinds: 128, cols: 128 });

export function createBattleCore(module, caps = BATTLE_CAPS) {
  const x = new WebAssembly.Instance(module, {}).exports;
  x.__wasm_call_ctors?.();
  const items = caps.bodies + caps.outside;
  const sizes = {
    h: L.H_LEN, f: L.F_LEN, b: L.B_COLS * caps.bodies, u: L.U_COLS * caps.bodies, k: L.K_W * caps.kinds,
    o: L.O_COLS * caps.outside, q: L.Q_COLS * caps.shots, z: L.Z_W * caps.zones, e: L.E_W * caps.events,
    g: caps.cols * caps.cols + 2 + items * 2 + caps.outside + caps.bodies + L.SOL_COLS * L.SOL_COLS + 1 + L.SOL_CAP, c: L.C_COLS * items, p: L.P_W * caps.picture + L.PS_W * caps.shots,
  };
  const ints = new Set(['h', 'u', 'g']);
  const at = {};
  for (const [key, n] of Object.entries(sizes)) {
    at[key] = x.blood_alloc(n * 4, 16) >>> 0;
    if (!at[key]) throw new Error(`battle: no memory for block ${key}`);
  }
  const buffer = x.memory.buffer;
  const world = { caps, memory: x.memory, exports: x };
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
  // An export takes the twelve blocks, then its own scalars. WebAssembly drops extra arguments in silence, so
  // the count is checked once here instead of being trusted at every call.
  world.call = {};
  for (const [name, fn] of Object.entries(x)) {
    if (!name.startsWith('bt_')) continue;
    const extra = fn.length - args.length;
    if (extra < 0) throw new Error(`battle: ${name} does not take the shared blocks`);
    world.call[name.slice(3)] = (...own) => {
      if (own.length !== extra) throw new Error(`battle: ${name} needs ${extra} numbers, got ${own.length}`);
      return fn(...args, ...own);
    };
  }
  /** Slots found by the last bt_disc call. */
  world.found = world.g.subarray(caps.cols * caps.cols + 2 + items * 2 + caps.outside);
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
  /** Times along the line for the bodies of the last bt_sweep_many, same order as world.found. */
  world.times = world.f.subarray(L.F_SWEPT, L.F_SWEPT + 32);
  world.bytes = x.memory.buffer.byteLength;
  return world;
}

let laneModule = null;
let laneModulePromise = null;
let laneWorld = null;

/** Compile once per realm (worker init passes the page's verified module). No table memory is taken here. */
export function preloadBattleCore(compiledModule) {
  if (!laneModulePromise) {
    // All waiters see the original failure. The next boot can retry.
    const attempt = (async () => {
      const module = compiledModule ?? await compilePhysicsAsset(PHYSICS_ASSETS.battle);
      if (!(module instanceof WebAssembly.Module)) throw new TypeError('Expected compiled battle module');
      return module;
    })().then(
      (module) => { if (laneModulePromise === attempt) laneModule = module; return module; },
      (error) => { if (laneModulePromise === attempt) laneModulePromise = null; throw error; },
    );
    laneModulePromise = attempt;
  }
  return laneModulePromise;
}

/** The lane's one battle world, made on first use; null until the module has loaded. Synchronous for hot paths. */
export function laneBattle() {
  if (!laneWorld && laneModule) laneWorld = createBattleCore(laneModule);
  return laneWorld;
}

/** Drop the table with its run. The compiled module stays. A retired host passes false and takes nothing. */
export function releaseLaneBattle(owner = true) { if (owner) laneWorld = null; }

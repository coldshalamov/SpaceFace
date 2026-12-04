// Loads the committed crowd_core.wasm (no Rust needed) and exposes typed-array views onto its columns.
// Works in Node, browsers and workers. The core allocates everything in cc_init and never grows
// memory afterwards (assert memoryBytes() unchanged), so every view stays valid for the life of the
// instance. The game plane is x/z; y is height and the core never touches it.
//
// Tables: 0 ships, 1 rocks, 2 bullets, 3 pickups, 4 hits, 5 deaths, 6 transform table.
// Transform slots are allocated here (xfAlloc/xfFree), then handed to a family add. A family row
// never owns the transform slot.

export const FAMILY_SHIP = 0;
export const FAMILY_ROCK = 1;
export const FAMILY_BULLET = 2;
export const FAMILY_PICKUP = 3;
export const FLAG_CONTINUE = 1;
export const FLAG_SKIP_SHIPS = 2;
export const FLAG_SKIP_ROCKS = 4;
export const FLAG_LIMITED = 8;
export const DEATH_HIT = 1;
export const DEATH_TTL = 2;
export const DEATH_LIMIT_RETIRE = 3;
export const DEATH_LIMIT_END = 4;
export const NO_FAMILY = 255;
const XF_COLUMNS = 10;

const WASM_URL = new URL('./crowd_core.wasm', import.meta.url);

export async function readWasmBytes() {
  if (typeof process !== 'undefined' && process.versions && process.versions.node) {
    const spec = 'node:fs/promises';
    const fs = await import(/* @vite-ignore */ spec);
    return fs.readFile(WASM_URL);
  }
  const res = await fetch(WASM_URL);
  return new Uint8Array(await res.arrayBuffer());
}

const DEFAULTS = {
  maxXf: 16384, maxShips: 128, maxRocks: 512, maxBullets: 4096, maxPickups: 1024, maxHits: 4096,
  maxCellEntries: 65536, originX: -2000, originZ: -2000, cell: 100, cols: 40, rows: 40,
};

export async function loadCrowdCore(config = {}, bytes = null) {
  const cfg = { ...DEFAULTS, ...config };
  const { instance } = await WebAssembly.instantiate(bytes || await readWasmBytes(), {});
  const x = instance.exports;
  x.cc_init(cfg.maxXf, cfg.maxShips, cfg.maxRocks, cfg.maxBullets, cfg.maxPickups, cfg.maxHits,
    cfg.maxCellEntries, cfg.originX, cfg.originZ, cfg.cell, cfg.cols, cfg.rows);
  const buf = x.memory.buffer;
  const f64 = (t, c, n) => new Float64Array(buf, x.cc_ptr(t, c), n);
  const i32 = (t, c, n) => new Int32Array(buf, x.cc_ptr(t, c), n);
  const u32 = (t, c, n) => new Uint32Array(buf, x.cc_ptr(t, c), n);
  const u8 = (t, c, n) => new Uint8Array(buf, x.cc_ptr(t, c), n);
  const fam = (t, n) => ({
    xf: u32(t, 0, n), r: f64(t, 1, n), cat: u32(t, 2, n), mask: u32(t, 3, n),
    next: i32(t, 4, n), prev: i32(t, 5, n), live: u8(t, 6, n), gen: u32(t, 7, n),
  });
  const nb = cfg.maxBullets, nh = cfg.maxHits, np = cfg.maxPickups, nx = cfg.maxXf;
  const nd = nb + np;
  const xfCap = x.cc_xf_capacity();
  const xfCol = (c) => x.cc_xf_col(c);
  const view = (c) => new Float64Array(buf, xfCol(c), xfCap);
  const core = {
    config: cfg,
    memory: x.memory,
    memoryBytes: x.cc_memory_bytes,   // constant after init: nothing allocates during play
    ships: fam(0, cfg.maxShips),
    rocks: fam(1, cfg.maxRocks),
    bullets: {
      ...fam(2, nb), life: f64(2, 8, nb), owner: f64(2, 9, nb), flags: u32(2, 10, nb),
      spawnX: f64(2, 11, nb), spawnZ: f64(2, 12, nb), maxDist: f64(2, 13, nb),
    },
    pickups: { ...fam(3, np), life: f64(3, 8, np), kind: u32(3, 9, np) },
    hits: {
      bulletXf: u32(4, 0, nh), targetXf: u32(4, 1, nh), family: u32(4, 2, nh),
      t: f64(4, 3, nh), x: f64(4, 4, nh), z: f64(4, 5, nh), nx: f64(4, 6, nh), nz: f64(4, 7, nh),
    },
    deaths: { xf: u32(5, 0, nd), family: u32(5, 1, nd), reason: u32(5, 2, nd) },
    xf: {
      capacity: xfCap,
      byteOffset: xfCol(0),
      next: i32(6, 0, nx), prev: i32(6, 1, nx), live: u8(6, 2, nx),
      family: u8(6, 3, nx), row: u32(6, 4, nx), gen: u32(6, 5, nx),
    },
    /** Float64Array views of the universal transform columns (the memory the core writes). */
    transformColumns() {
      return {
        capacity: xfCap, byteOffset: xfCol(0), buffer: buf,
        pos: { x: view(0), y: view(1), z: view(2) },
        prevPos: { x: view(3), y: view(4), z: view(5) },
        vel: { x: view(6), y: view(7), z: view(8) },
        entityIds: view(9),
      };
    },
    /** Projectile flight scratch columns (x, z, vx, vz) and the kernel: cc_fly_batch(count, steps, substeps, h). */
    fly: { x: f64(7, 0, nb), z: f64(7, 1, nb), vx: f64(7, 2, nb), vz: f64(7, 3, nb), capacity: nb, run: x.cc_fly_batch },
    xfAlloc: x.cc_xf_alloc, xfFree: x.cc_xf_free,
    addShip: x.cc_ship_add, removeShip: x.cc_ship_remove,           // (xf, r, cat, mask) -> row
    addRock: x.cc_rock_add, removeRock: x.cc_rock_remove,
    addPickup: x.cc_pickup_add, removePickup: x.cc_pickup_remove,   // (xf, r, life, kind)
    // (xf, owner, r, life, flags, cat, mask, spawnX, spawnZ, maxDist) -> row
    addBullet: x.cc_bullet_add, removeBullet: x.cc_bullet_remove,
    setIntegrate: x.cc_set_integrate,   // (table, on)
    reset: x.cc_reset,                  // empty every table in place; views stay valid
    step: x.cc_step,                    // (dt) -> hit count
    count: x.cc_count, head: x.cc_head, tail: x.cc_tail, high: x.cc_high,
  };
  return core;
}

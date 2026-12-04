// Loads the committed crowd_core.wasm (no Rust needed) and exposes typed-array views onto its columns.
// Works in Node, browsers and workers. The core allocates everything in init; memory never grows
// afterwards, so the views stay valid for the life of the instance.
// Table ids: 0 ships, 1 rocks, 2 bullets, 3 hits.

export const FAMILY_SHIP = 0;
export const FAMILY_ROCK = 1;
export const FLAG_PIERCE = 1;
export const FLAG_SKIP_SHIPS = 2;
export const FLAG_SKIP_ROCKS = 4;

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
  maxShips: 128, maxRocks: 512, maxBullets: 4096, maxHits: 4096, maxCellEntries: 65536,
  originX: -2000, originY: -2000, cell: 100, cols: 40, rows: 40,
};

export async function loadCrowdCore(config = {}, bytes = null) {
  const cfg = { ...DEFAULTS, ...config };
  const { instance } = await WebAssembly.instantiate(bytes || await readWasmBytes(), {});
  const x = instance.exports;
  x.cc_init(cfg.maxShips, cfg.maxRocks, cfg.maxBullets, cfg.maxHits, cfg.maxCellEntries,
    cfg.originX, cfg.originY, cfg.cell, cfg.cols, cfg.rows);
  const buf = x.memory.buffer;
  const f64 = (t, c, n) => new Float64Array(buf, x.cc_ptr(t, c), n);
  const u32 = (t, c, n) => new Uint32Array(buf, x.cc_ptr(t, c), n);
  const u8 = (t, c, n) => new Uint8Array(buf, x.cc_ptr(t, c), n);
  const bodies = (t, n) => ({
    id: u32(t, 0, n), gen: u32(t, 1, n), x: f64(t, 2, n), y: f64(t, 3, n),
    vx: f64(t, 4, n), vy: f64(t, 5, n), r: f64(t, 6, n), alive: u8(t, 7, n),
  });
  const nb = cfg.maxBullets, nh = cfg.maxHits;
  return {
    config: cfg,
    memory: x.memory,
    ships: bodies(0, cfg.maxShips),
    rocks: bodies(1, cfg.maxRocks),
    bullets: {
      id: u32(2, 0, nb), gen: u32(2, 1, nb), x: f64(2, 2, nb), y: f64(2, 3, nb),
      vx: f64(2, 4, nb), vy: f64(2, 5, nb), r: f64(2, 6, nb), life: f64(2, 7, nb),
      owner: u32(2, 8, nb), flags: u32(2, 9, nb), alive: u8(2, 10, nb),
    },
    hits: {
      bulletId: u32(3, 0, nh), family: u32(3, 1, nh), targetId: u32(3, 2, nh), targetSlot: u32(3, 3, nh),
      t: f64(3, 4, nh), x: f64(3, 5, nh), y: f64(3, 6, nh),
    },
    addShip: x.cc_ship_add, removeShip: x.cc_ship_remove,
    addRock: x.cc_rock_add, removeRock: x.cc_rock_remove,
    spawnBullet: x.cc_bullet_spawn, killBullet: x.cc_bullet_kill,
    step: x.cc_step,            // (dt) -> hit count
    count: x.cc_count,          // (table) -> live entities
    high: x.cc_high,            // (table) -> iterate 0..high skipping dead
  };
}

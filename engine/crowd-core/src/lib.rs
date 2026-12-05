//! crowd-core: ONE universal transform table, family tables on top of it, one uniform grid per
//! step, bullets as data.
//!
//! Transform table (the memory `src/core/transformTable.js` views, no copy)
//! * One contiguous block of 10 f64 columns of `capacity` entries each, in exactly the order
//!   `TransformTable` carves them: pos.x pos.y pos.z | prevPos.x prevPos.y prevPos.z |
//!   vel.x vel.y vel.z | entityId. The game's ground plane is x/z (y is height); the core only
//!   reads/writes x and z of pos/prevPos/vel, y is left to JS.
//! * Slot rule = TransformTable's: a freed slot is reused lowest-first (min-heap), fresh slots
//!   come from a rising high-water mark. Iteration is a spawn-order intrusive list
//!   (append on alloc, O(1) unlink on free), never slot index. Every slot also gets a monotone
//!   spawn sequence number, the tie-break that stands in for "first in entity-list order".
//! * Everything is allocated in `cc_init`; step/add/remove never allocate, so linear memory
//!   never grows during play and JS typed-array views never detach. Overflow is an `assert!`
//!   (a trap in wasm, since panic = abort). `cc_init` may be called once.
//! * In the game there is ONE instance per lane (src/core/crowdCore/loader.js preloadLaneCore,
//!   LANE_CORE_CONFIG sized for ENTITY_TRANSFORM_CAPACITY): its transform table IS state.transforms
//!   (coreTransformTable.js), so slot choice, spawn order and the f64 columns must stay exactly
//!   TransformTable's. A JS table taking the slots over rebuilds the allocator from `high` and
//!   `live` alone (every non-live slot below `high` is free, the next fresh slot is `high`).
//!
//! Family tables (ships, rocks, bullets, pickups) hold a transform slot index plus family
//! columns, and iterate in the family's own spawn order (same Order rule as the transform table).
//! A family row never owns the transform slot: JS allocates it (`cc_xf_alloc`), hands it to the
//! family add, and frees it (`cc_xf_free`) when the entity leaves.
//!
//! Step order (matches the production tick): prevPos <- pos (`|| 0` like SimVector3.copy), then
//! pos += vel*dt on x and z for every integrating family (ships, rocks, pickups, bullets), then
//! rebuild the grid (counting sort) from the NEW target positions, then per bullet in spawn order:
//! sweep segment prevPos -> pos (physics.js sweepProjectiles) -> limit clip
//! (projectileSweepLimitInto) -> nearest hit (segmentCircleHitInto, strict `<`, ties to the
//! earlier-spawned target) -> write-back (pos = hit point / clipped end) -> retire, else
//! ttl -= dt and retire at <= 0 (coreSystem.lifetimeSweep). Arithmetic is copied operation for
//! operation from those functions; only + - * / sqrt, plus the V8 Kahan `hypot` port below.

pub mod flight;
pub use flight::{near_pair, Free, Near, FREE_NO_XF};

pub const FAMILY_SHIP: u32 = 0;
pub const FAMILY_ROCK: u32 = 1;
pub const FAMILY_PICKUP: u32 = 3;
/// Bullet flags.
pub const FLAG_CONTINUE: u32 = 1; // a hit does not retire the bullet (armed continuation); pos still moves to the hit point
pub const FLAG_SKIP_SHIPS: u32 = 2;
pub const FLAG_SKIP_ROCKS: u32 = 4;
pub const FLAG_LIMITED: u32 = 8; // spawn_x/spawn_z/max_dist are valid (origin finite and max_dist > 0)
pub const DEATH_HIT: u32 = 1;
pub const DEATH_TTL: u32 = 2;
pub const DEATH_LIMIT_RETIRE: u32 = 3; // projectileSweepLimitInto returned false: retired without moving
pub const DEATH_LIMIT_END: u32 = 4; // clipped at the travel limit, no hit: pos = clipped end
const ROCK_BIT: u32 = 1 << 31;
const NO_FAMILY: u8 = 255;
pub const XF_COLUMNS: usize = 10;

// ---------------------------------------------------------------------------------------------
// Order: lowest-free slot allocation + spawn-order intrusive list. Same rules as TransformTable.
// ---------------------------------------------------------------------------------------------
pub struct Order {
    pub cap: usize,
    pub live: Vec<u8>,
    pub next: Vec<i32>,
    pub prev: Vec<i32>,
    pub gen: Vec<u32>,
    heap: Vec<i32>,
    heap_size: usize,
    fresh: usize,
    pub high: usize,
    pub head: i32,
    pub tail: i32,
    pub count: usize,
}

impl Order {
    pub fn new(cap: usize) -> Order {
        Order {
            cap,
            live: vec![0; cap],
            next: vec![-1; cap],
            prev: vec![-1; cap],
            gen: vec![0; cap],
            heap: vec![0; cap],
            heap_size: 0,
            fresh: 0,
            high: 0,
            head: -1,
            tail: -1,
            count: 0,
        }
    }
    pub fn alloc(&mut self) -> usize {
        let s = if self.heap_size > 0 {
            self.heap_pop()
        } else {
            assert!(self.fresh < self.cap, "crowd-core: table capacity exceeded");
            self.fresh += 1;
            self.fresh - 1
        };
        if s >= self.high {
            self.high = s + 1;
        }
        self.live[s] = 1;
        self.prev[s] = self.tail;
        self.next[s] = -1;
        if self.tail >= 0 {
            let t = self.tail as usize;
            self.next[t] = s as i32;
        } else {
            self.head = s as i32;
        }
        self.tail = s as i32;
        self.count += 1;
        s
    }
    /// False when the slot is out of range or already free (TransformTable.freeSlot).
    pub fn free(&mut self, s: usize) -> bool {
        if s >= self.cap || self.live[s] == 0 {
            return false;
        }
        let (p, n) = (self.prev[s], self.next[s]);
        if p >= 0 {
            self.next[p as usize] = n;
        } else {
            self.head = n;
        }
        if n >= 0 {
            self.prev[n as usize] = p;
        } else {
            self.tail = p;
        }
        self.next[s] = -1;
        self.prev[s] = -1;
        self.live[s] = 0;
        self.gen[s] = self.gen[s].wrapping_add(1);
        self.count -= 1;
        self.heap_push(s as i32);
        true
    }
    fn heap_push(&mut self, v: i32) {
        let mut i = self.heap_size;
        self.heap_size += 1;
        while i > 0 {
            let p = (i - 1) >> 1;
            if self.heap[p] <= v {
                break;
            }
            self.heap[i] = self.heap[p];
            i = p;
        }
        self.heap[i] = v;
    }
    fn heap_pop(&mut self) -> usize {
        let top = self.heap[0];
        self.heap_size -= 1;
        let last = self.heap[self.heap_size];
        let n = self.heap_size;
        if n > 0 {
            let mut i = 0;
            loop {
                let mut c = 2 * i + 1;
                if c >= n {
                    break;
                }
                if c + 1 < n && self.heap[c + 1] < self.heap[c] {
                    c += 1;
                }
                if self.heap[c] >= last {
                    break;
                }
                self.heap[i] = self.heap[c];
                i = c;
            }
            self.heap[i] = last;
        }
        top as usize
    }
    /// Back to the freshly constructed state, in place (no allocation).
    pub fn reset(&mut self) {
        self.live.fill(0);
        self.next.fill(-1);
        self.prev.fill(-1);
        self.gen.fill(0);
        self.heap_size = 0;
        self.fresh = 0;
        self.high = 0;
        self.head = -1;
        self.tail = -1;
        self.count = 0;
    }
    /// Slots in spawn order (test helper; the hot loops walk `next` themselves).
    pub fn slots(&self) -> Vec<usize> {
        let mut v = Vec::with_capacity(self.count);
        let mut s = self.head;
        while s >= 0 {
            v.push(s as usize);
            s = self.next[s as usize];
        }
        v
    }
}

// ---------------------------------------------------------------------------------------------
// Universal transform table.
// ---------------------------------------------------------------------------------------------
pub struct Xf {
    pub cap: usize,
    /// 10 columns x cap, contiguous (see module doc for the order).
    pub cols: Vec<f64>,
    pub order: Order,
    pub seq: Vec<u64>,
    next_seq: u64,
    pub fam: Vec<u8>,
    pub row: Vec<u32>,
}

const C_POS: usize = 0;
const C_PREV: usize = 3;
const C_VEL: usize = 6;
const C_ID: usize = 9;

impl Xf {
    fn new(cap: usize) -> Xf {
        Xf { cap, cols: vec![0.0; XF_COLUMNS * cap], order: Order::new(cap), seq: vec![0; cap], next_seq: 0,
            fam: vec![NO_FAMILY; cap], row: vec![0; cap] }
    }
    #[inline]
    pub fn col(&self, c: usize, s: usize) -> f64 {
        self.cols[c * self.cap + s]
    }
    #[inline]
    pub fn set(&mut self, c: usize, s: usize, v: f64) {
        self.cols[c * self.cap + s] = v;
    }
    pub fn px(&self, s: usize) -> f64 { self.col(C_POS, s) }
    pub fn pz(&self, s: usize) -> f64 { self.col(C_POS + 2, s) }
    pub fn id(&self, s: usize) -> f64 { self.col(C_ID, s) }
    pub fn alloc(&mut self, entity_id: f64) -> usize {
        let s = self.order.alloc();
        for c in 0..C_ID {
            self.set(c, s, 0.0);
        }
        self.set(C_ID, s, entity_id);
        self.seq[s] = self.next_seq;
        self.next_seq += 1;
        self.fam[s] = NO_FAMILY;
        s
    }
    pub fn free(&mut self, s: usize) -> bool {
        if s < self.cap && self.fam[s] != NO_FAMILY {
            panic!("crowd-core: transform slot still owned by a family row");
        }
        self.order.free(s)
    }
}

/// SimVector3.copy: `v.x || 0` (turns -0 and NaN into +0).
#[inline]
fn or0(v: f64) -> f64 {
    if v != 0.0 && v == v { v } else { 0.0 }
}

// ---------------------------------------------------------------------------------------------
// Family tables.
// ---------------------------------------------------------------------------------------------
pub struct Fam {
    pub order: Order,
    pub xf: Vec<u32>,
    /// Hit radius (what the sweep tests against; JS writes projectileProxyRadius / proj.radius).
    pub r: Vec<f64>,
    /// Collision category (maskOf(entity)) and collision mask (entity.collisionMask).
    pub cat: Vec<u32>,
    pub mask: Vec<u32>,
    pub integrate: bool,
}

impl Fam {
    fn new(cap: usize) -> Fam {
        Fam { order: Order::new(cap), xf: vec![0; cap], r: vec![0.0; cap], cat: vec![0; cap], mask: vec![0; cap], integrate: true }
    }
    fn add(&mut self, xf: &mut Xf, fam_id: u8, xf_slot: usize, r: f64, cat: u32, mask: u32) -> usize {
        assert!(xf_slot < xf.cap && xf.order.live[xf_slot] != 0, "crowd-core: family add on a dead transform slot");
        assert!(xf.fam[xf_slot] == NO_FAMILY, "crowd-core: transform slot already belongs to a family");
        let row = self.order.alloc();
        self.xf[row] = xf_slot as u32;
        self.r[row] = r;
        self.cat[row] = cat;
        self.mask[row] = mask;
        xf.fam[xf_slot] = fam_id;
        xf.row[xf_slot] = row as u32;
        row
    }
    fn remove(&mut self, xf: &mut Xf, row: usize) {
        assert!(row < self.order.cap && self.order.live[row] != 0, "crowd-core: remove of dead row");
        xf.fam[self.xf[row] as usize] = NO_FAMILY;
        self.order.free(row);
    }
    /// prevPos <- pos, then pos += vel*dt on x and z. Spawn order.
    fn integrate(&self, xf: &mut Xf, dt: f64) {
        if !self.integrate {
            return;
        }
        let cap = xf.cap;
        let mut row = self.order.head;
        while row >= 0 {
            let s = self.xf[row as usize] as usize;
            let (px, py, pz) = (xf.cols[C_POS * cap + s], xf.cols[(C_POS + 1) * cap + s], xf.cols[(C_POS + 2) * cap + s]);
            xf.cols[C_PREV * cap + s] = or0(px);
            xf.cols[(C_PREV + 1) * cap + s] = or0(py);
            xf.cols[(C_PREV + 2) * cap + s] = or0(pz);
            xf.cols[C_POS * cap + s] = px + xf.cols[C_VEL * cap + s] * dt;
            xf.cols[(C_POS + 2) * cap + s] = pz + xf.cols[(C_VEL + 2) * cap + s] * dt;
            row = self.order.next[row as usize];
        }
    }
}

pub struct Bullets {
    pub f: Fam,
    pub life: Vec<f64>,
    /// Owner entity id as f64 (compared with the transform table's entityId column).
    pub owner: Vec<f64>,
    pub flags: Vec<u32>,
    pub spawn_x: Vec<f64>,
    pub spawn_z: Vec<f64>,
    pub max_dist: Vec<f64>,
}

pub struct Pickups {
    pub f: Fam,
    pub life: Vec<f64>,
    pub kind: Vec<u32>,
}

pub struct Hits {
    pub count: usize,
    pub bullet_xf: Vec<u32>,
    pub target_xf: Vec<u32>,
    pub family: Vec<u32>,
    pub t: Vec<f64>,
    pub x: Vec<f64>,
    pub z: Vec<f64>,
    pub nx: Vec<f64>,
    pub nz: Vec<f64>,
}

pub struct Deaths {
    pub count: usize,
    pub xf: Vec<u32>,
    pub family: Vec<u32>,
    pub reason: Vec<u32>,
}

pub struct Grid {
    ox: f64,
    oz: f64,
    inv: f64,
    cols: i32,
    rows: i32,
    start: Vec<u32>,
    cursor: Vec<u32>,
    items: Vec<u32>,
    stamp: Vec<u32>,
    epoch: u32,
}

impl Grid {
    #[inline]
    fn range(&self, lx: f64, lz: f64, hx: f64, hz: f64) -> (i32, i32, i32, i32) {
        let c = |v: f64, o: f64, n: i32| -> i32 { (((v - o) * self.inv).floor() as i32).clamp(0, n - 1) };
        (c(lx, self.ox, self.cols), c(lz, self.oz, self.rows), c(hx, self.ox, self.cols), c(hz, self.oz, self.rows))
    }
}

pub struct Config {
    pub max_xf: usize,
    pub max_ships: usize,
    pub max_rocks: usize,
    pub max_bullets: usize,
    pub max_pickups: usize,
    pub max_hits: usize,
    pub max_cell_entries: usize,
    pub origin_x: f64,
    pub origin_z: f64,
    pub cell: f64,
    pub cols: usize,
    pub rows: usize,
}

pub struct Core {
    pub xf: Xf,
    pub ships: Fam,
    pub rocks: Fam,
    pub bullets: Bullets,
    pub pickups: Pickups,
    pub hits: Hits,
    pub deaths: Deaths,
    /// Flight scratch columns (x, z, vx, vz as f32 values held in f64), `max_bullets` long.
    pub fly: [Vec<f64>; 4],
    /// Free bodies (flight.rs): `max_ships + max_rocks` rows.
    pub free: Free,
    /// Near-test scratch (flight.rs): `max_xf` solids and queries, `max_cell_entries` hash entries.
    pub near: Near,
    grid: Grid,
}

/// V8 Math.hypot(a, b): scale by the largest magnitude, Kahan-sum the squares
/// (src/core/detMath.js hypot, 2-arg branch).
#[inline]
pub fn hypot2(a: f64, b: f64) -> f64 {
    let x = a.abs();
    let y = b.abs();
    let mut max = 0.0;
    let mut nan = false;
    if x != x { nan = true; } else if x > max { max = x; }
    if y != y { nan = true; } else if y > max { max = y; }
    if max == f64::INFINITY { return f64::INFINITY; }
    if nan { return f64::NAN; }
    if max == 0.0 { return 0.0; }
    let n0 = x / max;
    let mut sum = 0.0;
    let mut compensation = 0.0;
    let mut summand = n0 * n0 - compensation;
    let mut preliminary = sum + summand;
    compensation = (preliminary - sum) - summand;
    sum = preliminary;
    let n1 = y / max;
    summand = n1 * n1 - compensation;
    preliminary = sum + summand;
    sum = preliminary;
    let _ = compensation;
    sum.sqrt() * max
}

#[derive(Clone, Copy, Debug)]
pub struct SegHit {
    pub t: f64,
    pub x: f64,
    pub z: f64,
    pub nx: f64,
    pub nz: f64,
}

/// `x || fallback` for a number: falsy (0, -0, NaN) takes the fallback.
#[inline]
fn or_val(v: f64, fallback: f64) -> f64 {
    if v != 0.0 && v == v { v } else { fallback }
}

/// physics.js segmentCircleHitInto, operation for operation.
pub fn segment_circle_hit(sx: f64, sz: f64, ex: f64, ez: f64, cx: f64, cz: f64, radius: f64) -> Option<SegHit> {
    let dx = ex - sx;
    let dz = ez - sz;
    let len2 = dx * dx + dz * dz;
    if len2 <= 0.000001 {
        let ox = sx - cx;
        let oz = sz - cz;
        let d = or_val(hypot2(ox, oz), 0.0001);
        if d > radius {
            return None;
        }
        return Some(SegHit { t: 0.0, x: sx, z: sz, nx: ox / d, nz: oz / d });
    }
    let rel_x = sx - cx;
    let rel_z = sz - cz;
    let r2 = radius * radius;
    let start_dist2 = rel_x * rel_x + rel_z * rel_z;
    if start_dist2 <= r2 {
        let d = start_dist2.sqrt();
        let len = len2.sqrt();
        let nx = if d > 0.0001 { rel_x / d } else { -dx / len };
        let nz = if d > 0.0001 { rel_z / d } else { -dz / len };
        return Some(SegHit { t: 0.0, x: cx + nx * radius, z: cz + nz * radius, nx, nz });
    }
    let b = 2.0 * (rel_x * dx + rel_z * dz);
    let c = start_dist2 - r2;
    let disc = b * b - 4.0 * len2 * c;
    if disc < 0.0 {
        return None;
    }
    let sqrt_disc = disc.sqrt();
    let inv_denom = 1.0 / (2.0 * len2);
    let mut t = (-b - sqrt_disc) * inv_denom;
    if t < 0.0 || t > 1.0 {
        t = (-b + sqrt_disc) * inv_denom;
        if t < 0.0 || t > 1.0 {
            return None;
        }
    }
    let x = sx + dx * t;
    let z = sz + dz * t;
    let ox = x - cx;
    let oz = z - cz;
    let d = or_val(hypot2(ox, oz), 0.0001);
    let nx = ox / d;
    let nz = oz / d;
    Some(SegHit { t, x: cx + nx * radius, z: cz + nz * radius, nx, nz })
}

/// physics.js projectileSweepLimitInto for a limited bullet. None = retire without moving.
/// Some((x, z, expired)) = the sweep end point.
pub fn sweep_limit(sx0: f64, sz0: f64, ex0: f64, ez0: f64, ox: f64, oz: f64, max_distance: f64) -> Option<(f64, f64, bool)> {
    let sx = sx0 - ox;
    let sz = sz0 - oz;
    let ex = ex0 - ox;
    let ez = ez0 - oz;
    let max2 = max_distance * max_distance;
    if sx * sx + sz * sz >= max2 {
        return None;
    }
    if ex * ex + ez * ez <= max2 {
        return Some((ex0, ez0, false));
    }
    let dx = ex - sx;
    let dz = ez - sz;
    let a = dx * dx + dz * dz;
    if a <= 1e-9 {
        return None;
    }
    let b = 2.0 * (sx * dx + sz * dz);
    let c = sx * sx + sz * sz - max2;
    let disc = b * b - 4.0 * a * c;
    if disc < 0.0 {
        return None;
    }
    let root = disc.sqrt();
    let t0 = (-b - root) / (2.0 * a);
    let t1 = (-b + root) / (2.0 * a);
    let t = if t0 >= 0.0 && t0 <= 1.0 { t0 } else if t1 >= 0.0 && t1 <= 1.0 { t1 } else { 1.0 };
    Some((sx0 + (ex0 - sx0) * t, sz0 + (ez0 - sz0) * t, true))
}

impl Core {
    pub fn new(cfg: &Config) -> Core {
        let cells = cfg.cols * cfg.rows;
        assert!(cells > 0 && cfg.cell > 0.0);
        let mb = cfg.max_bullets;
        let mp = cfg.max_pickups;
        Core {
            xf: Xf::new(cfg.max_xf),
            ships: Fam::new(cfg.max_ships),
            rocks: Fam::new(cfg.max_rocks),
            bullets: Bullets { f: Fam::new(mb), life: vec![0.0; mb], owner: vec![0.0; mb], flags: vec![0; mb],
                spawn_x: vec![0.0; mb], spawn_z: vec![0.0; mb], max_dist: vec![0.0; mb] },
            pickups: Pickups { f: Fam::new(mp), life: vec![0.0; mp], kind: vec![0; mp] },
            hits: Hits { count: 0, bullet_xf: vec![0; cfg.max_hits], target_xf: vec![0; cfg.max_hits],
                family: vec![0; cfg.max_hits], t: vec![0.0; cfg.max_hits], x: vec![0.0; cfg.max_hits],
                z: vec![0.0; cfg.max_hits], nx: vec![0.0; cfg.max_hits], nz: vec![0.0; cfg.max_hits] },
            deaths: Deaths { count: 0, xf: vec![0; mb + mp], family: vec![0; mb + mp], reason: vec![0; mb + mp] },
            fly: [vec![0.0; mb], vec![0.0; mb], vec![0.0; mb], vec![0.0; mb]],
            free: Free::new(cfg.max_ships + cfg.max_rocks),
            near: Near::new(cfg.max_xf, cfg.max_cell_entries),
            grid: Grid {
                ox: cfg.origin_x,
                oz: cfg.origin_z,
                inv: 1.0 / cfg.cell,
                cols: cfg.cols as i32,
                rows: cfg.rows as i32,
                start: vec![0; cells + 1],
                cursor: vec![0; cells],
                items: vec![0; cfg.max_cell_entries],
                stamp: vec![0; cfg.max_ships + cfg.max_rocks],
                epoch: 0,
            },
        }
    }

    /// Empty every table in place (state.entities.clear()). Memory layout and capacity are untouched,
    /// so JS views stay valid. Per-family `integrate` switches are kept.
    pub fn reset(&mut self) {
        self.xf.cols.fill(0.0);
        self.xf.order.reset();
        self.xf.seq.fill(0);
        self.xf.next_seq = 0;
        self.xf.fam.fill(NO_FAMILY);
        self.xf.row.fill(0);
        for f in [&mut self.ships, &mut self.rocks, &mut self.bullets.f, &mut self.pickups.f] {
            f.order.reset();
        }
        self.hits.count = 0;
        self.deaths.count = 0;
        self.free.reset();
    }

    /// Projectile flight (src/core/projectileFlight.js flyBatch): advance `count` bullets `steps`
    /// native steps in Rapier's f32 substep arithmetic, p = f32(p + f32(v * h)), in place on `fly`.
    pub fn fly_batch(&mut self, count: usize, steps: u32, substeps: u32, h: f64) {
        assert!(count <= self.fly[0].len(), "crowd-core: fly batch exceeds capacity");
        let h = h as f32;
        let [x, z, vx, vz] = &mut self.fly;
        for i in 0..count {
            let (mut px, mut pz) = (x[i] as f32, z[i] as f32);
            let (ax, az) = (vx[i] as f32, vz[i] as f32);
            for _ in 0..steps {
                for _ in 0..substeps {
                    px = px + ax * h;
                    pz = pz + az * h;
                }
            }
            x[i] = px as f64;
            z[i] = pz as f64;
        }
    }

    pub fn xf_alloc(&mut self, entity_id: f64) -> usize {
        self.xf.alloc(entity_id)
    }
    pub fn xf_free(&mut self, s: usize) -> bool {
        self.xf.free(s)
    }
    pub fn ship_add(&mut self, xf_slot: usize, r: f64, cat: u32, mask: u32) -> usize {
        self.ships.add(&mut self.xf, FAMILY_SHIP as u8, xf_slot, r, cat, mask)
    }
    pub fn ship_remove(&mut self, row: usize) {
        self.ships.remove(&mut self.xf, row)
    }
    pub fn rock_add(&mut self, xf_slot: usize, r: f64, cat: u32, mask: u32) -> usize {
        self.rocks.add(&mut self.xf, FAMILY_ROCK as u8, xf_slot, r, cat, mask)
    }
    pub fn rock_remove(&mut self, row: usize) {
        self.rocks.remove(&mut self.xf, row)
    }
    pub fn pickup_add(&mut self, xf_slot: usize, r: f64, life: f64, kind: u32) -> usize {
        let row = self.pickups.f.add(&mut self.xf, FAMILY_PICKUP as u8, xf_slot, r, 0, 0);
        self.pickups.life[row] = life;
        self.pickups.kind[row] = kind;
        row
    }
    pub fn pickup_remove(&mut self, row: usize) {
        self.pickups.f.remove(&mut self.xf, row)
    }
    #[allow(clippy::too_many_arguments)]
    pub fn bullet_add(&mut self, xf_slot: usize, owner: f64, r: f64, life: f64, flags: u32, cat: u32, mask: u32,
        spawn_x: f64, spawn_z: f64, max_dist: f64) -> usize {
        let row = self.bullets.f.add(&mut self.xf, 2, xf_slot, r, cat, mask);
        let b = &mut self.bullets;
        b.life[row] = life;
        b.owner[row] = owner;
        b.flags[row] = flags;
        b.spawn_x[row] = spawn_x;
        b.spawn_z[row] = spawn_z;
        b.max_dist[row] = max_dist;
        row
    }
    pub fn bullet_remove(&mut self, row: usize) {
        self.bullets.f.remove(&mut self.xf, row)
    }

    fn build_grid(&mut self) {
        let g = &mut self.grid;
        for v in g.start.iter_mut() {
            *v = 0;
        }
        let cols = g.cols as usize;
        for pass in 0..2 {
            let f = if pass == 0 { &self.ships } else { &self.rocks };
            let mut row = f.order.head;
            while row >= 0 {
                let s = f.xf[row as usize] as usize;
                let (x, z, r) = (self.xf.px(s), self.xf.pz(s), f.r[row as usize]);
                let (x0, z0, x1, z1) = g.range(x - r, z - r, x + r, z + r);
                for cz in z0..=z1 {
                    for cx in x0..=x1 {
                        g.start[cz as usize * cols + cx as usize + 1] += 1;
                    }
                }
                row = f.order.next[row as usize];
            }
        }
        let cells = g.cursor.len();
        for i in 0..cells {
            g.start[i + 1] += g.start[i];
        }
        assert!((g.start[cells] as usize) <= g.items.len(), "crowd-core: grid entry capacity exceeded");
        for i in 0..cells {
            g.cursor[i] = g.start[i];
        }
        for pass in 0..2 {
            let f = if pass == 0 { &self.ships } else { &self.rocks };
            let tag = if pass == 0 { 0 } else { ROCK_BIT };
            let mut row = f.order.head;
            while row >= 0 {
                let s = f.xf[row as usize] as usize;
                let (x, z, r) = (self.xf.px(s), self.xf.pz(s), f.r[row as usize]);
                let (x0, z0, x1, z1) = g.range(x - r, z - r, x + r, z + r);
                for cz in z0..=z1 {
                    for cx in x0..=x1 {
                        let c = cz as usize * cols + cx as usize;
                        let p = g.cursor[c] as usize;
                        g.items[p] = row as u32 | tag;
                        g.cursor[c] += 1;
                    }
                }
                row = f.order.next[row as usize];
            }
        }
    }

    fn push_hit(&mut self, bullet_xf: u32, target_xf: u32, family: u32, h: &SegHit) {
        let o = &mut self.hits;
        let n = o.count;
        assert!(n < o.t.len(), "crowd-core: hit buffer capacity exceeded");
        o.bullet_xf[n] = bullet_xf;
        o.target_xf[n] = target_xf;
        o.family[n] = family;
        o.t[n] = h.t;
        o.x[n] = h.x;
        o.z[n] = h.z;
        o.nx[n] = h.nx;
        o.nz[n] = h.nz;
        o.count = n + 1;
    }

    fn push_death(&mut self, xf_slot: u32, family: u32, reason: u32) {
        let d = &mut self.deaths;
        let n = d.count;
        assert!(n < d.xf.len(), "crowd-core: death buffer capacity exceeded");
        d.xf[n] = xf_slot;
        d.family[n] = family;
        d.reason[n] = reason;
        d.count = n + 1;
    }

    /// Advance one fixed step. Returns the number of hit events now in `hits`.
    pub fn step(&mut self, dt: f64) -> usize {
        self.hits.count = 0;
        self.deaths.count = 0;
        self.ships.integrate(&mut self.xf, dt);
        self.rocks.integrate(&mut self.xf, dt);
        self.pickups.f.integrate(&mut self.xf, dt);
        self.bullets.f.integrate(&mut self.xf, dt);
        self.build_grid();

        // Pickup clocks (ttl -= dt; dead at <= 0).
        let mut row = self.pickups.f.order.head;
        while row >= 0 {
            let r = row as usize;
            let nxt = self.pickups.f.order.next[r];
            self.pickups.life[r] -= dt;
            if self.pickups.life[r] <= 0.0 {
                let s = self.pickups.f.xf[r];
                self.push_death(s, FAMILY_PICKUP, DEATH_TTL);
                self.pickups.f.remove(&mut self.xf, r);
            }
            row = nxt;
        }

        let cols = self.grid.cols as usize;
        let mut brow = self.bullets.f.order.head;
        while brow >= 0 {
            let bs = brow as usize;
            let next_row = self.bullets.f.order.next[bs];
            brow = next_row;
            let bxf = self.bullets.f.xf[bs] as usize;
            let (pos_x, pos_z) = (self.xf.px(bxf), self.xf.pz(bxf));
            // previousPosInto: prevPos when finite, else pos - vel*dt (with `|| 0`).
            let (mut sx, mut sz) = (self.xf.col(C_PREV, bxf), self.xf.col(C_PREV + 2, bxf));
            if !(sx.is_finite() && sz.is_finite()) {
                sx = pos_x - or0(self.xf.col(C_VEL, bxf)) * dt;
                sz = pos_z - or0(self.xf.col(C_VEL + 2, bxf)) * dt;
            }
            let flags = self.bullets.flags[bs];
            let (ex, ez, expired) = if flags & FLAG_LIMITED != 0 {
                match sweep_limit(sx, sz, pos_x, pos_z, self.bullets.spawn_x[bs], self.bullets.spawn_z[bs], self.bullets.max_dist[bs]) {
                    Some(v) => v,
                    None => {
                        self.push_death(bxf as u32, 2, DEATH_LIMIT_RETIRE);
                        self.bullets.f.remove(&mut self.xf, bs);
                        continue;
                    }
                }
            } else {
                (pos_x, pos_z, false)
            };
            let br = self.bullets.f.r[bs];
            let owner = self.bullets.owner[bs];
            let b_cat = self.bullets.f.cat[bs];
            let b_mask = self.bullets.f.mask[bs];
            let mut best: Option<(SegHit, u32, u32, u64)> = None; // hit, target xf, family, spawn seq

            let g = &mut self.grid;
            g.epoch = g.epoch.wrapping_add(1);
            if g.epoch == 0 {
                for v in g.stamp.iter_mut() {
                    *v = 0;
                }
                g.epoch = 1;
            }
            let max_ships = self.ships.order.cap;
            let (cx0, cz0, cx1, cz1) = g.range(sx.min(ex) - br, sz.min(ez) - br, sx.max(ex) + br, sz.max(ez) + br);
            for cz in cz0..=cz1 {
                for cx in cx0..=cx1 {
                    let c = cz as usize * cols + cx as usize;
                    let (a, b) = (g.start[c] as usize, g.start[c + 1] as usize);
                    for k in a..b {
                        let item = g.items[k];
                        let is_rock = item & ROCK_BIT != 0;
                        let trow = (item & !ROCK_BIT) as usize;
                        if is_rock {
                            if flags & FLAG_SKIP_ROCKS != 0 {
                                continue;
                            }
                        } else if flags & FLAG_SKIP_SHIPS != 0 {
                            continue;
                        }
                        let si = if is_rock { max_ships + trow } else { trow };
                        if g.stamp[si] == g.epoch {
                            continue;
                        }
                        g.stamp[si] = g.epoch;
                        let tf = if is_rock { &self.rocks } else { &self.ships };
                        let txf = tf.xf[trow] as usize;
                        if self.xf.id(txf) == owner {
                            continue;
                        }
                        // canCollide(proj, tgt) || canCollide(tgt, proj)
                        if (b_mask & tf.cat[trow]) == 0 && (tf.mask[trow] & b_cat) == 0 {
                            continue;
                        }
                        let rr = br + tf.r[trow];
                        if let Some(h) = segment_circle_hit(sx, sz, ex, ez, self.xf.px(txf), self.xf.pz(txf), rr) {
                            let seq = self.xf.seq[txf];
                            let better = match &best {
                                None => true,
                                Some((bh, _, _, bseq)) => h.t < bh.t || (h.t == bh.t && seq < *bseq),
                            };
                            if better {
                                best = Some((h, txf as u32, is_rock as u32, seq));
                            }
                        }
                    }
                }
            }

            let mut dead = false;
            if let Some((h, txf, fam, _)) = best {
                // physics.js: proj.pos = bestHit.x/z, hit event, retireContinuingProjectile.
                self.xf.set(C_POS, bxf, h.x);
                self.xf.set(C_POS + 2, bxf, h.z);
                self.push_hit(bxf as u32, txf, fam, &h);
                if flags & FLAG_CONTINUE == 0 {
                    self.push_death(bxf as u32, 2, DEATH_HIT);
                    dead = true;
                }
            } else if expired {
                self.xf.set(C_POS, bxf, ex);
                self.xf.set(C_POS + 2, bxf, ez);
                self.push_death(bxf as u32, 2, DEATH_LIMIT_END);
                dead = true;
            }
            if !dead {
                // lifetimeSweep: ttl -= dt; dead at <= 0 (Infinity stays Infinity).
                self.bullets.life[bs] -= dt;
                if self.bullets.life[bs] <= 0.0 {
                    self.push_death(bxf as u32, 2, DEATH_TTL);
                    dead = true;
                }
            }
            if dead {
                self.bullets.f.remove(&mut self.xf, bs);
            }
        }
        self.hits.count
    }
}

// ---------------------------------------------------------------------------------------------
// Raw C exports (single global core).
// Tables for cc_count/cc_head/cc_tail/cc_high/cc_ptr: 0 ships, 1 rocks, 2 bullets, 3 pickups,
// 4 hits, 5 deaths, 6 transform table; cc_ptr also 7 flight scratch, 9 near test, and cc_count/cc_ptr 8 free bodies.
// cc_ptr columns (byte offsets into linear memory):
//  0 ships / 1 rocks: 0 xf u32, 1 r f64, 2 cat u32, 3 mask u32, 4 next i32, 5 prev i32, 6 live u8, 7 gen u32
//  2 bullets: 0..7 as above, 8 life f64, 9 owner f64, 10 flags u32, 11 spawn_x f64, 12 spawn_z f64, 13 max_dist f64
//  3 pickups: 0..7 as above, 8 life f64, 9 kind u32
//  4 hits:    0 bullet_xf u32, 1 target_xf u32, 2 family u32, 3 t, 4 x, 5 z, 6 nx, 7 nz (f64)
//  5 deaths:  0 xf u32, 1 family u32, 2 reason u32
//  6 xf:      0 next i32, 1 prev i32, 2 live u8, 3 family u8 (255 none), 4 row u32, 5 gen u32
//  7 fly:     0 x, 1 z, 2 vx, 3 vz (f64), max_bullets long
//  8 free:    0 xf u32, 1 x, 2 z, 3 qy, 4 qw, 5 vx, 6 vz, 7 wy, 8 lin_damp, 9 ang_damp, 10 inv_mass, 11 inv_inertia (f32)
//  9 near:    0 cx, 1 cz, 2 hx, 3 hz, 4 rr, 5 vx, 6 vz (f64 solids), 7 q_solid u32, 8 q_k f64, 9 q_out u8
// Transform columns: cc_xf_col(c), c in 0..10: pos.x pos.y pos.z prev.x prev.y prev.z vel.x vel.y vel.z id.
// ---------------------------------------------------------------------------------------------
static mut CORE: Option<Core> = None;

#[allow(static_mut_refs)]
fn core() -> &'static mut Core {
    unsafe { CORE.as_mut().expect("crowd-core: cc_init not called") }
}

#[no_mangle]
#[allow(static_mut_refs, clippy::too_many_arguments)]
pub extern "C" fn cc_init(
    max_xf: u32,
    max_ships: u32,
    max_rocks: u32,
    max_bullets: u32,
    max_pickups: u32,
    max_hits: u32,
    max_cell_entries: u32,
    origin_x: f64,
    origin_z: f64,
    cell: f64,
    cols: u32,
    rows: u32,
) {
    unsafe {
        assert!(CORE.is_none(), "crowd-core: cc_init may be called once");
    }
    let cfg = Config {
        max_xf: max_xf as usize,
        max_ships: max_ships as usize,
        max_rocks: max_rocks as usize,
        max_bullets: max_bullets as usize,
        max_pickups: max_pickups as usize,
        max_hits: max_hits as usize,
        max_cell_entries: max_cell_entries as usize,
        origin_x,
        origin_z,
        cell,
        cols: cols as usize,
        rows: rows as usize,
    };
    unsafe {
        CORE = Some(Core::new(&cfg));
    }
}

/// Bytes of linear memory right now. Constant after cc_init: nothing allocates during play.
#[no_mangle]
pub extern "C" fn cc_memory_bytes() -> u32 {
    #[cfg(target_arch = "wasm32")]
    {
        (core::arch::wasm32::memory_size(0) * 65536) as u32
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        0
    }
}

#[no_mangle]
pub extern "C" fn cc_xf_capacity() -> u32 {
    core().xf.cap as u32
}
/// Byte offset of transform column `c` (0..10). Column 0 is also the base a TransformTable
/// constructed with `{ buffer: memory.buffer, byteOffset: cc_xf_col(0), capacity }` expects.
#[no_mangle]
pub extern "C" fn cc_xf_col(c: u32) -> u32 {
    assert!((c as usize) < XF_COLUMNS, "crowd-core: bad transform column");
    (core().xf.cols.as_ptr() as usize + c as usize * core().xf.cap * 8) as u32
}
/// Allocate a transform slot (lowest free first, appended to the spawn-order list).
#[no_mangle]
pub extern "C" fn cc_xf_alloc(entity_id: f64) -> u32 {
    core().xf_alloc(entity_id) as u32
}
#[no_mangle]
pub extern "C" fn cc_xf_free(slot: u32) -> u32 {
    core().xf_free(slot as usize) as u32
}

#[no_mangle]
pub extern "C" fn cc_ship_add(xf: u32, r: f64, cat: u32, mask: u32) -> u32 {
    core().ship_add(xf as usize, r, cat, mask) as u32
}
#[no_mangle]
pub extern "C" fn cc_ship_remove(row: u32) {
    core().ship_remove(row as usize)
}
#[no_mangle]
pub extern "C" fn cc_rock_add(xf: u32, r: f64, cat: u32, mask: u32) -> u32 {
    core().rock_add(xf as usize, r, cat, mask) as u32
}
#[no_mangle]
pub extern "C" fn cc_rock_remove(row: u32) {
    core().rock_remove(row as usize)
}
#[no_mangle]
pub extern "C" fn cc_pickup_add(xf: u32, r: f64, life: f64, kind: u32) -> u32 {
    core().pickup_add(xf as usize, r, life, kind) as u32
}
#[no_mangle]
pub extern "C" fn cc_pickup_remove(row: u32) {
    core().pickup_remove(row as usize)
}
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn cc_bullet_add(xf: u32, owner: f64, r: f64, life: f64, flags: u32, cat: u32, mask: u32,
    spawn_x: f64, spawn_z: f64, max_dist: f64) -> u32 {
    core().bullet_add(xf as usize, owner, r, life, flags, cat, mask, spawn_x, spawn_z, max_dist) as u32
}
#[no_mangle]
pub extern "C" fn cc_bullet_remove(row: u32) {
    core().bullet_remove(row as usize)
}
/// Integrating on/off per family (0 ships, 1 rocks, 2 bullets, 3 pickups). Default on.
#[no_mangle]
pub extern "C" fn cc_set_integrate(table: u32, on: u32) {
    let c = core();
    let f = match table {
        0 => &mut c.ships,
        1 => &mut c.rocks,
        2 => &mut c.bullets.f,
        _ => &mut c.pickups.f,
    };
    f.integrate = on != 0;
}

/// Empty every table in place. Views stay valid.
#[no_mangle]
pub extern "C" fn cc_reset() {
    core().reset()
}

#[no_mangle]
pub extern "C" fn cc_fly_batch(count: u32, steps: u32, substeps: u32, h: f64) {
    core().fly_batch(count as usize, steps, substeps, h)
}

// Free bodies (flight.rs). Rows are dense 0..cc_count(8); columns through cc_ptr(8, c).
#[no_mangle]
pub extern "C" fn cc_free_capacity() -> u32 {
    core().free.cap as u32
}
/// Append a free body (every value rounded to f32); returns its row.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn cc_free_add(xf: u32, x: f64, z: f64, qy: f64, qw: f64, vx: f64, vz: f64, wy: f64,
    lin_damp: f64, ang_damp: f64, inv_mass: f64, inv_inertia: f64) -> u32 {
    core().free.add(xf, x, z, qy, qw, vx, vz, wy, lin_damp, ang_damp, inv_mass, inv_inertia) as u32
}
/// Remove a row (the last row moves into it). Returns the moved row's transform slot, or
/// FREE_NO_XF (0xffffffff) when nothing moved.
#[no_mangle]
pub extern "C" fn cc_free_remove(row: u32) -> u32 {
    core().free.remove(row as usize)
}
/// Treat rows 0..n as live: the caller wrote their columns (per-step scratch use).
#[no_mangle]
pub extern "C" fn cc_free_load(n: u32) {
    core().free.load(n as usize)
}
#[no_mangle]
pub extern "C" fn cc_free_reset() {
    core().free.reset()
}
/// Fly rows 0..n `steps` Rapier steps of `dt`, each `substeps` substeps of `h` (flight.rs).
#[no_mangle]
pub extern "C" fn cc_free_fly(n: u32, steps: u32, substeps: u32, h: f64, dt: f64) {
    core().free.fly(n as usize, steps, substeps, h, dt)
}
#[no_mangle]
pub extern "C" fn cc_free_impulse(row: u32, jx: f64, jz: f64) {
    core().free.impulse(row as usize, jx, jz)
}
#[no_mangle]
pub extern "C" fn cc_free_torque_impulse(row: u32, t: f64) {
    core().free.torque_impulse(row as usize, t)
}
/// The SG-02 owner's yaw kick: wy = f32(wy - t / inertia_y) in f64 (flight.rs `yaw_kick`).
#[no_mangle]
pub extern "C" fn cc_free_yaw_kick(row: u32, t: f64, inertia_y: f64) {
    core().free.yaw_kick(row as usize, t, inertia_y)
}

// Near test (flight.rs Near). Solids and queries through cc_ptr(9, c); rows 0..n / 0..nq.
#[no_mangle]
pub extern "C" fn cc_near_capacity() -> u32 {
    core().near.cap as u32
}
/// Answer queries 0..nq over solids 0..n with prediction distance `pred`, look-ahead `horizon`
/// seconds and hash cell `cell`; writes q_out and returns how many are near.
#[no_mangle]
pub extern "C" fn cc_near_run(n: u32, nq: u32, pred: f64, horizon: f64, cell: f64) -> u32 {
    core().near.run(n as usize, nq as usize, pred, horizon, cell)
}

#[no_mangle]
pub extern "C" fn cc_step(dt: f64) -> u32 {
    core().step(dt) as u32
}

fn order_of(c: &Core, table: u32) -> Option<&Order> {
    match table {
        0 => Some(&c.ships.order),
        1 => Some(&c.rocks.order),
        2 => Some(&c.bullets.f.order),
        3 => Some(&c.pickups.f.order),
        6 => Some(&c.xf.order),
        _ => None,
    }
}

/// Live entries of a table (hits/deaths: events in the last step).
#[no_mangle]
pub extern "C" fn cc_count(table: u32) -> u32 {
    let c = core();
    match table {
        4 => c.hits.count as u32,
        5 => c.deaths.count as u32,
        8 => c.free.count as u32,
        t => order_of(c, t).expect("crowd-core: bad table").count as u32,
    }
}
/// First row in spawn order, or -1 (as u32 0xffffffff). Walk with the table's `next` column.
#[no_mangle]
pub extern "C" fn cc_head(table: u32) -> i32 {
    order_of(core(), table).expect("crowd-core: bad table").head
}
#[no_mangle]
pub extern "C" fn cc_tail(table: u32) -> i32 {
    order_of(core(), table).expect("crowd-core: bad table").tail
}
/// Highest row ever used + 1 (bound for scanning the live column).
#[no_mangle]
pub extern "C" fn cc_high(table: u32) -> u32 {
    order_of(core(), table).expect("crowd-core: bad table").high as u32
}

fn order_ptr(o: &Order, col: u32) -> usize {
    match col {
        4 => o.next.as_ptr() as usize,
        5 => o.prev.as_ptr() as usize,
        6 => o.live.as_ptr() as usize,
        7 => o.gen.as_ptr() as usize,
        _ => panic!("crowd-core: bad column"),
    }
}

fn fam_ptr(f: &Fam, col: u32) -> Option<usize> {
    Some(match col {
        0 => f.xf.as_ptr() as usize,
        1 => f.r.as_ptr() as usize,
        2 => f.cat.as_ptr() as usize,
        3 => f.mask.as_ptr() as usize,
        4..=7 => order_ptr(&f.order, col),
        _ => return None,
    })
}

#[no_mangle]
pub extern "C" fn cc_ptr(table: u32, col: u32) -> u32 {
    let c = core();
    (match table {
        0 | 1 => fam_ptr(if table == 0 { &c.ships } else { &c.rocks }, col).expect("crowd-core: bad column"),
        2 => {
            let b = &c.bullets;
            match fam_ptr(&b.f, col) {
                Some(p) => p,
                None => match col {
                    8 => b.life.as_ptr() as usize,
                    9 => b.owner.as_ptr() as usize,
                    10 => b.flags.as_ptr() as usize,
                    11 => b.spawn_x.as_ptr() as usize,
                    12 => b.spawn_z.as_ptr() as usize,
                    13 => b.max_dist.as_ptr() as usize,
                    _ => panic!("crowd-core: bad column"),
                },
            }
        }
        3 => {
            let p = &c.pickups;
            match fam_ptr(&p.f, col) {
                Some(v) => v,
                None => match col {
                    8 => p.life.as_ptr() as usize,
                    9 => p.kind.as_ptr() as usize,
                    _ => panic!("crowd-core: bad column"),
                },
            }
        }
        4 => {
            let h = &c.hits;
            match col {
                0 => h.bullet_xf.as_ptr() as usize,
                1 => h.target_xf.as_ptr() as usize,
                2 => h.family.as_ptr() as usize,
                3 => h.t.as_ptr() as usize,
                4 => h.x.as_ptr() as usize,
                5 => h.z.as_ptr() as usize,
                6 => h.nx.as_ptr() as usize,
                7 => h.nz.as_ptr() as usize,
                _ => panic!("crowd-core: bad column"),
            }
        }
        5 => {
            let d = &c.deaths;
            match col {
                0 => d.xf.as_ptr() as usize,
                1 => d.family.as_ptr() as usize,
                2 => d.reason.as_ptr() as usize,
                _ => panic!("crowd-core: bad column"),
            }
        }
        7 => c.fly[col as usize].as_ptr() as usize,
        8 => {
            let f = &c.free;
            match col {
                0 => f.xf.as_ptr() as usize,
                1 => f.x.as_ptr() as usize,
                2 => f.z.as_ptr() as usize,
                3 => f.qy.as_ptr() as usize,
                4 => f.qw.as_ptr() as usize,
                5 => f.vx.as_ptr() as usize,
                6 => f.vz.as_ptr() as usize,
                7 => f.wy.as_ptr() as usize,
                8 => f.lin_damp.as_ptr() as usize,
                9 => f.ang_damp.as_ptr() as usize,
                10 => f.inv_mass.as_ptr() as usize,
                11 => f.inv_inertia.as_ptr() as usize,
                _ => panic!("crowd-core: bad column"),
            }
        }
        9 => {
            let n = &c.near;
            match col {
                0 => n.cx.as_ptr() as usize,
                1 => n.cz.as_ptr() as usize,
                2 => n.hx.as_ptr() as usize,
                3 => n.hz.as_ptr() as usize,
                4 => n.rr.as_ptr() as usize,
                5 => n.vx.as_ptr() as usize,
                6 => n.vz.as_ptr() as usize,
                7 => n.q_solid.as_ptr() as usize,
                8 => n.q_k.as_ptr() as usize,
                9 => n.q_out.as_ptr() as usize,
                _ => panic!("crowd-core: bad column"),
            }
        }
        _ => match col {
            0..=2 | 5 => {
                let o = &c.xf.order;
                match col {
                    0 => o.next.as_ptr() as usize,
                    1 => o.prev.as_ptr() as usize,
                    2 => o.live.as_ptr() as usize,
                    _ => o.gen.as_ptr() as usize,
                }
            }
            3 => c.xf.fam.as_ptr() as usize,
            4 => c.xf.row.as_ptr() as usize,
            _ => panic!("crowd-core: bad column"),
        },
    }) as u32
}

#[cfg(test)]
mod tests;

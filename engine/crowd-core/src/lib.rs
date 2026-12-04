//! crowd-core: column tables, one uniform grid per step, bullets as data.
//!
//! Layout rules (the contract the JS side and the tests rely on):
//! * Struct-of-arrays. Positions/velocities/radii are f64, ids are u32.
//! * Slots are stable: nothing is ever moved. Iteration is ascending slot index.
//! * A new entity takes the LOWEST free slot (deterministic). So while nothing has been
//!   removed, iteration order == insertion order; after removals, holes are refilled
//!   lowest-first, a pure function of the add/remove call sequence (no hashing, no addresses).
//! * Each slot has a generation counter bumped on removal; (slot, gen) is a safe handle.
//! * All capacity is allocated in `Core::new`. `step` and every add/remove never allocate;
//!   overflow of any table, the hit buffer or the grid entry buffer is an `assert!`
//!   (a trap in wasm, since panic = abort).
//!
//! Step order: integrate ships and rocks (p += v*dt) -> rebuild grid (counting sort) ->
//! for each bullet in slot order sweep its segment (old pos -> old pos + v*dt) against targets
//! at their NEW positions, emit hits, integrate, expire (life -= dt; dead when life <= 0,
//! after its final sweep).
//!
//! Hit rules: a bullet's hits are ordered by t, then family (ships 0 < rocks 1), then target slot.
//! Non-piercing bullets keep only the earliest hit and die. Piercing bullets (flag bit 0) report
//! every target the segment touches and live on. The whole buffer is ordered by bullet slot, then t.

pub const FAMILY_SHIP: u32 = 0;
pub const FAMILY_ROCK: u32 = 1;
pub const FLAG_PIERCE: u32 = 1;
pub const FLAG_SKIP_SHIPS: u32 = 2;
pub const FLAG_SKIP_ROCKS: u32 = 4;
const ROCK_BIT: u32 = 1 << 31;

pub struct Slots {
    pub alive: Vec<u8>,
    pub gen: Vec<u32>,
    pub high: usize,
    pub count: usize,
    hint: usize,
}

impl Slots {
    fn new(cap: usize) -> Self {
        Slots { alive: vec![0; cap], gen: vec![0; cap], high: 0, count: 0, hint: 0 }
    }
    fn alloc(&mut self) -> usize {
        let cap = self.alive.len();
        let mut i = self.hint;
        while i < cap && self.alive[i] != 0 {
            i += 1;
        }
        assert!(i < cap, "crowd-core: table capacity exceeded");
        self.alive[i] = 1;
        self.hint = i + 1; // everything below i was alive, so i+1 is a valid lower bound
        if i >= self.high {
            self.high = i + 1;
        }
        self.count += 1;
        i
    }
    fn free(&mut self, i: usize) {
        assert!(i < self.alive.len() && self.alive[i] != 0, "crowd-core: remove of dead slot");
        self.alive[i] = 0;
        self.gen[i] = self.gen[i].wrapping_add(1);
        if i < self.hint {
            self.hint = i;
        }
        self.count -= 1;
    }
}

/// Ships and rocks share this shape.
pub struct Bodies {
    pub slots: Slots,
    pub id: Vec<u32>,
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub vx: Vec<f64>,
    pub vy: Vec<f64>,
    pub r: Vec<f64>,
}

impl Bodies {
    fn new(cap: usize) -> Self {
        Bodies {
            slots: Slots::new(cap),
            id: vec![0; cap],
            x: vec![0.0; cap],
            y: vec![0.0; cap],
            vx: vec![0.0; cap],
            vy: vec![0.0; cap],
            r: vec![0.0; cap],
        }
    }
    pub fn add(&mut self, id: u32, x: f64, y: f64, vx: f64, vy: f64, r: f64) -> usize {
        let s = self.slots.alloc();
        self.id[s] = id;
        self.x[s] = x;
        self.y[s] = y;
        self.vx[s] = vx;
        self.vy[s] = vy;
        self.r[s] = r;
        s
    }
    fn integrate(&mut self, dt: f64) {
        for s in 0..self.slots.high {
            if self.slots.alive[s] != 0 {
                self.x[s] += self.vx[s] * dt;
                self.y[s] += self.vy[s] * dt;
            }
        }
    }
}

pub struct Bullets {
    pub slots: Slots,
    pub id: Vec<u32>,
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub vx: Vec<f64>,
    pub vy: Vec<f64>,
    pub r: Vec<f64>,
    pub life: Vec<f64>,
    pub owner: Vec<u32>,
    pub flags: Vec<u32>,
    pub next_id: u32,
}

pub struct Hits {
    pub count: usize,
    pub bullet_id: Vec<u32>,
    pub family: Vec<u32>,
    pub target_id: Vec<u32>,
    pub target_slot: Vec<u32>,
    pub t: Vec<f64>,
    pub x: Vec<f64>,
    pub y: Vec<f64>,
}

impl Hits {
    fn swap(&mut self, a: usize, b: usize) {
        self.bullet_id.swap(a, b);
        self.family.swap(a, b);
        self.target_id.swap(a, b);
        self.target_slot.swap(a, b);
        self.t.swap(a, b);
        self.x.swap(a, b);
        self.y.swap(a, b);
    }
    fn less(&self, a: usize, b: usize) -> bool {
        (self.t[a], self.family[a], self.target_slot[a]) < (self.t[b], self.family[b], self.target_slot[b])
    }
}

pub struct Grid {
    ox: f64,
    oy: f64,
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
    fn range(&self, lx: f64, ly: f64, hx: f64, hy: f64) -> (i32, i32, i32, i32) {
        let c = |v: f64, o: f64, n: i32| -> i32 { (((v - o) * self.inv).floor() as i32).clamp(0, n - 1) };
        (c(lx, self.ox, self.cols), c(ly, self.oy, self.rows), c(hx, self.ox, self.cols), c(hy, self.oy, self.rows))
    }
}

pub struct Config {
    pub max_ships: usize,
    pub max_rocks: usize,
    pub max_bullets: usize,
    pub max_hits: usize,
    pub max_cell_entries: usize,
    pub origin_x: f64,
    pub origin_y: f64,
    pub cell: f64,
    pub cols: usize,
    pub rows: usize,
}

pub struct Core {
    pub ships: Bodies,
    pub rocks: Bodies,
    pub bullets: Bullets,
    pub hits: Hits,
    grid: Grid,
}

/// Earliest t in [0,1] where a point moving (x0,y0)+(dx,dy)*t is within `rr` of (cx,cy).
/// t = 0 if it already starts inside. The same operation order is used by the JS reference.
#[inline]
pub fn seg_circle(x0: f64, y0: f64, dx: f64, dy: f64, cx: f64, cy: f64, rr: f64) -> Option<f64> {
    let fx = x0 - cx;
    let fy = y0 - cy;
    let c = fx * fx + fy * fy - rr * rr;
    if c <= 0.0 {
        return Some(0.0);
    }
    let a = dx * dx + dy * dy;
    if a <= 0.0 {
        return None;
    }
    let b = fx * dx + fy * dy;
    if b >= 0.0 {
        return None;
    }
    let disc = b * b - a * c;
    if disc < 0.0 {
        return None;
    }
    let t = (-b - disc.sqrt()) / a;
    if t <= 1.0 {
        Some(t)
    } else {
        None
    }
}

impl Core {
    pub fn new(cfg: &Config) -> Core {
        let cells = cfg.cols * cfg.rows;
        assert!(cells > 0 && cfg.cell > 0.0);
        let mb = cfg.max_bullets;
        Core {
            ships: Bodies::new(cfg.max_ships),
            rocks: Bodies::new(cfg.max_rocks),
            bullets: Bullets {
                slots: Slots::new(mb),
                id: vec![0; mb],
                x: vec![0.0; mb],
                y: vec![0.0; mb],
                vx: vec![0.0; mb],
                vy: vec![0.0; mb],
                r: vec![0.0; mb],
                life: vec![0.0; mb],
                owner: vec![0; mb],
                flags: vec![0; mb],
                next_id: 1,
            },
            hits: Hits {
                count: 0,
                bullet_id: vec![0; cfg.max_hits],
                family: vec![0; cfg.max_hits],
                target_id: vec![0; cfg.max_hits],
                target_slot: vec![0; cfg.max_hits],
                t: vec![0.0; cfg.max_hits],
                x: vec![0.0; cfg.max_hits],
                y: vec![0.0; cfg.max_hits],
            },
            grid: Grid {
                ox: cfg.origin_x,
                oy: cfg.origin_y,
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

    pub fn spawn_bullet(&mut self, owner: u32, x: f64, y: f64, vx: f64, vy: f64, r: f64, life: f64, flags: u32) -> usize {
        let b = &mut self.bullets;
        let s = b.slots.alloc();
        b.id[s] = b.next_id;
        b.next_id = b.next_id.wrapping_add(1);
        b.x[s] = x;
        b.y[s] = y;
        b.vx[s] = vx;
        b.vy[s] = vy;
        b.r[s] = r;
        b.life[s] = life;
        b.owner[s] = owner;
        b.flags[s] = flags;
        s
    }

    pub fn kill_bullet(&mut self, slot: usize) {
        self.bullets.slots.free(slot);
    }

    fn build_grid(&mut self) {
        let g = &mut self.grid;
        for v in g.start.iter_mut() {
            *v = 0;
        }
        let cols = g.cols as usize;
        for pass in 0..2 {
            let t = if pass == 0 { &self.ships } else { &self.rocks };
            for s in 0..t.slots.high {
                if t.slots.alive[s] == 0 {
                    continue;
                }
                let r = t.r[s];
                let (x0, y0, x1, y1) = g.range(t.x[s] - r, t.y[s] - r, t.x[s] + r, t.y[s] + r);
                for cy in y0..=y1 {
                    for cx in x0..=x1 {
                        g.start[cy as usize * cols + cx as usize + 1] += 1;
                    }
                }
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
            let t = if pass == 0 { &self.ships } else { &self.rocks };
            let tag = if pass == 0 { 0 } else { ROCK_BIT };
            for s in 0..t.slots.high {
                if t.slots.alive[s] == 0 {
                    continue;
                }
                let r = t.r[s];
                let (x0, y0, x1, y1) = g.range(t.x[s] - r, t.y[s] - r, t.x[s] + r, t.y[s] + r);
                for cy in y0..=y1 {
                    for cx in x0..=x1 {
                        let c = cy as usize * cols + cx as usize;
                        let p = g.cursor[c] as usize;
                        g.items[p] = s as u32 | tag;
                        g.cursor[c] += 1;
                    }
                }
            }
        }
    }

    /// Advance one fixed step. Returns the number of hit events now in `hits`.
    pub fn step(&mut self, dt: f64) -> usize {
        self.hits.count = 0;
        self.ships.integrate(dt);
        self.rocks.integrate(dt);
        self.build_grid();
        let max_ships = self.ships.slots.alive.len();
        let cols = self.grid.cols as usize;
        for bs in 0..self.bullets.slots.high {
            if self.bullets.slots.alive[bs] == 0 {
                continue;
            }
            let (x0, y0) = (self.bullets.x[bs], self.bullets.y[bs]);
            let dx = self.bullets.vx[bs] * dt;
            let dy = self.bullets.vy[bs] * dt;
            let (x1, y1) = (x0 + dx, y0 + dy);
            let br = self.bullets.r[bs];
            let flags = self.bullets.flags[bs];
            let owner = self.bullets.owner[bs];
            let pierce = flags & FLAG_PIERCE != 0;
            let range0 = self.hits.count;
            // best (non-pierce): t, family, slot
            let mut best: Option<(f64, u32, u32)> = None;

            let g = &mut self.grid;
            g.epoch = g.epoch.wrapping_add(1);
            if g.epoch == 0 {
                for v in g.stamp.iter_mut() {
                    *v = 0;
                }
                g.epoch = 1;
            }
            let (cx0, cy0, cx1, cy1) = g.range(x0.min(x1) - br, y0.min(y1) - br, x0.max(x1) + br, y0.max(y1) + br);
            for cy in cy0..=cy1 {
                for cx in cx0..=cx1 {
                    let c = cy as usize * cols + cx as usize;
                    let (a, b) = (g.start[c] as usize, g.start[c + 1] as usize);
                    for k in a..b {
                        let item = g.items[k];
                        let is_rock = item & ROCK_BIT != 0;
                        let slot = (item & !ROCK_BIT) as usize;
                        if is_rock {
                            if flags & FLAG_SKIP_ROCKS != 0 {
                                continue;
                            }
                        } else if flags & FLAG_SKIP_SHIPS != 0 {
                            continue;
                        }
                        let si = if is_rock { max_ships + slot } else { slot };
                        if g.stamp[si] == g.epoch {
                            continue;
                        }
                        g.stamp[si] = g.epoch;
                        let t = if is_rock { &self.rocks } else { &self.ships };
                        if !is_rock && t.id[slot] == owner {
                            continue;
                        }
                        let rr = t.r[slot] + br;
                        if let Some(th) = seg_circle(x0, y0, dx, dy, t.x[slot], t.y[slot], rr) {
                            let fam = is_rock as u32;
                            if pierce {
                                let h = &mut self.hits;
                                let n = h.count;
                                assert!(n < h.t.len(), "crowd-core: hit buffer capacity exceeded");
                                h.bullet_id[n] = self.bullets.id[bs];
                                h.family[n] = fam;
                                h.target_id[n] = t.id[slot];
                                h.target_slot[n] = slot as u32;
                                h.t[n] = th;
                                h.x[n] = x0 + dx * th;
                                h.y[n] = y0 + dy * th;
                                h.count = n + 1;
                            } else if match best {
                                None => true,
                                Some(bb) => (th, fam, slot as u32) < bb,
                            } {
                                best = Some((th, fam, slot as u32));
                            }
                        }
                    }
                }
            }
            let mut dead = false;
            if pierce {
                // insertion sort this bullet's hits by (t, family, slot)
                let h = &mut self.hits;
                for i in range0 + 1..h.count {
                    let mut j = i;
                    while j > range0 && h.less(j, j - 1) {
                        h.swap(j, j - 1);
                        j -= 1;
                    }
                }
            } else if let Some((th, fam, slot)) = best {
                let t = if fam == FAMILY_ROCK { &self.rocks } else { &self.ships };
                let h = &mut self.hits;
                let n = h.count;
                assert!(n < h.t.len(), "crowd-core: hit buffer capacity exceeded");
                h.bullet_id[n] = self.bullets.id[bs];
                h.family[n] = fam;
                h.target_id[n] = t.id[slot as usize];
                h.target_slot[n] = slot;
                h.t[n] = th;
                h.x[n] = x0 + dx * th;
                h.y[n] = y0 + dy * th;
                h.count = n + 1;
                dead = true;
            }
            if !dead {
                self.bullets.x[bs] = x1;
                self.bullets.y[bs] = y1;
                self.bullets.life[bs] -= dt;
                dead = self.bullets.life[bs] <= 0.0;
            }
            if dead {
                self.bullets.slots.free(bs);
            }
        }
        self.hits.count
    }
}

// ---------------------------------------------------------------------------------------------
// Raw C exports (single global core). Tables: 0 ships, 1 rocks, 2 bullets, 3 hits.
// Columns (ptr via cc_ptr):
//  ships/rocks: 0 id u32, 1 gen u32, 2 x, 3 y, 4 vx, 5 vy, 6 r (f64), 7 alive u8
//  bullets:     0 id u32, 1 gen u32, 2 x, 3 y, 4 vx, 5 vy, 6 r, 7 life (f64), 8 owner u32, 9 flags u32, 10 alive u8
//  hits:        0 bullet_id u32, 1 family u32, 2 target_id u32, 3 target_slot u32, 4 t, 5 x, 6 y (f64)
// ---------------------------------------------------------------------------------------------
static mut CORE: Option<Core> = None;

#[allow(static_mut_refs)]
fn core() -> &'static mut Core {
    unsafe { CORE.as_mut().expect("crowd-core: cc_init not called") }
}

#[no_mangle]
#[allow(static_mut_refs, clippy::too_many_arguments)]
pub extern "C" fn cc_init(
    max_ships: u32,
    max_rocks: u32,
    max_bullets: u32,
    max_hits: u32,
    max_cell_entries: u32,
    origin_x: f64,
    origin_y: f64,
    cell: f64,
    cols: u32,
    rows: u32,
) {
    let cfg = Config {
        max_ships: max_ships as usize,
        max_rocks: max_rocks as usize,
        max_bullets: max_bullets as usize,
        max_hits: max_hits as usize,
        max_cell_entries: max_cell_entries as usize,
        origin_x,
        origin_y,
        cell,
        cols: cols as usize,
        rows: rows as usize,
    };
    unsafe {
        CORE = Some(Core::new(&cfg));
    }
}

#[no_mangle]
pub extern "C" fn cc_ship_add(id: u32, x: f64, y: f64, vx: f64, vy: f64, r: f64) -> u32 {
    core().ships.add(id, x, y, vx, vy, r) as u32
}
#[no_mangle]
pub extern "C" fn cc_ship_remove(slot: u32) {
    core().ships.slots.free(slot as usize)
}
#[no_mangle]
pub extern "C" fn cc_rock_add(id: u32, x: f64, y: f64, vx: f64, vy: f64, r: f64) -> u32 {
    core().rocks.add(id, x, y, vx, vy, r) as u32
}
#[no_mangle]
pub extern "C" fn cc_rock_remove(slot: u32) {
    core().rocks.slots.free(slot as usize)
}
#[no_mangle]
pub extern "C" fn cc_bullet_spawn(owner: u32, x: f64, y: f64, vx: f64, vy: f64, r: f64, life: f64, flags: u32) -> u32 {
    core().spawn_bullet(owner, x, y, vx, vy, r, life, flags) as u32
}
#[no_mangle]
pub extern "C" fn cc_bullet_kill(slot: u32) {
    core().kill_bullet(slot as usize)
}
#[no_mangle]
pub extern "C" fn cc_step(dt: f64) -> u32 {
    core().step(dt) as u32
}
#[no_mangle]
pub extern "C" fn cc_hit_count() -> u32 {
    core().hits.count as u32
}
/// Live entity count of a table (0 ships, 1 rocks, 2 bullets, 3 hits).
#[no_mangle]
pub extern "C" fn cc_count(table: u32) -> u32 {
    let c = core();
    match table {
        0 => c.ships.slots.count as u32,
        1 => c.rocks.slots.count as u32,
        2 => c.bullets.slots.count as u32,
        _ => c.hits.count as u32,
    }
}
/// Highest slot index ever used + 1 (iterate 0..high, skipping dead).
#[no_mangle]
pub extern "C" fn cc_high(table: u32) -> u32 {
    let c = core();
    match table {
        0 => c.ships.slots.high as u32,
        1 => c.rocks.slots.high as u32,
        2 => c.bullets.slots.high as u32,
        _ => c.hits.count as u32,
    }
}

fn bodies_ptr(b: &Bodies, col: u32) -> usize {
    match col {
        0 => b.id.as_ptr() as usize,
        1 => b.slots.gen.as_ptr() as usize,
        2 => b.x.as_ptr() as usize,
        3 => b.y.as_ptr() as usize,
        4 => b.vx.as_ptr() as usize,
        5 => b.vy.as_ptr() as usize,
        6 => b.r.as_ptr() as usize,
        7 => b.slots.alive.as_ptr() as usize,
        _ => panic!("crowd-core: bad column"),
    }
}

#[no_mangle]
pub extern "C" fn cc_ptr(table: u32, col: u32) -> u32 {
    let c = core();
    (match table {
        0 => bodies_ptr(&c.ships, col),
        1 => bodies_ptr(&c.rocks, col),
        2 => {
            let b = &c.bullets;
            match col {
                0 => b.id.as_ptr() as usize,
                1 => b.slots.gen.as_ptr() as usize,
                2 => b.x.as_ptr() as usize,
                3 => b.y.as_ptr() as usize,
                4 => b.vx.as_ptr() as usize,
                5 => b.vy.as_ptr() as usize,
                6 => b.r.as_ptr() as usize,
                7 => b.life.as_ptr() as usize,
                8 => b.owner.as_ptr() as usize,
                9 => b.flags.as_ptr() as usize,
                10 => b.slots.alive.as_ptr() as usize,
                _ => panic!("crowd-core: bad column"),
            }
        }
        _ => {
            let h = &c.hits;
            match col {
                0 => h.bullet_id.as_ptr() as usize,
                1 => h.family.as_ptr() as usize,
                2 => h.target_id.as_ptr() as usize,
                3 => h.target_slot.as_ptr() as usize,
                4 => h.t.as_ptr() as usize,
                5 => h.x.as_ptr() as usize,
                6 => h.y.as_ptr() as usize,
                _ => panic!("crowd-core: bad column"),
            }
        }
    }) as u32
}

#[cfg(test)]
mod tests;

/// Deterministic math. The core uses only + - * / sqrt floor (bit-exact in Rust and JS).
/// Never call std/libm sin cos atan2 hypot pow exp log here.
/// TODO: when a transcendental is needed, port V8 fdlibm from src/core/detMath.js into this module.
pub mod det_math {
    /// Distance is sqrt(dx*dx+dy*dy), never hypot.
    #[inline]
    pub fn dist(dx: f64, dy: f64) -> f64 {
        (dx * dx + dy * dy).sqrt()
    }
}

use super::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        // xorshift64*
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        x.wrapping_mul(0x2545F4914F6CDD1D)
    }
    fn f(&mut self, lo: f64, hi: f64) -> f64 {
        lo + (self.next() >> 11) as f64 / (1u64 << 53) as f64 * (hi - lo)
    }
}

fn cfg() -> Config {
    Config { max_ships: 64, max_rocks: 300, max_bullets: 600, max_hits: 4096, max_cell_entries: 20000,
        origin_x: -1000.0, origin_y: -1000.0, cell: 100.0, cols: 20, rows: 20 }
}

fn populate(seed: u64) -> Core {
    let mut r = Rng(seed | 1);
    let mut c = Core::new(&cfg());
    for i in 0..60 {
        c.ships.add(100 + i, r.f(-900.0, 900.0), r.f(-900.0, 900.0), r.f(-50.0, 50.0), r.f(-50.0, 50.0), r.f(10.0, 30.0));
    }
    for i in 0..300 {
        c.rocks.add(1000 + i, r.f(-1100.0, 1100.0), r.f(-1100.0, 1100.0), r.f(-5.0, 5.0), r.f(-5.0, 5.0), r.f(5.0, 60.0));
    }
    for i in 0..500 {
        let fl = if i % 5 == 0 { FLAG_PIERCE } else if i % 7 == 0 { FLAG_SKIP_ROCKS } else { 0 };
        c.spawn_bullet(100 + (i % 60), r.f(-1000.0, 1000.0), r.f(-1000.0, 1000.0), r.f(-1500.0, 1500.0), r.f(-1500.0, 1500.0), r.f(0.5, 3.0), r.f(0.5, 3.0), fl);
    }
    c
}

#[derive(Debug, PartialEq)]
struct Hit { bid: u32, fam: u32, tid: u32, t: u64, x: u64, y: u64 }

fn hits_of(c: &Core) -> Vec<Hit> {
    (0..c.hits.count).map(|i| Hit { bid: c.hits.bullet_id[i], fam: c.hits.family[i], tid: c.hits.target_id[i],
        t: c.hits.t[i].to_bits(), x: c.hits.x[i].to_bits(), y: c.hits.y[i].to_bits() }).collect()
}

/// Independent brute force over the pre-step state (no grid).
fn brute(c: &Core, dt: f64) -> Vec<Hit> {
    let mut out = Vec::new();
    let pos = |b: &Bodies, s: usize| (b.x[s] + b.vx[s] * dt, b.y[s] + b.vy[s] * dt);
    for bs in 0..c.bullets.slots.high {
        if c.bullets.slots.alive[bs] == 0 { continue; }
        let b = &c.bullets;
        let (x0, y0, dx, dy) = (b.x[bs], b.y[bs], b.vx[bs] * dt, b.vy[bs] * dt);
        let mut cand: Vec<(f64, u32, u32, u32)> = Vec::new(); // t, fam, slot, id
        for fam in 0..2u32 {
            let t = if fam == 0 { &c.ships } else { &c.rocks };
            if fam == 0 && b.flags[bs] & FLAG_SKIP_SHIPS != 0 { continue; }
            if fam == 1 && b.flags[bs] & FLAG_SKIP_ROCKS != 0 { continue; }
            for s in 0..t.slots.high {
                if t.slots.alive[s] == 0 { continue; }
                if fam == 0 && t.id[s] == b.owner[bs] { continue; }
                let (cx, cy) = pos(t, s);
                if let Some(th) = seg_circle(x0, y0, dx, dy, cx, cy, t.r[s] + b.r[bs]) {
                    cand.push((th, fam, s as u32, t.id[s]));
                }
            }
        }
        cand.sort_by(|a, b| (a.0, a.1, a.2).partial_cmp(&(b.0, b.1, b.2)).unwrap());
        if b.flags[bs] & FLAG_PIERCE == 0 { cand.truncate(1); }
        for (th, fam, _s, id) in cand {
            out.push(Hit { bid: b.id[bs], fam, tid: id, t: th.to_bits(), x: (x0 + dx * th).to_bits(), y: (y0 + dy * th).to_bits() });
        }
    }
    out
}

#[test]
fn hits_match_brute_force_over_seeds() {
    let mut total = 0;
    for seed in 1..=40u64 {
        let mut c = populate(seed * 7919);
        for _ in 0..5 {
            let want = brute(&c, 1.0 / 60.0);
            c.step(1.0 / 60.0);
            assert_eq!(hits_of(&c), want, "seed {seed}");
            total += want.len();
        }
    }
    assert!(total > 200, "scenario too sparse to prove anything: {total}");
}

#[test]
fn grid_edges_and_outside_world() {
    // bullets and targets beyond the grid clamp into edge cells and still hit
    let mut c = Core::new(&cfg());
    c.ships.add(1, 5000.0, 5000.0, 0.0, 0.0, 20.0);
    c.rocks.add(2, -9000.0, 0.0, 0.0, 0.0, 20.0);
    c.spawn_bullet(0, 4950.0, 5000.0, 6000.0, 0.0, 1.0, 1.0, 0);
    c.spawn_bullet(0, -9100.0, 0.0, 6000.0, 0.0, 1.0, 1.0, 0);
    assert_eq!(c.step(1.0 / 60.0), 2);
}

#[test]
fn deterministic_bit_for_bit() {
    let run = || {
        let mut c = populate(12345);
        let mut log = Vec::new();
        for _ in 0..30 {
            c.step(1.0 / 60.0);
            log.push(hits_of(&c));
        }
        let cols: Vec<u64> = (0..c.bullets.slots.high).map(|i| c.bullets.x[i].to_bits() ^ c.bullets.life[i].to_bits()).collect();
        let sh: Vec<u64> = (0..c.ships.slots.high).map(|i| c.ships.x[i].to_bits()).collect();
        (log, cols, sh)
    };
    assert!(run() == run());
}

#[test]
fn slot_order_rules() {
    let mut c = Core::new(&cfg());
    let a: Vec<usize> = (0..5).map(|i| c.ships.add(i, 0.0, 0.0, 0.0, 0.0, 1.0)).collect();
    assert_eq!(a, vec![0, 1, 2, 3, 4]); // insertion order == slot order
    c.ships.slots.free(3);
    c.ships.slots.free(1);
    assert_eq!(c.ships.add(10, 0.0, 0.0, 0.0, 0.0, 1.0), 1); // lowest free first
    assert_eq!(c.ships.add(11, 0.0, 0.0, 0.0, 0.0, 1.0), 3);
    assert_eq!(c.ships.add(12, 0.0, 0.0, 0.0, 0.0, 1.0), 5);
    assert_eq!(c.ships.slots.gen[1], 1); // generation bumped on removal
    assert_eq!(c.ships.slots.gen[0], 0);
}

#[test]
fn hit_order_by_bullet_slot_then_t_and_expiry() {
    let mut c = Core::new(&cfg());
    for i in 0..4 { c.rocks.add(50 + i, 100.0 + 40.0 * i as f64, 0.0, 0.0, 0.0, 5.0); }
    // slot 0 piercing along the row (hits in ascending t even though rock slots ascend with x)
    c.spawn_bullet(0, 300.0, 0.0, -9000.0, 0.0, 1.0, 5.0, FLAG_PIERCE);
    c.spawn_bullet(0, 90.0, 0.0, 600.0, 0.0, 1.0, 5.0, 0);
    c.spawn_bullet(0, 0.0, 500.0, 1.0, 0.0, 1.0, 1.0 / 60.0, 0); // expires this step
    let n = c.step(1.0 / 60.0);
    let ids: Vec<u32> = (0..n).map(|i| c.hits.target_id[i]).collect();
    assert_eq!(ids, vec![53, 52, 50]);
    assert!(c.hits.t[0] < c.hits.t[1]);
    assert_eq!(c.bullets.slots.count, 1); // slot 0 survives, the other two died (hit, expiry)
    assert_eq!(c.spawn_bullet(0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0), 1); // reuses lowest free
}

#[test]
fn owner_not_hit_and_t0_overlap() {
    let mut c = Core::new(&cfg());
    c.ships.add(7, 0.0, 0.0, 0.0, 0.0, 10.0);
    c.spawn_bullet(7, 0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0);
    assert_eq!(c.step(1.0 / 60.0), 0);
    c.spawn_bullet(8, 0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0);
    assert_eq!(c.step(1.0 / 60.0), 1);
    assert_eq!(c.hits.t[0], 0.0);
}

#[test]
#[should_panic(expected = "capacity")]
fn overflow_asserts() {
    let mut c = Core::new(&Config { max_bullets: 2, ..cfg() });
    for _ in 0..3 { c.spawn_bullet(0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 0); }
}

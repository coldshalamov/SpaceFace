use super::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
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
    fn u(&mut self, n: usize) -> usize {
        (self.next() >> 33) as usize % n
    }
}

fn cfg() -> Config {
    Config { max_xf: 1200, max_ships: 64, max_rocks: 300, max_bullets: 600, max_pickups: 16, max_hits: 4096,
        max_cell_entries: 40000, origin_x: -1000.0, origin_z: -1000.0, cell: 100.0, cols: 20, rows: 20 }
}

/// Reference model of the TransformTable slot rule: lowest free slot, spawn-order list.
#[test]
fn order_rule_matches_reference_model() {
    let mut r = Rng(7);
    let mut o = Order::new(64);
    let mut live: Vec<usize> = Vec::new(); // spawn order
    for _ in 0..20000 {
        if live.len() < 64 && (live.is_empty() || r.u(100) < 52) {
            let want = (0..64).find(|s| !live.contains(s)).unwrap();
            let got = o.alloc();
            assert_eq!(got, want);
            live.push(got);
        } else {
            let i = r.u(live.len());
            let s = live.remove(i);
            assert!(o.free(s));
            assert!(!o.free(s));
        }
        assert_eq!(o.slots(), live);
        assert_eq!(o.count, live.len());
    }
}

#[test]
fn transform_columns_are_one_contiguous_block() {
    let mut c = Core::new(&cfg());
    let a = c.xf_alloc(11.0);
    let b = c.xf_alloc(12.0);
    c.xf.set(0, b, 5.0); // pos.x
    c.xf.set(8, b, 6.0); // vel.z
    assert_eq!(c.xf.cols[b], 5.0);
    assert_eq!(c.xf.cols[8 * c.xf.cap + b], 6.0);
    assert_eq!(c.xf.id(a), 11.0);
    assert_eq!(c.xf.cols.len(), 10 * 1200);
    c.xf_free(a);
    assert_eq!(c.xf_alloc(13.0), a); // lowest-free reuse, zeroed
    assert_eq!(c.xf.col(0, a), 0.0);
}

#[test]
fn hypot_matches_kahan_reference_cases() {
    assert_eq!(hypot2(3.0, 4.0), 5.0);
    assert_eq!(hypot2(0.0, 0.0), 0.0);
    assert!(hypot2(f64::NAN, 1.0).is_nan());
    assert_eq!(hypot2(f64::INFINITY, f64::NAN), f64::INFINITY);
}

#[test]
fn hit_nearest_ties_to_earlier_spawn_and_dies() {
    let mut c = Core::new(&cfg());
    let s0 = c.xf_alloc(1.0);
    let s1 = c.xf_alloc(2.0);
    let b = c.xf_alloc(3.0);
    for &s in &[s0, s1] { c.xf.set(0, s, 100.0); c.xf.set(2, s, 0.0); }
    c.ship_add(s1, 10.0, 1, 1); // added first to the family, but spawned later
    c.ship_add(s0, 10.0, 1, 1);
    c.xf.set(0, b, 0.0);
    c.xf.set(6, b, 6000.0);
    c.bullet_add(b, 99.0, 1.0, 5.0, 0, 1, 1, 0.0, 0.0, 0.0);
    assert_eq!(c.step(1.0 / 60.0), 1);
    assert_eq!(c.hits.target_xf[0] as usize, s0); // both at t = same? no: identical geometry -> lower seq wins
    assert_eq!(c.bullets.f.order.count, 0);
    assert_eq!(c.deaths.reason[0], DEATH_HIT);
}

#[test]
fn owner_skipped_and_ttl_expiry() {
    let mut c = Core::new(&cfg());
    let s = c.xf_alloc(7.0);
    c.ship_add(s, 10.0, 1, 1);
    let b = c.xf_alloc(8.0);
    c.bullet_add(b, 7.0, 1.0, 1.0 / 60.0, 0, 1, 1, 0.0, 0.0, 0.0);
    assert_eq!(c.step(1.0 / 60.0), 0);
    assert_eq!(c.deaths.reason[0], DEATH_TTL);
    assert_eq!(c.bullets.f.order.count, 0);
}

#[test]
#[should_panic(expected = "capacity")]
fn overflow_asserts() {
    let mut c = Core::new(&Config { max_xf: 2, ..cfg() });
    for _ in 0..3 { c.xf_alloc(0.0); }
}

#[test]
fn grid_matches_brute_force() {
    let mut r = Rng(99);
    let mut c = Core::new(&cfg());
    let mut tg: Vec<(usize, f64)> = Vec::new();
    for i in 0..60 {
        let s = c.xf_alloc(100.0 + i as f64);
        c.xf.set(0, s, r.f(-900.0, 900.0)); c.xf.set(2, s, r.f(-900.0, 900.0));
        let rad = r.f(10.0, 30.0);
        c.ship_add(s, rad, 1, 1);
        tg.push((s, rad));
    }
    for i in 0..300 {
        let s = c.xf_alloc(1000.0 + i as f64);
        c.xf.set(0, s, r.f(-1100.0, 1100.0)); c.xf.set(2, s, r.f(-1100.0, 1100.0));
        let rad = r.f(5.0, 60.0);
        c.rock_add(s, rad, 1, 1);
        tg.push((s, rad));
    }
    for i in 0..500 {
        let b = c.xf_alloc(5000.0 + i as f64);
        c.xf.set(0, b, r.f(-1000.0, 1000.0)); c.xf.set(2, b, r.f(-1000.0, 1000.0));
        c.xf.set(6, b, r.f(-1500.0, 1500.0)); c.xf.set(8, b, r.f(-1500.0, 1500.0));
        c.bullet_add(b, 0.0, r.f(0.5, 3.0), 5.0, 0, 1, 1, 0.0, 0.0, 0.0);
    }
    let dt = 1.0 / 60.0;
    // brute force on pre-step state, mirroring step's order
    let mut want = Vec::new();
    let mut brow = c.bullets.f.order.head;
    while brow >= 0 {
        let bs = brow as usize;
        let bxf = c.bullets.f.xf[bs] as usize;
        let (px, pz) = (c.xf.px(bxf), c.xf.pz(bxf));
        let (ex, ez) = (px + c.xf.col(6, bxf) * dt, pz + c.xf.col(8, bxf) * dt);
        let br = c.bullets.f.r[bs];
        let mut best: Option<(f64, usize, u64)> = None;
        for &(s, rad) in &tg {
            let (tx, tz) = {
                let (x, z) = (c.xf.px(s), c.xf.pz(s));
                (x + c.xf.col(6, s) * dt, z + c.xf.col(8, s) * dt)
            };
            if let Some(h) = segment_circle_hit(px, pz, ex, ez, tx, tz, br + rad) {
                let seq = c.xf.seq[s];
                if best.map_or(true, |(t, _, q)| h.t < t || (h.t == t && seq < q)) { best = Some((h.t, s, seq)); }
            }
        }
        if let Some((t, s, _)) = best { want.push((bxf, s, t)); }
        brow = c.bullets.f.order.next[bs];
    }
    let n = c.step(dt);
    assert_eq!(n, want.len());
    assert!(n > 20, "scenario too sparse: {n}");
    for (i, w) in want.iter().enumerate() {
        assert_eq!(c.hits.bullet_xf[i] as usize, w.0);
        assert_eq!(c.hits.target_xf[i] as usize, w.1);
        assert_eq!(c.hits.t[i].to_bits(), w.2.to_bits());
    }
}

#[test]
fn fly_batch_is_f32_substeps() {
    let mut c = Core::new(&cfg());
    let h = (((1.0f64 / 60.0) as f32) / 6.0f32) as f64;
    c.fly[0][0] = -2319.52099609375; c.fly[1][0] = -2197.43798828125;
    c.fly[2][0] = -321.4190979003906; c.fly[3][0] = -60.34737777709961;
    c.fly_batch(1, 1, 6, h);
    // the swarm-restart tick-357 bullet: Rapier's own result for this step
    assert_eq!(c.fly[0][0], -2324.8779296875);
    assert_eq!(c.fly[1][0], -2198.4443359375);
}

/// The lane instance (src/core/crowdCore/loader.js LANE_CORE_CONFIG) owns state.transforms. A run
/// reset must leave it indistinguishable from a fresh core, and a JS table taking its slots over
/// (coreTransformTable.js evict) rebuilds the allocator from `high` + `live` alone: every slot
/// below `high` that is not live is free, and the next fresh slot is `high`.
#[test]
fn lane_table_reset_equals_fresh_and_high_live_rebuild_the_allocator() {
    let lane = Config { max_xf: 16384, max_ships: 1024, max_rocks: 4096, max_bullets: 8192, max_pickups: 2048,
        max_hits: 8192, max_cell_entries: 131072, origin_x: -16384.0, origin_z: -16384.0, cell: 128.0, cols: 256, rows: 256 };
    let mut c = Core::new(&lane);
    assert_eq!(c.xf.cap, 16384);
    assert_eq!(c.fly[0].len(), 8192);
    let mut r = Rng(99);
    let mut live: Vec<usize> = Vec::new();
    for i in 0..30000 {
        if live.is_empty() || (live.len() < 5000 && r.u(100) < 55) {
            let s = c.xf_alloc(i as f64);
            c.xf.set(0, s, r.f(-5000.0, 5000.0));
            c.xf.set(8, s, r.f(-300.0, 300.0));
            live.push(s);
        } else {
            let s = live.remove(r.u(live.len()));
            assert!(c.xf_free(s));
        }
    }
    for _ in 0..400 {
        let s = live.remove(r.u(live.len()));
        assert!(c.xf_free(s));
    }
    // the allocator a JS table rebuilds from high + live picks the same slots as the core
    let high = c.xf.order.high;
    let free: Vec<usize> = (0..high).filter(|&s| c.xf.order.live[s] == 0).collect();
    assert!(free.len() > 100, "scenario too dense: {} free", free.len());
    for want in free.iter().copied().chain(high..high + 10) {
        let got = c.xf_alloc(-1.0);
        assert_eq!(got, want);
        assert_eq!(c.xf.col(0, got), 0.0);
        assert_eq!(c.xf.id(got), -1.0);
    }
    c.reset();
    let fresh = Core::new(&lane);
    assert_eq!(c.xf.order.count, 0);
    assert_eq!(c.xf.order.head, -1);
    assert_eq!(c.xf.order.high, 0);
    assert!(c.xf.cols.iter().all(|&v| v == 0.0 && v.is_sign_positive()));
    assert_eq!(c.xf.cols.len(), fresh.xf.cols.len());
    let mut f2 = fresh;
    for i in 0..64 {
        assert_eq!(c.xf_alloc(i as f64), f2.xf_alloc(i as f64));
    }
    assert_eq!(c.xf.order.slots(), f2.xf.order.slots());
    assert_eq!(c.xf.seq[..64], f2.xf.seq[..64]);
}

// ---------------------------------------------------------------------------------------------
// Free flight (flight.rs). The node parity test (test/core-free-flight-parity.test.mjs) holds the
// kernel to a live Rapier world; these pin values recorded from that Rapier build.
// ---------------------------------------------------------------------------------------------
const H60: f64 = ((1.0f64 / 60.0) as f32 / 6.0) as f64;

#[test]
fn free_flight_reproduces_recorded_rapier_steps() {
    // Rapier 0.30.1: x 1.3, z -2.7, yaw 0.4, v (3.1, -1.7), wy 0.9, damping 0.3 / 0.5, five steps.
    let mut f = Free::new(4);
    let r = f.add(9, 1.3, -2.7, -0.19866932928562164, 0.9800665974617004, 3.1, -1.7, 0.9, 0.3, 0.5, 0.4, 0.25);
    f.fly(1, 1, 6, H60, 1.0 / 60.0);
    assert_eq!(f.x[r] as f64, 1.3516664505004883);
    assert_eq!(f.z[r] as f64, -2.728332757949829);
    assert_eq!(f.qy[r] as f64, -0.19131334125995636);
    assert_eq!(f.qw[r] as f64, 0.9815289974212646);
    assert_eq!(f.vx[r] as f64, 3.0845770835876465);
    assert_eq!(f.vz[r] as f64, -1.6915422677993774);
    assert_eq!(f.wy[r] as f64, 0.8925619721412659);
    f.fly(1, 4, 6, H60, 1.0 / 60.0);
    assert_eq!(f.x[r] as f64, 1.5557746887207031);
    assert_eq!(f.z[r] as f64, -2.8402631282806396);
    assert_eq!(f.qy[r] as f64, -0.1623924821615219);
    assert_eq!(f.qw[r] as f64, 0.9867262840270996);
    assert_eq!(f.vx[r] as f64, 3.023648738861084);
    assert_eq!(f.vz[r] as f64, -1.6581300497055054);
    assert_eq!(f.wy[r] as f64, 0.8634195327758789);
}

#[test]
fn free_impulses_match_recorded_rapier() {
    // Rapier 0.30.1: mass 2.7, inertia (1, 3.3, 1), v (1, 0), wy 0.5, one step, then
    // applyImpulse (0.37, 5, -0.2) and applyTorqueImpulse (0, 0.77, 0).
    let mut f = Free::new(1);
    let r = f.add(FREE_NO_XF, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.5, 0.0, 0.0, (1.0f32 / 2.7f32) as f64, (1.0f32 / 3.3f32) as f64);
    f.fly(1, 1, 6, H60, 1.0 / 60.0);
    f.impulse(r, 0.37, -0.2);
    assert_eq!(f.vx[r] as f64, 1.1370370388031006);
    assert_eq!(f.vz[r] as f64, -0.07407407462596893);
    f.torque_impulse(r, 0.77);
    assert_eq!(f.wy[r] as f64, 0.7333332896232605);
}

#[test]
fn free_rows_are_dense_and_removal_moves_the_last_row() {
    let mut f = Free::new(8);
    for i in 0..4 {
        f.add(100 + i, i as f64, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0);
    }
    assert_eq!(f.remove(1), 103);
    assert_eq!((f.xf[1], f.x[1], f.count), (103, 3.0, 3));
    assert_eq!(f.remove(2), FREE_NO_XF);
    assert_eq!(f.count, 2);
    assert_eq!(f.xf[2], FREE_NO_XF);
    // fly(n) touches rows 0..n only
    f.fly(1, 1, 6, H60, 1.0 / 60.0);
    assert!(f.x[0] != 0.0);
    assert_eq!(f.x[1], 3.0);
    // steps=k is k single steps
    let (mut g, mut k) = (Free::new(1), Free::new(1));
    for t in [&mut g, &mut k] {
        t.add(0, 5.0, -7.0, -0.3, 0.9539392, 12.5, -3.25, 4.0, 0.7, 1.1, 1.0, 1.0);
    }
    g.fly(1, 3, 6, H60, 1.0 / 60.0);
    for _ in 0..3 {
        k.fly(1, 1, 6, H60, 1.0 / 60.0);
    }
    for (a, b) in [(&g.x, &k.x), (&g.z, &k.z), (&g.qy, &k.qy), (&g.qw, &k.qw), (&g.vx, &k.vx), (&g.vz, &k.vz), (&g.wy, &k.wy)] {
        assert_eq!(a[0].to_bits(), b[0].to_bits());
    }
    let mut c = Core::new(&cfg());
    assert_eq!(c.free.cap, 64 + 300);
    c.free.add(0, 1.0, 1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0);
    c.reset();
    assert_eq!(c.free.count, 0);
}

#[test]
#[should_panic]
fn free_capacity_asserts() {
    let mut f = Free::new(1);
    f.add(0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0);
    f.add(0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0);
}

#[test]
fn free_yaw_kick_is_the_owners_f64_set_angvel() {
    let mut f = Free::new(1);
    let r = f.add(0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.7, 0.0, 0.0, 1.0, 1.0);
    f.yaw_kick(r, 0.77, 3.3);
    assert_eq!(f.wy[r], (0.7f32 as f64 - 0.77 / 3.3) as f32);
}

// ---------------------------------------------------------------------------------------------
// Near test (flight.rs Near): the cell hash is only a prefilter, so every answer must equal the
// brute-force answer of the exact pair predicate (which the JS twin evaluates the same way).
// ---------------------------------------------------------------------------------------------
fn near_brute(n: &Near, count: usize, a: usize, k: f64, pred: f64, horizon: f64) -> bool {
    (0..count).any(|b| b != a && near_pair(n.cx[a], n.cz[a], n.rr[a], n.vx[a], n.vz[a], k,
        n.cx[b], n.cz[b], n.hx[b], n.hz[b], n.rr[b], n.vx[b], n.vz[b], pred, horizon))
}

#[test]
fn near_pair_is_the_spec_range() {
    let (pred, h) = (3.5, 8.0 / 60.0);
    // Two resting circles r 4 and 6: near up to centre distance 4 + 6 + 3.5 = 13.5.
    assert!(near_pair(0.0, 0.0, 4.0, 0.0, 0.0, 1.0, 13.5, 0.0, 0.0, 0.0, 6.0, 0.0, 0.0, pred, h));
    assert!(!near_pair(0.0, 0.0, 4.0, 0.0, 0.0, 1.0, 13.5001, 0.0, 0.0, 0.0, 6.0, 0.0, 0.0, pred, h));
    // k = 2 doubles the whole range.
    assert!(near_pair(0.0, 0.0, 4.0, 0.0, 0.0, 2.0, 27.0, 0.0, 0.0, 0.0, 6.0, 0.0, 0.0, pred, h));
    assert!(!near_pair(0.0, 0.0, 4.0, 0.0, 0.0, 2.0, 27.001, 0.0, 0.0, 0.0, 6.0, 0.0, 0.0, pred, h));
    // Closing at 300 WU/s adds 300 * 8 ticks = 40 WU of reach.
    assert!(near_pair(0.0, 0.0, 4.0, 300.0, 0.0, 1.0, 53.4, 0.0, 0.0, 0.0, 6.0, 0.0, 0.0, pred, h));
    assert!(!near_pair(0.0, 0.0, 4.0, 300.0, 0.0, 1.0, 53.6, 0.0, 0.0, 0.0, 6.0, 0.0, 0.0, pred, h));
    // A box: distance is to its edge, not its centre.
    assert!(near_pair(0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 104.0, 0.0, 100.0, 5.0, 0.0, 0.0, 0.0, pred, h));
    assert!(!near_pair(0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 104.6, 0.0, 100.0, 5.0, 0.0, 0.0, 0.0, pred, h));
}

#[test]
fn near_run_equals_brute_force() {
    let mut r = Rng(31);
    let (pred, h) = (3.5, 8.0 / 60.0);
    let mut near = Near::new(600, 2000);
    for round in 0..40 {
        let n = 1 + r.u(500);
        for b in 0..n {
            let wide = r.u(10) == 0;
            near.cx[b] = r.f(-3000.0, 3000.0);
            near.cz[b] = r.f(-3000.0, 3000.0);
            let span = if r.u(4) == 0 { 2000.0 } else { 300.0 };
            near.hx[b] = if wide { r.f(0.0, span) } else { 0.0 };
            near.hz[b] = if wide { r.f(0.0, 200.0) } else { 0.0 };
            near.rr[b] = r.f(0.0, 40.0);
            let fast = r.u(6) == 0;
            near.vx[b] = r.f(-1.0, 1.0) * if fast { 400.0 } else { 10.0 };
            near.vz[b] = r.f(-1.0, 1.0) * if fast { 400.0 } else { 10.0 };
        }
        // Clusters so plenty of queries sit on the edge of their range.
        for b in 1..n {
            if r.u(3) == 0 {
                let o = r.u(b);
                let ang = r.f(0.0, 6.283);
                let d = near.rr[b] + near.rr[o] + pred + r.f(-2.0, 60.0);
                near.cx[b] = near.cx[o] + d * ang.cos();
                near.cz[b] = near.cz[o] + d * ang.sin();
                near.hx[b] = 0.0;
                near.hz[b] = 0.0;
            }
        }
        let nq = r.u(n + 1);
        for q in 0..nq {
            near.q_solid[q] = r.u(n) as u32;
            near.q_k[q] = if r.u(2) == 0 { 1.0 } else { 2.0 };
        }
        let cell = [32.0, 128.0, 500.0][round % 3];
        let count = near.run(n, nq, pred, h, cell);
        let mut expect = 0;
        for q in 0..nq {
            let want = near_brute(&near, n, near.q_solid[q] as usize, near.q_k[q], pred, h);
            assert_eq!(near.q_out[q] != 0, want, "round {round} query {q}");
            expect += want as u32;
        }
        assert_eq!(count, expect);
    }
}

#[test]
fn near_overflowing_hash_entries_still_answers_exactly() {
    let (pred, h) = (3.5, 8.0 / 60.0);
    let mut near = Near::new(64, 4); // almost no entries: nearly everything is a big solid
    for b in 0..64 {
        near.cx[b] = (b % 8) as f64 * 20.0;
        near.cz[b] = (b / 8) as f64 * 20.0;
        near.rr[b] = if b == 63 { 1.0 } else { 3.0 };
        near.hx[b] = 0.0;
        near.hz[b] = 0.0;
        near.vx[b] = 0.0;
        near.vz[b] = 0.0;
    }
    for q in 0..64 {
        near.q_solid[q] = q as u32;
        near.q_k[q] = 1.0;
    }
    near.run(64, 64, pred, h, 16.0);
    for q in 0..64 {
        assert_eq!(near.q_out[q] != 0, near_brute(&near, 64, q, 1.0, pred, h));
    }
    // A lone solid is never near itself; an empty query list answers nothing.
    let mut one = Near::new(2, 8);
    one.rr[0] = 5.0;
    one.q_solid[0] = 0;
    one.q_k[0] = 2.0;
    assert_eq!(one.run(1, 1, pred, h, 128.0), 0);
    assert_eq!(one.run(1, 0, pred, h, 128.0), 0);
}

#[test]
fn free_load_marks_scratch_rows_live() {
    let mut f = Free::new(4);
    f.x[0] = 1.0;
    f.qw[0] = 1.0;
    f.vx[0] = 6.0;
    f.load(1);
    f.fly(1, 1, 6, H60, 1.0 / 60.0);
    assert!(f.x[0] > 1.0);
    let c = Core::new(&cfg());
    assert_eq!(c.near.cap, 1200);
}

//! Free flight: bodies that fly with nothing near them, outside Rapier.
//!
//! A free body is a planar rigid body (the game's ground plane is x/z; Y translation and X/Z
//! rotation are locked) with no contact, no joint and no force: exactly what Rapier 0.30.1
//! (@dimforge/rapier3d-compat 0.19.3) integrates for an unconstrained dynamic body. This module
//! reproduces that integration bit for bit in f32 (test/core-free-flight-parity.test.mjs holds it
//! to a standalone Rapier world; src/core/crowdCore/coreFreeFlight.js holds the bit-equal JS twin).
//!
//! Rapier's step for such a body, measured against the installed build (not read from source):
//!  - dt is the world timestep in f32; the solver runs N = numSolverIterations substeps of
//!    h = f32(f32(dt) / N) (the caller passes h, as for cc_fly_batch);
//!  - each substep, with the velocities read at the start of the step:
//!      x = x + vx*h, z = z + vz*h                                (every op rounded to f32)
//!      q = normalize(q + 0.5 * (0, wy*h, 0) (x) q)              (first-order quaternion step)
//!    which for a pure-yaw quaternion (0, qy, 0, qw) is
//!      a = (wy*h)*0.5; y = qy + a*qw; w = qw - a*qy; n = sqrt(y*y + w*w); qy = y/n; qw = w/n
//!    (normalize divides by the norm; multiplying by 1/n differs);
//!  - the velocities first take Rapier's zero force increment (v + 0: a -0 becomes +0);
//!  - after the substeps, damping on the velocities once per step:
//!      v = v * (1 / (1 + dt*linearDamping)), wy = wy * (1 / (1 + dt*angularDamping));
//!  - the centre of mass is the body origin (a non-zero local COM is not modelled here).
//! Impulses (RigidBody.applyImpulse / applyTorqueImpulse on a planar body):
//!      v = v + j*invMass, invMass = 1/mass                       (f32)
//!      wy = wy + m*t, m = (r*invI)*r, r = qw*qw + qy*qy, invI = 1/inertiaY
//!    (r is the yy entry of the f32 rotation matrix; Rapier's world inverse inertia is
//!    R * diag(invI) * R^T with the locked axes zeroed). The game's own yaw kick does not call
//!    applyTorqueImpulse: it writes setAngvel(wy - t/inertiaY) in f64 (`yaw_kick`).
//!
//! Rows are dense (0..count) and order-free: each body flies alone, so the iteration order never
//! changes a result. Removal moves the last row into the hole.

/// No transform slot bound to a row.
pub const FREE_NO_XF: u32 = u32::MAX;

pub struct Free {
    pub cap: usize,
    pub count: usize,
    /// Transform slot of the entity this body flies (FREE_NO_XF when none).
    pub xf: Vec<u32>,
    pub x: Vec<f32>,
    pub z: Vec<f32>,
    /// Rotation about +Y as Rapier's unit quaternion (0, qy, 0, qw).
    pub qy: Vec<f32>,
    pub qw: Vec<f32>,
    pub vx: Vec<f32>,
    pub vz: Vec<f32>,
    /// Rapier's angular velocity about +Y (the game's yaw rate is -wy).
    pub wy: Vec<f32>,
    pub lin_damp: Vec<f32>,
    pub ang_damp: Vec<f32>,
    pub inv_mass: Vec<f32>,
    pub inv_inertia: Vec<f32>,
}

/// One Rapier step of one free body (`substeps` substeps of `h`, then damping with `dt`), in place.
#[inline]
#[allow(clippy::too_many_arguments)]
pub fn free_step(x: &mut f32, z: &mut f32, qy: &mut f32, qw: &mut f32, vx: &mut f32, vz: &mut f32, wy: &mut f32,
    lin_factor: f32, ang_factor: f32, substeps: u32, h: f32) {
    // Rapier adds the (zero) force increment to the solver velocities first: -0 becomes +0.
    let (ux, uz, uw) = (*vx + 0.0, *vz + 0.0, *wy + 0.0);
    let (ax, az, a) = (ux * h, uz * h, (uw * h) * 0.5);
    let (mut px, mut pz, mut y, mut w) = (*x, *z, *qy, *qw);
    for _ in 0..substeps {
        px = px + ax;
        pz = pz + az;
        let ny = y + a * w;
        let nw = w - a * y;
        let n = (ny * ny + nw * nw).sqrt();
        y = ny / n;
        w = nw / n;
    }
    *x = px;
    *z = pz;
    *qy = y;
    *qw = w;
    *vx = ux * lin_factor;
    *vz = uz * lin_factor;
    *wy = uw * ang_factor;
}

/// Rapier's per-step damping multiplier: 1 / (1 + dt*damping), in f32.
#[inline]
pub fn damping_factor(dt: f32, damping: f32) -> f32 {
    1.0 / (1.0 + dt * damping)
}

impl Free {
    pub fn new(cap: usize) -> Free {
        Free {
            cap,
            count: 0,
            xf: vec![FREE_NO_XF; cap],
            x: vec![0.0; cap],
            z: vec![0.0; cap],
            qy: vec![0.0; cap],
            qw: vec![1.0; cap],
            vx: vec![0.0; cap],
            vz: vec![0.0; cap],
            wy: vec![0.0; cap],
            lin_damp: vec![0.0; cap],
            ang_damp: vec![0.0; cap],
            inv_mass: vec![0.0; cap],
            inv_inertia: vec![0.0; cap],
        }
    }

    pub fn reset(&mut self) {
        self.count = 0;
    }

    /// Append a body; returns its row. Every value is rounded to f32 here (Rapier stores f32).
    #[allow(clippy::too_many_arguments)]
    pub fn add(&mut self, xf: u32, x: f64, z: f64, qy: f64, qw: f64, vx: f64, vz: f64, wy: f64,
        lin_damp: f64, ang_damp: f64, inv_mass: f64, inv_inertia: f64) -> usize {
        assert!(self.count < self.cap, "crowd-core: free-body capacity exceeded");
        let r = self.count;
        self.count += 1;
        self.xf[r] = xf;
        self.x[r] = x as f32;
        self.z[r] = z as f32;
        self.qy[r] = qy as f32;
        self.qw[r] = qw as f32;
        self.vx[r] = vx as f32;
        self.vz[r] = vz as f32;
        self.wy[r] = wy as f32;
        self.lin_damp[r] = lin_damp as f32;
        self.ang_damp[r] = ang_damp as f32;
        self.inv_mass[r] = inv_mass as f32;
        self.inv_inertia[r] = inv_inertia as f32;
        r
    }

    /// Remove `row` by moving the last row into it. Returns the transform slot of the row that moved
    /// (now at `row`), or FREE_NO_XF when `row` was the last row (nothing moved).
    pub fn remove(&mut self, row: usize) -> u32 {
        assert!(row < self.count, "crowd-core: free-body remove of a dead row");
        let last = self.count - 1;
        self.count = last;
        if row == last {
            self.xf[row] = FREE_NO_XF;
            return FREE_NO_XF;
        }
        self.xf[row] = self.xf[last];
        self.x[row] = self.x[last];
        self.z[row] = self.z[last];
        self.qy[row] = self.qy[last];
        self.qw[row] = self.qw[last];
        self.vx[row] = self.vx[last];
        self.vz[row] = self.vz[last];
        self.wy[row] = self.wy[last];
        self.lin_damp[row] = self.lin_damp[last];
        self.ang_damp[row] = self.ang_damp[last];
        self.inv_mass[row] = self.inv_mass[last];
        self.inv_inertia[row] = self.inv_inertia[last];
        self.xf[last] = FREE_NO_XF;
        self.xf[row]
    }

    /// Fly rows 0..n `steps` Rapier steps of timestep `dt` (each `substeps` substeps of `h`).
    pub fn fly(&mut self, n: usize, steps: u32, substeps: u32, h: f64, dt: f64) {
        assert!(n <= self.count, "crowd-core: free fly past the live rows");
        let (h, dt) = (h as f32, dt as f32);
        for i in 0..n {
            let lf = damping_factor(dt, self.lin_damp[i]);
            let af = damping_factor(dt, self.ang_damp[i]);
            let (mut x, mut z, mut qy, mut qw) = (self.x[i], self.z[i], self.qy[i], self.qw[i]);
            let (mut vx, mut vz, mut wy) = (self.vx[i], self.vz[i], self.wy[i]);
            for _ in 0..steps {
                free_step(&mut x, &mut z, &mut qy, &mut qw, &mut vx, &mut vz, &mut wy, lf, af, substeps, h);
            }
            self.x[i] = x;
            self.z[i] = z;
            self.qy[i] = qy;
            self.qw[i] = qw;
            self.vx[i] = vx;
            self.vz[i] = vz;
            self.wy[i] = wy;
        }
    }

    /// RigidBody.applyImpulse on the plane: v += j * invMass (f32).
    pub fn impulse(&mut self, row: usize, jx: f64, jz: f64) {
        assert!(row < self.count, "crowd-core: free-body impulse on a dead row");
        let im = self.inv_mass[row];
        self.vx[row] = self.vx[row] + (jx as f32) * im;
        self.vz[row] = self.vz[row] + (jz as f32) * im;
    }

    /// RigidBody.applyTorqueImpulse about +Y: wy += ((r*invI)*r) * t, r = qw*qw + qy*qy (f32).
    pub fn torque_impulse(&mut self, row: usize, t: f64) {
        assert!(row < self.count, "crowd-core: free-body torque impulse on a dead row");
        let (qy, qw) = (self.qy[row], self.qw[row]);
        let r = qw * qw + qy * qy;
        let m = (r * self.inv_inertia[row]) * r;
        self.wy[row] = self.wy[row] + m * (t as f32);
    }

    /// The SG-02 owner's yaw kick (applyYawTorqueImpulse): it reads angvel().y and writes
    /// setAngvel(wy - t / inertiaY) computed in f64, stored as f32. This, not applyTorqueImpulse,
    /// is what the game does to a body today.
    pub fn yaw_kick(&mut self, row: usize, t: f64, inertia_y: f64) {
        assert!(row < self.count, "crowd-core: free-body yaw kick on a dead row");
        self.wy[row] = (self.wy[row] as f64 - t / inertia_y) as f32;
    }
}

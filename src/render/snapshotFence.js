// One frame record picks the two committed poses and the blend for every moving object.
import { sampleRenderPose, RENDER_ROW, RENDER_FLAG } from '../core/renderTable.js';
export { poseSpanAlpha, resolveExtrapolationAlpha } from '../core/renderTable.js';

let latestCreatedFence = null;
export function getLatestSnapshotFence() {
  return latestCreatedFence;
}

// The world owns structural bindings, static dressing and culling. The
// worker owns both endpoints of every moving pose. Publishing a picture
// retains those sources; no scene-sized buffer is allocated or repacked.
export function createDisplaySample() {
  const pair = {};
  let boundary = null, accepted = null;
  const display = {
    world: null, allocation: 0, reader: null, pair, poseEpoch: -1, sequence: 0,
    simTime: 0, presentedTimeS: NaN, gapResets: 0, lastBytesPacked: 0,
    get leadTimeS() { return this.presentedTimeS; },
    get packCount() { return this.sequence; },
    dispose() {
      this.world = this.reader = accepted = pair.slotA = pair.slotB = null;
      if (latestCreatedFence === this) latestCreatedFence = null;
    },
    latestSnapshot() { return this.world ? this : null; },
    newestSnapshot() { return this.world ? this : null; },
    previousSnapshot() { return pair.slotA && pair.slotA !== pair.slotB ? pair.slotA : null; },
    publish(world, simTime, epoch, feed) {
      const snap = feed?.active && feed.tableReader ? feed.snapshot : null;
      if (this.world && (this.world !== world || this.poseEpoch !== epoch || simTime < this.simTime)) {
        this.gapResets++;
        boundary = snap?.writes;
      }
      this.world = world;
      this.allocation = world.diagnostics.allocations;
      this.poseEpoch = epoch;
      this.simTime = Number.isFinite(simTime) ? simTime : 0;
      this.reader = snap ? feed.tableReader : null;
      // A new publication must not inherit either endpoint of the last draw.
      accepted = pair.slotA = pair.slotB = snap;
      pair.alpha = 1;
      this.sequence++;
      return world.activeCount;
    },
    sample(gameT, selection = null) {
      const snap = accepted;
      if (!this.reader || !snap || !Number.isFinite(gameT) || boundary === snap.writes
          || !this.reader.bracket(gameT, pair, selection) || !pair.slotB
          || pair.slotB.epoch !== snap.epoch || pair.slotB.lifecycleGeneration !== snap.lifecycleGeneration) {
        pair.slotA = pair.slotB = snap;
        this.presentedTimeS = this.simTime;
        pair.alpha = 1;
        return 1;
      }
      boundary = null;
      pair.alpha = Math.min(1, pair.alpha);
      this.presentedTimeS = Math.max(pair.slotA.simTime, Math.min(pair.slotB.simTime, gameT));
      return pair.alpha;
    },
    presentedPose(id, out = {}, hint = -1, alpha = pair.alpha, generation, occupant) {
      const w = this.world;
      if (!w) return null;
      const slot = hint >= 0 && w.entityIds[hint] === id ? hint : w.getSlotForEntityId(id);
      // A packet socket may precede mesh admission. It can use the
      // accepted pair only for the same life, never a global reader.
      if (!(slot >= 0) && occupant > 0 && this.reader) {
        const pose = sampleRenderPose(this.reader, pair, id, occupant, out, true, -1, alpha);
        if (pose) pose.valid = true;
        return pose;
      }
      if (!(slot >= 0) || !w.alive[slot] || w.doomed[slot] || w.allocatedAt[slot] > this.allocation
          || (occupant > 0 && w.occupantGenerations[slot] > 0 && w.occupantGenerations[slot] !== occupant)
          || (generation != null && w.slotGenerations[slot] !== generation)) return null;
      out.valid = true;
      const cell = w.poseOffsets[slot];
      let flags;
      if (this.reader) {
        const binding = w.poseBinding;
        const b = pair.slotB;
        const bound = b && binding?.owner === this.reader && binding.layout === w.layoutVersion
          && b.epoch === binding.epoch && b.membership === binding.membership;
        // Absence is known for the entire roster. For an accepted endpoint
        // the grid already holds all ten pose scalars. Other brackets must
        // still blend the original worker slots, including quaternion turns.
        const current = bound && cell > 0 && binding.latest === b && binding.writes === b.writes;
        if (current) flags = b.rows[cell - 1 + RENDER_ROW.FLAGS];
        const endpoint = current && (alpha >= 1 || pair.slotA === b || (flags & RENDER_FLAG.NO_INTERPOLATION));
        if (!(bound && cell === 0) && !endpoint
            && sampleRenderPose(this.reader, pair, id, w.occupantGenerations[slot], out, true, cell - 1, alpha)) return out;
      }
      // Structural births, dressing outside the roster, and the first
      // loading picture are already posed by their owning publication.
      out.x = w.x[slot]; out.y = w.y[slot]; out.z = w.z[slot];
      out.rot = w.rot[slot]; out.bank = w.bank[slot]; out.pitch = w.pitch[slot];
      const q = slot * 4, a = w.attitude;
      out.qx = a[q]; out.qy = a[q + 1]; out.qz = a[q + 2]; out.qw = a[q + 3];
      out.free = flags == null ? !!(out.qx || out.qy || out.qz || out.qw) : !!(flags & RENDER_FLAG.FREE_ATTITUDE);
      return out;
    },
    getPlayoutDiagnostics(out = {}) {
      out.presentedTimeS = this.presentedTimeS;
      out.latestSimTimeS = this.simTime;
      out.delayMs = (this.simTime - this.presentedTimeS) * 1000;
      out.extrapolateMs = 0;
      out.poseEpoch = this.poseEpoch;
      out.packCount = this.sequence;
      out.gapResets = this.gapResets;
      return out;
    },
  };
  latestCreatedFence = display;
  return display;
}

export function snapshotHasEntityGeneration(snapshot, id, generation, hint = -1) {
  const world = snapshot?.world;
  if (!world) return false;
  const slot = hint < 0 ? world.getSlotForEntityId(id) : hint;
  return world.alive[slot] === 1 && !world.doomed[slot] && world.entityIds[slot] === id
    && world.allocatedAt[slot] <= snapshot.allocation && world.slotGenerations[slot] === generation;
}

const poseScratch = {};

export function applySnapshotPoseToMesh(mesh, snapshot, entityId, origin, alpha = 1, slotHint = -1, generation) {
  if (!mesh?.position || !snapshot) return false;
  const pose = snapshot.presentedPose(entityId, poseScratch, slotHint, alpha, generation);
  if (!pose) return false;
  const ox = origin && Number.isFinite(origin.x) ? origin.x : 0;
  const oy = origin && Number.isFinite(origin.y) ? origin.y : 0;
  const oz = origin && Number.isFinite(origin.z) ? origin.z : 0;
  mesh.position.x = pose.x - ox;
  mesh.position.y = pose.y - oy;
  mesh.position.z = pose.z - oz;
  const ud = mesh.userData || (mesh.userData = {});
  if (pose.free) {
    const n = Math.hypot(pose.qx, pose.qy, pose.qz, pose.qw) || 1;
    const q = mesh.quaternion;
    const x = pose.qx / n, y = pose.qy / n, z = pose.qz / n, w = pose.qw / n;
    if (q.x !== x || q.y !== y || q.z !== z || q.w !== w) q.set(x, y, z, w);
    ud.freeAttitude = true;
    if (mesh.matrixAutoUpdate === false) mesh.updateMatrix();
    return true;
  }
  applyPlanarBodyTurn(mesh, pose.rot, pose.bank, pose.pitch);
  return true;
}

// A Three Euler setter recomputes its quaternion. Commit yaw and bank once
// per actual change, including a parked ship's return from animated pitch.
// Manual roots still owe a compose for position, scale and external edits.
export function applyPlanarBodyTurn(mesh, rot, bank, pitch) {
  const ud = mesh.userData;
  const yaw = -rot;
  if (ud?.freeAttitude === true) {
    setTilt(mesh.rotation, 0, yaw, 0);
    ud.freeAttitude = false;
  } else if (!Object.is(mesh.rotation.y, yaw)) mesh.rotation.y = yaw;
  if (mesh.matrixAutoUpdate === false) mesh.updateMatrix();
  // Stations mount a fixed interior, including the gate's canted emitter ring.
  // Flight bank and pitch would reset it on the first presented pose.
  const hull = ud?.hull;
  if (!hull || ud.kind === 'station') return;
  const tilt = hull.rotation;
  if (tilt.x !== bank || tilt.z !== pitch) setTilt(tilt, bank, tilt.y, pitch);
  if (hull.matrixAutoUpdate === false) hull.updateMatrix();
}

function setTilt(rotation, x, y, z) {
  if (rotation.set) rotation.set(x, y, z);
  else { rotation.x = x; rotation.y = y; rotation.z = z; }
}

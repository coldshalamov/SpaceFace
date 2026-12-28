// MIRROR-FEED page hook for scripts/probe-owner-baseline.mjs (--page-hook=scripts/probe-mirror-feed-hook.js).
// Measurement only: reads the game's own objects once per presented frame, writes nothing into them.
//
// It answers two questions the baseline capture cannot:
//
// 1. WHERE a reliable reply is while the main-thread state mirror is seconds old. Per sampled frame:
//      published  the worker's reply sequence, from the shared render-table / payload snapshot (fresh, no reply needed)
//      applied    the newest reply sequence the main thread finished applying
//      acked      the newest sequence the main thread ACKed
//      queue/held/parked   replies sitting on main (queued, undecoded, half applied)
//      wUnacked/wRetained  the worker's own outstanding credits and retained rows (shared render-table / payload snapshot, fresh)
//    plus how late a 50 ms timer and a MessageChannel ping are on the main thread right now
//    (timers and posted messages are the task kinds a reply and its ACK travel as).
//
// 2. DRAWN VERSUS POSE, per on-glass body, by entity type:
//      frozen    the shared render-table snapshot moved the body >= 1 WU while its drawn transform stood still >= 150 ms
//      blip      the drawn transform jumped further than its speed allows in one frame
//      orphan    a body is drawn, the worker's render-table roster no longer has it (dead or re-used in the
//                worker; the main mirror has not heard yet) - it stands still until the mirror catches up
//      identity  a pose row exists but belongs to a newer life than the mirror row (pose refused)
//      unborn    the render-table roster has a body near the player that the mirror does not have yet
//    Drawn transform = the entity's mesh in S.render.meshes (world = mesh.position + frame origin);
//    for a body with no visible per-entity mesh, the fence's presented pose stands in (suffix ~f).
//    The player and combat ships have no table row (the combat draw packet carries them): for those the
//    facade pose that packet writes (entity.pos) stands in for the row (suffix ~p), and 'feedStill' counts
//    a body that reports speed while its facade pose does not move (the packet feed itself is stale).
//    Not covered: bolts, beams, the Line, and the Brood (not entities). A ~f blip is a jump of the fence's pose, not of a mesh: treat
//    it as a lead until the presenter that draws that type is checked.
(async () => {
  if (window.__mf) return 'already';
  const S = window.SF.state;
  const R = window.SF.registry && window.SF.registry.get('render');
  const H = { lane: [], ep: [], census: [], notes: [], frames: 0 };
  window.__mf = H;
  const now = () => performance.now();
  // The Brood are rows: counted from the picture the page is drawing (skins 14 and up are theirs).
  const broodRows = () => {
    const slot = R?._snapshotFence?.pair?.slotB;
    if (!slot?.light) return -1;
    let count = 0;
    for (let at = 0; at < slot.lightCount * 20; at += 20) if (slot.light[at + 6] >= 14 && (slot.light[at + 7] & 7) === 1) count++;
    return count;
  };
  const live = () => S.mode === 'flight' && S.timeScale > 0 && !(S.ui && S.ui.docked === true)
    && !(S.render && S.render.loadSession?.veil?.holdsSim === true);

  // ---- main-thread task service: a 50 ms timer and a posted-message ping ---------------------
  let timerAt = now();
  const TIMER_MS = 50;
  const timerTick = () => { timerAt = now(); setTimeout(timerTick, TIMER_MS); };
  setTimeout(timerTick, TIMER_MS);
  const mc = new MessageChannel();
  let pingSentAt = -1; let pingLastWaitMs = 0;
  mc.port1.onmessage = () => { pingLastWaitMs = now() - pingSentAt; pingSentAt = -1; };

  // The live accepted RTB2 snapshot: renderer._applySharedPoseFeed stores the
  // snapshot it applied to the presentation world; the fence's accepted pair
  // holds the same snapshot if the applied copy is momentarily absent.
  const feedNow = () => {
    const snap = R && R._poseFeedAppliedSnapshot;
    if (snap && snap.rows) return snap;
    const fence = R && R._snapshotFence;
    const accepted = fence && fence.pair && fence.pair.slotB;
    return accepted && accepted.rows ? accepted : null;
  };
  const FALLBACK_STRIDE = 49;
  const rowIndex = new Map();
  const track = new Map();
  const unborn = new Map();
  const fp = { x: 0, y: 0, z: 0, rot: 0, valid: false };
  const ON_GLASS_WU = 450;
  const tyOf = (e, id) => {
    if (!e) return '?';
    if (id === S.playerId) return 'player';
    const d = e.data || null;
    return String(e.type || '?') + (d && d.pl61Stowaway ? ':stowaway' : '') + (d && d.broodRemain ? ':broodRemain' : '');
  };
  const pushEp = (o) => { if (H.ep.length < 60000) H.ep.push(o); };
  const closeOpen = (id, t, at, why) => {
    if (t.orphanAt >= 0) {
      const ms = at - t.orphanAt;
      if (ms >= 150) pushEp({ k: t.orphanKind, ty: t.ty, id, t: +t.orphanAt.toFixed(0), ms: +ms.toFixed(0), speed: +t.orphanSpeed.toFixed(1),
        drift: +Math.hypot(t.x - t.orphanX, t.z - t.orphanZ).toFixed(2), end: why, mirrorAgeMax: +t.orphanMirrorAge.toFixed(0) });
      t.orphanAt = -1;
    }
    if (t.frozenAt >= 0) {
      const ms = at - t.frozenAt;
      if (ms >= 150) pushEp({ k: 'frozen', ty: t.ty, id, t: +t.frozenAt.toFixed(0), ms: +ms.toFixed(0), poseMoved: +t.poseAccum.toFixed(1), end: why });
      t.frozenAt = -1;
    }
  };
  let lastAt = 0; let n = 0; let censusAt = 0;
  const loop = (at) => {
    requestAnimationFrame(loop);
    const dtMs = lastAt > 0 ? at - lastAt : 0; lastAt = at;
    if (!live()) { for (const [id, t] of track) closeOpen(id, t, at, 'not-live'); track.clear(); unborn.clear(); return; }
    H.frames++; n++;
    const fence = R && R._snapshotFence;
    const presented = fence && fence.packCount > 0 ? fence.presentedTimeS : NaN;
    const mirrorAge = Number.isFinite(presented) && Number.isFinite(S.simTime) ? (presented - S.simTime) * 1000 : 0;
    const snap = feedNow();
    if (pingSentAt < 0) { pingSentAt = at; mc.port2.postMessage(0); }
    // ---- lane row -----------------------------------------------------------------------------
    if (n % 3 === 0 && H.lane.length < 24 * 40000) {
      let g = null; try { g = window.SF.simLaneDiag(); } catch (_) { g = null; }
      const c = (g && g.workerClockLastDiagnostics) || {};
      const ro = (g && g.replyOnFrame) || {};
      const cd = (g && (g.combatDraw || g.combatDrawPackets || g.combatPicture)) || null;
      H.lane.push(+at.toFixed(1), Number.isFinite(presented) ? +presented.toFixed(4) : -1, +(S.simTime || 0).toFixed(4),
        snap && Number.isFinite(snap.simTime) ? +snap.simTime.toFixed(4) : -1, snap ? snap.tick | 0 : -1, S.tick | 0,
        snap ? snap.replySequence | 0 : -1, g ? g.workerClockLastReceivedSequence | 0 : -1, g ? g.workerClockLastAckedSequence | 0 : -1,
        g && g.replyQueue ? g.replyQueue.pending | 0 : -1, ro.heldEvents ? ro.heldEvents.held | 0 : -1,
        g && g.replySlices && g.replySlices.open ? 1 : 0, snap ? snap.unacked | 0 : -1, snap ? snap.retained | 0 : -1,
        g && Number.isFinite(g.msSinceLastAppliedReply) ? Math.round(g.msSinceLastAppliedReply) : -1,
        c.staleAckRecoveries | 0, Math.round(Math.max(0, at - timerAt - TIMER_MS)),
        Math.round(pingSentAt >= 0 && pingSentAt < at ? at - pingSentAt : pingLastWaitMs),
        broodRows(), snap ? snap.count | 0 : -1, ro.deferredForPicture | 0,
        Math.round(dtMs), cd && Number.isFinite(cd.ageMs) ? Math.round(cd.ageMs) : -1, cd ? (cd.transport === 'shared' ? 1 : 0) : -1);
    }
    // ---- drawn versus pose ----------------------------------------------------------------------
    const meshes = S.render && S.render.meshes;
    const world = R && R._presentationWorld;
    const origin = R && R._frameMembrane && R._frameMembrane.origin;
    if (!snap || !meshes || typeof meshes.get !== 'function' || !origin) return;
    const rows = snap.rows;
    const stride = Number.isFinite(snap.stride) && snap.stride > 0 ? snap.stride : FALLBACK_STRIDE;
    rowIndex.clear();
    for (let i = 0, o = 0; i < snap.count; i++, o += stride) rowIndex.set(rows[o], o);
    const ox = origin.x || 0; const oz = origin.z || 0;
    const pm = meshes.get(S.playerId);
    const pr = rowIndex.get(S.playerId);
    const px = pm && pm.position ? pm.position.x + ox : (pr !== undefined ? rows[pr + 3] : NaN);
    const pz = pm && pm.position ? pm.position.z + oz : (pr !== undefined ? rows[pr + 5] : NaN);
    if (!Number.isFinite(px)) return;
    const doCensus = at - censusAt >= 2000;
    const cen = doCensus ? {} : null;
    const bump = (ty, key) => { if (!cen) return; const r = cen[ty] || (cen[ty] = { meshRow: 0, meshPacket: 0, meshNoRow: 0, fenceRow: 0, rowNoDraw: 0 }); r[key]++; };
    const seen = at;
    const visit = (id, mesh) => {
      const e = S.entities.get(id);
      const o = rowIndex.get(id);
      let dx; let dz; let src;
      const meshDrawn = mesh && mesh.position && mesh.visible !== false && !!mesh.parent;
      if (meshDrawn) { dx = mesh.position.x + ox; dz = mesh.position.z + oz; src = ''; }
      else {
        const p = fence && typeof fence.presentedPose === 'function' ? fence.presentedPose(id, fp) : null;
        if (!p || !p.valid) { if (o !== undefined && e) bump(tyOf(e, id), 'rowNoDraw'); return; }
        dx = p.x; dz = p.z; src = '~f';
      }
      if (Math.hypot(dx - px, dz - pz) > ON_GLASS_WU) return;
      const slot = world && typeof world.getSlotForEntityId === 'function' ? world.getSlotForEntityId(id) : -1;
      if (world && world.visible && slot >= 0 && world.visible[slot] !== 1) { const t0 = track.get(id); if (t0) { closeOpen(id, t0, at, 'culled'); track.delete(id); } return; }
      const ty = tyOf(e, id) + src;
      let t = track.get(id);
      if (!t || t.ty !== ty) {
        if (t) closeOpen(id, t, at, 'retyped');
        t = { ty, x: dx, z: dz, changedAt: at, rx: NaN, rz: NaN, poseAccum: 0, speed: 0, orphanAt: -1, orphanKind: 'orphan', orphanSpeed: 0,
          orphanX: 0, orphanZ: 0, orphanMirrorAge: 0, frozenAt: -1, feedStillAt: -1, bornAt: at, everRow: false, seen };
        track.set(id, t);
      }
      t.seen = seen;
      const occ = o !== undefined ? rows[o + 2] : 0;
      const identity = o !== undefined && e && occ > 0 && Number.isSafeInteger(e.occupantGeneration) && e.occupantGeneration !== occ;
      const moved = Math.hypot(dx - t.x, dz - t.z);
      if (o === undefined || identity) {
        if (t.everRow || identity || !(e && e.pos)) bump(ty, 'meshNoRow');
        if (t.everRow || identity) {
          if (t.orphanAt < 0) { t.orphanAt = at; t.orphanKind = identity ? 'identity' : 'orphan'; t.orphanSpeed = t.speed; t.orphanX = dx; t.orphanZ = dz; t.orphanMirrorAge = mirrorAge; }
          if (mirrorAge > t.orphanMirrorAge) t.orphanMirrorAge = mirrorAge;
        }
        if (t.frozenAt >= 0 && t.everRow) { closeOpen(id, { ...t, orphanAt: -1 }, at, 'row-lost'); t.frozenAt = -1; }
        if (!t.everRow && !identity && e && e.pos) {
          // No table row (the combat draw packet carries this body): its facade pose is the fresh source.
          const fx = e.pos.x; const fz = e.pos.z;
          const fs = e.vel ? Math.hypot(e.vel.x || 0, e.vel.z || 0) : 0;
          const fMoved = Number.isFinite(t.rx) ? Math.hypot(fx - t.rx, fz - t.rz) : 0;
          // The feed itself standing still: the body reports speed and its facade pose does not move.
          if (Number.isFinite(t.rx) && fMoved <= 0.005 && fs > 5) { if (t.feedStillAt < 0) t.feedStillAt = at; }
          else if (t.feedStillAt >= 0) {
            if (at - t.feedStillAt >= 150) pushEp({ k: 'feedStill', ty: ty + '~p', id, t: +t.feedStillAt.toFixed(0), ms: +(at - t.feedStillAt).toFixed(0), speed: +fs.toFixed(1) });
            t.feedStillAt = -1;
          }
          if (moved > 0.02) {
            const vmax = Math.max(fs, t.speed);
            const allowed = vmax * (dtMs / 1000) * 1.5 + vmax * 0.15 + 4;
            if (moved > allowed && at - t.bornAt > 500) pushEp({ k: 'blip', ty: ty + '~p', id, t: +at.toFixed(0), jump: +moved.toFixed(1), allowed: +allowed.toFixed(1), dtMs: Math.round(dtMs), heldMs: Math.round(at - t.changedAt), mirrorAge: Math.round(mirrorAge) });
            if (t.frozenAt >= 0) { t.ty = ty + '~p'; closeOpen(id, t, at, 'moved'); t.ty = ty; }
            t.changedAt = at; t.poseAccum = 0;
          } else if (Number.isFinite(t.rx)) {
            t.poseAccum += fMoved;
            if (t.frozenAt < 0 && t.poseAccum >= 1 && at - t.changedAt >= 150) t.frozenAt = t.changedAt;
          }
          t.rx = fx; t.rz = fz; t.speed = fs; t.x = dx; t.z = dz;
          bump(ty, 'meshPacket');
          return;
        }
        t.x = dx; t.z = dz;
        return;
      }
      bump(ty, src ? 'fenceRow' : 'meshRow');
      t.everRow = true;
      if (t.orphanAt >= 0) { const keepFrozen = t.frozenAt; t.frozenAt = -1; closeOpen(id, t, at, 'row-back'); t.frozenAt = keepFrozen; }
      const rx = rows[o + 3]; const rz = rows[o + 5];
      const speed = Math.hypot(rows[o + 9], rows[o + 10]);
      const vmax = Math.max(speed, t.speed);
      if (moved > 0.02) {
        const allowed = vmax * (dtMs / 1000) * 1.5 + vmax * 0.15 + 4;
        if (moved > allowed && at - t.bornAt > 500) {
          pushEp({ k: 'blip', ty, id, t: +at.toFixed(0), jump: +moved.toFixed(1), allowed: +allowed.toFixed(1), dtMs: Math.round(dtMs),
            heldMs: Math.round(at - t.changedAt), mirrorAge: Math.round(mirrorAge) });
        }
        if (t.frozenAt >= 0) closeOpen(id, t, at, 'moved');
        t.x = dx; t.z = dz; t.changedAt = at; t.poseAccum = 0;
      } else if (Number.isFinite(t.rx)) {
        t.poseAccum += Math.hypot(rx - t.rx, rz - t.rz);
        if (t.frozenAt < 0 && t.poseAccum >= 1 && at - t.changedAt >= 150) t.frozenAt = t.changedAt;
      }
      t.rx = rx; t.rz = rz; t.speed = speed;
    };
    for (const [id, mesh] of meshes) visit(id, mesh);
    const prx = pr !== undefined ? rows[pr + 3] : px; const prz = pr !== undefined ? rows[pr + 5] : pz;
    for (const [id, o] of rowIndex) {
      if (meshes.get(id)) continue;
      if (S.entities.get(id)) { visit(id, null); continue; }
      if (Math.hypot(rows[o + 3] - prx, rows[o + 5] - prz) > ON_GLASS_WU) continue;
      const u = unborn.get(id);
      if (!u) unborn.set(id, { at, seen, mirrorAge }); else { u.seen = seen; if (mirrorAge > u.mirrorAge) u.mirrorAge = mirrorAge; }
    }
    for (const [id, u] of unborn) {
      const e = S.entities.get(id);
      if (e || u.seen !== seen) {
        const ms = at - u.at;
        if (ms >= 150) pushEp({ k: 'unborn', ty: e ? tyOf(e, id) : '?gone', id, t: +u.at.toFixed(0), ms: +ms.toFixed(0), mirrorAgeMax: +u.mirrorAge.toFixed(0) });
        unborn.delete(id);
      }
    }
    for (const [id, t] of track) if (t.seen !== seen) { closeOpen(id, t, at, 'gone'); track.delete(id); }
    if (cen) { censusAt = at; if (H.census.length < 4000) H.census.push({ t: +at.toFixed(0), by: cen }); }
  };
  requestAnimationFrame(loop);
  H.drain = () => {
    const at = now();
    const open = [];
    for (const [id, t] of track) {
      if (t.orphanAt >= 0 && at - t.orphanAt >= 150) open.push({ k: t.orphanKind, ty: t.ty, id, t: +t.orphanAt.toFixed(0), ms: +(at - t.orphanAt).toFixed(0), open: true });
      if (t.frozenAt >= 0 && at - t.frozenAt >= 150) open.push({ k: 'frozen', ty: t.ty, id, t: +t.frozenAt.toFixed(0), ms: +(at - t.frozenAt).toFixed(0), open: true });
    }
    return { laneW: 24, lane: H.lane.splice(0), ep: H.ep.splice(0), census: H.census.splice(0), openNow: open, frames: H.frames,
      // Key name kept for scripts/analyze-mirror-feed.mjs; true when an accepted render-table snapshot is present.
      poseModule: !!feedNow(), notes: H.notes.splice(0) };
  };
  // Ride the baseline recorder's own drain so the rows land in raw.ndjson with everything else.
  const bl = window.__bl;
  if (bl && typeof bl.drain === 'function') {
    const inner = bl.drain;
    bl.drain = () => { const out = inner(); try { out.mirrorFeed = H.drain(); } catch (err) { out.mirrorFeed = { error: String(err) }; } return out; };
  }
  return 'installed';
})()

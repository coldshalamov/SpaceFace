// HAZARD-TOW-1 capture hook for scripts/probe-owner-baseline.mjs (--page-hook=scripts/hazard-tow-page-hook.js).
//
// Evaluated in the page at the title, right after the recorder. Measurement + capture only:
//   1. Turns the Arc Coil ON for this boot through the lane's settings command
//      (settings.gameplay.hazardTotems = true reaches the sim worker; nothing is saved).
//   2. Makes the pilot's Line go for the nearest coil: the recorder's status() reports the nearest
//      coil as the loose body to latch (the pilot aims, taps F, tows for --line-hold-s, lets go).
//   3. Counts discharges and asks the probe for a frame on the first latch and on chained
//      discharges through a pack (window.__sfShotRequest), and keeps a summary on window.__blHazard.
(async () => {
  const S = window.SF && window.SF.state;
  const bus = window.SF && window.SF.bus;
  if (!S || !bus) return { ok: false, reason: 'no SF' };
  const lane = await import('/src/core/simLaneSharedCommands.js');
  const sinkBound = lane.simCommandSink != null;
  // The charged reach the sim owner will use, read from the same data row it reads (no copy of 280).
  let coilReachWu = 280;
  try {
    const data = await import('/src/data/hazardTotems.js');
    const row = data.hazardTotemKind('arc');
    if (row && row.charged && Number.isFinite(row.charged.reachWu)) coilReachWu = row.charged.reachWu;
  } catch (_) { /* keep the measured default */ }
  if (!S.settings.gameplay) S.settings.gameplay = {};
  lane.laneWriteSetting(S, 'settings.gameplay.hazardTotems', true);
  S.settings.gameplay.hazardTotems = true;
  const H = window.__blHazard = {
    sinkBound, discharges: 0, charged: 0, maxHits: 0, hitsTotal: 0, latches: 0, modes: [],
    firstDischargeAt: null, firstChargedAt: null, firstChargedPerf: null, shots: 0, lastShotAt: 0,
    coilsSeen: 0, kills: 0, cards: 0,
    // Continue #2: the mayhem rate, measured against seconds actually on the line.
    chargedHits: 0, strikesTotal: 0, maxStrikes: 0, longestChain: 0,
    towStartedAt: null, towedS: 0, tows: [], towDischarges: 0, towHits: 0,
    // Continue #3: why the rate is what it is — the real ship->coil gap, and how many hostiles
    // stood inside the coil's charged reach at each tow sample.
    coilReachWu, samples: 0, gapSum: 0, gapMax: 0, inReachSum: 0, inReachMax: 0,
    nearestFoeMin: null, passes: 0, wasInReach: false,
  };
  const towNow = () => (H.towStartedAt != null ? Math.max(0, (performance.now() - H.towStartedAt) / 1000) : 0);
  const towedSeconds = () => H.towedS + towNow();
  const closeTow = () => {
    if (H.towStartedAt == null) return;
    const rec = H.tows[H.tows.length - 1];
    if (rec) { rec.seconds = +(towNow()).toFixed(2); rec.discharges = H.charged - rec.d0; rec.hits = H.chargedHits - rec.h0; }
    H.towedS += towNow();
    H.towStartedAt = null;
  };
  const refresh = () => {
    const secs = towedSeconds();
    H.towedSeconds = +secs.toFixed(2);
    H.dischargesPerTowedS = secs > 0 ? +(H.charged / secs).toFixed(2) : 0;
    H.hitsPerTowedS = secs > 0 ? +(H.chargedHits / secs).toFixed(2) : 0;
    H.avgHitsPerDischarge = H.charged > 0 ? +(H.chargedHits / H.charged).toFixed(2) : 0;
    H.avgStrikesPerDischarge = H.charged > 0 ? +(H.strikesTotal / H.discharges).toFixed(2) : 0;
    H.avgTowGapWu = H.samples > 0 ? +(H.gapSum / H.samples).toFixed(1) : null;
    H.maxTowGapWu = +H.gapMax.toFixed(1);
    H.avgHostilesInReach = H.samples > 0 ? +(H.inReachSum / H.samples).toFixed(2) : null;
    H.maxHostilesInReach = H.inReachMax;
    H.passSamplesInReach = H.passes;
  };
  setInterval(refresh, 500);
  refresh();
  const request = (label) => { window.__sfShotRequest = { label }; H.shots++; H.lastShotAt = performance.now(); };
  bus.on('hazard:arcDischarge', (p) => {
    if (!p) return;
    H.discharges++;
    const hits = Array.isArray(p.hits) ? p.hits.length : 0;
    const strikes = Number.isFinite(p.strikes) ? p.strikes : hits;
    H.hitsTotal += hits;
    H.maxHits = Math.max(H.maxHits, hits);
    H.maxStrikes = Math.max(H.maxStrikes, strikes);
    H.strikesTotal += strikes;
    const chain = hits > strikes ? hits - strikes : 0;
    H.longestChain = Math.max(H.longestChain, chain);
    if (H.firstDischargeAt == null) H.firstDischargeAt = p.atSim;
    if (p.charged) {
      H.charged++;
      H.chargedHits += hits;
      if (H.towStartedAt != null) { H.towDischarges++; H.towHits += hits; }
      if (H.firstChargedAt == null) { H.firstChargedAt = p.atSim; H.firstChargedPerf = performance.now(); request('coil-first-charged'); return; }
      // A chain through a pack: one frame at most every 3 s, the moment the bolt is on the glass.
      if (hits >= 2 && performance.now() - H.lastShotAt > 3000) {
        request(`coil-chain-${hits}`);
        // A bolt lives ~110 ms; the next discharge is 0.5 s out. Ask again just before it lands.
        setTimeout(() => { if (!window.__sfShotRequest) request(`coil-chain-next-${hits}`); }, 440);
      }
    } else if (H.discharges <= 3 && performance.now() - H.lastShotAt > 3000) request('coil-dormant-zap');
  });
  bus.on('hazard:totemMode', (p) => {
    if (!p) return;
    H.modes.push({ t: +performance.now().toFixed(0), id: p.coilId, mode: p.mode, latched: !!p.latched });
    if (H.modes.length > 60) H.modes.shift();
    if (p.latched) {
      H.latches++;
      if (H.towStartedAt == null) H.towStartedAt = performance.now();
      H.tows.push({ id: p.coilId, at: +(performance.now() / 1000).toFixed(2), d0: H.charged, h0: H.chargedHits, seconds: 0, discharges: 0, hits: 0 });
      if (H.latches === 1) request('coil-latched');
    } else if (p.mode === 'dormant') {
      // The 2 s afterglow is still charged: keep the clock through it, stop when it cools.
      closeTow();
    }
  });
  bus.on('swarm:teach', (p) => { if (p && /hazard/.test(String(p.id || ''))) H.cards++; });
  bus.on('entity:killed', (p) => { if (p && p.cause && /hazard/.test(JSON.stringify(p.cause))) H.kills++; });
  bus.on('run:started', () => closeTow());
  // The pilot's Line target: the nearest coil within reach of a latch, else what the recorder found.
  const B = window.__bl;
  const helpers = window.SF.ctx && window.SF.ctx.helpers;
  const project = (pos) => { try { const q = helpers && helpers.worldToScreen ? helpers.worldToScreen({ x: pos.x, y: 0, z: pos.z }) : null; return q && Number.isFinite(q.x) ? q : null; } catch (_) { return null; } };
  const status = B.status.bind(B);
  let restShot = false;
  B.status = () => {
    const out = status();
    try {
      const me = S.entities.get(S.playerId);
      if (!me || !me.pos) return out;
      let best = null; let bd = Infinity; let n = 0;
      for (const e of S.entities.values()) {
        if (!e || e.alive === false || !e.data || !e.data.hazardTotem || !e.pos) continue;
        n++;
        const d = Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z);
        if (d < bd) { bd = d; best = e; }
      }
      H.coilsSeen = Math.max(H.coilsSeen, n);
      out.coils = n;
      const tether = S.player && S.player.tether;
      out.tetherTargetId = tether && tether.targetId != null ? tether.targetId : null;
      // The Plow's held-rock sheet is a wide white ribbon that covers a towed coil in the frame;
      // the capture drops it when a tow starts so the coil's own arcs are the only white on screen.
      out.plowHeld = S.fields && S.fields.plow && Array.isArray(S.fields.plow.held) ? S.fields.plow.held.length : 0;
      const towing = !!(tether && tether.active && best && tether.targetId === best.id);
      out.towing = towing;
      if (best) out.coilId = best.id;
      if (best && bd < 1400) {
        const p = project(best.pos);
        const on = !!(p && p.onScreen !== false && p.x > 30 && p.x < innerWidth - 30 && p.y > 30 && p.y < innerHeight - 30);
        out.rock = { x: p ? p.x : innerWidth / 2, y: p ? p.y : innerHeight / 2, on, d: bd, type: 'coil', coil: true, id: best.id };
        // Not towing: the coil is where the pilot heads (the pilot steers at its "hostile" goal), so
        // the Line can reach it. Towing: the real pack is the goal — drag the coil through it.
        if (!towing && !(tether && tether.active)) out.hostile = { x: out.rock.x, y: out.rock.y, on, d: bd, coil: true };
        if (!restShot && on && bd < 420 && H.latches === 0 && performance.now() - H.lastShotAt > 1500) { restShot = true; request('coil-at-rest'); }
      }
      if (towing) {
        // Drag it THROUGH the pack: aim at a point beyond the densest knot, so the ship crosses it
        // and the coil (trailing ~100 WU behind) passes through too. Aiming AT a knot stops the
        // ship short of it and leaves the coil outside its own reach.
        const gap = Math.hypot(best.pos.x - me.pos.x, best.pos.z - me.pos.z);
        H.samples++;
        H.gapSum += gap;
        H.gapMax = Math.max(H.gapMax, gap);
        const foes = []; let inReach = 0; let nearest = Infinity; let nearestE = null;
        for (const e of S.entities.values()) {
          if (!e || e.alive === false || !e.pos || (e.type !== 'ship' && e.type !== 'drone') || e.id === S.playerId || e.team === me.team) continue;
          const dShip = Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z);
          if (dShip < 1400) foes.push(e);
          const dCoil = Math.hypot(e.pos.x - best.pos.x, e.pos.z - best.pos.z);
          if (dCoil < nearest) { nearest = dCoil; nearestE = e; }
          if (dCoil <= coilReachWu) inReach++;
        }
        H.inReachSum += inReach;
        H.inReachMax = Math.max(H.inReachMax, inReach);
        if (inReach > 0 && !H.wasInReach) H.passes++;
        H.wasInReach = inReach > 0;
        if (Number.isFinite(nearest)) H.nearestFoeMin = H.nearestFoeMin == null ? nearest : Math.min(H.nearestFoeMin, nearest);
        out.coilInReach = inReach;
        out.coilGap = +gap.toFixed(1);
        // Nothing in the ring: drive through the middle of the near group (a straggler at the edge
        // is not the crowd). Something in the ring: aim past the densest knot so the ship keeps
        // crossing the crowd instead of orbiting it.
        let target = null; let beyondWu = 240;
        if (inReach === 0) {
          let cx = 0; let cz = 0; let near = 0;
          for (const f of foes) {
            if (Math.hypot(f.pos.x - me.pos.x, f.pos.z - me.pos.z) > 900) continue;
            cx += f.pos.x; cz += f.pos.z; near++;
          }
          target = near > 0 ? { pos: { x: cx / near, z: cz / near } } : nearestE;
        } else {
          let knot = null; let most = 0;
          for (const a of foes) {
            let n = 0;
            for (const b of foes) if (Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) < 250) n++;
            if (n > most) { most = n; knot = a; }
          }
          target = knot || nearestE; beyondWu = 260;
        }
        if (target) {
          const dx = target.pos.x - me.pos.x; const dz = target.pos.z - me.pos.z;
          const d = Math.hypot(dx, dz) || 1;
          const beyond = { x: target.pos.x + (dx / d) * beyondWu, z: target.pos.z + (dz / d) * beyondWu };
          const p = project(beyond);
          if (p) out.hostile = { x: p.x, y: p.y, on: true, d };
        }
      }
    } catch (_) { /* read model busy */ }
    return out;
  };
  return { ok: true, sinkBound, flag: S.settings.gameplay.hazardTotems === true };
})()

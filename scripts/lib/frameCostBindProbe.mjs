// FRAME-COST diagnosis phase --bind-probe (doc 23 T3, bind on change). Measurement only.
//   Who arms the renderer's mesh reconcile, how often it runs, and what the walked scene graph
//   holds (dormant instance-pool chunks). Two windows: the busy fight and the thinned-out tail.
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pageStart() {
  const owner = window.SF.registry.get('render');
  const P = (window.__bindProbe = { arms: new Map(), sets: 0, frames: 0, reconcileFrames: 0, mints: 0, lastIter: null, raf: 0, on: true });
  let value = owner._meshReconcileDirty;
  Object.defineProperty(owner, '_meshReconcileDirty', {
    configurable: true,
    get() { return value; },
    set(v) {
      if (v === true && P.on) {
        P.sets++;
        const stack = String(new Error().stack || '').split('\n').slice(2, 6).map((l) => l.trim().replace(/^at /, '').replace(/\(?https?:\/\/[^/]+\//, '(').replace(/\?[^:)]*/, '')).join(' < ');
        P.arms.set(stack, (P.arms.get(stack) || 0) + 1);
      }
      value = v;
    },
  });
  const tick = () => {
    if (!P.on) return;
    P.frames++;
    if (owner._reconcileIter) { P.reconcileFrames++; if (owner._reconcileIter !== P.lastIter) { P.mints++; P.lastIter = owner._reconcileIter; } }
    P.raf = requestAnimationFrame(tick);
  };
  P.raf = requestAnimationFrame(tick);
  return true;
}

function pageStop() {
  const owner = window.SF.registry.get('render');
  const P = window.__bindProbe; P.on = false; cancelAnimationFrame(P.raf);
  const value = owner._meshReconcileDirty;
  delete owner._meshReconcileDirty; owner._meshReconcileDirty = value;
  const scene = owner.scene; const kids = scene.children;
  let chunks = 0; let dormant = 0; let dormantVisible = 0; let visibleRoots = 0; let walked = 0;
  for (const c of kids) {
    if (c.visible) visibleRoots++;
    if (c.userData && c.userData.spacefaceInstancePool === true) {
      chunks++;
      if ((c.count | 0) === 0) { dormant++; if (c.visible) dormantVisible++; }
    }
  }
  const count = (o) => { walked++; if (o.visible === false) return; for (const k of o.children) count(k); };
  count(scene);
  return {
    frames: P.frames, sets: P.sets, reconcileFrames: P.reconcileFrames, mints: P.mints,
    arms: [...P.arms.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([stack, n]) => ({ n, stack })),
    scene: { children: kids.length, visibleRoots, poolChunks: chunks, dormantChunks: dormant, dormantButVisible: dormantVisible, nodesReachedByDrawWalk: walked },
    meshes: owner._meshes ? owner._meshes.size : null,
    entities: window.SF.state.entities ? window.SF.state.entities.size : null,
  };
}

export async function runBindProbe({ page, out, seconds = 25, tailAtMs = 0, log = () => {} }) {
  const windows = [];
  for (const name of ['fight', 'tail']) {
    if (name === 'tail') { const wait = tailAtMs - Date.now(); if (wait > 0) { log(`bind-probe: waiting ${Math.round(wait / 1000)} s for the tail`); await sleep(wait); } }
    await page.evaluate(pageStart);
    await sleep(seconds * 1000);
    const res = await page.evaluate(pageStop);
    log(`bind-probe ${name}: ${res.sets} arms, reconcile live on ${res.reconcileFrames}/${res.frames} frames (${res.mints} passes); scene ${JSON.stringify(res.scene)}`);
    windows.push({ name, seconds, ...res });
  }
  writeFileSync(path.join(out, 'bind-probe.json'), JSON.stringify(windows, null, 1));
  return windows;
}

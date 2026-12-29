// Z1 + H2 proof. node proof.mjs [battle.wasm] ; exit 1 on any failure (the planted bugs must reach that).
import { load, rng, crowd, step, digest, settings, zone, testKinds, L } from './host.mjs';

const wasm = process.argv[2] || new URL('../../src/core/battle/battle.wasm', import.meta.url);
const w = load(wasm), F = Math.fround, DT = F(1 / 60);
let failed = 0;
const check = (name, ok, note = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${note ? '  ' + note : ''}`); };
function reset(seed = 3) {
  w.call.reset(seed); testKinds(w); settings(w); w.z.fill(0);
  w.f[L.F_DT] = DT; w.f[L.F_GX] = w.f[L.F_GZ] = -L.CELL * w.caps.cols / 2; w.f[L.F_MINX] = w.f[L.F_MAXX] = 0; w.h[L.H_ON] = 0; w.f[L.F_BLEED] = 420;
  w.f[L.F_FIRECHANCE] = w.f[L.F_FIREMINE] = .35; // the game keeps unowned fire at 0; here every flame spreads so the front can be measured
}
const zones = (...list) => { list.forEach((z, i) => zone(w, i, z)); w.h[L.H_ZN] = list.length; };
const spawn = (kind, x, z, cls = L.ENEMY) => w.call.spawn(kind, cls, x, z, 0, 0, 1, 0);
const events = () => { const out = []; w.drain((type, slot, gen, x, z, a, b, c) => out.push({ type, slot, a, b, c })); return out; };
/** n steps of the passes named, events gathered. */
function run(n, passes = ['begin', 'grid', 'zones', 'status', 'reap'], each) {
  const all = [];
  for (let t = 0; t < n; t++) { w.f[L.F_DT] = DT; for (const p of passes) w.call[p](); const ev = events(); all.push(...ev); each?.(t, ev); }
  return all;
}
const burn = (s, seconds = 2, heat = 8) => { w.body.BURN[s] = seconds; w.body.HEAT[s] = heat; };

// ---- who is inside, against brute force
{
  const R = rng(91); let cases = 0, wrong = 0, inside = 0, pairs = 0, atEdge = 0;
  for (let set = 0; set < 200; set++) {
    reset(set + 1);
    // Every fourth set straddles the edge of the grid window, where cells pile up.
    const edge = set % 4 === 0, cx = edge ? (R() < .5 ? -3072 : 3072) : R() * 4000 - 2000, cz = edge ? R() * 6144 - 3072 : R() * 4000 - 2000;
    if (edge) atEdge += 100;
    const slots = [];
    for (let i = 0; i < 80; i++) slots.push(spawn(1 + (i % 3), cx + R() * 800 - 400, cz + R() * 800 - 400));
    w.call.grid(); events();
    // A latched body is moved onto the player after the grid is built.
    for (let i = 0; i < 80; i += 9) { w.body.X[slots[i]] += R() * 80 - 40; w.body.Z[slots[i]] += R() * 80 - 40; }
    for (let k = 0; k < 100; k++) {
      cases++;
      const zx = F(cx + R() * 700 - 350), zz = F(cz + R() * 700 - 350), rad = F(5 + R() * R() * 400);
      const shape = k % 3, a = R() * 6.2832, half = .1 + R() * 2.6, outer = Math.min(3.1, half + .14);
      const row = { X: zx, Z: zz, R: rad, SLOW: .5 };
      if (shape) Object.assign(row, { CONEX: F(Math.cos(a)), CONEZ: F(Math.sin(a)), CONEC: F(Math.cos(half)), SOFT: shape === 2 ? F(Math.cos(half) - Math.cos(outer)) : 0 });
      zones(row); w.body.MIRE.fill(0); w.call.zones();
      for (const s of slots) {
        pairs++;
        const dx = F(w.body.X[s] - zx), dz = F(w.body.Z[s] - zz), dd = F(F(dx * dx) + F(dz * dz));
        let want = dd < F(rad * rad);
        const r = F(Math.sqrt(dd));
        if (want && shape && r > .0001) {
          const along = F(F(F(dx / r) * row.CONEX) + F(F(dz / r) * row.CONEZ));
          if (along < row.CONEC) want = row.SOFT > 0 && F(F(along - F(row.CONEC - row.SOFT)) / row.SOFT) > 0;
        }
        if (want) inside++;
        if (want !== (w.body.MIRE[s] > 0)) wrong++;
      }
    }
  }
  check('membership against brute force', wrong === 0, `${cases} zone cases, ${pairs} body pairs (${inside} inside, ${atEdge * 80} at the window edge), ${wrong} wrong`);
}

// ---- motion rules the digest cannot judge
const MOTION = ['begin', 'grid', 'zones', 'move'];
{ // As a full ship today: speed a field gave is kept. Only past top speed, and only while the field drives it.
  const top = 120 * L.TOP;
  const drive = (start, along, steps) => {
    reset(); const s = spawn(1, 0, 0); w.body.VX[s] = start; zones({ X: 0, Z: 0, R: 1e5, PULL: 300, CONEX: -along, CONEZ: 0, CONEC: -1, FALL: 1 });
    w.k[L.K_W + L.K_DRAG] = 0; events(); let flung = 0; run(steps, MOTION, () => { if (w.body.FLUNG[s] > 0) flung++; }); return { s, flung };
  };
  let r = drive(150, 1, 12); check('a push that stays under top speed gives no FLUNG', r.flung === 0 && w.body.VX[r.s] > 180 && w.body.VX[r.s] < top, `speed ${w.body.VX[r.s].toFixed(0)} top ${top}`);
  r = drive(top, -1, 6); check('a push against the way of travel gives no FLUNG', r.flung === 0, `speed ${w.body.VX[r.s].toFixed(0)}`);
  r = drive(150, 1, 60); check('a push past top speed carries it past', w.body.VX[r.s] > top + 100 && w.body.FLUNG[r.s] > 0, `speed ${w.body.VX[r.s].toFixed(0)}`);
  w.h[L.H_ZN] = 0; run(3, MOTION); const a = w.body.VX[r.s]; run(20, MOTION);
  check('out of the zone FLUNG ends within two steps and F_BLEED eases it off', w.body.FLUNG[r.s] === 0 && w.body.VX[r.s] < a - 100, `${a.toFixed(0)} -> ${w.body.VX[r.s].toFixed(0)}`);
}
{ // Slow with a pull: the chilled top speed must not count as being driven past it.
  reset(); const s = spawn(1, 100, 0); w.body.VX[s] = -200; zones({ X: 0, Z: 0, R: 400, PULL: 200, SLOW: .6, FALL: 1 }); events(); run(20, MOTION);
  check('a tar zone that pulls does not free its body from the slow', w.body.FLUNG[s] === 0 && w.body.MIRE[s] > .5 && Math.hypot(w.body.VX[s], w.body.VZ[s]) < 200, `speed ${Math.hypot(w.body.VX[s], w.body.VZ[s]).toFixed(0)}`);
}
{ // A ram mid-dash (260) crossing a zone is still a dash, not a thrown body.
  reset(); const s = spawn(2, 100, 0); w.body.VX[s] = -255; w.mark.PHASE[s] = L.STRIKE; zones({ X: 0, Z: 0, R: 300, PULL: 100, FALL: 1 }); events(); run(1, MOTION);
  check('a dash through a zone is not flagged FLUNG', w.body.FLUNG[s] === 0, `speed ${(-w.body.VX[s]).toFixed(0)}, dash speed 260`);
}
{ reset(); const a = spawn(1, 30, 0), mine = spawn(10, 30, 40, L.MINE); w.mark.PHASE[a] = L.LATCHED; w.body.INVM[mine] = 0; zones({ X: 0, Z: 0, R: 100, PULL: 300, HURT: 8, FALL: 1, CREDIT: 1 }); events(); run(30);
  check('latched and immovable bodies are hurt but not moved; a player zone claims them', w.body.VX[a] === 0 && w.body.VX[mine] === 0 && w.body.HULL[a] < 16 && w.body.CREDIT[a] === 5); }
{ reset(); const s = spawn(1, 0, 0); w.body.HULL[s] = 1; zones({ X: 0, Z: 0, R: 50, HURT: 60, CREDIT: 1 }); events();
  const ev = run(1); const died = ev.find((e) => e.type === L.E_DIED);
  check('zone damage that kills is paid at once, as zone, credited', died && died.a === L.C_ZONE && died.b === 1); }

// ---- fire
const FIRE = ['begin', 'grid', 'status', 'reap'];
{ reset(); const s = spawn(1, 0, 0); w.body.HULL[s] = w.body.HULLMAX[s] = 100; burn(s); events();
  const ev = run(150, FIRE); const hurts = ev.filter((e) => e.type === L.E_HURT);
  check('a 2 s fire does 16 in four rows, like four 30-tick burns today', hurts.length === 4 && Math.abs(100 - w.body.HULL[s] - 16) < .05 && w.body.BURN[s] === 0 && w.body.FIREAGE[s] < 0, `${hurts.length} rows, ${(100 - w.body.HULL[s]).toFixed(3)} hull`); }
{ reset(); const s = spawn(1, 0, 0); w.body.HULL[s] = 100; burn(s, .75, 8); events(); run(60, FIRE);
  check('a part beat is paid when the fire ends', Math.abs(100 - w.body.HULL[s] - 6) < .05, `${(100 - w.body.HULL[s]).toFixed(3)} want 6`); }
{ reset(); const s = spawn(1, 0, 0); w.body.HULL[s] = 1e4; w.body.CREDIT[s] = 5; burn(s, 12); events();
  run(60 * 8, ['begin', 'grid', 'move', 'status', 'reap']);
  check('burn damage does not renew the claim: it runs out in 5 s of a 12 s fire', w.body.CREDIT[s] === 0); }
{ reset(); const s = spawn(1, 0, 0); w.body.HULL[s] = w.body.HULLMAX[s] = 100; burn(s); events(); run(130, FIRE);
  const near = spawn(1, 26, 0); burn(near); events(); run(60, FIRE);
  check('a burnt-out body refuses spread', w.body.BURN[s] === 0 && w.body.HULL[near] < 16);
  burn(s); const before = w.body.HULL[s]; events(); run(35, FIRE);
  check('a shot still lights it while it is burnt out, and it hurts', w.body.BURN[s] > 1 && w.body.HULL[s] < before && w.body.FIREAGE[s] > 0); }
{ reset(); const a = spawn(1, 0, 0), sh = spawn(1, 26, 0), ice = spawn(1, -26, 0), warded = spawn(1, 0, 26), held = spawn(1, 0, -26);
  burn(a, 5); w.mark.FLAGS[sh] |= L.FLAG_SHIELDED; w.body.COLD[ice] = 9; w.mark.WARD[warded] = 1 << L.C_FIRE; w.call.hold(held); w.body.HULL[a] = 1e4; events();
  const ev = run(120, FIRE);
  check('shielded, iced, warded and held bodies do not catch', [sh, ice, warded, held].every((s) => w.body.BURN[s] === 0) && !ev.some((e) => e.type === L.E_FIRE || e.type === L.E_WARDED));
  burn(sh); burn(ice); run(1, FIRE);
  check('a shield or ice puts a fire out', w.body.BURN[sh] === 0 && w.body.BURN[ice] === 0);
  zones({ X: 0, Z: 0, R: 90, FIRE: 2, HURT: 6 }); const z = run(30);
  check('a burning floor skips the shielded body without E_WARDED rows', !z.some((e) => e.type === L.E_WARDED) && w.body.BURN[sh] === 0); }
{ reset(); const a = spawn(1, 0, 0), b = spawn(1, 40, 0), far = spawn(1, 70, 0); burn(a); w.body.CREDIT[a] = 3; w.call.hit(a, w.mark.GEN[a], 99, L.C_SHOT, 0); events(); w.h[L.H_EN] = 0;
  const ev = run(1, FIRE); const lit = ev.find((e) => e.type === L.E_FIRE);
  check('a burning body that dies lights what it reaches, with a fresh claim', w.body.BURN[b] > 0 && w.body.BURN[far] === 0 && w.body.CREDIT[b] === 5 && lit?.a === a + 1); }
{ reset(); const a = spawn(1, 0, 0), b = spawn(1, 40, 0); w.body.HULL[a] = 4; burn(a, .5); events(); run(31, FIRE);
  check('also when its own last burn tick kills it', w.body.BURN[b] > 0); }
{ reset(); const d = spawn(7, 0, 0), b = spawn(1, 100, 0), far = spawn(1, 140, 0); w.call.hit(d, w.mark.GEN[d], 99, L.C_SELF, 1); run(1, FIRE);
  check('a detonator the player set off lights its blast circle', w.body.BURN[b] > 0 && w.body.BURN[far] === 0); }
{ reset(); zones({ X: 0, Z: 0, R: 200, FIRE: 2, CREDIT: 1 }); const s = spawn(1, 0, 0); w.body.HULL[s] = 100; events(); const ev = run(180);
  check('standing on fire: one E_FIRE, damage still ticks while the floor refreshes it', ev.filter((e) => e.type === L.E_FIRE).length === 1 && Math.abs(100 - w.body.HULL[s] - 24) < .5, `${(100 - w.body.HULL[s]).toFixed(1)} in 3 s`); }

// Bodies that die of the burn itself, with the spread chance off.
{ reset(); w.f[L.F_FIREMINE] = 0; const a = spawn(1, 0, 0), b = spawn(1, 40, 0); w.body.CREDIT[a] = 5; burn(a); events(); const ev = run(150, FIRE);
  check('an owned fire with FIREMINE 0 lights nobody, even when it kills', ev.some((e) => e.type === L.E_DIED) && !ev.some((e) => e.type === L.E_FIRE)); }
{ reset(); w.f[L.F_FIRECHANCE] = 0; const d = spawn(7, 0, 0), b = spawn(1, 90, 0), c = spawn(1, 130, 0); w.call.hit(d, w.mark.GEN[d], 99, L.C_SELF, 0);
  const ev = run(200, FIRE);
  check('a bomb that blew itself up lights nobody', ev.filter((e) => e.type === L.E_FIRE).length === 0 && w.body.HULL[b] === 16 && w.body.HULL[c] === 16); }

// ---- the front: 300 packed, one lit at the left edge
/** Hex-packed discs of radius 12, centres 24 apart, nearest n to the origin. */
function pack(n, hull, seed) {
  reset(seed); w.k[L.K_W + L.K_PIECES] = 0; const pts = [];
  for (let row = -14; row <= 14; row++) for (let col = -14; col <= 14; col++) pts.push([col * 24 + (row & 1) * 12, row * 20.8]);
  pts.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
  const slots = pts.slice(0, n).map(([x, z]) => { const s = spawn(1, x, z); w.body.HULL[s] = w.body.HULLMAX[s] = hull; return s; });
  events(); return slots;
}
function front(hull, seed, print) {
  const slots = pack(300, hull, seed);
  const first = slots.reduce((a, s) => (w.body.X[s] < w.body.X[a] ? s : a)); const ox = w.body.X[first], oz = w.body.Z[first];
  const dist = new Map(slots.map((s) => [s, Math.hypot(w.body.X[s] - ox, w.body.Z[s] - oz)])), when = new Map([[first, 0]]);
  burn(first); let dead = 0, over = 0, relit = 0, maxRows = 0, last = 0; const rows = new Map(), table = [];
  run(60 * 14, FIRE, (t, ev) => {
    for (const e of ev) {
      if (e.type === L.E_FIRE) { if (when.has(e.slot)) relit++; else when.set(e.slot, (t + 1) / 60); last = (t + 1) / 60; }
      if (e.type === L.E_DIED) dead++;
      if (e.type === L.E_HURT) rows.set(e.slot, (rows.get(e.slot) || 0) + 1);
    }
    if ((t + 1) % 60 === 0) { for (const n of rows.values()) maxRows = Math.max(maxRows, n); rows.clear(); }
    if ((t + 1) % 30 === 0) {
      let alight = 0; for (const s of slots) if (w.mark.CLASS[s] === L.ENEMY && w.body.BURN[s] > 0) alight++;
      table.push([(t + 1) / 60, alight, dead, when.size, Math.max(...[...when.keys()].map((s) => dist.get(s)))]);
    }
  });
  const far = Math.max(...dist.values()), rim = [...when].filter(([s]) => dist.get(s) > far * .9).map(([, t]) => t);
  const reachT = Math.min(...rim), speed = far * .9 / reachT;
  if (print) {
    console.log('     seconds  burning  dead  ever lit  furthest lit from the start');
    for (const r of table) if (r[0] <= 9) console.log(`     ${r[0].toFixed(1).padStart(7)} ${String(r[1]).padStart(8)} ${String(r[2]).padStart(5)} ${String(r[3]).padStart(9)} ${r[4].toFixed(0).padStart(8)}`);
    const bins = Array.from({ length: 8 }, () => []);
    for (const [s, t] of when) bins[Math.min(7, Math.floor(dist.get(s) / (far / 8)))].push(t);
    console.log('     distance band (units) -> seconds to catch, earliest / middle / latest');
    bins.forEach((b, i) => { b.sort((x, y) => x - y); console.log(`     ${(i * far / 8).toFixed(0).padStart(4)}-${((i + 1) * far / 8).toFixed(0).padEnd(4)} ${String(b.length).padStart(3)} bodies  ${b[0]?.toFixed(2)} / ${b[b.length >> 1]?.toFixed(2)} / ${b[b.length - 1]?.toFixed(2)}`); });
  }
  return { lit: when.size, reachT, speed, relit, maxRows, last, early: [...when.values()].filter((t) => t <= 1).length, endAlight: table[table.length - 1][1] };
}
{
  console.log('     packed 300, hull 16 (a 2 s fire kills):');
  const a = front(16, 5, true);
  const many = []; for (let s = 1; s <= 12; s++) many.push(front(16, s * 101));
  const sp = many.map((m) => m.speed).sort((x, y) => x - y);
  check('the fire is a front, not a flash', many.every((m) => m.early < 30 && m.reachT > 2 && m.lit > 280 && m.endAlight === 0), `12 seeds: front ${sp[0].toFixed(0)}..${sp[11].toFixed(0)} u/s (median ${sp[6].toFixed(0)}), lit after 1 s at most ${Math.max(...many.map((m) => m.early))}, least ever lit ${Math.min(...many.map((m) => m.lit))}`);
  const tough = front(1000, 5);
  check('survivors are not lit again by the crowd and the fire ends', tough.relit === 0 && tough.endAlight === 0, `last ignition ${tough.last.toFixed(1)} s, ${tough.lit} lit`);
  check('a burning body tells at most 2 E_HURT a second', Math.max(a.maxRows, tough.maxRows) <= 2);
}

// ---- soak: 500 enemies, 40 zones, 150 kept alight, 3000 steps, twice
function soak(seed) {
  crowd(w, 500, { seed }); w.z.fill(0); const R = rng(seed + 5);
  const kinds = [1, 1, 1, 2, 3, 4, 5, 6, 7];
  const spots = Array.from({ length: 40 }, (_, i) => ({ dx: R() * 900 - 450, dz: R() * 900 - 450, row: [
    { R: 190, PULL: 240, DAMP: 5.3333, POW: 1.6, CREDIT: 1 }, { R: 170, PULL: -300, POW: 1.3 }, { R: 260, PULL: -260, POW: 1.2, CONEX: 1, CONEC: F(Math.cos(.56)), SOFT: .082 },
    { R: 80, HURT: 9, CREDIT: 1 }, { R: 120, SLOW: .5 }, { R: 70, FIRE: 2 }, { R: 150, SWIRL: 220, PULL: 60 }, { R: 100, PULL: 900, FALL: .3 }][i % 8] }));
  w.h[L.H_ZN] = 40; let burning = 0, maxBurnRows = 0, bad = 0, total = 0, peak = 0;
  for (let t = 0; t < 3000; t++) {
    const a = t / 200, px = Math.cos(a) * 300, pz = Math.sin(a * 1.3) * 300;
    w.out.O_X[0] = w.f[L.F_AIMX] = px; w.out.O_Z[0] = w.f[L.F_AIMZ] = pz;
    spots.forEach((s, i) => zone(w, i, { ...s.row, X: px + s.dx, Z: pz + s.dz }));
    for (let i = w.h[L.H_ENEMIES]; i < 500; i++) { const q = R() * 6.2832, d = 200 + R() * 500; w.call.spawn(kinds[Math.floor(R() * 9)], L.ENEMY, px + Math.cos(q) * d, pz + Math.sin(q) * d, 0, 0, 1, 0); }
    burning = 0; for (let i = 0; i < w.h[L.H_BHIGH]; i++) if (w.mark.CLASS[i] === L.ENEMY && w.body.BURN[i] > 0) burning++;
    for (let i = 0; i < w.h[L.H_BHIGH] && burning < 150; i += 1 + Math.floor(R() * 5)) if (w.mark.CLASS[i] === L.ENEMY && w.body.BURN[i] <= 0 && w.body.COLD[i] <= 0) { burn(i); if (R() < .5) w.body.CREDIT[i] = 5; burning++; }
    total += burning; peak = Math.max(peak, burning);
    step(w);
  }
  for (let i = 0; i < w.h[L.H_BHIGH]; i++) if (w.mark.CLASS[i]) for (let c = 0; c < L.B_COLS; c++) if (!Number.isFinite(w.b[c * w.caps.bodies + i])) bad++;
  return { bad, drops: [w.h[L.H_EDROP], w.h[L.H_REFUSED], w.h[L.H_QDROP]], mean: total / 3000, alive: w.h[L.H_ENEMIES] };
}
{
  const a = soak(7), d1 = await digest(w), b = soak(7), d2 = await digest(w);
  check('3000 steps at 500, 40 zones, ~150 alight: same digest twice', d1 === d2, `${d1} ${d2}`);
  check('no NaN, nothing dropped', a.bad === 0 && b.bad === 0 && a.drops.every((n) => !n), `non-finite ${a.bad}, drops events/spawns/shots ${a.drops}, alight on average ${a.mean.toFixed(0)}, alive at end ${a.alive}`);
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);

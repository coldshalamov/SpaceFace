// The crowd both crowd scripts hold: scripts/engine/crowd-test.mjs (Node) and crowd-draw.mjs
// (inside the game's sim worker). No imports on purpose: the worker loads this file over http and
// Node loads it from disk, and each passes in its own copy of the game's functions.

export const CROWD_MIX = ['wasp_swarmer', 'wasp_swarmer', 'reaver_pirate', 'wasp_swarmer',
  'mine_layer_jackal', 'choir_zealot', 'detonator_dart', 'lancer_sniper'];
/** The game's own mix: a roster's weights as a repeating list, each kind spread through it. */
export function mixOf(roster) {
  const total = roster.reduce((sum, e) => sum + e.weight, 0);
  const owed = roster.map(() => 0);
  return Array.from({ length: total }, () => {
    roster.forEach((e, i) => { owed[i] += e.weight; });
    const next = owed.indexOf(Math.max(...owed));
    owed[next] -= total;
    return roster[next].enemyId;
  });
}

const GATES = ['nw', 'ne', 'se', 'sw'];
// The wave owner's prefix: spawnBudget refuses anyone else during a survival run.
export const HOLD_OWNER = 'survival-wave:crowd-test';

export function percentile(values, p) {
  if (!values.length) return null;
  const s = Float64Array.from(values).sort();
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
}
const r3 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);
export function summary(values) {
  let sum = 0;
  for (const v of values) sum += v;
  return { n: values.length, mean: r3(values.length ? sum / values.length : null),
    p50: r3(percentile(values, 0.5)), p95: r3(percentile(values, 0.95)), p99: r3(percentile(values, 0.99)),
    worst: r3(percentile(values, 1)), min: r3(percentile(values, 0)) };
}

// ── light enemies ──────────────────────────────────────────────────────────
// CONTRACT.md names helpers.pack.spawn and helpers.pack.count but gives no arguments. Every
// assumption about their shape lives in these four functions, so one edit matches the real one.
export function lightSupport(pack) {
  return !!pack && typeof pack.spawn === 'function' && typeof pack.count === 'function';
}
export const spawnLight = (pack, enemyId, x, z) => pack.spawn({ enemyId, x, z, vx: 0, vz: 0 });
export function lightCount(pack) {
  const n = pack.count();
  return Number.isFinite(n) ? n : NaN;
}
export function nearestLight(pack, pos, range = 1500) {
  // nearest takes a request, { from, range }, as the Brood's own target query does.
  const at = (hit) => {
    const p = hit?.pos || hit;
    return p && Number.isFinite(p.x) && Number.isFinite(p.z) ? { x: p.x, z: p.z } : null;
  };
  const hit = typeof pack.nearest === 'function' ? at(pack.nearest({ from: pos, range }, {})) : null;
  if (hit || typeof pack.targetsNear !== 'function') return hit;
  let best = null, bestD = Infinity; // the list comes in no order
  for (const row of pack.targetsNear(pos, range, []) || []) {
    const p = at(row);
    const d = p ? (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2 : Infinity;
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

export function isFullEnemy(state, e) {
  if (!e || e.alive === false || e.type !== 'ship' || e.id === state.playerId) return false;
  // A grabbed light enemy wears a ship body for a while: it is still one of the light ones.
  if (e.data?.lightRow) return false;
  const player = state.entities.get(state.playerId);
  return !player || e.team !== player.team;
}

/**
 * host: { state, registry, bus }. deps: { helpers, materializeWaveBatch, activeFoundryHall,
 * rankFoundryDoors }. Nothing in the game is edited: owners are quietened on the live instances.
 */
export function createCrowdRig(host, deps, { full = 0, light = 0, keepBrood = false, fullMix = CROWD_MIX, lightMix = CROWD_MIX } = {}) {
  const { state, registry } = host;
  const { helpers } = deps;
  const pack = () => helpers.pack;
  const ids = new Set();          // every full enemy this rig has seen, for kill credit
  let lightSpawned = 0, broodArena = null;

  const enemies = () => {
    const out = [];
    for (const e of state.entityList) if (isFullEnemy(state, e)) out.push(e);
    return out;
  };

  function prepare() {
    // A renamed owner or method must stop the arm, not leave the real wave running unnoticed.
    const quiet = (name, methods) => {
      const owner = registry.get(name);
      for (const k of methods) {
        if (typeof owner?.[k] !== 'function') throw new Error(`crowd rig: ${name}.${k} is gone; update crowdRig.mjs`);
        owner[k] = () => {};
      }
    };
    // A cleared round would move to the draft screen and the arm would measure an idle menu.
    quiet('survivalRun', ['_onWaveCleared']);
    // The real wave must add nobody, or "--full=0" is not zero.
    quiet('survivalWave', ['_dispatchDue', '_reinforceSwarm', '_onFreightDeparted']);
    broodArena = registry.get('swarmArena')?._brood || null;
    if (broodArena && !keepBrood) {
      broodArena.step = () => {};
      broodArena.spawnWave = () => 0;
      broodArena.clear('destroyed');
    }
    for (const e of enemies()) e.alive = false; // the lifetime sweep releases their slots
    if (state.spawnBudget) state.spawnBudget.max = state.spawnBudget.used || 0;
  }

  function holdFull() {
    const budget = state.spawnBudget;
    let alive = enemies().length;
    if (!budget || alive >= full) {
      if (budget) budget.max = budget.used || 0;
      return alive;
    }
    const ctx = { state, registry, bus: host.bus, helpers };
    const hall = deps.activeFoundryHall?.(state);
    // Try every door for every target: a blocked gatehouse can starve 20 as easily as 60.
    const doors = hall ? deps.rankFoundryDoors(hall, state.entities.get(state.playerId)?.pos).slice(0, 4) : [];
    for (let attempt = 0; alive < full && attempt < 32; attempt++) {
      const batch = state.tick * 37 + attempt;
      // Dead hulls keep their slots until entity:destroyed, so size the cap from what is used now.
      // This is the bench's own way past spawnBudget's 40; no game constant changes.
      budget.max = (budget.used || 0) + (full - alive);
      deps.materializeWaveBatch(ctx, {
        swarm: true, enemyId: fullMix[batch % fullMix.length], count: Math.min(4, full - alive),
        wave: state.run.wave, seed: 73311, gateGroup: GATES[batch % GATES.length],
        foundryDoorId: attempt && doors.length ? doors[(attempt - 1) % doors.length].id : undefined,
        ownerId: HOLD_OWNER, packageIndex: 90, batchIndex: batch,
      });
      alive = enemies().length;
    }
    budget.max = budget.used || 0; // nobody else may take a slot between steps
    return alive;
  }

  function holdLight() {
    if (!light || !lightSupport(pack())) return 0;
    const need = light - lightCount(pack());
    const p = state.entities.get(state.playerId)?.pos || { x: 0, z: 0 };
    // spawn answers false for a kind that has no light form, so the next kind in the mix is tried.
    for (let made = 0, tries = 0; made < need && tries < need * 4 + 16; tries++) {
      // Golden-angle ring: repeatable, spread out, and no random source.
      const k = lightSpawned++;
      const a = k * 2.399963229728653, d = 260 + (k * 97) % 640;
      if (spawnLight(pack(), lightMix[k % lightMix.length], p.x + Math.cos(a) * d, p.z + Math.sin(a) * d) !== false) made++;
    }
    return lightCount(pack());
  }

  function protectPlayer() {
    const p = state.entities.get(state.playerId);
    if (!p) return;
    (p.flags ||= {}).invuln = true;
    if (Number.isFinite(p.hullMax)) p.hull = p.hullMax;
    if (Number.isFinite(p.shieldMax)) p.shield = p.shieldMax;
  }

  function hold() {
    // An arm that loses events or bodies is measuring a different fight: stop it.
    const lost = state.battle?.lost;
    if (lost) throw new Error(`crowd rig: the battle lost things ${JSON.stringify(lost)}`);
    protectPlayer();
    const f = holdFull();
    const l = holdLight();
    for (const e of enemies()) ids.add(e.id);
    return { full: f, light: l };
  }

  function census() {
    const c = { full: 0, light: lightSupport(pack()) ? lightCount(pack()) : 0,
      playerShots: 0, enemyShots: 0, pieces: 0, wrecks: 0, burningFull: 0,
      lightInReach: null, lightWarning: null, lightStriking: null,
      burningLight: null, lightPieces: null, lightShots: null,
      brood: helpers.broodRows?.count?.() ?? 0 };
    // The light side lives in the battle table, not in entityList.
    const L = deps.layout, world = L && helpers.lightTable?.()?.world;
    if (world) {
      c.burningLight = c.lightPieces = c.lightInReach = c.lightWarning = c.lightStriking = 0;
      const p = state.entities.get(state.playerId)?.pos, o = helpers.lightTable().origin;
      c.lightShots = world.h[L.H_QN];
      const { CLASS, FLAGS, PHASE } = world.mark;
      for (let i = 0; i < world.h[L.H_BHIGH]; i++) {
        if (!CLASS[i] || FLAGS[i] & L.FLAG_DEAD) continue;
        if (CLASS[i] === L.PIECE) c.lightPieces++;
        else if (CLASS[i] === L.ENEMY) {
          if (p && Math.hypot(world.body.X[i] + o.x - p.x, world.body.Z[i] + o.z - p.z) < 160) c.lightInReach++;
          if (PHASE[i] === L.WINDUP) c.lightWarning++; else if (PHASE[i] === L.STRIKE) c.lightStriking++;
        }
        if (world.body.BURN[i] > 0) c.burningLight++;
      }
    }
    const combat = state.combat?.entities || {};
    for (const e of state.entityList) {
      if (!e || e.alive === false) continue;
      if (isFullEnemy(state, e)) {
        c.full++;
        if (combat[e.id]?.statuses?.status_burning?.expiresTick > state.tick) c.burningFull++;
      } else if (e.type === 'projectile') {
        if (e.ownerId === state.playerId) c.playerShots++; else c.enemyShots++;
      } else if (e.type === 'debris') c.pieces++;
      else if (e.type === 'wreck') c.wrecks++;
    }
    return c;
  }

  function aimPoint() {
    const p = state.entities.get(state.playerId)?.pos;
    if (!p) return null;
    let best = null, bestD = Infinity;
    for (const e of enemies()) {
      const d = (e.pos.x - p.x) ** 2 + (e.pos.z - p.z) ** 2;
      if (d < bestD) { bestD = d; best = { x: e.pos.x, z: e.pos.z }; }
    }
    // Light rows are not in entityList, so they are asked for through the front door.
    const l = lightSupport(pack()) ? nearestLight(pack(), p) : null;
    if (l && (l.x - p.x) ** 2 + (l.z - p.z) ** 2 < bestD) best = l;
    return best;
  }

  return { prepare, protectPlayer, hold, holdLight, census, aimPoint, isKnownEnemy: (id) => ids.has(id) };
}

/**
 * Why an arm's numbers must not be read, or [] when they can. A fight that stopped, emptied or
 * never fired is fast for the wrong reason.
 */
export function armProblems(a) {
  const out = [];
  if (a.inactiveSteps > 0) out.push(`run left 'active' for ${a.inactiveSteps} steps`);
  if (a.ticksAdvanced !== a.steps) out.push(`sim advanced ${a.ticksAdvanced} ticks in ${a.steps} steps`);
  if (!(a.playerShotsFired > 0)) out.push('the player never fired');
  for (const kind of ['full', 'light']) {
    const target = a.target[kind], held = a.held[kind], live = a.live[kind];
    if (target === 0) {
      if (live.worst > 0) out.push(`${kind}: target 0 but ${live.worst} present`);
      continue;
    }
    // Mean, not every step: a blocked door makes a seat wait, and the live minimum below catches a real collapse.
    if (!(held.mean >= target * 0.95)) out.push(`${kind}: could not hold ${target} before a step (mean ${held.mean})`);
    if (!(live.mean >= target * 0.95)) out.push(`${kind}: live mean ${live.mean} under ${target}`);
    // After a step the dead of that step are gone, which is the fight; before one the seats must be filled.
    if (!(held.min >= target * 0.8)) out.push(`${kind}: held min ${held.min} under ${target}`);
  }
  return out;
}

export const FRAME_MS = 16.7;

/**
 * One arm run several times. The fight is the same tick for tick, so a step that was slow in one run and
 * quick in another was slowed by the laptop. The gate stays on real times: the middle run by p95.
 */
export function joinRuns(runs) {
  const bad = runs.find((r) => r.status !== 'measured');
  if (bad) return bad;
  for (const r of runs) if (r.killedBy && JSON.stringify(r.kills) !== JSON.stringify(runs[0].kills)) {
    return { ...r, status: 'invalid', problems: ['the repeated fights were not the same fight'] };
  }
  const best = runs[0].stepMs.map((_, i) => Math.min(...runs.map((r) => r.stepMs[i])));
  const middle = [...runs].sort((a, b) => a.step.p95 - b.step.p95)[runs.length >> 1];
  const { stepMs, ...rest } = middle;
  return { ...rest, runs: runs.map((r) => ({ step: r.step, under16_7: r.under16_7, controlMs: r.controlMs })),
    ownCost: { ...summary(best), under16_7: best.filter((ms) => ms < FRAME_MS).length / best.length } };
}

/** "f:l,f:l" from --arms, or the cross of --full and --light, or the default gate set. */
export function parseArms({ arms, full, light } = {}) {
  const num = (s) => {
    const n = Number(s);
    if (s === '' || !Number.isInteger(n) || n < 0 || n > 100000) throw new RangeError(`not a count: '${s}'`);
    return n;
  };
  const list = (s) => String(s).split(',').map(num);
  if (arms != null) return String(arms).split(',').map((pair) => {
    const [f, l, extra] = pair.split(':');
    if (l === undefined || extra !== undefined) throw new RangeError(`--arms wants full:light, got '${pair}'`);
    return { full: num(f), light: num(l) };
  });
  if (full != null || light != null) {
    return list(full ?? 0).flatMap((f) => list(light ?? 0).map((l) => ({ full: f, light: l })));
  }
  return parseArms({ arms: '0:0,10:0,20:0,40:0,0:100,0:300,0:500,0:1000,10:300,20:500,40:1000' });
}

export const parseArgs = (list) => Object.fromEntries(list.map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  if (!m) throw new Error(`unknown argument '${a}'`);
  return [m[1], m[2] ?? true];
}));
export function intArg(argv, name, dflt, min = 0) {
  const v = argv[name] === undefined ? dflt : Number(argv[name]);
  if (!Number.isInteger(v) || v < min) throw new RangeError(`--${name} wants an integer of at least ${min}`);
  return v;
}

#!/usr/bin/env node
// THE CROWD TEST: the gate for the battle core. Headless, the production step through createSimHost
// (the host scripts/bench-sim-fight.mjs uses), a held crowd of full ships and light enemies, the
// player's guns firing. Run it under the MAIN folder's game lock.
//
//   node scripts/engine/crowd-test.mjs                       the gate set, 1200 measured steps an arm
//   node scripts/engine/crowd-test.mjs --full=20 --light=500     one arm (lists give every pairing)
//   --arms=0:500,20:500   --steps=1200 --warm=600 --profile-steps=300 (0 = no per-system table)   --round=20
//   --real         no held crowd: the round as the game plays it, big swarm on (arms are ignored)
//   --mix=pile     the old mix of small hulls, one in eight a detonator: a pile-up, for stress
//   --repeat=3     the same fight again: each step's best time is its own cost, without the laptop's
//   --cpu=<file>   a CPU profile of the measured steps alone, with each step's start and end (its times are not gate times)
//   --arena=helios_core   --keep-brood   --max-p95=16.7   --min-free-gb=6   --out=<file>   --root=<worktree>
//   --hold-fire    the pilot flies the same path and never shoots (an idle-room control arm)
//   --page         the page bench: the real game in a browser, one measured window per fight through
//                  the ?swarmRound= and ?sector= doors, powers and the Rope in the hand, crowd held
//   --page --commit=<sha> [--seconds=60 --full=20 --light=500 --round=20 --csv=<file>] [--headed]
//                  --page-cpu=<file> also profiles the page thread, one file a fight (its times are not gate times)
//                  one JSON file (--out) and one CSV line (--csv, appended) with the commit on it
//
// Exit: 0 all arms valid and within --max-p95; 1 an arm is invalid or over; 3 something was not run
// (light enemies not built, or too little memory). Each arm is its own process.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  armProblems, createCrowdRig, mixOf, intArg, joinRuns, FRAME_MS, lightSupport, parseArgs, parseArms, summary,
} from '../lib/crowdRig.mjs';

const SELF = fileURLToPath(import.meta.url);
const SENTINEL = 'CROWD_ARM_JSON ';

// A fixed lump of arithmetic. If it moves between before and after an arm, the laptop moved.
let sink = 0;
function controlMs() {
  const run = () => {
    const t = performance.now();
    let x = 1;
    for (let i = 0; i < 4e6; i++) x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    sink ^= x;
    return performance.now() - t;
  };
  run(); run();
  return summary([run(), run(), run(), run(), run()]).p50;
}

async function runArm(argv, root, target) {
  const steps = intArg(argv, 'steps', 1200, 1);
  const warm = intArg(argv, 'warm', 600);
  const profileSteps = intArg(argv, 'profile-steps', 300);
  const round = intArg(argv, 'round', 20, 1);
  process.env.SPACEFACE_PLAYER_STORE_DIR = '';
  const load = (p) => import(pathToFileURL(join(root, p)).href);
  const controlBefore = controlMs();

  const { bootSimHost } = await load('scripts/test-kit/simHost.mjs');
  const { createDomainMirroringProfile } = await load('src/sim/runtime/simReadModel.js');
  const { createBus } = await load('src/core/eventBus.js');
  const { SWARM_RULESET, swarmRosterFor } = await load('src/data/swarmMode.js');
  const launch = await load('src/ui/crucibleLaunch.js');
  const { swarmArcadeSeedFor, swarmStartAtRound } = await load('src/data/swarmLadder.js');
  const { createRenderTable, createRenderTableWriter } = await load('src/core/renderTable.js');
  const { needsRoomPose } = await load('src/core/entityQuery.js');
  const { materializeWaveBatch } = await load('src/systems/waveMaterialization.js');
  const { LIGHT_KIND_IDS } = await load('src/data/lightKinds.js');
  const { readRecentImpulseProvenance } = await load('src/combat/impulseKernel.js');
  const layout = await load('src/core/battle/battleLayout.js');
  const { circuitChoicesFor } = await load('src/systems/survivalCircuit.js');
  const { activeFoundryHall } = await load('src/systems/foundryHallRuntime.js');
  const { rankFoundryDoors } = await load('src/data/foundryHall.js');
  const { getSimStepProfiler } = await load('src/core/simStepProfiler.js');

  const arenaId = typeof argv.arena === 'string' ? argv.arena : launch.CRUCIBLE_ARENA_ID;
  const bootBus = createBus();
  let opts = null;
  bootBus.on('game:new', (p) => { opts = structuredClone(p); });
  const setup = launch.crucibleSetupFor({ starterId: launch.CRUCIBLE_DEFAULT_STARTER_ID, arenaId,
    ruleset: SWARM_RULESET, seed: swarmArcadeSeedFor(arenaId) || 73311,
    startWave: swarmStartAtRound(String(round)).startWave });
  if (!setup?.ok || !launch.requestCrucibleRun(bootBus, setup, SWARM_RULESET)) throw new Error('swarm setup refused');

  // The same host settings as bench-sim-fight: without them the reply path does different work.
  let publish = null;
  const h = await bootSimHost({
    seed: 73311,
    // Before the round is planned: set later, the round has already been laid out without the swarm.
    boot: { kind: 'swarm', opts, beforeCommands: argv.real
      ? [{ kind: 'settings', key: 'settings.gameplay.bigSwarmLaunch', value: true }] : [] },
    scenarioContract: JSON.parse(readFileSync(join(root, 'src/data/scenarios/47a.scenario.json'), 'utf8')),
    initExtra: { combatDrawTransport: 'transfer', bridgeAll: true, shipInputSnapshots: false,
      domainMirroring: createDomainMirroringProfile() },
    hostOptions: { onFlightCommit() { publish?.(); return true; }, poseTableOwnsTransforms: () => true },
  });
  const { state, bus, registry } = h;
  const writer = createRenderTableWriter(createRenderTable({ shared: false }),
    { vitals: h.host.tableVitals, include: needsRoomPose });
  publish = () => writer.writeTick(state, state.tick, state.simTime, performance.now(), h.host.journal);
  // The browser's 100 ms detail reply, as six fixed steps.
  let sinceDetail = 0;
  h.onDirective = (directive, commands, scale) => {
    const force = !(scale > 0) || commands.some((c) => c.kind !== 'domEvent' || c.d?.type !== 'cursorProjection');
    sinceDetail += directive.steps;
    directive.replyDetail = force || sinceDetail >= 6;
    directive.vitalsMode = force ? 'full' : 'scheduled';
    if (directive.replyDetail) sinceDetail = 0;
  };

  await h.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
  await h.enterFlight({ steps: 1 });
  for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await h.send(1); }
  for (let i = 0; i < 240 && state.run?.phase !== 'active'; i++) {
    if (state.run?.phase === 'draft') {
      const choice = circuitChoicesFor(state.run)[0];
      await h.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: choice?.id ?? null } },
        { kind: 'busEmit', emit: 'run:breathEndRequested', payload: {} });
    }
    await h.send(4);
  }
  if (state.run?.phase !== 'active') throw new Error(`no active round (phase ${state.run?.phase})`);

  const helpers = h.runtime.getHelpers();
  const real = argv.real === true;
  const roster = swarmRosterFor(round), isLight = (e) => LIGHT_KIND_IDS.includes(e.enemyId);
  const mix = argv.mix === 'pile' ? {} : { lightMix: mixOf(roster.filter(isLight)), fullMix: mixOf(roster.filter((e) => !isLight(e))) };
  if (target.light > 0 && !lightSupport(helpers.pack)) {
    return { target, status: 'not built yet', reason: 'helpers.pack.spawn / helpers.pack.count are absent' };
  }
  const rig = createCrowdRig(h, { helpers, materializeWaveBatch, activeFoundryHall, rankFoundryDoors, layout },
    { ...target, ...mix, keepBrood: argv['keep-brood'] === true });
  if (!real) rig.prepare();

  let measuring = false, kills = 0, events = 0, playerShotsFired = 0;
  const byEvent = new Map(), killedBy = new Map(); // what ended each full ship: a churn of dying ships is its own cost
  bus.on('entity:killed', (k) => { if (measuring && k?.type === 'ship' && (real ? k.id !== state.playerId : rig.isKnownEnemy(k.id))) {
    kills++;
    const e = state.entities.get(k.id), last = e && readRecentImpulseProvenance(e, state.tick, undefined, true);
    const by = `${k.killerId === state.playerId ? 'pilot' : 'other'}:${k.cause || [k.provenance?.kind, k.provenance?.weaponId || k.provenance?.id].filter((v) => typeof v === 'string').join('-') || '?'} pushed by ${last?.tag || last?.kind || 'nothing'}`;
    killedBy.set(by, (killedBy.get(by) || 0) + 1);
  } });
  bus.on('entity:spawned', ({ entity: e } = {}) => {
    if (measuring && e?.type === 'projectile' && e.ownerId === state.playerId) playerShotsFired++;
  });
  const emit = bus.emit;
  bus.emit = function counted(name, payload) {
    if (measuring) { events++; byEvent.set(name, (byEvent.get(name) || 0) + 1); }
    return emit.apply(this, arguments);
  };

  const key = (type, code) => ({ kind: 'domEvent',
    d: { type, code, pressed: type === 'keydown', key: code.replace(/^Key|^Digit/, '').toLowerCase(), repeat: false } });
  const holdFire = argv['hold-fire'] === true;
  await h.send(0, key('keydown', 'KeyW'), ...(holdFire ? [] : [{ kind: 'domEvent', d: { type: 'mousedown', button: 0 } }]));
  let i = 0;
  // The bench's busy hand: thrust held, turns, powers tapped, trigger held at the nearest enemy.
  const hand = () => {
    const beat = Math.floor(i / 12), sub = i % 12, out = [];
    if (sub === 0 || sub === 6) {
      const p = rig.aimPoint();
      if (p) out.push({ kind: 'domEvent', d: { type: 'cursorProjection', x: p.x, z: p.z } });
      const turn = beat % 4 === 0 ? 'KeyA' : beat % 4 === 2 ? 'KeyD' : null;
      const down = sub === 0 ? 'keydown' : 'keyup';
      if (turn) out.push(key(down, turn));
      if (beat % 3 === 0) out.push(key(down, `Digit${1 + (beat % 5)}`));
    }
    i++;
    return out;
  };
  let lightKills = 0, lightBefore = null, flown = 0;
  const spans = []; // each measured step's start and end in microseconds, for --cpu
  const oneStep = async (rows) => {
    const t0 = performance.now();
    const held = real ? (rig.protectPlayer(), { full: 0, light: 0 }) : rig.hold();                       // top-up is outside the timed step
    const topUp = performance.now() - t0;
    const commands = hand();
    const tick = state.tick;
    const s0 = performance.now();
    const c0 = argv.cpu && rows ? process.hrtime.bigint() : null;
    await h.send(1, ...commands);
    const ms = performance.now() - s0;
    if (c0 != null) spans.push([Number(c0) / 1000, Number(process.hrtime.bigint()) / 1000]);
    const c = rig.census();
    if (rows) {
      rows.ms.push(ms); rows.topUp.push(topUp); rows.heldFull.push(held.full); rows.heldLight.push(held.light);
      rows.ticks += state.tick - tick;
      if (state.run?.phase !== 'active') rows.inactive++;
      const me = state.entities.get(state.playerId);
      if (me) flown += Math.hypot(me.vel.x, me.vel.z) / 60;
      for (const k of Object.keys(c)) if (c[k] != null) (rows.census[k] ||= []).push(c[k]);
      // A light death is what left the count between this step's top-up and its end.
      if (target.light) lightKills += Math.max(0, held.light - c.light);
    }
    if (i % 60 === 59) await new Promise((ok) => setImmediate(ok));
    return ms;
  };
  const blank = () => ({ ms: [], topUp: [], heldFull: [], heldLight: [], census: {}, ticks: 0, inactive: 0 });

  for (let n = 0; n < warm; n++) await oneStep(null);
  const cpu = argv.cpu ? new Session() : null;
  if (cpu) {
    cpu.connect();
    await cpu.post('Profiler.enable');
    await cpu.post('Profiler.setSamplingInterval', { interval: 200 });
    await cpu.post('Profiler.start');
  }
  measuring = true;
  const rows = blank();
  for (let n = 0; n < steps; n++) await oneStep(rows);
  measuring = false;
  if (cpu) {
    const stoppedAt = Number(process.hrtime.bigint()) / 1000;
    const { profile } = await cpu.post('Profiler.stop');
    writeFileSync(argv.cpu, JSON.stringify({ ...profile, spans, stoppedAt }));
    cpu.disconnect();
  }

  // Per-system cost comes from a further span, so the profiler's own clocks are not in the gate numbers.
  let systemsTotalMs = null, systems = null, slowest = null;
  if (profileSteps > 0) {
    const profiler = getSimStepProfiler();
    profiler.setEnabled(true);
    profiler.reset();
    const byId = new Map(), ticks = [];
    for (let n = 0; n < profileSteps; n++) {
      const spent = await oneStep(null);
      const tick = profiler.lastTick().systems.map((row) => [row.id, row.ms]);
      ticks.push({ ms: spent, tick });
      for (const row of profiler.lastTick().systems) {
        let list = byId.get(row.id);
        if (!list) byId.set(row.id, list = []);
        list.push(row.ms);
      }
    }
    profiler.setEnabled(false);
    systems = [...byId].map(([id, list]) => {
      const s = summary(list);
      return { id, meanMsPerStep: Math.round(s.mean * s.n / profileSteps * 1000) / 1000, p95WhenRun: s.p95, calls: s.n };
    }).sort((a, b) => b.meanMsPerStep - a.meanMsPerStep).slice(0, 25);
    // Rows with a dot are parts of a system already counted.
    systemsTotalMs = [...byId].filter(([id]) => !id.includes('.')).reduce((sum, [, list]) => sum + list.reduce((a, b) => a + b, 0), 0) / profileSteps;
    // The gate is the 95th step, so what fills the slowest twentieth matters more than the average.
    const slow = ticks.sort((a, b) => b.ms - a.ms).slice(0, Math.max(1, Math.round(ticks.length / 20)));
    const sums = new Map();
    for (const { tick } of slow) for (const [id, ms] of tick) sums.set(id, (sums.get(id) || 0) + ms / slow.length);
    slowest = { steps: slow.length, meanMs: slow.reduce((n, t) => n + t.ms, 0) / slow.length,
      systems: [...sums].map(([id, ms]) => ({ id, ms: Math.round(ms * 1000) / 1000 })).sort((a, b) => b.ms - a.ms).slice(0, 25) };
  }

  const step = summary(rows.ms);
  const live = Object.fromEntries(Object.entries(rows.census).map(([k, v]) => [k, summary(v)]));
  const none = summary([0]);
  const result = {
    target, status: 'measured', arenaId, round, steps, warm, step,
    under16_7: rows.ms.filter((ms) => ms < FRAME_MS).length / rows.ms.length,
    topUpMs: summary(rows.topUp),
    held: { full: summary(rows.heldFull), light: summary(rows.heldLight) },
    live: { ...live, full: live.full || none, light: live.light || none },
    ticksAdvanced: rows.ticks, inactiveSteps: rows.inactive, playerShotsFired, playerFlewWu: Math.round(flown),
    kills: { full: kills, light: target.light ? lightKills : 0,
      perSimSecond: (kills + lightKills) / (steps / 60) },
    events: { total: events, perStep: events / steps,
      top: [...byEvent].sort((a, b) => b[1] - a[1]).slice(0, 12) },
    stepMs: rows.ms.map((ms) => Math.round(ms * 1000) / 1000),
    systemsTotalMs, systems, slowest, killedBy: Object.fromEntries(killedBy),
    holdFire,
    fight: { pilotShotsMean: live.playerShots?.mean ?? null, enemyShotsMean: live.enemyShots?.mean ?? null,
      hits: byEvent.get('projectile:hit') || 0, bounces: byEvent.get('projectile:bounced') || 0,
      deaths: kills + (target.light ? lightKills : 0), wrecksMean: live.wrecks?.mean ?? null },
    controlMs: { before: controlBefore, after: controlMs() },
  };
  result.machineDrifted = Math.abs(result.controlMs.after / result.controlMs.before - 1) > 0.25;
  result.problems = !real ? armProblems(result)
    : [!(result.live.light.worst > 0) && 'the real round had no light enemies',
      rows.inactive > 0 && `the round was over for ${rows.inactive} steps`].filter(Boolean);
  // A hold-fire arm's empty trigger is the point of the arm, not a failed fight.
  if (holdFire) result.problems = result.problems.filter((p) => p !== 'the player never fired');
  // A pilot who sits still makes an easier fight than the one this test claims to hold.
  if (flown < steps / 60 * 20) result.problems.push(`the pilot hardly flew (${Math.round(flown)} wu)`);
  if (result.problems.length) result.status = 'invalid';
  h.dispose();
  return result;
}

async function main() {
  const argv = parseArgs(process.argv.slice(2));
  const root = resolve(typeof argv.root === 'string' ? argv.root : join(dirname(SELF), '..', '..'));
  if (argv['child-arm']) {
    const [full, light] = String(argv['child-arm']).split(':').map(Number);
    const result = await runArm(argv, root, { full, light });
    process.stdout.write(`\n${SENTINEL}${JSON.stringify(result)}\n`);
    process.exit(0); // the sim host leaves timers behind
  }
  const arms = argv.real ? [{ full: 0, light: 0 }] : parseArms(argv);
  const steps = intArg(argv, 'steps', 1200, 1);
  intArg(argv, 'warm', 600); intArg(argv, 'profile-steps', 300);
  const repeat = intArg(argv, 'repeat', 1, 1);
  const maxP95 = Number(argv['max-p95'] ?? FRAME_MS);
  const minFree = Number(argv['min-free-gb'] ?? 6);
  if (argv['dry-run']) {
    console.log(JSON.stringify(argv.page ? { root, page: true, seconds: intArg(argv, 'seconds', 60, 1),
      full: intArg(argv, 'full', 20), light: intArg(argv, 'light', 500), round: intArg(argv, 'round', 20, 1),
      commit: typeof argv.commit === 'string' ? argv.commit : 'unknown' } : { root, steps, maxP95, arms }));
    return;
  }
  if (argv.page) {
    const { runPageBench } = await import('../lib/crowdPageRun.mjs');
    const { csvHeader, csvLine } = await import('../lib/pageBenchMath.mjs');
    const commit = typeof argv.commit === 'string' ? argv.commit : 'unknown';
    const out = resolve(typeof argv.out === 'string' ? argv.out : join(root, '.devshots', 'crowd-test', 'page-bench.json'));
    const csvPath = resolve(typeof argv.csv === 'string' ? argv.csv : join(dirname(out), 'page-bench.csv'));
    const report = await runPageBench({ root, commit, seconds: intArg(argv, 'seconds', 60, 1),
      full: intArg(argv, 'full', 20), light: intArg(argv, 'light', 500), round: intArg(argv, 'round', 20, 1),
      arena: typeof argv.arena === 'string' ? argv.arena : 'helios_core',
      sector: typeof argv.sector === 'string' ? argv.sector : 'helios_core',
      headed: argv.headed === true, keepBrood: argv['keep-brood'] === true, holdFire: argv['hold-fire'] === true,
      pageCpu: typeof argv['page-cpu'] === 'string' ? resolve(argv['page-cpu']) : null,
      minFreeGb: Number(argv['min-free-gb'] ?? 6) });
    mkdirSync(dirname(out), { recursive: true });
    mkdirSync(dirname(csvPath), { recursive: true });
    writeFileSync(out, JSON.stringify(report, null, 1));
    const line = csvLine(report);
    const prev = existsSync(csvPath) ? readFileSync(csvPath, 'utf8') : '';
    const head = csvHeader();
    writeFileSync(csvPath, (prev && !prev.endsWith('\n') ? `${prev}\n` : prev)
      + (prev.startsWith(head) ? '' : `${head}\n`) + `${line}\n`);
    console.log(line);
    console.error(`verdict=${report.verdict} -> ${out} + ${csvPath}`);
    process.exitCode = report.verdict === 'pass' ? 0 : report.verdict === 'fail' ? 1 : 3;
    return;
  }
  const out = resolve(typeof argv.out === 'string' ? argv.out : join(root, '.devshots', 'crowd-test', 'crowd-test.json'));
  const report = { schema: 'spaceface.crowdTest.v1', root, maxP95Ms: maxP95, cpus: os.cpus().length, arms: [] };
  const pass = process.argv.slice(2).filter((a) => !/^--(arms|full|light|out|root)=/.test(a));
  for (const arm of arms) {
    const runs = [];
    let result;
    for (let n = 0; n < repeat; n++) {
      const freeGb = os.freemem() / 2 ** 30;
    if (freeGb < minFree) {
      result = { target: arm, status: 'not run', reason: `only ${freeGb.toFixed(1)} GB free` };
    } else {
      const child = spawnSync(process.execPath, [SELF, ...pass, `--root=${root}`, `--child-arm=${arm.full}:${arm.light}`],
        { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true });
      const line = String(child.stdout || '').split('\n').find((l) => l.startsWith(SENTINEL));
      result = line ? JSON.parse(line.slice(SENTINEL.length))
        : { target: arm, status: 'invalid', problems: [`arm process failed (${child.status ?? child.signal}): ${String(child.stderr || '').slice(-1500)}`] };
    }
    runs.push(result);
    if (result.status !== 'measured') break;
    }
    result = joinRuns(runs);
    if (result.status === 'measured') result.withinP95 = result.step.p95 <= maxP95;
    report.arms.push(result);
    const s = result.step;
    console.error(`full=${arm.full} light=${arm.light}: ${result.status}`
      + (s ? ` p50=${s.p50} p95=${s.p95} p99=${s.p99} worst=${s.worst} ms, under16.7=${(result.under16_7 * 100).toFixed(1)}%` : '')
      + (s && result.runs?.length > 1 ? `; own cost p50=${result.ownCost.p50} p95=${result.ownCost.p95}` : '')
      + (result.controlMs ? ` control=${result.controlMs.before}/${result.controlMs.after}ms` : '')
      + (result.reason ? ` (${result.reason})` : '') + (result.problems?.length ? ` ${result.problems.join('; ')}` : '')
      + (result.machineDrifted ? ' [control loop drifted: repeat this arm]' : ''));
    if (result.fight) console.error(`fight full=${arm.full} light=${arm.light}: pilotShotsMean=${result.fight.pilotShotsMean}`
      + ` enemyShotsMean=${result.fight.enemyShotsMean} hits=${result.fight.hits} bounces=${result.fight.bounces}`
      + ` deaths=${result.fight.deaths} wrecksMean=${result.fight.wrecksMean}`);
  }
  // A run with anything missing is never a pass.
  const failed = report.arms.some((a) => a.status === 'invalid' || a.withinP95 === false);
  const missing = report.arms.some((a) => a.status === 'not built yet' || a.status === 'not run');
  report.verdict = failed ? 'fail' : missing ? 'incomplete' : 'pass';
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report));
  console.error(`verdict=${report.verdict} -> ${out}`);
  process.exitCode = failed ? 1 : missing ? 3 : 0;
}

await main();

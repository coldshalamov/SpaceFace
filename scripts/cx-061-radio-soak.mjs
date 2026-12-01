#!/usr/bin/env node
// CX-061 radio soak — measure the three radio targets on the ordinary player route.
//
// Runs the headless player bots (CX-007; sim-only, so it needs no game lock per that packet) in
// Swarm rounds 1-5 and on the Adventure first-hour route, then reads what the radio actually
// SURFACED (the arbiter's `voice:surface`) and checks:
//   1. every heard line belongs to the run's mode (or is tagged both);
//   2. no heard line repeats inside ten minutes;
//   3. no speaker is heard twice inside twenty seconds;
//   4. no non-warning line starts inside the two-second attack-telegraph lull.
//
// Usage:
//   node scripts/cx-061-radio-soak.mjs --mode=swarm --seeds=4242,8008 --rounds=1-5
//   node scripts/cx-061-radio-soak.mjs --mode=adventure --seeds=4242,8008
//
// Prints one JSON block and exits 1 when any target fails.

import { runBotSession } from '../src/testing/bots/runner.js';
import { setBarkRadioRulesForBench } from '../src/systems/barkDirector.js';
import {
  BARK_LINE_REPEAT_S,
  BARK_SPEAKER_GAP_S,
  BARK_TELEGRAPH_LULL_S,
  barkModeAllows,
  runBarkMode,
} from '../src/data/barkPolicy.js';
import { tableSimAuthorityWuFromState } from '../src/render/tabletopPolicy.js';

function parseArgs(argv) {
  const out = { mode: 'swarm', seeds: '4242', rounds: '1-5', persona: 'gunner:ordinary' };
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const [key, value = 'true'] = arg.slice(2).split('=');
    out[key] = value;
  }
  const [a, b] = String(out.rounds).split('-').map((v) => Number.parseInt(v, 10));
  out.rounds = [Number.isFinite(a) ? a : 1, Number.isFinite(b) ? b : (Number.isFinite(a) ? a : 5)];
  out.seedList = String(out.seeds).split(',').map((v) => Number.parseInt(v, 10)).filter(Number.isFinite);
  return out;
}

async function soakOne({ mode, seed, rounds, persona }) {
  let captured = null;
  const result = await runBotSession({
    mode,
    route: 'first-hour',
    persona,
    seed,
    rounds,
    instrumentation: ({ state, bus }) => {
      const telegraphs = [];
      const surfaced = [];
      const player = () => (state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(state.playerId) : null);
      const noteTelegraph = (payload, arena) => {
        const t = Number(state.simTime) || 0;
        const id = payload && (payload.entityId ?? payload.attackerId ?? payload.id);
        const entity = id != null && state.entities && typeof state.entities.get === 'function'
          ? state.entities.get(id) : null;
        const p = player();
        let silencing = !!arena;
        if (!arena) {
          if (!entity) silencing = true;
          else if (entity === p || entity.team === (p && p.team)) silencing = false;
          else {
            const radius = tableSimAuthorityWuFromState(state);
            const ep = entity.pos;
            const pp = p && p.pos;
            silencing = !(ep && pp && radius > 0
              && (ep.x - pp.x) ** 2 + (ep.z - pp.z) ** 2 > radius * radius);
          }
        }
        if (silencing) telegraphs.push(t);
      };
      const offTell = bus.on('ai:telegraph', (p) => noteTelegraph(p, false));
      const offArena = bus.on('encounter:telegraph', (p) => noteTelegraph(p, true));
      const offSurface = bus.on('voice:surface', (p) => {
        if (!p || !p.text) return;
        surfaced.push({ id: p.id != null ? String(p.id) : null, text: p.text, t: Number(state.simTime) || 0 });
      });
      return () => {
        const rt = state.barkDirectorRuntime || {};
        captured = {
          runMode: runBarkMode(state),
          simSeconds: Number(state.simTime) || 0,
          telegraphs,
          surfaced,
          ledger: Array.isArray(rt.voiceLedger) ? rt.voiceLedger.map((row) => ({ ...row })) : [],
          refusalCounts: (Array.isArray(rt.radioRefusals) ? rt.radioRefusals : [])
            .reduce((acc, row) => { acc[row.reason] = (acc[row.reason] || 0) + 1; return acc; }, {}),
          wrongMode: [...new Map((Array.isArray(rt.radioRefusals) ? rt.radioRefusals : [])
            .filter((row) => row.reason === 'wrong-mode' || row.reason === 'untagged')
            .map((row) => [row.text, row])).values()].map((row) => ({ reason: row.reason, situation: row.situation, text: row.text })),
        };
        for (const off of [offTell, offArena, offSurface]) if (typeof off === 'function') off();
      };
    },
  });
  const ledger = captured ? captured.ledger : [];
  const byId = new Map();
  for (const row of ledger) if (row.voiceId) byId.set(row.voiceId, row);
  const heard = captured
    ? captured.surfaced.filter((row) => row.id && byId.has(row.id)).map((row) => ({ ...row, radio: byId.get(row.id) }))
    : [];
  const problems = [];
  if (!captured) problems.push('no radio ledger captured');
  if (captured) {
    for (const row of heard) {
      if (!barkModeAllows(row.radio.mode, captured.runMode)) {
        problems.push(`wrong mode ${row.radio.mode} in a ${captured.runMode} run: ${row.text}`);
      }
    }
    for (let i = 0; i < heard.length; i++) {
      for (let j = i + 1; j < heard.length; j++) {
        if (heard[j].t - heard[i].t >= Math.max(BARK_LINE_REPEAT_S, BARK_SPEAKER_GAP_S)) break;
        if (heard[j].text === heard[i].text && heard[j].t - heard[i].t < BARK_LINE_REPEAT_S) {
          problems.push(`line repeated inside ten minutes: ${heard[i].text}`);
        }
        if (heard[i].radio.speakerKey && heard[j].radio.speakerKey === heard[i].radio.speakerKey
          && heard[j].t - heard[i].t < BARK_SPEAKER_GAP_S) {
          problems.push(`speaker ${heard[i].radio.speakerKey} twice inside twenty seconds`);
        }
      }
    }
    for (const row of heard) {
      if (row.radio.warning) continue;
      for (const t of captured.telegraphs) {
        const gap = row.t - t;
        if (gap >= 0 && gap < BARK_TELEGRAPH_LULL_S) {
          problems.push(`non-warning line started ${gap.toFixed(2)}s after a telegraph: ${row.text}`);
          break;
        }
      }
      // The director's own stamp must agree with the probe's classification.
      if (row.radio.telegraphAt != null) {
        const gap = row.radio.t - row.radio.telegraphAt;
        if (gap >= 0 && gap < BARK_TELEGRAPH_LULL_S) {
          problems.push(`request passed its own lull gate: ${row.text}`);
        }
      }
    }
  }
  return {
    mode,
    seed,
    endReason: result.endReason,
    simSeconds: result.simSeconds,
    wallSeconds: Math.round(result.wallMs / 100) / 10,
    runMode: captured && captured.runMode,
    radioLines: ledger.length,
    heardLines: heard.length,
    byMode: heard.reduce((acc, row) => { acc[row.radio.mode] = (acc[row.radio.mode] || 0) + 1; return acc; }, {}),
    bySituation: heard.reduce((acc, row) => { acc[row.radio.situation] = (acc[row.radio.situation] || 0) + 1; return acc; }, {}),
    telegraphs: captured ? captured.telegraphs.length : 0,
    refused: captured ? captured.refusalCounts : {},
    wrongModeRefused: captured ? captured.wrongMode : [],
    problems: [...new Set(problems)],
    sample: heard.slice(0, 6).map((row) => `${row.t.toFixed(1)}s ${row.radio.speakerName || row.radio.speakerKey || '?'} [${row.radio.mode}] ${row.text}`),
  };
}

const args = parseArgs(process.argv.slice(2));
// `--rules=off` measures the pre-CX-061 radio on the same seed. Production has them on.
setBarkRadioRulesForBench(args.rules !== 'off');
const runs = [];
for (const seed of (args.seedList.length ? args.seedList : [4242])) {
  runs.push(await soakOne({ mode: args.mode, seed, rounds: args.rounds, persona: args.persona }));
}
const failed = runs.filter((run) => run.problems.length);
console.log(JSON.stringify({ runs, failed: failed.length }, null, 2));
process.exit(failed.length ? 1 : 0);

// The simulation's garbage in a real Swarm 12 fight, through the host the worker runs.
//   node --expose-gc --test --test-timeout=300000 test/sim-garbage.test.mjs
// Run it through scripts/test-kit/own-tree.mjs. Without --expose-gc the ceiling cannot be measured
// and the fight case is skipped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createBus } from '../src/core/eventBus.js';
import { idKey } from '../src/core/entityQuery.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { swarmStartAtRound, swarmArcadeSeedFor } from '../src/data/swarmLadder.js';
import { circuitChoicesFor } from '../src/systems/survivalCircuit.js';
import { materializeWaveBatch } from '../src/systems/waveMaterialization.js';
import { crucibleSetupFor, requestCrucibleRun, CRUCIBLE_ARENA_ID, CRUCIBLE_DEFAULT_STARTER_ID } from '../src/ui/crucibleLaunch.js';

const HULLS = 12;
const WARM = Number(process.env.SIM_GARBAGE_WARM || 180);
const WINDOW = 30;
const WINDOWS = 6;
// The adopted target is 150 KiB (design/bible/engine-target.md). Lower this as the figure falls.
const CEILING_KIB = Number(process.env.SIM_GARBAGE_CEILING_KIB || 1700);

test('idKey interns each numeric id once and passes strings through', () => {
  assert.equal(idKey(42), '42');
  assert.equal(idKey('ship:7'), 'ship:7');
  assert.equal(idKey(42), idKey(42));
  assert.equal(idKey(null), 'null');
});

function swarmTwelve() {
  const bus = createBus();
  let opts = null;
  bus.on('game:new', (payload) => { opts = structuredClone(payload); });
  const setup = crucibleSetupFor({ starterId: CRUCIBLE_DEFAULT_STARTER_ID, arenaId: CRUCIBLE_ARENA_ID,
    ruleset: SWARM_RULESET, seed: swarmArcadeSeedFor(CRUCIBLE_ARENA_ID) || 73311, startWave: swarmStartAtRound('12').startWave });
  assert.ok(setup?.ok && requestCrucibleRun(bus, setup, SWARM_RULESET), 'swarm setup refused');
  return opts;
}

const key = (type, code) => ({ kind: 'domEvent', d: { type, code, key: code.replace(/^Key|^Digit/, '').toLowerCase(), repeat: false } });

test('a Swarm 12 fight stays under its garbage ceiling per step',
  { skip: typeof globalThis.gc !== 'function' && 'needs --expose-gc', timeout: 300000 }, async (t) => {
    const h = await bootSimHost({
      seed: 73311,
      boot: { kind: 'swarm', opts: swarmTwelve(), beforeCommands: [] },
      scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8')),
      initExtra: { combatDrawTransport: true },
      hostOptions: { onFlightCommit() { return true; } },
    });
    const { state } = h;
    // The player's page asks for full detail on an input edge and every sixth step.
    let sinceDetail = 0;
    const playerCadence = (directive, commands, timeScale) => {
      const edge = !(timeScale > 0) || commands.some((c) => c.kind !== 'domEvent' || c.d?.type !== 'cursorProjection');
      sinceDetail += directive.steps;
      directive.replyDetail = edge || sinceDetail >= 6;
      directive.vitalsMode = edge ? 'full' : 'scheduled';
      if (directive.replyDetail) sinceDetail = 0;
    };
    try {
      await h.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: null } });
      await h.enterFlight({ steps: 1 });
      for (let i = 0; i < 40; i++) { await new Promise((ok) => setImmediate(ok)); await h.send(1); }
      for (let i = 0; i < 240 && state.run?.phase !== 'active'; i++) {
        if (state.run?.phase === 'draft') {
          await h.send(0, { kind: 'busEmit', emit: 'run:draftPickRequested', payload: { offerId: circuitChoicesFor(state.run)[0]?.id ?? null } },
            { kind: 'busEmit', emit: 'run:breathEndRequested', payload: {} });
        }
        await h.send(4);
      }
      assert.equal(state.run?.phase, 'active');
      h.registry.get('survivalRun')._onWaveCleared = () => {};
      const ctx = { state, registry: h.registry, bus: h.bus, helpers: h.runtime.getHelpers() };
      const player = () => state.entities.get(state.playerId);
      const hostiles = () => state.entityList.filter((e) => e?.alive !== false && e.type === 'ship' && e.id !== state.playerId);
      const topUp = () => {
        const short = HULLS - hostiles().length;
        if (short > 0) materializeWaveBatch(ctx, { swarm: true, enemyId: 'wasp_swarmer', count: Math.min(4, short), wave: state.run.wave,
          seed: 73311, gateGroup: 'north', ownerId: 'survival-wave:garbage-test', packageIndex: 90, batchIndex: state.tick });
      };
      await h.send(0, key('keydown', 'KeyW'), { kind: 'domEvent', d: { type: 'mousedown', button: 0 } });
      const step = async (i) => {
        const commands = [];
        if (i % 6 === 0) {
          const p = player();
          p.hull = p.hullMax;
          p.flags ||= {};
          p.flags.invuln = true;
          topUp();
          const near = hostiles().sort((a, b) => Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) - Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z))[0];
          commands.push({ kind: 'domEvent', d: { type: 'cursorProjection', x: (near || p).pos.x, z: (near || p).pos.z } });
          if (i % 24 === 0) commands.push(key('keydown', i % 48 ? 'KeyA' : 'KeyD'));
          if (i % 24 === 6) commands.push(key('keyup', (i - 6) % 48 ? 'KeyA' : 'KeyD'));
        }
        await h.send(1, ...commands);
      };
      h.onDirective = playerCadence;
      let i = 0;
      while (i < WARM) await step(i++);
      const perTick = [];
      globalThis.__simGarbageMeasuring?.(true, state);
      for (let w = 0; w < WINDOWS; w++) {
        globalThis.gc();
        const start = process.memoryUsage().heapUsed;
        for (let k = 0; k < WINDOW; k++) await step(i++);
        const used = process.memoryUsage().heapUsed - start;
        if (used > 0) perTick.push(used / WINDOW / 1024);
      }
      globalThis.__simGarbageMeasuring?.(false);
      // Two builds of the same behaviour print the same number here.
      let hash = 2166136261;
      const mix = (v) => { hash = Math.imul(hash ^ (Math.round(v * 1000) | 0), 16777619) >>> 0; };
      for (const e of state.entityList) if (e?.pos) { mix(e.pos.x); mix(e.pos.z); mix(e.rot || 0); mix(e.vel?.x || 0); mix(e.vel?.z || 0); mix(e.hull || 0); }
      perTick.sort((a, b) => a - b);
      const kib = perTick[perTick.length >> 1];
      t.diagnostic(`garbage ${kib?.toFixed(0)} KiB per step (${perTick.map((v) => v.toFixed(0)).join(' ')}), ${state.entityList.length} entities, ${hostiles().length} hostile ships, state ${hash.toString(16)}`);
      assert.ok(perTick.length >= WINDOWS / 2, 'a collection ran inside most windows; give node a larger --max-semi-space-size');
      assert.ok(kib <= CEILING_KIB, `${kib.toFixed(0)} KiB per step is over the ${CEILING_KIB} KiB ceiling`);
    } finally {
      await h.dispose?.();
      h.lane?.dispose?.();
    }
  });

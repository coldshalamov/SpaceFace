#!/usr/bin/env node
// Records real gameplay footage for the NPU lab substrate. Boots the real game
// on the dev sector route, flies forward with weapons hot for a fixed window,
// and writes a webm the playground loops — real graphics, real VFX, no boot.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { provisionElectronRuntime } from './lib/electronRuntimeProvisioning.mjs';

const require = createRequire(import.meta.url);
const { createGameServer } = require('./lib/gameServer.cjs');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SECTOR = process.argv.find((a) => a.startsWith('--sector='))?.slice(9) || 'sector_ceres_belt';
const SECONDS = Number(process.argv.find((a) => a.startsWith('--seconds='))?.slice(10)) || 26;
const OUT = path.join(ROOT, 'assets', 'devlab');
mkdirSync(OUT, { recursive: true });
const OUT_FILE = path.join(OUT, `npu-footage-${SECTOR.replace('sector_', '')}.webm`);

const server = createGameServer({ root: ROOT, async: true, devDiagnostics: false });
server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  const url = `http://127.0.0.1:${port}/?sector=${SECTOR}&npuLab=1`;
  const runtime = provisionElectronRuntime({ root: ROOT });
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  env.SPACEFACE_NPU_LAB_URL = url;
  env.SPACEFACE_NPU_LAB_HIDDEN = '0';
  env.SPACEFACE_NPU_LAB_EXIT_ON_REPORT = '0';
  env.SPACEFACE_NPU_RECORD_SECONDS = String(SECONDS);
  env.SPACEFACE_NPU_RECORD_OUT = OUT_FILE;
  const driverPath = path.join(ROOT, 'electron', 'npuRecord.cjs');
  const child = spawn(runtime.runtimePath, [driverPath], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: false });
  child.stdout.on('data', (c) => process.stdout.write(c));
  child.stderr.on('data', (c) => process.stderr.write(c));
  child.on('exit', (code) => {
    try { server.close(); } catch (_) { /* closed */ }
    process.exitCode = code || 0;
  });
  console.log(`[record] booting ${url} — recording ${SECONDS}s once in flight`);
});

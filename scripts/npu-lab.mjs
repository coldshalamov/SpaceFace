#!/usr/bin/env node
// Starts the shared static server plus a dev Electron shell with WebNN enabled.
// `npm run lab:npu` opens the bench. `node scripts/npu-lab.mjs --check` runs it
// hidden and exits after the page reports enough processed frames.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { provisionElectronRuntime } from './lib/electronRuntimeProvisioning.mjs';

const require = createRequire(import.meta.url);
const { createGameServer } = require('./lib/gameServer.cjs');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHECK = process.argv.includes('--check');

function closeServer(server) {
  try { server.close(); } catch (_) { /* already closed */ }
}

const server = createGameServer({
  root: ROOT,
  async: true,
  devDiagnostics: false,
});

server.on('error', (error) => {
  console.error('[npu-lab] server failed:', error && error.message || error);
  process.exit(1);
});

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  const params = new URLSearchParams();
  if (CHECK) params.set('autoreport', '1');
  for (const key of ['device', 'mode', 'scale', 'frames', 'preset', 'handoff', 'sourceScale', 'upscale', 'lanes', 'substrate']) {
    const prefix = `--${key}=`;
    const arg = process.argv.find((value) => value.startsWith(prefix));
    if (arg) params.set(key, arg.slice(prefix.length));
  }
  const query = params.size ? `?${params}` : '';
  const page = process.argv.includes('--bench') ? 'npu-lab.html'
    : process.argv.includes('--playground') ? 'npu-playground.html'
    : 'npu-live-lab.html';
  const url = `http://127.0.0.1:${port}/${page}${query}`;
  let runtime;
  try {
    runtime = provisionElectronRuntime({ root: ROOT });
  } catch (error) {
    closeServer(server);
    console.error('[npu-lab]', error && error.message || error);
    process.exit(1);
  }

  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  env.SPACEFACE_NPU_LAB_URL = url;
  env.SPACEFACE_NPU_LAB_HIDDEN = CHECK && !process.argv.includes('--visible') ? '1' : '0';
  env.SPACEFACE_NPU_LAB_EXIT_ON_REPORT = CHECK ? '1' : '0';
  if (process.argv.includes('--no-webnn')) env.SPACEFACE_NPU_LAB_WEBNN = '0';
  env.SPACEFACE_NPU_LAB_TIMEOUT = CHECK ? (process.env.NPU_LAB_CHECK_TIMEOUT || '150000') : '150000';
  if (CHECK) {
    const captureDir = path.join(ROOT, '.devshots');
    mkdirSync(captureDir, { recursive: true });
    env.SPACEFACE_NPU_LAB_CAPTURE = path.join(captureDir, 'npu-lab-check.png');
  }

  const child = spawn(runtime.runtimePath, [path.join(ROOT, 'electron/npuLab.cjs')], {
    cwd: ROOT,
    env,
    stdio: CHECK ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    windowsHide: false,
  });

  let output = '';
  if (CHECK) {
    child.stdout.on('data', (chunk) => {
      output += chunk;
      process.stdout.write(chunk);
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
      process.stderr.write(chunk);
    });
  }

  child.on('error', (error) => {
    closeServer(server);
    console.error('[npu-lab] Electron failed to start:', error && error.message || error);
    process.exitCode = 1;
  });
  child.on('exit', (code) => {
    closeServer(server);
    if (!CHECK) {
      process.exitCode = code || 0;
      return;
    }
    const match = output.match(/\[npu-lab-report\](\{[^\n]+\})/);
    if (code === 0 && match) {
      try {
        const report = JSON.parse(match[1]);
        console.log('[npu-lab] report:', JSON.stringify(report, null, 2));
        const expectingUnavailable = process.argv.includes('--no-webnn');
        if ((expectingUnavailable && report.unavailable) || (!expectingUnavailable && !report.unavailable && report.completed >= 8)) {
          process.exitCode = 0;
          return;
        }
      } catch { /* fall through */ }
    }
    console.error('[npu-lab] check failed: no successful lab report');
    process.exitCode = 1;
  });

  console.log(`[npu-lab] ${CHECK ? 'checking' : 'opening'} ${url}`);
});

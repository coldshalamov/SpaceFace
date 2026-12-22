#!/usr/bin/env node
// astra-sense: GPT-6.3 Astra LISTENS to audio and LOOKS at frames, through the Codex CLI.
//
// Proven 2026-12-21 on codex-cli 0.179.0. Plain attachments do not carry audio: Codex `-i a.wav`
// and OpenCode `-f a.wav` both answered NO AUDIO. The one route that heard is the code tool's
// audio() helper behind the under-development `file_backed_tool_audio` feature. There is no video
// input: give it numbered frames plus the sound track.
//
//   node scripts/fleet/astra-sense.mjs --prompt=<file> [--effort=high] [--timeout-min=30] [--out=<file>] <media...>
//
// media: .png/.jpg are attached as images in the order given; .wav/.mp3 are heard through audio().
// Exit: 0 answered, 2 Codex failed, 3 it did not hear a file, 4 it measured audio with a program.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { freemem, homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';

const HOME = process.env.SPACEFACE_REAL_HOME || (existsSync('C:\\Users\\93rob\\.codex') ? 'C:\\Users\\93rob' : homedir());
const CODEX = join(HOME, 'AppData', 'Roaming', 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
const IMAGES = new Set(['.png', '.jpg', '.jpeg']), SOUNDS = new Set(['.wav', '.mp3']);
const MEASURING = /ffmpeg|ffprobe|numpy|scipy|librosa|soundfile|whisper|SpeechRecogni|System\.Speech|\bfft\b|import wave/i;

const opts = {}, media = [];
for (const arg of process.argv.slice(2)) {
  const m = /^--([a-z-]+)=(.*)$/.exec(arg);
  if (m) opts[m[1]] = m[2]; else media.push(resolve(arg));
}
const fail = (code, text) => { console.error(`[astra-sense] ${text}`); process.exit(code); };
if (!opts.prompt || !media.length) fail(2, 'usage: --prompt=<file> <media...>');
for (const file of media) {
  if (!existsSync(file)) fail(2, `no such file: ${file}`);
  const ext = extname(file).toLowerCase();
  if (!IMAGES.has(ext) && !SOUNDS.has(ext)) fail(2, `not an image or sound: ${file}`);
}
if (new Set(media.map((f) => basename(f))).size !== media.length) fail(2, 'two media files share a name');
if (!existsSync(CODEX)) fail(2, `codex not found at ${CODEX}`);
if (freemem() < 3 * 1024 ** 3) fail(2, 'less than 3 GiB free memory; not starting (machine safety)');

const images = media.filter((f) => IMAGES.has(extname(f).toLowerCase())).map((f) => basename(f));
const sounds = media.filter((f) => SOUNDS.has(extname(f).toLowerCase())).map((f) => basename(f));
const prompt = [
  'You are reviewing captured media from a game. The files are in the current directory.',
  images.length ? `Images already attached, in this order: ${images.join(', ')}.` : '',
  sounds.length ? `Sound files: ${sounds.join(', ')}. Load EACH one with the audio() helper in your code tool (read the bytes, base64 them, pass a data: URL) so that you HEAR it. Judge by ear: do not analyse sound with programs (no speech-to-text, FFT, ffmpeg or waveform maths). If you cannot hear a file, write exactly NO AUDIO: <file name>.` : '',
  'Read only those files. Change nothing.',
  '',
  readFileSync(resolve(opts.prompt), 'utf8'),
].filter((line) => line !== null).join('\n');

const work = mkdtempSync(join(tmpdir(), 'sf-sense-'));
let code = 2;
try {
  for (const file of media) copyFileSync(file, join(work, basename(file)));
  const answerFile = join(work, '.answer.txt');
  const env = { ...process.env, CODEX_HOME: join(HOME, '.codex') };
  // The Store copy of PowerShell cannot start inside Codex's Windows sandbox ("Access is denied").
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  env[pathKey] = String(env[pathKey] || '').split(';').filter((p) => !/WindowsApps/i.test(p)).join(';');
  const args = ['exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only',
    '-c', 'approval_policy="never"', '-c', 'windows.sandbox="unelevated"', '--enable', 'file_backed_tool_audio',
    '--json', '-m', 'gpt-6.3-astra', '-c', `model_reasoning_effort="${opts.effort || 'high'}"`,
    ...images.map((name) => `--image=${name}`), '-o', answerFile, '-'];
  const commands = [];
  let usage = null, errors = '', buffer = '';
  const exit = await new Promise((done) => {
    const child = spawn(process.execPath, [CODEX, ...args], { cwd: work, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const timer = setTimeout(() => {
      try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill(); }
    }, Number(opts['timeout-min'] || 30) * 60_000);
    child.stdout.on('data', (chunk) => {
      // Events are read and dropped: a heard file comes back as megabytes of base64 in the log.
      buffer += chunk;
      const lines = buffer.split('\n'); buffer = lines.pop();
      for (const line of lines) {
        try {
          const event = JSON.parse(line);
          if (event.item?.type === 'command_execution' && event.type === 'item.completed') commands.push(String(event.item.command));
          if (event.type === 'turn.completed') usage = event.usage;
        } catch { /* not an event line */ }
      }
    });
    child.stderr.on('data', (chunk) => { errors = (errors + chunk).slice(-2000); });
    child.on('close', (status) => { clearTimeout(timer); done(status); });
    child.stdin.end(prompt);
  });
  const answer = existsSync(answerFile) ? readFileSync(answerFile, 'utf8').trim() : '';
  if (exit !== 0 || !answer) { console.error(`[astra-sense] codex exit ${exit}\n${errors}`); }
  else {
    console.log(answer);
    if (opts.out) { mkdirSync(dirname(resolve(opts.out)), { recursive: true }); writeFileSync(resolve(opts.out), `${answer}\n`); }
    code = 0;
    if (/NO AUDIO/.test(answer)) { code = 3; console.error('[astra-sense] it did not hear every file'); }
    const measured = commands.filter((c) => MEASURING.test(c));
    if (measured.length) { code = 4; console.error(`[astra-sense] it measured the sound with a program, so treat this as not heard:\n${measured.join('\n').slice(0, 800)}`); }
    if (usage) console.error(`[astra-sense] ${media.length} files, ${usage.input_tokens} in / ${usage.output_tokens} out`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(code);

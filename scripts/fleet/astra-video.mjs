#!/usr/bin/env node
// GPT-6.3 Astra watches a real video, sound included, through OpenAI's video_read tool.
//
//   node scripts/fleet/astra-video.mjs --prompt=<file or text> [--effort=high] [--out=<file>] <clip.mp4>
//
// THIS COSTS THE OWNER MONEY on every run (about a dollar a minute of footage). Use it to judge motion, timing and
// sound of real play; for stills, or sound alone, scripts/fleet/astra-sense.mjs is already paid for.
// Spending stops at ASTRA_VIDEO_BUDGET_USD (default 25) in total; each call is logged with its cost.
//
// The key is OPENAI_API_KEY, or else the OpenAI key OpenCode holds. It is read at the moment of use, sent only to
// api.openai.com, and never printed, written or passed on. The upload is deleted after the answer.
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SPEND_LOG = join(ROOT, '.devshots', 'fleet', 'astra-video-spend.log');
const API = 'https://api.openai.com/v1';
const PLATFORM_KEY = /sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{30,}/;

const fail = (code, message) => { console.error(`astra-video: ${message.replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-***')}`); process.exit(code); };
const opts = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)]; }));
const videos = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!opts.prompt || videos.length !== 1) fail(2, 'usage: --prompt=<file or text> [--effort=high] [--out=<file>] <clip.mp4>');
const video = videos[0];
if (!existsSync(video) || !/\.(mp4|webm|mov)$/i.test(video)) fail(2, `not a video file: ${video}`);
if (statSync(video).size > 512 * 1048576) fail(2, 'over the 512 MB upload limit');
const prompt = existsSync(String(opts.prompt)) ? readFileSync(String(opts.prompt), 'utf8') : String(opts.prompt);

const budget = Number(process.env.ASTRA_VIDEO_BUDGET_USD || 25);
const spent = existsSync(SPEND_LOG)
  ? readFileSync(SPEND_LOG, 'utf8').split('\n').reduce((sum, line) => sum + Number(/usd=([\d.]+)/.exec(line)?.[1] || 0), 0)
  : 0;
if (spent >= budget) fail(5, `spending cap reached ($${spent.toFixed(2)} of $${budget})`);

async function apiKey() {
  const fromEnv = process.env.OPENAI_API_KEY;
  if (fromEnv) return fromEnv;
  const db = join(homedir(), '.local', 'share', 'opencode', 'opencode.db');
  if (!existsSync(db)) fail(2, 'no OPENAI_API_KEY and no OpenCode sign-in store');
  const { DatabaseSync } = await import('node:sqlite');
  const store = new DatabaseSync(db, { readOnly: true });
  try {
    const rows = store.prepare("select value from credential where integration_id = 'openai' order by coalesce(active, 0) desc, time_updated desc").all();
    for (const row of rows) { const hit = PLATFORM_KEY.exec(String(row.value)); if (hit) return hit[0]; }
  } finally { store.close(); }
  return fail(2, 'OpenCode holds no OpenAI developer key (a ChatGPT sign-in is not one)');
}

const key = await apiKey();
const auth = { Authorization: `Bearer ${key}` };
const explain = async (res) => { const body = await res.text(); try { return JSON.parse(body).error?.message || body.slice(0, 300); } catch { return body.slice(0, 300); } };

// prices per million tokens (developers.openai.com, gpt-6.3-astra); long requests cost double on input, 1.5x on output
const costOf = (u) => {
  const long = u.input_tokens > 272000;
  const cached = u.input_tokens_details?.cached_tokens || 0;
  return ((u.input_tokens - cached) * (long ? 16 : 8) + cached * (long ? 0.8 : 0.4) + u.output_tokens * (long ? 60 : 40)) / 1e6;
};

async function main() {
  const form = new FormData();
  form.append('purpose', 'user_data');
  form.append('file', new Blob([readFileSync(video)], { type: /\.webm$/i.test(video) ? 'video/webm' : 'video/mp4' }), basename(video));
  const upload = await fetch(`${API}/files`, { method: 'POST', headers: auth, body: form });
  if (!upload.ok) throw new Error(`upload refused (${upload.status}): ${await explain(upload)}`);
  const fileId = (await upload.json()).id;
  try {
    const res = await fetch(`${API}/responses`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-6.3-astra', store: false, stream: true,
        reasoning: { effort: String(opts.effort || 'high') },
        max_output_tokens: Number(opts['max-output'] || 16000),
        tools: [{ type: 'video_read', execution: 'server' }],
        input: [{ role: 'user', content: [
          { type: 'input_video_reference', execution: 'server', file_id: fileId },
          { type: 'input_text', text: prompt },
        ] }],
      }),
    });
    if (!res.ok) throw new Error(`request refused (${res.status}): ${await explain(res)}`);
    let buffer = '', final = null, answer = '';
    const reads = [];
    for await (const chunk of res.body) {
      buffer += Buffer.from(chunk).toString('utf8');
      let cut;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, cut); buffer = buffer.slice(cut + 2);
        const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
        if (!data || data === '[DONE]') continue;
        let event; try { event = JSON.parse(data); } catch { continue; }
        if (event.type === 'response.output_text.delta') answer += event.delta;
        if (event.type === 'response.output_item.done' && /video/.test(event.item?.type || '')) reads.push(event.item.type);
        if (/^response\.(completed|incomplete|failed)$/.test(event.type)) final = event.response;
        if (event.type === 'error') throw new Error(event.message || JSON.stringify(event).slice(0, 300));
      }
    }
    if (!final) throw new Error('the stream ended before the answer was complete');
    const usage = final.usage || { input_tokens: 0, output_tokens: 0 };
    const usd = costOf(usage);
    mkdirSync(dirname(SPEND_LOG), { recursive: true });
    appendFileSync(SPEND_LOG, `${new Date().toISOString()} usd=${usd.toFixed(4)} in=${usage.input_tokens} out=${usage.output_tokens} status=${final.status} video=${basename(video)}\n`);
    if (final.status === 'failed') throw new Error(final.error?.message || 'the model reported a failure');
    console.log(answer || '(no answer text)');
    console.log(`\n[astra-video] ${final.status}; ${reads.length} video steps; ${usage.input_tokens} in, ${usage.output_tokens} out; about $${usd.toFixed(3)} this call, $${(spent + usd).toFixed(2)} of $${budget} so far`);
    if (opts.out) writeFileSync(String(opts.out), answer);
    if (final.status !== 'completed') process.exitCode = 3;
  } finally {
    const gone = await fetch(`${API}/files/${fileId}`, { method: 'DELETE', headers: auth }).catch(() => null);
    if (!gone?.ok) console.error(`astra-video: the upload ${fileId} could not be deleted; delete it on the OpenAI site`);
  }
}

main().catch((error) => fail(1, String(error.message || error)));

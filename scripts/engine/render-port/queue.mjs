// Find the next small batch in a committed tree. Deliberately lexical, never an acceptance gate.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: { ref, lane, page, file, job, list, start: begin } } = parseArgs({ options: {
  start: { type: 'boolean' }, job: { type: 'string' }, list: { type: 'boolean' },
  ref: { type: 'string', default: 'HEAD' }, lane: { type: 'string' }, file: { type: 'string' },
  page: { type: 'string', default: '1' },
} });
if (list || begin || job !== undefined) {
  const root = new URL('../../../plans/first-hour/render-port/', import.meta.url);
  const sections = file => readFileSync(new URL(file, root), 'utf8').split(/^## /m).slice(1);
  const work = sections('GOAL.md');
  const status = work.map((section, i) => {
    const header = /^F(\d{2}) \[([ x!~])\] /.exec(section);
    if (!header || Number(header[1]) !== i + 1 || (header[2] === '~' && !['04', '14'].includes(header[1]))) {
      throw Error('Keep F01-F16 in order with [ ], [x] or [!]. Only F04 and F14 permit [~].');
    }
    return header[2];
  });
  if (work.length !== 16) throw Error('Incomplete foundation plan. Expected F01-F16.');
  const references = ['CPU.md', 'WORK.md'].flatMap(sections);
  const cards = [...work, ...references];
  const blocked = work.filter((_, i) => status[i] === '!').map(c => c.split(' ')[0]);
  const card = begin ? work[status.indexOf(' ')]
    : cards.find(c => c.startsWith(job + ' '));
  if (list) console.log(cards.map(c => c.split(/\r?\n/)[0]).join('\n'));
  else if (begin && !card) {
    if (blocked.length) {
      console.error('Incomplete. Resolve blocked items:', blocked.join(' '));
      process.exitCode = 2;
    } else console.log('No open sections. Confirm F16 results on the tested runtime revision before claiming completion.');
  }
  else if (!card) { console.error('Unknown job. Use --list'); process.exitCode = 2; }
  else {
    if (begin) {
      const base = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'], { encoding: 'utf8' }).trim();
      console.log('Foundation starting revision', base, '| committed modules only');
      console.log('Follow GOAL.md through F16. Keep working after each section. No timing gate for structural work.');
      if (blocked.length) console.log('Revisit blocked items:', blocked.join(' '));
    }
    console.log(card.trim());
  }
  process.exit(process.exitCode || 0);
}
const lanes = ['device', 'post', 'world', 'models', 'effects', 'other'];
if ((lane && !lanes.includes(lane)) || !/^[1-9]\d*$/.test(page)) {
  throw Error('Choose --lane=' + lanes.join('|') + ' and --page=1 or higher');
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 4 << 20 });
const sha = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim();
const patterns = {
  shader: /\bnew\s+(?:\w+\.)?(?:Raw)?ShaderMaterial\s*\(/g,
  hook: /\.onBeforeCompile\s*=(?!=)/g,
  target: /\bnew\s+(?:\w+\.)?WebGL(?:Cube|Array|3D)?RenderTarget\s*\(/g,
  device: /\bnew\s+(?:\w+\.)?WebGLRenderer\s*\(|\.getContext\(\s*['"]webgl2?['"]|\.initTexture\s*\(|\.properties\.get\(|\.getContext\(\)\.(?:getExtension|draw|create|isContextLost)|\bgl\.(?:draw|uniform|bind|tex|buffer|create|delete|getExtension|fenceSync|readPixels|enable|disable|flush)\w*\s*\(/g,
};
function owner(path) {
  if (!path.startsWith('src/render/')) return 'other';
  if (/\/(post\/|bloom|postPresentation|distortion|colorGrade)/i.test(path)) return 'post';
  if (/\/(renderer|residencyManager|pipelineReadiness|precompile|gpu\w*|assetLoader|textureBank|context\w*|shader\w*)\.js$/i.test(path)
      && !path.includes('/vfx/')) return 'device';
  if (/\/(vfx|combat|thruster|weapons|forceLanguage)\/|particle|trail|beam|laser|explosion|spark|snare|flame|wake|jet|shock|vfx/i.test(path)) return 'effects';
  if (/\/(ships|materials|characters|energy|instanceLayer)\/|hull|material|ship|partsLibrary|actor|model|machinery|station|carrier/i.test(path)) return 'models';
  return 'world';
}
const hints = 'ShaderMaterial|onBeforeCompile|WebGL|webgl|initTexture|properties[.]get|getContext|gl[.]';
let lines;
try {
  lines = git('grep', '--full-name', '--no-color', '-nIE', '-e', hints, sha, '--', 'src/*.js', 'src/*.mjs');
} catch (error) {
  if (error.status !== 1) throw error;
  lines = '';
}
const byPath = new Map();
for (const line of lines.split('\n')) {
  const hit = line.match(/^[a-f0-9]+:([^:]+):(\d+):(.*)$/);
  if (!hit || /^\s*(?:\/\/|\/\*|\*)/.test(hit[3])) continue;
  const [, path, n, source] = hit;
  for (const [kind, pattern] of Object.entries(patterns)) {
    const count = source.match(pattern)?.length;
    if (!count) continue;
    if (!byPath.has(path)) byPath.set(path, { path, lane: owner(path), sites: [] });
    byPath.get(path).sites.push({ kind, n, count });
  }
}
const rows = [...byPath.values()];
const groups = new Map(lanes.map(name => [name, rows.filter(row => row.lane === name)]));
const selected = file ? rows.filter(row => row.path === file) : lane ? groups.get(lane) : rows;
const start = (Number(page) - 1) * 6;
if (file && !selected.length) throw Error('No matching sites in ' + file + ' at ' + sha.slice(0, 10));
console.log(sha.slice(0, 10), 'candidate files', rows.length,
  [...groups].map(([name, list]) => name + '=' + list.length).join(' '));
if (file) {
  for (const { kind, n, count } of selected[0].sites.slice(start, start + 6)) console.log(file + ':' + n, kind, count);
} else {
  for (const row of selected.slice(start, start + 6)) {
    const sum = {};
    for (const { kind, count } of row.sites) sum[kind] = (sum[kind] || 0) + count;
    console.log(row.lane, row.path + ':' + row.sites[0].n, Object.entries(sum).map(([k,v]) => k + '=' + v).join(' '));
  }
}
const length = file ? selected[0].sites.length : selected.length;
console.log('Page', page, 'of', Math.ceil(length / 6), '| --lane=NAME or --file=src/... --page=N | lexical hints only');

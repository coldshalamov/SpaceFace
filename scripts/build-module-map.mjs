#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const OUT = join(ROOT, 'docs', 'MODULE_MAP.md');
const SOURCE_EXT = new Set(['.js', '.mjs', '.cjs']);

// Folders without their own agent note still have one principal implementation file. This table
// chooses that file only; the purpose sentence is still read out of the file itself.
const PRINCIPAL_FILE = new Map(Object.entries({
  features: 'proExperiencesBrowser.js',
  gallery: 'orbital/live.js',
  law: 'authorityResponse.js',
  matter: 'aggregateCapture.js',
  physicalCargo: 'breakaway/captureKernel.js',
  response: 'mercyService/runtime.js',
  shipjack: 'componentProvenance.js',
  sports: 'kineticLeague/live.js',
}));

function posix(path) {
  return path.split(sep).join('/');
}

function extname(file) {
  const index = file.lastIndexOf('.');
  return index < 0 ? '' : file.slice(index);
}

function read(path) {
  return readFileSync(path, 'utf8');
}

function immediateSourceFolders() {
  return readdirSync(SRC, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

function collectSourceFiles(dir, maxDepth = 3, depth = 0) {
  if (depth > maxDepth || !existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'test' || entry.name === 'tests' || entry.name === 'scripts') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectSourceFiles(path, maxDepth, depth + 1));
    else if (entry.isFile() && SOURCE_EXT.has(extname(entry.name)) && !/\.test\.m?js$/.test(entry.name)) {
      files.push({ path, depth });
    }
  }
  return files;
}

function stripHtmlComments(lines) {
  const out = [];
  let inside = false;
  for (const line of lines) {
    let text = line;
    let kept = '';
    for (;;) {
      if (!inside) {
        const start = text.indexOf('<!--');
        if (start < 0) { kept += text; break; }
        kept += text.slice(0, start);
        text = text.slice(start + 4);
        inside = true;
      } else {
        const end = text.indexOf('-->');
        if (end < 0) { text = ''; break; }
        text = text.slice(end + 3);
        inside = false;
      }
    }
    out.push(kept);
  }
  return out;
}

function firstParagraph(markdown) {
  const lines = stripHtmlComments(markdown.split(/\r?\n/));
  let start = -1;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!line || line.startsWith('#')) continue;
    start = index;
    break;
  }
  if (start < 0) return '';
  const parts = [];
  for (let index = start; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!line) break;
    if (line.startsWith('#')) break;
    parts.push(line.replace(/^[-*]\s+/, ''));
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function splitSentences(text) {
  const ends = [];
  let tick = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '`') tick = !tick;
    if (tick || !'!.?'.includes(char)) continue;
    const next = text[index + 1];
    const after = text[index + 2];
    if (/\s/.test(next || '') && after && /[A-Z0-9`'\[]/.test(after)) ends.push(index + 1);
  }
  return ends;
}

function oneLinePurpose(paragraph) {
  let text = String(paragraph || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  const ends = splitSentences(text);
  if (ends.length >= 2 && ends[1] <= 220) text = text.slice(0, ends[1]).trim();
  else if (ends.length >= 1) text = text.slice(0, ends[0]).trim();
  if (text.length > 240) {
    const cut = Math.max(text.lastIndexOf('; ', 220), text.lastIndexOf(', ', 220));
    text = text.slice(0, cut > 100 ? cut : 220).trim().replace(/[,:;]$/, '') + '.';
  }
  return text;
}

function commentPurpose(file) {
  const lines = read(file).split(/\r?\n/).slice(0, 50);
  const comments = [];
  let started = false;
  for (const line of lines) {
    const trimmed = line.trim();
    const match = /^\/\/\s?(.*)$/.exec(trimmed);
    if (match) {
      const comment = match[1].trim();
      if (!/^eslint|^@ts-|^ie11|^\//.test(comment)) {
        comments.push(comment);
        started = true;
        continue;
      }
    }
    if (started && !trimmed) break;
    if (started && !trimmed.startsWith('import ')) break;
  }
  const joined = comments.join(' ').replace(/\s+/g, ' ').trim();
  if (joined) return oneLinePurpose(joined);
  const text = read(file);
  const exported = /export\s+(?:async\s+)?(?:function|class|const)\s+([A-Za-z0-9_$]+)/.exec(text);
  if (exported) return `Exports ${exported[1]}.`;
  return 'Source module; read the nearest agent note before editing.';
}

function candidateScore(file, folderName) {
  const name = basename(file.path);
  const lower = name.toLowerCase();
  let score = 40 - file.depth * 10;
  if (lower === 'index.js') score += 80;
  if (lower === `${folderName.toLowerCase()}.js`) score += 90;
  if (['system.js', 'runtime.js', 'live.js', 'renderer.js', 'uiroot.js', 'gamestate.js', 'audiosystem.js', 'savesystem.js', 'authoritativesystemmanifest.js'].includes(lower)) score += 65;
  if (lower.includes(folderName.toLowerCase())) score += 35;
  const head = read(file.path).slice(0, 1800);
  if (/^\s*\/\//m.test(head)) score += 35;
  return score;
}

function bestCandidate(folderPath, folderName) {
  const files = collectSourceFiles(folderPath);
  if (!files.length) return null;
  return files
    .map((file) => ({ ...file, score: candidateScore(file, folderName) }))
    .sort((a, b) => b.score - a.score || posix(relative(ROOT, a.path)).localeCompare(posix(relative(ROOT, b.path))))[0];
}

function normalizeToken(token) {
  return String(token || '')
    .trim()
    .replace(/[),.;:]+$/, '')
    .replace(/^\.\//, '');
}

function resolveSourceToken(token, folderPath) {
  token = normalizeToken(token);
  if (!/\.(?:c|m)?js$/.test(token)) return null;
  const direct = [];
  if (token.startsWith('src/')) direct.push(join(ROOT, token));
  else if (token.includes('/')) direct.push(join(ROOT, 'src', token), join(folderPath, token));
  else direct.push(join(folderPath, token), join(ROOT, 'src', 'systems', token), join(ROOT, 'src', 'core', token));
  for (const path of direct) if (existsSync(path) && statSync(path).isFile()) return posix(relative(ROOT, path));
  const wanted = basename(token);
  const found = collectSourceFiles(folderPath, 5).find((file) => basename(file.path) === wanted);
  return found ? posix(relative(ROOT, found.path)) : null;
}

function ownerFromAgents(markdown, folderPath) {
  const tokens = [];
  for (const match of markdown.matchAll(/`([^`]+)`/g)) tokens.push(match[1]);
  for (const token of tokens) {
    const resolved = resolveSourceToken(token, folderPath);
    if (resolved) return resolved;
  }
  return null;
}

function rowForFolder(name) {
  const folderRel = `src/${name}/`;
  const folderPath = join(SRC, name);
  const agentsRel = `src/${name}/AGENTS.md`;
  const agentsPath = join(ROOT, agentsRel);
  const principal = PRINCIPAL_FILE.get(name);
  const principalPath = principal ? join(folderPath, principal) : null;
  const candidate = principalPath && existsSync(principalPath)
    ? { path: principalPath, depth: principal.split('/').length - 1 }
    : bestCandidate(folderPath, name);
  let owner = null;
  let purpose = '';
  let source = '';
  if (existsSync(agentsPath)) {
    const markdown = read(agentsPath);
    const paragraph = firstParagraph(markdown);
    owner = ownerFromAgents(paragraph, folderPath);
    purpose = oneLinePurpose(paragraph);
    source = agentsRel;
  }
  if (!purpose && candidate) {
    purpose = commentPurpose(candidate.path);
    source = posix(relative(ROOT, candidate.path));
  }
  if (!owner && candidate) owner = posix(relative(ROOT, candidate.path));
  if (!owner) owner = folderRel;
  if (!purpose) purpose = 'Source folder; read the nearest agent note before editing.';
  if (!source) source = existsSync(agentsPath) ? agentsRel : folderRel;
  return { folder: folderRel, owner, purpose, source };
}

function cell(text) {
  return String(text).replace(/\|/g, '\\|');
}

export function buildModuleMap() {
  const rows = immediateSourceFolders().map(rowForFolder);
  const lines = [];
  lines.push('# SpaceFace Module Map');
  lines.push('');
  lines.push('> **Generated file.** Regenerate with `node scripts/build-module-map.mjs` or `npm run build:indexes`.');
  lines.push('> Fail stale output with `node scripts/build-module-map.mjs --check`. Do not hand-edit.');
  lines.push('>');
  lines.push('> Scope: every immediate `src/` folder. The owner/entry module is the registered writer or');
  lines.push('> clearest entry point the scanner can derive from the folder note or source comment. Treat it');
  lines.push('> as the first file to read, not as permission to bypass the root single-writer contract.');
  lines.push('');
  lines.push("## Trace a frame");
  lines.push("");
  lines.push("- [Schedule](../src/sim/schedule.js) declares order, lane, clock and mode. Edit the declaration, then run `node scripts/generate-system-bindings.mjs` for a changed binding. The [registry](SYSTEM_REGISTRY.md) lists owners.");
  lines.push("- For a missed shot, trace `inp.fire` and `fireGroup` in [input](../src/systems/input.js), then `state.input.fire` and `combat:fire` in [weapons](../src/systems/weapons.js). If the shot fired, follow the [event subscribers](EVENT_ROUTING.md) for missing feedback.");
  lines.push("- For slow frames, separate [simulation steps](../scripts/bench-sim-fight.mjs) from [rendering a fixed scene](../scripts/engine/world-stills.mjs). Run either through `node scripts/fleet/game-lock.mjs run -- node <script> ...`. Use the same scene and settings for both revisions.");
  lines.push("- For slow loading, start with [scene selection](../src/render/openingScenePlan.js), [publication and retries](../src/render/openingPlanCapture.js), then [GPU preparation](../src/render/flightCook.js).");
  lines.push("");
  lines.push('## Source folders');
  lines.push('');
  lines.push('| Folder | Owner / entry module | One-line purpose | Derivation source |');
  lines.push('|---|---|---|---|');
  for (const row of rows) {
    lines.push(`| \`${row.folder}\` | \`${row.owner}\` | ${cell(row.purpose)} | \`${row.source}\` |`);
  }
  lines.push('');
  lines.push('## Read next');
  lines.push('');
  lines.push('- `src/AGENTS.md` explains the layer boundaries and which folders are libraries rather than');
  lines.push('  registered ticks. The nearest nested `AGENTS.md` is the detailed owner note for the folder.');
  lines.push('- `docs/SYSTEM_REGISTRY.md` is the generated registry-order index; `docs/EVENT_ROUTING.md` is');
  lines.push('  the generated event index. Regenerate those two with `npm run build:indexes`.');
  lines.push('- `ARCHITECTURE.md` owns cross-module contracts; `docs/COMMON_BUGS.md` owns recurring traps.');
  lines.push('- Verify the working-tree diff before treating any ownership note as current.');
  lines.push('');
  return lines.join('\n');
}

function firstDifference(a, b) {
  const left = a.split('\n');
  const right = b.split('\n');
  const count = Math.max(left.length, right.length);
  for (let index = 0; index < count; index++) {
    if (left[index] !== right[index]) return { line: index + 1, expected: right[index], actual: left[index] };
  }
  return null;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const generated = buildModuleMap();
  if (process.argv.includes('--print')) {
    process.stdout.write(generated);
  } else if (process.argv.includes('--check')) {
    const actual = existsSync(OUT) ? read(OUT).replace(/\r\n/g, '\n') : '';
    if (actual !== generated) {
      const diff = firstDifference(actual, generated);
      console.error('[module-map] docs/MODULE_MAP.md is stale.');
      if (diff) {
        console.error(`[module-map] first difference at line ${diff.line}:`);
        console.error(`  actual:    ${diff.actual ?? '(missing)'}`);
        console.error(`  generated: ${diff.expected ?? '(missing)'}`);
      }
      console.error('[module-map] regenerate with: node scripts/build-module-map.mjs');
      process.exit(1);
    }
    console.log('[module-map] docs/MODULE_MAP.md is fresh');
  } else {
    writeFileSync(OUT, generated, 'utf8');
    console.log('[module-map] wrote docs/MODULE_MAP.md');
  }
}

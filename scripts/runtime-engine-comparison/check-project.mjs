// Non-Godot structural checks for the generated comparison project. This does not replace
// the lead's actual Godot import/export/run; it catches broken tape/config/staging references.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateTape, summarizeTape } from './tape-schema.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const project = resolve(ROOT, process.argv[2] || '.devshots/runtime-engine-comparison/project');
const errors = [];
const warnings = [];
function fail(message) { errors.push(message); }
function warn(message) { warnings.push(message); }
function read(rel) {
  const file = join(project, rel);
  if (!existsSync(file)) {
    fail(`missing ${rel}`);
    return '';
  }
  return readFileSync(file, 'utf8');
}

const projectGodot = read('project.godot');
if (!projectGodot.includes('renderer/rendering_method="gl_compatibility"')) fail('project.godot does not force Compatibility rendering');
if (!projectGodot.includes('window/size/viewport_width=1920')) fail('project.godot viewport width is not 1920');
if (!projectGodot.includes('window/size/viewport_height=1080')) fail('project.godot viewport height is not 1080');
if (!projectGodot.includes('run/main_scene="res://scenes/main.tscn"')) fail('project.godot main scene mismatch');
const preset = read('export_presets.cfg');
if (!preset.includes('platform="Web"')) fail('Web export preset missing');
if (!preset.includes('variant/thread_support=false')) fail('Web export is not single-threaded');
if (!preset.includes('progressive_web_app/ensure_cross_origin_isolation_headers=false')) warn('export preset still requires isolation headers');

const scene = read('scenes/main.tscn');
if (!scene.includes('res://scripts/main.gd')) fail('main scene does not attach scripts/main.gd');
const gd = read('scripts/main.gd');
for (const needle of [
  'func _ready() -> void:', 'func _load_tape() -> void:', 'func _apply_frame(index: int) -> void:',
  'func _apply_draw_rows(rows: Array) -> void:', 'func _apply_attachments(rows: Array) -> void:',
  'func _connect_live() -> void:', 'func _write_report(exiting: bool) -> void:',
  'spaceface.engineComparison.v1', 'WebSocketPeer', 'JavaScriptBridge.eval',
]) {
  if (!gd.includes(needle)) fail(`main.gd missing ${needle}`);
}
const balance = { '(': 0, ')': 0, '[': 0, ']': 0, '{': 0, '}': 0 };
for (const ch of gd) if (ch in balance) balance[ch]++;
for (const [a, b] of [['(', ')'], ['[', ']'], ['{', '}']]) if (balance[a] !== balance[b]) fail(`main.gd unbalanced ${a}${b}: ${balance[a]}/${balance[b]}`);
if (/func\s+(\w+).*\n[\s\S]*func\s+\1/.test(gd)) {
  // weak duplicate check, refined below
  const names = [...gd.matchAll(/^func\s+(\w+)\s*\(/gm)].map((m) => m[1]);
  const dup = names.filter((name, i) => names.indexOf(name) !== i);
  if (dup.length) fail(`main.gd duplicate functions ${[...new Set(dup)].join(',')}`);
}

const tapePath = join(project, 'tape/foundry-round6-seed73311.tape.json');
if (!existsSync(tapePath)) fail('staged tape missing');
else {
  const tape = JSON.parse(readFileSync(tapePath, 'utf8'));
  const validation = validateTape(tape);
  errors.push(...validation.errors.map((row) => `tape ${row}`));
  warnings.push(...validation.warnings.map((row) => `tape ${row}`));
  for (const [visualKey, entry] of Object.entries(tape.assets || {})) {
    if (entry.kind !== 'glb') continue;
    const rel = String(entry.stagedPath || '').replace(/^res:\/\//, '');
    if (!rel || !existsSync(join(project, rel))) fail(`staged GLB missing for ${visualKey}: ${rel}`);
  }
  var summary = summarizeTape(tape);
}
console.log(JSON.stringify({ ok: errors.length === 0, project, errors, warnings, tapeSummary: typeof summary === 'undefined' ? null : summary }, null, 2));
if (errors.length) process.exitCode = 2;

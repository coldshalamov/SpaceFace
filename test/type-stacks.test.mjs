// Every type stack names the bundled symbol face before it reaches an OS font, and every face
// token follows the Readable font setting.
//
// The bundled text faces carry no arrows, comparison signs or shape marks. A stack that goes
// straight from them to system-ui, Segoe UI or a generic draws every →, ≤ and ▲ in whichever
// system font the player's OS picks: hairline glyphs beside the game's own type, different on
// Windows, macOS and a Steam Deck. "SpaceFace Symbols" (styles/fonts.css, built by
// styles/fonts/vendor-symbol-faces.py) is named ahead of the OS fonts instead.
//
// The Readable font setting (html.sf-dyslexia) swaps the type for a legible face. It only reaches
// a token it remaps, so a face token declared with a stack of its own needs a remap, or that part
// of the game keeps its usual face with the setting on.
//
// This scans the sources the browser loads and detects a stack by what it holds, not by what the
// token is called: --mf-ui and --mono are face tokens too. A new stack fails here until it names
// the symbol face, a new face token fails until the setting remaps it, and a new mark fails until
// a bundled face carries it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const FONTS_CSS = readFileSync(`${ROOT}styles/fonts.css`, 'utf8');
const SYMBOLS = /["']SpaceFace Symbols["']/;
const SYSTEM = /"?(?:system-ui|-apple-system|sans-serif|serif|monospace|ui-monospace|Segoe UI|Arial|Verdana|SFMono-Regular|Menlo|Consolas)"?/g;
// A family list (a quoted name alone, or followed by more), a generic family or an OS font.
const FACE = /["'][A-Z][\w ]+["']\s*(?:,|$)|\b(?:system-ui|-apple-system|sans-serif|serif|monospace|ui-monospace|Segoe UI|Arial|Verdana|Helvetica|Tahoma|Consolas|Menlo)\b/;
// The setting leaves the monospace numerics alone: alignment matters more than tracking there.
const MONO = /ui-monospace|monospace|Spline Sans Mono|\b(?:Consolas|Menlo)\b/;
// A value runs to ; { } or a newline. A double quote is part of it unless it closes a JS string
// (it is followed by ; ) } or +), which is where a stack written inside quotes ends. Reading no
// further than the first quote hid every stack that starts with one, the Deckplate faces included.
const VALUE = String.raw`(?:[^;{}"\x60\n]|"(?![;)}+]))+`;

function sources() {
  // What the browser loads: stylesheets, UI modules, the localization stacks, the entry page and
  // the kit's two sheets (tokens.css is loaded at boot and by every station screen), plus the
  // generator tokens.css is built from.
  const out = execFileSync('git', ['ls-files', '--', 'styles', 'src/ui', 'src/localization/fonts.js', 'index.html',
    'assets/ui/kit/kit/fh.css', 'assets/ui/kit/tokens/tokens.css', 'assets/ui/kit/tools/build_tokens_css.py'],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }).split('\n');
  return out.filter((f) => /\.(css|js|mjs|html|py)$/.test(f) && f !== 'styles/fonts.css' && !f.endsWith('readiness.generated.js'));
}

// Each source is read and stripped once for the whole file: five guards share the same text.
const strippedCache = new Map();
function stripped(file) {
  if (!strippedCache.has(file)) {
    const blank = (s) => s.replace(/[^\n]/g, ' ');
    strippedCache.set(file, readFileSync(`${ROOT}/${file}`, 'utf8')
      .replace(/\/\*[\s\S]*?\*\/|^[ \t]*\/\/.*$/gm, blank)
      // A @font-face names the family it defines: a definition, not a stack.
      .replace(/@font-face\s*\{[^}]*\}/g, blank));
  }
  return strippedCache.get(file);
}

let declaredCache = null;
/** Each custom property some source declares, with the first value it is given. */
function declaredTokens() {
  if (declaredCache) return declaredCache;
  const files = execFileSync('git', ['ls-files', '--', 'src', 'styles', 'assets/ui'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }).split('\n').filter((f) => /\.(?:js|mjs|css|html)$/.test(f));
  // Up to ; or a newline, braces included, so a value built in code (${stack.body}) is seen whole.
  const declaration = /(--[\w-]+)\s*:\s*([^;\n\x60]+)/g;
  const values = new Map();
  for (const file of files) {
    for (const [, name, value] of readFileSync(`${ROOT}/${file}`, 'utf8').matchAll(declaration)) {
      if (!values.has(name)) values.set(name, value.trim());
    }
  }
  declaredCache = values;
  return values;
}

const ENDS_IN_A_GENERIC = /\b(?:system-ui|-apple-system|sans-serif|serif|monospace|ui-monospace)\s*$/;

/** Whether a stack is the family part of a stylesheet `font:` shorthand, a DOM rule and not a canvas string. */
function inCssShorthand(clean, index) {
  return /(?:^|[\s;{}])font\s*:\s*[^;{}]*$/.test(clean.slice(Math.max(0, index - 160), index));
}

/**
 * A value with its var() calls resolved to what renders. A call on a declared token renders that
 * token's own value, and nothing after it can render once that ends in a generic family. A call on
 * a token nothing declares renders its fallback, and without a fallback it invalidates the whole
 * declaration: --dp-face-body was asked for by a dozen sheets and declared by none, so each fell
 * back to its own stack and two inherited their parent's.
 */
function resolveVars(value, declared, problems, seen = new Set()) {
  let out = '';
  for (let at = value.indexOf('var('); at >= 0; at = value.indexOf('var(')) {
    out += value.slice(0, at);
    let depth = 0, end = at + 3;
    for (; end < value.length; end += 1) {
      if (value[end] === '(') depth += 1;
      else if (value[end] === ')' && (depth -= 1) === 0) break;
    }
    const [, name, fallback] = value.slice(at + 4, end).match(/^\s*(--[\w-]+)\s*(?:,([\s\S]*))?$/) || [];
    value = value.slice(end + 1);
    if (!name) continue;
    if (!declared.has(name)) {
      if (fallback === undefined) problems.push(`var(${name})`);
      else out += ` ${resolveVars(fallback, declared, problems, seen)} `;
      continue;
    }
    const own = declared.get(name);
    // A value built in code cannot be read here: take the token's stack as complete.
    if (own.includes('${') || seen.has(name)) return out;
    seen.add(name);
    out += ` ${resolveVars(own, declared, problems, seen)} `;
    if (ENDS_IN_A_GENERIC.test(out.trim())) return out;
  }
  return out + value;
}

/** Font stacks in comment-stripped text: token definitions, font-family declarations, font and canvas strings. */
function stacksIn(clean, declared) {
  const found = [];
  const token = new RegExp(`(?:--[\\w-]+)\\s*:\\s*(${VALUE})`, 'g');
  const family = new RegExp(`\\bfont(?:-family|Family)\\s*:\\s*((?!\\$\\{)${VALUE})`, 'g');
  // Shorthand (`600 12px/1.2 "Archivo", sans-serif`) and a canvas or element font (`ctx.font = "..."`).
  // The size ends in a digit and px (or "px)" inside clamp()), so the match starts at that digit:
  // there is no word boundary between "12" and "px", and a pattern that asked for one never
  // matched a shorthand at all.
  const shorthand = /\dpx\)?(?:\/[\d.]+)?\s+([^;\n]+)/g;
  const assigned = /\bfont(?:Family)?\s*=\s*([^;\n]+)/g;
  for (const rx of [token, family, shorthand, assigned]) {
    for (const m of clean.matchAll(rx)) {
      const raw = m[1].trim();
      const problems = [];
      const value = resolveVars(raw, declared, problems).trim();
      const isAStack = FACE.test(value) || FACE.test(raw);
      if (isAStack) found.push({ value, index: m.index });
      // A stylesheet rule that names a face outright reads no token, so no setting that remaps the
      // tokens can reach it. (Canvas strings are set from code and are not caught here.)
      if ((rx === family || rx === shorthand) && !raw.startsWith('var(') && FACE.test(raw) && inCssShorthand(clean, m.index)) {
        found.push({ value: raw, index: m.index, literal: true });
      }
      // A var() that names nothing invalidates the declaration it sits in. Where that is a font it
      // matters; a row height that counts pause actions is not a stack.
      const inAFont = rx === family || rx === assigned || inCssShorthand(clean, m.index);
      if (inAFont || isAStack) {
        for (const problem of problems) found.push({ value: `${problem}  names a token nothing declares, so the declaration is invalid`, index: m.index, invalid: true });
      }
    }
  }
  return found;
}

function reachesOsFontWithoutSymbols(value) {
  if (!SYSTEM.test(value)) return false;
  SYSTEM.lastIndex = 0;
  const first = SYSTEM.exec(value);
  SYSTEM.lastIndex = 0;
  return first && !SYMBOLS.test(value.slice(0, first.index));
}

test('every type stack names SpaceFace Symbols before an OS or generic font, and names only declared tokens', () => {
  const declared = declaredTokens();
  const offenders = [];
  for (const file of sources()) {
    const clean = stripped(file);
    for (const { value, index, invalid } of stacksIn(clean, declared)) {
      if (invalid || reachesOsFontWithoutSymbols(value)) offenders.push(`${file}:${clean.slice(0, index).split('\n').length}  ${value}`);
    }
  }
  assert.deepEqual(offenders, [], 'type stacks that reach an OS font before the bundled symbol face, or that ask for a token nothing declares');
});

test('the SpaceFace Symbols files are one composite face', () => {
  // Faces join into one composite face only when their descriptors match. With a part declared at
  // 400 alone, a 400-weight arrow was matched to that face, found missing, and fell through to a
  // system font without ever reaching the variable part that draws it.
  // Each part with marks a screen would lose if the part broke.
  const PARTS = {
    'spaceface-symbols-var.woff2': '→←▲▼◆●✓⚠≤≥−Ⓐ◯',   // Inter 4.1, with the weight axis
    'spaceface-symbols-extra.woff2': '⛔✕▾⬢⚡⛏◈',      // Noto Sans Symbols 2
    'spaceface-symbols-stations.woff2': '⚙⚒',          // Noto Sans Symbols
    'spaceface-symbols-math.woff2': '≋░▒▓⟫',           // Noto Sans Math
  };
  const css = readFileSync(`${ROOT}/styles/fonts.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]).filter((b) => /font-family\s*:\s*["']SpaceFace Symbols["']/.test(b));
  const descriptor = (block, name) => (block.match(new RegExp(`${name}\\s*:\\s*([^;]+);`)) || [])[1]?.replace(/\s+/g, ' ').trim();
  const codepoints = (block) => {
    const out = new Set();
    for (const [, a, b] of (descriptor(block, 'unicode-range') || '').matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/g)) {
      for (let cp = parseInt(a, 16); cp <= parseInt(b || a, 16); cp += 1) out.add(cp);
    }
    return out;
  };
  const files = blocks.map((b) => (b.match(/spaceface-symbols-[\w-]+\.woff2/) || [])[0]);
  assert.deepEqual(files.slice().sort(), Object.keys(PARTS).sort(), 'every part is declared, and nothing else');
  const ranges = blocks.map(codepoints);
  blocks.forEach((block, i) => {
    assert.deepEqual(descriptor(block, 'font-style'), 'normal', `${files[i]} is upright`);
    assert.deepEqual(descriptor(block, 'font-weight'), '100 900', `${files[i]} answers every weight, like the variable part`);
    for (const mark of PARTS[files[i]]) assert.ok(ranges[i].has(mark.codePointAt(0)), `${files[i]} declares ${mark}`);
    for (const other of ranges.slice(0, i)) {
      assert.deepEqual([...ranges[i]].filter((cp) => other.has(cp)), [], `${files[i]} draws no mark an earlier part draws`);
    }
  });
});

/** Sources that can put a mark on screen. Catalogs are left out: their English is the sources'. */
function markSources() {
  return execFileSync('git', ['ls-files', '--', 'src', 'styles', 'assets/ui', 'index.html'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }).split('\n')
    .filter((f) => /\.(?:js|mjs|css|html|json|svg)$/.test(f) && !f.startsWith('src/localization/catalogs/'));
}

/** Comments blanked without moving a character to another line. */
function blankComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(?<![:'"`\\])\/\/[^\n]*/g, (s) => s.replace(/[^\n]/g, ' '));
}

test('every symbol mark the UI can show is carried by a bundled face, and every source decodes', () => {
  // What the shipped files carry is what fonts.css declares: the Latin text subsets and the four
  // symbol parts. A mark outside those ranges is drawn by whichever system font the OS picks.
  const carried = new Set();
  for (const [, list] of FONTS_CSS.matchAll(/unicode-range:\s*([^;]+);/g)) {
    for (const [, a, b] of list.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/g)) {
      for (let cp = parseInt(a, 16); cp <= parseInt(b || a, 16); cp += 1) carried.add(cp);
    }
  }
  // Characters that are not a mark a player sees, each with its reason.
  const NOT_ON_SCREEN = new Map([
    ['⟦', 'opens a layout-measurement sentinel (src/localization); nothing displays it'],
    ['⟧', 'closes the layout-measurement sentinel'],
    ['➿', 'the far end of the emoji range in the speech lint (src/characters/rubricRules.js)'],
    ['。', 'is stripped by a regex that trims a trailing full stop (src/ui/station/screens/contracts.js)'],
  ]);
  const offenders = new Map();
  for (const file of markSources()) {
    const text = blankComments(readFileSync(`${ROOT}/${file}`, 'utf8'));
    let line = 1, upTo = 0;
    for (const m of text.matchAll(/[^\x00-\x7F]/gu)) {
      line += (text.slice(upTo, m.index).match(/\n/g) || []).length;
      upTo = m.index;
      const mark = m[0], cp = mark.codePointAt(0);
      // Letters, digits, combining marks, separators and controls are not marks.
      if (/\p{L}|\p{N}|\p{M}|\p{Z}|\p{C}/u.test(mark) || carried.has(cp) || NOT_ON_SCREEN.has(mark)) continue;
      if (!offenders.has(mark)) {
        offenders.set(mark, `${file}:${line}  U+${cp.toString(16).toUpperCase()} ${mark}`);
      }
    }
  }
  assert.deepEqual([...offenders.values()], [],
    'marks no bundled face carries (add to WANTED in styles/fonts/vendor-symbol-faces.py and run --fetch); U+FFFD means a byte that is not UTF-8');
});

test('the Readable font setting remaps every face token that carries a stack of its own', () => {
  // Styles no player loads (command-deck-refit.css is "not linked from index.html"): their stacks
  // still name the symbol face because tests read them, but the setting has nothing to remap.
  const NOT_LOADED = ['--sf-refit-body', '--sf-refit-display'];
  assert.ok(!readFileSync(`${ROOT}/index.html`, 'utf8').includes('command-deck-refit.css'), 'the refit sheet stays off the default route');
  const tokens = declaredTokens();
  const declared = new Map(); // token -> where its own stack is declared
  const remapped = new Set();
  const outright = []; // stylesheet rules that write a face instead of reading a token
  for (const file of sources()) {
    const clean = stripped(file);
    for (const { value, index, literal } of stacksIn(clean, tokens)) {
      if (!literal) continue;
      // The settings screen's miniature shows the Readable face before the setting is on, so it
      // names that face on purpose.
      const selector = clean.slice(clean.lastIndexOf('}', index) + 1, clean.lastIndexOf('{', index));
      if (!/readable/i.test(selector)) outright.push(`${file}:${clean.slice(0, index).split('\n').length}  ${value}`);
    }
    for (const m of clean.matchAll(new RegExp(`(--[\\w-]+)\\s*:\\s*(${VALUE})`, 'g'))) {
      const [, name, value] = m;
      // A stack of its own: a family ahead of any var(). `--mf-face:var(--dp-face-label, …)`
      // follows the Deckplate, so remapping Deckplate carries it.
      if (FACE.test(value.split(/var\(/)[0]) && !MONO.test(value)) {
        if (!declared.has(name)) declared.set(name, `${file}:${clean.slice(0, m.index).split('\n').length}`);
      }
    }
    // Rule by rule: a rule that mentions the setting remaps the tokens it declares. Its selector is
    // whatever precedes its block since the last block ended.
    let last = 0;
    for (const rule of clean.matchAll(/\{([^{}]*)\}/g)) {
      const mentions = /\bsf-dyslexia\b/.test(clean.slice(last, rule.index));
      last = rule.index + rule[0].length;
      if (!mentions) continue;
      for (const t of rule[1].matchAll(/--[\w-]+\s*:/g)) remapped.add(t[0].replace(/\s*:/, ''));
    }
  }
  const offenders = [...declared].filter(([name]) => !remapped.has(name) && !NOT_LOADED.includes(name))
    .map(([name, where]) => `${where}  ${name}`);
  assert.deepEqual(offenders, [], 'face tokens the Readable font setting does not remap (add them to the html.sf-dyslexia list in styles/accessibility.css)');
  assert.deepEqual(outright, [], 'stylesheet rules that name a face outright (read the Deckplate face token instead)');
});

test('canvas text reads the same face tokens as the DOM text', async () => {
  // Canvas 2D cannot read a custom property, so src/ui/canvasFonts.js resolves the root tokens
  // once and canvas labels are set from it. A role that reads a token nothing declares would fall
  // back on every screen, and the fallbacks are the one place a face is named outright.
  const { canvasFonts, canvasFamily, canvasFont } = await import('../src/ui/canvasFonts.js');
  const source = readFileSync(`${ROOT}src/ui/canvasFonts.js`, 'utf8');
  const tokens = Object.fromEntries([...source.matchAll(/(\w+):\s*'(--[\w-]+)'/g)].map((m) => [m[1], m[2]]));
  assert.ok(Object.keys(tokens).length >= 12, 'every role names the token it reads');
  const declared = declaredTokens();
  assert.deepEqual(Object.entries(tokens).filter(([, name]) => !declared.has(name)).map(([role, name]) => `${role} reads ${name}, which nothing declares`), []);
  for (const [role, family] of Object.entries(canvasFonts())) {
    assert.ok(!reachesOsFontWithoutSymbols(family), `the ${role} fallback names the symbol face first: ${family}`);
  }
  assert.equal(canvasFont(600, 12, 'read'), `600 12px ${canvasFamily('read')}`);
  assert.equal(canvasFont(600, 11, 'read'), `600 12px ${canvasFamily('read')}`, 'no canvas text under the 12 px floor');
});

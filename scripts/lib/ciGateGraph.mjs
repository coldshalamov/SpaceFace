// ciGateGraph.mjs — ONE definition of "what does npm script R actually execute, and how many times
// does it execute gate G".
//
// Why this file exists
// --------------------
// `check:ci` is not an `&&` chain. It is a one-line delegation:
//
//     "check:ci"        : "npm run check:ci:report"
//     "check:ci:report" : "node scripts/check-ci-report.mjs"
//
// and `scripts/check-ci-report.mjs` builds its matrix by expanding
// `[scripts.precheck, scripts.check]`. So the aggregate `check:ci` really does run every gate in
// `check` — but a walker that only follows `npm run X` strings through package.json falls off the
// cliff at `node scripts/check-ci-report.mjs` and reports ZERO. Five separate gates had grown their
// own private copy of that walker, four of them with the cliff, and those four went red while
// `check-gate-reachability.mjs`, `check-ci-report.mjs` and `check-m1-tether-mass-grounding.mjs`
// stayed green asking the same question a different way.
//
// Five subtly different walkers is how that class of bug survives. There is now one, here.
// Everything that needs to answer "is gate G reachable from root R" imports from this module.
//
// The three moving parts a caller can need:
//   * `resolveAggregateSource` / `resolveAggregateCommand` — follow a root through delegation until
//     you reach the real `&&` chain. `check:ci` resolves to the `check` chain, via the ci-report
//     runner's own matrix source. Assertions written against a chain keep working unchanged.
//   * `countGateInvocations` — transitive count of `npm run G` executions under root R, following
//     nested scripts AND the ci-report delegation. This is the honest "exactly once" primitive.
//   * `collectReachable` / `directNpmDependencies` — the set/edge primitives the reachability audit
//     needs. Re-exported by `scripts/check-gate-reachability.mjs` for its existing importers.
//   * `buildScriptCensus` — the GATE-21 file census: which files under `scripts/` are named by
//     package.json, workflows, docs, skills, Python consumers, tests, src or other scripts, and
//     which have no such evidence anywhere. Pure paths-in/verdicts-out, so fixtures can pin it.

// The matrix source `scripts/check-ci-report.mjs` expands for a non-smoke run. This is the single
// declaration of that list: check-ci-report.mjs, check-gate-reachability.mjs and
// check-m1-tether-mass-grounding.mjs all read it from here instead of restating it. `precheck` was
// deleted on 2026-07-27 (it was an npm LIFECYCLE hook, so a red link in it aborted `npm run check`
// before link 1); the name stays in the list on purpose, so that reintroducing a pre/post lifecycle
// script cannot silently drop gates out of every reachability answer at once.
export const CI_MATRIX_ROOT_SCRIPTS = ['precheck', 'check'];

// A bare `node scripts/check-ci-report.mjs`. Deliberately end-anchored: `--smoke` runs a small
// hard-coded command list, NOT the package matrix, so it must not resolve to the `check` chain.
const CI_REPORT_RUNNER = /^node\s+(?:\.[\\/])?scripts[\\/]check-ci-report\.mjs$/;
// Matches the leading `npm run <name>` of a segment, allowing trailing arguments.
const NPM_RUN_PREFIX = /^npm\s+run\s+([\w:@.-]+)/;
// Matches a segment that is *only* `npm run <name>` — a pure delegation, nothing else in it.
const NPM_RUN_EXACT = /^npm\s+run\s+([\w:@.-]+)$/;
// Stack sentinel for "we are already inside the ci-report matrix expansion", so a package.json that
// routed `check` back through `check:ci` would raise a cycle error instead of hanging.
const CI_REPORT_FRAME = '(check-ci-report matrix)';

export function splitCommandChain(command) {
  return String(command ?? '')
    .split(/\s*&&\s*/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** The command string `scripts/check-ci-report.mjs` expands for a non-smoke run. */
export function ciMatrixSourceCommand(scripts = {}) {
  return CI_MATRIX_ROOT_SCRIPTS
    .map((name) => scripts?.[name])
    .filter((body) => typeof body === 'string' && body.trim())
    .join(' && ');
}

/** The subset of CI_MATRIX_ROOT_SCRIPTS that package.json actually declares. */
export function ciMatrixRootNames(scripts = {}) {
  return CI_MATRIX_ROOT_SCRIPTS.filter(
    (name) => typeof scripts?.[name] === 'string' && scripts[name].trim(),
  );
}

/**
 * Follow a root script through pure delegation until it reaches the `&&` chain it really runs.
 *
 * A root is "delegating" when its body is a single segment that is either exactly `npm run X` or the
 * bare ci-report runner. Anything else — a multi-link chain, or a segment carrying arguments — is
 * the terminal chain and is returned as written. This is what lets a gate keep asserting against a
 * chain body while `check:ci` stays the one-line delegator that `check-m1-tether-mass-grounding.mjs`
 * pins it to.
 *
 * @returns {{ name: string, command: string, via: string[] }}
 */
export function resolveAggregateSource(scripts = {}, rootName, stack = []) {
  const body = scripts?.[rootName];
  if (typeof body !== 'string' || !body.trim()) {
    throw new Error(
      `package.json does not declare a runnable script "${rootName}"`
      + (stack.length ? ` (reached via ${stack.join(' -> ')})` : ''),
    );
  }
  if (stack.includes(rootName)) {
    throw new Error(`npm script delegation cycle: ${[...stack, rootName].join(' -> ')}`);
  }

  const segments = splitCommandChain(body);
  if (segments.length === 1) {
    const delegate = segments[0].match(NPM_RUN_EXACT);
    if (delegate) return resolveAggregateSource(scripts, delegate[1], [...stack, rootName]);

    if (CI_REPORT_RUNNER.test(segments[0])) {
      const names = ciMatrixRootNames(scripts);
      if (!names.length) {
        throw new Error(
          `${rootName} delegates to scripts/check-ci-report.mjs, but package.json declares none of `
          + `its matrix roots [${CI_MATRIX_ROOT_SCRIPTS.join(', ')}] — the CI matrix would be empty`,
        );
      }
      return {
        name: names.join(' + '),
        command: ciMatrixSourceCommand(scripts),
        via: [...stack, rootName],
      };
    }
  }

  return { name: rootName, command: body, via: stack };
}

/** The `&&` chain a root aggregate really executes. See resolveAggregateSource. */
export function resolveAggregateCommand(scripts = {}, rootName) {
  return resolveAggregateSource(scripts, rootName).command;
}

/**
 * How many times root `rootName` transitively executes `npm run targetName`.
 *
 * Follows nested npm scripts and the ci-report delegation, so `countGateInvocations(scripts,
 * 'check:ci', G)` and `countGateInvocations(scripts, 'check', G)` agree — which is the actual truth
 * about what CI runs. Throws on a script cycle rather than looping.
 */
export function countGateInvocations(scripts = {}, rootName, targetName) {
  if (rootName === targetName) return 1;
  return countInCommand(scripts, resolveAggregateCommand(scripts, rootName), targetName, [rootName]);
}

function countInCommand(scripts, command, target, stack) {
  let total = 0;
  for (const segment of splitCommandChain(command)) {
    const run = segment.match(NPM_RUN_PREFIX);
    if (run) {
      total += countInScript(scripts, run[1], target, stack);
      continue;
    }
    if (CI_REPORT_RUNNER.test(segment)) {
      if (stack.includes(CI_REPORT_FRAME)) {
        throw new Error(`npm script cycle through the CI matrix: ${[...stack, CI_REPORT_FRAME].join(' -> ')}`);
      }
      total += countInCommand(scripts, ciMatrixSourceCommand(scripts), target, [...stack, CI_REPORT_FRAME]);
    }
  }
  return total;
}

function countInScript(scripts, name, target, stack) {
  if (name === target) return 1;
  if (stack.includes(name)) {
    throw new Error(`npm script cycle: ${[...stack, name].join(' -> ')}`);
  }
  return countInCommand(scripts, scripts?.[name], target, [...stack, name]);
}

/** The npm scripts a single command body invokes directly (one hop, no expansion). */
export function directNpmDependencies(body) {
  if (typeof body !== 'string') return [];
  const names = [];
  for (const segment of splitCommandChain(body)) {
    const match = segment.match(NPM_RUN_PREFIX);
    if (match) names.push(match[1]);
  }
  return names;
}

/**
 * Every `check:`-prefixed script reachable from `roots`, following nested npm scripts and the
 * ci-report delegation. Defaults to the CI matrix roots, i.e. exactly the set `npm run check:ci`
 * executes.
 */
export function collectReachable(scripts = {}, roots = CI_MATRIX_ROOT_SCRIPTS) {
  const seen = new Set();
  const walkCommand = (command) => {
    for (const segment of splitCommandChain(command)) {
      const run = segment.match(NPM_RUN_PREFIX);
      if (run) {
        walk(run[1]);
        continue;
      }
      if (CI_REPORT_RUNNER.test(segment) && !seen.has(CI_REPORT_FRAME)) {
        seen.add(CI_REPORT_FRAME);
        walkCommand(ciMatrixSourceCommand(scripts));
      }
    }
  };
  const walk = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    walkCommand(scripts?.[name]);
  };
  for (const root of roots) walk(root);
  return new Set([...seen].filter((name) => name.startsWith('check:')));
}

// --- Script-file census (GATE-21) ---
//
// `collectReachable` answers "does any aggregate run this gate". The census answers the neighbouring
// question for files: under `scripts/`, which files are named by anything that could run, import,
// spawn or document them — package.json script bodies, CI workflows, docs, skills, Python consumers
// (subprocess strings), tests, src, or another script — and which have no evidence anywhere? A file
// with none is a deletion CANDIDATE only: manual tools are launched by hand from memory, so a human
// still grep-proves a candidate before removing it. `scripts/check-gate-reachability.mjs` reports
// this census as inventory, exactly like its orphan list, and never fails a gate on it.
//
// Matching is deliberately conservative — every reasonable doubt counts as referenced, because a
// false "unreferenced" deletes a live tool while a false "referenced" merely keeps a dead one:
//   * a repo-relative `scripts/...` path, resolved relative to the consumer, or a bare basename
//     (basename matches are weak evidence, but they keep the file — collisions err safe);
//   * a glob covering a folder (recursive, per-folder, or repo-wide) covers everything under its
//     prefix, because a directory scan reaches files no text ever names;
//   * a file never counts as its own consumer, so a header comment cannot keep itself alive.

const SCRIPT_REF_TOKEN = /[\w@.+-]+(?:\/[\w@.+-]+)*\.(?:locked|godot|tscn|json|html|prev|mjs|cjs|mts|cts|jsx|tsx|sql|ps1|cmd|bat|cfg|cpp|bak|js|ts|py|sh|md|gd|cs)(?!\w)|[\w@.+-]+(?:\/[\w@.+-]+)*/g;
// Ext captures are `[\w]+(?:\.[\w]+)*`: multi-dot suffixes (`*.test.mjs`) keep every segment,
// while a trailing sentence period (`*.mjs.`) is left outside the capture. A bare `prefix/*` and
// a brace suffix (`prefix/*.{mjs,js}`) capture no ext at all (ext null): the err-safe over-keep
// fallback, matching the recursive-brace case whose optional ext group simply does not fire. The
// bare alternative's lookahead refuses `*`/`/`/word next, so `scripts/*` never shadows the head
// of a recursive `scripts/**/*.mjs` glob (which would discard its ext filter). The prefix group
// is mandatory: an empty-prefix form (`/*`, `*.mjs`) is indistinguishable from block-comment
// text (`{ /* note */ }`), so it counts as no evidence at all.
const SCRIPT_GLOB_DIR = /(?:^|[\s"'`(])([\w@.+-]+(?:\/[\w@.+-]+)*)\/\*\*(?:\/\*\.([\w]+(?:\.[\w]+)*))?(?![\w])/g;
const SCRIPT_GLOB_FILE = /(?:^|[\s"'`(])([\w@.+-]+(?:\/[\w@.+-]+)*)\/\*(?:\.([\w]+(?:\.[\w]+)*)|\.\{[^}]*\}|(?![\w*\/]))/g;

/** Normalise a repo path to forward-slash form with `.`/`..` segments folded away. */
function censusNormalize(path) {
  const parts = [];
  for (const segment of String(path).replaceAll('\\', '/').split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') { parts.pop(); continue; }
    parts.push(segment);
  }
  return parts.join('/');
}

/** Resolve `token` (possibly relative) against the directory containing `consumerPath`. */
function censusResolve(consumerPath, token) {
  const dir = consumerPath.includes('/')
    ? consumerPath.slice(0, consumerPath.lastIndexOf('/')).split('/')
    : [];
  const parts = [...dir];
  for (const segment of String(token).replaceAll('\\', '/').split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') { parts.pop(); continue; }
    parts.push(segment);
  }
  return parts.join('/');
}

/** Every repo-relative reading of a mention: literal `scripts/...`, `/scripts/...` suffix, relative. */
function censusCandidates(consumerPath, token) {
  const raw = String(token).replaceAll('\\', '/').replace(/^(?:\.\/)+/, '');
  const out = new Set();
  out.add(censusNormalize(raw));
  const at = raw.indexOf('/scripts/');
  if (at >= 0) out.add(censusNormalize(raw.slice(at + 1)));
  out.add(censusResolve(consumerPath, raw));
  return out;
}

/**
 * Census the files under `scripts/` against every text that might reference them.
 *
 * @param {string[]} universe repo-relative paths of the files being censused (forward slashes)
 * @param {{ path: string, text: string }[]} consumers candidate mentioning files (any class:
 *   package/workflows/docs/skills/Python/test/src/scripts — the caller decides the classes)
 * @returns {{ total: number, referenced: number, unreferencedCount: number, unreferenced: string[],
 *   dynamicallyDiscoveredCount: number, dynamicallyDiscovered: string[],
 *   referencedBy: Record<string, string[]>, dynamicallyDiscoveredBy: Record<string, string[]> }}
 */
export function buildScriptCensus(universe = [], consumers = []) {
  const files = [...new Set(universe.map((path) => censusNormalize(path)))].filter(Boolean).sort();
  const fileSet = new Set(files);
  const byBasename = new Map();
  for (const file of files) {
    const base = file.split('/').pop();
    if (!byBasename.has(base)) byBasename.set(base, []);
    byBasename.get(base).push(file);
  }
  const referencedBy = new Map(files.map((file) => [file, new Set()]));
  const dynamicBy = new Map(files.map((file) => [file, new Set()]));

  for (const consumer of consumers) {
    const consumerPath = censusNormalize(consumer?.path ?? '');
    const text = String(consumer?.text ?? '');
    if (!consumerPath || !text) continue;

    for (const match of text.matchAll(SCRIPT_REF_TOKEN)) {
      const hits = new Set();
      for (const candidate of censusCandidates(consumerPath, match[0])) {
        if (fileSet.has(candidate)) hits.add(candidate);
      }
      const base = match[0].replaceAll('\\', '/').split('/').pop();
      for (const file of byBasename.get(base) ?? []) hits.add(file);
      for (const file of hits) {
        if (file !== consumerPath) referencedBy.get(file).add(consumerPath);
      }
    }

    const globs = [];
    for (const match of text.matchAll(SCRIPT_GLOB_DIR)) globs.push({ prefix: match[1], ext: match[2] ?? null });
    for (const match of text.matchAll(SCRIPT_GLOB_FILE)) globs.push({ prefix: match[1] ?? '', ext: match[2] ?? null });
    for (const { prefix, ext } of globs) {
      // Skip all-dot prefixes (`./*`, `../*.mjs`): shell text such as own-commit.sh's
      // `./*` resolves to the consumer's own directory and would mint sibling evidence
      // for files the text never named. A genuine parent scan (`../*.mjs`) has the same
      // indistinguishable form and loses its evidence too — accepted over minting.
      if (prefix && prefix.split('/').every((segment) => segment === '.' || segment === '..')) continue;
      // Drop '': the repo-root candidate a `.`-only prefix normalises to would otherwise read
      // as repo-wide coverage; `.` resolves to the consumer's own directory instead.
      // A bare single-segment prefix (`lib/*`, `scripts/*`) keeps only its repo-relative
      // (normalize) reading, never the consumer-relative resolve: `lib/*` in a scripts/
      // comment about a foreign tree (`{run-agent.mjs, lib/*}`) would otherwise resolve to
      // scripts/lib/ and mint evidence for every file there. `./`-anchored forms contain a
      // slash, so genuine consumer-relative scans (`./lib/*.mjs`) still resolve — accepted
      // trade-off: bare-relative scans must write ./seg/*.mjs to count.
      const bareSingleSegment = !prefix.includes('/');
      const prefixes = bareSingleSegment
        ? [censusNormalize(prefix)].filter((p) => p !== '')
        : [...censusCandidates(consumerPath, prefix)].filter((p) => p !== '');
      for (const file of files) {
        if (file === consumerPath) continue;
        if (ext && !file.endsWith(`.${ext}`)) continue;
        if (prefixes.some((p) => p === '' || file.startsWith(`${p}/`))) dynamicBy.get(file).add(consumerPath);
      }
    }
  }

  const toRecord = (map) => Object.fromEntries(
    [...map.entries()]
      .filter(([, namedBy]) => namedBy.size > 0)
      .map(([file, namedBy]) => [file, [...namedBy].sort()]),
  );
  const dynamicallyDiscovered = files.filter((file) => dynamicBy.get(file).size > 0);
  const unreferenced = files.filter(
    (file) => referencedBy.get(file).size === 0 && dynamicBy.get(file).size === 0,
  );
  return {
    total: files.length,
    referenced: files.length - unreferenced.length,
    unreferencedCount: unreferenced.length,
    unreferenced,
    dynamicallyDiscoveredCount: dynamicallyDiscovered.length,
    dynamicallyDiscovered,
    referencedBy: toRecord(referencedBy),
    dynamicallyDiscoveredBy: toRecord(dynamicBy),
  };
}

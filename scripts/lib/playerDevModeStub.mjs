// scripts/lib/playerDevModeStub.mjs — the build-time substitution for src/core/devMode.js
// (FH1-DEV-FLAG-BUILD-TIME). The player bundle must carry no dev-only code. SF_DEV is a
// computed const exported from devMode.js; esbuild's `define` folds the module's own uses of
// __SPACEFACE_DEV__ but cannot inline an imported binding at call sites, so dev-gated
// branches keep surviving into build/web — above all uiRoot.js's dev screen registrations,
// whose dynamic imports keep the sandbox/physicsVenues chunks shipping. This transform
// rewrites the module so SF_DEV is a real literal `false` in the source; esbuild then
// inlines the constant across modules (bundle + minify) and dead-code eliminates every
// dev-gated branch, dynamic imports included. Only the bundled player build applies it:
// the zero-build dev path (raw modules, Electron dev, node tests) reads devMode.js unchanged.
//
// The transform is deliberately strict: it recognizes the one declaration it must pin and
// refuses anything else, so a drifted devMode.js fails the build loudly instead of quietly
// pinning a stale stub over a module whose exports moved on.

// The player-build declaration for SF_DEV.
export const SF_DEV_STUB_DECLARATION = 'const SF_DEV = false;';

// The computed form the module ships today: the declaration must mention the dev global,
// so the stub cannot silently match some future, differently-shaped initializer.
const SF_DEV_DECLARATION = /const SF_DEV\s*=[\s\S]*?;/;

export function playerDevModeStubSource(source, label = 'src/core/devMode.js') {
  const match = source.match(SF_DEV_DECLARATION);
  if (!match || !match[0].includes('__SPACEFACE_DEV__')) {
    throw new Error(
      `[player-dev-mode-stub] ${label}: the computed SF_DEV declaration was not found `
      + '(expected `const SF_DEV = typeof __SPACEFACE_DEV__ ... ;`). devMode.js drifted; '
      + 'update scripts/lib/playerDevModeStub.mjs to pin the new player-build value.');
  }
  return source.replace(SF_DEV_DECLARATION, SF_DEV_STUB_DECLARATION);
}

// Fold the flag binding inside the modules that import it. Inlining the imported literal is
// not enough on its own: esbuild assigns dynamic imports to chunks before dead-code
// elimination, so a dev-gated `import('./screens/sandbox.js')` keeps its chunk even after
// the branch folds to `!1`. Only a literal condition at parse time removes the call site.
// Rewriting the import makes the gate a free literal (the same mechanism the codebase's
// direct `typeof __SPACEFACE_DEV__` gates already use through `define`). Importers are
// rewritten at bundle time only; the files on disk are never touched.
const DEV_MODE_FLAG_IMPORT = /import\s*\{([^}]*)\}\s*from\s*((['"])(?:[^'"]*[\/])?devMode\.js\3)\s*;?/g;

export function foldDevFlagImports(source, label = '<module>') {
  const foldedLocals = [];
  let rewritten = source.replace(DEV_MODE_FLAG_IMPORT, (statement, clause, fromClause) => {
    const kept = [];
    for (const piece of clause.split(',')) {
      const spec = piece.trim();
      if (!spec) continue;
      const m = spec.match(/^([\w$]+)(?:\s+as\s+([\w$]+))?$/);
      if (m && (m[1] === 'SF_DEV' || m[1] === 'IS_DEV')) foldedLocals.push(m[2] || m[1]);
      else kept.push(spec);
    }
    if (!foldedLocals.length) return statement;
    if (!kept.length) return '';
    return `import { ${kept.join(', ')} } from ${fromClause};`;
  });
  if (!foldedLocals.length) return source;
  for (const local of foldedLocals) {
    rewritten = rewritten.replace(new RegExp(`\\b${local}\\b`, 'g'), 'false');
  }
  // A kept clause but nothing left to import means the regex rebuilt an empty import; guard
  // the module boundary loudly instead of shipping a malformed statement.
  if (/import\s*\{\s*\}/.test(rewritten)) {
    throw new Error(`[player-dev-mode-stub] ${label}: folding left an empty import clause`);
  }
  return rewritten;
}

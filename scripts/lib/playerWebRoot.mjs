// scripts/lib/playerWebRoot.mjs — one meaning for "serve the game from this directory".
//
// The player launcher, the playable check and the owner-baseline probe all accept
// --web-root=<dir>: serve an already-built player bundle exactly as written (a frozen show build
// under build/show-<shortsha>) instead of the live working tree. The bytes are the same ones the
// owner plays, so a check run against a snapshot is a check of that snapshot.
//
// The serving itself already has one source of truth: server.js and electron/main.cjs both read
// SPACEFACE_WEB_ROOT. An isolated evidence Electron shell ignores that variable unless
// SPACEFACE_EVIDENCE_PLAYER_WEB_ROOT=1 (electron/main.cjs), so the evidence env fragment carries
// the opt-in and no caller has to remember the second gate. With no override the fragment pins
// the live tree, so a summary that says `live tree` cannot be serving something else.
import { existsSync } from 'node:fs';
import path from 'node:path';

/** The label a summary uses when no --web-root was given: the ordinary live working tree. */
export const LIVE_TREE_LABEL = 'live tree';

/**
 * Read `--flag=value` or `--flag value` from an argv array. Returns null when absent or empty;
 * a following token that is itself a flag is never treated as the value.
 */
export function flagValue(argv, name) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === name) {
      const next = argv[i + 1];
      return next && !next.startsWith('--') ? next : null;
    }
    if (arg.startsWith(name + '=')) return arg.slice(name.length + 1) || null;
  }
  return null;
}

/**
 * Resolve --web-root against the repository root and prove it is a serveable player bundle.
 * Returns null when the flag was not given (the caller's existing default stays in charge).
 * Throws a clear error naming the resolved directory when index.html is missing: a mistyped or
 * half-copied show build must never silently fall back to the live tree.
 */
export function resolvePlayerWebRoot({ root, argv = process.argv, flag = '--web-root' } = {}) {
  const value = flagValue(argv, flag);
  if (value == null) return null;
  const dir = path.resolve(root, value);
  if (!existsSync(path.join(dir, 'index.html'))) {
    throw new Error(`${flag} has no player bundle (no index.html): ${dir}`);
  }
  return dir;
}

/**
 * Environment fragment every ordinary server/Electron route reads. It always pins the choice:
 * an inherited SPACEFACE_WEB_ROOT in the calling shell must not make a run whose summary says
 * `live tree` serve a different directory. An empty value is how both servers spell "no override".
 */
export function playerWebRootEnv(dir) {
  return { SPACEFACE_WEB_ROOT: dir || '' };
}

/**
 * Environment fragment for an isolated evidence Electron shell. The shell honors a frozen root
 * only behind its own explicit opt-in, which this adds so a check cannot accidentally measure the
 * live tree while its summary says it served a snapshot (and clears a stray opt-in otherwise).
 */
export function isolatedEvidencePlayerWebRootEnv(dir) {
  return { ...playerWebRootEnv(dir), SPACEFACE_EVIDENCE_PLAYER_WEB_ROOT: dir ? '1' : '' };
}

/** The repo-relative directory for a summary/receipt; `live tree` when nothing was overridden. */
export function describePlayerWebRoot(dir, root) {
  if (!dir) return LIVE_TREE_LABEL;
  const relativeDir = path.relative(root, dir);
  // Forward slashes keep a receipt readable when it was written on Windows.
  return relativeDir ? relativeDir.replace(/\\/g, '/') : dir;
}

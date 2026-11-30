// src/core/devMode.js – the one dev flag: SF_DEV. Every piece of dev-only work
// (recorders, rings, census, journals/traces, probe hooks, agent hotkeys,
// diagnostic logging) is gated behind it, so the player bundle can dead-code
// eliminate all of it while the dev build keeps every tool.
//
// Player bundles define __SPACEFACE_DEV__ = false (scripts/build-bundle.mjs,
// and the classic-worker build in scripts/lib/retailRuntimeWorkers.mjs), so
// this resolves to a literal `false` there. The zero-build dev path (browser
// raw modules + Electron dev + Node test) leaves the identifier undefined and
// reads it true from the environment. IS_DEV is kept as the historical alias.
//
// DO NOT use this to fork gameplay. The one game path contract (ARCHITECTURE)
// holds: a dev-only surface that helps a human reach mid-game features for
// testing is not gameplay forking, but it must never ship in build/web — and
// the sim must not branch on it in a way that changes state (check:sim must
// match in both flag states).

const devFromEnv = (typeof process === 'undefined' || !process.env || process.env.NODE_ENV !== 'production');

const SF_DEV = typeof __SPACEFACE_DEV__ !== 'undefined'
  ? !!__SPACEFACE_DEV__
  : devFromEnv;

export { SF_DEV };
export { SF_DEV as IS_DEV };

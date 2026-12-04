# WEB-RELEASE-1 — the lean show build, playable by anyone on the web (Vercel)

Seat: DeepSeek. The owner shows the game live tonight. People will want to play it right after, from a link. The owner
asked for the show build, made to run its best with no developer tooling in it, to be live on Vercel tonight.

## What already exists (read, do not rebuild)
- `vercel.json`:
  - COOP `same-origin` + COEP `credentialless` headers;
  - `buildCommand: npm run build:bundle`, `outputDirectory: build/web`;
  - git deploys disabled (deploys are manual, by CLI);
  - an install script and an ignore-build script under `scripts/vercel-*.mjs`.
- `.vercel/project.json` links the owner's existing Vercel project.
  - NEVER commit `.vercel/`, and never print a token.
  - Never type the project's name into any file: it contains a word this repo bans. Call it "the linked project".
- `scripts/build-bundle.mjs` (esbuild, tree-shaken, code-split) writes `build/web` (about 697 MB today, assets
  included).
- `scripts/launch.mjs --build=player` serves `build/web` to the player shell. `scripts/probe-player-build.mjs` is the player
  smoke (Swarm to Again).

## Do
1. **Learn how the last deploy was made.** Read `git log -- vercel.json scripts/vercel-*.mjs`, `.vercel/output/`, and
   any receipt that mentions Vercel. Write the method down in the receipt.
2. **Strip the developer bloat from the bundle.** Nothing a player cannot reach ships:
   - labs and dev pages (`graphics-lab.html` and its siblings);
   - debug scenes, test hooks, dev routes, the dev pill;
   - source maps (off in production);
   - any asset no shipped route can reach. Write a reachability census from the bundle's own manifests.

   Report MB by folder, before and after. A file the game loads must never be dropped: prove it is unreachable before
   you cut it.
3. **Production headers and caching.**
   - `crossOriginIsolated` must be `true` in the deployed page. Check it in a headless browser.
   - Hashed assets: `Cache-Control: public, max-age=31536000, immutable`.
   - `index.html` and the entry: no-cache.
   - Confirm that Vercel serves brotli or gzip for JS, JSON and GLB where it can.
4. **Verify locally, with production headers**, against `build/web` served the way Vercel will serve it.
   - Run the player smoke through the lock: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-player-build.mjs`
     (read its options).
   - It reaches Swarm round 1 and Again, and Adventure New Game reaches control.
   - Zero console errors.
5. **Deploy a PREVIEW** (not production) of `build/web` with the Vercel CLI.
   - Prefer a prebuilt deploy, so Vercel does not rebuild from the dirty shared tree.
   - Put the preview URL in the receipt.
   - **Do not promote it to production.** The lead opens the preview, plays it, and promotes it.
6. **One-command scripts for the lead.** Write `scripts/deploy-web.mjs` with three modes:
   - `--preview`: build, verify, deploy a preview;
   - `--prod`: promote the last verified preview;
   - `--snapshot`: copy the verified `build/web` to `build/show-<shortsha>/` for tonight's local show.

   Also add `--web-root=<dir>` to `scripts/launch.mjs --build=player`, so the show launcher can serve that frozen copy. Touch
   `scripts/launch.mjs` only after `.devshots/fleet/active/PLAYER-BUILD-1.deepseek.json` is gone: another lane is in it.

## Checks
- `npm run check:src-syntax`, and the existing bundle checks (`npm run check:bundle`, if it runs in under 10 minutes).
- Receipt: `.devshots/director/marathon/WEB-RELEASE-1.RECEIPT.md`, holding:
  - the size table;
  - the header check;
  - the smoke result;
  - the preview URL;
  - the exact commands.

## Rules
- Shared checkout: commit by exact paths. Never stash, reset, amend or rebase.
- No secrets in the repo.
- Never write the word "demo" (see above).

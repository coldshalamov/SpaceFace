# CX-104: Release discipline. Every build is reproducible, versioned and checked, and a bad one can be rolled back in a minute

Chunk: M · Wave 2 · Owners: `scripts/deploy-web.mjs`, `scripts/build-bundle.mjs`, `package.json`, `CHANGELOG.md`, and
the snapshot folders `build/show-*`

## The truth (2026-12-01)
- Today's show build had to be made from a **clean export** (`git archive HEAD | tar -x -C build/clean-<sha>`, then
  `npm run build:bundle` inside it, no timeout). Many agents leave uncommitted edits in the working tree, and a
  working-tree build includes them.
- `--snapshot` only copies `build/web`. It neither builds nor verifies.
- Master once failed to build from a clean checkout: a lane committed `renderer.js` importing a function that existed
  only in its uncommitted `visualOverrides.js`. The working tree hid it.

## Build
1. **`npm run release:candidate`:**
   - export HEAD cleanly;
   - build inside the export;
   - run `deploy-web` verify (assets, headers, the player smoke) against that build;
   - write `build/rc-<sha>/` plus a `release.json` (sha, digest, checks, time).

   It fails loudly on any step. This is the only way to make a show or web build.
2. **A clean-checkout CI check:** `scripts/check-clean-build.mjs` runs the same export and build (bundle only, no smoke)
   in ≤ 6 min. CX-006's gate calls it, so a commit that only builds in the working tree is caught the day it lands.
3. **Versioning and changelog:**
   - `package.json` version bumps per release candidate (`0.<minor>.<patch>`);
   - `CHANGELOG.md` gets player-facing lines generated from commit subjects, filtered to player-visible changes, in
     the CX-056 voice. The lead edits the copy.
4. **Rollback:** `npm run release:rollback -- <sha>` points the desktop launcher (CX-085) at a previous `build/rc-*`
   folder. For the web, it prints the exact `vercel promote <previous preview>` command for the owner to run. Never
   promote anything yourself without the owner's instruction.

## Targets
| Target | Measure |
|---|---|
| `release:candidate` on HEAD succeeds or names its failing step | a run |
| A test commit that breaks a clean build (an import of an uncommitted export) is caught by the gate | a fixture test |
| Rollback swaps the launcher target in ≤ 60 s | a scripted test |

## Don'ts
- Never build releases from the working tree. Never publish production without the owner's instruction that day.

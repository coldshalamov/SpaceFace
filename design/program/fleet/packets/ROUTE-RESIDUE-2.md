# ROUTE-RESIDUE-2 — re-land the dead worker-picture cleanup, without what broke New Game

Seat: Devin SWE-2.1 Max (devin3). Files: those of commit a120f5ed53 EXCEPT its src/render/partsLibrary.js
instance-chunk dormancy hunks (that was another lane's unverified work swept in) — i.e. src/core/renderUpdatePhase.js,
src/core/simLaneMain.js, src/systems/input.js, src/ui/loadingPresenter.js, src/render/renderer.js (route-residue hunks
only), the recovery-only legs it removed from partsLibrary.js, the four probes, and the tests it rewrote.

## Why
a120f5ed53 removed ~3,000 lines of readers of flags the deleted worker-picture route used to set (workerPicture,
workerOpening, workerPictureRecovering, windowGpuParked) and their probes/tests. It was reverted in 90bf393e96 because
New Game then failed: "Required authored publish touch failed: no-selected-color-draw" (check-game-playable LAUNCH).
Two things were mixed into it: (a) BIND-3's chunk-dormancy hunks in partsLibrary.js (chunks created invisible,
`mesh.count = highestSubmittedIndex(...)`, `runAuthoredInstanceDormancyContractProbe`), and (b) a one-line repair
another lane made after the cleanup removed `loadWindowLibrary` (`const loadWindowLibrary = load => load();`). The
CONTINUE-HULL-1 lane also saw `no-selected-color-draw` intermittently on unmodified code — so establish whether it is
this cleanup, (a), or pre-existing flake (run the playable check 3× on master first and count).

## Do
1. `git show a120f5ed53` → apply it without (a); keep (b) only if the cleanup still references the removed helper
   (better: remove the dead call itself).
2. Remove what the deleted route left, flag by flag; a flag still SET somewhere in the shipped game is not dead (the
   sim worker sets `render.workerPictureRecovering` on its own state — find whether any main-thread code reads that copy).

## Check (all required)
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18, three runs in a row (it must
  not introduce or worsen any intermittent failure; compare with the 3 master runs).
- `npm run check:sim`: top-level "sha256" equals "baselineSha256".
- `npm run check:backend` (takes the game lock itself — do not wrap) no worse at a similar ship count (report ships).
- Focused tests for every changed file.

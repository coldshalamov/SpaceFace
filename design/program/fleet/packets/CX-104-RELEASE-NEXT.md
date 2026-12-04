# CX-104 — Keep the player release independent of shared-checkout edits

Base `07af5b793e`, master, shared checkout. Read CX-104 and inspect the current clean-build script or, if it is absent, the direct `build-bundle.mjs` and `deploy-web.mjs` entry points. Identify how a dirty file or stale frozen artifact could be mistaken for the tested release and prepare the smallest code change that closes a reproducible mismatch.

Return the finding and candidate unified patch in the runner receipt only. Include the direct lightweight check or reproduction. Do not edit the checkout, build, launcher, or Git index. No browser, game, archive of the large tree, build, search of Git history, additional agents, commits, pushes, or deployment.

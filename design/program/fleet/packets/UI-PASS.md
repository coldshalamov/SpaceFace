# UI-PASS — finish the interface pass a crashed session left

Uncommitted edits (git diff HEAD) in the files below belong to nobody. Work out what the pass was doing, finish anything half-done, check the screens with node scripts/ui-bench.mjs --shot=<id> and --walk, and say which files are safe to commit. House style: neon clockwork and spray-smiley punk, never fantasy, steam or dark-SaaS cards.

Question the idea and the architecture first; replace a bad design instead of polishing it, and say so.
Test only through node scripts/test-kit/own-tree.mjs --own=<your files> -- <cmd>, one at a time. No game boots, no builds, do not commit, never git restore/reset/stash/clean, keep line endings, no parallel subagents.

Changes: src/ui/comms.js, src/ui/confirm.js, src/ui/focusPausePlate.js, src/ui/globalFind.js, src/ui/orrery/commsLayouts.js, src/ui/orrery/menuPrint.js, src/ui/orrery/menuSlip.js, src/ui/orrery/pauseLayouts.js, src/ui/orrery/popupsLayouts.js, src/ui/orrery/visorHudSkin.js, src/ui/screens/mainMenu.js, src/ui/speakerCard.js, src/ui/whyReveal.js, styles/kit.css, styles/ui.css
Number: every changed screen opens, closes and works by keyboard, mouse, controller and touch
Budget: 60 minutes

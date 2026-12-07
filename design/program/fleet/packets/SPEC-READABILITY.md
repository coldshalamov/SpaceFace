# SPEC-READABILITY (read-only render design spec)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; sim in a Web Worker at a fixed 60 Hz, deterministic; three.js 0.186 WebGL2 render; DOM/CSS UI). Read design/overhaul/01_THE_GAME.md and design/overhaul/00_RULINGS.md first. A whole-repo review lives in .devshots/codex/deep-review/ (readers/, census/, journeys/, research/, atlas/ as it lands, playtest/issue-1324.md and issue-1325.md = two cloud testers' worst-first reports). You are Gemini Neon, the architecture and design peer of the lead (the owner allows only the lead and Neon to make architecture decisions; you catch each other's mistakes). Be bold and specific; cite file:line.

The Swarm tester's second-worst finding: at the decisive jaw/throw moment the screen is one huge orange-red bloom mass; ship, tethered object, rope arc, boss mouth and target all vanish in it. Write the READABILITY SPEC for combat frames: the value/brightness hierarchy (player ship, threats and telegraphs, rope and held object, projectiles, effects, world), bloom threshold and knee, additive-blend energy caps per effect class and per screen tile, emissive ceilings, trail lengths, overdraw budget, how many concurrent bright effects a frame may show, how telegraphs stay readable under explosions, and the colour language (who owns which hue). For each rule: what the code does today (file:line in src/render: bloom, vfx, thruster, weapons, forceLanguage, combat), why the jaw frame turns into a blob, and the exact change. Use your earlier .devshots/codex/deep-review/research/neon-render.md and neon-look.md (and its stills in neon-look-png/).

READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep); never git log -S. No game boots, browsers or captures. Do not shoot new stills (no headless browsers on this PC while it is loaded); use the existing ones in research/neon-look-png/.

Write .devshots/codex/deep-review/research/spec-readability.md and a short RECEIPT.md.

Changes: none (research only).
Number: the hierarchy, the caps table, and a today-vs-fix row per offending effect.
Budget: 150 minutes.

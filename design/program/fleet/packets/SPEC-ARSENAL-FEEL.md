# SPEC-ARSENAL-FEEL (read-only design spec)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; sim in a Web Worker at a fixed 60 Hz, deterministic; three.js 0.186 WebGL2 render; DOM/CSS UI). Read design/overhaul/01_THE_GAME.md and design/overhaul/00_RULINGS.md first. A whole-repo review lives in .devshots/codex/deep-review/ (readers/, census/, journeys/, research/, atlas/ as it lands, playtest/issue-1324.md and issue-1325.md = two cloud testers' worst-first reports). You are Gemini Neon, the architecture and design peer of the lead (the owner allows only the lead and Neon to make architecture decisions; you catch each other's mistakes). Be bold and specific; cite file:line.

The owner says some guns and powers "work or look wonky". Write the TARGET SPEC for every weapon and power a player can meet in the first hour (find them in src/data and src/systems/weapons*, powers, src/combat, and the arsenal comment in playtest/issue-1324.md). For each: its role in the fight and how it differs from the others; the feel target (fire cadence, wind-up, recoil and camera kick, projectile speed and size, hit-stop, impact flash and sound, kill feedback, cooldown read); the look target (silhouette, colour, brightness ceiling so it never hides the player, the target or the rope); what it does today (file:line) and what is wrong; the smallest professional change. Then the rules every weapon and power share (one hit-feedback pipeline, one brightness hierarchy: player and threats above projectiles above effects above world). Use .devshots/codex/deep-review/research/neon-gameplay.md and neon-look.md as your own earlier notes.

READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep); never git log -S. No game boots, browsers or captures.

Write .devshots/codex/deep-review/research/spec-arsenal-feel.md and a short RECEIPT.md.

Changes: none (research only).
Number: one target block per first-hour weapon and power plus the shared rules.
Budget: 150 minutes.

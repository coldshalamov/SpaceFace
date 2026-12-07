# NEON-XCHECK-INVARIANTS (architecture cross-check; you are the lead's peer)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; sim in a Web Worker at a fixed 60 Hz, deterministic; three.js WebGL2 on a vendored, patched r184 (package.json still says 0.186.1); DOM/CSS UI). Read design/overhaul/01_THE_GAME.md, design/overhaul/00_RULINGS.md and AGENTS.md first.

The owner allows only two minds to make the important architecture decisions: the lead (Claude) and you (Gemini Neon). You catch each other's mistakes. The lead has written the global rules every system will be rebuilt to: .devshots/codex/deep-review/design/INVARIANTS.md, drawn from design/decision-memo.md and the proposals design/arch-{A,B,C}.md (Sonnet drafts), the domain atlases atlas/*.json|md with verifier corrections verify/*.json, the census census/*.json (one concept across the whole repo), the playtest root causes research/playtest-roots-*.md and your own earlier notes research/neon-*.md and spec-*.md.

Your job: find the MISTAKES before 1.69 million lines get rebuilt to these rules. For each invariant: is it right for this game and this engine (three.js WebGL2, a worker sim, Electron + browser + phones with integrated GPUs)? Is it what a shipping studio would do today? Does the port order land each step with the game working? What will break (saves, determinism and replays, input on keyboard, mouse, controller and touch, frame rate, load time, pop-in)? What is missing (a system with no owner, a checklist category with no rule)? Where would you decide differently, and why (cite file:line and the census)? Rank your objections: must-change, should-change, consider. Be blunt.

Attack two calls hardest, because there the lead overrode a source: **I2 (clock)** picks the memo's free-running worker with a reader servo over SubQ Savant's slaved clock (`design/global-picture.md` D3); **I9 (physics)** makes Rapier the owner of every rigid body (rocks included) and the wasm core the owner of only projectiles, pickups and chips, a synthesis of Savant (Rapier sole owner) and the memo (core owns free rocks with a tier machine). Say plainly whether each is right, and name the test that would prove you right. Also check section 8 (the cut list): anything there that a player would miss.

READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep); never git log -S. No game boots, browsers or captures.

Write .devshots/codex/deep-review/design/neon-xcheck.md and a short RECEIPT.md.

Changes: none (review only).
Number: a verdict per invariant plus ranked objections.
Budget: 120 minutes.

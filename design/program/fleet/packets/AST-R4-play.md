# AST-R4-play · READ-ONLY creative review: make the first ten minutes unforgettable

Read-only. Change no tracked file. Write findings to your RECEIPT.md (scratch files allowed under `.devshots/ast/`).
Budget: 75 minutes
Changes: none (read-only investigation)
Number: none

## Why

The owner hired you (GPT-6.3 Astra, xhigh) beside a Claude director because your ideas differ from Claude's. Bring your strongest
creative and technical taste. An earlier Codex session wrote the current design (`build_map.md`, `plans/first-hour/README.md`,
`design/overhaul/`). **Assume it has blind spots**; do not restate it. You are free to disagree with it.

Read `design/overhaul/01_THE_GAME.md` in full (the owner's verbatim words at the end are the real brief), then `build_map.md` and
`design/overhaul/00_RULINGS.md` (owner rulings: no rings, no screen shake per hit, no chain reactions the player did not start, no
bloom blobs, neon clockwork / industrial punk style, no runtime adaptive quality).

Look at the actual game: `.devshots/play-route/director-batch-s-aapgz/` frames `01-title.png`, `02/03-swarm-flight-*.png`,
`04b-swarm-run-over.png`, `05/06-adventure-flight-*.png`, `07-adventure-pause.png`. Then read the code that makes the first minutes:
the Swarm first rooms and draft (`src/data/swarm*.js`, `src/systems/survival*.js`), the rope/throw (`src/systems/tetherGameplay.js`,
`src/core/constraints/masslineController.js`), the Adventure opening (`src/story/campaign47a/`, Helios), the camera, enemy behaviours.

## Questions (each answer is a design call with the exact place in code it lands)

1. **The first throw.** Walk through the first 60 seconds of Swarm as a new player. Where does it go flat? What 3 changes make the first
   rope-and-throw feel incredible (camera, scale, timing, sound, the reaction of the thing that was hit)?
2. **Things blow up.** The owner wants destruction. Design 5 destruction moments that would be the clips players share (what breaks,
   how it moves, what it does to the fight), sized so a laptop iGPU and a 60 Hz worker can afford them.
3. **Enemies with character.** The current cast (Wasp, Dart, Zealot, bosses: Warden, Mirrorjaw, Yardmaster, Anvil...). Which are
   memorable, which are filler? For the weak ones, give a tell, an attack and a counter that uses the room.
4. **Adventure's first ten minutes.** Prison release, a working ship, a debt. Where does it drag or confuse? What would make a player
   say "one more job"?
5. **Character.** What is this game's identity in one sentence, and the 8 concrete touches (sound, UI copy, art, animation, camera,
   music cue, HUD) that would make a stranger recognise a screenshot or clip as SpaceFace?
6. **What in the current plans is a GPT-ism** (abstract prose, process over play, optimisation of a stand-in metric, a feature nobody
   would notice)? Be blunt.

## Rules

- No tests, benches, boots, browsers, `npm run`, `git log -S`, or root-wide `grep -r`. Reading and `git grep` only. The laptop crashes
  under heavy load.
- RECEIPT.md: protocol headings; substance under "Decisions I made" as numbered proposals:
  `title · what the player feels · the design call · files · risk tier · size · how to judge it (one look or one play)`.

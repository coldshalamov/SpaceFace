# AST-R5-imagery · Image generation as a game-development tool: target frames and an asset plan

Read-only for tracked files: change no tracked file. Write every image and note under `.devshots/ast/imagery/`.
Budget: 90 minutes
Changes: none to tracked files (images go to .devshots/ast/imagery/)
Number: none

## Why

The owner: "codex has imagen tools ... an amazing SOTA image model ... think about all the times in your game development career you
wished you could just magic an image into existence." Use your image generation and image editing tools heavily in this packet.
Generate many images; edit the real screenshots. This is art direction for a team of AI builders who need a picture to aim at.

Read `design/overhaul/01_THE_GAME.md` (vision; §6 the look) and skim `design/overhaul/00_RULINGS.md`. Binding look rules: industrial
machinery pushed to arcade energy, lit like a real place; every glow has a source and lands on a surface; deep blue-black space, warm key
light, deep blue shadows; house style "neon clockwork / industrial punk", X-eyed spray-smiley crew logo; NO rings drawn around ships or
targets, NO bloom blobs or billboard stickers, NO dark-SaaS menu cards, no screen-covering text. Top-down 2.5D camera.

Real frames of the game today: `.devshots/play-route/director-batch-s-aapgz/` (`01-title.png`, `03-swarm-flight-b.png`,
`06-adventure-flight-b.png`, `04b-swarm-run-over.png`, `07-adventure-pause.png`). The director's read: Swarm enemies are tiny specks on a
flat grey tiled floor (crates on a car park, not a machine); Adventure's ship floats in black space with nothing for light to land on;
the title uses generic dark cards.

## Make these (save as PNG under `.devshots/ast/imagery/`)

1. **Target frames (paint-overs of the real screenshots, same camera and composition, 1280×720):**
   - `target-swarm-foundry-1.png`, `-2.png`: the Foundry arena from `03-swarm-flight-b.png` as it should look: enemies big enough to read,
     the floor a working machine (rails, grates, furnace glow, hazard paint, crane shadows), light with sources, a throw in progress.
   - `target-adventure-open-1.png`, `-2.png`: the Adventure opening from `06-adventure-flight-b.png`: the ship near a station/rocks with
     surfaces catching light, a readable route, the HUD calm.
   - `target-title.png`, `target-run-over.png`: title and run-over screens with the punk spray-smiley identity, not dark cards.
2. **Surface art samples** (square, tileable where stated): `tile-foundry-deck.png` (tileable deck plating with wear),
   `trim-hull-sheet.png` (hull trim sheet), `decal-hazard-stencils.png` (sheet of crossed-out safety stencils, crew graffiti, the X-eyed
   face), `sky-foundry.png`, `sky-helios.png`, `sky-cryo.png` (equirect or wide backdrop, recognisable per region).
3. **Story and UI samples:** 3 comic-panel story beats for the 47-A opening (prison release, the debt, the first tow), 6 gear/perk icons in
   one consistent style, one enemy reference sheet (Wasp, Dart, Zealot: top-down silhouettes with their tells).

## Then write the plan (RECEIPT.md, "Decisions I made")

- For each image type: where it lands in the game, which module loads it today or would (find it with `git grep`: texture loaders,
  `assets/`, skybox, decal, UI art, codex pages), the asset spec (size, tiling, colour space, channels, mip use, file budget), and
  whether it should be generated once and committed, or generated per variant at build time.
- The 20 highest-value places in this game where generated images would make the biggest visible difference, ranked, each with the
  owner file and a one-line build instruction a builder can follow.
- How to keep a consistent style across hundreds of generated assets (a style sheet / prompt template you would standardise).
- What NOT to use generated images for here (owner rulings: no stickers over 3D bodies, no fake lighting baked into flat cards).

## Rules

- No tests, benches, boots, browsers, `npm run`, `git log -S`, or root-wide `grep -r`. Keep it light: the laptop crashes under load.
- Do not commit anything. The director reviews the images and decides what goes into `assets/`.

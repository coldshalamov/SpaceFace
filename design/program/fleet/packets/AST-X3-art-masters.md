# AST-X3-art-masters · BUILD: produce the approved game art from your R5 concepts (assets only, no code wiring)

Budget: 120 minutes
Changes: new image files only — reviewed masters plus runtime products under assets/ (paths below); no src/ edits
Number: every R5 rank 1, 2, 3, 5, 6, 8, 9, 10, 11 plus 14 and 16 has a committed runtime product at its R5 format and budget

## Who is asking and why

You are GPT-6.3 Astra with built-in image generation, beside a Claude director. The owner: "codex has imagen tools ... it has
insane potential ... codex can generate lots of images at once." Your R5 receipt
(.devshots/fleet/runs/AST-R5-imagery.astra.2026-12-13T08-34-02/RECEIPT.md) is the spec: its format table, the ranked twenty, the
style sheet and prompt template, and "Where generation stops". Your R6 receipt splits production from integration: **this packet
is production only.** Code owners wire the products later (title/run-over after the screen job, deck/press after foundry-works,
icons after the deck job, release panel after room loading). The house style is neon clockwork and spray-smiley punk
(root AGENTS.md / design/overhaul/01_THE_GAME.md): never fantasy runes or flames, never steampunk valves.

## Produce (generate, review each at its use size, iterate until it is right)

Use your concepts in .devshots/ast/imagery/ as Image 2 (palette/finish) and the real game frames or hull renders as Image 1.
Generate many variants at once and pick the best; regenerate anything that reads wrong at 40 px or at 720p.

| R5 rank | Product (runtime) | Master (not shipped) |
|---|---|---|
| 1 | Foundry deck tile, 1024² RGB repeating, mipped WebP, plate seams on deck only | 2048² master |
| 6 | Press tooth-and-slot slider strip + slat strip, power-of-two strips | master |
| 2 | Helios dock shoulder trim strip for the shared dock material | master |
| 5 | Rescue-rock fractured silicate face: albedo + normal + ORM 1024² (derive normal/ORM with the repo's existing texture tooling or a deterministic script you add under scripts/art/) | master |
| 10 | Helios accent bank 1672×941 (gold-green, edge-faded) + KTX2 sibling if the repo's KTX2 tooling exists | 2048×1024 master |
| 14 | Cryo base plate 2048×1024 clamped, edge fade | master |
| 16 | Foundry far-works skyline strip 1024×128 greyscale-in-RGB + alpha, <= 100 KiB | master |
| 3 | Title: two textless door-view plates (Swarm bay, Adventure quay) at the sizes titleDoorsLayouts.js uses, plus the hangar wall/shutter backdrop without the logo (the live smiley is drawn by createBrandMark) | masters |
| 8 | Run Over: empty service-lift recess backdrop (the live top-view hull poster sits on it) | master |
| 9 | The six legendary perk icons as 48 and 96 px alpha WebP, <= 8 KiB each, named by perk id from src/data/swarmDraft.js | 512² masters |
| 11 | 47-A release panel 1152×768 WebP for the new-Adventure embark docket | 1536×1024 master |

- Runtime products go where their future owner will read them, following existing conventions: assets/ui/generated/<family>/
  for UI art, assets/background/ for decks/skies/strips, and the rock/hull texture folders the R5 table names. Do not overwrite a
  file a running game reads today; use new names (suffix -v2 / -x3) so integration is an explicit later change.
- Masters go in art/masters/<family>/ (new top-level folder, tracked, not copied into the bundle: check scripts/build-bundle.mjs
  copies only what it should and add art/ to whatever exclude list it uses if needed — that one line is allowed).
- Record every final prompt and input in art/masters/prompts.json (extend your R5 prompts.json).
- Check sizes against the R5 budgets with the repo's audit scripts if they apply (scripts/audit-asset-cost.mjs,
  scripts/audit-degenerate-textures.mjs).

## Rules

Read root AGENTS.md once (shared checkout; commit by exact path, never add -A; never revert others' files). Commit in a few
commits by family with tags [fh2:x-art-masters] and the line `Co-Authored-By: GPT-6.3 Astra <noreply@openai.com>`. No game boots,
no tests beyond the audit scripts, no src/ edits. In your receipt, give the integration owner for each product (file:line where it
binds) so the director can brief the wiring jobs.

**Files:** art/masters/, assets/ui/generated/, assets/background/, scripts/art/

# 24 — Finishing the game: loose ends, quality runs, and the improvements with obvious upside

2026-11-29. Plan of record for the sessions AFTER the performance and stability program
([23](23_BACKEND_PROGRAM.md) rows R1–R14 at least). Ranked by return the same way: player value ÷ (cost +
P(regression) × cleanup). Look-and-feel polish waits until the render world (R17) lands, because it changes how
everything is drawn; loose ends and quality runs can start as soon as their lane is free.

Owner's goal (2026-11-29): "get this game playable and in an optimal state... tie up loose ends and do overall
quality runs... add the improvements you think we need that have low or no downside and obvious upside from what
we know about players and video games." What the game is: [01_THE_GAME.md](01_THE_GAME.md); rulings:
[00_RULINGS.md](00_RULINGS.md).

## Rules (same as doc 23, plus three)
- Every row: reference capture or bench shot before/after, frames opened, doc 21's symptom table and this doc's
  status updated. Cheap seats draft; a strong seat reviews before it counts.
- **No new systems for things a current owner does** (doc 21). Extend the owner.
- **Players over proxies:** judge by what a stranger feels in the first hour, not counters (AGENTS.md "use taste").
- **Never let a quality pass reintroduce runtime adaptation, per-frame DOM churn, post-veil building, or a second
  clock** — `check:one-clock` and `check:backend` (doc 23 R21) must stay green.

## F0 — Loose ends and integrity (start any time; low risk, high clarity)

| # | Do | Why | Cost | Risk × cleanup | Guard |
|---|---|---|---|---|---|
| F0.1 | **Batch review of unreviewed landings** (W1 in doc 20): READY-RESERVE-1 (~20 renderer commits), POWERS-LOOK-1/2, ARENA-LOOK-1, today's clock/feed/popin/hitch/HUD/sim commits. A strong reviewer reads each diff against AGENTS.md and doc 23's rules; findings become fixes or packets | Nothing unverified is built on | 1 | ~0 | review checklist; file:line findings only |
| F0.2 | **Test suite to green and honest:** run `npm run test:fast` and the tiers; classify every failure: real bug, old-rule test (rewrite with the new rule in its message), or document-wording/process test (delete per AGENTS.md). Known reds include sim-worker-local-clock "coalesced rebuild metadata", renderer-settings-runtime-truth static size check, 11 Brood/bank/debut cases, picture-foundry-stock (5). | Agents stop mistaking noise for signal | 1 | low | a red test may only be deleted with a reason |
| F0.3 | **Unintegrated assets:** list every file under assets/ that no code, manifest or catalog references (by path or stem), grouped by pack (incubator packs: everyday_space_kit, wreck_aftermath_pack, NPC activity, microevents; devlab; works). For each pack: integrate it where the game has a slot (doc 01's places, Adventure sectors, Swarm arenas) or move it to an archive outside the shipped roots. Fix `check-asset-reachability` failures (e.g. assets/devlab/ref-ani08.webm referenced by src/render/npuLiveLab.js — the NPU lab has no performance role; delete it) | Art that exists should be in the game; dead weight out of the build | 1–2 | low-medium (a pack looks wrong in place) | bench shots / captures of each placement |
| F0.3a | **Starting list for F0.3:** `node scripts/find-unreferenced-assets.mjs --by-pack --out=<file>` (12 s). 2026-11-29: 7,094 of 10,598 asset files are not named by any code, manifest or stylesheet. Top packs: third_party/helios_v3 1,521 · audio/voice 1,413 · ships/fleet_player_bodies_v1 742 · models/asset-bank 641 · ships/parts 523 · ui/kit 342 · reference/cc0 314 · ships/massline_express_liner_v1 162 · incubator/wreck_aftermath_pack 135 · ships/foundry 104 · ships/motions 102. It overcounts: voice lines, motions and directory-scanned packs load by pattern. Teach the script those sources first, then each remaining pack gets integrated, archived outside the shipped roots, or deleted | knowing what is dead weight vs unbuilt content | 0.5 | ~0 | — |
| F0.4 | **Duplicate-system sweep** (D4): seven asset-readiness systems, the worker-picture route (doc 23 R20: delete), three harness-only patches in vendored three.js, `canonicalMaterials` vs precompile warm, `textureBank`/`sectorArchetypeBank` vs residency, NPU lab code. Keep one, move callers, delete the rest | Smaller code, fewer places for bugs | 1–2 | medium | reference capture; check:backend |
| F0.5 | **Doc and order hygiene:** remove instructions that tell agents to wait/hold/queue (AGENTS.md says they are void; list them); mark superseded plans; keep 00/01/21–24 as the front door | Agents stop following dead orders | 0.5 | ~0 | — |
| F0.6 | **Probe and tooling consolidation:** one capture command family (`ref:scene`, `ref:ladder`, `ui-bench`), retire one-off probes whose questions are answered; probe edits only through one owner | Comparable numbers forever | 0.5 | ~0 | — |

## F1 — Quality runs (discovery; each finding becomes a small packet with a frame path)

| # | Run | Output |
|---|---|---|
| F1.1 | **Stranger first hour** (D1): capture Swarm rounds 1–10 from the door and Adventure's first 30 minutes in the owner's configuration; a taste reviewer who has not read the plans (Neon/Opus) marks every frame that looks cheap, confusing, broken or unreadable | ranked findings → packets |
| F1.2 | **Screen photo sweep** (D5): `node scripts/ui-bench.mjs --shot=<id>` for every first-hour screen and every popup at 1920×1080, 1280×720 and a phone width; `--walk` every control. Add bench shots for the popups nobody has ever photographed (doc 20 §3.10: Swarm teaching card, chain/round-clear/boss words, stunt callouts, kill feed, alert pill, jettison confirm, sector postcard, tutorial flight card, verb chip/aim tag, prompt-deck adapters, trade-cleared strip, berth arrival card, focus-loss plate, confirm shells; the "MASKS / 2 picks" overlap seen today) | one shot per screen; fixes |
| F1.3 | **Owner-complaint harnesses** (D2): for each sentence the owner has said (memory, 01 §9, doc 21 symptom table), a harness that shows it as a number; keep it in check:backend | regressions can't return silently |
| F1.4 | **Tuning audit** (D6): dump every hull, enemy and gun stat; judge against the owner's laws (mass decides who moves; damage trades against kick; some ships turn too fast; guns tuned wacky); fix outliers with tests | a stat sheet + fixes |
| F1.5 | **Later levels:** Swarm rounds 10–30 (cast, composition, the Brood cap, champions, bosses at 10 and 25 per build_map C.6), Adventure beyond the first hour (ADV-ROUTE-1's "ALREADY HELD" first-beat bug) | findings → packets |
| F1.6 | **Input reach:** keyboard, mouse, controller and touch through the first hour; focus traps; remapping; Alt-Tab and focus loss | fixes |
| F1.7 | **Audio pass:** mix levels, ducking under big events, missing cues, repetition fatigue | fixes |
| F1.8 | **Long-session soak:** 60 minutes of Swarm and Adventure with the hitch recorder on; memory over time, leaks, slowdowns, save/continue cycles | leak fixes |

## F2 — Improvements with obvious upside and little downside (ranked)

| # | Improvement | Why players care | Cost | Risk |
|---|---|---|---|---|
| F2.1 | **Fast restart:** Again → control ≤ 3 s from cache (content library, doc 23 R14); death → choice screen instant | the core loop of a replayable mode | 1 | low |
| F2.2 | **Loading ≤ 10 s to control** (01 §8.5 bar): a loading view that shows the live arena warming behind it, not a bar; no "lighting the scene" stall | first impression; every session | 2 | medium |
| F2.3 | **Find yourself in 0.5 s:** the player's ship is the best-lit object (warm rim key, readable engine glow, contact shadow) — no marker | readability in crowded fights | 1 | low (NET-3) |
| F2.4 | **Every hit reads within one frame:** flash + sound + impact effect on the same frame for hits dealt and taken; kill confirmation distinct from hit | game feel is feedback latency | 1 | low |
| F2.5 | **Pause and focus safety everywhere:** auto-pause on focus loss / Alt-Tab; resume without held-key ghosts (today's stuck-thrust class); pause menu from any state | trust | 0.5 | low |
| F2.6 | **Never lose progress:** autosave at meaningful moments, crash-safe saves, a recovery on next launch; error reporter that saves a report (pairs with the hitch recorder) | trust | 1 | low-medium |
| F2.7 | **First 60 seconds teach by play:** move, shoot, Line, one power — each prompted at the moment it matters, never a wall of text; skippable for returning players | retention | 1–2 | low |
| F2.8 | **Readable rewards:** room/environment kills visibly pay more than gun kills (law 3); XP and level-up pacing tuned for the first hour; payouts never happen without a cause (R11 causality) | the reason to play the physics game | 1 | low |
| F2.9 | **Composed difficulty:** rounds are episodes of distinct kinds (R19), a real boss at 5 and 10 with one telegraphed attack each (force on surfaces, no rings), difficulty from composition not body count | the run has a shape | 2 | medium |
| F2.10 | **Settings that respect players:** Low/Med/High chosen once (doc 23 R10), remapping, subtitles/captions, colour-blind-safe damage cues, screen-shake slider, UI scale; defaults that look good | accessibility and comfort | 1 | low |
| F2.11 | **REOPENED BY THE OWNER 2026-12-02 (ledger row 52): he wants the heavy-fight slow motion. It is on in the tree and stays on unless a measurement in the real game shows it hurts; the rule is design/program/codex/CX-018 gap 6.** Earlier: **CANCELLED — the adrenaline slowdown stays off** (owner rule S3, [26](26_OWNER_DIRECTIONS_LEDGER.md): no runtime adaptive quality, one preset). The adaptive-pace code stays dormant behind `ADAPTIVE_PACE_DEFAULT=false` (wired through `bulletTime`, never engaging); do not enable it without a new owner ruling | — | — | — |
| F2.12 | **Performance overlay for the owner:** one key shows doc 23's per-system lines live (reads S10); helps him report what he sees | faster diagnosis | 0.5 | ~0 |

## F3 — Content completion (after F1 says what is thin)
Effects still owed (gun impacts, IMPACT-LOOK-1), the eight non-Foundry arena stages' look and their runtime lights
(no relinks on entry), Swarm late-round cast and bosses, Adventure beats beyond the first hour, popups judged in F1.2.
Each as a packet from a frame, with the visual bar from doc 22 ("beautiful for what it is").

## Workflows (how sessions run this)
1. **Pick the next row** whose lane is free (F0 rows anytime; F1 after doc 23 R11; F2/F3 after R17 unless the row
   is independent of rendering, e.g. F2.5, F2.6, F2.10).
2. **One packet per row** in design/program/fleet/packets/, with files, gate command and delete list. Seats per the
   owner's rule (memory: owner-rule-seats): Claude/Neon for engine, look and design; Devin for bounded engineering;
   DeepSeek/ZCode for scoped grunt work, always reviewed.
3. **Run → capture → look → review → land → update docs 21/24.** Use the stop rule (doc 23).
4. **INFERENCE refill** (D7): after F1.1, a strong agent writes 30–50 exact first-hour polish cards (one frame, one
   file set, one done-criterion) into design/program/INFERENCE_LANES.md so spare usage converges on real findings.
5. **Ship gate:** both doors from the door in the owner's configuration for 30 minutes each, frames opened by the
   director, zero post-veil work, zero late bodies, zero motion-invariant violations, check:backend green, every
   first-hour popup shot and judged, the owner's own play session with the hitch recorder on and no reports he did
   not trigger on purpose.

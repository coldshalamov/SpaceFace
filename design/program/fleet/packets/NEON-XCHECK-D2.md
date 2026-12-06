# NEON-XCHECK-D2 — cross-check the program plan's first-hour order and its title and readiness calls before wave 2 is briefed

Seat: Gemini Neon, the lead's architecture peer. You and the lead are the only agents who decide architecture. Your job here is to find the plan's mistakes before builders execute it.

Changes: the 955-job program plan is checked against what players actually hit today, so wave 2 onward starts from the right order and no first-hour job is a bolt-on or a second scheduler.
Number: unreviewed first-hour wave plans: 1 → 0.
Budget: 45 minutes.

## Read
- `.devshots/codex/deep-review/plan/jobs-merged.json`: 955 jobs, each with id, stage, firstHour, dependsOn, files, intent and lane. Read the `firstHour: true` jobs in full.
- `.devshots/codex/deep-review/plan/first-hour/*.md`: the 10 wave-1 briefs, already corrected by reviewers.
- `.devshots/codex/deep-review/design/INVARIANTS.md` v2.1.
- `.devshots/codex/deep-review/design/neon-xcheck-v3.md`: your own I46-I57 corrections. The lead is verifying them now, so do not repeat them.
- `.devshots/codex/deep-review/design/d2-review-notes.md`: the lead's notes from today's cloud playtests and benches.
- `design/overhaul/00_RULINGS.md` (owner rulings; around line 401 for the title).

## What players hit today (measured; the plan must put these first)
1. **The title freezes while it looks ready.** One 1317-1850 ms frame and a cadence of 183-1117 ms hitches while the title is up (T4 GPU). The plan answers this with `render-frame.title-menu-warm-delete` (deletes the six title/menu warm families for an intent prefetch), `render-frame.title-setup-prewarm` (I18 idle pre-warm), and `render-frame.title-lit-still` (the title becomes a baked lit still with embers until readiness, then a live budgeted attract).
2. **The opening Adventure flight runs at about 30 fps** (p50 33 ms) with 0.5-1.1 s single tasks. The headless `check:play-route` measures the Adventure sim at 0.48-0.59× real time on the lead's machine, every boot since 12-03.
3. **The Swarm wave-12 fight falls behind 60 Hz.** The fight bench mean step is 27 ms (p99 66 ms); tacticalAI is 8.5 ms and physics 6.6 ms. The T4 saw one 583 ms sim-worker task.
4. Crimes raise heat silently, and small-window HUD text renders at 12-13.9 px. W2 builders are fixing both now; nothing to plan.

## Answer, briefly
1. **First-hour order.** Does the wave order put problems 1-3 first? Name the first-hour jobs that should move earlier or later, with the reason. Is any big player-felt problem left without a first-hour job? For 2 and 3 especially: name the job ids that own them, and say whether those jobs have a number in their acceptance.
2. **The title calls.**
   - Is `title-lit-still` the right engineering answer, measured against the owner's ruling on preparing the next run while the player sits on the title (00_RULINGS ~401), and against what a current A-list game does on its title?
   - Are `title-menu-warm-delete` and `title-setup-prewarm` one scheduler, or two?
   - The lead dropped its own "title dwell runner" job because these own it. Confirm or object.
3. **Readiness.** Is the F3-READINESS chain (its dependsOn and the jobs it caps) ordered right? Does any first-hour job still add a readiness check, cohort or timer outside the one owner?
4. **Collisions and bolt-ons.**
   - Any two jobs in the same wave touching the same file.
   - Any first-hour job that patches a structure the invariants replace.
   - Any job that deletes something a shipped feature still needs.
5. **The 10 wave-1 briefs.** For each, AGREE or CHANGE in one line.

## Output
`.devshots/codex/deep-review/design/neon-xcheck-d2.md`, under 12 KB:
- per question, your answer with job ids and file:line;
- then a MUST list (changes you would block wave 2 on) and a SHOULD list.

Then write the RECEIPT.

## Rules
Read only. Do not edit any file except your output. No game boots, browsers or captures.

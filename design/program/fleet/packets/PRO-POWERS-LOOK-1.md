# PRO-POWERS-LOOK-1 — the five powers look great on this laptop, in the real game, with no first-use hitch

Seat: Gemini Neon (vision, 3D). PR #1138 is merged locally (merge commit `52b34cc22f`). It came from an external agent
that ran out of room before finishing, and it gives Pull, Shove, Pin, Bomb and Plow new force, light and matter
presentation. Physics is unchanged: its physics tuning (P3) was withdrawn. The owner plays Swarm live tonight, and the
powers are used from round 1. Read the PR body: `gh pr view 1138 --json body -q .body`.

## What the external agent itself left open (verify each, fix what is real)
1. **"Pull's lens distortion is hard to distinguish."** The scene-refraction lens barely reads.
2. **"Plow's thin edge, orange rim and grinding sparks are subtle."**
3. **The light pool.** "Nocturne's three shared physical lights cannot guarantee one lamp for every simultaneous power
   instance." It started a fix inside the existing light pool and prewarm paths, without touching `renderer.js`, but
   may not have pushed it. Check `git log 52b34cc22f^2 --oneline | head`. Two or three powers at once in a fight must
   all light their bodies.
4. **Shader warm-up.** "Three shader programs appeared after lab readiness" (a rock rim material, its instanced
   effects-off variant, and the refraction scene). It fixed that in the lab only. **In the real game, the first use
   of each power must not compile a shader mid-fight.** Prove it with the renderer's program counters before and
   after first use, in a real Swarm run.

## Do
1. **See each power in the real game, not just the lab.**
   - Run the effects lab presets (`status-lab.html`, or however the PR's lab captures: see `docs/` and `scripts/` in
     the PR) for filmstrips.
   - Then run one real Swarm capture where each power is used:
     `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=3 --max-min=6 --out=.devshots/director/marathon/pro-powers-look/real`.
     Read the probe for how it presses powers. If it does not, add a flag that presses 1-5 at set times.
   - Look at the frames.
2. **Judge against the PR's own checklist.** Each power needs:
   - its shape visible;
   - its light landing on a body;
   - matter moving;
   - its colours: Pull `#d9c8ff`, Shove `#ffd9a0`, Pin `#9ff7ff`, Bomb lamp `#ff5a3c`, Plow arcs `#8fd8ff` and rim
     `#ffb35c`;
   - no ring around anything;
   - no full-screen flash;
   - to read at the game camera's angle.
3. **Fix 1-4 above.**
   - Make Pull's lens read: a clear inward bend of the scene at the well, plus the existing violet source and
     streaks.
   - Make Plow's rim and edge read. Your taste rules here, within the specified colours.
4. **Cost, measured on this GPU:**
   - at most 1 light and 6 draw calls per power;
   - no frame-time spike on first use (the renderer's counters, or the probe's frame-pacing lines);
   - 50 bodies affected at once stays within budget.
5. **If a power still looks broken or costs too much after your fixes,** put that one power's new presentation
   behind a flag that defaults to the old look, and say so. Never leave a broken power on in the show build.

## Checks
- `npm run check:sim`: the sha256 must stay `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`, unless
  `git log -3 -- test/47a.telemetry.save-v27.expected.json` shows a lane re-recorded it today.
- `npm run check:src-syntax`, and the PR's tests: `node --test test/pro-powers-*.test.mjs`.
- Receipt: `.devshots/director/marathon/PRO-POWERS-LOOK-1.RECEIPT.md`, containing:
  - one row per power: the look before and after (frame paths), cost, first-use program counts and the verdict;
  - **the 10 frames the lead should open.**

## Rules
- Shared checkout: commit by exact paths, with the message `PRO-POWERS-LOOK-1: <power> — <one line>`. Never stash,
  reset, amend or rebase.
- Do not touch physics: `src/systems/fields.js` force numbers and `src/core/**`. POWERS-PHYSICS-1 (DeepSeek) owns
  power physics today.
- Do not touch the HUD (HUD-POLISH-1) or `src/render/residencyManager.js` (VANISH-1).
- Never write the word "demo".

# WEB-FIRST-RUN-1 — a stranger who opens the web link is flying within 30 seconds, with sound, at a smooth frame rate

Seat: DeepSeek. Tonight the owner plays SpaceFace live. Right after, people in the room open the Vercel link on their
laptops, and many on their phones (MOBILE-1 owns phones). For most of them this is the first and only impression.

What exists:
- the web build: `npm run build:bundle` → `build/web`;
- `vercel.json`: COOP `same-origin` and COEP `credentialless`, so `crossOriginIsolated` is true;
- `scripts/deploy-web.mjs` (`--preview`, `--prod`, `--snapshot`);
- the receipt `.devshots/director/marathon/WEB-RELEASE-1.RECEIPT.md`: 606 MB shipped, 512 MB held out.

Never run `--prod` or `--preview` yourself: the lead deploys.

## Do
1. **Measure the cold path on the built bundle, as a stranger.**
   - Serve `build/web` locally with the same headers as `vercel.json`. Write `scripts/serve-web-build.mjs` if nothing
     serves it that way yet.
   - Open it in Playwright Chromium with a fresh profile and an empty cache, throttled to 50 Mbps.
   - Record:
     - bytes and seconds until the title is interactive;
     - bytes and seconds until the first flight frame of Swarm after one click on the Swarm door;
     - the five largest requests before each of those moments.

   Do this through the lock: `node scripts/fleet/game-lock.mjs run -- node <your measure script>`.
2. **Cut what blocks the first impression, never what makes play smooth (R27).**
   - Anything a stranger does not need before their first flight frame streams after it, or warms during the loading
     screen.
   - Do not stream anything into play that would hitch: prewarm it behind the loading screen instead.
   - Targets on 50 Mbps:
     - title interactive within 10 s;
     - first Swarm flight frame within 30 s of the click.

     If the targets are far off, report the true blockers and fix the biggest two.
3. **Sound on the first click.** Browsers keep audio locked until a user gesture.
   - The first click or keypress anywhere on the title must resume the game's `AudioContext`. Measure its state: it
     reads `running` after that click.
   - The title music or ambience starts then, not before.
4. **One quality preset, chosen once at boot** (owner rule: never change quality during play).
   - On the web, read the GPU once (`WEBGL_debug_renderer_info` or the WebGPU adapter info) and choose:
     - Low for integrated or software renderers;
     - Medium for unknown;
     - High for discrete.
   - Show the choice in Settings. The player can change it there.
   - It never flips during play. Read how Electron chooses today, in `src/render/adaptiveQuality.js`, and keep one
     code path.
5. **A loading screen that teaches.** While loading, show real progress (from the actual asset counts or bytes, never
   a fake timer) and this controls card:
   - Heading: `Flight controls`
   - Rows, each `action — key`. **Read the real bindings from the input map and print those keys.** If a key below
     differs from the code, the code wins:
     - `Fly — W A S D`
     - `Aim — Mouse`
     - `Fire — Left mouse`
     - `The Line — Right mouse or F · tap to latch, tap to throw, hold to reel`
     - `Powers — 1 Pull · 2 Shove · 3 Pin · 4 Bomb · 5 Plow`
     - `Boost — <the real key>`
     - `Pause — Esc`
   - Footer: `Best with mouse and keyboard, full screen.`

   Use these words exactly. Do not add exclamation marks, slogans or extra lines.
6. **A full-screen button on the title,** `Full screen` with the F11 hint. It is never forced.
7. **A plain refusal instead of a crash.**
   - If WebGL2 (or the renderer the game needs) is missing, or `crossOriginIsolated` is false, show one plain page:
     `SpaceFace needs a computer browser with graphics acceleration: Chrome, Edge or Firefox.` That page carries a
     `Try anyway` link.
   - A phone that MOBILE-1 has not yet made playable gets: `SpaceFace needs a keyboard and mouse for now. Open this
     link on a computer.`
   - Read MOBILE-1's receipt first. When its phone path is in, phones go there instead.

## Checks
- Run the measure from 1 again after your changes. Put the before and after table in the receipt.
- `npm run build:bundle` passes. `npm run check:src-syntax`. `npm run check:plain-words`. `npm run check:sim` keeps its
  sha256.
- Shoot the loading screen and the title with the controls card: `node scripts/ui-bench.mjs` if those screens are on
  the bench; otherwise take a Playwright screenshot from your measure script. List the PNG paths; you cannot see them,
  and the lead looks.
- Receipt: `.devshots/director/marathon/WEB-FIRST-RUN-1.RECEIPT.md`.

## Rules
- Shared checkout: commit by exact paths. Never stash, reset, amend or rebase.
- Do not touch the HUD CSS (HUD-POLISH-1 owns it), the residency and warm-path files (VANISH-1 and LOAD-3), or the
  mobile input files (MOBILE-1).
- Never write the word "demo".

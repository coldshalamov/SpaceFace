# AUDIO-AUDIT-1 — every moment on the show route has the right sound at the right loudness, and fights never turn to noise

Seat: DeepSeek. Lock-free: no game boot. You cannot hear, and you do not need to: every check below is measured. The owner
plays live tonight through room speakers. After the show, strangers play the web build.

## Do
1. **Inventory.**
   - The sound assets: `assets/audio/**` or wherever `src/audio/**` loads from.
   - The audio engine and its event-to-sound map: grep `playSound`, `sfx`, `audio.play`, `music`.
   - The design: `design/overhaul/09_SOUND.md`.
2. **A coverage table for the show route.** For each event, trace from where the game emits it to the sound that plays
   on the ordinary route:
   - **Title and menus:** music; UI hover, click, confirm and back.
   - **The Swarm door and rounds:** round start, round clear, level-up card, fire (each gun the first rounds offer), hit
     on hull, hit on shield, kills by size, the five powers (Pull, Shove, Pin, Bomb, Plow), the Line (latch, throw,
     reel, snap), boost, alerts (shield down, incoming), boss arrival and boss death, Run Over, Again.
   - **Adventure:** ambience, objective complete, dock, undock, the job accepted, the first-haul ambush.

   For each row record the sound file, its gain, and its rate limit. **Missing:** wire the best fitting existing asset,
   never a new one, with a test that the event plays a sound.
3. **Loudness, measured.**
   - Measure every used asset's integrated loudness and true peak. Use `ffmpeg -hide_banner -i <file> -af ebur128=peak=true -f null -`
     if ffmpeg is on PATH; otherwise decode in node.
   - Set per-asset gain in the sound table, never by editing the files, so each category sits near its target:
     - music about -18 LUFS;
     - combat SFX about -14 to -16;
     - UI about -20;
     - radio and voice about -16.
   - List every outlier more than 4 LU from its target, before and after.
4. **No noise wall.** A 30-Wasp fight must not stack into noise:
   - a per-sound cap on concurrent voices (fire and hits about 4-6, kills about 3);
   - a small random pitch spread (±4%) on repeated SFX;
   - ducking music about 3 dB under heavy combat if the engine supports it.

   Prove it with a headless count: simulate the event stream of a busy Swarm second (use the sim CLI or a recorded
   event log) and report the maximum simultaneous voices before and after.
5. **Music:** title, Swarm and Adventure each have music that loops without a gap or click (check the loop points or
   the crossfade code), and transitions crossfade.

## Checks
- Your tests: `node --test` on the files you add.
- `npm run check:sim` keeps its sha256 (audio is presentation).
- `npm run check:src-syntax`.
- Receipt: `.devshots/director/marathon/AUDIO-AUDIT-1.RECEIPT.md`, with the coverage table, the loudness table (before
  and after), the voice-count result, and what is still missing.

## Rules
- Shared checkout: commit by exact paths. Never stash, reset, amend or rebase.
- WEB-FIRST-RUN-1 (DeepSeek) owns resuming the AudioContext on the first click in the web build. Do not touch that
  path. Read its receipt if you need it.
- Never write the word "demo".

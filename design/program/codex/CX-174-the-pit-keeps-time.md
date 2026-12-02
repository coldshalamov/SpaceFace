# CX-174: The Pit keeps time. Wave releases, gate lights and Kiln's lines land on the music's bar, so a round feels conducted

Chunk: C/K · Wave 6 (after CX-065, CX-119, CX-114) · Owners: the round director's wave release timing (presentation and
scheduling), the music system's bar clock (CX-065), and the gate lights (CX-136)

## The creative call (the protocol)
1. **Contextualize.** Swarm's rhythm (spawn, fight, lull) and the music's rhythm run independently today. When they line
   up, an arena feels authored; when they don't, it feels random.
2. **Diverge.**
   - (A) quantise wave releases to bars;
   - (B) gate lights pulse on the beat;
   - (C) music intensity follows the waves (CX-065 already does);
   - (D) Kiln's lines on downbeats;
   - (E) kill sounds pitched to the key.
3. **Cross-pollinate.** A+B+D: a wave's gate lights count down 4 beats, the wave releases on the bar's downbeat, and
   Kiln speaks on a downbeat. The player feels the Pit breathe in time without noticing why.
4. **Amplify.** **Big moments hit the downbeat.** When a signature moment (CX-105) happens, the next downbeat brings a
   short stinger (CX-119) and the crowd ripple (CX-159), so the game's biggest beats always resolve musically.
5. **Anchor.** DOOM (2016/Eternal), whose combat and score feel locked together, and Crypt of the NecroDancer's
   beat-driven spawns (far subtler here).

## Rules
- **Determinism:** the sim's wave schedule stays authoritative and deterministic. Quantisation is a presentation-side
  delay of at most 1 bar (≤ 2 s at 120 BPM), applied by delaying the gate-open event to the next downbeat in sim time.
  The music tempo is fixed per arena (CX-119: 120-128), so the bar clock is computable in sim time. Re-record the
  golden if wave times move, and say why (it is intended).
- **Gate lights:** 4 pulses (one per beat) before a release, using the gate's own light (CX-136, a source).
- **Kiln's lines** start on a downbeat (CX-068), at most 1 bar of delay.
- **Reduce motion:** gate pulses become a steady glow. Quantisation stays.

## Targets
- A test that every wave release lands within 20 ms of a downbeat (sim time).
- The round lengths (CX-020) change by ≤ 3%.
- A filmstrip with the audio waveform overlaid (an offline render) shows the release on the downbeat.

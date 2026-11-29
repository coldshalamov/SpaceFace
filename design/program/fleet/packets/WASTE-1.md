# WASTE-1 — detectors that find work done for nothing (doc 23 row R4)

Seat: strong. Measurement only (instrumentation may add counters in src/** ONLY behind the existing perf-counter
module, `?perfCounters=1` / tier1 causal counters; no behaviour change; do not edit renderer.js or vfx.js bodies —
hook via existing counter calls or wrap at module boundaries). Stage only your files; receipt with raw output.

Per second in the reference scene (NET-1), per system where possible:
- geometry/material/texture/program constructed AND disposed (pairs); Object3D created;
- buffer and texture uploads after the veil; JS heap growth/s and GC pauses (Electron --trace-gc or performance.memory sampling);
- scene-graph walks per frame per system; per-entity per-frame work for unchanged entities;
- DOM writes whose value did not change; layout reads after a write in the same frame; querySelector* per frame;
- postMessage count and structured-clone bytes per frame; JSON stringify/parse in frame paths;
- program switches and uniform uploads per draw; live listeners, timers and intervals (leak check over 5 minutes).
Detector cost <= 0.2 ms/frame (measure it). Then rank offenders by ms (WASTE-2): file each as a one-line row in
doc 23 or fold it into the system row that deletes it.

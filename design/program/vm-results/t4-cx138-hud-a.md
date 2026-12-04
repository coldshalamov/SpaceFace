# CX-138 HUD state proof — 1280×720 bench states

Lane 1 visual-proof result for the CX-138 HUD content contract.

## What a player now gets

At 1280×720, the ordinary Adventure flight HUD and the Swarm round HUD match the CX-138 inventory in the states captured. The bench's own HUD inventory and hidden-HUD checks passed in every state, and visual review found no overlapping round/chain/event plates, no missing minimap, no missing objective/round/score region, and no tangled or cut-off HUD text.

No concrete visual miss was found in this capture set.

## What was checked and what it showed

- Checkout measured: `144405dc965299a2f7beb96da62b9a9c8f15467b`.
- Report branch base: `6da7e81af4e572b177bc3f2975ad99667215e4c9`.
- Command: `node scripts/ui-bench.mjs --shot=flight,crucibleHud,swarm-clear,swarm-boss,swarm-chain,swarm-teach --viewport=1280x720 --out=.devshots/ui-bench/t4-cx138-720 --walk`.
- Browser: Chrome on the Windows/T4 VM. This is the real HUD DOM over the bench still, not a live gameplay performance measurement.
- Batch result: all six states passed. Bench reported zero tangled/buried/cut-off/offscreen type findings, zero empty boxes, zero banned player words, zero hidden-HUD failures, and zero CX-138 inventory failures.

| State | HUD coverage | Bench result | Visual review |
|---|---:|---|---|
| `flight` (Adventure) | 26.0% | passed | Objective card, dock prompt, hull/shield/heat instruments, power row, minimap, Chart/Survey footer all present and legible |
| `crucibleHud` (Swarm) | 24.0% | passed | LV, round plate, chain chip, score/scrap, instruments and minimap present; Adventure-only chart footer correctly absent |
| `swarm-clear` | 26.9% | passed | Round-clear plate sits below the chain chip without overlap |
| `swarm-boss` | 27.0% | passed | Iron Maw card sits below the chain chip without overlap |
| `swarm-chain` | 24.4% | passed | Chain hero plate is centered and clear of round/score chrome |
| `swarm-teach` | 24.0% | passed | Teaching card is inside the left edge and does not collide with the cluster |

### Reviewable frames

Adventure flight:

![Adventure flight HUD](https://app.devin.ai/attachments/40d19946-e782-45b9-8223-e778ad7467e6/flight.png#w=1280&h=720)

Swarm base HUD:

![Swarm base HUD](https://app.devin.ai/attachments/3bb9b334-6054-415a-a9f2-d9fdd74f1de9/crucibleHud.png#w=1280&h=720)

Round clear:

![Swarm round-clear HUD](https://app.devin.ai/attachments/26de7510-1253-4376-b969-de01f1a851b8/swarm-clear.png#w=1280&h=720)

Boss card:

![Swarm boss HUD](https://app.devin.ai/attachments/41c1edb8-4503-4c73-b1f2-65d577d4fb30/swarm-boss.png#w=1280&h=720)

Chain hero:

![Swarm chain HUD](https://app.devin.ai/attachments/8c9411ed-4850-4f78-9317-d06130e8588f/swarm-chain.png#w=1280&h=720)

Teaching card:

![Swarm teaching HUD](https://app.devin.ai/attachments/710160b3-fa31-4796-ac91-36b6a7546496/swarm-teach.png#w=1280&h=720)

## What is still wrong or unverified

- The synthetic walk's `Flight minimap, tactical range` control produced **no visible change** in every Swarm state, while the same control changed the picture in Adventure `flight`. The walk explicitly labels these activations as behavior evidence rather than pointer proof, so this is an unverified control-evidence anomaly, not a confirmed visual defect.
- `More actions, key Q` stayed visually unchanged after synthetic activation in every state. The walk notes that it “asked for something”; no visual brokenness is claimed from that alone.
- This capture set is 1280×720 only. CX-138's director review calls for 1920×1080 comparisons when changing HUD layout; this report did not change layout and did not measure 1920×1080.
- The bench still is not normal bot gameplay. It verifies real screen modules, states and layout, not camera/HUD behavior under motion.

## Artifacts

- [Raw capture bundle](https://app.devin.ai/attachments/b09fa41b-766b-4bb0-bbac-2dfaa2c596af/t4-cx138-720-artifacts.tar.gz) — all state PNGs, synthetic-control walk frames, and `report.json`.
- VM raw report path: `C:\Users\Administrator\repos\spaceface-current\.devshots\ui-bench\t4-cx138-720\report.json`

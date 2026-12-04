# T4 CX-113 Iron Maw rigger pilot comparison

## What a player now gets

Round 5 is reached and the Iron Maw is beaten in every seed by both skill arms, but boss defeat is not always wave clear before the 150 s cap. Ordinary cleared 9/10 rounds; the zero-added-error `rigger:perfect` benchmark cleared 8/10. Neither arm had a player death. Median boss defeat time was 62.0 s ordinary and 65.9 s perfect after arrival, so the perfect input benchmark did not establish a perfect band on these seeds.

## Per-seed Iron Maw receipts

### rigger:ordinary

| seed | arrived | swallows | boss defeated | defeat after arrival (s) | round 5 cleared | end |
|---:|---|---:|---|---:|---|---|
| 73311 | yes | 8 | yes | 142.733 | no | tick-limit |
| 73312 | yes | 5 | yes | 33.916 | yes | cleared-round-5 |
| 73313 | yes | 9 | yes | 69.483 | yes | cleared-round-5 |
| 73314 | yes | 8 | yes | 84.366 | yes | cleared-round-5 |
| 73315 | yes | 8 | yes | 59.266 | yes | cleared-round-5 |
| 73316 | yes | 7 | yes | 54.1 | yes | cleared-round-5 |
| 73317 | yes | 6 | yes | 36.383 | yes | cleared-round-5 |
| 73318 | yes | 7 | yes | 87.9 | yes | cleared-round-5 |
| 73319 | yes | 7 | yes | 31.333 | yes | cleared-round-5 |
| 73320 | yes | 8 | yes | 64.783 | yes | cleared-round-5 |

### rigger:perfect

| seed | arrived | swallows | boss defeated | defeat after arrival (s) | round 5 cleared | end |
|---:|---|---:|---|---:|---|---|
| 73311 | yes | 8 | yes | 81.766 | yes | cleared-round-5 |
| 73312 | yes | 6 | yes | 114.233 | yes | cleared-round-5 |
| 73313 | yes | 6 | yes | 35.833 | yes | cleared-round-5 |
| 73314 | yes | 6 | yes | 20.716 | yes | cleared-round-5 |
| 73315 | yes | 8 | yes | 110.733 | yes | cleared-round-5 |
| 73316 | yes | 8 | yes | 142.4 | no | tick-limit |
| 73317 | yes | 8 | yes | 49.95 | yes | cleared-round-5 |
| 73318 | yes | 6 | yes | 29.55 | yes | cleared-round-5 |
| 73319 | yes | 7 | yes | 126.3 | no | tick-limit |
| 73320 | yes | 7 | yes | 43.35 | yes | cleared-round-5 |

## Notes

- `rigger:perfect` is the newly added benchmark using normal player controls with zero added aim error and one-tick target reevaluation, not the older expert label.
- Boss defeat and wave clear are intentionally distinct above. Ordinary seed 73311 and perfect seeds 73316/73319 defeated the boss but remained `active` at tick-limit before the round-clear receipt.
- Native authored Round 5 jaw/feed/death visual frames remain the queued visual packet and are not claimed here.

[Raw bot metrics archive](https://app.devin.ai/attachments/f44c5cc4-258e-4ef5-b194-b74cf1b3163c/t4-cx113-rigger-bots.zip)

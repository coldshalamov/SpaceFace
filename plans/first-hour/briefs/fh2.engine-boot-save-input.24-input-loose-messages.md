# fh2-engine-boot-save-input-24-input-loose-messages — Keep control through pause and focus changes

- **Player gets** a clean stop on tab hide and immediate control after returning, even with a slow worker reply. A late browser visibility event cannot clear a newly pressed key in a foreground desktop window.
- **Design call** The command ring owns settings, viewport and input in order. A clock command carries the pause scale and changed time effects. Its sequence fences simulation demand. The shared table carries wake demand when available. Transfer-only browsers keep the same sequence on the heartbeat. A separate header for each boolean would let a quick pause and resume erase the intervening release.
- **One visibility owner** presentationRunner resolves native versus browser visibility and requests one release through the input facade on suspension. The lane keeps independent keyboard blur, pointer lock and cancellation edges. A release passes an outstanding command even after the clock stops.
- **Files:** src/core/simLaneMain.js, src/core/presentationRunner.js, src/runtime/laneSystemFacades.js, src/core/wholeSimBrowserWorker.js, test/shell-focus-pause-release.test.mjs, test/worker-pause-input-lifecycle.test.mjs
- **Check** Share the worker-input run with case 22b. Hide while held, resume with native focus, replay the stale hidden event and confirm exactly one release reached the command channel. The watchdog needs actual completed steps.
- **Tier** 3

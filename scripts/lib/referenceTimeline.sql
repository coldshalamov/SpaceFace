-- Durations on different threads and nested slices overlap. Read each row on its
-- own. Wall-clock cadence and physical display time come from separate checks.
WITH bounds AS (
  SELECT MIN(CASE WHEN name = 'sf.reference.begin' THEN ts END) AS begin_ns,
         MAX(CASE WHEN name = 'sf.reference.end' THEN ts END) AS end_ns
  FROM slice
  WHERE name IN ('sf.reference.begin', 'sf.reference.end')
), measured AS (
  SELECT coalesce(p.name, 'unknown') AS process,
         p.pid AS process_id, t.tid AS thread_id,
         coalesce(t.name, track.name, 'unknown') AS thread_or_track,
         slice.name AS activity,
         min(bounds.end_ns, slice.ts + slice.dur) - max(bounds.begin_ns, slice.ts) AS ns
  FROM slice
  CROSS JOIN bounds
  LEFT JOIN track ON track.id = slice.track_id
  LEFT JOIN thread_track AS tt ON tt.id = slice.track_id
  LEFT JOIN thread AS t USING (utid)
  LEFT JOIN process_track AS pt ON pt.id = slice.track_id
  LEFT JOIN process AS p ON p.upid = coalesce(t.upid, pt.upid)
  WHERE slice.dur > 0
    AND slice.ts < bounds.end_ns AND slice.ts + slice.dur > bounds.begin_ns
    AND (slice.name GLOB 'sf.reference.*' OR slice.depth = 0
         OR slice.name GLOB '*DrawFrame*' OR slice.name GLOB '*SwapBuffers*')
)
SELECT process, process_id, thread_or_track, thread_id, activity, count(*) AS samples,
       round(sum(ns) / 1e6, 2) AS inclusive_ms,
       round(max(ns) / 1e6, 2) AS max_ms,
       sum(ns >= 50000000) AS at_least_50_ms
FROM measured
WHERE ns > 0
GROUP BY process, process_id, thread_or_track, thread_id, activity
ORDER BY activity GLOB 'sf.reference.*' DESC, max(ns) DESC
LIMIT 45;

-- The draw marker is a process track. Join it to its containing main-thread
-- task to locate elapsed time on either side of the actual world draw.
WITH frames AS (
  SELECT slice.ts, slice.dur, pt.upid
  FROM slice JOIN process_track pt ON pt.id = slice.track_id
  WHERE slice.name = 'sf.reference.submit' AND slice.dur > 0
), tasks AS (
  SELECT slice.ts, slice.dur, t.upid
  FROM slice JOIN thread_track tt ON tt.id = slice.track_id
  JOIN thread t ON t.utid = tt.utid
  WHERE t.name = 'CrRendererMain' AND slice.name = 'ThreadControllerImpl::RunTask'
    AND slice.depth = 0 AND slice.dur > 0
)
SELECT count(*) AS covered_frames, round(avg(tasks.dur)/1e6,2) AS task_mean_ms,
       round(avg(frames.dur)/1e6,2) AS draw_mean_ms,
       round(avg(frames.ts - tasks.ts)/1e6,2) AS before_draw_mean_ms,
       round(avg(tasks.ts + tasks.dur - frames.ts - frames.dur)/1e6,2) AS after_draw_mean_ms,
       round(max(tasks.dur - frames.dur)/1e6,2) AS outside_draw_max_ms
FROM frames JOIN tasks ON frames.upid = tasks.upid AND tasks.ts <= frames.ts
 AND tasks.ts + tasks.dur >= frames.ts + frames.dur;

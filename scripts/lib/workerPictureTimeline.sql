-- Each scheduled worker frame owns one ingress interval. Keep any leading
-- staged draw and incomplete trailing capture out of the completed frame rows.
CREATE PERFETTO VIEW picture_frames AS
WITH marks AS (
  SELECT ts, thread_ts, name, arg_set_id, track_id,
    sum(name = 'sf.picture.ingress.begin') OVER (PARTITION BY track_id ORDER BY ts, id) AS frame
  FROM slice
  WHERE name IN ('sf.picture.ingress.begin', 'sf.picture.ingress.end',
    'sf.picture.apply.begin', 'sf.picture.graph.begin', 'sf.picture.graph.end', 'sf.picture.submit')
), draw AS (
  SELECT track_id,
    max(CASE WHEN name = 'sf.picture.ingress.begin' THEN ts END) AS started,
    max(CASE WHEN name = 'sf.picture.ingress.end' THEN ts END) AS ingressed,
    max(CASE WHEN name = 'sf.picture.apply.begin' THEN ts END) AS applying,
    max(CASE WHEN name = 'sf.picture.graph.begin' THEN ts END) AS graph_started,
    max(CASE WHEN name = 'sf.picture.graph.end' THEN ts END) AS graph_ended,
    max(CASE WHEN name = 'sf.picture.submit' THEN ts END) AS submitted,
    max(CASE WHEN name = 'sf.picture.graph.begin' THEN thread_ts END) AS graph_cpu_started,
    max(CASE WHEN name = 'sf.picture.graph.end' THEN thread_ts END) AS graph_cpu_ended,
    max(CASE WHEN name = 'sf.picture.submit'
      THEN cast(json_extract(coalesce(extract_arg(arg_set_id, 'debug.data.detail'),
        extract_arg(arg_set_id, 'args.data.detail')), '$.tick') AS integer) END) AS tick
  FROM marks
  WHERE frame > 0
  GROUP BY track_id, frame
)
SELECT *, lag(submitted) OVER (PARTITION BY track_id ORDER BY submitted) AS prior_submit
FROM draw
WHERE submitted IS NOT NULL;

CREATE PERFETTO VIEW authority_turns AS
WITH details AS (
  SELECT track_id, name, ts, thread_ts, coalesce(extract_arg(arg_set_id, 'debug.data.detail'),
    extract_arg(arg_set_id, 'args.data.detail')) AS detail
  FROM slice WHERE name GLOB 'sf.authority.*'
), marks AS (
  SELECT track_id, name, ts, thread_ts,
    json_extract(detail, '$.turn') AS turn_id, json_extract(detail, '$.tick') AS tick,
    json_extract(detail, '$.executed') AS executed, json_extract(detail, '$.detail') AS reply_detail
  FROM details
), turns AS (
  SELECT track_id, turn_id, max(tick) AS tick, max(executed) AS executed, max(reply_detail) AS reply_detail,
    max(CASE WHEN name = 'sf.authority.open.begin' THEN ts END) AS opened,
    max(CASE WHEN name = 'sf.authority.step.begin' THEN ts END) AS stepping,
    max(CASE WHEN name = 'sf.authority.project.begin' THEN ts END) AS projecting,
    max(CASE WHEN name = 'sf.authority.project.end' THEN ts END) AS projected,
    max(CASE WHEN name = 'sf.authority.open.begin' THEN thread_ts END) AS open_cpu,
    max(CASE WHEN name = 'sf.authority.step.begin' THEN thread_ts END) AS step_cpu,
    max(CASE WHEN name = 'sf.authority.project.begin' THEN thread_ts END) AS project_cpu,
    max(CASE WHEN name = 'sf.authority.project.end' THEN thread_ts END) AS end_cpu
  FROM marks WHERE turn_id IS NOT NULL GROUP BY track_id, turn_id
)
SELECT * FROM turns WHERE opened IS NOT NULL AND stepping IS NOT NULL AND projecting IS NOT NULL
  AND projected IS NOT NULL AND executed > 0;

SELECT reply_detail, count(*) AS turns, sum(executed) AS steps, min(tick) AS start_tick, max(tick) AS end_tick,
  round(avg(stepping - opened)/1e6, 2) AS open_mean_ms,
  round(avg(projecting - stepping)/1e6, 2) AS step_mean_ms,
  round(avg(project_cpu - step_cpu)/1e6, 2) AS step_cpu_mean_ms,
  round(avg(projected - projecting)/1e6, 2) AS project_mean_ms,
  round(avg(end_cpu - project_cpu)/1e6, 2) AS project_cpu_mean_ms,
  round(avg(projected - opened)/1e6, 2) AS turn_mean_ms,
  round(avg(end_cpu - open_cpu)/1e6, 2) AS turn_cpu_mean_ms
FROM authority_turns GROUP BY reply_detail;

SELECT tick, executed, reply_detail,
  round((projected - opened)/1e6, 2) AS turn_ms,
  round((stepping - opened)/1e6, 2) AS open_ms,
  round((projecting - stepping)/1e6, 2) AS step_ms,
  round((project_cpu - step_cpu)/1e6, 2) AS step_cpu_ms,
  round((projected - projecting)/1e6, 2) AS project_ms,
  round((end_cpu - project_cpu)/1e6, 2) AS project_cpu_ms
FROM authority_turns ORDER BY projected - opened DESC LIMIT 12;

SELECT count(*) AS submissions, min(tick) AS start_tick, max(tick) AS end_tick,
  round((max(submitted) - min(submitted))/1e9, 3) AS seconds,
  round((count(*) - 1)*1e9/(max(submitted) - min(submitted)), 2) AS submissions_per_second,
  round(avg(ingressed - started)/1e6, 2) AS ingress_mean_ms,
  round(avg(graph_started - applying)/1e6, 2) AS scene_apply_mean_ms,
  round(avg(graph_ended - graph_started)/1e6, 2) AS graph_mean_ms,
  round(avg(graph_cpu_ended - graph_cpu_started)/1e6, 2) AS graph_thread_cpu_mean_ms,
  sum(submitted - prior_submit >= 50000000) AS gaps_at_least_50ms
FROM picture_frames;

SELECT tick, round((submitted - prior_submit)/1e6, 2) AS gap_ms,
  round((started - prior_submit)/1e6, 2) AS before_callback_ms,
  round((ingressed - started)/1e6, 2) AS ingress_ms,
  round((graph_started - applying)/1e6, 2) AS scene_apply_ms,
  round((graph_ended - graph_started)/1e6, 2) AS graph_ms,
  round((graph_cpu_ended - graph_cpu_started)/1e6, 2) AS graph_thread_cpu_ms
FROM picture_frames
WHERE submitted - prior_submit >= 50000000
ORDER BY gap_ms DESC;

-- Chromium BeginFrame arrivals and WebGL publishes on the same worker thread
-- can explain time between two JavaScript callbacks. They are diagnostic and
-- do not count physical presentation.
SELECT p.tick, s.name, count(*) AS events,
  round(sum(max(0, min(p.started, s.ts + s.dur) - max(s.ts, p.prior_submit)))/1e6, 2) AS overlap_ms
FROM picture_frames p
JOIN thread_track worker ON worker.id = p.track_id
JOIN thread_track native USING (utid)
JOIN slice s ON s.track_id = native.id
WHERE p.submitted - p.prior_submit >= 50000000 AND s.ts < p.started
  AND s.ts + max(0, s.dur) >= p.prior_submit
  AND (s.name GLOB '*BeginFrame*' OR s.name GLOB '*OffscreenCanvas*' OR s.name GLOB '*GC*')
GROUP BY p.tick, s.name
ORDER BY p.tick, overlap_ms DESC;

SELECT coalesce(extract_arg(arg_set_id, 'debug.data.detail'), extract_arg(arg_set_id, 'args.data.detail'))
  AS first_bolt_normal_binding
FROM slice
WHERE name = 'sf.picture.bolt-normal.binding'
ORDER BY ts;

-- Attribute work observed on the native GPU service thread before worker entry.
-- Name the scheduler input and service operation when their events survive
-- capture. An unmatched task still provides elapsed and thread CPU time.
WITH scheduler_origins AS (
  SELECT f.trace_id, min(enqueue.id) AS enqueue_id
  FROM flow f JOIN slice enqueue ON enqueue.id = f.slice_out
  WHERE enqueue.name = 'Scheduler::ScheduleTask' AND f.trace_id IS NOT NULL
  GROUP BY f.trace_id HAVING count(DISTINCT enqueue.id) = 1
)
SELECT p.tick,
  round((s.ts - p.prior_submit)/1e6, 2) AS start_since_prior_submit_ms,
  round((min(s.ts + s.dur, p.started) - max(s.ts, p.prior_submit))/1e6, 2) AS before_ingress_overlap_ms,
  round(s.dur/1e6, 2) AS task_elapsed_ms,
  round(s.thread_dur/1e6, 2) AS entire_task_thread_cpu_ms,
  coalesce((
    SELECT group_concat(DISTINCT pt.name || ':' || sender.name)
    FROM flow f
    JOIN slice finish ON finish.id = f.slice_in AND finish.track_id = s.track_id
    LEFT JOIN scheduler_origins origin ON origin.trace_id = f.trace_id
    JOIN slice enqueue ON enqueue.id = coalesce(origin.enqueue_id, f.slice_out)
      AND enqueue.name = 'Scheduler::ScheduleTask' AND enqueue.ts <= finish.ts
    JOIN thread_track et ON et.id = enqueue.track_id
    JOIN thread sender ON sender.utid = et.utid
    JOIN process pt ON pt.upid = sender.upid
    WHERE finish.id = s.id OR (finish.name = s.name AND finish.dur = 0
      AND (finish.parent_id = s.id OR finish.ts = s.ts)
      AND finish.ts >= s.ts AND finish.ts < s.ts + s.dur)
  ), extract_arg(s.arg_set_id, 'args.sfSchedulerEnqueue')) AS enqueue_threads,
  (
    SELECT group_concat(DISTINCT pt.name || ':' || sender.name
      || CASE WHEN sent.track_id = p.track_id THEN ' (picture worker)' ELSE '' END)
    FROM flow f
    JOIN slice sent ON sent.id = f.slice_out AND sent.name = 'GpuChannel::Flush'
    JOIN slice command ON command.id = f.slice_in AND command.name = 'CommandBuffer::Flush'
    JOIN thread_track et ON et.id = sent.track_id
    JOIN thread sender ON sender.utid = et.utid
    JOIN process pt ON pt.upid = sender.upid
    WHERE command.track_id = s.track_id AND command.depth > s.depth AND command.ts >= s.ts
      AND command.ts + max(0, command.dur) <= s.ts + s.dur
  ) AS command_buffer_submitters,
  (
    SELECT group_concat(DISTINCT children.name)
    FROM slice children
    WHERE children.track_id = s.track_id AND children.depth > s.depth
      AND children.ts >= s.ts AND children.ts + max(0, children.dur) <= s.ts + s.dur
      AND (children.name GLOB 'CommandBufferStub::*' OR children.name GLOB '*SwapBuffers*')
  ) AS service_operations
FROM picture_frames p
JOIN slice s ON s.ts < p.started AND s.ts + s.dur > p.prior_submit
JOIN thread_track tt ON tt.id = s.track_id
JOIN thread t ON t.utid = tt.utid AND t.name = 'CrGpuMain'
WHERE p.submitted - p.prior_submit >= 50000000
  AND s.name = 'Scheduler::RunTask' AND s.dur >= 15000000
ORDER BY p.tick, s.ts;

SELECT p.tick, coalesce(extract_arg(s.arg_set_id, 'debug.data.detail'),
  extract_arg(s.arg_set_id, 'args.data.detail')) AS program_query,
  round((s.ts - p.graph_started)/1e6, 3) AS start_within_graph_ms
FROM picture_frames p
JOIN slice s ON s.track_id = p.track_id AND s.ts BETWEEN p.graph_started AND p.graph_ended
WHERE p.submitted - p.prior_submit >= 50000000 AND s.name = 'sf.picture.program.query'
ORDER BY p.tick, s.ts;

SELECT name, count(*) AS calls, round(sum(dur)/1e6, 2) AS total_ms,
  round(max(dur)/1e6, 2) AS max_ms
FROM slice
WHERE name GLOB 'sf.picture.admission.*' AND dur > 0
GROUP BY name;

-- Match actual cross-thread flows. Adjacent events can belong to different
-- surfaces, including the page compositor and worker canvas.
SELECT p.tick,
  round((sent.ts - p.prior_submit)/1e6, 3) AS viz_send_since_prior_submit_ms,
  round((received.ts - sent.ts)/1e6, 3) AS send_to_worker_ms,
  round((p.started - received.ts)/1e6, 3) AS worker_receive_to_ingress_ms
FROM picture_frames p
JOIN slice received ON received.track_id = p.track_id
  AND received.name = 'BeginFrameProvider::OnBeginFrame'
  AND received.ts = (
    SELECT max(ts) FROM slice
    WHERE track_id = p.track_id AND name = 'BeginFrameProvider::OnBeginFrame'
      AND ts BETWEEN p.prior_submit AND p.started
  )
JOIN flow ON flow.slice_in = received.id
JOIN slice sent ON sent.id = flow.slice_out AND sent.name = 'Graphics.Pipeline'
WHERE p.submitted - p.prior_submit >= 50000000
ORDER BY p.tick;

-- Report the long client API calls and nested waits on the drawing worker. Do
-- not sum these rows: each nested command-buffer wait overlaps its caller.
SELECT p.tick, s.name, round((s.ts - p.graph_started)/1e6, 3) AS start_within_graph_ms,
  round(min(s.dur, p.graph_ended - s.ts)/1e6, 3) AS overlap_ms
FROM picture_frames p
JOIN slice s ON s.track_id = p.track_id AND s.ts BETWEEN p.graph_started AND p.graph_ended
WHERE p.submitted - p.prior_submit >= 50000000 AND s.dur >= 1000000
  AND (s.name GLOB '*CommandBuffer*Wait*' OR s.name GLOB '*CommandBuffer*Finish*'
    OR s.name GLOB 'GLES2*::*' OR s.name GLOB 'WebGL*::*')
ORDER BY p.tick, overlap_ms DESC;

SELECT p.tick, s.name, coalesce(extract_arg(s.arg_set_id, 'debug.detail'), extract_arg(s.arg_set_id, 'args.detail')) AS subject,
  round((min(p.started, s.ts + s.dur) - max(s.ts, p.prior_submit))/1e6, 2) AS overlap_ms
FROM picture_frames p
JOIN slice s ON s.ts < p.started AND s.ts + s.dur > p.prior_submit
WHERE p.submitted - p.prior_submit >= 50000000
  AND s.name GLOB 'sf.picture.admission.*' AND s.dur > 0
ORDER BY p.tick, overlap_ms DESC;

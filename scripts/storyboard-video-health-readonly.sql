-- Single read-only snapshot. Only storyboard work, no cancelled jobs or personal fields.
-- Attribute the original route from its frozen snapshot. Never coalesce unrelated
-- endpoints for a same-numbered group. The current catalog is informational only.
-- A completed archive is historical delivery evidence, not proof of live playback.
WITH scoped AS (
  SELECT t.id, t.model_id, t.status, t.billing_state, t.submission_error_code,
         t.provider_poll_failures, t.provider_last_polled_at, t.created_at,
         coalesce(t.billing_reserved_yuan,t.billing_price_yuan) AS possible_reserve,
         t.billing_state IN ('reserved','pending','usage_pending','quote_exceeded','billing_review') AS unsettled,
         nullif(trim(t.task_id_external),'') IS NOT NULL OR t.status='completed' AS accepted,
         t.status='completed' AND t.storyboard_archive_state IN ('completed','expired') AS archived,
         t.created_at >= now()-interval '7 days' AS recent,
         t.status IN ('pending','queued','processing','generating','finalizing','billing_pending') AS open_job,
         nullif(t.routing_snapshot->>'apiEndpoint','') AS origin,
         t.routing_snapshot->>'protocolType' AS frozen_protocol,
         coalesce(t.routing_snapshot#>>'{apiProtocolConfig,provider_group_id}',
                  t.routing_snapshot#>>'{apiProtocolConfig,channel_group}') AS frozen_group
    FROM public.video_tasks t
   WHERE t.task_label LIKE '分镜工作台%' AND t.status NOT IN ('cancelled','canceled')
     AND (t.created_at >= now()-interval '7 days'
          OR t.status IN ('pending','queued','processing','generating','finalizing','billing_pending')
          OR t.billing_state IN ('reserved','pending','usage_pending','quote_exceeded','billing_review'))
), observed AS (
  SELECT *, row_number() OVER (PARTITION BY model_id,origin,frozen_protocol,frozen_group ORDER BY created_at DESC,id DESC) AS position
    FROM scoped
), per_model AS (
  SELECT model_id, origin, frozen_protocol, frozen_group,
    count(*) FILTER (WHERE recent) AS orders_7d,
    count(*) FILTER (WHERE recent AND accepted) AS accepted_7d,
    count(*) FILTER (WHERE recent AND status IN ('failed','completed')) AS terminal_7d,
    count(*) FILTER (WHERE recent AND status='completed') AS completed_7d,
    count(*) FILTER (WHERE recent AND archived) AS delivered_7d,
    count(*) FILTER (WHERE recent AND status='failed') AS failed_7d,
    count(*) FILTER (WHERE recent AND position<=3 AND status='failed'
      AND submission_error_code IN ('CHANNEL_QUOTA_UNAVAILABLE','CHANNEL_AUTH_INVALID','MODEL_CHANNEL_UNAVAILABLE','CHANNEL_RATE_LIMITED')) AS last_three_channel_rejections,
    count(*) FILTER (WHERE recent AND position<=3 AND status='failed'
      AND submission_error_code IS DISTINCT FROM 'VIDEO_CONTENT_REJECTED') AS last_three_failures,
    count(*) FILTER (WHERE open_job AND created_at <= now()-interval '1 hour') AS open_over_hour,
    count(*) FILTER (WHERE open_job AND submission_error_code='VIDEO_SUBMIT_OUTCOME_UNKNOWN') AS unknown_acceptance,
    count(*) FILTER (WHERE billing_state IN ('quote_exceeded','billing_review')) AS review,
    count(*) FILTER (WHERE unsettled) AS unsettled_orders,
    count(*) FILTER (WHERE unsettled AND possible_reserve IS NULL) AS missing_amounts,
    sum(possible_reserve) FILTER (WHERE unsettled AND possible_reserve >= 0) AS unresolved_quote_yuan,
    max(floor(extract(epoch from now()-created_at)/60)) FILTER (WHERE open_job) AS oldest_open_minutes,
    max(floor(extract(epoch from now()-coalesce(provider_last_polled_at,created_at))/60)) FILTER (WHERE open_job) AS longest_poll_gap_minutes,
    max(provider_poll_failures) FILTER (WHERE open_job) AS read_failures
  FROM observed GROUP BY model_id, origin, frozen_protocol, frozen_group
), alerts AS (
  SELECT p.*, (SELECT count(DISTINCT q.model_id) FROM per_model q WHERE q.origin=p.origin AND q.frozen_group=p.frozen_group
      AND q.last_three_channel_rejections=3) AS impacted_in_group
  FROM per_model p
), labels AS (
  SELECT a.*, CASE WHEN frozen_protocol ~ '^[a-z0-9_]{1,60}$' THEN frozen_protocol ELSE 'unknown' END AS protocol,
    CASE WHEN frozen_group ~ '^(default|jimeng|[0-9]{1,6})$' THEN frozen_group END AS original_group,
    CASE WHEN coalesce(m.api_protocol_config->>'provider_group_id',m.api_protocol_config->>'channel_group') ~ '^(default|jimeng|[0-9]{1,6})$'
      THEN coalesce(m.api_protocol_config->>'provider_group_id',m.api_protocol_config->>'channel_group') END AS current_group
    FROM alerts a LEFT JOIN public.video_models m ON m.id=a.model_id
)
SELECT CASE WHEN model_id ~ '^[A-Za-z0-9_.-]{1,96}$' THEN model_id ELSE 'unmapped' END AS model,
       protocol,original_group,current_group,orders_7d,accepted_7d,terminal_7d,completed_7d,delivered_7d,failed_7d,
       round(100.0*accepted_7d/nullif(orders_7d,0),1) AS accepted_pct,
       round(100.0*terminal_7d/nullif(orders_7d,0),1) AS terminal_pct,
       round(100.0*delivered_7d/nullif(orders_7d,0),1) AS archived_pct,
       open_over_hour,unknown_acceptance,review,unsettled_orders,missing_amounts,unresolved_quote_yuan,
       oldest_open_minutes,longest_poll_gap_minutes,coalesce(read_failures,0) AS read_failures,
       concat_ws(',',CASE WHEN origin IS NOT NULL AND original_group IS NOT NULL AND last_three_channel_rejections=3
                            AND impacted_in_group>=2 THEN 'GROUP_CHECK' END,
                     CASE WHEN last_three_channel_rejections=3 THEN 'CHANNEL_REJECTED_3'
                          WHEN last_three_failures=3 THEN 'CHECK_FAILURES_3' END,
                     CASE WHEN read_failures>=5 THEN 'QUERY_INTERRUPTED' END,
                     CASE WHEN unknown_acceptance>0 THEN 'NO_REPLAY' END,
                     CASE WHEN review>0 THEN 'REVIEW_ONLY' END,
                     CASE WHEN open_over_hour>0 THEN 'LONG_WAIT' END) AS alerts
  FROM labels ORDER BY open_over_hour DESC,failed_7d DESC,orders_7d DESC,model;

BEGIN;

CREATE OR REPLACE FUNCTION public.request_storyboard_video_task_cancellation_atomic(
  p_user_id text,
  p_client_request_id text,
  p_task_id text,
  p_project_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id text := trim(coalesce(p_user_id, ''));
  v_request_id text := trim(coalesce(p_client_request_id, ''));
  v_task_id text := trim(coalesce(p_task_id, ''));
  v_project_id text := trim(coalesce(p_project_id, ''));
  v_task public.video_tasks%ROWTYPE;
  v_project_document jsonb;
  v_not_found jsonb := jsonb_build_object('status', 'not_found', 'cancellation_state', 'workspace_not_found', 'task_found', false);
BEGIN
  IF v_user_id = '' OR v_request_id !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$' THEN
    RAISE EXCEPTION 'VIDEO_CANCELLATION_INPUT_INVALID' USING ERRCODE = '22023';
  END IF;

  -- Match the original reservation and cancellation lock so the scope check
  -- and the cancellation fence observe the same task.
  PERFORM pg_advisory_xact_lock(hashtext(v_user_id), hashtext(v_request_id));
  SELECT * INTO v_task FROM public.video_tasks
   WHERE user_id::text = v_user_id AND client_request_id = v_request_id
   FOR UPDATE;

  IF FOUND THEN
    IF coalesce(v_task.task_label, '') NOT LIKE '分镜工作台%'
      OR (v_task_id <> '' AND v_task_id IS DISTINCT FROM v_task.id::text
          AND v_task_id IS DISTINCT FROM v_task.task_id_external) THEN
      RETURN v_not_found;
    END IF;
  ELSE
    -- Before the task row exists, a saved card must bind the scoped request.
    IF v_task_id <> '' OR v_request_id !~ '^sbw-video-[A-Za-z0-9-]+$'
      OR v_project_id !~ '^[A-Za-z0-9:_-]{8,160}$' THEN
      RETURN v_not_found;
    END IF;

    SELECT document INTO v_project_document FROM public.storyboard_projects
     WHERE id = v_project_id AND owner_id::text = v_user_id AND NOT deleted;
    IF NOT FOUND OR jsonb_typeof(v_project_document->'cards') IS DISTINCT FROM 'array' THEN
      RETURN v_not_found;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_project_document->'cards') AS card
       WHERE card->>'videoClientRequestId' = v_request_id
    ) THEN
      RETURN v_not_found;
    END IF;
  END IF;

  RETURN public.request_video_task_cancellation_atomic(v_user_id, v_request_id);
END;
$$;

REVOKE ALL ON FUNCTION public.request_storyboard_video_task_cancellation_atomic(text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_storyboard_video_task_cancellation_atomic(text,text,text,text) TO service_role;

COMMIT;

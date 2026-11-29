BEGIN;

CREATE FUNCTION public.request_video_page_task_cancellation_atomic(
  p_user_id text,
  p_client_request_id text,
  p_task_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id text := trim(coalesce(p_user_id, ''));
  v_request_id text := trim(coalesce(p_client_request_id, ''));
  v_task_id text := trim(coalesce(p_task_id, ''));
  v_task public.video_tasks%ROWTYPE;
  v_not_found jsonb := jsonb_build_object('status', 'not_found', 'cancellation_state', 'workspace_not_found', 'task_found', false);
BEGIN
  IF v_user_id = '' OR v_request_id !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$' THEN
    RAISE EXCEPTION 'VIDEO_CANCELLATION_INPUT_INVALID' USING ERRCODE = '22023';
  END IF;

  -- The existing reservation and cancellation functions use the same key.
  PERFORM pg_advisory_xact_lock(hashtext(v_user_id), hashtext(v_request_id));
  SELECT * INTO v_task FROM public.video_tasks
   WHERE user_id::text = v_user_id AND client_request_id = v_request_id
   FOR UPDATE;

  IF FOUND THEN
    IF (v_task_id <> '' AND v_task_id IS DISTINCT FROM v_task.id::text
          AND v_task_id IS DISTINCT FROM v_task.task_id_external)
      OR coalesce(v_task.task_label, '') LIKE '分镜工作台%'
      OR coalesce(v_task.task_label, '') LIKE 'digital-human:%'
      OR trim(coalesce(v_task.batch_id::text, '')) = 'manual-workflow'
      OR v_request_id ~* '^native_[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}_[0-8]$' THEN
      RETURN v_not_found;
    END IF;

    IF trim(coalesce(v_task.batch_id::text, '')) ~* '^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' THEN
      IF EXISTS (
        SELECT 1 FROM public.short_drama_projects
         WHERE id = trim(v_task.batch_id::text)::uuid AND user_id = v_user_id
      ) THEN
        RETURN v_not_found;
      END IF;
    END IF;
  ELSIF v_task_id <> '' OR v_request_id !~ '^video-[A-Za-z0-9]+(-[A-Za-z0-9]+)+$' THEN
    RETURN v_not_found;
  END IF;

  RETURN public.request_video_task_cancellation_atomic(v_user_id, v_request_id);
END;
$$;

REVOKE ALL ON FUNCTION public.request_video_page_task_cancellation_atomic(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_video_page_task_cancellation_atomic(text,text,text) TO service_role;

COMMIT;

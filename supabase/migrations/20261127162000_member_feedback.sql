BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE TABLE public.member_feedback (
  id uuid PRIMARY KEY,
  member_id varchar NOT NULL REFERENCES public.users(id),
  summary text NOT NULL CHECK (length(summary) BETWEEN 1 AND 2000),
  page_path text NOT NULL,
  reference_id text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','resolved')),
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX member_feedback_queue ON public.member_feedback (status, updated_at DESC, id);
CREATE INDEX member_feedback_owner ON public.member_feedback (member_id, updated_at DESC, id);

CREATE TABLE public.member_feedback_events (
  id uuid PRIMARY KEY,
  ticket_id uuid NOT NULL REFERENCES public.member_feedback(id),
  revision integer NOT NULL,
  actor_id varchar NOT NULL REFERENCES public.users(id),
  action text NOT NULL CHECK (action IN ('create','reply','reopen','resolve')),
  body text NOT NULL CHECK (length(body) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ticket_id, revision)
);
ALTER TABLE public.member_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_feedback_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_feedback, public.member_feedback_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.member_feedback, public.member_feedback_events TO service_role;

-- Only server routes can call this function. Reply permission is checked on each request.
CREATE FUNCTION public.apply_member_feedback(
  p_actor text, p_ticket uuid, p_event uuid, p_action text, p_body text,
  p_revision integer, p_path text, p_reference text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  ticket public.member_feedback%ROWTYPE;
  previous public.member_feedback_events%ROWTYPE;
  receipt jsonb;
BEGIN
  IF p_action NOT IN ('create','reply','resolve','reopen') OR p_actor IS NULL OR p_event IS NULL OR p_ticket IS NULL
     OR p_body IS NULL OR length(p_body)>2000 OR (p_action <> 'resolve' AND btrim(p_body)='') THEN
    RAISE EXCEPTION 'FEEDBACK_INVALID';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_ticket::text, 271620));
  SELECT * INTO ticket FROM public.member_feedback WHERE id=p_ticket FOR UPDATE;
  IF p_action <> 'create' AND (ticket.id IS NULL OR (p_action <> 'reply' AND ticket.member_id <> p_actor)) THEN
    RAISE EXCEPTION 'FEEDBACK_NOT_FOUND';
  END IF;
  SELECT * INTO previous FROM public.member_feedback_events WHERE id=p_event;
  IF FOUND THEN
    IF previous.ticket_id=p_ticket AND previous.actor_id=p_actor AND previous.action=p_action AND previous.body=p_body
       AND (p_action <> 'create' OR (ticket.page_path=p_path AND ticket.reference_id IS NOT DISTINCT FROM p_reference)) THEN
      RETURN p_ticket;
    END IF;
    RAISE EXCEPTION 'FEEDBACK_CONFLICT';
  END IF;
  IF p_action='create' THEN
    IF ticket.id IS NOT NULL THEN RAISE EXCEPTION 'FEEDBACK_CONFLICT'; END IF;
    INSERT INTO public.member_feedback(id,member_id,summary,page_path,reference_id)
      VALUES (p_ticket,p_actor,p_body,p_path,p_reference) RETURNING * INTO ticket;
  ELSE
    IF p_revision IS DISTINCT FROM ticket.revision OR
       (p_action='reply' AND ticket.status<>'open') OR
       (p_action IN ('resolve','reopen') AND ticket.status<>'answered') THEN
      RAISE EXCEPTION 'FEEDBACK_CONFLICT';
    END IF;
    UPDATE public.member_feedback SET status=CASE p_action WHEN 'reply' THEN 'answered'
      WHEN 'resolve' THEN 'resolved' ELSE 'open' END, revision=revision+1, updated_at=now()
      WHERE id=p_ticket RETURNING * INTO ticket;
  END IF;
  INSERT INTO public.member_feedback_events(id,ticket_id,revision,actor_id,action,body)
    VALUES (p_event,p_ticket,ticket.revision,p_actor,p_action,p_body);
  IF p_action='reply' THEN
    receipt := public.enqueue_user_notification_once(ticket.member_id,'feedback_reply','你的反馈有新回复',
      p_body,NULL,jsonb_build_object('feedback_id',p_ticket,'dedupe_key','feedback:' || p_event::text));
    IF (receipt->>'success') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'FEEDBACK_NOTICE_FAILED'; END IF;
  END IF;
  RETURN p_ticket;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_member_feedback(text,uuid,uuid,text,text,integer,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_member_feedback(text,uuid,uuid,text,text,integer,text,text) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;

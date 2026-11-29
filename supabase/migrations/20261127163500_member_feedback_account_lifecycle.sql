BEGIN;
SET LOCAL lock_timeout = '10s';

-- Member feedback belongs to the member. Removing a staff account must leave its earlier replies readable.
ALTER TABLE public.member_feedback
  DROP CONSTRAINT member_feedback_member_id_fkey,
  ADD CONSTRAINT member_feedback_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE public.member_feedback_events
  ALTER COLUMN actor_id DROP NOT NULL,
  DROP CONSTRAINT member_feedback_events_actor_id_fkey,
  DROP CONSTRAINT member_feedback_events_ticket_id_fkey,
  ADD CONSTRAINT member_feedback_events_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE SET NULL,
  ADD CONSTRAINT member_feedback_events_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.member_feedback(id) ON DELETE CASCADE;
COMMIT;

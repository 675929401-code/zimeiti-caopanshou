-- Stop accepting new queued jobs first and allow all claims to drain.
-- Never drop the job table while an unsent or unresolved job remains.
begin;
lock table public.workspace_video_dispatch in access exclusive mode;
do $$
begin
  if exists(select 1 from public.workspace_video_dispatch) then
    raise exception 'WORKSPACE_VIDEO_QUEUE_NOT_DRAINED';
  end if;
end $$;
drop function public.workspace_video_admin_v1(jsonb);
drop function public.advance_workspace_video_v1(text,uuid,text,int);
drop function public.claim_workspace_video_v1(int,boolean);
drop function public.enqueue_workspace_video_v1(jsonb,text,jsonb);
drop table public.workspace_video_dispatch;
notify pgrst,'reload schema';
commit;

BEGIN;
CREATE FUNCTION public.white_label_save_bound_partner(p_id uuid,p_revision integer,p_name text,p_contact text,p_phone text,p_note text,p_account text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE ids text[];
BEGIN
 IF nullif(trim(p_account),'') IS NOT NULL THEN
   SELECT array_agg(id::text) INTO ids FROM public.users WHERE role='student' AND is_active AND status IS DISTINCT FROM 'blocked'
     AND (id=p_account OR username=p_account OR phone=p_account OR lower(email)=lower(p_account));
   IF coalesce(cardinality(ids),0)<>1 THEN RAISE EXCEPTION 'MEMBER_ACCOUNT_NOT_UNIQUE'; END IF;
 ELSIF p_revision=0 THEN RAISE EXCEPTION 'MEMBER_ACCOUNT_REQUIRED'; END IF;
 IF p_revision=0 THEN INSERT INTO public.white_label_partners(id,name,contact,phone,note) VALUES(p_id,trim(p_name),p_contact,p_phone,p_note);
 ELSE
   UPDATE public.white_label_partners SET name=trim(p_name),contact=p_contact,phone=p_phone,note=p_note,revision=revision+1 WHERE id=p_id AND revision=p_revision;
   IF NOT FOUND THEN RAISE EXCEPTION 'REVISION_CONFLICT'; END IF;
 END IF;
 IF ids IS NOT NULL THEN INSERT INTO public.white_label_partner_operators(partner_id,user_id) VALUES(p_id,ids[1]) ON CONFLICT DO NOTHING; END IF;
 RETURN jsonb_build_object('id',p_id,'revision',p_revision+1);
END $$;
REVOKE ALL ON FUNCTION public.white_label_save_bound_partner(uuid,integer,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.white_label_save_bound_partner(uuid,integer,text,text,text,text,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;

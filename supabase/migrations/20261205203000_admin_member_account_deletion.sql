BEGIN;
SET LOCAL lock_timeout = '10s';

CREATE FUNCTION public.delete_member_account_atomic(p_actor_id text, p_member_id text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_level text;
  v_member_role text;
  v_member_status text;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_actor_id IS NULL OR p_member_id IS NULL OR p_actor_id = p_member_id THEN
    RETURN 'forbidden';
  END IF;

  SELECT p.admin_level INTO v_actor_level
  FROM public.admin_access_profiles p
  JOIN public.users u ON u.id = p.user_id
  WHERE p.user_id = p_actor_id AND p.is_active AND u.role = 'admin'
    AND u.is_active AND coalesce(u.status, 'active') = 'active'
    AND (p.admin_level = 'super_admin' OR p.permission_keys ? 'members.delete');

  IF NOT FOUND THEN
    RETURN 'forbidden';
  END IF;

  SELECT role, status INTO v_member_role, v_member_status
  FROM public.users WHERE id = p_member_id
  FOR UPDATE;

  IF NOT FOUND OR v_member_status = 'retired_fixture' THEN
    RETURN 'not_found';
  END IF;
  IF v_member_role = 'admin' THEN
    RETURN 'protected_admin';
  END IF;
  IF v_member_status = 'deleted' THEN
    RETURN 'already_deleted';
  END IF;

  -- Keep the stable owner ID and balances for in-flight and historical settlement.
  -- Clearing the login fields also releases the original identifiers via their trigger.
  UPDATE public.users
  SET username = gen_random_uuid()::text,
      display_name = '已删除账号',
      email = NULL,
      phone = NULL,
      password_hash = '',
      session_id = NULL,
      is_active = false,
      status = 'deleted',
      voice_clone_authorized = false,
      updated_at = v_now
  WHERE id = p_member_id;

  UPDATE public.user_auth_sessions
  SET revoked_at = v_now, revoke_reason = 'member_deleted'
  WHERE user_id = p_member_id AND revoked_at IS NULL;

  PERFORM public.append_admin_governance_audit(
    p_actor_id, v_actor_level, p_member_id, 'members.delete', 'member_delete',
    'success', 'account_deleted', 'member', '/api/admin/users', 'DELETE',
    NULL, NULL, NULL
  );

  RETURN 'deleted';
END;
$$;

REVOKE ALL ON FUNCTION public.delete_member_account_atomic(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_member_account_atomic(text, text) TO service_role;

CREATE FUNCTION public.guard_deleted_member_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.status = 'deleted' AND (
    NEW.status IS DISTINCT FROM OLD.status OR NEW.role IS DISTINCT FROM OLD.role
    OR NEW.is_active OR NEW.session_id IS NOT NULL
    OR NEW.username IS DISTINCT FROM OLD.username
    OR NEW.display_name IS DISTINCT FROM OLD.display_name
    OR NEW.phone IS NOT NULL OR NEW.email IS NOT NULL OR NEW.password_hash <> ''
    OR NEW.voice_clone_authorized
  ) THEN
    RAISE EXCEPTION 'MEMBER_DELETED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_guard_deleted_member_identity
BEFORE UPDATE OF status, role, is_active, session_id, username, display_name, phone, email, password_hash, voice_clone_authorized
ON public.users FOR EACH ROW EXECUTE FUNCTION public.guard_deleted_member_identity();

NOTIFY pgrst, 'reload schema';
COMMIT;

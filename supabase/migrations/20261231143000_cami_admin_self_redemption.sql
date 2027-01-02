BEGIN;
SET LOCAL lock_timeout = '10s';

-- Change only the card redemption RPC. The general member-management functions
-- must continue to reject administrators as manual activation targets.
DO $migration$
DECLARE
  original text := pg_get_functiondef('public.redeem_cami_membership_atomic(text,text,text)'::regprocedure);
  revised text := original;
  guard_before constant text := $old$  IF v_user.role = 'admin' THEN
    RETURN jsonb_build_object('success', false, 'code', 'CAMI_REDEEM_ADMIN_WALLET_ONLY');
  END IF;
  IF coalesce(v_user.member_status, 'inactive') IN ('active', 'expired') OR EXISTS (
    SELECT 1 FROM public.member_first_formal_observations WHERE user_id = p_user_id
  ) THEN$old$;
  guard_after constant text := $new$  IF v_user.role = 'admin' AND v_card.profile_key IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'CAMI_REDEEM_ADMIN_SNAPSHOT_REQUIRED');
  END IF;
  IF v_user.role IS DISTINCT FROM 'admin' AND (
    coalesce(v_user.member_status, 'inactive') IN ('active', 'expired') OR EXISTS (
      SELECT 1 FROM public.member_first_formal_observations WHERE user_id = p_user_id
    )
  ) THEN$new$;
  card_guard constant text := $old$  IF coalesce(v_card.is_used, false) THEN$old$;
  permission_start constant text := $old$    v_permission := public.set_member_permissions_atomic($old$;
  activation_start constant text := $old$    v_activation := public.set_member_activation_state_atomic($old$;
  activation_end constant text := $old$    v_record_id := nullif(v_activation ->> 'invitation_record_id', '');

    IF coalesce(v_card.duration_days, 0) = 0 THEN$old$;
  note_before constant text := $old$'学员一键兑换管理员绑定的会员激活卡', v_actor_id,$old$;
  notice_before constant text := $old$'激活卡兑换成功。%s%s功能权限已经生效；如存在邀请关系，邀请人的正式会员奖励将由管理员另行决定。'$old$;
  anchor text;
BEGIN
  FOREACH anchor IN ARRAY ARRAY[guard_before,card_guard,permission_start,activation_start,activation_end,note_before,notice_before] LOOP
    IF cardinality(string_to_array(original, anchor)) <> 2 THEN
      RAISE EXCEPTION 'CAMI_SELF_REDEMPTION_BASELINE_CHANGED';
    END IF;
  END LOOP;
  -- Stock redemption is bound to the exact selected row even if older codes
  -- have the same normalized representation. A key alone never grants access.
  revised := replace(revised, card_guard, $new$  IF v_key LIKE 'cami-admin:%' AND (
    v_user.role IS DISTINCT FROM 'admin' OR v_key <> 'cami-admin:' || v_card.id::text
  ) THEN
    RETURN jsonb_build_object('success', false, 'code', 'CAMI_REDEEM_KEY_INVALID');
  END IF;
$new$ || card_guard);
  revised := replace(revised, guard_before, guard_after);

  -- Keep an existing administrator's navigation grants intact. A newly created
  -- account without a member projection initializes it from the verified card.
  revised := replace(revised, permission_start, $new$    IF v_user.role = 'admin' AND v_current_revision > 0 THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.member_permission_assignments a
        WHERE a.user_id = p_user_id AND a.revision = v_current_revision
          AND public.member_permission_checksum_is_valid(a.checksum, a.user_id,
            a.feature_navigation_keys, a.agent_navigation_keys, a.revision)
      ) THEN
        RETURN jsonb_build_object('success', false, 'code', 'CAMI_REDEEM_PERMISSION_INVALID');
      END IF;
      v_permission := jsonb_build_object('success', true, 'revision', v_current_revision);
    ELSE
$new$ || permission_start);
  revised := replace(revised, activation_start, $new$    END IF;

    IF v_user.role = 'admin' THEN
      -- Keep the activation audit, without creating any invitation eligibility.
      UPDATE public.users SET member_status = 'active', updated_at = v_now WHERE id = p_user_id;
      INSERT INTO public.member_activation_events (
        admin_id, user_id, member_status, activation_method, activation_reference,
        activation_note, idempotency_key, created_at
      ) VALUES (
        v_user_uuid, v_user_uuid, 'active', 'cami', v_card.id::text,
        '管理员自兑会员激活卡', 'cami-activation:' || v_card.id::text, v_now
      );
    ELSE
$new$ || activation_start);
  revised := replace(revised, activation_end, $new$    v_record_id := nullif(v_activation ->> 'invitation_record_id', '');
    END IF;

    IF coalesce(v_card.duration_days, 0) = 0 OR (
      v_user.role = 'admin' AND v_user.member_status = 'active' AND v_user.member_expires_at IS NULL
    ) THEN$new$);
  revised := replace(revised, note_before, $new$CASE WHEN v_user.role = 'admin' THEN '管理员自兑会员激活卡'
        ELSE '学员兑换会员激活卡' END, v_actor_id,$new$);
  revised := replace(revised, notice_before, $new$CASE WHEN v_user.role = 'admin' THEN '激活卡兑换成功。%s%s管理员权限不变。'
        ELSE $new$ || notice_before || ' END');
  -- PostgreSQL treats # as a literal, so the old receipt rounded the amount.
  revised := replace(revised, $old$trim(to_char(v_card.credits, 'FM999999999990.######'))$old$, 'trim_scale(v_card.credits)::text');
  revised := replace(revised, $old$trim(to_char(v_card.credits, 'FM999999999999990.######'))$old$, 'trim_scale(v_card.credits)::text');
  EXECUTE revised;
END
$migration$;

COMMENT ON FUNCTION public.redeem_cami_membership_atomic(text,text,text)
IS 'Universal wallet cards, first member activation, and admin self-redemption of verified membership snapshots without changing administrator authority or invitation eligibility.';
NOTIFY pgrst, 'reload schema';
COMMIT;

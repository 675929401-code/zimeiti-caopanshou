-- Keep internal model, prompt and workspace configuration with the platform owner.
UPDATE public.admin_permission_catalog
SET is_delegable = false, dependency_keys = '[]'::jsonb, updated_at = now()
WHERE permission_key IN ('prompts.view', 'prompts.edit', 'internal_tools.manage', 'models.view', 'models.manage')
  AND (is_delegable IS DISTINCT FROM false OR dependency_keys IS DISTINCT FROM '[]'::jsonb);

UPDATE public.admin_permission_catalog
SET risk_level = 'sensitive', step_up_required = true,
    description = '验证管理员密码后查看余额、充值、消费、支付和对账记录。',
    updated_at = now()
WHERE permission_key = 'billing.view'
  AND (risk_level IS DISTINCT FROM 'sensitive' OR step_up_required IS DISTINCT FROM true
       OR description IS DISTINCT FROM '验证管理员密码后查看余额、充值、消费、支付和对账记录。');

SELECT set_config('app.admin_governance_write', 'on', true);

WITH affected AS MATERIALIZED (
  SELECT user_id, permission_keys AS old_keys,
         public.normalize_delegable_admin_permission_keys(permission_keys) AS new_keys
  FROM public.admin_access_profiles
  WHERE admin_level = 'admin'
    AND permission_keys ?| ARRAY['prompts.view', 'prompts.edit', 'internal_tools.manage', 'models.view', 'models.manage']
    AND checksum = public.admin_access_checksum(user_id, admin_level, permission_keys, revision, is_active)
  FOR UPDATE
), updated AS (
  UPDATE public.admin_access_profiles AS profile
  SET permission_keys = affected.new_keys,
      revision = profile.revision + 1,
      checksum = public.admin_access_checksum(profile.user_id, profile.admin_level, affected.new_keys, profile.revision + 1, profile.is_active),
      updated_at = now()
  FROM affected
  WHERE profile.user_id = affected.user_id
  RETURNING profile.user_id, profile.revision, affected.old_keys, affected.new_keys
), revoked AS (
  UPDATE public.admin_step_up_sessions AS session
  SET revoked_at = now()
  FROM updated
  WHERE session.actor_id = updated.user_id AND session.revoked_at IS NULL
)
INSERT INTO public.admin_governance_audit(actor_level,target_user_id,permission_key,action,result,reason_code,resource,metadata)
SELECT 'system', user_id, 'admin.accounts.manage', 'admin_core_configuration_grants_restricted', 'success',
       'CORE_CONFIGURATION_OWNER_ONLY', 'admin_access_profile',
       jsonb_build_object('revision', revision, 'old_permission_keys', old_keys, 'new_permission_keys', new_keys)
FROM updated;

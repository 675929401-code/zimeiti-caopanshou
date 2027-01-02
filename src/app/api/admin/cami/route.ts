import { NextRequest, NextResponse } from 'next/server';
import {
  normalizeAllowedAgentCategoryIds,
  normalizeAllowedAgentNavigationKeys,
  resolveAllowedAgentNavigationKeys,
} from '@/lib/agent-category-access';
import { getTokenFromHeaders } from '@/lib/auth';
import { verifyAdminToken } from "@/lib/admin-auth";
import { randomBytes } from 'crypto';
import { getAccountGovernanceInfo } from '@/lib/account-governance';
import { hasAdminPermissionRequirement } from '@/lib/admin-governance';
import {
  ADMIN_CAMI_ASSIGNMENT_REAUTH_HEADER,
  verifyAdminCamiAssignmentReauth,
} from '@/lib/admin-user-delete-reauth';
import { normalizeFeatureNavigationKeys } from '@/lib/member-permissions';
import { parseCamiAmount } from '@/lib/cami-amount';
import {
  authorizeAdminCapability,
  readAdminAccessSnapshot,
  readAdminStepUpSnapshot,
  type AdminAccessSnapshot,
} from '@/lib/server/admin-governance-authority';
import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { readAgentPermissionLabels } from '@/lib/server/member-entitlement-resource-catalog';

async function requireAdmin(request: NextRequest) {
  const token = getTokenFromHeaders(request.headers);
  if (!token) return null;
  const payload = await verifyAdminToken(token);
  if (!payload || payload.role !== 'admin') return null;
  return payload;
}

type CamiAdditionalAuthorization =
  | { ok: true; access: AdminAccessSnapshot }
  | { ok: false; response: NextResponse };

async function requireAdditionalCamiPermissions(
  adminId: string,
  requiredPermissionKeys: readonly string[],
): Promise<CamiAdditionalAuthorization> {
  const access = await readAdminAccessSnapshot(adminId);
  if (access.authorityStatus !== 'ready' || !access.integrityValid) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: '后台授权档案暂不可用，本次操作未放行', code: 'ADMIN_AUTHORITY_NOT_READY' },
        { status: 503 },
      ),
    };
  }
  if (!hasAdminPermissionRequirement(access.permissionKeys, requiredPermissionKeys)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: '当前管理员无权执行此操作', code: 'ADMIN_PERMISSION_DENIED' },
        { status: 403 },
      ),
    };
  }
  return { ok: true, access };
}

function generateCamiCode(prefix: string = 'AH'): string {
  // 更复杂的卡密生成算法：
  // 1. 更大字符集（去掉易混淆的 I/O/0/1，加入小写字母增加熵）
  // 2. 更长格式：XX-XXXX-XXXX-XXXX-XXXX-XX（前缀2 + 4段4字符 + 校验2字符 = 24字符含分隔符）
  // 3. 校验位：最后2字符是前面所有字符的 CRC8 校验，防止输错
  const upperChars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const lowerChars = 'abcdefghjkmnpqrstuvwxyz';
  const allChars = upperChars + lowerChars;

  let code = prefix + '-';
  let payload = prefix;
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      const ch = allChars[randomBytes(1)[0] % allChars.length];
      code += ch;
      payload += ch;
    }
    if (i < 3) code += '-';
  }

  // 计算 CRC8 校验位（2个字符）
  let crc = 0;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i);
    for (let j = 0; j < 8; j++) {
      if (crc & 0x80) {
        crc = ((crc << 1) ^ 0x07) & 0xFF;
      } else {
        crc = (crc << 1) & 0xFF;
      }
    }
  }
  code += '-' + upperChars[Math.floor(crc / upperChars.length)] + upperChars[crc % upperChars.length];

  return code;
}

// 直接使用 REST API 操作 cami_codes 表（绕过 supabase-js schema cache 问题）
async function camiRestApi(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: Record<string, unknown>
): Promise<{ data: unknown; error: string | null }> {
  // 🔒 安全修复：不再硬编码密钥，仅从环境变量读取
  const supabaseUrl = process.env.COZE_SUPABASE_URL;
  const supabaseKey = process.env.COZE_SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) {
    return { data: null, error: "数据库配置缺失，请联系管理员" };
  }

  const headers: Record<string, string> = {
    'apikey': supabaseKey,
    'Authorization': `Bearer ${supabaseKey}`,
    'Content-Type': 'application/json',
    'Prefer': 'return=representation',
  };

  const url = `${supabaseUrl}/rest/v1/${path}`;
  const fetchOptions: RequestInit = { method, headers };

  if (body && (method === 'POST' || method === 'PATCH')) {
    fetchOptions.body = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, fetchOptions);
    const text = await response.text();

    if (!response.ok) {
      // If schema cache miss, try with reload header
      if (text.includes('schema cache')) {
        headers['Prefer'] = 'schema-cache-reload,return=representation';
        const retryResponse = await fetch(url, { method, headers, body: fetchOptions.body });
        const retryText = await retryResponse.text();
        if (!retryResponse.ok) {
          return { data: null, error: retryText };
        }
        try {
          return { data: JSON.parse(retryText), error: null };
        } catch {
          return { data: retryText, error: null };
        }
      }
      return { data: null, error: text };
    }

    try {
      return { data: JSON.parse(text), error: null };
    } catch {
      return { data: text || null, error: null };
    }
  } catch (err) {
    return { data: null, error: (err as Error).message };
  }
}

// GET /api/admin/cami - 查询卡密列表
import { observedOperation } from "@/lib/server/observed-operation";

export async function GET(request: NextRequest) {
  return observedOperation(request, "admin.cami.get", handleGET);
}

async function handleGET(request: NextRequest) {
  const admin = await requireAdmin(request);
  if (!admin) return NextResponse.json({ error: '无权限' }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const memberId = searchParams.get('member_id')?.trim() || '';
  if (memberId) {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(memberId)) {
      return NextResponse.json({ error: '学员账号无效' }, { status: 400 });
    }
    const authorization = await requireAdditionalCamiPermissions(admin.userId, ['members.view', 'packages.manage']);
    if (!authorization.ok) return authorization.response;
    const canViewBilling = hasAdminPermissionRequirement(authorization.access.permissionKeys, 'billing.view')
      && (await readAdminStepUpSnapshot(request, admin.userId, 'billing.view')).status === 'ready';
    const database = getSupabaseAdminClient();
    const paymentResultPromise = canViewBilling
      ? database
        .from('offline_payment_receipts')
        .select('id,status,business_type,amount,paid_at,payment_channel')
        .eq('user_id', memberId)
        .order('paid_at', { ascending: false })
        .limit(20)
      : Promise.resolve(null);
    const [userResult, packageResult, pendingCardResult, recentCardResult, invitationResult, paymentResult] = await Promise.all([
      database
        .from('users')
        .select('id,username,display_name,phone,email,member_status,member_expires_at,created_at,last_sign_in_at,role,status,is_active')
        .eq('id', memberId)
        .maybeSingle(),
      database
        .from('member_package_assignments')
        .select('id,package_name,membership_status,member_expires_at,profile_key,profile_version,created_at,notification_id')
        .eq('user_id', memberId)
        .order('created_at', { ascending: false })
        .limit(20),
      database
        .from('cami_codes')
        .select('id,plan_name,profile_key,profile_version,assigned_at,expires_at')
        .eq('assigned_to', memberId)
        .eq('is_used', false)
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
        .order('assigned_at', { ascending: false })
        .limit(10),
      database
        .from('cami_codes')
        .select('id,plan_name,assigned_at,used_at,expires_at,is_used')
        .or(`assigned_to.eq.${memberId},used_by.eq.${memberId}`)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(20),
      database
        .from('invitation_records')
        .select('id,inviter_id,invited_at,invitee_activated,activated_at')
        .eq('invitee_id', memberId)
        .order('invited_at', { ascending: false })
        .limit(1),
      paymentResultPromise,
    ]);
    if (userResult.error) return NextResponse.json({ error: '暂时无法读取学员状态' }, { status: 503 });
    if (!userResult.data || userResult.data.role === 'admin') return NextResponse.json({ error: '学员不存在' }, { status: 404 });
    if (packageResult.error || pendingCardResult.error || recentCardResult.error || invitationResult.error || paymentResult?.error) {
      return NextResponse.json({ error: '学员套餐闭环数据暂不可用' }, { status: 503 });
    }
    const packages = (packageResult.data || []) as Array<{
      id: string;
      package_name?: string | null;
      membership_status?: string | null;
      member_expires_at?: string | null;
      profile_key?: string | null;
      profile_version?: number | null;
      created_at?: string | null;
      notification_id?: string | null;
    }>;
    const payments = (paymentResult?.data || []) as Array<{
      id: string;
      status?: string | null;
      business_type?: string | null;
      amount?: number | null;
      paid_at?: string | null;
      payment_channel?: string | null;
    }>;
    const confirmedTuition = payments.find((receipt) => receipt.status === 'confirmed' && receipt.business_type === 'membership_tuition') || null;
    const trialAssignment = packages.find((assignment) => assignment.membership_status === 'trial') || null;
    return NextResponse.json({
      member: userResult.data,
      packageState: {
        current: packages[0] || null,
        trialDelivered: Boolean(trialAssignment),
        trialAssignment,
        pendingCards: pendingCardResult.data || [],
        recentCards: recentCardResult.data || [],
        invitation: invitationResult.data?.[0] || null,
        ...(canViewBilling ? { confirmedOfflinePayment: confirmedTuition } : {}),
      },
    }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
  }
  const page = Number(searchParams.get('page') || 1);
  const size = Number(searchParams.get('size') || 20);
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(size) || size < 1 || size > 100) {
    return NextResponse.json({ error: '卡密分页参数无效' }, { status: 400 });
  }
  const batchId = searchParams.get('batch_id');
  const cardId = searchParams.get('card_id');
  if (cardId !== null && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(cardId)) {
    return NextResponse.json({ error: '卡密记录无效' }, { status: 400 });
  }
  const isUsed = searchParams.get('is_used');

  const view = searchParams.get('view');
  const filter = searchParams.get('status') || 'all';
  const reveal = searchParams.get('reveal') === '1';
  if (reveal && !cardId && !view) return NextResponse.json({ error: '请选择要显示的库存卡密' }, { status: 400 });
  if (!['all', 'available', 'pending', 'redeemed', 'expired'].includes(filter)
      || (view !== null && !['stock', 'assignable'].includes(view))
      || (isUsed !== null && !['', 'true', 'false'].includes(isUsed))) {
    return NextResponse.json({ error: '卡密筛选参数无效' }, { status: 400 });
  }
  if (reveal) {
    const disclosure = await authorizeAdminCapability(request, 'cards.manage', {
      operation: 'cami_inventory_reveal',
      requireStepUp: true,
    });
    if (!disclosure.ok) return disclosure.response;
    const packages = await requireAdditionalCamiPermissions(admin.userId, ["packages.manage"]);
    if (!packages.ok) return packages.response;
  }
  const checkedAt = new Date();
  const expiryCondition = 'expires_at.is.null,expires_at.gt.' + checkedAt.toISOString();
  const db = getSupabaseAdminClient();
  let list = db.from('cami_codes').select('*', { count: 'exact' });
  if (batchId) list = list.eq('batch_id', batchId);
  if (cardId) list = list.eq('id', cardId);
  if (isUsed !== null && isUsed !== '') list = list.eq('is_used', isUsed === 'true');
  if (view === 'stock' || view === 'assignable') {
    list = list.eq('is_used', false).is('assigned_to', null).or(expiryCondition);
  }

  if (filter === 'available' && !view) list = list.eq('is_used', false).is('assigned_to', null).or(expiryCondition);
  if (filter === 'pending') list = list.eq('is_used', false).not('assigned_to', 'is', null).or(expiryCondition);
  if (filter === 'redeemed') list = list.eq('is_used', true);
  if (filter === 'expired') list = list.eq('is_used', false).lte('expires_at', checkedAt.toISOString());

  if (view === 'assignable') {
    list = list.not('profile_key', 'is', null).gt('profile_version', 0).not('feature_navigation_keys', 'is', null);
  }

  const [dataResult, categoriesResult, agentsResult] = await Promise.all([
    list.order('created_at', { ascending: false }).order('id', { ascending: false }).range((page - 1) * size, page * size - 1),
    camiRestApi('GET', 'categories?select=id,name,independent_member_access'),
    camiRestApi('GET', 'agents?select=id,name,category&deleted_at=is.null'),
  ]);

  if (dataResult.error) return NextResponse.json({ error: '卡密列表读取失败' }, { status: 503 });

  const legacyCategories = Array.isArray(categoriesResult.data)
    ? categoriesResult.data as Array<{ id: string; name: string; independent_member_access?: boolean }>
    : [];
  const agents = Array.isArray(agentsResult.data)
    ? agentsResult.data as Array<{ id: string; name: string; category: string | null }>
    : [];
  const rawCodes: unknown[] = Array.isArray(dataResult.data) ? dataResult.data : [];
  const codes = rawCodes.map(rawCode => {
    const code = rawCode as Record<string, unknown>;
    const storedGrants = normalizeAllowedAgentCategoryIds(code.allowed_categories);
    const stableGrants = normalizeAllowedAgentNavigationKeys(storedGrants);
    const resolvedGrants = resolveAllowedAgentNavigationKeys(storedGrants, legacyCategories, agents);
    const containsLegacyGrant = storedGrants.length > stableGrants.length;
    const permissionStatus = storedGrants.length === 0
      ? 'none'
      : resolvedGrants.length === 0
        ? 'legacy-unresolved'
        : containsLegacyGrant
          ? 'legacy-resolved'
          : 'stable';

    const expired = typeof code.expires_at === 'string' && Date.parse(code.expires_at) <= checkedAt.getTime();
    const availableForCopy = !code.is_used && !code.assigned_to && !expired;
    const canCopy = reveal && availableForCopy;
    return {
      ...code,
      code: canCopy ? code.code : String(code.code || '').replace(/[A-Za-z0-9]/gu, '•'),
      can_copy: canCopy,
      available_for_copy: availableForCopy,
      allowed_categories: resolvedGrants.length > 0 ? resolvedGrants : null,
      allowed_categories_status: permissionStatus,
    };
  });
  const total = dataResult.count ?? 0;
  const labels = await readAgentPermissionLabels([...new Set(codes.flatMap(code => code.allowed_categories || []))]);

  return NextResponse.json({
    codes: codes.map(code => ({
      ...code,
      allowed_category_names: (code.allowed_categories || []).map(key => labels.get(key) || "历史分类"),
    })),
    total,
    page,
    size,
  }, { headers: { "Cache-Control": "private, no-store", Vary: "Authorization, Cookie" } });
}

// POST /api/admin/cami - 批量生成卡密
export async function POST(request: NextRequest) {
  return observedOperation(request, "admin.cami.post", handlePOST);
}

async function handlePOST(request: NextRequest) {
  const admin = await requireAdmin(request);
  if (!admin) return NextResponse.json({ error: '无权限' }, { status: 403 });
  const authorization = await requireAdditionalCamiPermissions(admin.userId, ['packages.manage']);
  if (!authorization.ok) return authorization.response;

  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: '卡密参数无效' }, { status: 400 });
  }
  const { count = 1, profileKey = '', profileVersion = 0, expires_days = 0, prefix = 'AH', kind = 'membership' } = body;
  const numericCount = Number(count);
  const numericExpiry = Number(expires_days);
  const codePrefix = typeof prefix === 'string' ? prefix.trim().toUpperCase() : '';
  if (!/^[A-Z0-9]{2,8}$/u.test(codePrefix)) {
    return NextResponse.json({ error: '卡密前缀须为 2–8 位字母或数字' }, { status: 400 });
  }
  if (!Number.isInteger(numericCount) || numericCount < 1 || numericCount > 500) {
    return NextResponse.json({ error: '数量须在 1–500 之间' }, { status: 400 });
  }
  if (!Number.isInteger(numericExpiry) || numericExpiry < 0 || numericExpiry > 36500) {
    return NextResponse.json({ error: '卡密有效期无效' }, { status: 400 });
  }
  if (kind !== 'membership' && kind !== 'recharge') {
    return NextResponse.json({ error: '请选择卡密类型' }, { status: 400 });
  }

  const customAmounts = kind === 'membership' && (body.cashAmount !== undefined || body.credits !== undefined);
  if (kind === 'recharge' || customAmounts) {
    const wallet = await authorizeAdminCapability(request, 'wallet.adjust', {
      operation: 'cami_wallet_amount', requireStepUp: true,
    });
    if (!wallet.ok) return wallet.response;
  }
  const cash = body.cashAmount === undefined ? undefined : parseCamiAmount(body.cashAmount, 2);
  const credits = body.credits === undefined ? undefined : parseCamiAmount(body.credits, 6);
  if (cash === null || credits === null) {
    return NextResponse.json({ error: '请检查到账金额和积分。现金最多两位小数，积分最多六位小数。' }, { status: 400 });
  }

  const recharge = kind === 'recharge';
  const normalizedProfileKey = typeof profileKey === 'string' ? profileKey.trim().toLowerCase() : '';
  const numericProfileVersion = Number(profileVersion);
  let card = {
    card_kind: kind,
    amounts_customized: customAmounts,
    credits: credits ?? 0,
    cash_balance: cash ?? 0,
    duration_days: 0,
    plan_name: '钱包充值卡',
    allowed_categories: null as string[] | null,
    feature_navigation_keys: [] as string[],
    profile_key: null as string | null,
    profile_version: null as number | null,
  };

  if (recharge) {
    if ((cash ?? 0) === 0 && (credits ?? 0) === 0) {
      return NextResponse.json({ error: '请输入大于零的现金金额或积分' }, { status: 400 });
    }
    if (normalizedProfileKey || numericProfileVersion !== 0) {
      return NextResponse.json({ error: '充值卡无需选择权益模板' }, { status: 400 });
    }
  } else {
    if (!/^[a-z][a-z0-9_]{2,63}$/u.test(normalizedProfileKey) || !Number.isInteger(numericProfileVersion) || numericProfileVersion <= 0) {
      return NextResponse.json({ error: '请选择正式会员或超级 VIP 权益模板' }, { status: 400 });
    }
    const { data: profile, error: profileError } = await getSupabaseAdminClient()
      .from('member_permission_profiles')
      .select('name,membership_status,duration_days,credits,cash_amount,feature_navigation_keys,agent_navigation_keys')
      .eq('profile_key', normalizedProfileKey)
      .eq('version', numericProfileVersion)
      .eq('is_active', true)
      .eq('is_selectable', true)
      .maybeSingle();
    if (profileError) return NextResponse.json({ error: '权益模板暂时无法读取' }, { status: 503 });
    if (!profile || profile.membership_status !== 'active') {
      return NextResponse.json({ error: '请选择可用的正式会员或超级 VIP 权益模板' }, { status: 400 });
    }
    const navigationKeys = normalizeAllowedAgentNavigationKeys(profile.agent_navigation_keys);
    card = {
      ...card,
      credits: credits ?? Number(profile.credits || 0),
      cash_balance: cash ?? Number(profile.cash_amount || 0),
      duration_days: Number(profile.duration_days || 0),
      plan_name: profile.name,
      allowed_categories: navigationKeys.length ? navigationKeys : null,
      feature_navigation_keys: normalizeFeatureNavigationKeys(profile.feature_navigation_keys),
      profile_key: normalizedProfileKey,
      profile_version: numericProfileVersion,
    };
  }

  const batchId = 'BATCH-' + Date.now() + '-' + randomBytes(8).toString('hex').toUpperCase();
  const expiresAt = numericExpiry > 0 ? new Date(Date.now() + numericExpiry * 24 * 60 * 60 * 1000).toISOString() : null;
  const codes = Array.from({ length: numericCount }, () => ({
    ...card, code: generateCamiCode(codePrefix), batch_id: batchId, expires_at: expiresAt, created_by: admin.userId,
  }));

  const { data, error } = await camiRestApi('POST', 'cami_codes', codes as unknown as Record<string, unknown>);
  if (error) return NextResponse.json({ error: '生成结果未确认，请先刷新库存核对，再决定是否重新生成。' }, { status: 503 });

  const insertedCodes = Array.isArray(data) ? data : [];
  if (insertedCodes.length !== numericCount) {
    return NextResponse.json({ error: '未收到完整库存回执，请刷新卡密列表核对。' }, { status: 503 });
  }
  return NextResponse.json({
    success: true,
    batch_id: batchId,
    created: insertedCodes.length,
    codes: insertedCodes.map((c: Record<string, unknown>) => c.code),
    cardIds: insertedCodes.map((c: Record<string, unknown>) => c.id),
    kind,
    package: {
      profileKey: card.profile_key,
      profileVersion: card.profile_version,
      name: card.plan_name,
      durationDays: card.duration_days,
      credits: card.credits,
      cashAmount: card.cash_balance,
      featureNavigationKeys: card.feature_navigation_keys,
      agentNavigationKeys: card.allowed_categories ?? [],
    },
  });
}

// PATCH /api/admin/cami - bind one unused membership card to one learner and
// push it to that learner's account notification center.
export async function PATCH(request: NextRequest) {
  return observedOperation(request, "admin.cami.patch", handlePATCH);
}

async function handlePATCH(request: NextRequest) {
  const admin = await requireAdmin(request);
  if (!admin?.userId) return NextResponse.json({ error: '无权限' }, { status: 403 });
  const authorization = await requireAdditionalCamiPermissions(admin.userId, ['members.view', 'packages.manage']);
  if (!authorization.ok) return authorization.response;
  const reauthToken = request.headers.get(ADMIN_CAMI_ASSIGNMENT_REAUTH_HEADER);
  if (!(await verifyAdminCamiAssignmentReauth(reauthToken, admin))) {
    return NextResponse.json({ error: '管理员密码验证已失效，请重新验证后推送', code: 'CAMI_ASSIGNMENT_REAUTH_REQUIRED' }, { status: 401 });
  }
  const body = await request.json() as Record<string, unknown>;
  const cardId = typeof body.cardId === 'string' ? body.cardId.trim() : '';
  const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
  const key = String(request.headers.get('idempotency-key') || body.idempotencyKey || '').trim();
  if (!cardId || !userId || !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,179}$/u.test(key)) {
    return NextResponse.json({ error: '卡密、学员或操作编号无效' }, { status: 400 });
  }

  const database = getSupabaseAdminClient();
  const { data: target, error: targetError } = await database
    .from('users')
    .select('username, display_name, phone, email, role, status, is_active, member_status, last_sign_in_at, allowed_categories')
    .eq('id', userId)
    .maybeSingle();
  if (targetError) return NextResponse.json({ error: '暂时无法读取学员' }, { status: 503 });
  if (!target || target.role === 'admin') return NextResponse.json({ error: '学员不存在' }, { status: 404 });
  if (getAccountGovernanceInfo(target).isFixture) {
    return NextResponse.json({ error: '测试/验收账号禁止接收正式会员卡密' }, { status: 400 });
  }

  const [cardResult, pendingCardsResult, currentPackageResult] = await Promise.all([
    database
      .from('cami_codes')
      .select('id,plan_name,duration_days,is_used,assigned_to,profile_key,profile_version,feature_navigation_keys,allowed_categories')
      .eq('id', cardId)
      .maybeSingle(),
    database
      .from('cami_codes')
      .select('id,plan_name,assigned_at')
      .eq('assigned_to', userId)
      .eq('is_used', false)
      .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
      .neq('id', cardId)
      .limit(1),
    database
      .from('member_package_assignments')
      .select('id,package_name,membership_status,profile_key,profile_version,duration_days,created_at')
      .eq('user_id', userId)
      .eq('membership_status', 'active')
      .order('created_at', { ascending: false })
      .limit(1),
  ]);
  if (cardResult.error || pendingCardsResult.error || currentPackageResult.error) {
    return NextResponse.json({ error: '暂时无法核对激活卡与学员套餐状态' }, { status: 503 });
  }
  const card = cardResult.data;
  if (!card || card.is_used) return NextResponse.json({ error: card ? '激活卡已被兑换' : '激活卡不存在' }, { status: card ? 409 : 404 });
  if (!card.profile_key || !Number.isInteger(card.profile_version) || !Array.isArray(card.feature_navigation_keys)) {
    return NextResponse.json({
      error: '这是一张未冻结套餐权限的历史卡，不能通过新链路推送；请生成绑定正式套餐模板的新激活卡',
      code: 'CAMI_ASSIGNMENT_PROFILE_SNAPSHOT_REQUIRED',
    }, { status: 409 });
  }
  const pendingCards = pendingCardsResult.data || [];
  if (pendingCards && pendingCards.length > 0) {
    return NextResponse.json({
      error: `该学员已有仍可兑换的激活卡“${pendingCards[0].plan_name || pendingCards[0].id}”，请先兑换或处理原卡，避免重复推送`,
      code: 'CAMI_ASSIGNMENT_PENDING_EXISTS',
    }, { status: 409 });
  }
  const currentPackage = currentPackageResult.data?.[0] || null;
  if (target.member_status === 'active'
    && Number(card.duration_days || 0) === 0
    && currentPackage?.profile_key === card.profile_key
    && Number(currentPackage.profile_version || 0) === Number(card.profile_version || 0)) {
    return NextResponse.json({
      error: `该学员已经开通同一版本的“${card.plan_name || currentPackage.package_name || '会员套餐'}”，本次已阻止重复发卡；如需变更，请选择其他套餐或新版本`,
      code: 'CAMI_ASSIGNMENT_PACKAGE_ALREADY_ACTIVE',
    }, { status: 409 });
  }

  const { data, error } = await database.rpc('assign_cami_to_user_atomic', {
    p_admin_id: admin.userId,
    p_cami_id: cardId,
    p_user_id: userId,
    p_idempotency_key: key,
  });
  if (error) {
    const missing = ['PGRST202', '42883', '42P01', '42703'].includes(String(error.code || ''));
    return NextResponse.json({
      error: missing ? '卡密绑定迁移尚未就绪，本次未推送' : '卡密推送结果尚未确认，请保留原操作编号核对',
      code: missing ? 'CAMI_ASSIGNMENT_MIGRATION_NOT_READY' : 'CAMI_ASSIGNMENT_OUTCOME_UNKNOWN',
    }, { status: 503 });
  }
  const receipt = data as Record<string, unknown> | null;
  if (receipt?.success !== true) {
    const code = typeof receipt?.code === 'string' ? receipt.code : 'CAMI_ASSIGNMENT_FAILED';
    const messages: Record<string, string> = {
      CAMI_ASSIGNMENT_CARD_NOT_FOUND: '卡密不存在',
      CAMI_ASSIGNMENT_CARD_USED: '卡密已被使用',
      CAMI_ASSIGNMENT_CARD_EXPIRED: '卡密已过期',
      CAMI_ASSIGNMENT_ALREADY_BOUND: '卡密已绑定其他学员',
      CAMI_ASSIGNMENT_USER_INVALID: '目标学员无效',
      CAMI_ASSIGNMENT_PROFILE_SNAPSHOT_REQUIRED: '这张历史卡没有完整套餐权限快照，请生成新激活卡',
      CAMI_ASSIGNMENT_PENDING_EXISTS: '该学员已有仍可兑换的激活卡，请先处理原卡',
      CAMI_ASSIGNMENT_PACKAGE_ALREADY_ACTIVE: '该学员已开通同一版本套餐，本次已阻止重复发卡',
    };
    return NextResponse.json({ error: messages[code] || '卡密推送未通过业务校验', code }, { status: code.includes('BOUND') || code.includes('USED') ? 409 : 400 });
  }
  return NextResponse.json({ success: true, idempotencyKey: key, assignment: receipt });
}

// DELETE /api/admin/cami - 删除卡密
export async function DELETE(request: NextRequest) {
  return observedOperation(request, "admin.cami.delete", handleDELETE);
}

async function handleDELETE(request: NextRequest) {
  const admin = await requireAdmin(request);
  if (!admin) return NextResponse.json({ error: '无权限' }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const batchId = searchParams.get('batch_id');

  if (batchId) {
    const authorization = await requireAdditionalCamiPermissions(admin.userId, ['packages.manage']);
    if (!authorization.ok) return authorization.response;
    const { data, error } = await camiRestApi(
      'DELETE',
      `cami_codes?batch_id=eq.${encodeURIComponent(batchId)}&is_used=eq.false&assigned_to=is.null`
    );
    if (error) return NextResponse.json({ error: '删除结果未确认，请刷新库存核对。' }, { status: 503 });
    return NextResponse.json({ success: true, deleted: Array.isArray(data) ? data.length : 0 });
  }

  return NextResponse.json({ error: '请指定 batch_id' }, { status: 400 });
}

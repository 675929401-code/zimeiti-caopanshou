import { NextRequest, NextResponse } from 'next/server';
import { getTokenFromHeaders } from '@/lib/auth';
import { verifyAdminToken } from "@/lib/admin-auth";
import { getSupabaseAdminClient } from '@/storage/database/supabase-client';
import { normalizeDisplayText } from '@/lib/display-normalization';

async function requireAdmin(request: NextRequest) {
  const token = getTokenFromHeaders(request.headers);
  if (!token) return null;
  const payload = await verifyAdminToken(token);
  if (!payload || payload.role !== 'admin') return null;
  return payload;
}

const benefitSources = new Set(["cami_redeem", "member_package", "invitation_reward", "trial_plan", "trial_activation"]);

function describeWalletMovement(wallet: "credits" | "cash", row: {
  amount: unknown; type?: string | null; transaction_type?: string | null; metadata?: unknown;
}) {
  const amount = Number(row.amount);
  const type = String(row.type || row.transaction_type || "");
  const metadata = row.metadata as { source?: string; signed_delta?: string | number } | null;
  const isUsage = ["consume", "consumption"].includes(type);
  const recordedDelta = metadata?.signed_delta;
  const signedAmount = wallet === "credits" ? (isUsage ? -Math.abs(amount) : amount)
    : recordedDelta != null && Number.isFinite(Number(recordedDelta)) ? Number(recordedDelta)
    : isUsage ? -Math.abs(amount) : amount;
  const flow: "refund" | "consumption" | "benefit" | "recharge" | "adjustment" = type === "refund" || metadata?.source === "refund" ? "refund"
    : isUsage ? "consumption"
    : signedAmount > 0 && benefitSources.has(metadata?.source || "") ? "benefit"
    : signedAmount > 0 && ["recharge", "topup", "admin_adjust"].includes(type) ? "recharge"
    : "adjustment";
  return { signedAmount, flow };
}

function walletMovementForDisplay(wallet: "credits" | "cash", row: {
  amount: unknown; description?: string | null; type?: string | null; transaction_type?: string | null; metadata?: unknown;
}) {
  const movement = describeWalletMovement(wallet, row);
  const labels = { recharge: "充值", benefit: "权益入账", refund: "退款", consumption: "消耗", adjustment: "调整" };
  const asset = wallet === "credits" ? "积分" : "现金";
  return { ...movement, description: normalizeDisplayText(row.description, asset + labels[movement.flow]) };
}

type WalletHistoryRow = {
  id: string;
  type: string;
  amount: number | string;
  description: string | null;
  balance_after: number | string;
  created_at: string | null;
  metadata: unknown;
};

async function readWalletPage(
  client: ReturnType<typeof getSupabaseAdminClient>,
  userId: string,
  params: URLSearchParams,
) {
  const wallet = params.get('type') || 'all';
  const pageSize = Number(params.get('pageSize') ?? 20);
  const creditOffset = Number(params.get('creditOffset') ?? 0);
  const cashOffset = Number(params.get('cashOffset') ?? 0);
  const snapshot = params.get('before') ?? new Date().toISOString();
  if (!['all', 'credits', 'cash'].includes(wallet)
    || ![pageSize, creditOffset, cashOffset].every(Number.isSafeInteger)
    || pageSize < 1 || pageSize > 100 || creditOffset < 0 || cashOffset < 0
    || creditOffset > Number.MAX_SAFE_INTEGER - pageSize || cashOffset > Number.MAX_SAFE_INTEGER - pageSize
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(snapshot)
    || !Number.isFinite(Date.parse(snapshot))) {
    return NextResponse.json({ error: '分页参数无效' }, { status: 400 });
  }

  const read = async (category: 'credits' | 'cash', offset: number) => {
    if (wallet !== 'all' && wallet !== category) return [];
    const table = category === 'credits' ? 'credit_transactions' : 'cash_transactions';
    const { data, error } = await client.from(table)
      .select('id,type,amount,description,balance_after,created_at,metadata')
      .eq('user_id', userId)
      .or(`created_at.lte.${snapshot},created_at.is.null`)
      .order('created_at', { ascending: false, nullsFirst: false })
      .order('id', { ascending: false })
      .range(offset, offset + pageSize);
    if (error) throw error;
    return (data || []) as WalletHistoryRow[];
  };

  const [credit, cash] = await Promise.all([read('credits', creditOffset), read('cash', cashOffset)]);
  const transactions = [];
  let ci = 0;
  let ca = 0;
  // Merge sorted prefixes. Advance only the offsets of the rows returned.
  while (transactions.length < pageSize && (ci < credit.length || ca < cash.length)) {
    const creditDate = credit[ci]?.created_at || '';
    const cashDate = cash[ca]?.created_at || '';
    const isCredit = ci < credit.length && (ca === cash.length || creditDate >= cashDate);
    const category = isCredit ? 'credits' : 'cash';
    const row = isCredit ? credit[ci++] : cash[ca++];
    transactions.push({
      id: row.id,
      category,
      balanceAfter: Number(row.balance_after),
      createdAt: row.created_at,
      ...walletMovementForDisplay(category, row),
    });
  }

  const next = ci < credit.length || ca < cash.length
    ? { before: snapshot, creditOffset: creditOffset + ci, cashOffset: cashOffset + ca }
    : null;
  return NextResponse.json({ success: true, data: { transactions, next } }, {
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

// GET /api/admin/user-transactions?userId=xxx&type=all|credits|cash&page=1&pageSize=20&dateFrom=xxx&dateTo=xxx
export async function GET(request: NextRequest) {
  const admin = await requireAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: '无管理员权限' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const userId = searchParams.get('user_id') || searchParams.get('userId');
  const type = searchParams.get('type') || 'all'; // all | credits | cash | recharge
  const page = parseInt(searchParams.get('page') || '1');
  const pageSize = parseInt(searchParams.get('page_size') || searchParams.get('pageSize') || '20');
  const dateFrom = searchParams.get('start_date') || searchParams.get('dateFrom');
  const dateTo = searchParams.get('end_date') || searchParams.get('dateTo');
  const transactionType = searchParams.get('transactionType'); // recharge | consume | all
  const category = searchParams.get('category'); // credits | cash (for recharge filtering)

  const client = getSupabaseAdminClient();
  if (searchParams.get('view') === 'wallet') {
    if (!userId) return NextResponse.json({ error: '请选择会员' }, { status: 400 });
    try {
      return await readWalletPage(client, userId, searchParams);
    } catch (error) {
      console.error('读取会员资金流水失败:', error);
      return NextResponse.json({ error: '读取资金流水失败，请重试' }, { status: 503 });
    }
  }

  // ── 全局充值记录模式（无 userId 时） ──
  if (!userId) {
    try {
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      const allTransactions: any[] = [];
      let totalCount = 0;

      // 积分充值
      if (!category || category === 'credits') {
        let q = client.from('credit_transactions').select('id, user_id, amount, type, transaction_type, description, balance_after, created_at, users(name, phone, email)', { count: 'exact' })
          .eq('type', 'recharge').order('created_at', { ascending: false });
        if (dateFrom) q = q.gte('created_at', dateFrom);
        if (dateTo) q = q.lte('created_at', dateTo + 'T23:59:59');
        const { data, count, error } = await q.range(from, to);
        if (!error && data) {
          data.forEach((t: any) => {
            allTransactions.push({
              id: t.id, userId: t.user_id, userName: t.users?.name || '', phone: t.users?.phone || '', email: t.users?.email || '',
              amount: Number(t.amount), balanceAfter: t.balance_after, transactionType: 'recharge',
              description: normalizeDisplayText(t.description, '积分充值'), category: 'credits', createdAt: t.created_at,
            });
          });
          totalCount += count || 0;
        }
      }

      // 现金充值
      if (!category || category === 'cash') {
        let q = client.from('cash_transactions').select('id, user_id, amount, type, description, balance_after, created_at, users(name, phone, email)', { count: 'exact' })
          .eq('type', 'topup').order('created_at', { ascending: false });
        if (dateFrom) q = q.gte('created_at', dateFrom);
        if (dateTo) q = q.lte('created_at', dateTo + 'T23:59:59');
        const { data, count, error } = await q.range(from, to);
        if (!error && data) {
          data.forEach((t: any) => {
            allTransactions.push({
              id: t.id, userId: t.user_id, userName: t.users?.name || '', phone: t.users?.phone || '', email: t.users?.email || '',
              amount: Number(t.amount), balanceAfter: Number(t.balance_after), transactionType: 'recharge',
              description: normalizeDisplayText(t.description, '现金充值'), category: 'cash', createdAt: t.created_at,
            });
          });
          totalCount += count || 0;
        }
      }

      // Sort by time descending
      allTransactions.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      return NextResponse.json({
        transactions: allTransactions,
        totalCount,
        page,
        pageSize,
      });
    } catch (err) {
      console.error('查询全局充值记录失败:', err);
      return NextResponse.json({ error: '查询失败' }, { status: 500 });
    }
  }
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  // Build date filter
  const buildDateFilter = (query: any) => {
    if (dateFrom) query = query.gte('created_at', dateFrom);
    if (dateTo) query = query.lte('created_at', dateTo + 'T23:59:59');
    return query;
  };

  try {
    // === 积分交易记录 ===
    let creditTransactions: any[] = [];
    let creditTotal = 0;

    if (type === 'all' || type === 'credits') {
      let creditQuery = client
        .from('credit_transactions')
        .select('*', { count: 'exact' })
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      // Filter by transaction type
      if (transactionType === 'recharge') {
        creditQuery = creditQuery.in('type', ['recharge', 'topup']);
      } else if (transactionType === 'consume') {
        creditQuery = creditQuery.in('type', ['consume', 'consumption']);
      }

      creditQuery = buildDateFilter(creditQuery);

      const { data: cData, count: cCount, error: cError } = await creditQuery.range(from, to);

      if (cError) throw cError;
      creditTransactions = (cData || []).map((t: any) => ({
        id: t.id,
        category: 'credits' as const,
        type: t.type, // recharge / consume / consumption / admin_adjust
        transactionType: t.transaction_type, // recharge / consumption / admin_adjust
        amount: Number(t.amount),
        balanceAfter: t.balance_after,
        metadata: t.metadata,
        ...walletMovementForDisplay('credits', t),
        createdAt: t.created_at,
      }));
      creditTotal = cCount || 0;
    }

    // === 现金交易记录 ===
    let cashTransactions: any[] = [];
    let cashTotal = 0;

    if (type === 'all' || type === 'cash') {
      let cashQuery = client
        .from('cash_transactions')
        .select('*', { count: 'exact' })
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      // Filter by transaction type
      if (transactionType === 'recharge') {
        cashQuery = cashQuery.eq('type', 'topup');
      } else if (transactionType === 'consume') {
        cashQuery = cashQuery.eq('type', 'consume');
      }

      cashQuery = buildDateFilter(cashQuery);

      // Get total count first
      const { data: chData, count: chCount, error: chError } = await cashQuery.range(from, to);

      if (chError) throw chError;
      cashTransactions = (chData || []).map((t: any) => ({
        id: t.id,
        category: 'cash' as const,
        type: t.type, // topup / consume
        transactionType: t.type === 'topup' ? 'recharge' : 'consumption',
        amount: Number(t.amount),
        balanceAfter: Number(t.balance_after),
        referenceId: t.reference_id || null,
        ...walletMovementForDisplay('cash', t),
        createdAt: t.created_at,
      }));
      cashTotal = chCount || 0;
    }

    // === 支付订单记录（在线充值） ===
    let paymentOrders: any[] = [];
    if (type === 'all' || type === 'credits' || type === 'cash') {
      let paymentQuery = client
        .from('payment_orders')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (dateFrom) paymentQuery = paymentQuery.gte('created_at', dateFrom);
      if (dateTo) paymentQuery = paymentQuery.lte('created_at', dateTo + 'T23:59:59');

      const { data: pData, error: pError } = await paymentQuery.limit(50);
      if (!pError && pData) {
        paymentOrders = pData.map((o: any) => ({
          id: o.id,
          category: 'payment' as const,
          type: o.type, // credits / cash
          transactionType: 'payment_order',
          amount: Number(o.amount),
          status: o.status, // pending / paid / expired
          paymentMethod: o.payment_method,
          paymentProvider: o.payment_provider,
          creditsAmount: o.credits_amount,
          tradeOrderId: o.trade_order_id,
          paidAt: o.paid_at,
          createdAt: o.created_at,
        }));
      }
    }

    // === 视频任务记录 ===
    let videoTasks: any[] = [];
    if (type === 'all' || type === 'cash') {
      let videoQuery = client
        .from('video_tasks')
        .select('id, model_id, status, price_charged, created_at, completed_at, aspect_ratio, duration_seconds')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (dateFrom) videoQuery = videoQuery.gte('created_at', dateFrom);
      if (dateTo) videoQuery = videoQuery.lte('created_at', dateTo + 'T23:59:59');

      const { data: vData, error: vError } = await videoQuery.limit(100);
      if (!vError && vData) {
        videoTasks = vData.map((v: any) => ({
          id: v.id,
          category: 'video' as const,
          modelId: v.model_id,
          status: v.status,
          priceCharged: Number(v.price_charged || 0),
          aspectRatio: v.aspect_ratio,
          durationSeconds: v.duration_seconds,
          createdAt: v.created_at,
          completedAt: v.completed_at,
        }));
      }
    }

    // Use the same signed wallet movement and source for the archive and its aggregates.
    const readWalletHistory = async (table: "credit_transactions" | "cash_transactions") => {
      const rows: Array<{ amount: number; type: string; metadata: unknown; created_at: string | null }> = [];
      const batchSize = 500;
      for (let offset = 0; ; offset += batchSize) {
        const result = await client.from(table).select('amount,type,metadata,created_at')
          .eq('user_id', userId).order('id', { ascending: true }).range(offset, offset + batchSize - 1);
        if (result.error) throw result.error;
        const batch = result.data || [];
        rows.push(...batch);
        if (batch.length < batchSize) return rows;
      }
    };
    const [creditHistory, cashHistory, walletResult] = await Promise.all([
      readWalletHistory('credit_transactions'),
      readWalletHistory('cash_transactions'),
      client.from('users').select('credits,cash_balance').eq('id', userId).maybeSingle(),
    ]);
    if (walletResult.error) {
      return NextResponse.json({ error: '会员余额读取失败' }, { status: 503 });
    }
    const dailyStatsMap = new Map<string, { date: string; creditsConsumed: number; creditsRecharged: number; cashConsumed: number; cashRecharged: number; videoCount: number }>();
    const statsFor = (timestamp: string) => {
      const date = timestamp.slice(0, 10);
      let stats = dailyStatsMap.get(date);
      if (!stats) {
        stats = { date, creditsConsumed: 0, creditsRecharged: 0, cashConsumed: 0, cashRecharged: 0, videoCount: 0 };
        dailyStatsMap.set(date, stats);
      }
      return stats;
    };
    let totalCreditsRecharged = 0;
    let totalCreditsConsumed = 0;
    let totalCreditsBenefits = 0;
    let totalCashRecharged = 0;
    let totalCashConsumed = 0;
    let totalCashBenefits = 0;
    for (const row of creditHistory) {
      const { signedAmount, flow } = describeWalletMovement('credits', row);
      if (flow === 'recharge') {
        totalCreditsRecharged += signedAmount;
        if (row.created_at) statsFor(row.created_at).creditsRecharged += signedAmount;
      } else if (flow === 'consumption') {
        totalCreditsConsumed += Math.abs(signedAmount);
        if (row.created_at) statsFor(row.created_at).creditsConsumed += Math.abs(signedAmount);
      } else if (flow === 'benefit') {
        totalCreditsBenefits += signedAmount;
      }
    }
    for (const row of cashHistory) {
      const { signedAmount, flow } = describeWalletMovement('cash', row);
      if (flow === 'recharge') {
        totalCashRecharged += signedAmount;
        if (row.created_at) statsFor(row.created_at).cashRecharged += signedAmount;
      } else if (flow === 'consumption') {
        totalCashConsumed += Math.abs(signedAmount);
        if (row.created_at) statsFor(row.created_at).cashConsumed += Math.abs(signedAmount);
      } else if (flow === 'benefit') {
        totalCashBenefits += signedAmount;
      }
    }
    for (const video of videoTasks) {
      if (video.status === 'completed' && video.createdAt) statsFor(video.createdAt).videoCount++;
    }
    const dailyStats = [...dailyStatsMap.values()].sort((a, b) => b.date.localeCompare(a.date));

    const completedVideoCount = videoTasks.filter(v => v.status === 'completed').length;

    const revenueSummary = {
      video: { count: 0, totalSelling: 0, totalCost: 0 },
      chat: { count: 0, totalSelling: 0, totalCost: 0 },
      image: { count: 0, totalSelling: 0, totalCost: 0 },
      extract: { count: 0, totalSelling: 0, totalCost: 0 },
      deep_thinking: { count: 0, totalSelling: 0, totalCost: 0 },
    };
    let revenueRecords: Array<{
      id: string; category: 'revenue'; modelId: string; costPrice: number; sellingPrice: number;
      profit: number; recordType: string; taskId: string | null; createdAt: string;
    }> = [];
    if ((type === 'all' || type === 'cash') && transactionType !== 'recharge') {
      const scopedRevenue = (columns: string) => buildDateFilter(
        client.from('revenue_records').select(columns).eq('user_id', userId),
      );
      const detail = await scopedRevenue('id,model_id,cost_price,selling_price,profit,record_type,task_id,created_at')
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(200);
      if (detail.error) throw detail.error;
      revenueRecords = (detail.data || []).map((row: any) => ({
        id: row.id,
        category: 'revenue',
        modelId: row.model_id,
        costPrice: Number(row.cost_price) || 0,
        sellingPrice: Number(row.selling_price) || 0,
        profit: Number(row.profit) || 0,
        recordType: row.record_type,
        taskId: row.task_id,
        createdAt: row.created_at,
      }));

      // Aggregate the complete date-filtered history with a stable keyset.
      // The detail preview and the totals have different data needs.
      const batchSize = 500;
      let afterId: string | null = null;
      for (;;) {
        let query = scopedRevenue('id,record_type,selling_price,cost_price');
        if (afterId !== null) query = query.gt('id', afterId);
        const result = await query.order('id', { ascending: true }).limit(batchSize);
        if (result.error) throw result.error;
        const rows = result.data || [];
        for (const row of rows) {
          if (!Object.hasOwn(revenueSummary, row.record_type)) continue;
          const summary = revenueSummary[row.record_type as keyof typeof revenueSummary];
          summary.count += 1;
          summary.totalSelling += Number(row.selling_price) || 0;
          summary.totalCost += Number(row.cost_price) || 0;
        }
        if (rows.length < batchSize) break;
        afterId = rows[rows.length - 1].id;
      }
    }

    const allTransactions = [...creditTransactions, ...cashTransactions]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return NextResponse.json({
      success: true,
      data: {
        transactions: allTransactions,
        paymentOrders,
        videoTasks,
        revenueRecords,
        revenueSummary,
        dailyStats,
        summary: {
          totalCreditsRecharged,
          totalCreditsConsumed,
          totalCashRecharged,
          totalCashConsumed,
          totalCreditsBenefits,
          totalCashBenefits,
          totalVideoCount: completedVideoCount,
          creditBalance: walletResult.data ? Number(walletResult.data.credits ?? 0) : null,
          cashBalance: walletResult.data ? Number(walletResult.data.cash_balance ?? 0) : null,
        },
        pagination: {
          page,
          pageSize,
          creditTotal,
          cashTotal,
        },
      },
    });
  } catch (err) {
    console.error('查询学员交易记录失败:', err);
    return NextResponse.json({ error: '查询失败' }, { status: 500 });
  }
}

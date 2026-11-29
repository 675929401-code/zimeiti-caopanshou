import { NextRequest, NextResponse } from 'next/server';
import { requireCommerceAdmin } from '@/lib/commerce-admin-auth';
import { db } from '@/commerce/server/store';
import { getJobBillingState, type CommerceAggregateBillingState } from '@/commerce/server/billing';
import { publicJob, reconcileJobBilling, reconcileVerifiedImageFailure, type Job } from '@/commerce/server/jobs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };
const statuses = new Set(['queued', 'running', 'processing', 'saving', 'succeeded', 'failed', 'unknown', 'save_failed']);

function decode<T>(rows: Record<string, unknown>[]) {
  return rows.map(row => JSON.parse(String(row.value)) as T);
}

function pageJobs(query: URLSearchParams) {
  const search = (query.get('q') || '').trim().slice(0, 160).toLowerCase();
  const status = query.get('status') || '';
  if (status && !statuses.has(status)) throw Error('无效的任务状态');
  const limit = Math.max(1, Math.min(100, Math.trunc(Number(query.get('limit')) || 50)));
  const offset = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(Number(query.get('offset')) || 0)));
  const statement = db();
  const where = `bucket='jobs'
    AND (? = '' OR json_extract(value,'$.status') = ?)
    AND (? = '' OR instr(lower(id),?) > 0
      OR instr(lower(COALESCE(json_extract(value,'$.route.id'),'')),?) > 0
      OR instr(lower(COALESCE(json_extract(value,'$.route.label'),'')),?) > 0
      OR instr(lower(COALESCE(json_extract(value,'$.input.purpose'),'')),?) > 0
      OR instr(lower(COALESCE(json_extract(value,'$.input.directorTurn.settings.sceneTask'),'')),?) > 0
      OR instr(lower(COALESCE(json_extract(value,'$.configurationSnapshot.quoteId'),'')),?) > 0
      OR EXISTS (SELECT 1 FROM records AS charge
        WHERE charge.bucket='billing' AND charge.id=records.id AND charge.owner=records.owner
          AND instr(lower(COALESCE(json_extract(charge.value,'$.parentQuoteId'),'')),?) > 0))`;
  const args = [status, status, search, search, search, search, search, search, search, search];
  const total = Number(statement.prepare(`SELECT COUNT(*) AS count FROM records WHERE ${where}`).get(...args)?.count || 0);
  const records = statement.prepare(`SELECT value FROM records WHERE ${where} ORDER BY updated DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...args, limit, offset);
  return { jobs: decode<Job>(records), page: { total, limit, offset } };
}

export async function GET(request: NextRequest) {
  const auth = await requireCommerceAdmin(request, {
    requiredPermissions: ['billing.view', 'logs.view', 'member_content.view'],
    operation: 'commerce_job_finance_view',
  });
  if ('response' in auth) return auth.response;
  try {
    const statement = db();
    const latest = decode<Job>(statement.prepare("SELECT value FROM records WHERE bucket='jobs' ORDER BY updated DESC LIMIT 1000").all());
    const query = new URL(request.url).searchParams;
    const { jobs: values, page } = query.has('limit') || query.has('q') || query.has('status')
      ? pageJobs(query) : { jobs: latest, page: { total: latest.length, limit: 1000, offset: 0 } };
    const aggregateBilling = decode<CommerceAggregateBillingState>(statement.prepare("SELECT value FROM records WHERE bucket='aggregate-billing' ORDER BY updated DESC LIMIT 1000").all());
    const completed = latest.filter(job => ['succeeded', 'failed'].includes(job.status));
    const latencies = completed.map(job => {
      const terminalAt = job.events?.find(event => event.stage === job.status)?.at ?? job.updatedAt;
      return Math.max(0, terminalAt - (job.startedAt || job.createdAt));
    }).sort((a, b) => a - b);
    const jobs = values.map(job => {
      const billing = getJobBillingState(job);
      const verifiedZero = job.status === 'failed' && job.error === 'PROVIDER_VERIFIED_ZERO_CHARGE';
      return {
        id: job.id, owner: job.owner, status: job.status, createdAt: job.createdAt, updatedAt: job.updatedAt,
        lastBillingCheckedAt: job.lastBillingCheckedAt ?? null,
        input: { kind: job.input.kind },
        configuration: job.configurationSnapshot ? { releaseVersion: job.configurationSnapshot.releaseVersion } : null,
        model: { displayName: job.model.displayName },
        operationId: job.route?.id ?? null,
        operationLabel: job.route?.label ?? null,
        firstExceptionAt: job.events?.find(event => ['unknown', 'save_failed', 'failed'].includes(event.stage))?.at ?? null,
        billingAdmin: billing ? {
          status: billing.status, charged: billing.amount, cost: verifiedZero ? 0 : billing.actualCostAmount ?? billing.costAmount,
          profit: billing.status === 'refunded' ? -(verifiedZero ? 0 : billing.actualCostAmount ?? 0) : billing.profitAmount,
          costSource: verifiedZero ? 'provider_actual' : billing.costSource, mainUserId: billing.mainUserId,
          parentQuoteId: billing.parentQuoteId,
        } : null,
      };
    });
    return NextResponse.json({
      ok: true, jobs, page,
      aggregateBilling: aggregateBilling.map(state => ({
        quoteId: state.quoteId, owner: state.owner, status: state.status, charged: state.amount, cost: state.costAmount,
        profit: state.profitAmount, mainUserId: state.mainUserId, chargedAt: state.chargedAt,
        refundedAt: state.refundedAt, lastError: state.lastError, updatedAt: state.updatedAt,
      })),
      metrics: {
        total: latest.length, successRate: completed.length ? completed.filter(job => job.status === 'succeeded').length / completed.length : null,
        p95LatencyMs: latencies.length ? latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * .95) - 1)] : null,
        unknown: latest.filter(job => job.status === 'unknown').length,
        saveFailed: latest.filter(job => job.status === 'save_failed').length,
        aggregateCount: aggregateBilling.length,
        aggregateReconciliation: aggregateBilling.filter(state => state.status === 'reconciliation_required').length,
      },
    }, { headers: noStore });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : '读取任务失败' }, { status: 500, headers: noStore });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireCommerceAdmin(request, {
    mutation: true,
    requiredPermissions: ['wallet.adjust', 'logs.view', 'member_content.view'],
    stepUpPermissions: ['wallet.adjust'],
    operation: 'commerce_job_reconcile',
  });
  if ('response' in auth) return auth.response;
  try {
    const body = await request.json();
    if (body.action === 'verify-failure-log') {
      const value = await reconcileVerifiedImageFailure(String(body.id || ''), String(body.owner || ''), String(body.providerRequestId || ''), String(auth.actor.userId));
      return NextResponse.json({ ok: true, job: publicJob(value) }, { headers: noStore });
    }
    if (body.action === 'check-billing') {
      const value = await reconcileJobBilling(String(body.id || ''), String(body.owner || ''), true);
      return NextResponse.json({ ok: true, job: { id: value.id, status: value.status, lastBillingCheckedAt: value.lastBillingCheckedAt } }, { headers: noStore });
    }
    if (body.action !== 'reconcile') throw Error('操作无效');
    const value = await reconcileJobBilling(String(body.id || ''), String(body.owner || ''));
    return NextResponse.json({ ok: true, job: publicJob(value) }, { headers: noStore });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : '对账失败' }, { status: 409, headers: noStore });
  }
}

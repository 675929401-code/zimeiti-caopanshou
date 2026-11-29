import { NextRequest, NextResponse } from 'next/server';
import { requireCommerceAdmin } from '@/lib/commerce-admin-auth';
import { job, type Job } from '@/commerce/server/jobs';
import { publicJobTrace } from '@/commerce/server/public-job-trace';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function administratorTrace(value: Job) {
  const snapshot = value.configurationSnapshot;
  return {
    id: value.id,
    route: value.route ? { id: value.route.id, label: value.route.label } : null,
    scene: value.input.directorTurn?.settings.sceneTask,
    promptVersion: snapshot?.promptVersion ?? value.promptVersion,
    configuration: snapshot ? {
      releaseVersion: snapshot.releaseVersion,
      routeVersion: snapshot.routeVersion,
      quoteId: snapshot.quoteId,
    } : null,
    model: { name: value.model.displayName },
    inputCount: value.input.references?.length ?? 0,
    outputCount: value.assetIds.length,
    status: value.status,
    events: (value.events || []).map(event => ({ at: event.at, stage: event.stage })),
    hasProviderTask: Boolean(value.providerTaskId),
    errorSummary: publicJobTrace(value).errorSummary,
  };
}

export async function GET(request: NextRequest) {
  const auth = await requireCommerceAdmin(request, {
    requiredPermissions: ['logs.view', 'billing.view', 'member_content.view'],
    operation: 'commerce_job_trace_view',
  });
  if ('response' in auth) return auth.response;
  const query = new URL(request.url).searchParams;
  const id = query.get('id') || '';
  const owner = query.get('owner') || '';
  const headers = { 'Cache-Control': 'no-store' };
  if (!id || !owner) return NextResponse.json(
    { ok: false, code: 'COMMERCE_ADMIN_TRACE_IDENTITY_REQUIRED', error: '缺少任务或所有者标识' },
    { status: 400, headers },
  );
  const value = job(id, owner);
  if (!value) return NextResponse.json(
    { ok: false, code: 'COMMERCE_ADMIN_TRACE_NOT_FOUND', error: '任务不存在' },
    { status: 404, headers },
  );
  return NextResponse.json({ ok: true, trace: administratorTrace(value) }, { headers });
}

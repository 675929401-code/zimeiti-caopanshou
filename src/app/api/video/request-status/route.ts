import { NextRequest, NextResponse } from 'next/server';
import { confirmedVideoCharge } from '@/lib/video-charge-evidence';
import { authorizeCurrentApiUser } from '@/lib/current-api-user';
import { getSupabaseClient } from '@/storage/database/supabase-client';
import { toPublicModelId } from '@/lib/public-model-dto';
import { STORYBOARD_VIDEO_TASK_LABEL_PREFIX } from '@/lib/storyboard-video-archive-policy';
import { isOwnedVideoPageTask } from '@/lib/server/video-workspace-source';

export const dynamic = 'force-dynamic';

/** Recover a lost submit response from the original owned request; never dispatch a provider job. */
export async function GET(request: NextRequest) {
  const authorization = await authorizeCurrentApiUser(request);
  if (!authorization.ok) return authorization.response;
  const requestId = request.nextUrl.searchParams.get('clientRequestId') || '';
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u.test(requestId)) {
    return NextResponse.json({ error: '视频请求编号无效' }, { status: 400 });
  }
  const surface = request.nextUrl.searchParams.get('surface');
  const projectId = request.nextUrl.searchParams.get('projectId');
  const cardOrder = request.nextUrl.searchParams.get('cardOrder');
  if (surface === 'storyboard-workbench' && (projectId !== null || cardOrder !== null)
      && (!projectId?.trim() || !/^[1-9]\d*$/u.test(cardOrder || '') || !Number.isSafeInteger(Number(cardOrder)))) {
    return NextResponse.json({ error: '原分镜项目或分段编号无效' }, { status: 400 });
  }
  const query = getSupabaseClient().from('video_tasks')
    .select('id,model_id,task_id_external,status,submission_error_code,billing_state,price_charged,task_label,batch_id,card_index,client_request_id')
    .eq('user_id', authorization.user.userId).eq('client_request_id', requestId);
  const result = await query.maybeSingle();
  if (result.error) return NextResponse.json({ error: '暂时无法查询原视频任务，请稍后再试' }, { status: 503 });
  // A request belonging to another surface is not evidence of non-submission.
  // Never hand it to the manual same-key retry path or disclose its identifiers.
  if (surface === 'storyboard-workbench' && result.data &&
      (!String(result.data.task_label || '').startsWith(STORYBOARD_VIDEO_TASK_LABEL_PREFIX)
        || (projectId !== null && (result.data.batch_id !== projectId || Number(result.data.card_index) !== Number(cardOrder))))) {
    return NextResponse.json({ found: false, canResubmit: false, error: '请回到原工作台核对视频任务' },
      { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  }
  if (surface === 'video-page' && result.data) {
    try {
      if (!await isOwnedVideoPageTask(authorization.user.userId, result.data)) {
        return NextResponse.json({ error: '当前页面没有对应的视频任务', found: false, canResubmit: false }, {
          status: 404, headers: { 'Cache-Control': 'private, no-store' },
        });
      }
    } catch {
      return NextResponse.json({ error: '暂时无法查询原视频任务，请稍后再试' }, { status: 503 });
    }
  }
  if (!result.data) return NextResponse.json({
    found: false,
    canResubmit: true,
    sameRequestKeyRequired: true,
    message: '服务器未找到该请求号对应的持久任务；可由用户明确重试，重试必须沿用原请求号以防止并发重复投递',
  }, { headers: { 'Cache-Control': 'private, no-store' } });
  return NextResponse.json({ found: true, taskId: result.data.task_id_external || result.data.id, businessTaskId: result.data.id, modelId: toPublicModelId('video', result.data.model_id),
    status: result.data.status, canResubmit: false, billingState: result.data.billing_state,
    priceCharged: confirmedVideoCharge(result.data.price_charged),
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}

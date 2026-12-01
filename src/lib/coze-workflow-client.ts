import { CozeWorkflowExecutionError, parseCozeWorkflowResult, type CozeWorkflowOutput } from '@/lib/coze-extraction-result';
import { checkpointExtractionProviderTask } from '@/lib/extraction-exactly-once';
import { inspectCozeSourceIdentity } from '@/lib/coze-source-identity';

export type CozeExtractMode = "single_video" | "creator_page" | "search";

function failedBeforeSending(error: unknown): boolean {
  if (!(error instanceof TypeError)) return false;
  const cause = error.cause as { code?: string } | undefined;
  return cause?.code !== undefined && ['EAI_AGAIN', 'ENOTFOUND', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT'].includes(cause.code);
}

async function submitWorkflow(url: string, token: string, body: string): Promise<Response> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: 'Bearer ' + token },
        body, redirect: 'error', signal: AbortSignal.timeout(30000),
      });
    } catch (error) {
      // The connection was never established for these errors. Indeterminate
      // timeouts, resets, response failures and redirects are never repeated.
      if (!failedBeforeSending(error)) throw new CozeWorkflowExecutionError('提取提交结果暂未确认', false, undefined, 'COZE_SUBMIT_TRANSPORT_UNKNOWN');
      if (attempt === 2) throw new CozeWorkflowExecutionError('暂时无法连接文案提取通道', true, undefined, 'COZE_SUBMIT_CONNECTION_FAILED');
      await new Promise(resolve => setTimeout(resolve, 400));
    }
  }
}

export function detectCozeCaptionMode(shareText: string): CozeExtractMode {
  const text = shareText.trim();
  if (text.includes("/user/")) return "creator_page";
  if (/更多作品|TA的更多/.test(text) && /v\.douyin\.com/.test(text)) return "creator_page";
  if (text.includes("/video/") || /https?:\/\//.test(text)) return "single_video";
  return "search";
}

export async function runCozeCaptionWorkflow(
  config: { apiUrl: string; apiToken: string }, shareText: string, mode?: string, minLikes?: number, maxCount?: number
): Promise<CozeWorkflowOutput> {
  const detectedMode = detectCozeCaptionMode(shareText);
  const modeMap: Record<string, string> = { single_video: 'video', creator_page: 'homepage', search: 'search' };
  const requestBody = { share_text: shareText, min_likes: minLikes ?? 0, max_count: maxCount ?? 10, mode: mode || modeMap[detectedMode] };
  const baseUrl = config.apiUrl.replace(/\/+$/, '').replace(/\/(?:async_run|run)$/, '');
  const submitResponse = await submitWorkflow(baseUrl + '/async_run', config.apiToken, JSON.stringify(requestBody));
  if (!submitResponse.ok) {
    const definitive = submitResponse.status >= 400 && submitResponse.status < 500 && submitResponse.status !== 408;
    throw new CozeWorkflowExecutionError('工作流提交失败(' + submitResponse.status + ')', definitive, undefined, 'COZE_SUBMIT_REJECTED');
  }
  const submitted = await submitResponse.json().catch(() => null) as { task_id?: string } | null;
  const taskId = submitted?.task_id;
  if (!taskId || !/^[A-Za-z0-9_-]{1,128}$/.test(taskId)) {
    throw new CozeWorkflowExecutionError('工作流未返回有效任务编号', false, undefined, 'COZE_SUBMIT_RESPONSE_UNKNOWN');
  }
  try { await checkpointExtractionProviderTask(taskId); }
  catch { throw new CozeWorkflowExecutionError('原工作流任务编号的保存结果暂未确认', false, taskId); }
  const startedAt = Date.now();
  try {
    while (Date.now() - startedAt < 300000) {
      await new Promise(resolve => setTimeout(resolve, 3000));
      let polled: Response;
      try {
        polled = await fetch(baseUrl + '/task/' + encodeURIComponent(taskId), {
          headers: { Authorization: 'Bearer ' + config.apiToken }, signal: AbortSignal.timeout(10000),
        });
      } catch { continue; } // Only repeat this read; never repeat async_run.
      if (!polled.ok) {
        if ([401, 403, 404].includes(polled.status)) throw new CozeWorkflowExecutionError('暂时无法查询原工作流任务', false, taskId);
        continue;
      }
      const task = await polled.json() as { status?: string; task_id?: string; result?: unknown; error?: unknown };
      if (task.task_id && task.task_id !== taskId) throw new CozeWorkflowExecutionError('工作流返回的任务编号不一致', false, taskId);
      if (task.status === 'completed') {
        if (task.error || !task.result) throw new CozeWorkflowExecutionError('工作流未成功返回文案', true, taskId);
        let output: CozeWorkflowOutput;
        try { output = parseCozeWorkflowResult(task.result); }
        catch { throw new CozeWorkflowExecutionError('工作流已结束，但结果格式无效', true, taskId); }
        if (inspectCozeSourceIdentity(shareText, requestBody.mode, output).status === 'mismatch') {
          throw new CozeWorkflowExecutionError('提取结果来自其他视频，已停止交付，本次未扣费。', true, taskId, 'COZE_SOURCE_IDENTITY_MISMATCH');
        }
        return { ...output, provider_task_id: taskId };
      }
      if (['failed', 'cancelled', 'canceled'].includes(task.status || '')) throw new CozeWorkflowExecutionError('工作流未成功完成识别', true, taskId);
    }
    throw new CozeWorkflowExecutionError('工作流结果暂未确认', false, taskId);
  } catch (error) {
    if (error instanceof CozeWorkflowExecutionError) throw error;
    throw new CozeWorkflowExecutionError('工作流结果暂未确认', false, taskId);
  }
}


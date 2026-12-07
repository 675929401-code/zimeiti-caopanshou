import { NextRequest, NextResponse } from "next/server";
import { withAuth, type AuthUser } from "@/lib/api-middleware";
import { readVoiceArtifacts } from '@/lib/vs/voice-artifacts';
import { publicVoiceResponse } from '@/lib/public-voice-response';
import { parseVoiceHistoryScope, voiceHistoryScopeFromRecord } from '@/lib/voice-history-scope';
import {
  getVoiceGenerationStatus,
  VoiceGenerationLifecycleError,
  type VoiceGenerationPhase,
} from "@/lib/voice-generation-lifecycle";

const PHASES = new Set<VoiceGenerationPhase>(["seed-audio", "mix", "dual", "tts"]);

export async function GET(request: NextRequest) {
  const response = await withAuth(request, async (user: AuthUser) => {
    const searchParams = request.nextUrl.searchParams;
    const requestId = searchParams.get("requestId")?.trim() || undefined;
    const clientRequestId = searchParams.get("clientRequestId")?.trim() || undefined;
    const rawPhase = searchParams.get("phase")?.trim() || undefined;
    const rawScope = searchParams.get("scope");
    const scope = parseVoiceHistoryScope(rawScope);
    if (rawScope !== null && scope === null) {
      return NextResponse.json({ success: false, code: "VOICE_HISTORY_SCOPE_INVALID", message: "历史来源无效" }, { status: 400 });
    }
    const phase = rawPhase && PHASES.has(rawPhase as VoiceGenerationPhase)
      ? rawPhase as VoiceGenerationPhase
      : undefined;

    if (!requestId && (!clientRequestId || !phase)) {
      return NextResponse.json({
        success: false,
        code: "VOICE_LIFECYCLE_STATUS_INPUT_INVALID",
        message: "查询语音任务需要 requestId，或 clientRequestId 与合法 phase",
      }, { status: 400 });
    }

    try {
      const record = await getVoiceGenerationStatus({
        userId: user.id,
        requestId,
        clientRequestId,
        phase,
      });
      if (!record || (scope && voiceHistoryScopeFromRecord(record.metadata.history_surface, record.clientRequestId) !== scope)) {
        return NextResponse.json({
          success: false,
          code: "VOICE_LIFECYCLE_REQUEST_NOT_FOUND",
          message: "未找到语音任务",
        }, { status: 404 });
      }
      const storedResponse = record.response;
      const storedData = storedResponse?.data;
      const playableResponse = record.assetId && storedData && typeof storedData === 'object' && !Array.isArray(storedData)
        ? { ...storedResponse, data: { ...storedData,
          ...(Object.hasOwn(storedData, 'artifacts') ? { artifacts: readVoiceArtifacts((storedData as Record<string, unknown>).artifacts) } : {}),
          audioUrl: `/api/storage/files/${encodeURIComponent(record.assetId)}/content` } }
        : storedResponse;
      return NextResponse.json({
        success: true,
        data: {
          requestId: record.requestId,
          clientRequestId: record.clientRequestId,
          phase: record.phase,
          state: record.state,
          modelId: record.modelId,
          quotedCredits: record.quotedCredits,
          chargedCredits: record.chargeCredits,
          refundedCredits: record.refundedCredits,
          assetId: record.assetId,
          generationId: record.generationId,
          response: record.state === "completed" ? publicVoiceResponse(playableResponse, { omitStorageLocator: true }) : null,
          error: record.state === "failed_unknown" ? { message: "原任务的交付和费用正在核对，请勿重复提交。" }
            : record.state === "refunded" ? { message: "原语音任务未完成，费用已按原单退回。" } : null,
          startedAt: record.startedAt,
          updatedAt: record.updatedAt,
          completedAt: record.completedAt,
          refundedAt: record.refundedAt,
        },
      });
    } catch (error) {
      if (error instanceof VoiceGenerationLifecycleError) {
        return NextResponse.json({
          success: false,
          code: error.code,
          message: error.message,
        }, { status: error.status });
      }
      console.error("[voice/generation-status] query failed", error);
      return NextResponse.json({
        success: false,
        code: "VOICE_LIFECYCLE_UNAVAILABLE",
        message: "语音任务服务暂时不可用",
      }, { status: 503 });
    }
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

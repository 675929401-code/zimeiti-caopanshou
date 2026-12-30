import { inspectStoryboardReply } from './storyboard-plain-prompt-draft';
import { officialStoryboardDirectorIdentity } from './storyboard-director-identity';
import { configuredAgentPromptPushTarget, resolveAgentPromptPushTarget } from './storyboard-prompt-push-capability';
import { buildAgentStoryboardPromptDraftDetail } from './agent-storyboard-prompt-draft';
import { buildHomepageStoryboardDraftDetail, readStoryboardIntakeSnapshotForMessage, resolveStoryboardHandoffContract } from './agent-workbench-handoff';
import { buildHistoricalStoryboardMessageDraft } from './storyboard-legacy-prompt-draft';
import { isChatPromptDeliveryMessageReady } from './chat-prompt-delivery-state';
import { isPetDirector, reviewPetDirectorReply } from './pet-director-delivery';
import type { Message } from '@/types/coze';

/** Manual text import is an explicit opt-in for ordinary agents. It cannot be a
 * fallback around a failed official director/intake/production contract. */
export function buildUnboundChatStoryboardPromptDraft(
  agentId: unknown, outputStyle: unknown,
  message: Parameters<typeof buildAgentStoryboardPromptDraftDetail>[0],
  hasOriginalIntake = false, manualChoice = false,
) {
  const target = resolveAgentPromptPushTarget(agentId, outputStyle);
  if (!isChatPromptDeliveryMessageReady(message) || hasOriginalIntake || !target
    || (target !== 'storyboard-workbench' && !manualChoice)
    || (!outputStyle && !manualChoice) || (outputStyle != null && (typeof outputStyle !== 'object' || Array.isArray(outputStyle)))) return null;
  // 官方导演 ID 只有在管理员显式配置或没有生产合同字段时才允许走「提示词对」草稿兜底；
  // 已激活生产合同的导演仍必须输出结构化分镜包，不能被文本草稿绕过。
  const identity = officialStoryboardDirectorIdentity(agentId);
  const configuredTarget = configuredAgentPromptPushTarget(outputStyle);
  if (!manualChoice && configuredTarget !== 'storyboard-workbench' && !identity) return null;
  const style = (outputStyle ?? {}) as Record<string, unknown>;
  if (['production_contract_version', 'production_contract_activated_at', 'performance_contract', 'performance_contract_activated_at']
    .some(key => Object.hasOwn(style, key))) return null;
  return buildAgentStoryboardPromptDraftDetail(message);
}

/** Rebuild both content and its original-card contract from the latest state at
 * every click/async boundary. A matching text string alone is not authority. */
export function buildCurrentChatStoryboardPromptDetail(
  message: Pick<Message, 'id' | 'role' | 'content' | 'isStreaming' | 'error' | 'streamStatus'>,
  messages: ReadonlyArray<{ id: string; role: string; content: string; timestamp?: number }> | undefined,
  agentId: unknown, outputStyle: unknown, manualChoice = false,
) {
  if (!isChatPromptDeliveryMessageReady(message)) return null;
  const style = outputStyle && typeof outputStyle === 'object' && !Array.isArray(outputStyle) ? outputStyle as Record<string, unknown> : undefined;
  const contract = resolveStoryboardHandoffContract(messages, message.id, outputStyle);
  if (contract.error) return null;
  if (isPetDirector(agentId) && resolveAgentPromptPushTarget(agentId, outputStyle) === 'storyboard-workbench') {
    if (contract.requiredVersion || contract.requirePerformancePlan) return null;
    const review = reviewPetDirectorReply(message, messages);
    return review.ready ? review.detail : null;
  }
  const intake = readStoryboardIntakeSnapshotForMessage(messages, message.id, style?.director_mode);
  const primary = buildHomepageStoryboardDraftDetail(message, intake?.input, contract.requiredVersion, {
    previewAssetVerification: true, referenceProjectId: intake?.referenceProjectId,
    allowLegacyUnverified: contract.allowLegacyUnverified, requirePerformancePlan: contract.requirePerformancePlan, allowQualityWarnings: true,
  });
  if (primary?.source === 'stable_json') return primary;
  const shape = inspectStoryboardReply(message.content);
  if (shape.segmentError || (!intake?.input.visual_asset_mode && shape.modeError)) return null;
  if (primary) return primary;
  const historical = buildHistoricalStoryboardMessageDraft(message, messages, intake?.input, outputStyle, contract.allowLegacyUnverified === true);
  if (historical) return historical;
  // A numbered or reference-aware answer must pass its own parser. Dropping its
  // metadata and re-pairing fences would silently change the requested cards or mode.
  if (shape.narrations.length || shape.hasAssets || shape.declaredMode === 'reference') return null;
  return buildUnboundChatStoryboardPromptDraft(agentId, outputStyle, message, Boolean(intake), manualChoice);
}

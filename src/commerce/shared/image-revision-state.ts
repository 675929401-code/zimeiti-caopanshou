import type { Job } from '../server/jobs';

// Only a completed source owned by this requester can supply the model for an
// internal revision. A body.modelId on its own never opts into model selection.
export function originalImageSelection(
  owner: string,
  request: { kind: string; skillId?: string; imageRevisionQuoteId?: string; regenerationOf?: string },
  taskRequestId: string | undefined,
  find: (id: string, owner: string) => Job | undefined
) {
  if (!taskRequestId || request.kind !== 'image' || request.imageRevisionQuoteId !== taskRequestId) return;
  const source = request.regenerationOf && find(request.regenerationOf, owner);
  if (!source || source.owner !== owner || source.id !== request.regenerationOf || source.input.kind !== 'image'
    || source.status !== 'succeeded' || !source.assetIds.length
    || (source.input.skillId || 'default') !== (request.skillId || 'default')) {
    throw Error('请从已完成的原图重新打开单图编辑。');
  }
  const selection = source.configurationSnapshot?.modelSelection;
  if (selection?.selectionSource !== 'user-selection') return;
  if (!selection.selectedModelId || selection.selectedModelId !== source.model.id
    || selection.selectedModelId !== source.input.modelId
    || selection.selectedModelConfigHash !== source.model.configHash
    || selection.operationId !== 'image.' + (request.skillId || 'default')) {
    throw Error('原图的模型记录不一致，请回到图片创作重新选择模型。');
  }
  return selection.selectedModelId;
}

export function imageRevisionPollDelay(status?: string) {
  if (status === 'unknown') return 15000;
  return status && ['queued', 'running', 'processing', 'saving'].includes(status) ? 4000 : 0;
}

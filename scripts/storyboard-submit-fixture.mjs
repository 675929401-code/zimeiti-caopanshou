// The real workbench callback runs in a VM. Only UI, persistence, credentials
// and transport are simulated. No application API or supplier is reachable.
import { resolveStoryboardExecutionMode } from '../src/lib/storyboard-chain-contract.ts';
import { resolveStoryboardAutomaticVideoInputs, storyboardAutomaticVideoProductionFingerprint } from '../src/lib/storyboard-automatic-video-inputs.ts';
import { compileStoryboardDirectorVideoPrompt } from '../src/lib/storyboard-director-execution.ts';
import { storyboardVideoPromptViolation } from '../src/lib/storyboard-single-frame-video-prompt.ts';
import { needsStoryboardBoardExport } from '../src/lib/storyboard-board-export.ts';
import { resolveStoryboardVideoSameKeyRetryAttempt } from '../src/lib/storyboard-video-retry.ts';
import { resolveAiVideoInputAspectRatio } from '../src/lib/ai-video-page-capabilities.ts';
import { storyboardVideoModelSelectionIssue } from '../src/lib/storyboard-video-model-selection.ts';
import { resolveVideoTokenBillingConsent, videoChargeInMinorUnits } from '../src/lib/video-model-capabilities.ts';
import { storyboardClipTiming } from '../src/lib/storyboard-clip-timing.ts';
import { hasVideoAcceptance, channelPauseMessage, confirmedVideoCharge } from '../src/lib/storyboard-video-batch.ts';
import * as workspace from '../src/lib/storyboard-workspace-access.ts';

export function storyboardSubmitGlobals(env) {
  return {
    ...env, ...workspace, storyboardClipTiming, hasVideoAcceptance, channelPauseMessage, confirmedVideoCharge,
    channelPausesRef: { current: new Map() }, updateVideoChannel() {}, resolveStoryboardExecutionMode, resolveStoryboardAutomaticVideoInputs,
    compileStoryboardDirectorVideoPrompt, storyboardVideoPromptViolation, needsStoryboardBoardExport,
    resolveStoryboardVideoSameKeyRetryAttempt, resolveAiVideoInputAspectRatio,
    storyboardAutomaticVideoProductionFingerprint, storyboardVideoModelSelectionIssue,
    resolveVideoTokenBillingConsent, videoChargeInMinorUnits, AbortController, Error, URL,
    initialReferenceBlockedRef: { current: new Set() }, boardExportLocksRef: { current: new Set() },
    contextReadyRef: { current: true }, navigationRef: { current: false }, view: 'workbench',
    scopeMountedRef: { current: true }, userId: 'owner',
    imageDownloadOwnerRef: { current: 'owner\0' + env.token },
    videoSubmissionOperationsRef: { current: new Map() }, tokenChargeConsentRef: { current: null },
    rememberVideoConfirmation() {}, localVideoInternalIdsRef: { current: new Set() }, batchAuthorizationRef: { current: null },
    assertBatchAuthorization() {}, assertBatchSnapshotCurrent() {}, effectiveImageRatio: run => run.ratio,
    batchCardInput: card => JSON.stringify([card.id, card.imageUrl, card.videoPrompt]),
    allowsIndependentReferenceRatio: () => false, effectiveVideoCharge: () => 1.23,
    compactVideoModelName: model => model.name, publicModelSelectionNotice: value => value,
    storyboardImageRatioIssue: () => '', STORYBOARD_VIDEO_SUBMIT_DEADLINE_MS: 5000,
    async fetchStoryboardJson(url, options) {
      const response = await env.fetch(url, options);
      return { response, data: await response.json() };
    },
  };
}
